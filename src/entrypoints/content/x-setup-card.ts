import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { npubEncode } from 'nostr-tools/nip19';
import { ownStatusId } from '../../extractors/x';
import { HANDLE_RE, normalizeHandle } from '../../identity/envelope';
import { containsNpub } from '../../identity/nostr';
import { sendToBackground } from '../../messaging';
import { myHandleItem, pubkeyItem, setupCardItem, xmrSettingsItem, xoButtonOn } from '../../settings';
import { APP_TAB_PROFILE_LINK, TEXT, TWEET, authorLink, isNestedArticle, isOwn } from '../../dom/selectors';

/**
 * The setup card on X (PLAN-XOREACH): until the Monero identity is complete, a small card asks for the minute
 * it takes. A launcher only: its one button has the background open setup.html, an extension page, where the
 * key, address and proof tweet are done; nothing here signs. While the handle isn't proven, it also spots the
 * user's own proof tweet on the page and tells the background, for setup.html to fill in (a suggestion only:
 * linking still checks the tweet on X).
 */

export const CARD_TAG = 'xmradar-setup-card';
export const SNOOZE_MS = 7 * 86_400_000;
const SHOW_AFTER_MS = 5000;
const SPOT_EVERY_MS = 3000;

export type CardPref = { snoozedUntil?: number; dismissed?: boolean; nudged?: boolean };

/** Whether the card may show, before asking the background whether setup is complete. */
export const cardAllowed = (xoOn: boolean, pref: CardPref, now: number) => xoOn && !pref.dismissed && (pref.snoozedUntil ?? 0) <= now;

/** Whether the one-time contextual nudge after sending an xo may show (never unsolicited on page load). */
export const nudgeAllowed = (xoOn: boolean, pref: CardPref, now: number) => cardAllowed(xoOn, pref, now) && !pref.nudged;

const NAV_RESERVED = new Set([
  'home', 'explore', 'notifications', 'messages', 'i', 'settings', 'search', 'compose',
  'login', 'logout', 'signup', 'tos', 'privacy', 'jobs', 'communities', 'lists', 'bookmarks', 'hashtag',
]);

/** The signed-in user's handle from X's side nav (the Profile link), or null. Only a pre-fill. */
export function handleFromNav(doc: Document): string | null {
  const legacyHref = doc.querySelector<HTMLAnchorElement>(APP_TAB_PROFILE_LINK)?.getAttribute('href') ?? '';
  const legacyH = legacyHref.split('/')[1] ?? '';
  if (HANDLE_RE.test(legacyH)) return legacyH;
  // 2026-12 DOM: side nav links have no AppTabBar_Profile_Link testid; the Profile item is the nav link
  // pointing to a single non-reserved handle segment (`/<handle>`).
  const navLinks = [...doc.querySelectorAll<HTMLAnchorElement>('nav a[href^="/"]')].filter((a) => {
    const href = a.getAttribute('href') ?? '';
    const m = /^\/([A-Za-z0-9_]{1,15})\/?$/.exec(href);
    return !!m && HANDLE_RE.test(m[1]!) && !NAV_RESERVED.has(m[1]!.toLowerCase());
  });
  const preferred = navLinks.find((a) => /^profile$/i.test(a.getAttribute('aria-label') ?? '')) ?? navLinks[0];
  const h = preferred?.getAttribute('href')?.split('/')[1] ?? '';
  return HANDLE_RE.test(h) ? h : null;
}

/** The status id of a post by `handle` on the page whose text carries `npub` as a whole word, or null. */
export function findProofTweet(doc: Document, handle: string, npub: string): string | null {
  const want = normalizeHandle(handle);
  for (const a of doc.querySelectorAll(TWEET)) {
    if (isNestedArticle(a)) continue;
    const author = authorLink(a)?.getAttribute('href')?.split('/')[1] ?? '';
    if (normalizeHandle(author) !== want) continue;
    const text = [...a.querySelectorAll(TEXT)].filter((el) => isOwn(a, el)).map((t) => t.textContent ?? '').join('\n');
    if (!containsNpub(text, npub)) continue;
    const id = ownStatusId(a);
    if (id) return id;
  }
  return null;
}

const STYLE = `
:host { all: initial; position: fixed; right: 20px; bottom: 84px; z-index: 2147483000; }
.card { font: 14px/1.4 system-ui, -apple-system, sans-serif; width: min(300px, calc(100vw - 24px)); box-sizing: border-box; padding: 14px 16px; border-radius: 16px;
  background: var(--bg, #fff); color: var(--fg, #0f1419); border: 1px solid var(--line, rgba(0,0,0,.08)); box-shadow: 0 8px 28px rgba(0,0,0,.18); position: relative; }
strong { display: block; font-size: 15px; margin: 0 22px 4px 0; }
p { margin: 0 0 12px; opacity: .85; }
.row { display: flex; gap: 8px; align-items: center; }
button { font: inherit; cursor: pointer; border-radius: 999px; border: 0; padding: 7px 14px; }
button:focus-visible { outline: 2px solid #a77bf5; outline-offset: 2px; }
.go { background: #c2410c; color: #fff; font-weight: 700; }
.later { background: transparent; color: inherit; opacity: .8; }
.x { position: absolute; top: 8px; right: 8px; background: transparent; color: inherit; padding: 4px 8px; opacity: .7; }
@media (max-width: 600px) { :host { right: 12px; left: 12px; bottom: 72px; } .card { width: 100%; } }
`;

function isDarkPage(doc: Document): boolean {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(doc.defaultView?.getComputedStyle(doc.body).backgroundColor ?? '');
  if (m) return Number(m[1]) + Number(m[2]) + Number(m[3]) < 384;
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
}

function cardEl(doc: Document, text: { title: string; body: string }, on: { go(): void; later(): void; close(): void }): HTMLElement {
  const host = doc.createElement(CARD_TAG);
  const root = host.attachShadow({ mode: 'closed' });
  const dark = isDarkPage(doc);
  const style = doc.createElement('style');
  style.textContent =
    STYLE +
    (dark
      ? '.card { --bg: #16181c; --fg: #e7e9ea; --line: rgba(255,255,255,.12); }'
      : '.card { --bg: #fff; --fg: #0f1419; --line: rgba(0,0,0,.08); }');
  const card = doc.createElement('div');
  card.className = 'card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', text.title);
  const title = doc.createElement('strong');
  title.textContent = text.title;
  const body = doc.createElement('p');
  body.textContent = text.body;
  const row = doc.createElement('div');
  row.className = 'row';
  const mk = (cls: string, label: string, fn: () => void, aria?: string) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = label;
    if (aria) b.setAttribute('aria-label', aria);
    // only the user's own clicks: the page can't press these for them
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.isTrusted) fn();
    });
    return b;
  };
  row.append(mk('go', 'Optional setup', on.go), mk('later', 'Just browse', on.close));
  card.append(mk('x', '×', on.close, 'Don’t show again'), title, body, row);
  root.append(style, card);
  return host;
}

const NUDGE_TEXT = {
  title: 'Your xo is sent',
  body: 'Viewing badges and browsing already work without setup. Add an optional Monero identity if you want your xos to count or to show your own tip badge.',
};

let complete: boolean | null = null;
let showNudge: (() => void) | null = null;

/** After an xo is sent: at most once, while setup isn't complete and not dismissed, offer optional setup. */
export function noteXoSent() {
  if (complete === false) showNudge?.();
}

export function startSetupCard(ctx: ContentScriptContext) {
  let card: HTMLElement | null = null;
  const remove = () => {
    card?.remove();
    card = null;
  };
  const open = () => {
    remove();
    void sendToBackground({ type: 'open-setup', handleHint: handleFromNav(document) ?? undefined }).catch(() => {});
  };
  const close = async () => {
    remove();
    await setupCardItem.setValue({ ...(await setupCardItem.getValue()), dismissed: true });
  };
  const show = (text: typeof NUDGE_TEXT) => {
    if (card || !ctx.isValid) return;
    card = cardEl(document, text, { go: open, later: () => void close(), close: () => void close() });
    document.body.append(card);
  };

  // Passive check only: never auto-pop a setup nag on X page load. Only records completion state
  // so the proof-tweet spotter and contextual post-xo offer know whether setup is already done.
  async function check() {
    const r = await sendToBackground({ type: 'setup-card-state' }).catch(() => null);
    if (!r) return;
    complete = r.complete;
    if (complete) remove();
  }
  showNudge = () =>
    void Promise.all([xmrSettingsItem.getValue(), setupCardItem.getValue()]).then(async ([s, pref]) => {
      if (!ctx.isValid || card || !nudgeAllowed(xoButtonOn(s), pref, Date.now())) return;
      await setupCardItem.setValue({ ...pref, nudged: true });
      show(NUDGE_TEXT);
    });
  ctx.setTimeout(() => void check(), SHOW_AFTER_MS);
  // setup finished elsewhere (setup.html, Options): dismiss any open card
  const recheck = () => {
    if (!ctx.isValid) return;
    void sendToBackground({ type: 'setup-card-state' }).then((r) => {
      if (!ctx.isValid) return;
      complete = r.complete;
      if (r.complete) remove();
    }, () => {});
  };
  const unwatchHandle = myHandleItem.watch(recheck);
  const unwatchPubkey = pubkeyItem.watch(recheck);
  ctx.onInvalidated(() => {
    unwatchHandle();
    unwatchPubkey();
    remove();
    showNudge = null;
  });

  // the proof tweet spotter: only while the handle isn't proven, and only for the current key and handle
  let told = '';
  ctx.setInterval(() => {
    if (document.hidden || complete !== false || !ctx.isValid) return;
    void Promise.all([pubkeyItem.getValue(), myHandleItem.getValue()]).then(([pk, mine]) => {
      if (!ctx.isValid || !pk || !/^[0-9a-f]{64}$/.test(pk) || !mine || mine.proven) return;
      const id = findProofTweet(document, mine.handle, npubEncode(pk));
      if (!id || id === told) return;
      told = id;
      void sendToBackground({ type: 'proof-tweet-seen', handle: normalizeHandle(mine.handle), statusId: id }).catch(() => {});
    });
  }, SPOT_EVERY_MS);
}
