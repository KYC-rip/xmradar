import { decode, npubEncode } from 'nostr-tools/nip19';

/**
 * @username → npub replacement for X→Nostr sync (goal #8297): when a mentioned X account has a Nostr key
 * in the mapping source, the copied post carries `nostr:npub1…` and a `p` tag for it instead of `@xxx`.
 *
 * Sources, in priority order:
 *  1. the user's custom override map (a JSON object of handle → npub, kept in `mentionMapItem`);
 *  2. xmr.bio's signed directory (the badge entries the background already resolves, whose
 *     `pubkey` is the linked Nostr key).
 * A handle neither source knows keeps its original `@xxx`.
 */

const HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;
const HEX64_RE = /^[0-9a-f]{64}$/;
/** bech32 npub: the human-readable part "npub" plus 58 bech32 characters */
const NPUB_RE = /^npub1[02-9ac-hj-np-z]{58}$/;

/**
 * `@handle` mentions: an @ at a word boundary (not glued to a word, dot or another @ — so no emails),
 * handle of 1–15 X handle characters, not followed by more handle characters and not a domain tail
 * (`@handle.com` is a domain, not a mention). Trailing punctuation stays outside the match.
 */
const MENTION_RE = /(^|[^\p{L}\p{N}_.@])@([A-Za-z0-9_]{1,15})(?![A-Za-z0-9_])(?!\.[A-Za-z0-9])/gu;
/** text before an @ that ends inside a URL: the @ is part of the link, not a mention */
const URL_BEFORE = /(?:\S*:\/\/|(?:^|\s)www\.)\S*$/i;

/** A value the user gave for one handle: an npub, `nostr:npub…`, or a 64-hex pubkey. null when neither. */
export function normalizeNpub(value: string): string | null {
  const v = value.trim().replace(/^nostr:/, '');
  if (NPUB_RE.test(v)) return v;
  if (HEX64_RE.test(v.toLowerCase())) return npubEncode(v.toLowerCase());
  return null;
}

/**
 * The custom override map as a normalized `handle(lowercase) → npub` record.
 * Keys may carry a leading `@`; values must be an npub or 64-hex pubkey. Anything else is dropped,
 * never fatal — one bad entry must not disable the whole map.
 */
export function normalizeMentionMap(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const handle = key.trim().replace(/^@/, '').toLowerCase();
    if (!HANDLE_RE.test(handle) || typeof value !== 'string') continue;
    const npub = normalizeNpub(value);
    if (npub) out[handle] = npub;
  }
  return out;
}

/** The distinct mentioned handles of a text, lowercased and in order of first appearance. */
export function mentionedHandles(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(MENTION_RE)) {
    // an @ inside a URL (…/username/status) is part of the link, not a mention
    if (URL_BEFORE.test(text.slice(0, m.index! + m[1]!.length))) continue;
    const h = m[2]!.toLowerCase();
    if (!seen.has(h)) {
      seen.add(h);
      out.push(h);
    }
  }
  return out;
}

export interface MappedMention {
  handle: string;
  npub: string;
}

export interface MentionMapResult {
  /** the text with every mapped `@handle` replaced by its `nostr:npub1…` mention; unmapped ones untouched */
  text: string;
  /** every distinct mention that was replaced, in order of first appearance */
  mentions: MappedMention[];
}

/**
 * Replace the mapped `@handle` mentions in `text` with `nostr:npub1…`.
 * `overrides` (the user's custom map, already normalized) wins over `directory` (xmr.bio's signed
 * directory lookup by lowercase handle); a handle neither has stays as it is.
 */
export function applyMentionMap(text: string, opts: { overrides: Record<string, string>; directory?: (handle: string) => string | undefined }): MentionMapResult {
  const mentions: MappedMention[] = [];
  const seen = new Set<string>();
  const out = text.replace(MENTION_RE, (match, prefix: string, handle: string, offset: number) => {
    // an @ inside a URL stays part of the link
    if (URL_BEFORE.test(text.slice(0, offset + prefix.length))) return match;
    const h = handle.toLowerCase();
    const npub = opts.overrides[h] ?? opts.directory?.(h);
    if (!npub) return match;
    if (!seen.has(h)) {
      seen.add(h);
      mentions.push({ handle: h, npub });
    }
    return `${prefix}nostr:${npub}`;
  });
  return { text: out, mentions };
}

/** Deduplicated hex pubkeys of the mapped mentions, for the event's `p` tags (NIP-01). */
export function mentionPubkeys(mentions: readonly MappedMention[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of mentions) {
    try {
      const d = decode(m.npub);
      if (d.type === 'npub' && !seen.has(d.data)) {
        seen.add(d.data);
        out.push(d.data);
      }
    } catch {
      // an invalid npub never reaches here from applyMentionMap; skip it rather than throw
    }
  }
  return out;
}

/** `p` tags (NIP-01) for hex pubkeys, deduplicated; used for kind-1 and kind-30023 events. */
export function pubkeyTags(pubkeys: readonly string[]): string[][] {
  const seen = new Set<string>();
  const out: string[][] = [];
  for (const pk of pubkeys) {
    if (!HEX64_RE.test(pk) || seen.has(pk)) continue;
    seen.add(pk);
    out.push(['p', pk]);
  }
  return out;
}