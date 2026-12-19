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
  cleanedFileSources,
} from './store.js';
import {
  restoreReply,
  replyMatches,
  restoreDocument,
  restoreMapFromEntries,
  firstOriginal,
  partialForms,
} from '../engine/restore.js';
import { decryptKey } from '../engine/keyfile.js';
import { detectKind, decodeBytes, encodeText } from '../engine/text.js';
import { baseName } from '../engine/report.js';
import { copyText, downloadBytes, mimeFor, showToast } from './export.js';

let lastRestoreText = null;
let keyEntries = null;
let keyEntryCount = 0;
let keyLabel = 'none';

let ui = null;

// ---------- Saved-key panel (UI-E40) ----------
// The panel lives inside the source card on Put values back, never on body.
let keyPanel = null;
let panelSourceCard = null;
let panelKeyLink = null;
let panelTextarea = null;

function setKeyStatus(panel, text, attn) {
  panel.keyStatus.textContent = text || '';
  panel.keyStatus.classList.toggle('is-attn', Boolean(attn));
}

function refreshKeyUnlock(panel) {
  const hasFile = Boolean(panel.keyFile.files && panel.keyFile.files[0]);
  panel.keyUnlock.disabled = panel.busy || !(hasFile && panel.keyPass.value.length > 0);
}

function closeKeyPanel({ focusLink = false } = {}) {
  if (!keyPanel) {
    if (focusLink && panelKeyLink && panelKeyLink.focus) panelKeyLink.focus();
    return;
  }
  const panel = keyPanel;
  keyPanel = null;
  document.removeEventListener('keydown', panel.onDocKeydown, true);
  if (panel.el.parentNode) panel.el.parentNode.removeChild(panel.el);
  if (panelKeyLink) panelKeyLink.setAttribute('aria-expanded', 'false');
  if (focusLink && panelKeyLink && panelKeyLink.focus) panelKeyLink.focus();
}

function openKeyPanel() {
  if (keyPanel || !panelSourceCard) return;

  const keyFile = h('input', {
    id: 'key-file',
    'data-testid': 'key-file',
    type: 'file',
    accept: '.json,application/json',
    hidden: true,
  });
  const keyFileName = h('span', {
    id: 'key-file-name',
    'data-testid': 'key-file-name',
    title: 'No file chosen',
    text: 'No file chosen',
  });
  const keyChoose = h(
    'button',
    {
      id: 'key-choose',
      'data-testid': 'key-choose',
      type: 'button',
      class: 'btn btn-secondary',
      onclick: () => keyFile.click(),
    },
    ['Choose key file']
  );
  const keyPass = h('input', {
    id: 'key-pass',
    'data-testid': 'key-pass',
    type: 'password',
    autocomplete: 'current-password',
  });
  const keyUnlock = h(
    'button',
    {
      id: 'key-unlock',
      'data-testid': 'key-unlock',
      type: 'button',
      class: 'btn btn-primary',
      disabled: true,
    },
    ['Unlock and use']
  );
  const keyCancel = h(
    'button',
    {
      id: 'key-panel-cancel',
      'data-testid': 'key-panel-cancel',
      type: 'button',
      class: 'btn btn-quiet',
    },
    ['Cancel']
  );
  const keyStatus = h('p', {
    id: 'key-status',
    'data-testid': 'key-status',
    class: 'key-status',
    role: 'status',
  });

  const el = h(
    'div',
    {
      id: 'key-unlock-dialog',
      'data-testid': 'key-unlock-dialog',
      class: 'key-panel',
      role: 'group',
      'aria-label': 'Use a saved restore key',
    },
    [
      h('p', {
        class: 'key-panel-note',
        text: 'A restore key holds the real values. Keep it as safe as the original file.',
      }),
      h('div', { class: 'key-file-row' }, [keyChoose, keyFile, keyFileName]),
      h('div', { class: 'key-panel-field' }, [
        h('label', { for: 'key-pass', text: 'Passphrase' }),
        keyPass,
      ]),
      h('div', { class: 'key-panel-actions' }, [keyUnlock, keyCancel]),
      keyStatus,
    ]
  );

  const panel = {
    el,
    keyFile,
    keyFileName,
    keyPass,
    keyUnlock,
    keyStatus,
    busy: false,
    onDocKeydown: null,
  };

  keyPass.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (!keyUnlock.disabled && !panel.busy) keyUnlock.click();
  });

  keyFile.addEventListener('change', () => {
    const file = keyFile.files && keyFile.files[0];
    keyFileName.textContent = file ? file.name : 'No file chosen';
    keyFileName.title = keyFileName.textContent;
    refreshKeyUnlock(panel);
  });
  keyPass.addEventListener('input', () => refreshKeyUnlock(panel));
  keyCancel.addEventListener('click', () => closeKeyPanel({ focusLink: true }));

  keyUnlock.addEventListener('click', async () => {
    const file = keyFile.files && keyFile.files[0];
    if (!file || panel.busy) return;
    panel.busy = true;
    refreshKeyUnlock(panel);
    keyStatus.classList.remove('is-attn');
    keyStatus.textContent = 'Unlocking\u2026';
    try {
      let text;
      try {
        text = await file.text();
      } catch {
        setKeyStatus(panel, "That file couldn't be read.", true);
        return;
      }
      let entries;
      try {
        entries = await decryptKey(text, keyPass.value);
      } catch (err) {
        if (err && err.code === 'NOT_A_KEY') {
          setKeyStatus(panel, "This isn't a restore key we can read.", true);
        } else {
          setKeyStatus(panel, "That passphrase doesn't unlock this key.", true);
          keyPass.value = '';
          keyPass.focus();
        }
        return;
      }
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
      const id = addKeySource(file.name, entries, createdAt);
      selectSource(id);
      keyPass.value = '';
      document.removeEventListener('keydown', panel.onDocKeydown, true);
      closeKeyPanel({ focusLink: false });
      refreshRestore();
      if (panelTextarea && panelTextarea.focus) panelTextarea.focus();
    } finally {
      panel.busy = false;
      if (keyPanel === panel) refreshKeyUnlock(panel);
    }
  });

  el.hidden = false;
  panelSourceCard.appendChild(el);
  keyPanel = panel;
  if (panelKeyLink) panelKeyLink.setAttribute('aria-expanded', 'true');
  panel.onDocKeydown = (event) => {
    if (!keyPanel || keyPanel !== panel) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeKeyPanel({ focusLink: true });
    }
  };
  document.addEventListener('keydown', panel.onDocKeydown, true);
  keyPass.focus();
}

export function closeRestoreKeyPanel() {
  if (keyPanel) closeKeyPanel({ focusLink: false });
}

function plural(n, one, many) {
  return n + ' ' + (n === 1 ? one : many);
}

// The data file a mismatch sentence should name, never a key file name.
function dataFileName(src) {
  if (!src) return 'the cleaned file';
  if (src.kind === 'file') return src.sourceName;
  if (src.kind === 'all') return 'the files cleaned in this tab';
  const files = cleanedFileSources();
  return files.length > 0 ? files[0].sourceName : 'the cleaned file';
}

function svgEl(tag, attrs) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs || {})) el.setAttribute(key, value);
  return el;
}

function resultIcon(kind) {
  const svg = svgEl('svg', {
    'aria-hidden': 'true',
    class: 'restore-result-icon',
    width: '16',
    height: '16',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.8',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  });
  if (kind === 'info') {
    svg.appendChild(svgEl('circle', { cx: '12', cy: '12', r: '9' }));
    svg.appendChild(svgEl('path', { d: 'M12 11v6' }));
    svg.appendChild(
      svgEl('circle', { cx: '12', cy: '7.5', r: '0.8', fill: 'currentColor', stroke: 'none' })
    );
  } else if (kind === 'unknown') {
    svg.appendChild(svgEl('circle', { cx: '12', cy: '12', r: '9' }));
    svg.appendChild(
      svgEl('path', { d: 'M9.3 9.4a2.7 2.7 0 1 1 3.9 2.4c-.8.4-1.2 1-1.2 1.9' })
    );
    svg.appendChild(
      svgEl('circle', { cx: '12', cy: '17', r: '0.8', fill: 'currentColor', stroke: 'none' })
    );
  } else {
    svg.appendChild(svgEl('path', { d: 'M12 4.5 21 19.5H3z' }));
    svg.appendChild(svgEl('path', { d: 'M12 10v4' }));
    svg.appendChild(
      svgEl('circle', { cx: '12', cy: '16.5', r: '0.8', fill: 'currentColor', stroke: 'none' })
    );
  }
  return svg;
}

export function setRestoreKeyEntries(name, entries) {
  const list = entries && Array.isArray(entries) ? entries : null;
  keyEntryCount = list ? new Set(list.map((e) => String(e[0]))).size : 0;
  keyLabel = name || 'none';
  keyEntries = list ? restoreMapFromEntries(list) : null;
  if (list) addKeySource(name || 'key', list, NOW);
  refreshRestore();
}

export function mountRestoreScreen(root) {
  if (!root) return;

  const heading = h('h2', {
    id: 'restore-heading',
    'data-testid': 'restore-heading',
    text: 'Put real values back',
  });

  const explainer = h('p', { class: 'restore-explainer' }, [
    "Paste the AI's answer. Every placeholder like ",
    h('code', { text: '[NAME_1]' }),
    ' turns back into the real value, here in this tab.',
  ]);

  // ---------- Source bar ----------

  const checkIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  checkIcon.setAttribute('aria-hidden', 'true');
  checkIcon.setAttribute('data-testid', 'restore-source-icon');
  checkIcon.setAttribute('class', 'restore-source-icon');
  checkIcon.setAttribute('width', '16');
  checkIcon.setAttribute('height', '16');
  checkIcon.setAttribute('viewBox', '0 0 24 24');
  checkIcon.setAttribute('fill', 'none');
  checkIcon.setAttribute('stroke', 'var(--safe)');
  checkIcon.setAttribute('stroke-width', '2.4');
  const checkPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  checkPath.setAttribute('d', 'M5 12l5 5 9-10');
  checkIcon.appendChild(checkPath);

  const sourceText = h('span', {
    id: 'restore-source',
    'data-testid': 'restore-source',
    class: 'restore-source',
  });

  const sourceSelect = h('select', {
    id: 'restore-source-select',
    'data-testid': 'restore-source-select',
    'aria-label': 'Use placeholders from',
  });
  sourceSelect.hidden = true;

  let unlockOpener = null;
  const keyLink = h(
    'button',
    {
      id: 'restore-key-link',
      'data-testid': 'restore-key-link',
      type: 'button',
      class: 'btn btn-quiet',
      'aria-expanded': 'false',
    },
    ['Use a restore key']
  );

  const sourceBar = h(
    'div',
    { class: 'restore-source-bar', id: 'restore-source-bar' },
    [checkIcon, sourceText, sourceSelect, keyLink]
  );
  sourceBar.hidden = true;

  // ---------- Two live panes ----------

  const inputLabel = h('label', { for: 'restore-input', text: "The AI's answer" });
  const textarea = h('textarea', {
    id: 'restore-input',
    'data-testid': 'restore-input',
    class: 'field',
    spellcheck: 'false',
  });

  const outputTitle = h('span', {
    id: 'restore-output-label',
    class: 'restore-pane-title',
    text: 'With real values',
  });
  const stats = h('span', {
    id: 'restore-stats',
    'data-testid': 'restore-stats',
    class: 'restore-stats',
    role: 'status',
    'aria-live': 'polite',
  });
  const output = h('div', {
    id: 'restore-output',
    'data-testid': 'restore-output',
    class: 'restore-output',
    role: 'region',
    'aria-labelledby': 'restore-output-label',
  });

  // ---------- Result notes ----------

  const resultText = () => h('span', { class: 'restore-result-text' });
  const normalizedNote = h(
    'li',
    {
      id: 'restore-normalized',
      'data-testid': 'restore-normalized',
      class: 'restore-result',
      'data-kind': 'info',
      hidden: true,
    },
    [resultIcon('info'), resultText()]
  );
  const unknownNote = h(
    'li',
    {
      id: 'restore-unknown',
      'data-testid': 'restore-unknown',
      class: 'restore-result',
      'data-kind': 'warn',
      hidden: true,
    },
    [resultIcon('unknown'), resultText()]
  );
  const mismatchNote = h(
    'li',
    {
      id: 'restore-mismatch',
      'data-testid': 'restore-mismatch',
      class: 'restore-result',
      'data-kind': 'warn',
      hidden: true,
    },
    [resultIcon('mismatch'), resultText()]
  );
  const restoreResults = h(
    'ul',
    {
      id: 'restore-results',
      'data-testid': 'restore-results',
      class: 'restore-results',
      hidden: true,
    },
    [mismatchNote, unknownNote, normalizedNote]
  );
  const collisionNote = h('p', {
    id: 'restore-collision',
    'data-testid': 'restore-collision',
    class: 'restore-note',
    'data-kind': 'warn',
    role: 'alert',
    hidden: true,
  });

  const leftPane = h('div', { class: 'restore-pane' }, [inputLabel, textarea]);
  const rightPane = h('div', { class: 'restore-pane' }, [
    h('div', { class: 'restore-pane-head' }, [outputTitle]),
    output,
  ]);
  const panes = h('div', { class: 'restore-panes', id: 'restore-panes' }, [leftPane, rightPane]);

  // ---------- Actions ----------

  const copyButton = h(
    'button',
    {
      id: 'restore-copy',
      'data-testid': 'restore-copy',
      type: 'button',
      class: 'btn btn-primary',
      disabled: true,
    },
    ['Copy']
  );
  const warningLine = h('span', {
    id: 'restore-warning',
    'data-testid': 'restore-warning',
    class: 'restore-warning',
    role: 'note',
    text: R.notices.restoreWarning,
  });
  const actions = h('div', { class: 'restore-actions' }, [copyButton, warningLine]);

  // ---------- Cleaned-file restore row ----------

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
      disabled: true,
      onclick: () => restoreFile.click(),
    },
    ['Restore a file']
  );
  const restorePickReason = h('span', {
    id: 'restore-pick-reason',
    'data-testid': 'restore-pick-reason',
    class: 'restore-pick-reason',
    text: 'Clean a file in this tab, or use a saved restore key.',
  });
  const restoreFileStatus = h('p', {
    id: 'restore-file-status',
    'data-testid': 'restore-file-status',
    class: 'restore-file-status',
    role: 'status',
  });
  const pickRow = h('div', { class: 'restore-pick-row' }, [
    h('span', { text: 'Got a whole cleaned file back?' }),
    restorePick,
    restorePickReason,
    restoreFile,
    restoreFileStatus,
  ]);

  const sourceCard = h(
    'div',
    {
      id: 'restore-source-card',
      'data-testid': 'restore-source-card',
      class: 'restore-source-card',
    },
    [sourceBar]
  );
  panelSourceCard = sourceCard;
  panelKeyLink = keyLink;
  panelTextarea = textarea;

  root.appendChild(heading);
  root.appendChild(explainer);
  root.appendChild(sourceCard);
  root.appendChild(collisionNote);
  root.appendChild(panes);
  root.appendChild(stats);
  root.appendChild(restoreResults);
  root.appendChild(actions);
  root.appendChild(pickRow);

  // ---------- Key unlock panel ----------

  keyLink.addEventListener('click', () => {
    if (keyPanel) closeKeyPanel({ focusLink: false });
    else openKeyPanel();
  });

  // ---------- Source rendering ----------

  const renderSource = () => {
    const src = selectedSource();
    const hasSource = Boolean(src && src.count > 0);
    restorePick.disabled = !hasSource;
    restorePickReason.hidden = hasSource;
    if (!hasSource) {
      sourceBar.hidden = false;
      checkIcon.style.display = 'none';
      sourceText.hidden = true;
      sourceSelect.hidden = true;
      return;
    }
    sourceBar.hidden = false;
    checkIcon.style.display = '';
    sourceText.hidden = false;
    if (src.kind === 'all') {
      sourceText.textContent =
        'Using ' +
        plural(src.count, 'placeholder', 'placeholders') +
        ' from all ' +
        cleanedFileSources().length +
        ' files cleaned in this tab.';
    } else if (src.kind === 'key') {
      sourceText.textContent =
        'Using restore key ' +
        src.sourceName +
        ': ' +
        plural(src.count, 'placeholder', 'placeholders') +
        ', saved ' +
        (src.date || '') +
        '.';
    } else {
      sourceText.textContent =
        'Using ' +
        plural(src.count, 'placeholder', 'placeholders') +
        ' from ' +
        src.sourceName +
        ', cleaned in this tab at ' +
        (src.time || '') +
        '.';
    }
    const sources = listSources();
    clear(sourceSelect);
    for (const s of sources) {
      const text =
        s.id === 'all'
          ? 'All files in this tab (' + plural(s.count, 'placeholder', 'placeholders') + ')'
          : s.sourceName + ' \u00b7 ' + plural(s.count, 'placeholder', 'placeholders');
      const option = h('option', { value: s.id, text });
      if (s.id !== 'all') option.title = s.time || s.date || '';
      if (s.selected) option.selected = true;
      sourceSelect.appendChild(option);
    }
    if (state.selectedSourceId) sourceSelect.value = state.selectedSourceId;
    const chosenSource = sourceSelect.options[sourceSelect.selectedIndex];
    sourceSelect.title = chosenSource ? chosenSource.text : '';
    sourceSelect.hidden = sources.length <= 1;
  };

  sourceSelect.addEventListener('change', () => {
    const chosenSource = sourceSelect.options[sourceSelect.selectedIndex];
    sourceSelect.title = chosenSource ? chosenSource.text : '';
    selectSource(sourceSelect.value);
    refreshRestore();
  });

  // ---------- Live reply rendering ----------

  const renderReply = () => {
    const src = selectedSource();
    const hasSource = Boolean(src && src.count > 0);
    const setStats = (text, attn) => {
      clear(stats);
      stats.classList.remove('is-attn');
      stats.hidden = false;
      if (text) stats.appendChild(document.createTextNode(text));
      if (attn) stats.classList.add('is-attn');
    };
    const hideNotes = () => {
      normalizedNote.hidden = true;
      unknownNote.hidden = true;
      mismatchNote.hidden = true;
      restoreResults.hidden = true;
      collisionNote.hidden = true;
    };
    const setResult = (li, text) => {
      li.querySelector('.restore-result-text').textContent = text;
      li.hidden = !text;
    };
    if (!hasSource) {
      clear(output);
      output.appendChild(
        h('p', {
          class: 'restore-empty',
          text: 'Nothing to put back yet. Clean a file in this tab, or use a saved restore key.',
        })
      );
      setStats(
        "Clean a file in this tab or use a saved restore key first. Then paste the AI's answer.",
        false
      );
      hideNotes();
      copyButton.disabled = true;
      lastRestoreText = null;
      return;
    }
    const text = textarea.value;
    if (text.trim().length === 0) {
      clear(output);
      setStats(
        "Paste the AI's answer. Placeholders like [NAME_1] turn back into real values.",
        false
      );
      hideNotes();
      copyButton.disabled = true;
      lastRestoreText = null;
      return;
    }
    const skip = state.session.reserved;
    const map = selectedRestoreMap();
    const result = restoreReply(text, map, R, { skip });
    const matches = replyMatches(text, R, { skip });
    const partials = partialForms(text, R);

    clear(output);
    let last = 0;
    for (const match of matches) {
      if (match.start > last) {
        output.appendChild(document.createTextNode(text.slice(last, match.start)));
      }
      if (map.has(match.token)) {
        const original = firstOriginal(map, match.token);
        if (original !== null) {
          output.appendChild(h('mark', { class: 'restore-hit', text: String(original) }));
        } else {
          output.appendChild(h('span', { class: 'restore-left-as-is', text: match.raw }));
        }
      } else {
        output.appendChild(h('span', { class: 'restore-left-as-is', text: match.raw }));
      }
      last = match.end;
    }
    if (last < text.length) output.appendChild(document.createTextNode(text.slice(last)));

    if (matches.length === 0 && partials.length === 0) {
      setStats(
        "No placeholders found in this text. Paste the AI's answer that still has [NAME_1]-style placeholders.",
        true
      );
    } else {
      const found = matches.length + partials.length;
      const filled = result.filled;
      const k = found - filled;
      setStats('', false);
      stats.appendChild(
        document.createTextNode(filled + ' of ' + found + ' placeholders put back.')
      );
      if (k > 0) {
        stats.appendChild(document.createTextNode(' '));
        stats.appendChild(h('span', { class: 'restore-stats-attn', text: k + ' not recognised.' }));
      }
    }

    if (result.normalized.length > 0) {
      const n = result.normalized.length;
      const example = result.normalized[0];
      setResult(
        normalizedNote,
        n === 1
          ? '1 was written differently by the AI, like ' + example + ', and was matched anyway.'
          : n +
            ' were written differently by the AI, like ' +
            example +
            ', and were matched anyway.'
      );
    } else {
      setResult(normalizedNote, '');
    }

    const unknownList = [];
    const unknownSeen = new Set();
    for (const u of result.unknown.concat(partials.map((p) => p.raw))) {
      if (unknownSeen.has(u)) continue;
      unknownSeen.add(u);
      unknownList.push(u);
    }
    if (unknownList.length > 0) {
      const n = unknownList.length;
      setResult(
        unknownNote,
        n === 1
          ? unknownList[0] +
            " was left as it was. The AI changed it or it isn't in this file."
          : unknownList.join(', ') +
            " were left as they were. The AI changed them or they aren't in this file."
      );
    } else {
      setResult(unknownNote, '');
    }

    if (result.mismatch) {
      setResult(
        mismatchNote,
        "Some placeholders aren't from " +
          dataFileName(src) +
          ". If the answer is about another file, choose it above or use that file's restore key."
      );
    } else {
      setResult(mismatchNote, '');
    }
    restoreResults.hidden = normalizedNote.hidden && unknownNote.hidden && mismatchNote.hidden;

    const collisions = sourceCollisions(text);
    if (collisions.length > 0) {
      collisionNote.textContent = collisions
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
      collisionNote.hidden = false;
    } else {
      collisionNote.textContent = '';
      collisionNote.hidden = true;
    }

    lastRestoreText = result.text;
    copyButton.disabled = textarea.value.trim().length === 0;
  };

  textarea.addEventListener('input', () => renderReply());

  copyButton.addEventListener('click', async () => {
    if (lastRestoreText == null) return;
    await copyText(lastRestoreText);
    showToast('Copied. This text holds real personal details.');
  });

  // ---------- Cleaned-file restore ----------

  restoreFile.addEventListener('change', async () => {
    const file = restoreFile.files && restoreFile.files[0];
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const detected = detectKind(file.name, bytes);
      const kind = (detected && detected.kind) || 'text';
      const decoded = decodeBytes(bytes);
      const result = restoreDocument(kind, decoded.text, selectedRestoreMap(), R, {
        skip: state.session.reserved,
      });
      const { base, ext } = baseName(file.name);
      const name = base + '-restored.' + ext;
      downloadBytes(name, encodeText(result.text, decoded.bom), mimeFor(kind));
      let status =
        'Restored ' +
        plural(result.restored, 'placeholder', 'placeholders') +
        ' in ' +
        name +
        '.';
      if (result.unknown.length > 0) {
        const k = result.unknown.length;
        status +=
          k === 1
            ? " 1 wasn't recognised and was left as written: " + result.unknown[0] + '.'
            : ' ' +
              k +
              " weren't recognised and were left as written: " +
              result.unknown.join(', ') +
              '.';
      }
      restoreFileStatus.textContent = status;
    } catch {
      restoreFileStatus.textContent = "That file couldn't be read.";
    } finally {
      restoreFile.value = '';
    }
  });

  ui = Object.assign(ui || {}, { renderSource, renderReply, textarea, output });
}

export function refreshRestore() {
  if (!ui) return;
  ui.renderSource();
  ui.renderReply();
}
