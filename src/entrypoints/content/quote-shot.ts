import { pngBlob } from '../../capture/quote-shot';
import type { ExtractedImage } from '../../extractors/types';
import { hideForShot, quoteAlt, quoteBox } from '../../extractors/x-quote';
import { sendToBackground } from '../../messaging';

/** XMRadar's own overlays plus open/closing X menus, hidden while the tab is captured so none ends up in the picture */
const OVERLAYS = 'xmradar-ui, xmradar-tip, xmradar-site, xmradar-receipt, xmradar-synced, xmradar-badge, xmradar-setup-card, [data-xmradar-ring], [data-xmradar="write-panel"], [role="menu"]';
const ANSWER_MS = 3000;

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/**
 * Hidden inline, and inside an open shadow root as well: WXT's UIs (the pill, the tip popup) reset their
 * host with `:host{all:initial !important}`, which beats any style from the page (PLAN-SHOTOVERLAYS).
 * A rule added after it in the same root wins. On a failure part-way, what was hidden is put back.
 */
export function hideOverlays(doc: Document): () => void {
  const undo: (() => void)[] = [];
  // each step on its own, so one that fails doesn't leave the rest hidden
  const restore = () =>
    undo
      .splice(0)
      .reverse()
      .forEach((f) => {
        try {
          f();
        } catch {}
      });
  try {
    for (const el of doc.querySelectorAll<HTMLElement>(OVERLAYS)) {
      const before = el.getAttribute('style');
      undo.push(() => (before === null ? el.removeAttribute('style') : el.setAttribute('style', before)));
      el.style.setProperty('transition', 'none', 'important');
      el.style.setProperty('visibility', 'hidden', 'important');
      if (el.shadowRoot) {
        const rule = doc.createElement('style');
        rule.textContent = ':host{visibility:hidden !important}';
        undo.push(() => rule.remove());
        el.shadowRoot.append(rule);
      }
    }
  } catch (e) {
    restore();
    throw e;
  }
  return restore;
}

const inView = (r: DOMRect) => r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth;

export type QuoteShot = { image: ExtractedImage; size: number } | { error: string } | null;

/**
 * The opened tweet's quoted post as a picture (PLAN-QUOTESHOT), or null when it quotes nothing. Taken
 * before the composer appears; the quote's time and X's labels, and XMRadar's overlays, are hidden only
 * for the capture and always put back.
 *
 * When the quoted post is already synced to Nostr the composer quotes its nevent instead (goal #8819)
 * and never calls this — the skip happens at the call site (composer's `quoted && !quoteNevent`), so
 * nothing here needs to know about nevents.
 */
export async function takeQuoteShot(article: Element, sessionId: string, opts?: { restoreScroll?: boolean }): Promise<QuoteShot> {
  const box = quoteBox(article);
  if (!box) return null;
  // a pinch zoom makes the page's measurements differ from the captured pixels
  if ((visualViewport?.scale ?? 1) !== 1) return { error: 'the page is zoomed in' };
  let savedScroll: { x: number; y: number } | null = null;
  if (!inView(box.getBoundingClientRect())) {
    if (opts?.restoreScroll) savedScroll = { x: scrollX, y: scrollY };
    box.scrollIntoView({ block: 'center' });
    await frame();
    await frame();
  }
  const alt = quoteAlt(box);
  let restoreOverlays = () => {};
  let restoreBox = () => {};
  let switched = false;
  let restored = false;
  const onVisibility = () => (switched ||= document.visibilityState !== 'visible');
  const restore = () => {
    if (restored) return;
    restored = true;
    restoreBox();
    restoreOverlays();
    if (savedScroll) scrollTo(savedScroll.x, savedScroll.y);
    document.removeEventListener('visibilitychange', onVisibility);
    removeEventListener('pagehide', restore);
  };
  document.addEventListener('visibilitychange', onVisibility);
  addEventListener('pagehide', restore);
  try {
    // inside the try, so a failure while hiding still puts back what was hidden
    restoreOverlays = hideOverlays(document);
    restoreBox = hideForShot(box);
    // Two rAFs guarantee the compositor has painted the hidden state before captureVisibleTab grabs pixels
    await frame();
    await frame();
    const r = box.getBoundingClientRect();
    const answer = sendToBackground({
      type: 'capture-quote',
      sessionId,
      rect: { x: r.left, y: r.top, width: r.width, height: r.height },
      view: { width: innerWidth, height: innerHeight },
      client: { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight },
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('no answer')), ANSWER_MS)));
    const { dataUrl } = await Promise.race([answer, late]).finally(() => clearTimeout(timer));
    // the tab left the screen during the capture: the picture may show something else
    if (switched || document.visibilityState !== 'visible') return { error: 'the tab was switched during the capture' };
    const blob = pngBlob(dataUrl);
    if (!blob) return { error: 'not a picture' };
    return { image: { url: URL.createObjectURL(blob), alt }, size: blob.size };
  } catch (e) {
    return { error: (e as Error).message };
  } finally {
    restore();
  }
}
