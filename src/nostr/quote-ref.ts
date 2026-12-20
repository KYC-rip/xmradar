/**
 * Quoting a post that XMRadar already copied to Nostr (goal #8819): when the quoted X post has a synced
 * note, the copy references its nevent in content (NIP-21/27) and carries a NIP-18 `q` tag with the
 * decoded hex event id, optional relay hint, and optional author pubkey — no screenshot needed.
 */
import { decode as nip19Decode } from 'nostr-tools/nip19';
import type { SyncedPosts } from './synced';

const HEX64 = /^[0-9a-f]{64}$/;

/**
 * NIP-18 `q` tag for a `nevent1…` reference: `['q', hexEventId, relay?, authorPubkey?]`,
 * or null when the string is not a valid `nevent`.
 */
export function quoteTag(nevent: string | null | undefined): string[] | null {
  if (!nevent || !nevent.startsWith('nevent1')) return null;
  try {
    const d = nip19Decode(nevent);
    if (d.type !== 'nevent' || !HEX64.test(d.data.id)) return null;
    const relay = d.data.relays?.find((r) => typeof r === 'string' && r.length > 0) ?? '';
    const author = d.data.author && HEX64.test(d.data.author) ? d.data.author : '';
    if (author) return ['q', d.data.id, relay, author];
    if (relay) return ['q', d.data.id, relay];
    return ['q', d.data.id];
  } catch {
    return null;
  }
}

/**
 * The nevent of the X post with status id `statusId`, when the local synced map holds it as a valid note;
 * otherwise null. Articles, malformed refs and unknown ids all give null (the screenshot path stays).
 */
export function syncedNeventFor(synced: SyncedPosts | null | undefined, statusId: string | null | undefined): string | null {
  if (!statusId || !synced) return null;
  const entry = Object.prototype.hasOwnProperty.call(synced, statusId) ? synced[statusId] : undefined;
  return entry?.kind === 'note' && quoteTag(entry.ref) ? entry.ref : null;
}
