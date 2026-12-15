import { normalizeNpub } from './mention-map';

/**
 * Row-based editing of the custom @handle → npub overrides (goal #8297), for the options page.
 *
 * The stored format stays the same JSON map (`mentionMapItem`: handle → npub), so mappings saved by
 * earlier versions load unchanged; the editor itself is form rows (handle + npub per row), never raw
 * JSON. These helpers are the parser the UI and the unit tests share:
 *  - `mapToRows` loads a stored map into form rows (backward compatibility);
 *  - `rowsToMap` turns form rows back into the stored map, flagging invalid rows for inline errors;
 *  - `parsePastedLines` turns pasted text (`handle npub1…`, one pair per line) into rows;
 *  - `directorySuggestions` reads handle → npub pairs out of an xmr.bio directory response for the
 *    autocomplete. Suggestions only: the signature is not verified here, and the user still sees and
 *    confirms the filled value before saving.
 */

const HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;
const HEX64_RE = /^[0-9a-f]{64}$/;

export interface MapRow {
  handle: string;
  npub: string;
}

export interface InvalidRow {
  /** 0-based index of the offending row in the editor */
  index: number;
  field: 'handle' | 'npub';
  message: string;
}

export const INVALID_HANDLE = 'Use an X handle: letters, numbers and _ up to 15 characters.';
export const INVALID_NPUB = 'Enter an npub1… key or a 64-hex pubkey.';
export const EMPTY_NPUB = 'The npub is missing.';
export const DUPLICATE_HANDLE = 'This handle appears more than once; remove the extra row.';

/** A stored `handle → npub` map as editor rows, in the map's key order. */
export function mapToRows(map: Record<string, string>): MapRow[] {
  return Object.entries(map ?? {}).map(([handle, npub]) => ({ handle, npub }));
}

/**
 * Editor rows back into the stored map. Fully empty rows are ignored; a row with a handle but no
 * (valid) npub, a bad handle, or a repeated handle is reported so the UI can show an inline error
 * and keep everything unsaved. Valid rows normalize exactly like the JSON path did: handles
 * lowercased with the `@` stripped, npubs (or `nostr:npub…` / 64-hex) normalized to `npub1…`.
 */
export function rowsToMap(rows: readonly MapRow[]): { map: Record<string, string>; invalid: InvalidRow[] } {
  const map: Record<string, string> = {};
  const invalid: InvalidRow[] = [];
  const seen = new Set<string>();
  rows.forEach((row, index) => {
    const handleRaw = row.handle.trim();
    const npubRaw = row.npub.trim();
    if (!handleRaw && !npubRaw) return; // an untouched blank row
    const handle = handleRaw.replace(/^@/, '').toLowerCase();
    if (!HANDLE_RE.test(handle)) {
      invalid.push({ index, field: 'handle', message: INVALID_HANDLE });
      return;
    }
    if (!npubRaw) {
      invalid.push({ index, field: 'npub', message: EMPTY_NPUB });
      return;
    }
    const npub = normalizeNpub(npubRaw);
    if (!npub) {
      invalid.push({ index, field: 'npub', message: INVALID_NPUB });
      return;
    }
    if (seen.has(handle)) {
      invalid.push({ index, field: 'handle', message: DUPLICATE_HANDLE });
      return;
    }
    seen.add(handle);
    map[handle] = npub;
  });
  return { map, invalid };
}

const TOKEN_SPLIT = /[\s,;:\t]+/;

/**
 * Pasted text as rows: one `handle npub` pair per line (spaces, tabs, commas, semicolons or colons
 * between them; a leading `@` and a `nostr:` prefix are fine). Lines without two usable tokens, or
 * with an invalid value, come back as rejected with the line and why, never as a row.
 */
export function parsePastedLines(text: string): { rows: MapRow[]; rejected: { line: string; message: string }[] } {
  const rows: MapRow[] = [];
  const rejected: { line: string; message: string }[] = [];
  for (const rawLine of (text ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const tokens = line.split(TOKEN_SPLIT).filter(Boolean);
    if (tokens.length < 2) {
      rejected.push({ line, message: 'Need a handle and an npub on one line.' });
      continue;
    }
    const handle = tokens[0]!.replace(/^@/, '').toLowerCase();
    if (!HANDLE_RE.test(handle)) {
      rejected.push({ line, message: INVALID_HANDLE });
      continue;
    }
    const npub = normalizeNpub(tokens.slice(1).join(':')); // `carol:nostr:npub1…` splits on colons; rejoin them
    if (!npub) {
      rejected.push({ line, message: INVALID_NPUB });
      continue;
    }
    rows.push({ handle, npub });
  }
  return { rows, rejected };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The xmr.bio directory response as autocomplete suggestions: lowercase handle → `npub1…`, for every
 * entry that carries a linked `nostr_pubkey`. Accepts the signed envelope (the payload string is
 * parsed) or a bare `{ entries: [...] }`; anything else is empty. Suggestions only — the editor
 * shows the filled value and the user saves it knowingly.
 */
export function directorySuggestions(response: unknown): Map<string, string> {
  const out = new Map<string, string>();
  let data: unknown = response;
  if (isObj(response) && typeof response.payload === 'string') {
    try {
      data = JSON.parse(response.payload);
    } catch {
      return out;
    }
  }
  if (!isObj(data) || !Array.isArray(data.entries)) return out;
  for (const e of data.entries as unknown[]) {
    if (!isObj(e)) continue;
    const handle = typeof e.handle === 'string' ? e.handle.toLowerCase() : '';
    const pubkey = typeof e.nostr_pubkey === 'string' ? e.nostr_pubkey.toLowerCase() : '';
    if (!HANDLE_RE.test(handle) || !HEX64_RE.test(pubkey)) continue;
    const npub = normalizeNpub(pubkey);
    if (npub && !out.has(handle)) out.set(handle, npub);
  }
  return out;
}