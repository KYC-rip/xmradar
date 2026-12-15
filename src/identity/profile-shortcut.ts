import { npubEncode } from 'nostr-tools/nip19';
import type { Badge } from './resolve';
import { HANDLE_RE } from './envelope';
import { normalizeMentionMap, normalizeNpub } from './mention-map';

/**
 * One-tap shortcut on X profile pages (intent #8341): the pure logic behind the profile-page button
 * that adds the current profile's @handle to the custom @handle→npub override map.
 *
 * The button opens the structured row editor pre-filled with the handle, and the npub is resolved from
 * xmr.bio's signed directory (via the background's cached badge lookup) when it answers; a lookup that
 * fails, times out or finds nothing leaves the npub field empty for manual entry. Saving persists
 * through the same `mentionMapItem` slot the options-page editor uses, so the mapping applies to
 * future X→Nostr syncs.
 */

/** A row of the editor: one handle and its npub (empty until resolved or typed). */
export interface MappingRow {
  handle: string;
  npub: string;
}

/** The editor's prefill state for a profile handle: `@handle`, plus the directory's npub when there is one. */
export function prefillRow(handle: string, directoryNpub: string | null): MappingRow {
  return { handle: `@${handle.replace(/^@/, '').toLowerCase()}`, npub: directoryNpub ?? '' };
}

/**
 * The npub each handle maps to, from the background's badge lookup: the xmr.bio directory entry first
 * (the signed, X-verified link), other verified entries with a pubkey as fallback. Handles without a
 * usable key are simply absent — the editor then leaves the npub field empty.
 */
export function badgeNpubMap(badges: Iterable<[string, Badge]>): Map<string, string> {
  const dir = new Map<string, string>();
  for (const [handle, badge] of badges) {
    const entry =
      badge.entries.find((e) => e.source === 'xmrbio' && e.verified && e.pubkey) ??
      badge.entries.find((e) => e.verified && e.pubkey);
    if (entry?.pubkey) dir.set(handle.toLowerCase(), npubEncode(entry.pubkey));
  }
  return dir;
}

/**
 * Validate one editor row and merge it into the custom override map. Accepts `@handle` or bare
 * handles, npub / `nostr:npub…` / 64-hex pubkey values; an existing entry for the handle is replaced.
 * Never mutates the input map.
 */
export function saveMappingRow(
  map: Record<string, string>,
  handle: string,
  npub: string,
): { ok: true; map: Record<string, string> } | { ok: false; error: string } {
  const h = handle.trim().replace(/^@/, '');
  if (!HANDLE_RE.test(h)) return { ok: false, error: 'Enter a valid X handle (1–15 letters, digits or _).' };
  const n = normalizeNpub(npub);
  if (!n) return { ok: false, error: 'Enter a valid npub (npub1…), nostr:npub1… or a 64-hex pubkey.' };
  return { ok: true, map: { ...normalizeMentionMap(map), [h.toLowerCase()]: n } };
}