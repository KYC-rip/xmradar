import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { neventEncode } from 'nostr-tools/nip19';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { quoteTag, syncedNeventFor } from '../src/nostr/quote-ref';
import { buildNote } from '../src/nostr/event';
import type { SyncedPosts } from '../src/nostr/synced';
import { quoteNeventFor } from '../src/entrypoints/content/composer';
import { takeQuoteShot } from '../src/entrypoints/content/quote-shot';
import { quotedStatusId } from '../src/extractors/x-quote';
import { ownStatusIdOf } from '../src/dom/selectors';
import { makeDoc } from './helpers';

vi.mock('../src/messaging', () => ({ sendToBackground: vi.fn() }));
import { sendToBackground } from '../src/messaging';

// PLAN-QUOTE-NEVENT (goal #8819): a quoted X post that is already synced to Nostr is quoted by its
// nevent (nostr:nevent1… in content + NIP-18 hex `q` tag) and the screenshot capture+upload is
// skipped; without a nevent the screenshot path stays exactly as it was. The nevent is resolved
// from the EMBEDDED quote box's status link, never the outer clicked tweet's own id, and the lookup
// only runs for a tweet that quotes something (a plain tweet can never self-quote its own synced nevent).
const EVENT_ID = 'a'.repeat(64);
const AUTHOR_PK = 'b'.repeat(64);
const RELAY = 'wss://relay.damus.io';
const NEVENT_FULL = neventEncode({ id: EVENT_ID, author: AUTHOR_PK, relays: [RELAY, 'wss://nos.lol'] });
const NEVENT_ID_ONLY = neventEncode({ id: EVENT_ID });
const NEVENT_RELAY = neventEncode({ id: EVENT_ID, relays: [RELAY] });
const NEVENT_AUTHOR = neventEncode({ id: EVENT_ID, author: AUTHOR_PK });
const NEVENT_BAD_CHECKSUM = `${NEVENT_FULL.slice(0, -1)}${NEVENT_FULL.endsWith('q') ? 'p' : 'q'}`;
const NADDR = 'naddr1qqxnzd3cxqmrzv3exgmr2wfeqgsxu35yyt0mwjjh8pcz4zprhxegz69t4wr9t74vk6zne58wzh0waycrqsqqqa28pccpzu';
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('quoteTag (NIP-18)', () => {
  it('decodes nevent into ["q", hexId, relay?, author?]', () => {
    expect(quoteTag(NEVENT_ID_ONLY)).toEqual(['q', EVENT_ID]);
    expect(quoteTag(NEVENT_RELAY)).toEqual(['q', EVENT_ID, RELAY]);
    expect(quoteTag(NEVENT_FULL)).toEqual(['q', EVENT_ID, RELAY, AUTHOR_PK]);
    expect(quoteTag(NEVENT_AUTHOR)).toEqual(['q', EVENT_ID, '', AUTHOR_PK]);
  });
  it('rejects non-nevent refs, corrupt checksums and empty inputs', () => {
    expect(quoteTag(NADDR)).toBeNull();
    expect(quoteTag(NEVENT_BAD_CHECKSUM)).toBeNull();
    expect(quoteTag('nevent1')).toBeNull();
    expect(quoteTag(null)).toBeNull();
    expect(quoteTag(undefined)).toBeNull();
  });
});

describe('syncedNeventFor', () => {
  const map: SyncedPosts = {
    '111': { ref: NEVENT_FULL, kind: 'note', at: 1 },
    '222': { ref: NADDR, kind: 'article', at: 2 },
    '333': { ref: 'nevent1', kind: 'note', at: 3 },
    '444': { ref: NEVENT_BAD_CHECKSUM, kind: 'note', at: 4 },
  };
  it('returns the nevent of a synced note', () => {
    expect(syncedNeventFor(map, '111')).toBe(NEVENT_FULL);
  });
  it('refuses articles (naddr), corrupt checksums, malformed refs, unknown ids and a null map', () => {
    expect(syncedNeventFor(map, '222')).toBeNull();
    expect(syncedNeventFor(map, '333')).toBeNull();
    expect(syncedNeventFor(map, '444')).toBeNull();
    expect(syncedNeventFor(map, '999')).toBeNull();
    expect(syncedNeventFor(null, '111')).toBeNull();
    expect(syncedNeventFor(map, null)).toBeNull();
  });
  it('never reads through the prototype chain', () => {
    expect(syncedNeventFor(map, '__proto__')).toBeNull();
    expect(syncedNeventFor(map, 'constructor')).toBeNull();
  });
});

describe('buildNote with a synced quote', () => {
  it('emits a NIP-18 hex q tag (not bech32 nevent) when quoteRef is given, and none otherwise', () => {
    const quoted = buildNote({ text: `look at this\n\nnostr:${NEVENT_FULL}`, images: [], quoteRef: NEVENT_FULL, now: 1 });
    expect(quoted.tags).toContainEqual(['q', EVENT_ID, RELAY, AUTHOR_PK]);
    expect(quoted.tags.some((t) => t[0] === 'q' && t[1]?.startsWith('nevent1'))).toBe(false);
    const plain = buildNote({ text: 'look at this', images: [], now: 1 });
    expect(plain.tags.some((t) => t[0] === 'q')).toBe(false);
    const bad = buildNote({ text: 'look at this', images: [], quoteRef: NEVENT_BAD_CHECKSUM, now: 1 });
    expect(bad.tags.some((t) => t[0] === 'q')).toBe(false);
  });
  it('trims cleanly when quoting a synced post with no commentary text', () => {
    const emptyComment = buildNote({ text: `\n\nnostr:${NEVENT_FULL}`, images: [], quoteRef: NEVENT_FULL, now: 1 });
    expect(emptyComment.content).toBe(`nostr:${NEVENT_FULL}`);
    expect(emptyComment.tags).toContainEqual(['q', EVENT_ID, RELAY, AUTHOR_PK]);
  });
});

describe('quotedStatusId edge cases', () => {
  const author = (h = 'alice', link = '') =>
    `<div data-testid="User-Name"><div><span>Alice</span></div><div><span>@${h}</span>${link}</div></div>`;

  it('ignores inline /status/ links inside quoted tweet text and non-X /status/ links', () => {
    const html = `
      <article data-testid="tweet" id="t">
        <a href="/me/status/2"><time>1h</time></a>
        <div role="link">
          ${author('alice', '<a href="/alice/status/111"><time>2h</time></a>')}
          <div data-testid="tweetText">See <a href="/other/status/999">other post</a></div>
        </div>
      </article>`;
    expect(quotedStatusId(makeDoc('https://x.com/me/status/2', html).getElementById('t')!)).toBe('111');

    // no permalink on quote box, only an inline status link inside tweetText + an external /status/ link
    const noPermalink = `
      <article data-testid="tweet" id="t">
        <a href="/me/status/2"><time>1h</time></a>
        <div role="link">
          ${author('alice')}
          <a href="https://status.example.com/status/888">Service status</a>
          <div data-testid="tweetText">See <a href="/other/status/999">other post</a></div>
        </div>
      </article>`;
    expect(quotedStatusId(makeDoc('https://x.com/me/status/2', noPermalink).getElementById('t')!)).toBeNull();
  });

  it('prefers the quote box own permalink over a nested quote inside it', () => {
    const html = `
      <article data-testid="tweet" id="t">
        <a href="/me/status/2"><time>1h</time></a>
        <div role="link">
          ${author('alice')}
          <div role="link">${author('bob', '<a href="/bob/status/777"><time>3h</time></a>')}</div>
          <a href="/alice/status/111"><time>2h</time></a>
        </div>
      </article>`;
    expect(quotedStatusId(makeDoc('https://x.com/me/status/2', html).getElementById('t')!)).toBe('111');
  });
});

describe('composer quote wiring on the live 2026-12 quote-box fixture', () => {
  // profile-XBToshi.html holds a tweet ("Here comes an even better one", status 2130718793953587476)
  // that quotes @XBToshi's "2M+ views on this iPhone Duo" post (status 2130651196063146471): the
  // outer clicked tweet's own id differs from the quoted post's id.
  const QUOTED_ID = '2130651196063146471';
  const OUTER_ID = '2130718793953587476';

  const fixtureArticle = () => {
    const doc = makeDoc(
      'https://x.com/XBToshi',
      readFileSync(join(process.cwd(), 'tests/fixtures/x-2026-12/profile-XBToshi.html'), 'utf8'),
    );
    const article = [...doc.querySelectorAll('article')].find((a) => quotedStatusId(a) === QUOTED_ID);
    expect(article).toBeTruthy();
    return article!;
  };

  afterEach(() => {
    vi.restoreAllMocks();
    delete (globalThis as { visualViewport?: unknown }).visualViewport;
  });

  it('outer id != quoted id, outer unsynced + quoted synced → the nevent quote wins, no screenshot', () => {
    const article = fixtureArticle();
    // the status id comes from the embedded quote box, not the outer clicked tweet
    expect(quotedStatusId(article)).toBe(QUOTED_ID);
    expect(ownStatusIdOf(article)).toBe(OUTER_ID);
    const synced: SyncedPosts = { [QUOTED_ID]: { ref: NEVENT_FULL, kind: 'note', at: 1 } };
    // the production wiring (composer's quoteNeventFor) finds the quoted post's nevent…
    expect(quoteNeventFor(article, synced)).toBe(NEVENT_FULL);
    // …while the pre-fix logic (outer tweet's own id) misses it entirely
    expect(syncedNeventFor(synced, ownStatusIdOf(article))).toBeNull();
    // on this branch the note carries the quoted post's nostr:nevent + NIP-18 hex q tag, and
    // takeQuoteShot is never called (composer's `quoted && !quoteNevent` guard), so no capture-quote goes out
    const note = buildNote({ text: `look at this\n\nnostr:${NEVENT_FULL}`, images: [], quoteRef: quoteNeventFor(article, synced)!, now: 1 });
    expect(note.tags).toContainEqual(['q', EVENT_ID, RELAY, AUTHOR_PK]);
    const send = vi.mocked(sendToBackground);
    expect(send).not.toHaveBeenCalled();
  });

  it('outer synced + quoted unsynced → no self-quote; the screenshot path runs unchanged', async () => {
    const article = fixtureArticle();
    const outerId = ownStatusIdOf(article)!;
    const synced: SyncedPosts = { [outerId]: { ref: NEVENT_FULL, kind: 'note', at: 1 } };
    // the pre-fix logic self-quoted the outer tweet's own nevent here; the fixed wiring refuses
    expect(quoteNeventFor(article, synced)).toBeNull();
    expect(syncedNeventFor(synced, outerId)).toBe(NEVENT_FULL); // what the pre-fix code did
    // with no nevent the unchanged screenshot path runs: capture-quote goes to the background
    const send = vi.mocked(sendToBackground);
    send.mockResolvedValue({ dataUrl: PNG } as never);
    (globalThis as { visualViewport?: unknown }).visualViewport = { scale: 1 };
    const shot = await takeQuoteShot(article, 'session-1', { restoreScroll: true });
    expect(shot).toMatchObject({ image: { alt: expect.stringContaining('Quoted post') } });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toMatchObject({ type: 'capture-quote', sessionId: 'session-1' });
  });

  it('a plain (non-quoting) tweet with a synced own id gets no self-quote', () => {
    const doc = makeDoc(
      'https://x.com/me/status/2',
      '<article data-testid="tweet" id="t"><div data-testid="tweetText">plain</div><a href="/me/status/2"><time datetime="2026-12-15T00:00:00Z">1h</time></a></article>',
    );
    const article = doc.getElementById('t')!;
    expect(quotedStatusId(article)).toBeNull();
    // the synced map holds this tweet's own id; the wiring must still refuse to self-quote
    expect(quoteNeventFor(article, { '2': { ref: NEVENT_FULL, kind: 'note', at: 1 } })).toBeNull();
    // the pre-fix logic (own status id) would have self-quoted it
    expect(syncedNeventFor({ '2': { ref: NEVENT_FULL, kind: 'note', at: 1 } }, ownStatusIdOf(article))).toBe(NEVENT_FULL);
  });
});

describe('takeQuoteShot without a synced nevent', () => {
  const author = `<div data-testid="User-Name"><div><span>Alice</span></div><div><span>@alice</span></div></div>`;
  const quoteBox = `<div role="link" data-href="/alice/status/111"><div data-testid="Tweet-User-Avatar"><img src="https://pbs.twimg.com/profile_images/a.jpg"></div>${author}<div data-testid="tweetText">the quoted post</div></div>`;
  const tweet = `<article data-testid="tweet" id="t"><a href="/me/status/2"><time datetime="2026-12-15T00:00:00Z">1h</time></a><div data-testid="tweetText">my comment</div>${quoteBox}</article>`;

  afterEach(() => {
    vi.restoreAllMocks();
    // happy-dom has no visualViewport; the capture path only reads its scale
    delete (globalThis as { visualViewport?: unknown }).visualViewport;
  });

  it('the screenshot path runs unchanged and returns the picture', async () => {
    const send = vi.mocked(sendToBackground);
    send.mockResolvedValue({ dataUrl: PNG } as never);
    (globalThis as { visualViewport?: unknown }).visualViewport = { scale: 1 };
    const doc = makeDoc('https://x.com/me/status/2', tweet);
    const shot = await takeQuoteShot(doc.getElementById('t')!, 'session-1');
    expect(shot).toMatchObject({ image: { alt: expect.stringContaining('the quoted post') } });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toMatchObject({ type: 'capture-quote', sessionId: 'session-1' });
  });
});
