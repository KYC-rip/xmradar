/**
 * Central X (x.com) DOM selector map.
 *
 * X replaced its legacy `data-testid` timeline DOM in 2026-12 with Tailwind-classed, aria-labelled
 * semantic markup: legacy timeline testids (`tweet`, `tweetText`, `User-Name`, `reply`, `retweet`,
 * `like`, `show-more`, `cellInnerDiv`, `primaryColumn`, `AppTabBar_*`, `SideNav`) and `<time>`
 * elements return 0 matches on the new frontend.
 *
 * Selectors here are dual-mode where needed so both the 2026-12 DOM and legacy/offline markup work.
 * Prefer structural tags and stable data attributes (`data-href`, `data-engagement-action`,
 * `data-icon`, `data-slot`) over localized aria-labels or Tailwind utility fragments.
 */

// ---------------------------------------------------------------- live-DOM anchors (2026-12)

/** Tweet root: bare `<article>` (no `data-testid="tweet"` on the new DOM). */
export const TWEET = 'article';

/** Nearest tweet article that is NOT a nested X Article reading view. */
export const TWEET_BODY = 'article:not([data-testid="twitterArticleReadView"])';

/** Wrapper X puts around each timeline tweet (parent of `<article>`): `div[role=link|article][data-href="/<user>/status/<id>"]`. */
export const TWEET_WRAPPER = 'div[role="link"][data-href], div[role="article"][data-href]';

/** Quoted-tweet container on the 2026-12 DOM. */
export const EMBEDDED_TWEET = '[data-slot="embedded-tweet-frame"]';

/** Quoted-tweet box (both 2026-12 embedded frame and legacy `div[role="link"]`). */
export const QUOTE = `${EMBEDDED_TWEET}, div[role="link"]`;

/**
 * Tweet text block (2026-12: `div[class*="whitespace-pre-wrap"][dir]:not([class*="text-secondary"])`;
 * legacy: `div[data-testid="tweetText"]`).
 * Note: `[lang]` is omitted because X only sets it when language detection fires; `text-secondary`
 * excludes sub-labels such as `"Automated by @handle"` that sit above the post body.
 */
export const TEXT =
  'div[class*="whitespace-pre-wrap"][dir]:not([class*="text-secondary"]), div[data-testid="tweetText"]';

/** Author display name (2026-12: `div[class*="font-semibold"][dir="auto"]`; legacy: `span` inside `User-Name`). */
export const NAME = 'div[class*="font-semibold"][dir="auto"], div[data-testid="User-Name"] span';

/** Legacy author row (`User-Name` block). */
export const USER_ROW = '[data-testid="User-Name"]';

/** `@handle` span inside an author row or profile header. */
export const HANDLE_SPAN = 'span[dir="ltr"]';

/** Media tile (2026-12 photos: `[data-engagement-action="media"]`, videos: `[data-press-control]:has(video)` / `video`; legacy: `div[data-testid="tweetPhoto"]`). */
export const MEDIA = '[data-engagement-action="media"], div[data-testid="tweetPhoto"], [data-press-control]:has(video), video';

/** Visible avatar element (2026-12: `.x-avatar`; legacy: `Tweet-User-Avatar`; fallback: `img[alt^="@"]`). */
export const AVATAR = '.x-avatar, [data-testid="Tweet-User-Avatar"], img[alt^="@"]';

/** Timeline/thread list row (2026-12: `li[data-index]`; legacy: `div[data-testid="cellInnerDiv"]`). */
export const CELL = 'li[data-index], div[data-testid="cellInnerDiv"]';

/** Engagement counts aggregate (`aria-label="5 replies, 10 reposts, 130 likes, …"`). */
export const ENGAGEMENT_GROUP = 'div[role="group"][aria-label]';

/** Locale-independent action-bar buttons, with legacy testid and aria-label fallbacks. */
export const REPLY_ACTION = '[data-engagement-action="reply"] button, [data-testid="reply"], button[aria-label*="Reply" i]';
export const SHARE_BUTTON =
  'button[data-engagement-action="share"], button[aria-haspopup="menu"]:not([data-testid]), button[aria-label*="share" i]:not([data-testid])';

/** Like/unlike state markers in the action bar (locale-independent `aria-pressed` + legacy testids). */
export const LIKE_STATE = '[data-testid="like"], [data-engagement-action="like"] button[aria-pressed="false"]';
export const UNLIKE_STATE = '[data-testid="unlike"], [data-engagement-action="like"] button[aria-pressed="true"]';

/** Top-right "More" menu trigger on a post (legacy `caret` or untagged menu trigger outside the action bar). */
export const CARET = '[data-testid="caret"], button[aria-haspopup="menu"]:not([data-engagement-action])';

/** Pin icon of a pinned post's header row (2026-12 `data-icon`, locale-independent). */
export const PINNED_ICON = 'svg[data-icon="icon-pin-fill"]';

/** Legacy pinned social-context row and SVG path prefix (locale-independent). */
export const PIN_PATH = '[data-testid="socialContext"]';
const LEGACY_PIN_D = 'M13 21l-1 2-1-2v-5H4.5v-2.287';

/** Main column (legacy `primaryColumn` or 2026-12 `<main>`). */
export const PRIMARY_COLUMN = '[data-testid="primaryColumn"], main';

/** Profile header name block: legacy `UserName` and 2026-12 `<h1>` display name. */
export const USER_NAME = '[data-testid="UserName"]';
export const HEADER_NAME = 'h1[class*="font-semibold"][dir="auto"]';

/** Share dropdown: legacy `Dropdown` container or 2026-12 bare `[role="menu"]` portal under `<body>` (ignoring closing portals). */
export const DROPDOWN_MENU = '[role="menu"] [data-testid="Dropdown"], [role="menu"][data-share-menu]:not([data-closed]), [role="menu"]:not([data-closed])';

// ------------------------------------------------- legacy / secondary-surface anchors

export const APP_TAB_PROFILE_LINK = 'a[data-testid="AppTabBar_Profile_Link"]';
export const READ_VIEW = 'article[data-testid="twitterArticleReadView"], article:has(.x-article-body)';
export const NOTIFICATION = 'article[data-testid="notification"]';
export const USER_CELL = '[data-testid="UserCell"]';
export const HOVER_CARD = '[data-testid="HoverCard"]';
export const PROFILE_ITEMS = '[data-testid="UserProfileHeader_Items"]';
export const PROFILE_DESC = '[data-testid="UserDescription"]';
export const PROFILE_URL = '[data-testid="UserUrl"]';
export const AVATAR_CONTAINER = '[data-testid^="UserAvatar-Container-"]';
export const TWEET_USER_AVATAR = '[data-testid="Tweet-User-Avatar"]';
export const PLACEMENT_TRACKING = '[data-testid="placementTracking"]';
export const CARD_LINK = '[data-testid="card.wrapper"] a[href], a[href^="https://t.co/"][target="_blank"]';
export const ARTICLE_LINK = 'a[href*="/article/"]';
export const ARTICLE_BODY = '.x-article-body';
export const ARTICLE_RICH_TEXT = '[data-testid="longformRichTextComponent"]';
export const ARTICLE_RICH_BODY = '[data-contents]';
export const ARTICLE_TITLE = '[data-testid="twitter-article-title"]';
export const ARTICLE_COVER_IMG = '[data-engagement-action="media"] img, [data-testid="tweetPhoto"] img';
export const SHEET_DIALOG = '#layers [data-testid="sheetDialog"], #layers [role="dialog"]';
export const SHEET_MASK = '#layers [data-testid="mask"]';
export const TOOLBAR =
  '[data-testid="toolBar"], [data-truncated-list]:has(svg[data-icon="icon-photo"], svg[data-icon="icon-emoji-smile"])';
export const EDITOR =
  '[data-testid^="tweetTextarea_"][contenteditable="true"], [data-testid^="tweetTextarea_"] [contenteditable="true"], textarea[data-testid^="tweetTextarea_"], textarea[aria-multiline="true"]';
export const GIF_BUTTON =
  'button[data-testid="gifSearchButton"]:not([disabled]):not([aria-disabled="true"]) svg, button:not([disabled]):not([aria-disabled="true"]) svg[data-icon="icon-emoji-smile"], button:not([disabled]):not([aria-disabled="true"]) svg[data-icon="icon-gif"]';
export const GROK_SELECTORS = [
  '[data-testid="toolBar"] [role="presentation"]:has([aria-label*="Grok" i], [data-testid*="grok" i], [href*="grok.com" i], [href*="/i/grok" i])',
  '[data-testid="toolBar"] button[aria-label*="Grok" i]',
  '[data-testid="toolBar"] a[aria-label*="Grok" i]',
  '[data-testid="toolBar"] [data-testid*="grok" i]',
  '[data-testid="toolBar"] a[href*="grok.com" i]',
  '[data-testid="toolBar"] a[href*="/i/grok" i]',
  '[data-truncated-list] [data-truncated-item]:has(svg[data-icon="icon-logo-grok"])',
  '[data-truncated-list] button:has(svg[data-icon="icon-logo-grok"])',
];

// ------------------------------------------------------------------ helpers over the anchors above

const STATUS_PATH_RE = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,20})(?:\/history)?\/?(?:[?#]|$)/;

/** True when `article` is a quoted `<article>` nested inside another tweet `<article>`. */
export function isNestedArticle(article: Element): boolean {
  return !!article.parentElement?.closest(TWEET);
}

/**
 * The tweet's own wrapper (`div[role="link"][data-href]`): on 2026-12 timeline cells X wraps
 * `<article>` inside this div (its parent or a plain-div ancestor up to 3 levels).
 * Never returns a quoted tweet's embedded wrapper (`[data-slot="embedded-tweet-frame"]` or a
 * `role="link"` box nested inside a bare permalink `<article>`).
 */
export function outerWrapper(article: Element): HTMLElement | null {
  let p: Element | null = article.parentElement;
  for (let depth = 0; p && depth < 3; depth++) {
    if (p.matches(TWEET_WRAPPER)) return p as HTMLElement;
    if (p.tagName !== 'DIV') break;
    p = p.parentElement;
  }
  return null;
}

/**
 * Whether `el` belongs to `article` itself rather than a quoted tweet nested inside it.
 * Works regardless of whether X wraps the timeline `<article>` in `div[role="link"][data-href]`,
 * `div[role="article"][data-href]`, or leaves it bare (permalink / legacy DOM): any `QUOTE`
 * ancestor that sits INSIDE `article` belongs to a quoted tweet, whereas an outer wrapper is
 * an ancestor OUTSIDE `article`.
 */
export function isOwn(article: Element, el: Element): boolean {
  const q = el.closest(QUOTE);
  return !q || !article.contains(q);
}

/**
 * The tweet's own permalink element: its ancestor wrapper (`data-href`) when wrapped, otherwise
 * the first own `a[href*="/status/"]` inside `article` (preferring one with `<time>` for legacy DOM).
 * When `expectedAuthor` is given, only matches status URLs authored by that handle.
 */
export function ownPermalink(article: Element, expectedAuthor?: string): Element | null {
  const authorMatches = (path: string | null) => {
    const m = STATUS_PATH_RE.exec(path ?? '');
    if (!m) return false;
    return !expectedAuthor || m[1]!.toLowerCase() === expectedAuthor.toLowerCase();
  };

  const outer = outerWrapper(article);
  if (outer && authorMatches(outer.getAttribute('data-href'))) return outer;

  let p: Element | null = article.parentElement;
  for (let depth = 0; p && depth < 3; depth++) {
    const path = p.getAttribute('data-href') ?? p.getAttribute('href');
    if (authorMatches(path)) return p;
    if (p.tagName !== 'DIV') break;
    p = p.parentElement;
  }

  const links = [...article.querySelectorAll('a[href*="/status/"]')].filter(
    (l) => isOwn(article, l) && authorMatches(l.getAttribute('href')),
  );
  return links.find((l) => l.querySelector('time')) ?? links[0] ?? null;
}

/** The permalink path (`/<user>/status/<id>`) of a wrapper's `data-href` or an anchor's `href`. */
export function permalinkPath(el: Element | null): string | null {
  if (!el) return null;
  return el.getAttribute('data-href') ?? el.getAttribute('href');
}

/** The tweet's own status id, or null. Optionally requires the status URL's author to match `expectedAuthor`. */
export function ownStatusIdOf(article: Element, expectedAuthor?: string): string | null {
  const path = permalinkPath(ownPermalink(article, expectedAuthor));
  return STATUS_PATH_RE.exec(path ?? '')?.[2] ?? null;
}

/**
 * The tweet's own "Show more" control: legacy testid or a button whose text is "Show more",
 * excluding quoted tweets.
 */
export function showMoreIn(container: Element): HTMLElement | undefined {
  const legacy = [...container.querySelectorAll<HTMLElement>('[data-testid="tweet-text-show-more-link"]')].find((b) =>
    isOwn(container, b),
  );
  if (legacy) return legacy;
  return [...container.querySelectorAll<HTMLElement>('button')].find(
    (b) => (b.textContent ?? '').trim() === 'Show more' && isOwn(container, b),
  );
}

/** The author's profile link (`/<handle>`): the link carrying the `@handle` span (or legacy `User-Name` link), outside tweet text and quotes. */
export function authorLink(article: Element): HTMLAnchorElement | null {
  for (const span of article.querySelectorAll<HTMLElement>(HANDLE_SPAN)) {
    const a = span.closest<HTMLAnchorElement>('a[href^="/"]');
    const href = a?.getAttribute('href') ?? '';
    if (!/^\/[A-Za-z0-9_]{1,15}$/.test(href)) continue;
    if (!/^@[A-Za-z0-9_]{1,15}/.test(span.textContent?.trim() ?? '')) continue;
    if (a!.closest(TEXT)) continue;
    if (!isOwn(article, a!)) continue;
    return a!;
  }
  // legacy DOM fallback: the profile link inside the tweet's own User-Name row
  for (const row of article.querySelectorAll<HTMLElement>(USER_ROW)) {
    if (!isOwn(article, row) || row.closest(TEXT)) continue;
    for (const a of row.querySelectorAll<HTMLAnchorElement>('a[href^="/"]')) {
      if (/^\/[A-Za-z0-9_]{1,15}$/.test(a.getAttribute('href') ?? '')) return a;
    }
  }
  return null;
}

/** The author's display name block, or null. */
export function displayName(article: Element): HTMLElement | null {
  for (const n of article.querySelectorAll<HTMLElement>(NAME)) {
    if (isOwn(article, n)) return n;
  }
  return null;
}

/** The tweet's own text block, or null. */
export function textEl(article: Element): HTMLElement | null {
  for (const t of article.querySelectorAll<HTMLElement>(TEXT)) {
    if (isOwn(article, t)) return t;
  }
  return null;
}

export interface EngagementCounts {
  replies: number | null;
  reposts: number | null;
  likes: number | null;
  bookmarks: number | null;
  views: number | null;
}

const num = (s: string) => (s ? +s.replace(/,/g, '') : null);

/**
 * Parses the `role="group"` `aria-label` aggregate ("5 replies, 10 reposts, 130 likes, 157 bookmarks,
 * 6431 views"). Returns null when no recognized count is present.
 */
export function parseEngagement(label: string | null): EngagementCounts | null {
  if (!label) return null;
  const pick = (re: RegExp) => num(re.exec(label)?.[1] ?? '');
  const counts: EngagementCounts = {
    replies: pick(/([\d,]+)\s+repl/i),
    reposts: pick(/([\d,]+)\s+repost/i),
    likes: pick(/([\d,]+)\s+like/i),
    bookmarks: pick(/([\d,]+)\s+bookmark/i),
    views: pick(/([\d,]+)\s+views/i),
  };
  return Object.values(counts).some((v) => v !== null) ? counts : null;
}

/** The tweet's engagement counts from its `role="group"` aggregate, or null. */
export function engagementOf(article: Element): EngagementCounts | null {
  for (const g of article.querySelectorAll<HTMLElement>(ENGAGEMENT_GROUP)) {
    if (!isOwn(article, g)) continue;
    const counts = parseEngagement(g.getAttribute('aria-label'));
    if (counts) return counts;
  }
  return null;
}

const AVATAR_PREFIX = 'UserAvatar-Container-';

/** The handle keyed by a `UserAvatar-Container-<handle>` testid container, or null. */
export function avatarHandleOf(el: Element): string | null {
  const raw = el.getAttribute('data-testid')?.slice(AVATAR_PREFIX.length);
  return raw || null;
}

/**
 * Whether the tweet is pinned (the profile's first post):
 * - 2026-12 DOM: `svg[data-icon="icon-pin-fill"]` in the post's own header (not inside a quote or link).
 * - Legacy DOM: `[data-testid="socialContext"]` (not inside a link) paired with the pin SVG path.
 */
export function isPinned(article: Element): boolean {
  const icon = [...article.querySelectorAll(PINNED_ICON)].find((el) => isOwn(article, el));
  if (icon) {
    const sc = article.querySelector(PIN_PATH);
    return (!sc || !sc.closest('a')) && !icon.closest('a');
  }
  const ctx = article.querySelector(PIN_PATH);
  if (!ctx || ctx.closest('a')) return false;
  let row: Element | null = ctx;
  while (row && row !== article && !row.querySelector('svg')) row = row.parentElement;
  const path = row && row !== article && !row.querySelector(USER_ROW) ? row.querySelector('svg path') : null;
  return !!path?.getAttribute('d')?.startsWith(LEGACY_PIN_D);
}

/** The tweet's visible avatar element (`.x-avatar` or legacy `Tweet-User-Avatar`), excluding quotes. */
export function avatarOf(article: Element): HTMLElement | null {
  for (const el of article.querySelectorAll<HTMLElement>(AVATAR)) {
    if (isOwn(article, el)) return el;
  }
  return null;
}
