import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { profileSlot } from '../../identity/x-handle';
import { sendToBackground } from '../../messaging';
import { mentionMapItem } from '../../settings';
import { badgeNpubMap, prefillRow, saveMappingRow } from '../../identity/profile-shortcut';

/**
 * One-tap shortcut on X profile pages (intent #8341): a small button in the profile header that adds
 * the current profile's @handle to the custom @handle→npub override map. Clicking it opens the
 * structured row editor (handle + npub fields, no JSON typing — usable on small screens) pre-filled
 * with the handle, and the npub is auto-resolved from xmr.bio's signed directory via the background's
 * cached badge lookup. When the directory does not answer, the npub field stays empty for manual
 * entry. Saving persists through the same `mentionMapItem` slot the options-page editor uses, so the
 * mapping applies to future X→Nostr syncs. Works wherever the extension's content script runs:
 * Chrome, Firefox and the Android (GeckoView) app.
 */

const TAG = 'xmradar-profile-map';
const DIALOG_TAG = 'xmradar-profile-map-dialog';
const LOOKUP_TIMEOUT_MS = 8_000;

const STYLE = `
:host{all:initial}
.pill{display:inline-flex;align-items:center;gap:4px;margin-left:6px;font:600 12px/1 system-ui,-apple-system,sans-serif;
color:#8e5cf7;background:rgba(142,92,247,.12);border:0;border-radius:999px;padding:5px 10px;cursor:pointer;white-space:nowrap;vertical-align:middle}
.pill:hover{background:rgba(142,92,247,.22)}
.mask{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:100000;padding:16px}
.card{all:initial;display:block;box-sizing:border-box;width:100%;max-width:420px;background:#16181c;color:#e7e9ea;
border:1px solid #2f3336;border-radius:16px;padding:18px;font:14px/1.5 system-ui,-apple-system,sans-serif}
.card h2{margin:0 0 12px;font-size:16px}
.card label{display:block;font-size:12px;color:#8b98a5;margin:10px 0 4px}
.card input{box-sizing:border-box;width:100%;background:#000;border:1px solid #2f3336;border-radius:8px;
color:#e7e9ea;padding:9px 10px;font:14px system-ui,sans-serif}
.card input:focus{outline:2px solid #1d9bf0;outline-offset:-1px}
.status{font-size:12px;color:#8b98a5;margin-top:6px;min-height:16px}
.status.ok{color:#4cbf59}.status.err{color:#f4212e}
.buttons{display:flex;gap:8px;margin-top:14px;justify-content:flex-end}
.buttons button{font:600 13px system-ui,sans-serif;border-radius:999px;padding:8px 16px;cursor:pointer;border:0}
.cancel{background:transparent;color:#e7e9ea;border:1px solid #536471!important}
.save{background:#1d9bf0;color:#fff}
.save:disabled{opacity:.5;cursor:default}
`;

let openDialog: (() => void) | null = null;

/** Opens the structured row editor overlay, pre-filled with the profile handle; auto-resolves the npub. */
export function openRowEditor(doc: Document, handle: string, resolveNpub: () => Promise<string | null>): HTMLElement {
  closeRowEditor();
  const host = doc.createElement(DIALOG_TAG);
  const root = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = STYLE;

  const mask = doc.createElement('div');
  mask.className = 'mask';
  const card = doc.createElement('div');
  card.className = 'card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Add @handle to npub map');

  const title = doc.createElement('h2');
  title.textContent = 'Add @handle → npub';

  const handleLabel = doc.createElement('label');
  handleLabel.textContent = 'X handle';
  const handleInput = doc.createElement('input');
  handleInput.type = 'text';
  handleInput.autocapitalize = 'none';
  handleInput.spellcheck = false;
  handleInput.value = prefillRow(handle, null).handle;

  const npubLabel = doc.createElement('label');
  npubLabel.textContent = 'Nostr npub';
  const npubInput = doc.createElement('input');
  npubInput.type = 'text';
  npubInput.autocapitalize = 'none';
  npubInput.spellcheck = false;
  npubInput.placeholder = 'npub1… (or 64-hex pubkey)';

  const status = doc.createElement('div');
  status.className = 'status';
  status.textContent = 'Resolving via xmr.bio…';

  const buttons = doc.createElement('div');
  buttons.className = 'buttons';
  const cancel = doc.createElement('button');
  cancel.className = 'cancel';
  cancel.textContent = 'Cancel';
  const save = doc.createElement('button');
  save.className = 'save';
  save.textContent = 'Save';

  buttons.append(cancel, save);
  card.append(title, handleLabel, handleInput, npubLabel, npubInput, status, buttons);
  mask.append(card);
  root.append(style, mask);

  const close = () => {
    host.remove();
    if (openDialog === close) openDialog = null;
  };
  openDialog = close;

  const setStatus = (text: string, cls = '') => {
    status.textContent = text;
    status.className = `status ${cls}`;
  };

  // directory lookup: fill the npub only if the user has not typed one yet; never blocks or breaks the editor
  void resolveNpub()
    .then((npub) => {
      if (!host.isConnected) return;
      if (npub && !npubInput.value.trim()) {
        npubInput.value = npub;
        setStatus('Resolved from the xmr.bio directory.', 'ok');
      } else if (npub) {
        setStatus('Directory answered; keeping your entered npub.', 'ok');
      } else {
        setStatus('Not in the xmr.bio directory — paste the npub manually.', 'err');
      }
    })
    .catch(() => {
      if (!host.isConnected) return;
      setStatus('xmr.bio lookup failed — paste the npub manually.', 'err');
    });

  cancel.addEventListener('click', close);
  mask.addEventListener('click', (e) => {
    if (e.target === mask) close();
  });
  save.addEventListener('click', () => {
    void (async () => {
      const current = await mentionMapItem.getValue().catch(() => ({} as Record<string, string>));
      const result = saveMappingRow(current, handleInput.value, npubInput.value);
      if (!result.ok) return setStatus(result.error, 'err');
      await mentionMapItem.setValue(result.map);
      setStatus('Saved — applies to future syncs.', 'ok');
      setTimeout(close, 700);
    })().catch((e) => setStatus(`Couldn't save: ${(e as Error).message}`, 'err'));
  });

  doc.body.append(host);
  handleInput.focus();
  return host;
}

/** Closes the editor overlay if one is open. */
export function closeRowEditor() {
  openDialog?.();
}

export function startProfileMap(ctx: ContentScriptContext, doc = document) {
  const ensure = () => {
    if (!ctx.isValid) return;
    // the header slot only appears once X's client-side navigation settled on the new profile
    const slot = profileSlot(doc, location);
    const existing = doc.querySelector<HTMLElement>(TAG);
    if (!slot) {
      existing?.remove();
      return;
    }
    if (existing?.dataset.handle === slot.handle.toLowerCase() && existing.isConnected) return;
    existing?.remove();
    const host = doc.createElement(TAG);
    host.dataset.handle = slot.handle.toLowerCase();
    const root = host.attachShadow({ mode: 'open' });
    const style = doc.createElement('style');
    style.textContent = STYLE;
    const button = doc.createElement('button');
    button.className = 'pill';
    button.textContent = '+ npub';
    button.type = 'button';
    button.title = `Add @${slot.handle} to the custom npub map`;
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      openRowEditor(doc, slot.handle, async () => {
        const { badges } = await Promise.race([
          sendToBackground({ type: 'resolve-handles', handles: [slot.handle] }),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('lookup timed out')), LOOKUP_TIMEOUT_MS)),
        ]);
        return badgeNpubMap(badges).get(slot.handle.toLowerCase()) ?? null;
      });
    });
    root.append(style, button);
    slot.anchor.append(host);
  };

  const timer = setInterval(ensure, 1_500);
  ctx.onInvalidated(() => {
    clearInterval(timer);
    doc.querySelectorAll(TAG).forEach((el) => el.remove());
    closeRowEditor();
  });
  ensure();
}