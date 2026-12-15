import { isXHost } from '../sender';
import { HANDLE_RE } from './envelope';
import {
  AVATAR,
  AVATAR_CONTAINER,
  EMBEDDED_TWEET,
  HANDLE_SPAN,
  HEADER_NAME,
  NAME,
  NOTIFICATION,
  PRIMARY_COLUMN,
  PROFILE_DESC,
  PROFILE_ITEMS,
  PROFILE_URL,
  QUOTE,
  TEXT,
  TWEET,
  TWEET_USER_AVATAR,
  USER_NAME,
  USER_ROW,
  authorLink,
  avatarHandleOf,
  displayName,
  isNestedArticle,
  isOwn,
  isPinned,
  ownStatusIdOf,
  textEl,
} from '../dom/selectors';

// first path segments on x.com that are app pages, not profiles
const RESERVED = new Set([
  'home', 'explore', 'notifications', 'messages', 'i', 'settings', 'search', 'compose',
  'login', 'logout', 'signup', 'tos', 'privacy', 'jobs', 'communities', 'lists', 'bookmarks', 'hashtag',
]);

/** The X handle of an x.com path (`/handle`, `/handle/photo`, …), null for app pages and non-handles. */
export const fromPath = (path: string | null | undefined): string | null => {
  const seg = path?.split('/')[1];
  return seg && HANDLE_RE.test(seg) && !RESERVED.has(seg.toLowerCase()) ? seg : null;
};

/** The X handle a right-click was about: a profile link, the tweet's author, or the profile page itself. */
export function handleFromTarget(target: Element | null, loc: { hostname: string; pathname: string }): string | null {
  if (!isXHost(loc.hostname)) return null;
  // a right-clicked bare profile link ("/handle", e.g. a mention) wins, but not "/handle/status/…" or "/handle/photo"
  const href = target?.closest<HTMLAnchorElement>('a[href^="/"]')?.getAttribute('href');
  if (href && /^\/[A-Za-z0-9_]{1,15}\/?$/.test(href)) {
    const h = fromPath(href);
    if (h) return h;
  }
  const article = target?.closest(TWEET);
  if (article) {
    const link = authorLink(article);
    const h = fromPath(link?.getAttribute('href'));
    if (h) return h;
  }
  const notif = target?.closest(NOTIFICATION);
  if (notif) {
    const slots = notificationSlots(notif);
    if (slots.length === 1) return slots[0]!.handle;
  }
  return fromPath(loc.pathname);
}

export interface BadgeSlot {
  handle: string;
  /** `tweetId:handle` for tweets, `profile:handle` for a profile header; X reuses DOM nodes, so the slot is keyed by content */
  key: string;
  /** where the badge goes */
  anchor: Element;
  /** explicit avatar element for the xo ring (notifications and quoted posts) */
  avatar?: HTMLElement;
  /** set for posts, which get a Xap button in the action bar */
  article?: Element;
  /** a post's name row also gets the pill after the name, as X puts its check there (PLAN-NAMEPILL-REPORT);
   *  never set for an X Article's reading page, whose anchor is the whole article */
  pill?: boolean;
  /** the tweet's own X status id, when its link has one; a Xap from it tips that post */
  statusId?: string;
}

/** Avatar-only slot (no pill anchor), used for collapsed actors in grouped notifications ("Alice and 5 others…"). */
export interface AvatarSlot {
  handle: string;
  key: string;
  avatar: HTMLElement;
  anchor?: undefined;
  article?: undefined;
  pill?: undefined;
  statusId?: undefined;
}

export type AnyBadgeSlot = BadgeSlot | AvatarSlot;

/** Author handle and slot for a timeline tweet. */
export function tweetSlot(article: Element): BadgeSlot | null {
  // legacy User-Name row (when present, preserve exact legacy anchor placement)
  const legacyName = [...article.querySelectorAll(USER_ROW)].find((el) => isOwn(article, el));
  const link = authorLink(article);
  const handle = fromPath(link?.getAttribute('href'));
  if (!link || !handle) return null;
  // status id must belong to this tweet's own author (a stray link to another user's status never names the post)
  const tweetId = ownStatusIdOf(article, handle) ?? 'x';
  // inside the display-name row, right after the name and verified tick:
  // - legacy DOM: first child row of User-Name
  // - 2026-12 DOM: the inline flex span wrapping the display-name link and verified badge
  let anchor: Element;
  if (legacyName) {
    const row = legacyName.firstElementChild;
    anchor = row && row.localName !== 'xmradar-badge' && row.querySelector('a[href^="/"]') ? row : legacyName;
  } else {
    const nameBlock = displayName(article);
    const nameLink = nameBlock?.closest<HTMLAnchorElement>('a[href^="/"]');
    const row = nameLink?.parentElement ?? link.parentElement;
    anchor = row && row.localName !== 'xmradar-badge' ? row : link;
  }
  // only a well-formed id names a post; otherwise the Xap is a profile tip
  const statusId = /^[1-9]\d{0,19}$/.test(tweetId) ? tweetId : undefined;
  return { handle, key: `${tweetId}:${handle.toLowerCase()}`, anchor, article, pill: true, ...(statusId ? { statusId } : {}) };
}

/**
 * An X Article's reading page (`/<handle>/article/<status id>`): X renders it as its own article element,
 * with no name row, so the author and post come from the URL. Its action bar gets a Xap button.
 */
export function articleViewSlot(article: Element, loc: { hostname: string; pathname: string }): BadgeSlot | null {
  if (!isXHost(loc.hostname)) return null;
  const m = /^\/([A-Za-z0-9_]{1,15})\/article\/([1-9]\d{0,19})(?:\/|$)/.exec(loc.pathname);
  const handle = m ? fromPath(`/${m[1]}`) : null;
  return handle && m ? { handle, key: `${m[2]}:${handle.toLowerCase()}`, anchor: article, article, statusId: m[2]! } : null;
}

/** The profile header in the main column: X keeps it while it swaps in the next profile's text. */
export function profileHeader(doc: Document): HTMLElement | null {
  const col = doc.querySelector(PRIMARY_COLUMN);
  const named = col?.querySelector<HTMLElement>(USER_NAME) ?? doc.querySelector<HTMLElement>(USER_NAME);
  if (named) return named;
  // 2026-12 DOM: anchor on the profile header's H1 display name (inside main when present) and walk
  // up to the nearest ancestor that also holds the "@handle" span and wraps no timeline articles.
  // Anchoring on H1 avoids the left-nav account switcher, which also carries a font-semibold name + @handle.
  const scope: ParentNode = doc.querySelector(PRIMARY_COLUMN) ?? doc;
  const h1 = scope.querySelector<HTMLElement>(HEADER_NAME) ?? doc.querySelector<HTMLElement>(HEADER_NAME);
  if (h1 && !h1.closest('nav') && !h1.closest(TWEET)) {
    let anc: Element | null = h1.parentElement;
    while (anc && anc !== doc.body) {
      if (anc.querySelector(TWEET)) break;
      const hasHandle = [...anc.querySelectorAll<HTMLElement>(HANDLE_SPAN)].some((s) => (s.textContent ?? '').trim().startsWith('@'));
      if (hasHandle) return anc as HTMLElement;
      anc = anc.parentElement;
    }
  }
  return null;
}

/**
 * The profile header ("Name @handle" above the bio) on a profile page, only once it shows the page's
 * @handle: right after X's client-side navigation the header still shows the previous profile.
 */
export function profileSlot(doc: Document, loc: { hostname: string; pathname: string }): BadgeSlot | null {
  if (!isXHost(loc.hostname)) return null;
  const handle = fromPath(loc.pathname);
  const anchor = profileHeader(doc);
  if (!handle || !anchor) return null;
  // the @handle row comes after the name, so the last @handle in the header is the one; read per text
  // node, as the header's text runs together ("@foo" + "Follows you" = "@fooFollows you")
  const texts: string[] = [];
  const walker = doc.createTreeWalker(anchor, 4 /* NodeFilter.SHOW_TEXT */);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n.textContent ?? '');
  const shown = texts.flatMap((t) => [...t.matchAll(/@([A-Za-z0-9_]{1,15})(?![A-Za-z0-9_])/g)].map((m) => m[1])).pop();
  if (shown?.toLowerCase() !== handle.toLowerCase()) return null;
  // 2026-12 DOM: put the badge inline inside the H1's parent span (right after the name + verified tick),
  // rather than appending to the vertical flex-col wrapper underneath @handle
  const h1 = anchor.querySelector<HTMLElement>(HEADER_NAME);
  if (h1?.parentElement && anchor.contains(h1.parentElement)) {
    return { handle, key: `profile:${handle.toLowerCase()}`, anchor: h1.parentElement };
  }
  // legacy DOM: inside the display-name row, after the name and its check
  const name = anchor.querySelector('span')?.closest('div');
  const row = name && name !== anchor && name.parentElement && anchor.contains(name.parentElement) ? name.parentElement : anchor;
  return { handle, key: `profile:${handle.toLowerCase()}`, anchor: row };
}


/** The hover card X shows over a name or avatar: the badge goes after the name and verified tick. */
export function hoverCardSlot(card: Element): BadgeSlot | null {
  // the visible name link; the avatar and @handle links are tabindex=-1 copies
  const link = [...card.querySelectorAll<HTMLAnchorElement>('a[href^="/"][role="link"]')].find((a) => a.getAttribute('tabindex') !== '-1' && fromPath(a.getAttribute('href')) && /^\/[A-Za-z0-9_]{1,15}$/.test(a.getAttribute('href')!));
  const handle = fromPath(link?.getAttribute('href'));
  const row = link?.firstElementChild;
  const avatar = card.querySelector<HTMLElement>(AVATAR_CONTAINER) ?? card.querySelector<HTMLElement>('.x-avatar') ?? undefined;
  return handle && row ? { handle, key: `hover:${handle.toLowerCase()}`, anchor: row, ...(avatar ? { avatar } : {}) } : null;
}

/**
 * A person row in X's lists (Relevant people, Who to follow, followers, search): the pill goes after the
 * name, as in the hover card. The name link must point where the row's avatar does, so a mention in the
 * bio is never taken for the row's person.
 */
export function userCellSlot(cell: Element): BadgeSlot | null {
  const links = [...cell.querySelectorAll<HTMLAnchorElement>('a[href^="/"][role="link"]')];
  const avatar = links.find((a) => a.getAttribute('tabindex') === '-1')?.getAttribute('href');
  if (!avatar || !/^\/[A-Za-z0-9_]{1,15}$/.test(avatar)) return null;
  const link = links.find((a) => a.getAttribute('tabindex') !== '-1' && a.getAttribute('href') === avatar);
  const handle = fromPath(avatar);
  const row = link?.firstElementChild;
  const avatarEl = cell.querySelector<HTMLElement>(AVATAR_CONTAINER) ?? cell.querySelector<HTMLElement>('.x-avatar') ?? undefined;
  return handle && row ? { handle, key: `cell:${handle.toLowerCase()}`, anchor: row, ...(avatarEl ? { avatar: avatarEl } : {}) } : null;
}

/**
 * Quoted posts inside a tweet (2026-12 `[data-slot="embedded-tweet-frame"]` / nested `div[role="link"]`,
 * or legacy nested `[data-testid="User-Name"]` beyond the outer author). Gets a pill and xo ring, never an action bar.
 */
export function quotedTweetSlots(article: Element): BadgeSlot[] {
  const out: BadgeSlot[] = [];
  const legacyNames = [...article.querySelectorAll(USER_ROW)];
  if (legacyNames.length > 0) {
    const outerName = legacyNames[0];
    for (const name of legacyNames) {
      if (name === outerName) continue;
      const card = name.closest(QUOTE);
      const scope = card && article.contains(card) ? card : null;
      const linkHref = name.querySelector('a[href^="/"]')?.getAttribute('href');
      const avatarContainer = scope?.querySelector<HTMLElement>(AVATAR_CONTAINER) ?? null;
      const avatarHandle = avatarContainer && avatarHandleOf(avatarContainer);
      const textHandle = [...(name.textContent ?? '').matchAll(/@([A-Za-z0-9_]{1,15})(?![A-Za-z0-9_])/g)].map((m) => m[1]).pop();
      const handle = fromPath(linkHref) ?? fromPath(avatarHandle ? `/${avatarHandle}` : null) ?? fromPath(textHandle ? `/${textHandle}` : null);
      if (!handle) continue;
      const row = name.firstElementChild;
      const anchor = row && row.localName !== 'xmradar-badge' ? row : name;
      const avatar = scope?.querySelector<HTMLElement>(TWEET_USER_AVATAR) ?? avatarContainer ?? undefined;
      out.push({ handle, key: `quote:${handle.toLowerCase()}`, anchor, ...(avatar ? { avatar } : {}) });
    }
    return out;
  }

  // 2026-12 DOM: each quoted post sits in an embedded-tweet-frame (or nested div[role="link"]) inside the article
  const seen = new Set<Element>();
  const frames = [...article.querySelectorAll<HTMLElement>(EMBEDDED_TWEET), ...article.querySelectorAll<HTMLElement>('div[role="link"]')];
  for (const frame of frames) {
    if (seen.has(frame)) continue;
    // skip quotes nested inside an already-matched quote frame
    const parentQuote = frame.parentElement?.closest(QUOTE);
    if (parentQuote && article.contains(parentQuote) && parentQuote !== frame) continue;
    const inner = frame.querySelector(TWEET) ?? frame;
    const nameBlock = [...inner.querySelectorAll<HTMLElement>(NAME)].find((n) => n.closest(QUOTE) === frame);
    if (!nameBlock) continue;
    seen.add(frame);

    const link = authorLink(inner) ?? nameBlock.closest<HTMLAnchorElement>('a[href^="/"]');
    const avatarContainer = frame.querySelector<HTMLElement>(AVATAR_CONTAINER);
    const avatarHandle = avatarContainer && avatarHandleOf(avatarContainer);
    const spanHandle = [...frame.querySelectorAll<HTMLElement>(HANDLE_SPAN)]
      .filter((s) => s.closest(QUOTE) === frame && !s.closest(TEXT))
      .map((s) => /@([A-Za-z0-9_]{1,15})/.exec((s.textContent ?? '').trim())?.[1])
      .find(Boolean);
    const handle =
      fromPath(link?.getAttribute('href')) ??
      fromPath(avatarHandle ? `/${avatarHandle}` : null) ??
      fromPath(spanHandle ? `/${spanHandle}` : null);
    if (!handle) continue;

    const nameLink = nameBlock.closest<HTMLAnchorElement>('a[href^="/"]');
    const row = nameLink?.parentElement ?? nameBlock.firstElementChild;
    const anchor = row && row.localName !== 'xmradar-badge' ? row : nameBlock;
    const avatar = frame.querySelector<HTMLElement>(AVATAR) ?? avatarContainer ?? undefined;
    out.push({ handle, key: `quote:${handle.toLowerCase()}`, anchor, ...(avatar ? { avatar } : {}) });
  }
  return out;
}

/**
 * Notification rows on `/notifications` (likes, reposts, follows).
 * Named actors get a pill inline inside their name link (`display: flex; flex-direction: row`) plus an xo ring
 * on their avatar; additional avatars in grouped rows ("Alice and 5 others…") get avatar-only xo ring slots.
 */
export function notificationSlots(article: Element): AnyBadgeSlot[] {
  const avatars = new Map<string, { handle: string; el: HTMLElement }>();
  for (const el of article.querySelectorAll<HTMLElement>(AVATAR_CONTAINER)) {
    const raw = avatarHandleOf(el) ?? '';
    const h = fromPath(`/${raw}`);
    if (!h) continue;
    const lower = h.toLowerCase();
    if (!avatars.has(lower)) avatars.set(lower, { handle: h, el });
  }
  const out: AnyBadgeSlot[] = [];
  const named = new Set<string>();
  for (const a of article.querySelectorAll<HTMLAnchorElement>('a[href^="/"]')) {
    if (a.getAttribute('tabindex') === '-1') continue;
    if (a.closest(TEXT)) continue;
    const href = a.getAttribute('href') ?? '';
    if (!/^\/[A-Za-z0-9_]{1,15}\/?$/.test(href)) continue;
    if (!(a.textContent ?? '').trim()) continue;
    const h = fromPath(href);
    if (!h) continue;
    const lower = h.toLowerCase();
    // Only badge actors represented by the notification's own avatars (never a stray mention in a snippet)
    if (avatars.size > 0 && !avatars.has(lower)) continue;
    if (named.has(lower)) continue;
    named.add(lower);
    const av = avatars.get(lower)?.el;
    out.push({ handle: h, key: `notif:${lower}`, anchor: a, ...(av ? { avatar: av } : {}) });
  }
  for (const [lower, { handle, el }] of avatars) {
    if (named.has(lower)) continue;
    out.push({ handle, key: `notif-av:${lower}`, avatar: el });
  }
  return out;
}

/** One place on a profile, read in full: `text` null means the place isn't there (no bio, no Website). */
export interface ClaimRead {
  text: string | null;
}

export interface ProfileClaimScope {
  handle: string;
  /** null while the header hasn't rendered in full, so nothing can be removed */
  bio: ClaimRead | null;
  url: ClaimRead | null;
}

const CLAIM_TABS = /^\/([A-Za-z0-9_]{1,15})(?:\/(?:with_replies|media|likes|highlights|articles))?\/?$/;

/**
 * A profile page's bio and Website field, bound to the page's handle (X5): the path is the profile or
 * one of its tabs, the main column's header shows that @handle, and the header has rendered as far as
 * its items row (location, Website, join date), so a missing bio or Website is really missing.
 */
export function profileClaimScope(doc: Document, loc: { hostname: string; pathname: string }): ProfileClaimScope | null {
  if (!isXHost(loc.hostname)) return null;
  const m = CLAIM_TABS.exec(loc.pathname);
  const handle = m ? fromPath(`/${m[1]}`) : null;
  const column = doc.querySelector(PRIMARY_COLUMN);
  if (!handle || !column) return null;
  const slot = profileSlot(doc, loc);
  if (!slot?.anchor || !column.contains(slot.anchor)) return null;

  // legacy DOM
  const legacyItems = column.querySelector(PROFILE_ITEMS);
  if (legacyItems) {
    const desc = column.querySelector(PROFILE_DESC);
    const url = legacyItems.querySelector(PROFILE_URL);
    return { handle, bio: { text: desc ? (desc.textContent ?? '') : null }, url: { text: url ? (url.textContent ?? '') : null } };
  }

  // 2026-12 DOM: profile header container holds H1, bio (whitespace-pre-wrap), metadata row (with /<handle>/about join link and optional external Website link), and following/followers row
  const h1 = column.querySelector<HTMLElement>(HEADER_NAME);
  if (!h1) return { handle, bio: null, url: null };
  let container: Element | null = h1.parentElement;
  const aboutHref = `/${handle.toLowerCase()}/about`;
  const followingHref = `/${handle.toLowerCase()}/following`;
  while (container && container !== column) {
    if (container.querySelector(TWEET)) {
      container = null;
      break;
    }
    const links = [...container.querySelectorAll<HTMLAnchorElement>('a[href]')];
    const hasMeta = links.some((a) => {
      const h = (a.getAttribute('href') ?? '').toLowerCase();
      return h === aboutHref || h === followingHref;
    });
    if (hasMeta) break;
    container = container.parentElement;
  }
  if (!container || container === column) return { handle, bio: null, url: null };
  const desc = [...container.querySelectorAll<HTMLElement>('div[class*="whitespace-pre-wrap"][dir]')].find((d) => !d.closest(TWEET)) ?? null;
  const aboutLink = [...container.querySelectorAll<HTMLAnchorElement>('a[href]')].find((a) => (a.getAttribute('href') ?? '').toLowerCase() === aboutHref);
  const metaRow = aboutLink?.parentElement ?? container;
  const urlLink = metaRow.querySelector<HTMLAnchorElement>('a[target="_blank"][href^="http"]');
  return {
    handle,
    bio: { text: desc ? (desc.textContent ?? '') : null },
    url: { text: urlLink ? (urlLink.textContent ?? '') : null },
  };
}

export interface PinnedRead {
  /** the first post, its text without a quoted post; null when it isn't the account's pinned post */
  text: string | null;
  tweetId?: string;
  /** the element read, so a caller can wait for it to stay */
  article: Element;
}

/**
 * The profile's pinned post (§8): the main column's first post, marked by a social-context row with the
 * pin icon that isn't a link (a repost's context links to the reposter), written by the profile itself.
 * Only on the profile's main tab, where X shows the pinned post first.
 */
export function pinnedPost(doc: Document, loc: { hostname: string; pathname: string }, handle: string): PinnedRead | null {
  if (!isXHost(loc.hostname) || !/^\/[A-Za-z0-9_]{1,15}\/?$/.test(loc.pathname) || fromPath(loc.pathname)?.toLowerCase() !== handle.toLowerCase()) return null;
  const col = doc.querySelector(PRIMARY_COLUMN);
  const article = col ? [...col.querySelectorAll<HTMLElement>(TWEET)].find((a) => !isNestedArticle(a)) : undefined;
  if (!article) return null;
  const pinned = isPinned(article);
  const slot = tweetSlot(article);
  if (!pinned || slot?.handle.toLowerCase() !== handle.toLowerCase()) return { text: null, article };
  // the post's own text: a quoted post sits in its own nested role=link block, textEl skips it
  const own = [...article.querySelectorAll(TEXT)].filter((t) => isOwn(article, t));
  const text = own.length ? own.map((t) => t.textContent ?? '').join('\n') : (textEl(article)?.textContent ?? null);
  return { text, ...(slot.statusId ? { tweetId: slot.statusId } : {}), article };
}
