import { htmlToText } from "./html-to-text";
import { HANDLE_SPAN, NAME, QUOTE, TEXT, USER_ROW } from "../dom/selectors";

/**
 * A quote tweet's quoted post as a picture (PLAN-QUOTESHOT): the box X draws for it, the words for the
 * picture's description, and what's hidden while it's captured (the time, which shows the viewer's time
 * zone or when they looked, and X's own labels, which show their interface language).
 */

const ALT_GRAPHEMES = 400;

/** The quoted post's box in the tweet: a role=link box with its own author line, not one inside another quote. */
export function quoteBox(article: Element): HTMLElement | null {
  for (const box of article.querySelectorAll<HTMLElement>(QUOTE)) {
    const outer = box.parentElement?.closest(QUOTE);
    if (outer && article.contains(outer)) continue;
    if (box.querySelector(USER_ROW) || box.querySelector(NAME)) return box;
  }
  return null;
}

const QUOTED_STATUS_RE =
  /^(?:https?:\/\/(?:(?:www|mobile|m)\.)?(?:x|twitter)\.com)?\/[A-Za-z0-9_]{1,15}\/status\/(\d{1,20})(?:\/(?:history|(?:photo|video)\/\d+))?\/?(?:[?#]|$)/i;

/**
 * The quoted post's status id (goal #8819): from the embedded quote box's own status link — its
 * `data-href` on the 2026-12 DOM, or its own `/<user>/status/<id>` permalink anchor (outside tweet
 * text, preferring `<time>`) on the legacy DOM. Null when the tweet quotes nothing, so a plain
 * tweet never resolves an id and can never self-quote its own synced nevent.
 */
export function quotedStatusId(article: Element): string | null {
  const box = quoteBox(article);
  if (!box) return null;
  const direct = QUOTED_STATUS_RE.exec(box.getAttribute('data-href') ?? '');
  if (direct) return direct[1]!;
  const links = [...box.querySelectorAll('a[href*="/status/"]')].filter(
    (a) => a.closest(QUOTE) === box && !a.closest(TEXT) && QUOTED_STATUS_RE.test(a.getAttribute('href') ?? ''),
  );
  const pick = links.find((a) => a.querySelector('time')) ?? links[0];
  return pick ? QUOTED_STATUS_RE.exec(pick.getAttribute('href') ?? '')![1]! : null;
}

/** the box's own parts, not a quote nested inside it */
const ownIn = (box: Element, el: Element) =>
  el.parentElement?.closest(QUOTE) === box || el.closest(QUOTE) === box;

const isSeparator = (t: string) => /^[\s·•]*$/.test(t);

/** A text node that may show: the author's name and @handle (not the time), or the post's own text. */
function allowed(box: Element, node: Text): boolean {
  const el = node.parentElement;
  if (!el || !ownIn(box, el)) return false;
  if (el.closest(TEXT)) return true;
  if (el.closest("time")) return false;
  // legacy DOM: inside User-Name only the first block (display name) and the @handle
  const userRow = el.closest(USER_ROW);
  if (userRow) {
    if (userRow.firstElementChild?.contains(el)) return !isSeparator(node.data);
    return /^@[A-Za-z0-9_]{1,15}$/.test(node.data.trim());
  }
  // 2026-12 DOM: display-name block carries only the display name; @handle sits in HANDLE_SPAN
  if (el.closest(NAME)) return !isSeparator(node.data);
  return !!el.closest(HANDLE_SPAN) && /^@[A-Za-z0-9_]{1,15}$/.test(node.data.trim());
}

const graphemes = (s: string) =>
  [
    ...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(s),
  ].map((x) => x.segment);

/** "Quoted post by Name @handle: text", with no time and no URL, cut at 400 characters. */
export function quoteAlt(box: Element): string {
  const legacyRow = [...box.querySelectorAll(USER_ROW)].find((n) => ownIn(box, n));
  let who = "";
  if (legacyRow) {
    who = textNodes(legacyRow)
      .filter((t) => allowed(box, t))
      .map((t) => t.data.trim())
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ");
  } else {
    const nameEl = [...box.querySelectorAll(NAME)].find((n) => ownIn(box, n));
    const handleEl = [...box.querySelectorAll(HANDLE_SPAN)].find(
      (h) => ownIn(box, h) && !h.closest(TEXT) && /^@[A-Za-z0-9_]{1,15}$/.test((h.textContent ?? "").trim()),
    );
    who = [nameEl?.textContent?.trim() ?? "", handleEl?.textContent?.trim() ?? ""]
      .filter((t) => t && !isSeparator(t))
      .join(" ");
  }
  const textEl = [...box.querySelectorAll(TEXT)].find((n) => ownIn(box, n));
  // links as their words: the description never carries a URL
  // X's "Show more" and buttons aren't the post's words
  const words = textEl?.cloneNode(true) as Element | undefined;
  words
    ?.querySelectorAll('[data-testid="tweet-text-show-more-link"], button, [role="button"]')
    .forEach((el) => el.remove());
  const text = words
    ? htmlToText(words, { link: () => null, inlineDivs: true })
        .replace(/https?:\/\/\S+/g, "")
        .replace(/\s+/g, " ")
        .trim()
    : "";
  const alt = `Quoted post${who ? ` by ${who}` : ""}${text ? `: ${text}` : ""}`;
  const g = graphemes(alt);
  return g.length > ALT_GRAPHEMES
    ? `${g.slice(0, ALT_GRAPHEMES).join("").trimEnd()}…`
    : alt;
}

function textNodes(root: Node): Text[] {
  const out: Text[] = [];
  const walker = (root.ownerDocument ?? (root as Document)).createTreeWalker(
    root,
    4 /* SHOW_TEXT */,
  );
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text);
  return out;
}

/**
 * Hides everything in the box but the author's name and @handle, the post's text and its pictures: the
 * time, "·", buttons and every other label, and any quote nested inside. `visibility` keeps the layout.
 * A label sharing an element with allowed words is wrapped in a span of its own, so hiding it never hides
 * them. Returns a restore that puts back each change exactly, once.
 */
export function hideForShot(box: HTMLElement): () => void {
  const doc = box.ownerDocument;
  const undo: (() => void)[] = [];
  const hidden = new Set<HTMLElement>();
  const hide = (el: HTMLElement) => {
    if (hidden.has(el)) return;
    hidden.add(el);
    // the attribute as it was, word for word
    const before = el.getAttribute("style");
    el.style.setProperty("visibility", "hidden", "important");
    undo.push(() =>
      before === null
        ? el.removeAttribute("style")
        : el.setAttribute("style", before),
    );
  };
  const restore = () => {
    for (const f of undo.reverse()) f();
    undo.length = 0;
  };
  try {
    hideAll();
  } catch (e) {
    // a partial hide is put back before the error goes on
    restore();
    throw e;
  }
  let restored = false;
  return () => {
    if (restored) return;
    restored = true;
    restore();
  };

  function hideAll() {
    // a nested quote goes whole: its author, text and pictures aren't this post's
    for (const inner of box.querySelectorAll<HTMLElement>(QUOTE))
      if (inner !== box && inner.parentElement?.closest(QUOTE) === box)
        hide(inner);
    // X's controls, a link or a button: "Show more" can be either
    for (const el of box.querySelectorAll<HTMLElement>(
      'time, button, [role="button"], [data-testid="tweet-text-show-more-link"]',
    ))
      if (ownIn(box, el)) hide(el);
    // 2026-12 X: the quote timestamp sits in a middot-prefixed span wrapping a /status/ link (no <time> tag)
    for (const el of box.querySelectorAll<HTMLElement>('span:has(> a[href*="/status/"])'))
      if (ownIn(box, el) && !el.closest(TEXT)) hide(el);
    for (const node of textNodes(box)) {
      if (!node.data.trim() || allowed(box, node)) continue;
      const parent = node.parentElement;
      if (!parent || !ownIn(box, parent) || hidden.has(parent)) continue;
      // the parent holds only this text: hide it; else give the text a span of its own
      if (parent !== box && parent.textContent === node.data) {
        hide(parent);
        continue;
      }
      const span = doc.createElement("span");
      node.replaceWith(span);
      span.append(node);
      hide(span);
      undo.push(() => span.replaceWith(node));
    }
  }
}
