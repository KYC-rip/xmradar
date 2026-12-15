import { npubEncode } from 'nostr-tools/nip19';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  DUPLICATE_HANDLE,
  INVALID_HANDLE,
  INVALID_NPUB,
  directorySuggestions,
  mapToRows,
  parsePastedLines,
  rowsToMap,
} from '../src/identity/mention-rows';
import { mentionMapItem } from '../src/settings';
import { mountMentionMap } from '../src/ui/mention-map-panel';

const ALICE_PK = 'a'.repeat(64);
const BOB_PK = 'b'.repeat(64);
const ALICE_NPUB = npubEncode(ALICE_PK);
const BOB_NPUB = npubEncode(BOB_PK);

describe('mapToRows (backward compatibility with JSON-stored maps)', () => {
  it('loads a stored handle→npub map into form rows unchanged', () => {
    const rows = mapToRows({ alice: ALICE_NPUB, bob: BOB_NPUB });
    expect(rows).toEqual([
      { handle: 'alice', npub: ALICE_NPUB },
      { handle: 'bob', npub: BOB_NPUB },
    ]);
  });
  it('an empty or missing map gives no rows', () => {
    expect(mapToRows({})).toEqual([]);
    expect(mapToRows(undefined as never)).toEqual([]);
  });
});

describe('rowsToMap', () => {
  it('normalizes like the old JSON path: @ stripped, handle lowercased, hex/nostr: values to npub', () => {
    const { map, invalid } = rowsToMap([
      { handle: '@Alice', npub: ALICE_PK.toUpperCase() },
      { handle: 'bob', npub: `nostr:${BOB_NPUB}` },
    ]);
    expect(map).toEqual({ alice: ALICE_NPUB, bob: BOB_NPUB });
    expect(invalid).toEqual([]);
  });
  it('skips fully blank rows', () => {
    const { map, invalid } = rowsToMap([
      { handle: '', npub: '' },
      { handle: 'alice', npub: ALICE_NPUB },
    ]);
    expect(map).toEqual({ alice: ALICE_NPUB });
    expect(invalid).toEqual([]);
  });
  it('flags an invalid npub inline (not a bech32 npub, not 64-hex)', () => {
    const { map, invalid } = rowsToMap([{ handle: 'alice', npub: 'npub1too-short' }]);
    expect(map).toEqual({});
    expect(invalid).toEqual([{ index: 0, field: 'npub', message: INVALID_NPUB }]);
  });
  it('flags a handle that is not an X handle', () => {
    const { invalid } = rowsToMap([{ handle: 'no good!', npub: ALICE_NPUB }]);
    expect(invalid).toEqual([{ index: 0, field: 'handle', message: INVALID_HANDLE }]);
  });
  it('flags a row with a handle but no npub', () => {
    const { invalid } = rowsToMap([{ handle: 'alice', npub: '  ' }]);
    expect(invalid).toEqual([{ index: 0, field: 'npub', message: 'The npub is missing.' }]);
  });
  it('flags a repeated handle after the first row', () => {
    const { map, invalid } = rowsToMap([
      { handle: 'alice', npub: ALICE_NPUB },
      { handle: '@Alice', npub: BOB_NPUB },
    ]);
    expect(map).toEqual({ alice: ALICE_NPUB });
    expect(invalid).toEqual([{ index: 1, field: 'handle', message: DUPLICATE_HANDLE }]);
  });
  it('round-trips: rows → map → rows keeps every entry', () => {
    const rows = [
      { handle: 'alice', npub: ALICE_NPUB },
      { handle: 'bob', npub: BOB_NPUB },
    ];
    const { map } = rowsToMap(rows);
    expect(mapToRows(map)).toEqual(rows);
  });
});

describe('parsePastedLines', () => {
  it('reads handle npub pairs from pasted lines, whatever the separator', () => {
    const { rows, rejected } = parsePastedLines(`@Alice ${ALICE_NPUB}\nbob,${BOB_PK}\ncarol:nostr:${npubEncode('c'.repeat(64))}\t`);
    expect(rows).toEqual([
      { handle: 'alice', npub: ALICE_NPUB },
      { handle: 'bob', npub: BOB_NPUB },
      { handle: 'carol', npub: npubEncode('c'.repeat(64)) },
    ]);
    expect(rejected).toEqual([]);
  });
  it('rejects lines without two usable tokens, or with a bad value', () => {
    const { rows, rejected } = parsePastedLines(`lonely-handle\n${ALICE_NPUB}\nbad!! ${ALICE_NPUB}\n@dave nope`);
    expect(rows).toEqual([]);
    expect(rejected.map((r) => r.message)).toEqual([
      'Need a handle and an npub on one line.',
      'Need a handle and an npub on one line.',
      INVALID_HANDLE,
      INVALID_NPUB,
    ]);
    expect(rejected.map((r) => r.line)).toEqual(['lonely-handle', ALICE_NPUB, 'bad!! ' + ALICE_NPUB, '@dave nope']);
  });
  it('empty input gives nothing', () => {
    expect(parsePastedLines('')).toEqual({ rows: [], rejected: [] });
    expect(parsePastedLines('\n \n')).toEqual({ rows: [], rejected: [] });
  });
});

describe('directorySuggestions (xmr.bio autocomplete)', () => {
  const entries = [
    { handle: 'alice', address: 'x', nostr_pubkey: ALICE_PK },
    { handle: 'bob', address: 'x' }, // no linked key: not a suggestion
    { handle: 'BAD HANDLE', address: 'x', nostr_pubkey: BOB_PK },
    { handle: 'carol', address: 'x', nostr_pubkey: 'zz' },
  ];
  it('maps handle → npub from a bare { entries } response', () => {
    const s = directorySuggestions({ entries });
    expect(s.get('alice')).toBe(ALICE_NPUB);
    expect(s.size).toBe(1);
  });
  it('reads the entries out of the signed envelope payload string', () => {
    const s = directorySuggestions({ payload: JSON.stringify({ v: 1, service: 'xmr.bio', entries }), signature: 'x', public_key: 'y' });
    expect(s.get('alice')).toBe(ALICE_NPUB);
    expect(s.size).toBe(1);
  });
  it('a broken payload, a missing entries array or garbage is empty, never a throw', () => {
    expect(directorySuggestions({ payload: '{oops', signature: 'x', public_key: 'y' }).size).toBe(0);
    expect(directorySuggestions({ entries: 'nope' }).size).toBe(0);
    expect(directorySuggestions(null).size).toBe(0);
    expect(directorySuggestions([1, 2]).size).toBe(0);
  });
});
describe('mention-map editor panel (options page, form rows — no JSON typing)', () => {
  const MARKUP = `
    <div id="mm" data-mention-map="root">
      <div data-mention-map="rows" class="stack"></div>
      <div class="row">
        <button data-mention-map="add" type="button">Add row</button>
        <button data-mention-map="save" type="button">Save</button>
        <span data-mention-map="saved" class="saved"></span>
        <span data-mention-map="count" class="row-hint" role="status"></span>
      </div>
      <span data-mention-map="error" class="error row-hint" role="alert"></span>
      <details>
        <textarea data-mention-map="paste-input"></textarea>
        <button data-mention-map="paste-add" type="button">Add as rows</button>
      </details>
    </div>`;
  const q = (name: string) => document.querySelector<HTMLElement>(`[data-mention-map="${name}"]`)!;
  const rows = () => [...q('rows').children] as HTMLElement[];
  const inputs = (row: HTMLElement) => row.querySelectorAll('input') as NodeListOf<HTMLInputElement>;
  const rowError = (row: HTMLElement) => row.querySelector('.error') as HTMLElement;

  beforeEach(() => {
    fakeBrowser.reset();
    document.body.innerHTML = MARKUP;
  });

  const mount = async () => {
    await mountMentionMap(document.getElementById('mm')!);
    await vi.waitFor(() => expect(rows().length).toBeGreaterThan(0));
  };

  it('renders a form-based editor: one blank row, no textarea for the map itself', async () => {
    await mount();
    expect(rows()).toHaveLength(1);
    expect(inputs(rows()[0]!)[0]!.placeholder).toBe('@handle');
    expect(inputs(rows()[0]!)[1]!.placeholder).toBe('npub1… or 64-hex pubkey');
    expect(document.getElementById('mm')!.querySelector('textarea[data-mention-map="input"]')).toBeNull();
    expect(q('count').textContent).toBe('');
  });

  it('loads mappings stored by the old JSON editor as rows (backward compatibility)', async () => {
    await mentionMapItem.setValue({ alice: ALICE_NPUB, bob: BOB_NPUB });
    await mount();
    expect(rows()).toHaveLength(2);
    expect(inputs(rows()[0]!)[0]!.value).toBe('alice');
    expect(inputs(rows()[0]!)[1]!.value).toBe(ALICE_NPUB);
    expect(inputs(rows()[1]!)[0]!.value).toBe('bob');
    expect(q('count').textContent).toBe('2 overrides');
  });

  it('shows an inline error for an invalid npub and saves nothing', async () => {
    await mount();
    const row = rows()[0]!;
    inputs(row)[0]!.value = 'alice';
    inputs(row)[1]!.value = 'npub1short';
    q('save').click();
    await vi.waitFor(() => expect(rowError(row).classList.contains('hidden')).toBe(false));
    expect(rowError(row).textContent).toBe(INVALID_NPUB);
    expect(inputs(row)[1]!.classList.contains('invalid')).toBe(true);
    expect(await mentionMapItem.getValue()).toEqual({});
    expect(q('saved').textContent).toBe('');
  });

  it('an inline error clears when the npub is fixed, and a valid save stores the map', async () => {
    await mount();
    const row = rows()[0]!;
    inputs(row)[0]!.value = '@Alice';
    inputs(row)[1]!.value = 'nope';
    q('save').click();
    await vi.waitFor(() => expect(rowError(row).textContent).toBe(INVALID_NPUB));
    inputs(row)[1]!.value = ALICE_PK.toUpperCase();
    inputs(row)[1]!.dispatchEvent(new Event('input', { bubbles: true }));
    expect(rowError(row).textContent).toBe('');
    q('save').click();
    await vi.waitFor(async () => expect(await mentionMapItem.getValue()).toEqual({ alice: ALICE_NPUB }));
    await vi.waitFor(() => expect(q('saved').textContent).toBe('Saved'));
    expect(q('count').textContent).toBe('1 override');
  });

  it('Add row appends an empty row and × discards a row', async () => {
    await mount();
    q('add').click();
    expect(rows()).toHaveLength(2);
    rows()[0]!.querySelector<HTMLButtonElement>('button')!.click();
    expect(rows()[0]!.dataset.discarded).toBe('1');
    expect(q('count').textContent).toBe('');
  });

  it('paste-a-list turns pasted lines into rows and reports skipped lines', async () => {
    await mount();
    const paste = q('paste-input') as HTMLTextAreaElement;
    paste.value = `alice ${ALICE_NPUB}\nbroken line\nbob ${BOB_PK}`;
    q('paste-add').click();
    await vi.waitFor(() => expect(rows()).toHaveLength(3));
    expect(inputs(rows()[1]!)[0]!.value).toBe('alice');
    expect(inputs(rows()[1]!)[1]!.value).toBe(ALICE_NPUB);
    expect(inputs(rows()[2]!)[0]!.value).toBe('bob');
    expect(inputs(rows()[2]!)[1]!.value).toBe(BOB_NPUB);
    expect(q('error').textContent).toContain('1 line skipped');
    expect(paste.value).toBe('');
  });
});
