import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { startBadges } from '../src/entrypoints/content/x-badges';
import { xoPeopleOf, type Badge } from '../src/identity/resolve';
import { directoryStatusItem, myHandleItem, xClaimsChangedItem, xmrSettingsItem } from '../src/settings';

const send = vi.hoisted(() => vi.fn());
const openTip = vi.hoisted(() => vi.fn());
const mounted = vi.hoisted(() => [] as HTMLElement[]);
vi.mock('../src/messaging', async (orig) => ({ ...(await orig<typeof import('../src/messaging')>()), sendToBackground: send }));
vi.mock('../src/entrypoints/content/tip', () => ({ openTip }));
// the badge sits in a closed shadow root; keep the element mountBadge hands back
vi.mock('../src/identity/badge-look', async (orig) => {
  const m = await orig<typeof import('../src/identity/badge-look')>();
  return { ...m, mountBadge: (...a: Parameters<typeof m.mountBadge>) => (mounted.push(m.mountBadge(...a)), mounted.at(-1)!) };
});

const PK = 'c'.repeat(64);
const ADDR = '44AFFq5kSiGBoZ4NMDwYtN18obc8AemS33DBLWs3H7otXft3XjrpDtQGv7SqSsaBYBb98uNbr2VBBEt7f2wfn3RVGQBEP3A';
const entry = { source: 'nostr', address: ADDR, check: { ok: true, type: 'standard' }, verified: true, method: 'nip39:client', pubkey: PK, createdAt: 1 };
const badge = { handle: 'xbtoshi', primary: entry, entries: [entry], differ: false } as unknown as Badge;
const fixture = readFileSync(join(process.cwd(), 'tests/fixtures/x-share-menu.html'), 'utf8');
const card = `<div data-testid="HoverCard"><a href="/XBToshi" role="link"><div id="row"><span>CyberSatoshi</span></div></a></div>`;
const badges = () => document.querySelectorAll('xmradar-badge').length;
const xaps = () => document.querySelectorAll('[data-xmradar="xap"]');
const totals = { verified: '0.004', verifiedTippers: 1, verifying: '0', claimed: '0.5', claimedTippers: 1, address: ADDR, mine: [], at: 0 };
// the fixture tweet's own figure: different from the profile total, so a mix-up shows
const postTotals = { ...totals, verified: '0', verifiedTippers: 0, claimed: '0.0016', claimedTippers: 1 };
const STATUS = '2113662765525282909';

describe('xo people', () => {
  it('counts distinct senders across the recent posts', () => {
    const withXos = (xoPosts: Record<string, string[]>) =>
      ({ ...badge, entries: [{ ...entry, source: 'xmrbio', verified: true, xoCount: 10, xoPosts }] }) as unknown as Badge;
    expect(xoPeopleOf(withXos({ a: ['07a384724320edd3'], b: ['07a384724320edd3'] }))).toBe(1);
    expect(xoPeopleOf(withXos({ a: ['07a384724320edd3'], b: ['7dc18ff0eec57770', 'c'.repeat(16)] }))).toBe(3);
    expect(xoPeopleOf(withXos({}))).toBe(0);
    expect(xoPeopleOf(badge)).toBe(0);
  });
});

describe('badges on X', () => {
  let invalidate: (() => void)[] = [];
  const ctx = {
    addEventListener: (t: EventTarget, e: string, h: EventListener, o?: AddEventListenerOptions) => t.addEventListener(e, h, o),
    onInvalidated: (cb: () => void) => invalidate.push(cb),
  };
  afterEach(() => {
    for (const cb of invalidate) cb();
    invalidate = [];
    document.body.innerHTML = '';
  });
  beforeEach(async () => {
    fakeBrowser.reset();
    openTip.mockReset();
    mounted.length = 0;
    send.mockReset().mockImplementation(async (m: { type: string; posts?: { id: string; pubkey: string }[] }) =>
      m.type === 'xap-totals'
        ? { totals: [[PK, totals]], pending: [] }
        : m.type === 'xap-post-totals'
          ? { totals: m.posts!.map((p) => [`${p.pubkey}:${p.id}`, postTotals]), pending: [] }
          : { badges: [['xbtoshi', badge]], pending: [] },
    );
    await xmrSettingsItem.setValue({ badgesX: true, badgesNostr: true, nostrDiscovery: true, tipReceipts: true, badgeIcon: 'mono', badgeLabel: true });
  });
  const lookups = () => send.mock.calls.filter(([m]) => m.type === 'resolve-handles').length;

  it('posts get the pill after the name, as X puts its check there, and the Xap in the action bar', async () => {
    await myHandleItem.setValue({ handle: 'xbtoshi', proven: true });
    document.body.innerHTML = fixture;
    startBadges(ctx as never);
    await vi.waitFor(() => expect(xaps().length).toBe(1), { timeout: 3000 });
    await vi.waitFor(() => expect(badges()).toBe(1), { timeout: 3000 });
    const pill = document.querySelector<HTMLElement>('[data-testid="User-Name"] xmradar-badge')!;
    // inside the display-name row, right after the name (not after the @handle row)
    expect(pill.parentElement).toBe(document.querySelector('[data-testid="User-Name"]')!.firstElementChild);
    expect(pill.dataset.key).toBe(`${STATUS}:xbtoshi`);
    // its tooltip carries the account's Xap totals
    expect(pill.dataset.pubkey).toBe(PK);
    // with discovery on, the tweet's own figure comes in batches: never the profile total
    await vi.waitFor(() => expect(document.querySelector('[data-xmradar="xap-count"]')!.textContent).toBe('~0.0016'), { timeout: 3000 });
    expect(xaps()[0]!.querySelector('button')!.getAttribute('aria-label')).toBe('Xap this post by @XBToshi (Monero tip), ~ɱ 0.0016 claimed by 1 tipper on this post, not confirmed');
    expect(send).toHaveBeenCalledWith({ type: 'xap-post-totals', posts: [{ pubkey: PK, id: STATUS }] });
  });

  it('the Xap button opens a post Xap, with the cached post figure', async () => {
    document.body.innerHTML = fixture;
    startBadges(ctx as never);
    await vi.waitFor(() => expect(document.querySelector('[data-xmradar="xap-count"]')?.textContent).toBe('~0.0016'), { timeout: 3000 });
    xaps()[0]!.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(openTip).toHaveBeenCalledWith(ctx, 'XBToshi', badge, { xap: true, post: STATUS, totals: postTotals, onTotals: expect.any(Function), onProfileTotals: expect.any(Function), onPublished: expect.any(Function) });
  });

  it('a tweet without a status link gets a profile Xap and the profile total', async () => {
    document.body.innerHTML = fixture.replaceAll(`/status/${STATUS}`, '');
    startBadges(ctx as never);
    await vi.waitFor(() => expect(document.querySelector('[data-xmradar="xap-count"]')?.textContent).toBe('0.004'), { timeout: 3000 });
    expect((xaps()[0] as HTMLElement).dataset.post).toBeUndefined();
    expect(send.mock.calls.some(([m]) => m.type === 'xap-post-totals')).toBe(false);
  });

  it('no button for an author without a badge, and a recycled tweet loses its old one', async () => {
    send.mockImplementation(async () => ({ badges: [['xbtoshi', { ...badge, primary: null, entries: [] }]], pending: [] }));
    document.body.innerHTML = fixture;
    startBadges(ctx as never);
    await vi.waitFor(() => expect(lookups()).toBe(1), { timeout: 3000 });
    await new Promise((r) => setTimeout(r, 50));
    expect(xaps().length).toBe(0);
    expect(badges()).toBe(0);
  });

  it('a recycled post whose author has no primary address loses its pill and Xap', async () => {
    document.body.innerHTML = fixture;
    startBadges(ctx as never);
    await vi.waitFor(() => expect(badges()).toBe(1), { timeout: 3000 });
    // X reuses the node for another author, who has a badge record but no address
    send.mockImplementation(async (m: { type: string }) => (m.type === 'resolve-handles' ? { badges: [['someoneelse', { handle: 'someoneelse', primary: null, entries: [], differ: false }]], pending: [] } : { totals: [], pending: [] }));
    // as X does: the links are swapped for new nodes, which the page watcher sees
    for (const a of document.querySelectorAll('article a[href^="/XBToshi"]')) {
      const b = a.cloneNode(true) as Element;
      b.setAttribute('href', a.getAttribute('href')!.replace('/XBToshi', '/someoneelse'));
      a.replaceWith(b);
    }
    await vi.waitFor(() => expect(badges()).toBe(0), { timeout: 3000 });
    expect(xaps().length).toBe(0);
  });

  it('two posts by one author: two pills', async () => {
    document.body.innerHTML = fixture + fixture.replaceAll(STATUS, '42');
    startBadges(ctx as never);
    await vi.waitFor(() => expect(badges()).toBe(2), { timeout: 3000 });
    const keys = [...document.querySelectorAll<HTMLElement>('xmradar-badge')].map((b) => b.dataset.key).sort();
    expect(keys).toEqual([`${STATUS}:xbtoshi`, '42:xbtoshi'].sort());
  });

  it('removes Xap buttons when badges or discovery go off', async () => {
    for (const patch of [{ badgesX: false }, { nostrDiscovery: false }]) {
      document.body.innerHTML = fixture;
      const stop = invalidate.length;
      startBadges(ctx as never);
      await vi.waitFor(() => expect(xaps().length).toBe(1), { timeout: 3000 });
      await xmrSettingsItem.setValue({ ...(await xmrSettingsItem.getValue()), ...patch });
      await vi.waitFor(() => expect(xaps().length, JSON.stringify(patch)).toBe(0));
      for (const cb of invalidate.splice(stop)) cb();
      await xmrSettingsItem.setValue({ badgesX: true, badgesNostr: true, nostrDiscovery: true, tipReceipts: true, badgeIcon: 'mono', badgeLabel: true });
    }
  });

  it('a recycled tweet node with another id gets a fresh button', async () => {
    document.body.innerHTML = fixture;
    startBadges(ctx as never);
    await vi.waitFor(() => expect(xaps().length).toBe(1), { timeout: 3000 });
    const first = xaps()[0];
    for (const a of document.querySelectorAll('article a[href*="/status/"]')) a.setAttribute('href', a.getAttribute('href')!.replace('2113662765525282909', '42'));
    window.dispatchEvent(new Event('wxt:locationchange'));
    await vi.waitFor(() => expect(xaps()[0]).not.toBe(first));
    expect(xaps().length).toBe(1);
    expect((xaps()[0] as HTMLElement).dataset.key).toBe('42:xbtoshi');
  });

  it('removal-only mutations that evict our hosts re-mount them (X virtualization)', async () => {
    document.body.innerHTML = `<main><div role="link" data-href="/XBToshi/status/99"><article>
      <span><a href="/XBToshi"><div class="font-semibold" dir="auto">CyberSatoshi</div></a></span>
      <a href="/XBToshi"><span dir="ltr">@XBToshi</span></a>
      <div class="whitespace-pre-wrap" dir="auto">hello</div>
    </article></div></main>`;
    startBadges(ctx as never);
    await vi.waitFor(() => expect(badges()).toBe(1), { timeout: 3000 });
    const article = document.querySelector('article')!;
    // removal-only DOM eviction (nothing added in the same batch)
    document.querySelector('xmradar-badge')!.remove();
    expect(badges()).toBe(0);
    await vi.waitFor(() => expect(badges()).toBe(1), { timeout: 3000 });
    expect(document.querySelector('xmradar-badge')!.closest('article')).toBe(article);
  });

  it('the hover card gets the pill after the name, redrawn on a look change without a new lookup', async () => {
    document.body.innerHTML = card;
    startBadges(ctx as never);
    await vi.waitFor(() => expect(badges()).toBe(1), { timeout: 3000 });
    expect(document.querySelector('#row > xmradar-badge')).not.toBeNull();
    const first = document.querySelector('xmradar-badge');
    await xmrSettingsItem.setValue({ ...(await xmrSettingsItem.getValue()), badgeIcon: 'none' });
    await vi.waitFor(() => expect(document.querySelector('xmradar-badge')).not.toBe(first));
    expect(badges()).toBe(1);
    expect(lookups()).toBe(1);
  });

  it('a new xmr.bio directory makes badges on screen look up again; a status-only change doesn’t', async () => {
    document.body.innerHTML = card;
    startBadges(ctx as never);
    await vi.waitFor(() => expect(badges()).toBe(1), { timeout: 3000 });
    expect(lookups()).toBe(1);
    await directoryStatusItem.setValue({ state: 'not-live', at: 1 });
    await new Promise((r) => setTimeout(r, 1200));
    expect(lookups()).toBe(1);
    await directoryStatusItem.setValue({ state: 'ok', at: 2, count: 1, generatedAt: 5 });
    await vi.waitFor(() => expect(lookups()).toBe(2), { timeout: 3000 });
    await vi.waitFor(() => expect(badges()).toBe(1), { timeout: 3000 });
  });

  describe('X self-claims on a profile page', () => {
    const SUB = '89fM69NVioz94JQrJFLGPDa8PMpjea7TV8JQktbLBLpX9gKMfrt3dge7KMdqg86coZjCxCm3fn1WKdM8WBMJhEdaUimo8Q3';
    const PIN = '<svg><path d="M13 21l-1 2-1-2v-5H4.5v-2.287"></path></svg>';
    const profile = (bio: string) => `<div data-testid="primaryColumn">
      <div data-testid="UserName"><span>Foo</span><span>@foo</span></div>
      <div data-testid="UserDescription">${bio}</div>
      <div data-testid="UserProfileHeader_Items"><a data-testid="UserUrl">xmr.bio/foo_tips</a></div>
      <article data-testid="tweet"><div><div>${PIN}</div><span data-testid="socialContext">Pinned</span></div>
        <div data-testid="User-Name"><a href="/foo">Foo</a><a href="/foo/status/77"><time></time></a></div>
        <div data-testid="tweetText">pay ${SUB}</div></article></div>`;
    const sent = () => send.mock.calls.map(([m]) => m).filter((m) => m.type === 'x-claims-seen');
    beforeEach(() => (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL('https://x.com/foo'));
    afterEach(() => (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL('http://localhost:3000/'));

    it('reads bio and Website once settled, the pinned post once it stayed; only changes are sent again', async () => {
      send.mockImplementation(async (m: { type: string }) => (m.type === 'x-claims-seen' ? { changed: true } : { badges: [], pending: [] }));
      document.body.innerHTML = profile(`Monero: ${ADDR}`);
      startBadges(ctx as never);
      await vi.waitFor(() => expect(sent().length).toBe(2), { timeout: 3000 });
      expect(sent()).toEqual([
        { type: 'x-claims-seen', handle: 'foo', place: 'bio', claim: { address: ADDR } },
        { type: 'x-claims-seen', handle: 'foo', place: 'url', claim: { xmrbio: 'foo_tips' } },
      ]);
      await vi.waitFor(() => expect(sent().length).toBe(3), { timeout: 4000 });
      expect(sent()[2]).toEqual({ type: 'x-claims-seen', handle: 'foo', place: 'pinned', claim: { address: SUB }, tweetId: '77' });
      // the bio changes: only the bio goes again, now without a claim
      document.querySelector('[data-testid="UserDescription"]')!.textContent = 'just a bio';
      await vi.waitFor(() => expect(sent().length).toBe(4), { timeout: 3000 });
      expect(sent()[3]).toEqual({ type: 'x-claims-seen', handle: 'foo', place: 'bio', claim: null });
    }, 10_000);

    it('a complete profile with no posts says it has no pinned post, after a wait', async () => {
      send.mockImplementation(async (m: { type: string }) => (m.type === 'x-claims-seen' ? { changed: false } : { badges: [], pending: [] }));
      document.body.innerHTML = profile('just a bio').replace(/<article[\s\S]*<\/article>/, '');
      startBadges(ctx as never);
      await vi.waitFor(() => expect(sent().length).toBe(2), { timeout: 3000 });
      await new Promise((r) => setTimeout(r, 3000));
      // not yet: the timeline may still be loading
      expect(sent().some((m) => m.place === 'pinned')).toBe(false);
      await vi.waitFor(() => expect(sent().find((m) => m.place === 'pinned')).toEqual({ type: 'x-claims-seen', handle: 'foo', place: 'pinned', claim: null }), { timeout: 5000 });
    }, 12_000);

    it('nothing is read with the switch off', async () => {
      await xmrSettingsItem.setValue({ ...(await xmrSettingsItem.getValue()), xClaims: false });
      document.body.innerHTML = profile(`Monero: ${ADDR}`);
      startBadges(ctx as never);
      await new Promise((r) => setTimeout(r, 1500));
      expect(sent()).toEqual([]);
    });

    it('a changed claim makes that handle look up again, and only that one', async () => {
      document.body.innerHTML = card;
      startBadges(ctx as never);
      await vi.waitFor(() => expect(badges()).toBe(1), { timeout: 3000 });
      await xClaimsChangedItem.setValue({ handle: 'someone_else', at: 1 });
      await new Promise((r) => setTimeout(r, 1200));
      expect(lookups()).toBe(1);
      await xClaimsChangedItem.setValue({ handle: 'xbtoshi', at: 2 });
      await vi.waitFor(() => expect(lookups()).toBe(2), { timeout: 3000 });
      await vi.waitFor(() => expect(badges()).toBe(1), { timeout: 3000 });
    });
  });

  it('clicking the pill opens the tip without following the card link', async () => {
    document.body.innerHTML = card;
    startBadges(ctx as never);
    await vi.waitFor(() => expect(mounted.length).toBe(1), { timeout: 3000 });
    const btn = mounted[0]!;
    expect(btn.localName).toBe('button');
    expect(btn.getAttribute('aria-label')).toBe('Accepts Monero — tip @XBToshi');
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
    btn.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(openTip).toHaveBeenCalledWith(ctx, 'XBToshi', badge);
  });

  it("the pill's tooltip carries the Xap totals, verified and claimed apart", async () => {
    document.body.innerHTML = card;
    startBadges(ctx as never);
    await vi.waitFor(() => expect(mounted[0]?.title).toContain('Xaps:'), { timeout: 3000 });
    expect(mounted[0]!.title).toBe('Accepts Monero — tip @XBToshi\nXaps: ɱ 0.004 verified (1 tipper) · ~ɱ 0.5 claimed (1 tipper, not confirmed by @XBToshi)');
  });

  it('people lists get the pill after the name, never for a mention in the bio', async () => {
    document.body.innerHTML = `<div data-testid="UserCell">
      <a href="/XBToshi" role="link" tabindex="-1"><img></a>
      <a href="/XBToshi" role="link"><div id="cellrow"><span>CyberSatoshi</span></div></a>
      <a href="/XBToshi" role="link" tabindex="-1"><div>@XBToshi</div></a>
      <div><a href="/kyc_rip" role="link"><div id="mention">@kyc_rip</div></a></div>
    </div>`;
    startBadges(ctx as never);
    await vi.waitFor(() => expect(badges()).toBe(1), { timeout: 3000 });
    expect(document.querySelector('#cellrow > xmradar-badge')).not.toBeNull();
    expect(document.querySelector('#mention xmradar-badge')).toBeNull();
  });

  it('notifications get pills on named actors, ignore snippet mentions, and draw xo rings on grouped avatars', async () => {
    const dirEntry = { source: 'xmrbio', address: ADDR, check: { ok: true, type: 'standard' }, verified: true, method: 'xmrbio:directory', xoCount: 10 };
    const xbtDir = { handle: 'xbtoshi', primary: dirEntry, entries: [dirEntry], differ: false } as unknown as Badge;
    const freedo = { handle: 'freedomxmr', primary: { ...dirEntry, xoCount: undefined }, entries: [{ ...dirEntry, xoCount: undefined }], differ: false } as unknown as Badge;
    const empty = (h: string) => ({ handle: h, primary: null, entries: [], differ: false }) as unknown as Badge;
    send.mockImplementation(async (m: { type: string; handles?: string[] }) => {
      if (m.type !== 'resolve-handles') return { totals: [], pending: [] };
      const map: Record<string, Badge> = { xbtoshi: xbtDir, freedomxmr: freedo };
      return { badges: (m.handles ?? []).map((h) => [h.toLowerCase(), map[h.toLowerCase()] ?? empty(h.toLowerCase())]), pending: [] };
    });

    document.body.innerHTML = `<div data-testid="primaryColumn">
      <article data-testid="notification" id="n-single">
        <div><ul style="overflow:hidden"><div><div data-testid="UserAvatar-Container-freedoMXMR"><a href="/freedoMXMR" tabindex="-1"></a></div></div></ul></div>
        <div><a href="/freedoMXMR" role="link" id="clash-link"><span>clash</span></a> reposted your post</div>
        <div>Snippet mentioning <a href="/XBToshi" role="link" id="snippet-mention">@XBToshi</a></div>
      </article>
      <article data-testid="notification" id="n-group">
        <div id="ring-outer"><ul style="overflow:hidden"><div id="av-wrap"><div data-testid="UserAvatar-Container-D_Rock"></div></div><div id="av-xbt-wrap"><div data-testid="UserAvatar-Container-XBToshi" id="av-xbt"></div></div></ul></div>
        <div><a href="/D_Rock" role="link"><span>D Rock</span></a> and 5 others reposted your post</div>
      </article>
    </div>`;
    const rect = (el: Element, r: { left: number; top: number; width: number; height: number }) =>
      (el.getBoundingClientRect = () => ({ ...r, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top, toJSON: () => r }) as DOMRect);
    rect(document.getElementById('av-xbt')!, { left: 40, top: 100, width: 30, height: 30 });
    rect(document.getElementById('av-xbt-wrap')!, { left: 40, top: 100, width: 34, height: 30 });
    rect(document.querySelector('#n-group ul')!, { left: 0, top: 100, width: 200, height: 30 });
    rect(document.getElementById('ring-outer')!, { left: 0, top: 100, width: 200, height: 30 });

    startBadges(ctx as never);
    await vi.waitFor(() => expect(badges()).toBe(1), { timeout: 3000 });
    expect(document.querySelector('#clash-link > xmradar-badge')?.getAttribute('data-key')).toBe('notif:freedomxmr');
    // snippet mention is NOT an actor in n-single's avatars, so it gets no badge
    expect(document.querySelector('#snippet-mention xmradar-badge')).toBeNull();
    // secondary actor in grouped notification gets an unclipped xo ring mounted above the tight overflow:hidden UL
    await vi.waitFor(() => expect(document.querySelectorAll('[data-xmradar-ring]').length).toBe(1), { timeout: 3000 });
    const ring = document.querySelector<HTMLElement>('[data-xmradar-ring]')!;
    expect(ring.getAttribute('data-xmradar-ring')).toBe('notif-av:xbtoshi');
    expect(ring.parentElement!.id).toBe('ring-outer');
    // clicking the notification pill opens tip without following the profile link
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
    mounted[0]!.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(openTip).toHaveBeenCalledWith(ctx, 'freedoMXMR', freedo);
  });

  it('quoted tweets get a pill and xo ring for the quoted author without touching the outer action bar', async () => {
    const dirEntry = { source: 'xmrbio', address: ADDR, check: { ok: true, type: 'standard' }, verified: true, method: 'xmrbio:directory', xoCount: 10 };
    const xbtDir = { handle: 'xbtoshi', primary: dirEntry, entries: [dirEntry], differ: false } as unknown as Badge;
    send.mockImplementation(async (m: { type: string; handles?: string[] }) => {
      if (m.type !== 'resolve-handles') return { totals: [], pending: [] };
      return {
        badges: (m.handles ?? []).map((h) => [
          h.toLowerCase(),
          h.toLowerCase() === 'xbtoshi' ? xbtDir : { handle: h.toLowerCase(), primary: null, entries: [], differ: false },
        ]),
        pending: [],
      };
    });

    document.body.innerHTML = `<div data-testid="primaryColumn"><article data-testid="tweet">
      <div data-testid="User-Name"><div><a href="/0xQuantic"><span>Quantic</span></a></div><a href="/0xQuantic/status/99"><time></time></a></div>
      <div role="link" id="quoted-card">
        <div id="qt-av-outer"><div style="overflow:hidden" id="qt-av-clip"><div id="qt-av-wrap"><div data-testid="Tweet-User-Avatar" id="qt-av"><div data-testid="UserAvatar-Container-XBToshi"></div></div></div></div></div>
        <div data-testid="User-Name"><div id="qt-row"><span>CyberSatoshi</span></div><div><span>@XBToshi</span></div></div>
      </div>
      <div role="group"><div><button data-testid="reply"></button></div><div><button aria-haspopup="menu"></button></div></div>
    </article></div>`;
    const rect = (el: Element, r: { left: number; top: number; width: number; height: number }) =>
      (el.getBoundingClientRect = () => ({ ...r, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top, toJSON: () => r }) as DOMRect);
    rect(document.getElementById('qt-av')!, { left: 20, top: 50, width: 23, height: 23 });
    rect(document.getElementById('qt-av-wrap')!, { left: 20, top: 50, width: 200, height: 23 });
    rect(document.getElementById('qt-av-clip')!, { left: 20, top: 50, width: 200, height: 23 });
    rect(document.getElementById('qt-av-outer')!, { left: 20, top: 50, width: 240, height: 23 });

    startBadges(ctx as never);
    await vi.waitFor(() => expect(badges()).toBe(1), { timeout: 3000 });
    expect(document.querySelector('#qt-row > xmradar-badge')?.getAttribute('data-key')).toBe('quote:xbtoshi');
    expect(xaps().length).toBe(0);
    const ring = document.querySelector<HTMLElement>('[data-xmradar-ring]')!;
    expect(ring.getAttribute('data-xmradar-ring')).toBe('quote:xbtoshi');
    expect(ring.parentElement!.id).toBe('qt-av-outer');
  });
});

