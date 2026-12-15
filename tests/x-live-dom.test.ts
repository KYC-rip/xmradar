import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  authorLink,
  displayName,
  engagementOf,
  isNestedArticle,
  isOwn,
  outerWrapper,
  ownStatusIdOf,
  textEl,
} from '../src/dom/selectors';
import { profileClaimScope, quotedTweetSlots, tweetSlot } from '../src/identity/x-handle';
import { actionBars, insertXap, setXapCount } from '../src/entrypoints/content/x-xap';
import { insertXo, likeButtonFor } from '../src/entrypoints/content/x-xo';
import { shareButtonOf } from '../src/entrypoints/content/x-share';
import { postAvatar, profileAvatar } from '../src/entrypoints/content/x-xo-ring';
import { topRightRow } from '../src/entrypoints/content/x-synced';
import { findProofTweet, handleFromNav } from '../src/entrypoints/content/x-setup-card';
import { quoteAlt, quoteBox } from '../src/extractors/x-quote';
import { xExtractor } from '../src/extractors/x';
import { npubEncode } from 'nostr-tools/nip19';
import { makeDoc } from './helpers';

/**
 * Live 2026-12 X DOM fixtures (captured from x.com across profile, home, search, and permalink
 * pages with zero legacy data-testid attributes) parsed through the central selector module and
 * content-script entrypoints.
 */

const pages = {
  profile: { file: 'profile-XBToshi.html', url: 'https://x.com/XBToshi' },
  home: { file: 'home.html', url: 'https://x.com/home' },
  search: { file: 'search.html', url: 'https://x.com/search?q=bitcoin' },
  permalink: { file: 'permalink.html', url: 'https://x.com/XBToshi/status/2130678790665982466' },
} as const;

const load = (page: (typeof pages)[keyof typeof pages]) =>
  makeDoc(page.url, readFileSync(join(process.cwd(), 'tests/fixtures/x-2026-12', page.file), 'utf8'));

type Counts = [replies: number | null, reposts: number | null, likes: number | null, bookmarks: number | null, views: number | null];

const expected: Record<keyof typeof pages, { handle: string; name: string; text: string; statusId: string; counts: Counts | null }[]> = {
  profile: [
    { handle: '/XBToshi', name: 'CyberSatoshi 𓆙', text: 'Everything I build and run', statusId: '2130678790665982466', counts: [5, 10, 130, 157, 6431] },
    { handle: '/XBToshi', name: 'CyberSatoshi 𓆙', text: 'Here comes an even better one', statusId: '2130718793953587476', counts: [null, null, 3, null, 626] },
    { handle: '/XBToshi', name: 'CyberSatoshi 𓆙', text: '2M+ views on this iPhone Duo', statusId: '2130651196063146471', counts: null },
    { handle: '/XBToshi', name: 'CyberSatoshi 𓆙', text: 'Solid macro framework', statusId: '2130717358398546341', counts: [null, null, 9, 1, 749] },
    { handle: '/NoLimitGains', name: 'NoLimit', text: 'If you hold crypto right now', statusId: '2130248335751536842', counts: null },
    { handle: '/XBToshi', name: 'CyberSatoshi 𓆙', text: 'THORChain 3.22', statusId: '2130714887055941737', counts: [2, 20, 141, 11, 5979] },
    { handle: '/THORChain', name: 'THORChain', text: 'THORChain Network Update', statusId: '2130654686843752666', counts: null },
    { handle: '/XBToshi', name: 'CyberSatoshi 𓆙', text: 'MONERO', statusId: '2130708648406249673', counts: [1, 5, 47, 2, 1603] },
    { handle: '/Polymarket', name: 'Polymarket', text: 'Bitcoin', statusId: '2130692515544305808', counts: null },
    { handle: '/XBToshi', name: 'CyberSatoshi 𓆙', text: 'unkernel', statusId: '2130707294531076159', counts: [2, 2, 16, 17, 2333] },
    { handle: '/XBToshi', name: 'CyberSatoshi 𓆙', text: 'WebAssembly', statusId: '2126918345039487382', counts: null },
    { handle: '/XBToshi', name: 'CyberSatoshi 𓆙', text: 'idroid.run', statusId: '2130707342983639296', counts: [null, null, 1, null, 294] },
  ],
  home: [
    { handle: '/The_Cyber_News', name: 'Cyber Security News', text: 'NGINX Vulnerability', statusId: '2130889101251695004', counts: [1, 23, 91, 40, 7221] },
    { handle: '/yuzhouzhihui', name: '宇宙智慧', text: 'Clavicular has confirmed', statusId: '2130812729841582590', counts: [5, 1, 30, 13, 4853] },
    { handle: '/First_Ledger', name: 'First Ledger', text: 'JUST IN: Clavicular confirms', statusId: '2130782963428380987', counts: null },
    { handle: '/PANewsCN', name: 'PANews', text: 'Hyperliquid', statusId: '2130899308228845864', counts: [1, 1, 6, 1, 2064] },
    { handle: '/KOF97AI', name: 'Nathan AI Lab', text: 'thinking about setting', statusId: '2130654394853015899', counts: [9, 5, 55, 62, 3484] },
    { handle: '/nonetype_pwn', name: 'nonetype', text: 'V8 research', statusId: '2130685669316157713', counts: [null, 25, 92, 54, 3074] },
    { handle: '/0xor0ne', name: '0xor0ne', text: 'DRAM scrambling', statusId: '2130695432875483557', counts: [17, 15, 167, 82, 6604] },
    { handle: '/oracomputing', name: 'Ora Computing', text: 'Qwen4-35B-A3B', statusId: '2130718145732280438', counts: [40, 82, 1018, 1013, 49508] },
  ],
  search: [
    { handle: '/AshCrypto', name: 'Ash Crypto', text: 'BREAKING', statusId: '2130890975732289568', counts: [80, 62, 579, 9, 42792] },
    { handle: '/Kalshi', name: 'Kalshi', text: 'Quantum AI', statusId: '2130630425357754794', counts: [467, 1506, 11424, 709, 816749] },
    { handle: '/Polymarket', name: 'Polymarket', text: 'reclaims $50,000', statusId: '2130676176532177137', counts: [76, 118, 891, 17, 45942] },
    { handle: '/saylor', name: 'Michael Saylor', text: 'AI will take your job', statusId: '2130676081732788502', counts: [1634, 3397, 29923, 698, 988455] },
    { handle: '/DocumentingBTC', name: 'Documenting ₿itcoin 📄', text: 'Yale University', statusId: '2129363127783641279', counts: [715, 4444, 18460, 3786, 1902273] },
    { handle: '/XBToshi', name: 'CyberSatoshi 𓆙', text: 'Everything I build and run', statusId: '2130678790665982466', counts: [6, 11, 136, 168, 6731] },
    { handle: '/WatcherGuru', name: 'Watcher Guru', text: 'reclaims $50,000', statusId: '2130674061122711696', counts: [414, 817, 6461, 85, 332896] },
    { handle: '/WatcherGuru', name: 'Watcher Guru', text: 'trillion', statusId: '2130691113967046672', counts: [295, 540, 6358, 74, 269822] },
    { handle: '/pete_rizzo_', name: 'The Bitcoin Historian', text: 'HALVING', statusId: '2129147516759474555', counts: [89, 150, 984, 262, 118207] },
  ],
  permalink: [
    { handle: '/XBToshi', name: 'CyberSatoshi 𓆙', text: 'Everything I build and run', statusId: '2130678790665982466', counts: [6, 11, 136, 168, 6731] },
    { handle: '/quatreNFT', name: 'вщэщекш', text: 'buy cryptocurrency', statusId: '2130753544600895940', counts: [2, null, null, null, 119] },
    { handle: '/XBToshi', name: 'CyberSatoshi 𓆙', text: 'The first url in the list', statusId: '2130858468416631018', counts: [null, null, null, null, 46] },
    { handle: '/Bicoaster', name: 'Pablo', text: 'thank you', statusId: '2130900709000516057', counts: [1, null, 1, null, 15] },
    { handle: '/XBToshi', name: 'CyberSatoshi 𓆙', text: 'thanks for your support', statusId: '2130901678467817900', counts: [null, null, null, null, 11] },
    { handle: '/0xWeb3DevRel', name: 'Laboré 🗣️ 🛡️', text: 'Great contribution', statusId: '2130854890998001987', counts: [1, null, 1, null, 106] },
    { handle: '/XBToshi', name: 'CyberSatoshi 𓆙', text: 'Thanks!', statusId: '2130858552113987735', counts: [1, null, 1, null, 99] },
    { handle: '/digimamba', name: 'Eleazar Mamba', text: 'vibecoding', statusId: '2130693259056025981', counts: [1, null, 1, null, 197] },
    { handle: '/XBToshi', name: 'CyberSatoshi 𓆙', text: 'vibe coding', statusId: '2130694570249957851', counts: [null, null, 1, null, 195] },
  ],
};

const KEYS = ['replies', 'reposts', 'likes', 'bookmarks', 'views'] as const;

describe('2026-12 live X DOM captures', () => {
  for (const name of Object.keys(pages) as (keyof typeof pages)[]) {
    const page = pages[name];
    it(`${name}: every article yields handle, display name, text and status id`, () => {
      const doc = load(page);
      const articles = [...doc.querySelectorAll('article')];
      expect(articles.length, `${name}: article count`).toBe(expected[name].length);
      articles.forEach((a, i) => {
        const want = expected[name][i]!;
        const link = authorLink(a);
        expect(link, `${name}[${i}]: author link`).not.toBeNull();
        expect(link!.getAttribute('href'), `${name}[${i}]: handle`).toBe(want.handle);
        expect(displayName(a)?.textContent?.includes(want.name), `${name}[${i}]: display name "${want.name}"`).toBe(true);
        expect(textEl(a)?.textContent?.includes(want.text), `${name}[${i}]: text "${want.text}"`).toBe(true);
        expect(ownStatusIdOf(a), `${name}[${i}]: status id`).toBe(want.statusId);
      });
    });

    it(`${name}: engagement counts parse cleanly`, () => {
      const doc = load(page);
      const articles = [...doc.querySelectorAll('article')];
      articles.forEach((a, i) => {
        const want = expected[name][i]!;
        if (want.counts === null) {
          expect(a.querySelector('div[role="group"][aria-label]')).toBeNull();
          expect(engagementOf(a)).toBeNull();
          return;
        }
        const counts = engagementOf(a);
        expect(counts, `${name}[${i}]: aggregate parses`).not.toBeNull();
        KEYS.forEach((key, k) => expect(counts?.[key], `${name}[${i}]: ${key}`).toBe(want.counts![k]));
      });
    });
  }

  it('distinguishes wrapped timeline tweets, quoted tweets, and bare permalink focal tweets with quotes', () => {
    // 1. Wrapped timeline tweet quoting another tweet (home[1] quotes home[2])
    const home = load(pages.home);
    const outer = [...home.querySelectorAll('article')][1]!;
    expect(isNestedArticle(outer)).toBe(false);
    expect(outerWrapper(outer)?.getAttribute('data-href')).toBe('/yuzhouzhihui/status/2130812729841582590');
    const outerText = textEl(outer)!;
    expect(outerText.textContent).toContain('has confirmed');
    expect(isOwn(outer, outerText)).toBe(true);

    const inner = outer.querySelector('article')!;
    expect(isNestedArticle(inner)).toBe(true);
    const innerText = textEl(inner)!;
    expect(innerText.textContent).toContain('JUST IN');
    expect(isOwn(inner, innerText)).toBe(true);
    expect(isOwn(outer, innerText)).toBe(false);

    // Slot placement: outer gets display-name row anchor; quoted gets First_Ledger pill + avatar
    const outerSlot = tweetSlot(outer)!;
    expect(outerSlot).toMatchObject({ handle: 'yuzhouzhihui', statusId: '2130812729841582590' });
    expect(outerSlot.anchor.querySelector('div[class*="font-semibold"]')).not.toBeNull();
    const quotes = quotedTweetSlots(outer);
    expect(quotes).toHaveLength(1);
    expect(quotes[0]).toMatchObject({ handle: 'First_Ledger', key: 'quote:first_ledger' });
    expect(quotes[0]!.avatar?.classList.contains('x-avatar')).toBe(true);
    expect(quoteBox(outer)?.getAttribute('data-slot')).toBe('embedded-tweet-frame');
    expect(quoteAlt(quoteBox(outer)!)).toContain('First Ledger @First_Ledger');

    // 2. Bare permalink focal tweet that quotes another post: outerWrapper must NOT grab the quoted tweet's wrapper
    const focalDoc = makeDoc(
      'https://x.com/alice/status/111',
      `<main><article id="focus">
        <span><a href="/alice"><div class="font-semibold" dir="auto">Alice</div></a></span>
        <a href="/alice"><span dir="ltr">@alice</span></a>
        <div class="whitespace-pre-wrap" dir="auto">My focal comment</div>
        <a href="/alice/status/111">1h</a>
        <div data-slot="embedded-tweet-frame" role="link" data-href="/bob/status/222">
          <article id="quoted">
            <span><a href="/bob"><div class="font-semibold" dir="auto">Bob</div></a></span>
            <a href="/bob"><span dir="ltr">@bob</span></a>
            <div class="whitespace-pre-wrap" dir="auto">Quoted words</div>
          </article>
        </div>
      </article></main>`,
    );
    const focus = focalDoc.getElementById('focus')!;
    expect(outerWrapper(focus)).toBeNull();
    expect(ownStatusIdOf(focus)).toBe('111');
    expect(authorLink(focus)?.getAttribute('href')).toBe('/alice');
    expect(textEl(focus)?.textContent).toBe('My focal comment');
    expect(tweetSlot(focus)).toMatchObject({ handle: 'alice', statusId: '111' });
    expect(quotedTweetSlots(focus).map((q) => q.handle)).toEqual(['bob']);

    // 3. Timeline tweet wrapped in div[role="article"][data-href] (2026-12 mobile & updated timeline)
    const roleArticleDoc = makeDoc(
      'https://x.com/XBToshi',
      `<main><div role="article" data-href="/XBToshi/status/888"><article id="ra" role="none">
        <span><a href="/XBToshi"><div class="font-semibold" dir="auto">CyberSatoshi</div></a></span>
        <a href="/XBToshi"><span dir="ltr">@XBToshi</span></a>
        <div class="whitespace-pre-wrap" dir="auto">Own text</div>
        <div data-slot="embedded-tweet-frame" role="link" data-href="/other/status/999">
          <article id="ra-q">
            <span><a href="/other"><div class="font-semibold" dir="auto">Other</div></a></span>
            <a href="/other"><span dir="ltr">@other</span></a>
            <div class="whitespace-pre-wrap" dir="auto">Quoted text</div>
          </article>
        </div>
      </article></div></main>`,
    );
    const ra = roleArticleDoc.getElementById('ra')!;
    expect(outerWrapper(ra)?.getAttribute('data-href')).toBe('/XBToshi/status/888');
    expect(ownStatusIdOf(ra)).toBe('888');
    expect(authorLink(ra)?.getAttribute('href')).toBe('/XBToshi');
    expect(textEl(ra)?.textContent).toBe('Own text');
    expect(tweetSlot(ra)).toMatchObject({ handle: 'XBToshi', statusId: '888' });
    expect(quotedTweetSlots(ra).map((q) => q.handle)).toEqual(['other']);
  });

  it('extracts own post text and embedded 2026-12 video (excluding quoted video) for Copy to Nostr', () => {
    const doc = makeDoc(
      'https://x.com/XBToshi/status/2130707294531076159',
      `<main><div role="article" data-href="/XBToshi/status/2130707294531076159"><article id="v" role="none">
        <span><a href="/XBToshi"><div class="font-semibold" dir="auto">CyberSatoshi</div></a></span>
        <a href="/XBToshi"><span dir="ltr">@XBToshi</span></a>
        <div class="whitespace-pre-wrap" dir="auto">First unkernel, now iDroid.</div>
        <div aria-label="Video" data-press-control="" role="group">
          <div><video poster="https://pbs.twimg.com/amplify_video_thumb/2130707158883041280/img/2nxyptbib-6Ul9MK?format=jpg&name=medium" src="blob:https://x.com/own"></video></div>
        </div>
        <div data-slot="embedded-tweet-frame" role="link" data-href="/XBToshi/status/2126918345039487382">
          <article>
            <div class="whitespace-pre-wrap" dir="auto">Quoted post text</div>
            <div aria-label="Video" data-press-control="" role="group">
              <div><video poster="https://pbs.twimg.com/amplify_video_thumb/2126916535662923776/img/btV8MYoWvvkKF9-e?format=jpg&name=medium" src="blob:https://x.com/quoted"></video></div>
            </div>
          </article>
        </div>
      </article></div></main>`,
    );
    const extracted = xExtractor.extract(doc.getElementById('v')!, doc);
    expect(extracted).not.toBeNull();
    expect(extracted!.text).toBe('First unkernel, now iDroid.');
    expect(extracted!.sourceUrl).toBe('https://x.com/XBToshi/status/2130707294531076159');
    expect(extracted!.images).toEqual([
      {
        url: 'https://pbs.twimg.com/amplify_video_thumb/2130707158883041280/img/2nxyptbib-6Ul9MK?format=jpg&name=orig',
        kind: 'video',
        mediaId: '2130707158883041280',
        statusId: '2130707294531076159',
      },
    ]);
  });

  it('action bar: locale-independent Xap/xo insertion keeps SVG icons and detects like/unlike state', () => {
    const doc = makeDoc(
      'https://x.com/XBToshi',
      `<main><div role="link" data-href="/XBToshi/status/555"><article id="a">
        <div class="top-right"><button aria-label="Explain">G</button><button aria-haspopup="menu" aria-label="更多">...</button></div>
        <span><a href="/XBToshi"><div class="font-semibold" dir="auto">CyberSatoshi</div></a></span>
        <a href="/XBToshi"><span dir="ltr">@XBToshi</span></a>
        <a tabindex="-1" href="/XBToshi"><div class="x-avatar"><img alt="@XBToshi"></div></a>
        <div role="group">
          <div data-engagement-action="reply"><button aria-label="12 回复"><span class="x-engagement-pill"><svg class="ic"><use href="#icon-reply"></use></svg><span class="outer"><span class="x-animated-count-visual">12</span></span></span></button></div>
          <div data-engagement-action="like"><button aria-label="5 喜欢" aria-pressed="false"><svg></svg></button></div>
          <div><button data-engagement-action="share" aria-haspopup="menu" aria-label="分享"><svg></svg></button></div>
        </div>
      </article></div></main>`,
    );
    const a = doc.getElementById('a')!;
    const xap = insertXap(a, { handle: 'XBToshi', key: '555:xbtoshi', post: '555', onClick: () => {} });
    expect(xap).not.toBeNull();
    expect(xap!.querySelector('svg[data-xmradar="xap-icon"]')).not.toBeNull();
    expect(xap!.querySelector('[data-xmradar="xap-count"]')?.textContent).toBe('');
    // Cloned wrapper must not retain data-engagement-action="reply"
    expect(xap!.hasAttribute('data-engagement-action')).toBe(false);

    const xos = insertXo(a, { post: '555', author: 'a'.repeat(64), handle: 'XBToshi', own: false, sent: false });
    expect(xos).toHaveLength(1);
    expect(xos[0]!.querySelector('svg[data-xmradar="xo-icon"]')).not.toBeNull();
    expect(xos[0]!.querySelector('[data-xmradar="xo-count"]')).not.toBeNull();

    // Locale-independent like/unlike state via aria-pressed
    const likeBtn = likeButtonFor('555', doc);
    expect(likeBtn).toBeInstanceOf(HTMLElement);
    (likeBtn as HTMLElement).setAttribute('aria-pressed', 'true');
    expect(likeButtonFor('555', doc)).toBe('liked');

    // Locale-independent top-right row for synced mark & main-column avatar for xo ring
    expect(topRightRow(a)?.className).toBe('top-right');
    expect(postAvatar(a)?.classList.contains('x-avatar')).toBe(true);
  });

  it('2026-12 profile header: claim scope, profile avatar, nav handle, and proof tweet work without testids', () => {
    const npub = npubEncode('a'.repeat(64));
    const doc = makeDoc(
      'https://x.com/XBToshi',
      `<nav><a href="/home" aria-label="Home">Home</a><a href="/XBToshi" aria-label="Profile">Profile</a></nav>
       <main>
         <div id="hdr">
           <a href="/XBToshi/photo"><div class="x-avatar" id="pav"><img alt="@XBToshi"></div></a>
           <div><span><h1 class="font-semibold" dir="auto">CyberSatoshi</h1></span><span><span dir="ltr">@XBToshi</span></span></div>
           <div class="whitespace-pre-wrap" dir="auto">Monero bio ${npub}</div>
           <div><a href="https://t.co/abc" target="_blank">kyc.rip/swap</a><a href="/XBToshi/about">Joined Jan 2024</a></div>
           <div><a href="/XBToshi/following">58 Following</a></div>
         </div>
         <div role="link" data-href="/XBToshi/status/777"><article>
           <span><a href="/XBToshi"><div class="font-semibold" dir="auto">CyberSatoshi</div></a></span>
           <a href="/XBToshi"><span dir="ltr">@XBToshi</span></a>
           <div class="whitespace-pre-wrap" dir="auto">My key: ${npub}</div>
         </article></div>
       </main>`,
    );
    expect(handleFromNav(doc)).toBe('XBToshi');
    expect(profileAvatar(doc, 'XBToshi')?.id).toBe('pav');
    expect(profileClaimScope(doc, { hostname: 'x.com', pathname: '/XBToshi' })).toEqual({
      handle: 'XBToshi',
      bio: { text: `Monero bio ${npub}` },
      url: { text: 'kyc.rip/swap' },
    });
    expect(findProofTweet(doc, 'XBToshi', npub)).toBe('777');
  });

  it('2026-12 automated-account post: skips secondary "Automated by @handle" label and extracts real body', () => {
    const doc = makeDoc(
      'https://x.com/kyc_rip/status/2131181930054144430',
      `<main><div role="article" data-href="/kyc_rip/status/2131181930054144430"><article id="auto">
        <div>
          <a href="/kyc_rip"><div class="max-w-full text-body font-semibold text-primary block truncate min-w-0" dir="auto">KYC.rip - No-KYC Swap Aggregator</div></a>
          <a href="/kyc_rip"><span dir="ltr">@kyc_rip</span></a>
        </div>
        <div class="text-body text-secondary flex min-w-0 items-start gap-1">
          <div class="min-w-0">
            <div class="max-w-full text-body font-normal text-secondary whitespace-pre-wrap wrap-anywhere" dir="auto">
              <span>Automated by </span><span><a href="/XBToshi">@XBToshi</a></span>
            </div>
          </div>
        </div>
        <div class="flex flex-col gap-3">
          <div class="max-w-full text-lead font-normal text-primary whitespace-pre-wrap letterforms-chirp wrap-anywhere" dir="auto" lang="en">"Monero has no cap, so it inflates forever." It has tail emission: 0.6 XMR per block.</div>
        </div>
      </article></div></main>`,
    );
    const art = doc.getElementById('auto')!;
    const extracted = xExtractor.extract(art, doc);
    expect(extracted).not.toBeNull();
    expect(extracted!.text).toContain('Monero has no cap');
    expect(extracted!.text).not.toContain('Automated by');
    expect(extracted!.sourceUrl).toBe('https://x.com/kyc_rip/status/2131181930054144430');
    expect(authorLink(art)?.getAttribute('href')).toBe('/kyc_rip');
  });

  it('2026-12-15 0-engagement post (Views removed, no role="group"): Xap, xo, counter spans, Share button, and topRightRow all work', () => {
    const doc = makeDoc(
      'https://x.com/XBToshi',
      `<main><div role="article" data-href="/XBToshi/status/2132813753200914735"><article id="zero">
        <div class="header flex items-start justify-between">
          <div>
            <a href="/XBToshi"><div class="x-avatar"><img alt="@XBToshi"></div></a>
            <a href="/XBToshi"><div class="font-semibold" dir="auto">CyberSatoshi</div></a>
            <a href="/XBToshi"><span dir="ltr">@XBToshi</span></a>
          </div>
          <div class="top-right-more"><button aria-haspopup="menu" aria-label="More"><svg></svg></button></div>
        </div>
        <div class="whitespace-pre-wrap" dir="auto">Fresh zero-engagement post</div>
        <div class="action-bar flex items-center justify-between">
          <div data-engagement-action="reply"><button aria-label="0 Replies. Reply"><span class="x-engagement-pill"><svg class="ic"><use href="#icon-reply"></use></svg></span></button></div>
          <div data-engagement-action="retweet"><button aria-haspopup="menu" aria-label="0 reposts. Repost"><span class="x-engagement-pill"><svg></svg></span></button></div>
          <div data-engagement-action="like"><button aria-label="0 Likes. Like" aria-pressed="false"><span class="x-engagement-pill"><svg></svg></span></button></div>
          <div class="right-cluster">
            <button aria-label="Explain this post"><svg data-icon="icon-logo-grok"></svg></button>
            <button data-engagement-action="bookmark" aria-label="Bookmark"><svg></svg></button>
            <button data-engagement-action="share" aria-haspopup="menu" aria-label="Share"><svg></svg></button>
          </div>
        </div>
      </article></div></main>`,
    );
    const a = doc.getElementById('zero')!;
    expect(actionBars(a)).toHaveLength(1);
    const xap = insertXap(a, { handle: 'XBToshi', key: '2132813753200914735:xbtoshi', post: '2132813753200914735', onClick: () => {} });
    expect(xap).not.toBeNull();
    expect(xap!.querySelector('svg[data-xmradar="xap-icon"]')).not.toBeNull();
    // Synthesized count span when 0-reply template had no count span
    setXapCount(xap!, 'XBToshi', { verified: '0.005', verifying: '0', claimed: '0', verifiedTippers: 1, claimedTippers: 0, address: null, mine: [], at: 0 }, true);
    expect(xap!.querySelector('[data-xmradar="xap-count"]')?.textContent).toBe('0.005');

    const xos = insertXo(a, { post: '2132813753200914735', author: 'a'.repeat(64), handle: 'XBToshi', own: true, sent: true });
    expect(xos).toHaveLength(1);
    expect(xos[0]!.querySelector('[data-xmradar="xo-count"]')?.textContent).toBe('1');

    // Share button matches even without role="group"
    const shareBtn = a.querySelector('button[data-engagement-action="share"]')!;
    expect(shareButtonOf(shareBtn)).toBe(shareBtn);

    // Top-right row stays in the More wrapper and ignores Repost even without role="group"
    expect(topRightRow(a)?.className).toBe('top-right-more');
    a.querySelector('.top-right-more')?.remove();
    expect(topRightRow(a)).toBeNull();
  });

  it('2026-12-15 repost (outer <article role="none"> wrapping inner <article role="none">): mounts Xap, xo, and topRightRow while ignoring nested quote', () => {
    const doc = makeDoc(
      'https://x.com/mnr_network/reposts',
      `<main><div role="article" data-href="/XBToshi/status/2130708648406249673">
        <article id="repost-outer" role="none" class="flex flex-col gap-1">
          <div><a href="/mnr_network">You reposted</a></div>
          <article role="none" class="flex flex-col gap-1">
            <div class="header flex items-start justify-between">
              <div>
                <a href="/XBToshi"><div class="x-avatar"><img alt="@XBToshi"></div></a>
                <a href="/XBToshi"><div class="font-semibold" dir="auto">CyberSatoshi</div></a>
                <a href="/XBToshi"><span dir="ltr">@XBToshi</span></a>
              </div>
              <div class="repost-more"><button aria-haspopup="menu" aria-label="More"><svg></svg></button></div>
            </div>
            <div class="whitespace-pre-wrap" dir="auto">Reposted text</div>
            <div data-slot="embedded-tweet-frame" role="link" data-href="/Polymarket/status/2130692515544305808">
              <article>
                <div class="font-semibold" dir="auto">Polymarket</div>
                <div class="whitespace-pre-wrap" dir="auto">Quoted body</div>
                <div role="group">
                  <div data-engagement-action="reply"><button aria-label="Reply"><svg></svg></button></div>
                  <div><button data-engagement-action="share" aria-haspopup="menu"><svg></svg></button></div>
                </div>
              </article>
            </div>
            <div role="group" aria-label="5 reposts, 69 likes">
              <div data-engagement-action="reply"><button aria-label="0 Replies. Reply"><span class="x-engagement-pill"><svg></svg></span></button></div>
              <div data-engagement-action="retweet"><button aria-haspopup="menu" aria-label="5 reposts. Reposted"><span class="x-engagement-pill"><svg></svg></span></button></div>
              <div data-engagement-action="like"><button aria-label="69 Likes. Liked" aria-pressed="true"><span class="x-engagement-pill"><svg></svg></span></button></div>
              <div>
                <button aria-label="Explain this post"><svg></svg></button>
                <button data-engagement-action="bookmark" aria-label="Bookmark"><svg></svg></button>
                <button data-engagement-action="share" aria-haspopup="menu" aria-label="Share"><svg></svg></button>
              </div>
            </div>
          </article>
        </article>
      </div></main>`,
    );
    const outer = doc.getElementById('repost-outer')!;
    // Finds only the reposted tweet's own action bar, never the quoted tweet's bar
    expect(actionBars(outer)).toHaveLength(1);
    const xap = insertXap(outer, { handle: 'XBToshi', key: '2130708648406249673:xbtoshi', post: '2130708648406249673', onClick: () => {} });
    expect(xap).not.toBeNull();
    expect(xap!.closest('[data-slot="embedded-tweet-frame"]')).toBeNull();
    const xos = insertXo(outer, { post: '2130708648406249673', author: 'a'.repeat(64), handle: 'XBToshi', own: true, sent: false });
    expect(xos).toHaveLength(1);
    expect(topRightRow(outer)?.className).toBe('repost-more');
  });
});
