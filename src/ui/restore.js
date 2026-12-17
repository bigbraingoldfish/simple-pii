// Restore screen: put original values back in place of placeholders, from pasted
// text or from a file Simple PII cleaned earlier. Purely local.
import { h, clear } from './dom.js';
import {
  R,
  state,
  sessionRestoreMap,
  NOW,
  listSources,
  selectSource,
  selectedSource,
  selectedRestoreMap,
  sourceCollisions,
  addKeySource,
} from './store.js';
import {
  restoreReply,
  replyMatches,
  restoreDocument,
  restoreMapFromEntries,
  nextOriginal,
} from '../engine/restore.js';
import { decryptKey } from '../engine/keyfile.js';
import { detectKind, decodeBytes, encodeText } from '../engine/text.js';
import { baseName } from '../engine/report.js';
import { copyText, downloadBytes, mimeFor, showToast } from './export.js';

let lastRestoreText = null;
let keyEntries = null;
let keyEntryCount = 0;
let keyLabel = 'none';

export function setRestoreKeyEntries(name, entries) {
  const list = entries && Array.isArray(entries) ? entries : null;
  keyEntryCount = list ? new Set(list.map((e) => String(e[0]))).size : 0;
  keyLabel = name || 'none';
  keyEntries = list ? restoreMapFromEntries(list) : null;
  if (list) addKeySource(name || 'key', list, NOW);
  refreshRestore();
}

function mapForRestore() {
  return selectedRestoreMap();
}

export function mountRestoreScreen(root) {
  if (!root) return;

  const heading = h('h2', {
    id: 'restore-heading',
    'data-testid': 'restore-heading',
    text: 'Put real values back',
  });
  const explainer = h('p', {
    class: 'restore-explainer',
    text:
      "Paste text that contains a placeholder like [NAME_1] \u2014 for example an AI's reply \u2014 and Simple PII puts the real values back. Placeholders come from a file you cleaned in this tab, or from a restore key you saved.",
  });

  const warning = h('p', {
    id: 'restore-warning',
    'data-testid': 'restore-warning',
    class: 'restore-warning',
    role: 'note',
    text: R.notices.restoreWarning,
  });

  const sessionRadio = h('input', {
    id: 'map-session-radio',
    type: 'radio',
    name: 'restore-map',
    value: 'session',
    checked: true,
  });
  const sessionLabel = h(
    'label',
    { id: 'map-session', 'data-testid': 'map-session', for: 'map-session-radio' },
    [sessionRadio, h('span', { class: 'map-session-text', text: 'This tab: 0 placeholders' })]
  );

  const keyRadio = h('input', {
    id: 'map-key-radio',
    type: 'radio',
    name: 'restore-map',
    value: 'key',
    disabled: true,
  });
  const keyLabelEl = h(
    'label',
    { id: 'map-key', 'data-testid': 'map-key', class: 'is-disabled', for: 'map-key-radio' },
    [keyRadio, h('span', { class: 'map-key-text', text: 'Restore key: none' })]
  );

  const sourcesList = h('div', {
    id: 'restore-sources-list',
    class: 'restore-sources-list',
  });
  const sourcesFieldset = h(
    'fieldset',
    {
      id: 'restore-sources',
      'data-testid': 'restore-sources',
      class: 'restore-sources',
    },
    [h('legend', { text: 'Use placeholders from' }), sourcesList]
  );

  sessionLabel.addEventListener('click', () => {
    const fileSources = state.restoreSources.filter((s) => s.kind === 'file');
    if (!fileSources.length) return;
    selectSource(fileSources[fileSources.length - 1].id);
    refreshRestore();
  });
  keyLabelEl.addEventListener('click', () => {
    const keySources = state.restoreSources.filter((s) => s.kind === 'key');
    if (!keySources.length) return;
    selectSource(keySources[keySources.length - 1].id);
    refreshRestore();
  });

  const mapChoice = h('fieldset', { class: 'restore-map-choice' }, [
    h('legend', { text: 'Use placeholders from' }),
    sourcesFieldset,
    sessionLabel,
    keyLabelEl,
  ]);

  // ---------- Restore key area ----------

  const keyFile = h('input', {
    id: 'key-file',
    'data-testid': 'key-file',
    type: 'file',
    accept: '.json,application/json',
    hidden: true,
  });
  const keyOpen = h(
    'button',
    {
      id: 'key-open',
      'data-testid': 'key-open',
      type: 'button',
      class: 'btn btn-secondary',
      onclick: () => keyFile.click(),
    },
    ['Open restore key']
  );
  const keyPass = h('input', {
    id: 'key-pass',
    'data-testid': 'key-pass',
    type: 'password',
    autocomplete: 'current-password',
  });
  const keyUnlock = h(
    'button',
    { id: 'key-unlock', 'data-testid': 'key-unlock', type: 'button', class: 'btn btn-primary', disabled: true },
    ['Unlock']
  );
  const keyStatus = h('p', {
    id: 'key-status',
    'data-testid': 'key-status',
    class: 'restore-file-status',
    role: 'status',
  });

  const keyCard = h('section', { class: 'restore-file-card' }, [
    h('h2', { text: 'Use a restore key' }),
    h('p', {
      class: 'restore-file-hint',
      text: 'Open a key you saved earlier. Its passphrase is never stored.',
    }),
    keyOpen,
    keyFile,
    h('label', { for: 'key-pass', text: 'Passphrase' }),
    keyPass,
    keyUnlock,
    keyStatus,
  ]);

  const inputLabel = h('label', { for: 'restore-input', text: 'Text with placeholders' });
  const textarea = h('textarea', { id: 'restore-input', 'data-testid': 'restore-input' });

  const runButton = h(
    'button',
    { id: 'restore-run', 'data-testid': 'restore-run', type: 'button', class: 'btn btn-primary btn-lg', disabled: true },
    ['Put the originals back']
  );
  const copyButton = h(
    'button',
    { id: 'restore-copy', 'data-testid': 'restore-copy', type: 'button', class: 'btn btn-secondary btn-lg', disabled: true },
    ['Copy']
  );
  const actions = h('div', { class: 'restore-actions' }, [runButton, copyButton]);

  const hint = h('p', {
    id: 'restore-hint',
    'data-testid': 'restore-hint',
    class: 'restore-hint',
    text: 'Clean a file in this tab, or open the restore key you saved.',
  });

  const output = h(
    'pre',
    { id: 'restore-output', 'data-testid': 'restore-output', class: 'restore-output' },
    [h('p', { class: 'restore-empty', text: 'Restored text appears here.' })]
  );
  const stats = h('p', {
    id: 'restore-stats',
    'data-testid': 'restore-stats',
    class: 'restore-stats',
    hidden: true,
  });
  const collision = h('p', {
    id: 'restore-collision',
    'data-testid': 'restore-collision',
    class: 'restore-collision',
    role: 'alert',
    hidden: true,
  });
  const unknown = h('p', {
    id: 'restore-unknown',
    'data-testid': 'restore-unknown',
    class: 'restore-unknown',
    hidden: true,
  });

  const restoreFile = h('input', {
    id: 'restore-file',
    'data-testid': 'restore-file',
    type: 'file',
    accept: '.csv,.tsv,.json,.jsonl,.txt,text/plain,text/csv,application/json',
    hidden: true,
  });
  const restorePick = h(
    'button',
    {
      id: 'restore-pick',
      'data-testid': 'restore-pick',
      type: 'button',
      class: 'btn btn-secondary',
      onclick: () => restoreFile.click(),
    },
    ['Choose a file']
  );
  const fileCard = h('section', { class: 'restore-file-card' }, [
    h('h2', { text: 'Restore a cleaned file' }),
    h('p', {
      class: 'restore-file-hint',
      text: 'Choose a file Simple PII cleaned earlier (CSV, TSV, JSON, JSON Lines, or text).',
    }),
    restorePick,
    restoreFile,
    h('p', {
      id: 'restore-file-status',
      'data-testid': 'restore-file-status',
      class: 'restore-file-status',
      role: 'status',
    }),
  ]);

  root.appendChild(heading);
  root.appendChild(explainer);
  root.appendChild(warning);
  root.appendChild(mapChoice);
  root.appendChild(keyCard);
  root.appendChild(inputLabel);
  root.appendChild(textarea);
  root.appendChild(actions);
  root.appendChild(hint);
  root.appendChild(output);
  root.appendChild(stats);
  root.appendChild(collision);
  root.appendChild(unknown);
  root.appendChild(fileCard);

  // ---------- Run-button availability ----------

  const hasRestoreSource = () => selectedRestoreMap().size > 0;
  const syncRunState = () => {
    runButton.disabled = !hasRestoreSource() || textarea.value.trim().length === 0;
    if (hint) hint.hidden = !runButton.disabled;
  };
  root.__piiSyncRunState = syncRunState;

  // ---------- Restore key unlock ----------

  const refreshUnlockState = () => {
    const hasFile = Boolean(keyFile.files && keyFile.files[0]);
    keyUnlock.disabled = !(hasFile && keyPass.value.length > 0);
  };
  keyFile.addEventListener('change', refreshUnlockState);
  keyPass.addEventListener('input', refreshUnlockState);

  keyUnlock.addEventListener('click', async () => {
    const file = keyFile.files && keyFile.files[0];
    if (!file) return;
    let text;
    try {
      text = await file.text();
    } catch {
      keyStatus.textContent = "That file couldn't be read.";
      return;
    }
    try {
      const entries = await decryptKey(text, keyPass.value);
      let createdAt = NOW;
      try {
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed.createdAt === 'string' && parsed.createdAt) {
          createdAt = parsed.createdAt;
        }
      } catch {
        /* fall back to the page's report time */
      }
      keyEntryCount = new Set(entries.map((e) => String(e[0]))).size;
      keyEntries = restoreMapFromEntries(entries);
      keyLabel = file.name;
      addKeySource(file.name, entries, createdAt);
      keyStatus.textContent =
        'Unlocked ' + keyEntryCount + ' placeholders from ' + file.name + '.';
      refreshRestore();
    } catch (err) {
      if (err && err.code === 'NOT_A_KEY') {
        keyStatus.textContent = "This isn't a restore key we can read.";
      } else {
        keyStatus.textContent = "That passphrase doesn't unlock this key.";
      }
    } finally {
      keyUnlock.disabled = false;
    }
  });

  // ---------- Pasted-text restore ----------

  textarea.addEventListener('input', () => {
    collision.textContent = '';
    collision.hidden = true;
    syncRunState();
  });

  runButton.addEventListener('click', () => {
    if (!hasRestoreSource() || !textarea.value.trim()) return;
    const map = mapForRestore();
    const text = textarea.value;
    const skip = state.session.reserved;
    const result = restoreReply(text, map, R, { skip });
    const matches = replyMatches(text, R, { skip });

    clear(output);
    const cursors = new Map();
    let last = 0;
    for (const match of matches) {
      if (match.start > last) {
        output.appendChild(document.createTextNode(text.slice(last, match.start)));
      }
      if (map.has(match.token)) {
        const original = nextOriginal(cursors, map, match.token);
        if (original !== null) {
          output.appendChild(h('mark', { class: 'restore-hit', text: String(original) }));
        } else {
          output.appendChild(document.createTextNode(match.raw));
        }
      } else {
        output.appendChild(document.createTextNode(match.raw));
      }
      last = match.end;
    }
    if (last < text.length) output.appendChild(document.createTextNode(text.slice(last)));

    stats.textContent =
      'Restored ' + result.filled + (result.filled === 1 ? ' placeholder.' : ' placeholders.');
    stats.hidden = false;

    if (result.unknown.length > 0) {
      unknown.textContent = 'Not found: ' + result.unknown.join(', ');
      unknown.hidden = false;
    } else {
      unknown.textContent = '';
      unknown.hidden = true;
    }

    const collisions = sourceCollisions(text);
    if (collisions.length > 0) {
      collision.textContent = collisions
        .slice(0, 3)
        .map(
          (c) =>
            c.token +
            ' means different things in ' +
            c.labels[0] +
            ' and ' +
            c.labels[1] +
            '. Check that the selected source is the one this answer came from.'
        )
        .join(' ');
      collision.hidden = false;
    } else {
      collision.textContent = '';
      collision.hidden = true;
    }

    lastRestoreText = result.text;
    copyButton.disabled = false;
  });

  copyButton.addEventListener('click', async () => {
    if (lastRestoreText == null) return;
    await copyText(lastRestoreText);
    showToast('Restored text copied.');
  });

  // ---------- Cleaned-file restore ----------

  const fileInput = fileCard.querySelector('#restore-file');
  const fileStatus = fileCard.querySelector('#restore-file-status');

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const detected = detectKind(file.name, bytes);
      const kind = (detected && detected.kind) || 'text';
      const decoded = decodeBytes(bytes);
      const result = restoreDocument(kind, decoded.text, mapForRestore(), R, {
        skip: state.session.reserved,
      });
      const { base, ext } = baseName(file.name);
      const name = base + '-restored.' + ext;
      downloadBytes(name, encodeText(result.text, decoded.bom), mimeFor(kind));
      showToast('Downloaded ' + name);
      fileStatus.textContent =
        'Restored ' +
        result.restored +
        (result.restored === 1 ? ' placeholder' : ' placeholders') +
        ' in ' +
        name +
        '.';
      if (result.unknown.length > 0) {
        unknown.textContent = 'Not found: ' + result.unknown.join(', ');
        unknown.hidden = false;
      }
    } catch {
      fileStatus.textContent = "That file couldn't be read.";
    } finally {
      fileInput.value = '';
    }
  });

  syncRunState();
}

function renderSourceList() {
  const list = document.getElementById('restore-sources-list');
  if (!list) return;
  clear(list);
  const sources = listSources();
  if (!sources.length) {
    list.appendChild(
      h('p', { class: 'restore-sources-empty', text: 'No cleaned files or keys yet.' })
    );
    return;
  }
  for (const source of sources) {
    const radio = h('input', {
      type: 'radio',
      name: 'restore-source',
      value: source.id,
      checked: source.selected,
    });
    radio.addEventListener('change', () => {
      selectSource(source.id);
      refreshRestore();
    });
    const countText =
      source.count + (source.count === 1 ? ' placeholder' : ' placeholders');
    const item = h(
      'label',
      {
        class: 'restore-source-item',
        'data-testid': 'restore-source',
        'data-id': source.id,
      },
      [radio, h('span', { text: source.label + ' \u00b7 ' + countText })]
    );
    list.appendChild(item);
  }
}

export function refreshRestore() {
  renderSourceList();
  const label = document.getElementById('map-session');
  if (!label) return;
  const span = label.querySelector('.map-session-text');
  if (!span) return;
  const n = sessionRestoreMap().size;
  span.textContent = 'This tab: ' + n + (n === 1 ? ' placeholder' : ' placeholders');

  const selected = selectedSource();
  const selectedKind = selected ? selected.kind : null;
  const sessionRadio = document.getElementById('map-session-radio');
  const keyLabelEl = document.getElementById('map-key');
  const keyRadio = document.getElementById('map-key-radio');
  const keyText = keyLabelEl && keyLabelEl.querySelector('.map-key-text');
  const keySources = state.restoreSources.filter((s) => s.kind === 'key');
  const lastKey = keySources.length ? keySources[keySources.length - 1] : null;
  const hasKey = Boolean(lastKey);
  if (sessionRadio) sessionRadio.checked = selectedKind !== 'key';
  if (keyRadio) {
    keyRadio.disabled = !hasKey;
    keyRadio.checked = selectedKind === 'key';
  }
  if (keyLabelEl) {
    keyLabelEl.classList.toggle('is-disabled', !hasKey);
    keyLabelEl.setAttribute('aria-disabled', hasKey ? 'false' : 'true');
    keyLabelEl.setAttribute('data-disabled', hasKey ? 'false' : 'true');
  }
  if (keyText) {
    keyText.textContent = hasKey
      ? 'Restore key: ' + lastKey.label + ' (' + lastKey.count + ')'
      : 'Restore key: none';
  }

  const root = document.getElementById('restore-root');
  if (root && typeof root.__piiSyncRunState === 'function') root.__piiSyncRunState();
}
