import { mentionMapItem } from '../settings';
import { normalizeMentionMap } from '../identity/mention-map';
import { part, setStatus } from './dom';

/**
 * Custom @handle → npub overrides (goal #8297): a JSON map on the options page, e.g.
 * `{ "alice": "npub1…", "bob": "64-hex…" }`. The custom map wins over xmr.bio's directory when a
 * copied post's @mentions are replaced with nostr:npub1… mentions.
 */
export async function mountMentionMap(root: HTMLElement) {
  const input = part<HTMLTextAreaElement>(root, 'mention-map', 'input');
  const errorEl = part(root, 'mention-map', 'error');
  const savedEl = part(root, 'mention-map', 'saved');
  const countEl = part(root, 'mention-map', 'count');

  const count = (n: number) => {
    countEl.textContent = n ? `${n} override${n === 1 ? '' : 's'}` : '';
  };

  void mentionMapItem.getValue().then((map) => {
    input.value = Object.keys(map).length ? JSON.stringify(map, null, 2) : '';
    count(Object.keys(map).length);
  });

  const save = async () => {
    const raw = input.value.trim();
    if (!raw) {
      setStatus(errorEl, '');
      await mentionMapItem.setValue({});
      count(0);
      savedEl.textContent = 'Saved';
      setTimeout(() => (savedEl.textContent = ''), 1500);
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return setStatus(errorEl, `Not valid JSON: ${(e as Error).message}`, 'error');
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return setStatus(errorEl, 'The map must be a JSON object of handle → npub.', 'error');
    const map = normalizeMentionMap(parsed);
    const bad = Object.keys(parsed as Record<string, unknown>).filter((k) => !(k.replace(/^@/, '').toLowerCase() in map));
    if (bad.length) {
      // save the valid ones; say which entries were dropped
      await mentionMapItem.setValue(map);
      setStatus(errorEl, `Ignored ${bad.length} bad ${bad.length === 1 ? 'entry' : 'entries'} (need handle → npub or 64-hex pubkey): ${bad.slice(0, 3).join(', ')}${bad.length > 3 ? '…' : ''}`, 'warn');
    } else {
      await mentionMapItem.setValue(map);
      setStatus(errorEl, '');
    }
    count(Object.keys(map).length);
    savedEl.textContent = 'Saved';
    setTimeout(() => (savedEl.textContent = ''), 1500);
  };

  part<HTMLButtonElement>(root, 'mention-map', 'save').addEventListener('click', () => void save().catch((e) => setStatus(errorEl, `Couldn't save: ${(e as Error).message}`, 'error')));
}