import { npubEncode } from 'nostr-tools/nip19';
import { describe, expect, it } from 'vitest';
import { badgeNpubMap, prefillRow, saveMappingRow } from '../src/identity/profile-shortcut';
import { fromPath } from '../src/identity/x-handle';
import type { Badge, BadgeEntry } from '../src/identity/resolve';

const ALICE_PK = 'a'.repeat(64);
const BOB_PK = 'b'.repeat(64);
const ALICE_NPUB = npubEncode(ALICE_PK);
const BOB_NPUB = npubEncode(BOB_PK);

const entry = (e: Partial<BadgeEntry>): BadgeEntry => ({
  source: 'nostr',
  address: '8t2QtcV9AsQ5DUgzJ7ZdH5XSdZz9vSzv1',
  check: { ok: true, type: 'standard' },
  verified: true,
  method: 'nip39:client',
  ...e,
});

const badge = (handle: string, entries: BadgeEntry[]): Badge => ({ handle, primary: entries[0] ?? null, entries, differ: false });

describe('profile handle parsing (x.com/<handle>)', () => {
  it('reads the handle of a profile path', () => {
    expect(fromPath('/alice')).toBe('alice');
    expect(fromPath('/Alice/')).toBe('Alice');
    expect(fromPath('/alice/photo/1')).toBe('alice');
    expect(fromPath('/alice/with_replies')).toBe('alice');
  });
  it('refuses app pages, sub-pages of tweets and non-handles', () => {
    expect(fromPath('/home')).toBeNull();
    expect(fromPath('/search?q=x')).toBeNull();
    expect(fromPath('/i/user')).toBeNull();
    expect(fromPath('/explore')).toBeNull();
    expect(fromPath('/alice/status/123')).toBe('alice');
    expect(fromPath('/')).toBeNull();
    expect(fromPath('')).toBeNull();
    expect(fromPath(null)).toBeNull();
    expect(fromPath('/toolonghandle12345')).toBeNull();
    expect(fromPath('/bad-handle')).toBeNull();
  });
});

describe('prefillRow', () => {
  it('pre-fills the editor row with @handle and lowercases it', () => {
    expect(prefillRow('Alice', null)).toEqual({ handle: '@alice', npub: '' });
    expect(prefillRow('@Alice', ALICE_NPUB)).toEqual({ handle: '@alice', npub: ALICE_NPUB });
  });
  it('leaves the npub empty when the directory has no answer', () => {
    expect(prefillRow('bob', null).npub).toBe('');
  });
});

describe('saveMappingRow', () => {
  it('merges a valid row into the custom map without mutating the input', () => {
    const before = { carol: BOB_NPUB };
    const res = saveMappingRow(before, '@alice', ALICE_NPUB);
    expect(res.ok && res.map).toEqual({ alice: ALICE_NPUB, carol: BOB_NPUB });
    expect(before).toEqual({ carol: BOB_NPUB });
  });
  it('accepts nostr:npub… and 64-hex values and replaces an existing entry', () => {
    const res = saveMappingRow({ alice: BOB_NPUB }, 'alice', ALICE_PK.toUpperCase());
    expect(res.ok && res.map).toEqual({ alice: ALICE_NPUB });
    const res2 = saveMappingRow({}, '@bob', `nostr:${BOB_NPUB}`);
    expect(res2.ok && res2.map).toEqual({ bob: BOB_NPUB });
  });
  it('rejects an invalid npub with an inline error and keeps the map', () => {
    const res = saveMappingRow({ alice: ALICE_NPUB }, 'alice', 'not-a-key');
    expect(res.ok).toBe(false);
    expect(!res.ok && res.error).toMatch(/npub/i);
  });
  it('rejects an invalid handle', () => {
    expect(saveMappingRow({}, '@bad-handle', ALICE_NPUB).ok).toBe(false);
    expect(saveMappingRow({}, '', ALICE_NPUB).ok).toBe(false);
  });
  it('drops nothing: normalizes legacy junk keys out of the stored map', () => {
    const res = saveMappingRow({ '@Alice': ALICE_NPUB, 'bad-key': 'x' }, 'bob', BOB_NPUB);
    expect(res.ok && res.map).toEqual({ alice: ALICE_NPUB, bob: BOB_NPUB });
  });
});

describe('badgeNpubMap (xmr.bio directory resolution)', () => {
  it('maps handles to their npub, the xmr.bio entry first', () => {
    const badges: [string, Badge][] = [
      [
        'alice',
        badge('alice', [
          entry({ source: 'xself', pubkey: BOB_PK }),
          entry({ source: 'xmrbio', pubkey: ALICE_PK, method: 'xmrbio:directory' }),
        ]),
      ],
      ['bob', badge('bob', [entry({ source: 'nostr', pubkey: BOB_PK })])],
    ];
    const map = badgeNpubMap(badges);
    expect(map.get('alice')).toBe(ALICE_NPUB);
    expect(map.get('bob')).toBe(BOB_NPUB);
  });
  it('omits handles with no verified pubkey: the editor leaves npub empty', () => {
    const badges: [string, Badge][] = [
      ['dave', badge('dave', [entry({ verified: false, pubkey: ALICE_PK })])],
      ['erin', badge('erin', [entry({ pubkey: undefined })])],
      ['frank', badge('frank', [])],
    ];
    const map = badgeNpubMap(badges);
    expect([...map.keys()]).toEqual([]);
    expect(prefillRow('dave', map.get('dave') ?? null)).toEqual({ handle: '@dave', npub: '' });
  });
  it('an unreachable directory degrades to an empty map, never throws', () => {
    expect(badgeNpubMap([]).size).toBe(0);
  });
});