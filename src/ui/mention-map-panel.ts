import { mentionMapItem, directoryStatusItem } from '../settings';
import { normalizeNpub } from '../identity/mention-map';
import { directorySuggestions, mapToRows, parsePastedLines, rowsToMap, type MapRow } from '../identity/mention-rows';
import { DIRECTORY_URL } from '../identity/directory';
import { optionalPart, part, setStatus } from './dom';

/**
 * Custom @handle → npub overrides (goal #8297): a row-based form on the options page — one handle and
 * one npub per row, with add and per-row discard buttons, inline bech32 validation, paste-a-list
 * support and an optional xmr.bio directory lookup that fills the npub from the handle alone.
 * No raw JSON anywhere; the storage format is unchanged, so mappings saved by earlier versions
 * load as rows.
 */

interface RowEls {
  root: HTMLElement;
  handle: HTMLInputElement;
  npub: HTMLInputElement;
  error: HTMLElement;
  note: HTMLElement;
  discard: HTMLButtonElement;
}

export async function mountMentionMap(root: HTMLElement) {
  const rowsEl = part(root, 'mention-map', 'rows');
  const errorEl = part(root, 'mention-map', 'error');
  const savedEl = part(root, 'mention-map', 'saved');
  const countEl = part(root, 'mention-map', 'count');
  const pasteInput = optionalPart<HTMLTextAreaElement>(root, 'mention-map', 'paste-input');

  /** xmr.bio suggestions: lowercase handle → npub, fetched lazily the first time it's needed. */
  let suggestions: Map<string, string> | null = null;
  let suggestionsFailed = false;
  const loadSuggestions = async (): Promise<Map<string, string> | null> => {
    if (suggestions || suggestionsFailed) return suggestions;
    try {
      const res = await fetch(DIRECTORY_URL, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      suggestions = directorySuggestions(await res.json());
    } catch {
      suggestionsFailed = true; // offline or the directory is down: no lookup, nothing breaks
    }
    return suggestions;
  };

  const count = (n: number) => {
    countEl.textContent = n ? `${n} override${n === 1 ? '' : 's'}` : '';
  };

  const rowError = (els: RowEls, message: string) => {
    els.error.textContent = message;
    els.error.classList.toggle('hidden', !message);
    els.npub.classList.toggle('invalid', !!message);
  };

  const resetRowErrors = () => {
    for (const wrap of [...rowsEl.children]) {
      const el = wrap as HTMLElement;
      const err = el.querySelector('.error');
      const npubIn = el.querySelectorAll('input')[1];
      if (err) {
        err.textContent = '';
        err.classList.toggle('hidden', true);
      }
      npubIn?.classList.toggle('invalid', false);
    }
  };

  /** Every rendered row (blank ones included, so invalid indexes line up with the DOM). */
  const allRows = (): MapRow[] =>
    [...rowsEl.children]
      .filter((w) => !(w as HTMLElement).dataset.discarded)
      .map((wrap) => {
        const inputs = wrap.querySelectorAll('input');
        return { handle: (inputs[0] as HTMLInputElement).value, npub: (inputs[1] as HTMLInputElement).value };
      });

  const filledRows = () => allRows().filter((r) => r.handle.trim() || r.npub.trim());

  const refreshCount = () => count(filledRows().length);

  const makeRow = (row: MapRow = { handle: '', npub: '' }): RowEls => {
    const wrap = document.createElement('div');
    wrap.className = 'row mention-row';
    const handle = document.createElement('input');
    handle.type = 'text';
    handle.placeholder = '@handle';
    handle.spellcheck = false;
    handle.autocomplete = 'off';
    handle.setAttribute('aria-label', 'X handle');
    const npub = document.createElement('input');
    npub.type = 'text';
    npub.className = 'mono';
    npub.placeholder = 'npub1… or 64-hex pubkey';
    npub.spellcheck = false;
    npub.autocomplete = 'off';
    npub.setAttribute('aria-label', 'npub or 64-hex pubkey');
    const note = document.createElement('span');
    note.className = 'row-hint filled';
    const error = document.createElement('span');
    error.className = 'error row-hint hidden';
    error.setAttribute('role', 'alert');
    const discard = document.createElement('button');
    discard.type = 'button';
    discard.className = 'danger icon';
    discard.textContent = '×';
    discard.setAttribute('aria-label', 'Discard this row');

    const els: RowEls = { root: wrap, handle, npub, error, note, discard };

    const validate = () => {
      const value = npub.value.trim();
      if (!value || normalizeNpub(value)) rowError(els, '');
      else rowError(els, 'Enter an npub1… key or a 64-hex pubkey.');
    };
    npub.addEventListener('input', validate);
    npub.addEventListener('blur', validate);

    // typing a known handle (from the xmr.bio directory) fills the npub when it's still empty
    handle.addEventListener('change', () => {
      void (async () => {
        const h = handle.value.trim().replace(/^@/, '').toLowerCase();
        const dir = h ? await loadSuggestions() : null;
        const found = dir?.get(h);
        if (found && !npub.value.trim()) {
          npub.value = found;
          note.textContent = 'filled from the xmr.bio directory';
          rowError(els, '');
        }
      })();
    });
    npub.addEventListener('input', () => (note.textContent = ''));

    // pasting "handle npub" (or "handle,npub") into a row splits it into the two fields;
    // extra pasted lines become extra rows
    wrap.addEventListener('paste', (e) => {
      const text = (e as ClipboardEvent).clipboardData?.getData('text') ?? '';
      const tokens = text.trim().split(/[\s,;\t]+/).filter(Boolean);
      if (tokens.length < 2) return;
      const parsed = parsePastedLines(text);
      if (!parsed.rows.length) return;
      e.preventDefault();
      const first = parsed.rows[0]!;
      handle.value = first.handle;
      npub.value = first.npub;
      note.textContent = '';
      rowError(els, '');
      for (const extra of parsed.rows.slice(1)) addRow(extra);
      refreshCount();
    });

    discard.addEventListener('click', () => {
      wrap.dataset.discarded = '1';
      wrap.classList.add('hidden');
      refreshCount();
      if (!filledRows().length) addRow();
    });

    handle.value = row.handle;
    npub.value = row.npub;
    wrap.append(handle, npub, discard, error, note);
    rowsEl.append(wrap);
    return els;
  };

  const addRow = (row: MapRow = { handle: '', npub: '' }) => makeRow(row);

  // Backward compatibility: whatever map is stored (from the old JSON editor or a newer device),
  // it loads into rows; the storage format is the same JSON map.
  void mentionMapItem.getValue().then((map) => {
    const rows = mapToRows(map);
    rowsEl.textContent = '';
    if (rows.length) rows.forEach((r) => addRow(r));
    else addRow();
    count(Object.keys(map).length);
  });

  part<HTMLButtonElement>(root, 'mention-map', 'add').addEventListener('click', () => addRow());

  const save = async () => {
    const rows = allRows();
    const { map, invalid } = rowsToMap(rows);
    resetRowErrors();
    if (!filledRows().length) {
      await mentionMapItem.setValue({});
      setStatus(errorEl, '');
      count(0);
      savedEl.textContent = 'Saved';
      setTimeout(() => (savedEl.textContent = ''), 1500);
      return;
    }
    if (invalid.length) {
      // inline errors on the offending rows; nothing is saved until they are fixed
      const rendered = [...rowsEl.children].filter((w) => !(w as HTMLElement).dataset.discarded) as HTMLElement[];
      for (const bad of invalid) {
        const el = rendered[bad.index];
        const err = el?.querySelector('.error');
        const input = el?.querySelectorAll('input')[bad.field === 'npub' ? 1 : 0];
        if (err) {
          err.textContent = bad.message;
          err.classList.toggle('hidden', false);
        }
        if (bad.field === 'npub') input?.classList.add('invalid');
      }
      rendered[invalid[0]!.index]?.querySelector<HTMLElement>('input')?.focus();
      setStatus(errorEl, `Fix the ${invalid.length} highlighted ${invalid.length === 1 ? 'row' : 'rows'} and save again.`, 'error');
      return;
    }
    await mentionMapItem.setValue(map);
    setStatus(errorEl, '');
    count(Object.keys(map).length);
    savedEl.textContent = 'Saved';
    setTimeout(() => (savedEl.textContent = ''), 1500);
  };

  part<HTMLButtonElement>(root, 'mention-map', 'save').addEventListener('click', () => void save().catch((e) => setStatus(errorEl, `Couldn't save: ${(e as Error).message}`, 'error')));

  // paste-a-list: several `handle npub` lines at once become rows
  part<HTMLButtonElement>(root, 'mention-map', 'paste-add')?.addEventListener('click', () => {
    const text = pasteInput?.value ?? '';
    const { rows, rejected } = parsePastedLines(text);
    if (!rows.length && !rejected.length) return;
    for (const row of rows) addRow(row);
    refreshCount();
    const parts = [
      rows.length ? `Added ${rows.length} row${rows.length === 1 ? '' : 's'}` : '',
      rejected.length ? `${rejected.length} line${rejected.length === 1 ? '' : 's'} skipped (${rejected[0]!.message}${rejected.length > 1 ? `, +${rejected.length - 1} more` : ''})` : '',
    ].filter(Boolean);
    setStatus(errorEl, `${parts.join('; ')}.`, rejected.length ? 'warn' : '');
    if (pasteInput) pasteInput.value = '';
  });

  // a nudge when the directory is known not to be live: the lookup silently does nothing
  void directoryStatusItem.getValue().then((st) => {
    if (st?.state === 'not-live') suggestionsFailed = true;
  });
}
