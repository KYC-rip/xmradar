import { npubEncode } from 'nostr-tools/nip19';
import { describe, expect, it } from 'vitest';
import { applyMentionMap, mentionedHandles, mentionPubkeys, normalizeMentionMap, normalizeNpub, pubkeyTags } from '../src/identity/mention-map';
import { articleTemplate, buildNote } from '../src/nostr/event';
import type { ExtractedArticle } from '../src/extractors/types';

// two stable keys for the tests: hex pubkeys and their npubs
const ALICE_PK = 'a'.repeat(64);
const BOB_PK = 'b'.repeat(64);
const ALICE_NPUB = npubEncode(ALICE_PK);
const BOB_NPUB = npubEncode(BOB_PK);

describe('normalizeNpub', () => {
  it('accepts an npub or a 64-hex pubkey, rejects anything else', () => {
    expect(normalizeNpub(ALICE_NPUB)).toBe(ALICE_NPUB);
    expect(normalizeNpub(ALICE_PK.toUpperCase())).toBe(ALICE_NPUB);
    expect(normalizeNpub(` npub1abc `)).toBeNull();
    expect(normalizeNpub('not-a-key')).toBeNull();
    expect(normalizeNpub(''.repeat(64))).toBeNull();
  });
});

describe('normalizeMentionMap', () => {
  it('normalizes handles (lowercase, @ stripped) and values to npub; drops bad entries', () => {
    const map = normalizeMentionMap({ '@Alice': ALICE_PK, 'Bob': BOB_NPUB, 'bad!!': ALICE_NPUB, 'Carol': 'nope', 'Dave': 42, '@': ALICE_NPUB });
    expect(map).toEqual({ alice: ALICE_NPUB, bob: BOB_NPUB });
  });
  it('ignores non-object input', () => {
    expect(normalizeMentionMap(null)).toEqual({});
    expect(normalizeMentionMap('[]')).toEqual({});
    expect(normalizeMentionMap([1, 2])).toEqual({});
  });
});

describe('mentionedHandles', () => {
  it('finds distinct handles, lowercased, in order', () => {
    expect(mentionedHandles('hey @Alice and @bob, @Alice again; email@not-a-mention @carol_l')).toEqual(['alice', 'bob', 'carol_l']);
    expect(mentionedHandles('no mentions here')).toEqual([]);
    // a longer word is not a 15-char handle mention
    expect(mentionedHandles('@thisnameistoolong')).toEqual([]);
  });
});

describe('applyMentionMap', () => {
  const directory = (h: string) => (h === 'alice' ? ALICE_NPUB : h === 'bob' ? BOB_NPUB : undefined);

  it('replaces mapped @handle mentions with nostr:npub1…; unknown handles keep @xxx', () => {
    const out = applyMentionMap('cc @alice and @charlie, @bob too', { overrides: {}, directory });
    expect(out.text).toBe(`cc nostr:${ALICE_NPUB} and @charlie, nostr:${BOB_NPUB} too`);
    expect(out.mentions).toEqual([
      { handle: 'alice', npub: ALICE_NPUB },
      { handle: 'bob', npub: BOB_NPUB },
    ]);
  });

  it('custom override wins over the directory', () => {
    const overrideNpub = npubEncode('c'.repeat(64));
    const out = applyMentionMap('@alice', { overrides: { alice: overrideNpub }, directory });
    expect(out.text).toBe(`nostr:${overrideNpub}`);
    expect(out.mentions).toEqual([{ handle: 'alice', npub: overrideNpub }]);
  });

  it('matches handles case-insensitively in both sources', () => {
    const overrides = normalizeMentionMap({ '@Alice': npubEncode('c'.repeat(64)) });
    const out = applyMentionMap('@Alice @BOB', { overrides, directory });
    expect(out.text).toBe(`nostr:${npubEncode('c'.repeat(64))} nostr:${BOB_NPUB}`);
    expect(out.mentions.map((m) => m.handle)).toEqual(['alice', 'bob']);
  });

  it('an unreachable directory (no lookup) still applies overrides only', () => {
    const out = applyMentionMap('@alice @bob', { overrides: { alice: ALICE_NPUB } });
    expect(out.text).toBe(`nostr:${ALICE_NPUB} @bob`);
  });

  it('mentions of the same handle are replaced everywhere but listed once', () => {
    const out = applyMentionMap('@alice hi @Alice', { overrides: {}, directory });
    expect(out.mentions).toHaveLength(1);
    expect(out.text.split(`nostr:${ALICE_NPUB}`)).toHaveLength(3);
  });

  it('an @ at a word boundary only: email addresses and longer handles are untouched', () => {
    const out = applyMentionMap('mail me@alice.io @alicex9 @alice', { overrides: {}, directory });
    expect(out.text).toBe(`mail me@alice.io @alicex9 nostr:${ALICE_NPUB}`);
    expect(out.mentions).toEqual([{ handle: 'alice', npub: ALICE_NPUB }]);
  });

  it('keeps @ inside URLs and @handle.com domain tails', () => {
    const out = applyMentionMap('see https://x.com/@alice/status/1 and @alice.com, but @alice here', { overrides: {}, directory });
    expect(out.text).toBe(`see https://x.com/@alice/status/1 and @alice.com, but nostr:${ALICE_NPUB} here`);
    expect(out.mentions).toEqual([{ handle: 'alice', npub: ALICE_NPUB }]);
  });

  it('keeps trailing punctuation outside the mention', () => {
    const out = applyMentionMap('@alice, hi! (@bob.)', { overrides: {}, directory });
    expect(out.text).toBe(`nostr:${ALICE_NPUB}, hi! (nostr:${BOB_NPUB}.)`);
  });

  it('never touches existing nostr:npub or nostr:nprofile tokens', () => {
    const out = applyMentionMap(`already linked: nostr:${ALICE_NPUB} and nostr:nprofile1qqtest @bob`, { overrides: {}, directory });
    expect(out.text).toBe(`already linked: nostr:${ALICE_NPUB} and nostr:nprofile1qqtest nostr:${BOB_NPUB}`);
    expect(out.mentions).toEqual([{ handle: 'bob', npub: BOB_NPUB }]);
  });

  it('accepts override values written as nostr:npub…', () => {
    const map = normalizeMentionMap({ alice: `nostr:${ALICE_NPUB}` });
    expect(map).toEqual({ alice: ALICE_NPUB });
  });
});

describe('mentionPubkeys / pubkeyTags', () => {
  it('decodes npubs to hex pubkeys, deduplicated; tags are NIP-01 p tags', () => {
    const pubkeys = mentionPubkeys([
      { handle: 'alice', npub: ALICE_NPUB },
      { handle: 'alice2', npub: ALICE_NPUB },
      { handle: 'bob', npub: BOB_NPUB },
    ]);
    expect(pubkeys).toEqual([ALICE_PK, BOB_PK]);
    expect(pubkeyTags(pubkeys)).toEqual([
      ['p', ALICE_PK],
      ['p', BOB_PK],
    ]);
    expect(pubkeyTags(['bad', ...pubkeys, ALICE_PK])).toHaveLength(2);
  });
});

describe('sync scenario: buildNote with mapped mentions', () => {
  it('the built kind-1 event carries nostr:npub1 mentions and p tags', () => {
    const mapped = applyMentionMap('gm @alice, @charlie has no key yet', { overrides: { charlie: ALICE_NPUB }, directory: (h) => (h === 'alice' ? ALICE_NPUB : undefined) });
    const ev = buildNote({ text: mapped.text, images: [], pubkeys: mentionPubkeys(mapped.mentions), now: 7 });
    expect(ev.kind).toBe(1);
    expect(ev.content).toContain(`nostr:${ALICE_NPUB}`);
    expect(ev.content).not.toContain('@alice');
    // charlie had no npub anywhere: override wins, so no @charlie stays either
    expect(ev.content).toContain('nostr:');
    const pTags = ev.tags.filter((t) => t[0] === 'p');
    expect(pTags).toEqual([['p', ALICE_PK]]);
    expect(ev.tags.some((t) => t[0] === 'client')).toBe(true);
  });

  it('an unmapped mention keeps @xxx and adds no p tag', () => {
    const mapped = applyMentionMap('hey @nobody', { overrides: {}, directory: () => undefined });
    const ev = buildNote({ text: mapped.text, images: [], pubkeys: mentionPubkeys(mapped.mentions), now: 8 });
    expect(ev.content).toBe('hey @nobody');
    expect(ev.tags.some((t) => t[0] === 'p')).toBe(false);
  });
});

describe('sync scenario: articleTemplate with mapped mentions', () => {
  const article: ExtractedArticle = {
    id: '123',
    title: 'hi',
    markdown: '',
    summary: '',
    images: [],
    publishedAt: 1_700_000_000_000,
  };

  it('the built kind-30023 event carries nostr:npub1 mentions and p tags', () => {
    const mapped = applyMentionMap('gm @bob and @dave', { overrides: {}, directory: (h) => (h === 'bob' ? BOB_NPUB : undefined) });
    const mappedTitle = applyMentionMap('gm @bob', { overrides: {}, directory: (h) => (h === 'bob' ? BOB_NPUB : undefined) });
    const ev = articleTemplate({
      article,
      postImages: [],
      prepared: new Map(),
      title: mappedTitle.text,
      summary: '',
      markdown: mapped.text,
      sourceUrl: 'https://x.com/a/status/123',
      pubkeys: mentionPubkeys([...mapped.mentions, ...mappedTitle.mentions]),
      now: 9,
    });
    expect(ev.kind).toBe(30023);
    expect(ev.content).toContain(`nostr:${BOB_NPUB}`);
    expect(ev.content).not.toContain('@bob');
    expect(ev.tags).toContainEqual(['p', BOB_PK]);
    expect(ev.tags.find((t) => t[0] === 'title')![1]).toContain(`nostr:${BOB_NPUB}`);
  });
});