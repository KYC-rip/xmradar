import { ownStatusId } from '../../extractors/x';
import { DROPDOWN_MENU, READ_VIEW, SHEET_DIALOG, SHEET_MASK, SHARE_BUTTON, TWEET } from '../../dom/selectors';

/**
 * "Copy to Nostr" in X's share menu (PLAN-SHAREMENU). The target is fixed by a trusted click on a
 * tweet's share button and identified by its status ID.
 * - Desktop X opens its dropdown menu inside `role="menu"` and marks the share button `aria-expanded="true"`.
 * - Mobile X opens a bottom sheet (a dialog in `#layers`) without
 *   necessarily setting `aria-expanded="true"`, so we accept only a newly added sheet appearing right after
 *   the trusted share click while no other menu button is expanded.
 */

const ARTICLE_VIEW = READ_VIEW;
const POST_CONTAINER = `${TWEET}, ${ARTICLE_VIEW}`;
const SHEET_SELECTOR = SHEET_DIALOG;
const ITEM_ATTR = 'data-xmradar';
const MENU_WINDOW_MS = 2000;
const SHEET_WINDOW_MS = 4000;
const ACTION_WINDOW_MS = 10_000;
const SVG_NS = 'http://www.w3.org/2000/svg';

const articleIdFromPath = (path: string | null | undefined): string | null =>
  /^\/[A-Za-z0-9_]{1,15}\/article\/([1-9]\d{0,19})(?:[/?#]|$)/.exec(path ?? '')?.[1] ?? null;

function postIdOf(el: Element, doc: Document): string | null {
  return ownStatusId(el) ?? (el.matches(ARTICLE_VIEW) ? articleIdFromPath(doc.location?.pathname) : null);
}

/** The share button a click landed on: an explicit `data-engagement-action="share"` button or the last untagged button of a post's action bar. */
export function shareButtonOf(target: EventTarget | null): HTMLButtonElement | null {
  const btn = target instanceof Element ? target.closest('button') : null;
  if (!btn?.matches(SHARE_BUTTON)) return null;
  // 2026-12-15 X omits role="group" on 0-engagement action bars (Views removed), while keeping data-engagement-action="share".
  if (btn.getAttribute('data-engagement-action') === 'share' && btn.closest(POST_CONTAINER)) return btn;
  const bar = btn.closest(`:is(${POST_CONTAINER}) [role="group"]`);
  if (!bar) return null;
  const buttons = bar.querySelectorAll('button');
  return buttons[buttons.length - 1] === btn ? btn : null;
}

/** The tweet or article view with this status ID, preferring the one around `near` (X recycles tweet nodes). */
export function findTweet(doc: Document, id: string, near?: Element | null): Element | null {
  const own = near?.closest(POST_CONTAINER);
  if (own && postIdOf(own, doc) === id) return own;
  return [...doc.querySelectorAll(POST_CONTAINER)].find((a) => postIdOf(a, doc) === id) ?? null;
}

/** The radar mark: a dot and two arcs. `like` lends X's size and colour classes. */
export function radarIcon(doc: Document, like: Element | null): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  // X's own size and colour classes
  if (like?.getAttribute('class')) svg.setAttribute('class', like.getAttribute('class')!);
  const dot = doc.createElementNS(SVG_NS, 'circle');
  dot.setAttribute('cx', '6');
  dot.setAttribute('cy', '18');
  dot.setAttribute('r', '2.25');
  dot.setAttribute('fill', 'currentColor');
  svg.append(dot);
  for (const d of ['M4 11.5a8.5 8.5 0 0 1 8.5 8.5', 'M4 5a15 15 0 0 1 15 15']) {
    const arc = doc.createElementNS(SVG_NS, 'path');
    arc.setAttribute('d', d);
    arc.setAttribute('fill', 'none');
    arc.setAttribute('stroke', 'currentColor');
    arc.setAttribute('stroke-width', '2.25');
    arc.setAttribute('stroke-linecap', 'round');
    svg.append(arc);
  }
  return svg;
}

/** A light tint on a light page, a soft white one on X's dim and dark themes. */
export function hoverTint(doc: Document): string {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(doc.defaultView?.getComputedStyle(doc.body).backgroundColor ?? '');
  const light = !m || Number(m[1]) * 0.299 + Number(m[2]) * 0.587 + Number(m[3]) * 0.114 > 128;
  return light ? 'rgba(15, 20, 25, 0.03)' : 'rgba(231, 233, 234, 0.03)';
}

export interface ShareMenu {
  /** capture-phase click handler for the document; `trusted` is overridable for tests only */
  onClick(e: Event, trusted?: boolean): void;
  /** the tweet to copy, once; null if it's gone, stale, or a different tweet now */
  takeTarget(): Element | null;
  stop(): void;
}

interface MenuMatch {
  list: Element;
  items: Element[];
  sheet: Element | null;
}

/** Finds the action-row container inside a Mobile X bottom sheet (`sheetDialog` / `role="dialog"`). */
function sheetActionList(sheet: Element): { list: Element; items: Element[] } | null {
  // Never match compose, login, or search dialogs that contain form inputs.
  if (sheet.querySelector('input, textarea, [contenteditable="true"]')) return null;
  const menuItems = [...sheet.querySelectorAll('[role="menuitem"]')].filter((i) => i.querySelector('svg') && i.querySelector('span'));
  if (menuItems.length >= 2) {
    const parent = menuItems[0]!.parentElement;
    if (parent && menuItems.every((i) => i.parentElement === parent)) {
      return { list: parent, items: menuItems };
    }
  }
  // Mobile X sometimes uses `[role="button"]` or `<button>` action rows inside the sheet (excluding Cancel, which has no svg).
  const byParent = new Map<Element, Element[]>();
  for (const el of sheet.querySelectorAll('[role="button"], button')) {
    if (!el.querySelector('svg') || !el.querySelector('span')) continue;
    const p = el.parentElement;
    if (!p) continue;
    const group = byParent.get(p) ?? [];
    group.push(el);
    byParent.set(p, group);
  }
  for (const [list, items] of byParent) {
    if (items.length >= 2) return { list, items };
  }
  return null;
}

function dismissSheet(doc: Document, sheet: Element) {
  // Prefer X's Cancel button (a button inside the sheet without an icon), then backdrop / Escape.
  const cancel = [...sheet.querySelectorAll<HTMLElement>('button, [role="button"]')].find(
    (b) => !b.hasAttribute(ITEM_ATTR) && !b.querySelector('svg') && /cancel|close/i.test((b.textContent || b.getAttribute('aria-label') || '')),
  );
  if (cancel) {
    cancel.click();
    return;
  }
  const mask = doc.querySelector<HTMLElement>(SHEET_MASK);
  if (mask) {
    mask.click();
    return;
  }
  doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
}

export function shareMenu(doc: Document, request: () => Promise<unknown>, now = () => Date.now()): ShareMenu {
  let pending: { button: HTMLButtonElement; tweetId: string; at: number; priorSheets: Set<Element>; sheet: Element | null } | null = null;
  let target: { article: Element; tweetId: string; at: number } | null = null;
  let observer: MutationObserver | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stopWatching = () => {
    observer?.disconnect();
    observer = null;
    clearTimeout(timer);
  };

  /** X's share menu (desktop dropdown or mobile bottom sheet), if open for the pending share button. */
  function openMenu(): MenuMatch | null {
    if (!pending) return null;
    const elapsed = now() - pending.at;
    if (elapsed > SHEET_WINDOW_MS) return null;
    const { button, priorSheets } = pending;
    if (!button.isConnected) return null;
    // the caret or repost menu open instead (or as well): not ours to touch
    if ([...doc.querySelectorAll('[aria-haspopup="menu"][aria-expanded="true"]')].some((b) => b !== button)) return null;

    // 1. Desktop X dropdown: strictly requires `aria-expanded="true"` within MENU_WINDOW_MS (2s).
    // Legacy X nests direct-child menuitems inside `[data-testid="Dropdown"]`; 2026-12 X mounts a bare
    // `[role="menu"]` portal under `<body>` where each menuitem may sit inside its own wrapper DIV.
    const lists = doc.querySelectorAll(DROPDOWN_MENU);
    const list = lists[lists.length - 1];
    if (list) {
      if (elapsed > MENU_WINDOW_MS || button.getAttribute('aria-expanded') !== 'true') return null;
      let container: Element = list;
      let items = [...list.querySelectorAll(':scope > [role="menuitem"]')];
      if (items.length === 0) {
        const nested = [...list.querySelectorAll('[role="menuitem"]')];
        let common: Element | null = nested[0]?.parentElement ?? null;
        while (common && common !== list && !nested.every((i) => common!.contains(i))) {
          common = common.parentElement;
        }
        if (common && nested.length >= 2) {
          container = common;
          items = nested;
        }
      }
      if (items.length < 2 || !items.every((i) => i.querySelector('svg') && (i.textContent ?? '').trim().length > 0)) return null;
      return { list: container, items, sheet: null };
    }

    // 2. Mobile X bottom sheet: only a newly mounted sheet dialog in `#layers` (never an existing one).
    const sheets = [...doc.querySelectorAll(SHEET_SELECTOR)].filter((s) => !priorSheets.has(s));
    const sheet = sheets[sheets.length - 1];
    if (!sheet) return null;
    const found = sheetActionList(sheet);
    if (!found) return null;
    return { list: found.list, items: found.items, sheet };
  }

  function addItem(match: MenuMatch) {
    const { list, items, sheet } = match;
    if (list.querySelector(`[${ITEM_ATTR}]`)) return;
    const last = items[items.length - 1]!;
    const item = last.cloneNode(true) as HTMLElement;
    // Strip cloned IDs, data-* attributes, and stale ARIA labels from the copied X menu item and its descendants.
    for (const node of [item, ...item.querySelectorAll('*')]) {
      node.removeAttribute('id');
      node.removeAttribute('aria-label');
      node.removeAttribute('aria-labelledby');
      node.removeAttribute('aria-describedby');
      for (const attr of [...node.attributes]) {
        if (attr.name.startsWith('data-')) node.removeAttribute(attr.name);
      }
    }
    item.setAttribute(ITEM_ATTR, 'copy-to-nostr');
    item.setAttribute('tabindex', '0');
    const oldSvg = item.querySelector('svg');
    const icon = radarIcon(doc, oldSvg);
    oldSvg?.replaceWith(icon);
    // Prefer a leaf text-bearing span or div so nested wrapper spans in mobile sheets stay intact and
    // 2026-12 leaf-DIV labels are rewritten without wiping the radar icon inside the first (icon) span.
    const spans = [...item.querySelectorAll('span')].filter((s) => !s.contains(icon));
    const label =
      [...item.querySelectorAll('span, div')].find(
        (s) => !s.contains(icon) && s.childElementCount === 0 && (s.textContent ?? '').trim().length > 0,
      ) ?? spans[0];
    if (label) label.textContent = 'Copy to Nostr';
    if (pending) pending.sheet = sheet;
    // X's own items get their hover from React handlers a copy doesn't have: tint like X does, on the
    // page's own background (light, dim or dark)
    const tint = (on: boolean) => (item.style.backgroundColor = on ? hoverTint(doc) : '');
    item.addEventListener('pointerenter', () => tint(true));
    item.addEventListener('pointerleave', () => tint(doc.activeElement === item));
    item.addEventListener('focus', () => tint(true));
    item.addEventListener('blur', () => tint(false));
    item.addEventListener('click', (e) => activate(e));
    item.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') activate(e);
    });
    // Insert right after the last action row so Mobile X's Cancel button stays at the bottom.
    // When X wraps each menuitem in its own per-item wrapper DIV inside `list`, clone the wrapper so
    // our item sits as a peer row in `list` instead of sharing the last item's wrapper.
    if (last.parentElement && last.parentElement !== list && last.parentElement.parentElement === list) {
      const row = last.parentElement.cloneNode(false) as HTMLElement;
      for (const attr of [...row.attributes]) {
        if (attr.name === 'id' || attr.name.startsWith('data-')) row.removeAttribute(attr.name);
      }
      row.append(item);
      last.parentElement.after(row);
    } else {
      last.after(item);
    }
  }

  function activate(e: Event, trusted = e.isTrusted) {
    e.preventDefault();
    e.stopPropagation();
    if (!trusted || !pending) return;
    const { button, tweetId, sheet } = pending;
    // however long the user took, the menu/sheet still open for that button proves it's the same share
    const desktopOpen = button.isConnected && button.getAttribute('aria-expanded') === 'true';
    const sheetOpen = !!sheet?.isConnected;
    if (!desktopOpen && !sheetOpen && now() - pending.at > ACTION_WINDOW_MS) return;
    const article = findTweet(doc, tweetId, button);
    if (!article) {
      console.warn('[XMRadar] share menu: that post is no longer on the page');
      return;
    }
    if (desktopOpen) button.click();
    else if (sheetOpen && sheet) dismissSheet(doc, sheet);
    pending = null;
    stopWatching();
    target = { article, tweetId, at: now() };
    request().catch((err) => {
      target = null;
      console.warn('[XMRadar] share menu', err);
    });
  }

  return {
    onClick(e, trusted = e.isTrusted) {
      if (!trusted) return;
      const button = shareButtonOf(e.target);
      if (!button) return;
      // On pointerdown while already expanded, the user is closing the open menu rather than opening it.
      if (e.type === 'pointerdown' && button.getAttribute('aria-expanded') === 'true') return;
      // a new share click restarts everything
      stopWatching();
      const tweetId = postIdOf(button.closest(POST_CONTAINER)!, doc);
      const priorSheets = new Set(doc.querySelectorAll(SHEET_SELECTOR));
      pending = tweetId ? { button, tweetId, at: now(), priorSheets, sheet: null } : null;
      if (!pending) return;
      // 2026-12 X (Base UI) opens the share menu on mousedown BEFORE click fires, so by the time
      // click arrives the menu may already be mounted and settled with no further DOM mutations.
      // Only stop here when the matched menu is genuinely fresh (no item injected yet); if an old
      // menu with our item is still in the DOM about to be replaced, keep watching for the new one.
      const immediate = openMenu();
      if (immediate && !immediate.list.querySelector(`[${ITEM_ATTR}]`)) {
        addItem(immediate);
        return;
      }
      observer = new MutationObserver(() => {
        const match = openMenu();
        if (!match) return;
        addItem(match);
        stopWatching();
      });
      // 2026-12 X mounts the share menu as a bare [role="menu"] portal under <body> outside #layers;
      // observing doc.body covers both legacy #layers and body-level portals.
      observer.observe(doc.body, { childList: true, subtree: true });
      // X may add the menu before it marks the button expanded: the attribute flip is a cue too
      observer.observe(button, { attributes: true, attributeFilter: ['aria-expanded'] });
      timer = setTimeout(stopWatching, SHEET_WINDOW_MS);
    },
    takeTarget() {
      const t = target;
      target = null;
      if (!t || now() - t.at > ACTION_WINDOW_MS) return null;
      // the node may have been reused for another tweet since
      return t.article.isConnected && postIdOf(t.article, doc) === t.tweetId ? t.article : findTweet(doc, t.tweetId);
    },
    stop() {
      stopWatching();
      pending = null;
      target = null;
    },
  };
}
