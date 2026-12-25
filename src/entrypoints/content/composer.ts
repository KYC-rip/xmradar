import { npubEncode } from 'nostr-tools/nip19';
import type { Event, EventTemplate } from 'nostr-tools/pure';
import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import { callBridge } from '../../bridge';
import { extractPost, type ExtractedImage, type ExtractedPost } from '../../extractors';
import { expandTco, tcoCodes } from '../../extractors/tco';
import { expandTweet, xExtractor, tweetFor } from '../../extractors/x';
import { quotedStatusId } from '../../extractors/x-quote';
import { statusIdFromUrl } from '../../extractors/x-article';
import type { VideoFound } from '../../nostr/x-video';
import { takeQuoteShot } from './quote-shot';
import { MAX_THREAD, loadThread, placeImages, withoutMarkers } from '../../extractors/x-thread';
import { cleanXLinks } from '../../extractors/x-links';
import { sendToBackground, type ImageInfo, type OpenComposerMsg, type RelayResult } from '../../messaging';
import { articleTemplate, articleTooLarge, blossomAuthTemplate, buildNote, checkSigned, encodeAuthHeader, wordCount, type PostImage } from '../../nostr/event';
import { bytesToBase64, STAGE_CHUNK_BYTES } from '../../nostr/stage-media';
import { retryable, settled } from '../../nostr/retry';
import { relayNotice } from '../../nostr/relay-health';
import { syncedNeventFor } from '../../nostr/quote-ref';
import type { SyncedPosts } from '../../nostr/synced';
import { cleanXLinksOn, hashtagLineOn, mentionMapItem, scrollToCopiedPostOn, settingsItem, syncedPostsItem } from '../../settings';
import { hashtagsOf } from '../../nostr/tags';
import { applyMentionMap, mentionedHandles, mentionPubkeys, normalizeMentionMap } from '../../identity/mention-map';
import { badgeNpubMap } from '../../identity/profile-shortcut';
import { tagRow } from './tag-row';
import { h, trapFocus } from './dom';
import { autoCloser, composerDock, createPill, pillView, type ComposerInstance, type PillState } from './publish-pill';
import { composerKey } from './composer-key';
import { ACCEPT_MEDIA, addMediaFiles, isVideoFile, MAX_PASTED_IMAGES, MAX_PASTED_TOTAL, mediaMime, onPasteOrDrop } from './paste';

// several copies at once: one expanded, the rest as stacked pills (PLAN-PARALLEL)
const dock = composerDock();
/** a published pill with nothing left to retry closes itself this long after */
const AUTO_CLOSE_MS = 10_000;

const short = (npub: string) => `${npub.slice(0, 12)}…${npub.slice(-6)}`;

/**
 * The nevent of the post the opened tweet quotes, when that post is already synced to Nostr (goal #8819).
 * The status id comes from the embedded quote box (x-quote `quotedStatusId`), never the outer tweet's own
 * id, and the whole lookup is gated on that box existing: a plain (non-quoting) tweet — or one whose
 * own id happens to be synced — can never self-quote its own nevent.
 */
export function quoteNeventFor(article: Element | null, synced: SyncedPosts | null | undefined): string | null {
  return article ? syncedNeventFor(synced, quotedStatusId(article)) : null;
}

/**
 * @handle mentions of accounts with a Nostr key become `nostr:npub1…` (goal #8297), so the synced
 * kind-1/kind-30023 event carries nostr mentions and `p` tags. The user's custom override map wins;
 * then xmr.bio's signed directory (via the background's cached badge lookup). A handle neither knows
 * keeps its `@xxx`, and a directory that can't be reached never breaks the publish.
 */
async function mapMentions(text: string): Promise<{ text: string; pubkeys: string[] }> {
  const handles = mentionedHandles(text);
  if (!handles.length) return { text, pubkeys: [] };
  const overrides = normalizeMentionMap(await mentionMapItem.getValue().catch(() => ({})));
  let directory: ((handle: string) => string | undefined) | undefined;
  try {
    // the background's badge cache answers fast; a slow lookup degrades to overrides only, never blocks the publish
    const { badges } = await Promise.race([
      sendToBackground({ type: 'resolve-handles', handles }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('handle lookup timed out')), 8_000)),
    ]);
    const dir = badgeNpubMap(badges);
    // applyMentionMap looks up lowercased handles only, so no toLowerCase here
    directory = (h) => dir.get(h);
  } catch {
    // xmr.bio's directory unavailable: custom overrides only, never block the publish
  }
  const mapped = applyMentionMap(text, { overrides, directory });
  return { text: mapped.text, pubkeys: mentionPubkeys(mapped.mentions) };
}

/** blob: URLs only exist in the page, so the background can't fetch them; hand it a data: URL instead. */
async function backgroundFetchableUrl(url: string, kind?: 'video'): Promise<string> {
  if (!url.startsWith('blob:')) return url;
  let blob = await (await fetch(url)).blob();
  const okMime = kind === 'video' ? blob.type.startsWith('video/') : blob.type.startsWith('image/');
  if (!okMime) blob = new Blob([blob], { type: kind === 'video' ? 'video/mp4' : 'image/png' });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error(kind === 'video' ? 'Could not read video' : 'Could not read image'));
    reader.readAsDataURL(blob);
  });
}

export async function openComposer(ctx: ContentScriptContext, msg: OpenComposerMsg, target: Element | null) {
  const key = await composerKey(target, msg, document).catch(() => `page:${location.origin}${location.pathname}`);
  if (dock.claim(key) === 'refuse') {
    // the background opened a session for this request; nothing will use it
    void sendToBackground({ type: 'close-session', sessionId: msg.sessionId }).catch(() => {});
    return;
  }
  try {
    dock.mounted(key, await mountComposer(ctx, msg, target));
  } catch (e) {
    dock.mounted(key, null);
    void sendToBackground({ type: 'close-session', sessionId: msg.sessionId }).catch(() => {});
    window.alert(`XMRadar: ${(e as Error).message}`);
  }
}

/** Each post's t.co links made their destinations, in place; a link not found stays as it is. */
async function expandCardLinks(posts: ExtractedPost[], sessionId: string): Promise<void> {
  const codes = tcoCodes(posts.map((p) => p.text).join('\n'));
  if (!codes.length) return;
  const found = await sendToBackground({ type: 'resolve-tco', sessionId, codes }).catch(() => ({}) as Record<string, string | null>);
  for (const p of posts) p.text = expandTco(p.text, found);
}

async function mountComposer(ctx: ContentScriptContext, msg: OpenComposerMsg, target: Element | null): Promise<ComposerInstance> {
  // a timeline tweet may be cut behind "Show more"; a selection is taken as it is
  if (!msg.selection?.trim() && xExtractor.matches(document)) target = (await expandTweet(target, document).catch(() => null)) ?? target;
  const { post: single, fallback } = extractPost(target, document, { selection: msg.selection, srcUrl: msg.srcUrl });
  // a thread on its own page is copied whole as one note, switchable back to the one tweet (PLAN-THREADS)
  const thread =
    !fallback && !msg.selection?.trim() && !msg.srcUrl && !single.article && xExtractor.matches(document) ? await loadThread(target, document).catch(() => null) : null;
  let post = thread?.post ?? single;
  // the opened tweet's quoted post as a picture, taken before anything of the composer shows (PLAN-QUOTESHOT)
  const quoted = !fallback && !msg.selection?.trim() && !msg.srcUrl && !single.article && xExtractor.matches(document) ? tweetFor(target, document) : null;
  // the quoted post's own nevent, when XMRadar already copied it to Nostr (goal #8819): the note quotes
  // that nevent instead, and the screenshot capture+upload step is skipped entirely. Skip reading storage
  // when there's no embedded quote box, so plain tweets pay zero overhead and never self-quote.
  const quotedId = quoted ? quotedStatusId(quoted) : null;
  const quoteNevent = quotedId ? syncedNeventFor(await syncedPostsItem.getValue().catch(() => null), quotedId) : null;
  const settings = await settingsItem.getValue();
  let scrollToCopied = scrollToCopiedPostOn(settings);
  // card links' t.co addresses made their destinations, asked while the quote is pictured
  const tco = !single.article && xExtractor.matches(document) ? expandCardLinks([single, ...(thread ? [thread.post] : [])], msg.sessionId) : null;
  const shot = quoted && !quoteNevent ? await takeQuoteShot(quoted, msg.sessionId, { restoreScroll: !scrollToCopied }) : null;
  await tco;
  const unwatchScroll = settingsItem.watch((s) => (scrollToCopied = scrollToCopiedPostOn(s)));
  const previousFocus = document.activeElement as HTMLElement | null;
  const restoreFocus = () => {
    if (scrollToCopied) previousFocus?.focus?.();
    else previousFocus?.focus?.({ preventScroll: true });
  };
  let closed = false;
  // published with nothing left to retry, shown as a pill: it goes by itself (the user's request)
  let autoClose: ReturnType<typeof autoCloser> | undefined;
  // images and videos pasted, dropped, or picked from disk: page-local blob: URLs, released when the composer goes
  const pasted = new Map<ExtractedImage, number>();
  const localFiles = new Map<ExtractedImage, File>();
  const localMeta = new Map<ExtractedImage, { dim?: string; duration?: number }>();
  let instance!: ComposerInstance;

  const ui = await createShadowRootUi(ctx, {
    name: 'xmradar-ui',
    // no full-page wrapper: the backdrop covers the page only while the composer is expanded
    position: 'inline',
    isolateEvents: true,
    onMount(container) {
      const close = () => {
        if (closed) return;
        closed = true;
        ui.remove();
      };
      // dismissed while busy: hidden for good, closed once the work ends
      let hidden = false;

      const status = h('div', { class: 'status', attrs: { role: 'status', 'aria-live': 'polite' } });
      const setStatus = (text: string, kind: 'info' | 'error' | 'ok' = 'info') => {
        status.className = `status ${kind}`;
        status.textContent = text;
      };
      let pillState: PillState = { kind: 'draft' };
      // the pill and, for the steps on the way, the composer's status line say the same
      const step = (state: PillState) => {
        pillState = state;
        const view = pillView(state, art ? 'article' : 'note');
        pill.update(view);
        armAutoClose();
        if (state.kind !== 'published' && state.kind !== 'rejected' && state.kind !== 'draft') setStatus(view.text, view.tone);
      };

      const art = post.article;
      // X's share tracking out of links, shown so (PLAN-CLEANLINKS), and again at publish for edits
      const clean = (t: string) => (cleanXLinksOn(settings) ? cleanXLinks(t) : t);
      const textarea = h('textarea', { value: clean(post.text), rows: art ? 16 : 8, attrs: { 'aria-label': art ? 'Article text (Markdown)' : 'Note text' } });
      const titleInput = h('input', { type: 'text', value: clean(art?.title ?? ''), attrs: { 'aria-label': 'Article title', placeholder: 'Title' } });
      const summaryInput = h('input', { type: 'text', value: clean(art?.summary ?? ''), attrs: { 'aria-label': 'Article summary', placeholder: 'Summary (optional)' } });
      const sizeLine = h('div', { class: 'warn hidden' }, 'This article is over 60 KB. Some relays reject events this large.');
      const wordsLine = h('div', { class: 'signer' });
      const signerLine = h('div', { class: 'signer' }, 'Connecting to signer…');
      const dupeLine = h(
        'div',
        { class: 'warn hidden' },
        art ? 'You already published this article. Publishing again replaces the earlier version.' : 'You already posted this to Nostr.',
      );

      // the text's hashtags, then the user's own (PLAN-TAGS); the user owns the list from here
      // the post as the tags see it: an article's title and summary too (the body capped for the model)
      const postText = (bodyMax?: number) =>
        (art ? [titleInput.value, summaryInput.value, textarea.value.slice(0, bodyMax)] : [withoutMarkers(textarea.value)]).filter((t) => t.trim()).join('\n\n');
      // what Nostr apps count: the hashtags in the content
      const textTags = () => hashtagsOf(textarea.value);
      const tagsUi = tagRow({ initial: [...hashtagsOf(postText()), ...(settings.defaultTags ?? [])], defaults: settings.defaultTags, textTags, text: () => postText() });
      for (const field of art ? [textarea, titleInput, summaryInput] : [textarea]) field.addEventListener('input', () => tagsUi.refresh());
      // nothing goes to a model unless it's set up, and then only on a real click on Suggest, or as the composer
      // opens when the user turned that on (the composer opening is their own click; a page can't start it)
      void sendToBackground({ type: 'ai-tags-ready', sessionId: msg.sessionId })
        .then((r) => {
          if (!r.ready) return;
          tagsUi.setSuggest((have) => sendToBackground({ type: 'suggest-tags', sessionId: msg.sessionId, text: postText(4000), have, source: r.source }), r.local, {
            ...r,
            saveAuto: (on) => sendToBackground({ type: 'set-ai-auto', sessionId: msg.sessionId, on, source: r.source }),
          });
        })
        .catch(() => {});

      const selected = new Set<ExtractedImage>(post.images);
      // the post's images, then any pasted or dropped in (notes only); pasted ones live in this page only
      const images = [...post.images];
      // X videos (PLAN-XVIDEO): each looked up once when the composer opens, the result kept for publishing
      const videos = new Map<ExtractedImage, Promise<VideoFound>>();
      const videoOf = (img: ExtractedImage): Promise<VideoFound> => {
        let p = videos.get(img);
        if (!p) {
          const local = localFiles.get(img);
          p = local
            ? Promise.resolve({ ok: true, url: img.mp4 ?? '', size: local.size, ...localMeta.get(img) } as VideoFound)
            : img.mp4
              ? Promise.resolve({ ok: true, url: img.mp4 } as VideoFound)
              : img.statusId
                ? sendToBackground({
                    type: 'resolve-video',
                    sessionId: msg.sessionId,
                    statusId: img.statusId,
                    ...(img.mediaId ? { mediaId: img.mediaId } : {}),
                  }).catch((e) => ({ ok: false, why: (e as Error).message }) as VideoFound)
                : Promise.resolve({ ok: false, why: 'not found' } as VideoFound);
          videos.set(img, p);
        }
        return p;
      };
      const formatVideoLabel = (duration?: number, size?: number) => {
        const len = duration ? ` · ${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, '0')}` : '';
        const mb = size ? ` · ${(size / (1024 * 1024)).toFixed(1)} MB` : '';
        return `▶ Video${len}${mb}`;
      };
      const thumb = (img: ExtractedImage) => {
        const video = !!img.kind;
        const local = localFiles.get(img);
        const box = h('input', { type: 'checkbox', checked: true, attrs: { 'aria-label': video ? (img.kind === 'gif' ? 'Include GIF' : 'Include video') : 'Include image' } });
        box.addEventListener('change', () => {
          if (box.checked) selected.add(img);
          else selected.delete(img);
          if (!pasted.has(img)) lockThread();
          showThreadNotes();
        });
        // a thread's images carry the number of their [🖼 N] marker in the text
        const n = post.inlineImages ? post.images.indexOf(img) + 1 : 0;
        const title = shot && 'image' in shot && img === shot.image ? 'Quoted post' : local?.name || undefined;
        // a video: its poster (or, for a GIF or local video, the muted mp4) with what it is under it
        const label = video ? h('span', { class: 'media', textContent: img.kind === 'gif' ? 'GIF' : local ? formatVideoLabel(undefined, local.size) : '▶ Video' }) : '';
        if (video && label && !local) {
          void videoOf(img).then((f) => {
            if (img.kind === 'gif') return;
            if (!f.ok) {
              label.textContent = f.why === 'too large' ? '▶ Too large: poster + link' : '▶ Poster + link';
              label.title = `The video couldn't be copied (${f.why}); its poster goes out with a link to the post on X.`;
              return;
            }
            label.textContent = formatVideoLabel(f.duration, f.size);
          });
        }
        const preview = img.url
          ? h('img', { src: img.url, alt: img.alt ?? (pasted.has(img) ? 'Pasted image' : video ? 'Video poster' : '') })
          : h('video', { src: img.mp4 ?? '', muted: true, attrs: { 'aria-label': img.kind === 'gif' ? 'GIF' : 'Video', playsinline: '', preload: 'metadata' } });
        if (local && video && preview instanceof HTMLVideoElement) {
          preview.addEventListener(
            'loadedmetadata',
            () => {
              const dim = preview.videoWidth > 0 && preview.videoHeight > 0 ? `${preview.videoWidth}x${preview.videoHeight}` : undefined;
              const duration = Number.isFinite(preview.duration) && preview.duration > 0 ? Math.round(preview.duration) : undefined;
              localMeta.set(img, { ...(dim ? { dim } : {}), ...(duration ? { duration } : {}) });
              if (label) label.textContent = formatVideoLabel(duration, local.size);
            },
            { once: true },
          );
        }
        return h(
          'label',
          { class: video ? 'thumb video' : 'thumb', ...(title ? { attrs: { title } } : {}) },
          preview,
          box,
          n ? h('span', { class: 'num', textContent: String(n) }) : '',
          label,
        );
      };
      const imageGrid = h('div', { class: images.length ? 'images' : 'images hidden' }, ...images.map(thumb));

      // whole thread or the one tweet; once the text or the thread's images are edited, switching would lose that
      const threadBox = h('input', { type: 'checkbox', checked: true });
      const threadNotes = h('div', { class: 'warn hidden' });
      const lockThread = () => {
        if (!thread || threadBox.disabled) return;
        threadBox.disabled = true;
        threadBox.parentElement!.title = 'Edited; reopen Copy to Nostr to switch';
      };
      const showThreadNotes = () => {
        if (!thread || !threadBox.checked) return threadNotes.classList.add('hidden');
        const notes: string[] = [];
        if (thread.cut.length) notes.push(`Post ${thread.cut.join(', ')} of the thread is still cut short (“Show more” didn't open); check the text.`);
        if (thread.capped) notes.push(`The thread is longer than ${MAX_THREAD} posts; only ${MAX_THREAD} around this one are copied.`);
        else if (thread.mayContinue) notes.push('The thread may go on below: scroll down to load it, then open Copy to Nostr again.');
        // what goes out now: the text as edited, the images still ticked
        if (selected.size > 12) notes.push(`${selected.size} images: each one is uploaded before the note is sent.`);
        // each marker becomes a URL of about this length
        if (new TextEncoder().encode(textarea.value).length + 120 * selected.size > 32_000) notes.push('This note is over 32 KB. Some relays reject events this large.');
        threadNotes.replaceChildren(...notes.map((n) => h('div', {}, n)));
        threadNotes.classList.toggle('hidden', !notes.length);
      };
      const articleCardLine = h('div', { class: post.articleCard ? 'warn' : 'warn hidden' }, 'This post shares an X Article. To copy the whole article, open it and use Copy to Nostr there.');
      const reupload = h('input', { type: 'checkbox', checked: true });
      const appendSource = h('input', { type: 'checkbox', checked: settings.appendSourceLink });
      const quoteByNevent = h('input', { type: 'checkbox', checked: true });
      const mediaInput = h('input', { type: 'file', class: 'hidden', attrs: { multiple: '', accept: ACCEPT_MEDIA, 'aria-label': 'Add image or video' } });
      const addMediaBtn = h('button', { type: 'button', class: 'chip', textContent: '+ Add image / video' });
      addMediaBtn.addEventListener('click', () => {
        if (!art && !busy && !done) mediaInput.click();
      });
      mediaInput.addEventListener('change', () => {
        if (mediaInput.files?.length) addMediaFiles(mediaInput.files, pasteTarget);
        mediaInput.value = '';
      });
      const debugPre = h('pre', { class: settings.debug ? 'debug' : 'hidden' });
      const results = h('ul', { class: 'results' });
      const publishBtn = h('button', { class: 'primary', textContent: art ? 'Publish article' : 'Publish' });
      const cancelBtn = h('button', { textContent: 'Cancel' });

      const dialog = h(
        'div',
        { class: 'dialog', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Copy post to Nostr' } },
        h('header', {}, h('h2', { textContent: art ? 'Copy article to Nostr' : 'Copy to Nostr' }), h('span', { class: 'site', textContent: art ? 'X Article' : post.site })),
        fallback ? h('div', { class: 'warn' }, msg.selection ? "Couldn't detect a post — using your selection." : "Couldn't detect a post — using page content.") : '',
        articleCardLine,
        thread ? h('label', { class: 'thread' }, threadBox, ` Whole thread (${thread.count} posts)`) : '',
        threadNotes,
        signerLine,
        dupeLine,
        art ? titleInput : '',
        art ? summaryInput : '',
        textarea,
        tagsUi.el,
        art ? wordsLine : '',
        art ? sizeLine : '',
        imageGrid,
        !art ? h('div', { class: 'row' }, addMediaBtn, mediaInput) : '',
        h(
          'div',
          { class: 'options' },
          single.images.length || thread?.post.images.length
            ? h('label', {}, reupload, [...single.images, ...(thread?.post.images ?? [])].some((i) => i.kind) ? ' Re-upload images and videos to Blossom' : ' Re-upload images to Blossom')
            : '',
          quoteNevent ? h('label', {}, quoteByNevent, ` Quote synced post (${quoteNevent.slice(0, 14)}…)`) : '',
          h('label', {}, appendSource, ' Append link to original'),
        ),
        debugPre,
        status,
        results,
        h('footer', {}, cancelBtn, publishBtn),
      );
      const backdrop = h('div', { class: 'backdrop' }, dialog);
      const minimiseBtn = h('button', { class: 'icon', textContent: '–', attrs: { 'aria-label': 'Minimise', title: 'Minimise' } });
      dialog.querySelector('header')!.append(minimiseBtn);
      container.append(backdrop);

      const pill = createPill({ retry: () => void retry(), open: () => expand(), dismiss: () => dismiss() });
      const expanded = () => backdrop.isConnected;
      autoClose = autoCloser(AUTO_CLOSE_MS, () => {
        if (!expanded() && instance.finished()) close();
      });
      const armAutoClose = () => autoClose!.arm(pillState);
      const minimise = () => {
        if (!expanded()) return;
        backdrop.remove();
        pill.update(pillView(pillState, art ? 'article' : 'note'));
        container.append(pill.el);
        armAutoClose();
        dock.relayout();
        restoreFocus();
      };
      const expand = () => {
        if (expanded() || hidden) return;
        dock.focus(instance);
        autoClose!.cancel();
        pill.el.remove();
        container.append(backdrop);
        dock.relayout();
        textarea.focus();
      };
      // a publish or a retry under way
      const working = () => busy || retrying;
      const dismiss = () => {
        if (!working()) return close();
        hidden = true;
        pill.el.remove();
        dock.release(instance);
      };
      // while it publishes, leaving the composer only minimises it: the publish goes on
      const leave = () => (working() ? minimise() : close());
      instance = {
        busy: working,
        // published and settled: the same rule as the pill's auto-close
        finished: () => done && settled(shown),
        expanded,
        expand,
        minimise,
        close,
        notice: (text) => (expanded() ? setStatus(text) : pill.notice(text)),
        stack: (i) => pill.el.style.setProperty('--stack', String(i)),
      };

      cancelBtn.addEventListener('click', leave);
      minimiseBtn.addEventListener('click', minimise);
      // a click beside the composer keeps the draft
      backdrop.addEventListener('click', (e) => e.target === e.currentTarget && minimise());
      trapFocus(dialog, leave);
      dialog.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) publishBtn.click();
      });
      setTimeout(() => textarea.focus(), 0);

      let pubkey: string | null = null;
      /** Returns the signer error message, or null on success. */
      const connect = async (): Promise<string | null> => {
        try {
          pubkey = msg.useBackgroundSigner
            ? (await sendToBackground({ type: 'composer-pubkey', sessionId: msg.sessionId })).pubkey
            : await callBridge<string>('getPublicKey', undefined, 60_000);
          signerLine.textContent = `Posting as ${short(npubEncode(pubkey))}`;
          signerLine.className = 'signer';
          return null;
        } catch (e) {
          const message = (e as Error).message;
          signerLine.className = 'signer error';
          signerLine.replaceChildren(message, ' ', h('button', { class: 'link', textContent: 'Retry', onclick: () => void connect() }));
          return message;
        }
      };
      void connect();

      let dupeTimer: ReturnType<typeof setTimeout> | undefined;
      const checkDuplicate = () =>
        sendToBackground({ type: 'check-duplicate', sessionId: msg.sessionId, sourceUrl: post.sourceUrl, text: textarea.value })
          .then((r) => dupeLine.classList.toggle('hidden', !r.duplicate))
          .catch(() => {});
      void checkDuplicate();
      const checkSize = () => {
        if (!art) return;
        sizeLine.classList.toggle('hidden', !articleTooLarge(textarea.value));
        wordsLine.textContent = `${wordCount(textarea.value).toLocaleString()} words`;
      };
      checkSize();
      // an image or video pasted, dropped, or picked into a note is always uploaded to Blossom
      const pasteTarget = {
        accepts: () => !art && !busy && !done,
        room: () => ({ count: MAX_PASTED_IMAGES - pasted.size, bytes: MAX_PASTED_TOTAL - [...pasted.values()].reduce((a, b) => a + b, 0) }),
        add: (file: File) => {
          const blobUrl = URL.createObjectURL(file);
          const img: ExtractedImage = isVideoFile(file) ? { url: '', kind: 'video', mp4: blobUrl } : { url: blobUrl };
          images.push(img);
          pasted.set(img, file.size);
          localFiles.set(img, file);
          selected.add(img);
          imageGrid.append(thumb(img));
          imageGrid.classList.remove('hidden');
        },
        status: setStatus,
      };
      // the quoted post's picture counts as an added one; it's the user's to untick
      if (quoteNevent) {
        // the quoted post is already on Nostr: the note quotes its nevent, no screenshot is taken (goal #8819)
        setStatus(`Quoted post synced to Nostr (${quoteNevent.slice(0, 14)}…): quoting it by nevent, no screenshot.`, 'info');
      } else if (shot && 'image' in shot) {
        const room = pasteTarget.room();
        if (room.count > 0 && shot.size <= room.bytes) {
          images.push(shot.image);
          pasted.set(shot.image, shot.size);
          selected.add(shot.image);
          imageGrid.append(thumb(shot.image));
          imageGrid.classList.remove('hidden');
        } else {
          URL.revokeObjectURL(shot.image.url);
          setStatus('No room for a picture of the quoted post.', 'error');
        }
      } else if (shot) setStatus(`Couldn't take a picture of the quoted post (${shot.error}).`, 'error');
      textarea.addEventListener('paste', (e) => onPasteOrDrop(e, e.clipboardData, 'paste', pasteTarget));
      dialog.addEventListener('dragover', (e) => {
        if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
      });
      dialog.addEventListener('drop', (e) => onPasteOrDrop(e, e.dataTransfer, 'drop', pasteTarget));
      threadBox.addEventListener('change', () => {
        if (!thread) return;
        post = threadBox.checked ? thread.post : single;
        textarea.value = clean(post.text);
        // the post's images again, then the pasted ones as they were
        const kept = images.filter((i) => pasted.has(i));
        images.splice(0, images.length, ...post.images, ...kept);
        for (const i of [...selected]) if (!pasted.has(i)) selected.delete(i);
        for (const i of post.images) selected.add(i);
        imageGrid.replaceChildren(...images.map((i) => thumb(i)));
        for (const [i, box] of imageGrid.querySelectorAll<HTMLInputElement>('input[type=checkbox]').entries()) box.checked = selected.has(images[i]!);
        imageGrid.classList.toggle('hidden', !images.length);
        articleCardLine.classList.toggle('hidden', !post.articleCard);
        showThreadNotes();
        tagsUi.refresh();
        void checkDuplicate();
      });
      showThreadNotes();
      textarea.addEventListener('input', () => {
        lockThread();
        showThreadNotes();
        checkSize();
        clearTimeout(dupeTimer);
        dupeTimer = setTimeout(checkDuplicate, 400);
      });

      const sign = async (template: EventTemplate) => {
        if (!pubkey) throw new Error('Signer not connected');
        const signed = msg.useBackgroundSigner
          ? (await sendToBackground({ type: 'composer-sign', sessionId: msg.sessionId, pubkey, template })).event
          : await callBridge<Event>('signEvent', template);
        checkSigned(template, signed, pubkey);
        return signed;
      };

      /** Stage a locally pasted/picked file to the background in 3 MB chunks (avoids Chrome's 64 MiB IPC limit). */
      const stageLocalFile = async (file: File, kind?: 'video'): Promise<ImageInfo> => {
        const buf = new Uint8Array(await file.arrayBuffer());
        const mime = mediaMime(file) ?? (kind === 'video' ? 'video/mp4' : 'image/png');
        const uploadId = crypto.randomUUID();
        const totalChunks = Math.max(1, Math.ceil(buf.length / STAGE_CHUNK_BYTES));
        for (let i = 0; i < totalChunks; i++) {
          const slice = buf.subarray(i * STAGE_CHUNK_BYTES, Math.min((i + 1) * STAGE_CHUNK_BYTES, buf.length));
          const res = await sendToBackground({
            type: 'stage-media',
            sessionId: msg.sessionId,
            uploadId,
            chunkIndex: i,
            totalChunks,
            data: bytesToBase64(slice),
            mime,
            ...(kind ? { kind } : {}),
          });
          if (res.done) return res;
        }
        throw new Error('Could not stage media for upload');
      };

      /** a video's poster + link lines, when its mp4 couldn't be had (PLAN-XVIDEO) */
      let videoLinks: string[] = [];
      const prepareVideo = async (img: ExtractedImage): Promise<PostImage> => {
        const local = localFiles.get(img);
        if (local) {
          try {
            const info = await stageLocalFile(local, 'video');
            const auth = await sign(blossomAuthTemplate(info.sha256));
            const uploaded = await sendToBackground({ type: 'upload-image', sessionId: msg.sessionId, url: '', sha256: info.sha256, auth: encodeAuthHeader(auth), kind: 'video' });
            const meta = localMeta.get(img);
            return { url: uploaded.url, mime: info.mime, sha256: info.sha256, ...(meta?.dim ? { dim: meta.dim } : {}), size: info.size };
          } catch (e) {
            throw new Error(`Video upload failed: ${(e as Error).message}`);
          }
        }
        const found = await videoOf(img);
        const watch = `▶ Video: https://x.com/i/status/${img.statusId ?? statusIdFromUrl(post.sourceUrl) ?? ''}`;
        if (!found.ok) {
          if (!img.url) throw new Error(`Video not found (${found.why}); untick it`);
          videoLinks.push(watch);
          return prepareImage({ url: img.url, alt: img.alt });
        }
        const meta = { image: img.url || undefined, alt: img.alt };
        const original = { url: found.url, mime: 'video/mp4', dim: found.dim, size: found.size, ...meta };
        if (!reupload.checked) return original;
        try {
          const info = await sendToBackground({ type: 'fetch-image', sessionId: msg.sessionId, url: found.url, kind: 'video' });
          const auth = await sign(blossomAuthTemplate(info.sha256));
          const uploaded = await sendToBackground({ type: 'upload-image', sessionId: msg.sessionId, url: found.url, sha256: info.sha256, auth: encodeAuthHeader(auth), kind: 'video' });
          return { url: uploaded.url, mime: info.mime, sha256: info.sha256, dim: found.dim, size: info.size, ...meta };
        } catch (e) {
          if (window.confirm(`Video upload failed: ${(e as Error).message}\n\nUse the original video URL (on X's servers) instead?`)) return original;
          throw new Error(`Video upload failed: ${(e as Error).message}`);
        }
      };

      const prepareImage = async (img: ExtractedImage): Promise<PostImage> => {
        // a video first: the generic path below would publish its poster as if it were the video
        if (img.kind) return prepareVideo(img);
        const local = localFiles.get(img);
        if (local) {
          try {
            const info = await stageLocalFile(local);
            const auth = await sign(blossomAuthTemplate(info.sha256));
            const uploaded = await sendToBackground({ type: 'upload-image', sessionId: msg.sessionId, url: '', sha256: info.sha256, auth: encodeAuthHeader(auth) });
            return { url: uploaded.url, mime: info.mime, sha256: info.sha256, dim: info.dim, alt: img.alt };
          } catch (e) {
            throw new Error(`Image upload failed: ${(e as Error).message}`);
          }
        }
        if (!reupload.checked && !pasted.has(img)) {
          if (img.url.startsWith('blob:')) throw new Error('This image only exists in the page; enable re-upload or untick it');
          return { url: img.url, alt: img.alt };
        }
        try {
          const url = await backgroundFetchableUrl(img.url);
          const info = await sendToBackground({ type: 'fetch-image', sessionId: msg.sessionId, url });
          const auth = await sign(blossomAuthTemplate(info.sha256));
          const uploaded = await sendToBackground({ type: 'upload-image', sessionId: msg.sessionId, url, sha256: info.sha256, auth: encodeAuthHeader(auth) });
          return { url: uploaded.url, mime: info.mime, sha256: info.sha256, dim: info.dim, alt: img.alt };
        } catch (e) {
          // a page-local blob: URL is useless to anyone else, so there's no fallback for it
          if (!img.url.startsWith('blob:') && window.confirm(`Image upload failed: ${(e as Error).message}\n\nUse the original image URL instead?`)) {
            return { url: img.url, alt: img.alt };
          }
          throw new Error(`Image upload failed: ${(e as Error).message}`);
        }
      };

      // the latest result per relay, so a retry updates the list in place
      let shown: RelayResult[] = [];
      let published: Event | null = null;
      const retryBtn = h('button', { class: 'link', textContent: '' });
      // skipped relays that keep failing (PLAN-DEADRELAYS), said under the results
      let relayNote = '';
      const renderResults = (list: RelayResult[]) => {
        shown = shown.length ? shown.map((r) => list.find((n) => n.relay === r.relay) ?? r) : list;
        results.replaceChildren(...shown.map((r) => h('li', { class: r.ok ? 'ok' : 'error', textContent: `${r.ok ? '✓' : '✗'} ${r.relay}${r.ok ? '' : ` — ${r.message}`}` })));
        const again = shown.filter(retryable);
        if (published && again.length) {
          retryBtn.textContent = `Retry ${again.length} failed ${again.length === 1 ? 'relay' : 'relays'}`;
          results.append(h('li', {}, retryBtn));
        }
        if (relayNote) results.append(h('li', { class: 'note', textContent: relayNote }));
      };
      let outcome: Extract<PillState, { kind: 'published' }> | null = null;
      const showOutcome = () => {
        if (outcome && shown.some((r) => r.ok)) step({ ...outcome, results: shown });
        else step({ kind: 'rejected', results: shown });
      };
      let retrying = false;
      // the composer's link and the pill's Retry share this
      const retry = async () => {
        const again = shown.filter(retryable).map((r) => r.relay);
        if (!published || !again.length || retrying) return;
        retrying = retryBtn.disabled = true;
        retryBtn.textContent = 'Retrying…';
        step({ kind: 'retrying', count: again.length });
        try {
          renderResults((await sendToBackground({ type: 'republish', sessionId: msg.sessionId, event: published, relays: again, sourceUrl: post.sourceUrl })).results);
          // the status line said "Retrying…"
          if (shown.some((r) => r.ok)) showPublished();
          else setStatus(`No relay accepted the ${art ? 'article' : 'note'}.`, 'error');
          showOutcome();
        } catch (e) {
          setStatus((e as Error).message, 'error');
          renderResults([]);
          step({ kind: 'error', message: (e as Error).message });
        } finally {
          retrying = retryBtn.disabled = false;
          if (hidden) close();
        }
      };
      retryBtn.addEventListener('click', () => void retry());

      const showPublished = () => {
        if (!outcome) return;
        done = true;
        status.className = 'status ok';
        status.replaceChildren(
          'Published! ',
          h('a', { href: outcome.link.href, target: '_blank', rel: 'noopener', textContent: outcome.link.label }),
          ' ',
          h('button', { class: 'link', textContent: outcome.copyLabel, onclick: () => void navigator.clipboard.writeText(outcome!.ref) }),
        );
        publishBtn.textContent = 'Done';
        textarea.readOnly = titleInput.readOnly = summaryInput.readOnly = true;
      };

      let busy = false;
      let done = false;
      publishBtn.addEventListener('click', async () => {
        if (working()) return;
        if (done) return close();
        if (art && (!titleInput.value.trim() || !textarea.value.trim())) return setStatus('The article needs a title and text', 'error');
        const activeQuote = quoteNevent && quoteByNevent.checked ? quoteNevent : null;
        if (!textarea.value.trim() && !selected.size && !activeQuote) return setStatus('Nothing to post', 'error');
        busy = true;
        minimise();
        textarea.readOnly = titleInput.readOnly = summaryInput.readOnly = true;
        addMediaBtn.disabled = true;
        tagsUi.setReadOnly(true);
        publishBtn.disabled = true;
        publishBtn.classList.add('busy');
        results.replaceChildren();
        try {
          if (!pubkey) {
            const err = await connect();
            if (err) throw new Error(err);
          }
          const prepared = new Map<ExtractedImage, PostImage>();
          videoLinks = [];
          for (const img of images.filter((i) => selected.has(i))) {
            step({ kind: 'uploading', index: prepared.size + 1, count: selected.size });
            prepared.set(img, await prepareImage(img));
            if (closed) return;
          }
          // the setting as it is now; a link pasted after opening is cleaned too
          const cleanNow = cleanXLinksOn(await settingsItem.getValue()) ? cleanXLinks : (t: string) => t;
          // a video that couldn't be copied: its poster goes out, and a line to watch it on X
          const text = [cleanNow(textarea.value), ...new Set(videoLinks)].filter(Boolean).join('\n\n');
          let template: EventTemplate;
          if (art) {
            // @mentions become nostr:npub1… in the title, summary and body before the event is built (goal #8297)
            const mappedTitle = await mapMentions(cleanNow(titleInput.value));
            const mappedSummary = await mapMentions(cleanNow(summaryInput.value));
            const mappedBody = await mapMentions(text);
            template = articleTemplate({
              article: art,
              postImages: post.images,
              prepared,
              title: mappedTitle.text,
              summary: mappedSummary.text,
              markdown: mappedBody.text,
              sourceUrl: post.sourceUrl,
              appendSource: appendSource.checked,
              tags: tagsUi.tags(),
              pubkeys: [...mappedBody.pubkeys, ...mappedTitle.pubkeys, ...mappedSummary.pubkeys],
            });
          } else {
            // a thread's markers become its images' final URLs, each under its tweet (PLAN-THREADS §4)
            const placed = post.inlineImages ? placeImages(text, post.images.map((i) => prepared.get(i)?.url ?? null)) : { text, placed: [] };
            // mapped after the images are placed, so a thread's markers are matched on the untouched text
            const mapped = await mapMentions(placed.text);
            // a synced quoted post: the note carries its nevent as a NIP-18 quote, no screenshot (goal #8819)
            const quotedText = activeQuote ? `${mapped.text}\n\nnostr:${activeQuote}` : mapped.text;
            template = buildNote({
              text: quotedText,
              inlined: placed.placed,
              images: [...prepared.values()],
              sourceUrl: post.sourceUrl,
              appendSource: appendSource.checked,
              tags: tagsUi.tags(),
              pubkeys: mapped.pubkeys,
              quoteRef: activeQuote ?? undefined,
              hashtagLine: hashtagLineOn(await settingsItem.getValue()),
            });
          }
          if (settings.debug) debugPre.textContent = JSON.stringify(template, null, 2);
          step({ kind: 'signing' });
          const event = await sign(template);
          if (closed) return;
          step({ kind: 'publishing' });
          const res = await sendToBackground({ type: 'publish', sessionId: msg.sessionId, event, sourceUrl: post.sourceUrl, text });
          shown = [];
          published = event;
          relayNote = relayNotice(res.skipped ?? [], res.source, !!res.overridden);
          const ref = res.naddr ?? res.nevent;
          // notes open in RipleyOS's Nostr app; it has no article (naddr) route yet, so articles stay on njump
          outcome = {
            kind: 'published',
            results: [],
            link: res.naddr ? { href: `https://njump.me/${ref}`, label: 'View on njump' } : { href: `https://app.ros.rip/nostr/note/${ref}`, label: 'View on ros.rip' },
            ref,
            copyLabel: res.naddr ? 'Copy naddr' : 'Copy nevent',
          };
          renderResults(res.results);
          if (res.results.some((r) => r.ok)) showPublished();
          else setStatus(`No relay accepted the ${art ? 'article' : 'note'}.`, 'error');
          showOutcome();
        } catch (e) {
          setStatus((e as Error).message, 'error');
          step({ kind: 'error', message: (e as Error).message });
        } finally {
          if (!done) {
            textarea.readOnly = titleInput.readOnly = summaryInput.readOnly = false;
            addMediaBtn.disabled = false;
            tagsUi.setReadOnly(false);
          }
          busy = false;
          publishBtn.classList.remove('busy');
          publishBtn.disabled = false;
          if (hidden) close();
        }
      });
    },
    onRemove() {
      autoClose?.cancel();
      dock.release(instance);
      closed = true;
      for (const img of pasted.keys()) {
        if (img.url.startsWith('blob:')) URL.revokeObjectURL(img.url);
        if (img.mp4?.startsWith('blob:')) URL.revokeObjectURL(img.mp4);
      }
      pasted.clear();
      localFiles.clear();
      localMeta.clear();
      unwatchScroll();
      void sendToBackground({ type: 'close-session', sessionId: msg.sessionId }).catch(() => {});
      // a composer replacing this one takes the focus after this
      restoreFocus();
    },
  });
  try {
    ui.mount();
  } catch (e) {
    unwatchScroll();
    ui.remove();
    throw e;
  }
  return instance;
}
