// Clean data screen: file list, stepper, Add step, Review file bar, first-visit notice.
import { h, clear, fmt } from './dom.js';
import {
  R,
  TEST_MODE,
  state,
  activeEntry,
  datasetEntry,
  describeDataset,
  fileSizeText,
  kindLabel,
  shapeText,
  loadBytes,
  loadTextSource,
  loadSample,
  loadErrorMessage,
  warningMessages,
  syncFileSource,
  resetAll,
  SAMPLES,
  setDelimiter,
  setHeaderOverride,
  UNLOAD_GUARD,
} from './store.js';
import { renderReviewStep, setReviewStepHandlers } from './review.js';
import { withUpdate, cancelCurrentUpdate } from './update.js';
import { mountCheckPanel, syncCheck, openCheck, syncCheckCounts, setCheckHandlers } from './check.js';
import { mountTermDialog, mountSelectionButton } from './terms.js';
import { maybeStartTour } from './tour.js';
import { renderExportStep, mountToast, showToast, hideToast } from './export.js';
import {
  renderAddStep,
  renderPasteDialog,
  renderProgress,
  openPasteDialog,
  closePasteDialog,
  showProgress,
  updateProgress,
  hideProgress,
  showError,
  clearError,
  showNote,
  clearNote,
  showOpenAsText,
  hideOpenAsText,
  pickFile,
  setupHandlers,
} from './add.js';

const NOTICE_KEY = 'simple-pii:notice:v1';
const SCAN_FAILED_MESSAGE =
  "We couldn't finish checking this file. Nothing was changed. Try again, or open it as plain text.";
const ENCODING_LABEL = {
  'utf-8': 'UTF-8',
  'utf-16le': 'UTF-16 LE',
  'utf-16be': 'UTF-16 BE',
  'windows-1252': 'Windows-1252',
};

let controller = null;
let busy = false;
let pendingOpenAsText = null;
let activeFile = null;

function stepButton(id, label, extra = []) {
  return h('button', { id, 'data-testid': id, type: 'button' }, [label, ...extra]);
}

export function mountCleanScreen(root) {
  const fileList = h('ul', { id: 'file-list', 'data-testid': 'file-list' });
  const addAnother = h(
    'button',
    {
      id: 'add-another',
      'data-testid': 'add-another',
      type: 'button',
      onclick: () => setStep('add'),
    },
    ['Add another file']
  );
  const sidebar = h(
    'aside',
    { id: 'file-sidebar', 'data-testid': 'file-sidebar', class: 'file-sidebar' },
    [h('h2', { id: 'file-list-heading', text: 'Your files' }), fileList, addAnother]
  );

  const checkBadge = h('span', {
    id: 'check-badge',
    'data-testid': 'check-badge',
    hidden: true,
  });
  const stepAdd = stepButton('step-add', '1 Add data');
  const stepReview = stepButton('step-review', '2 Review', [checkBadge]);
  const stepExport = stepButton('step-export', '3 Export');
  stepReview.disabled = true;
  stepExport.disabled = true;

  const stepper = h('div', { id: 'stepper', 'data-testid': 'stepper', role: 'group', 'aria-label': 'Steps' }, [
    stepAdd,
    stepReview,
    stepExport,
  ]);

  const stepperHint = h('p', {
    id: 'stepper-hint',
    'data-testid': 'stepper-hint',
    class: 'stepper-hint',
    text: 'Start by adding a file or trying a sample',
  });

  stepAdd.addEventListener('click', () => setStep('add'));
  stepReview.addEventListener('click', () => {
    if (!stepReview.disabled) setStep('review');
  });
  stepExport.addEventListener('click', () => {
    if (!stepExport.disabled) setStep('export');
  });

  const addStep = renderAddStep({
    pickFile,
    onFiles,
    onSample,
    onPaste,
    onOpenAsText,
    onCancel,
  });

  const fileBarExtra = h('span', { id: 'file-bar-extra', class: 'file-bar-extra' });
  const reviewBody = h('div', { id: 'review-body', 'data-testid': 'review-body' });
  const reviewStep = h(
    'section',
    { id: 'review-step', 'data-testid': 'review-step', hidden: true },
    [
      h('div', { id: 'file-bar', 'data-testid': 'file-bar' }, [
        h('span', { class: 'file-bar-name', id: 'file-bar-name' }),
        h('span', { class: 'kind-badge', id: 'file-bar-kind' }),
        h('span', { class: 'file-bar-meta', id: 'file-bar-shape' }),
        h('span', { class: 'file-bar-meta', id: 'file-bar-encoding' }),
        fileBarExtra,
      ]),
      h('ul', { id: 'file-warnings', 'data-testid': 'file-warnings', hidden: true }),
      h('p', {
        id: 'header-only-note',
        'data-testid': 'header-only-note',
        class: 'file-note',
        hidden: true,
      }),
      h('p', {
        id: 'language-warning',
        'data-testid': 'language-warning',
        hidden: true,
      }),
      h('p', {
        id: 'saved-choices-note',
        'data-testid': 'saved-choices-note',
        class: 'saved-choices-note',
        hidden: true,
      }),
      reviewBody,
    ]
  );

  const progress = renderProgress();

  activeFile = h(
    'div',
    { id: 'active-file', 'data-testid': 'active-file', class: 'active-file', hidden: true },
    [
      h('span', { id: 'active-file-text' }),
      h('button', {
        id: 'file-switcher',
        'data-testid': 'file-switcher',
        type: 'button',
        text: 'Switch file',
        onclick: () => cycleActiveFile(),
      }),
    ]
  );

  const exportStep = h('section', {
    id: 'export-step',
    'data-testid': 'export-step',
    hidden: true,
  });

  const layout = h('div', { class: 'clean-layout' }, [
    sidebar,
    h('div', { class: 'clean-main' }, [stepperHint, stepper, addStep, reviewStep, exportStep, progress]),
  ]);

  root.appendChild(layout);

  document.body.appendChild(renderPasteDialog());

  setupHandlers({ pickFile, onFiles, onSample, onPaste, onOpenAsText, onCancel });

  setReviewStepHandlers({ onExport: () => setStep('export'), onOpenCheck: () => openCheck() });
  setCheckHandlers({ onExport: () => setStep('export') });

  mountCheckPanel();
  mountTermDialog({ refresh });
  mountSelectionButton();
  mountToast();

  refresh();
  applyFirstVisitNotice();
}

export function setStep(step) {
  state.step = step;
  refresh();
  // Each step starts at its own top: the previous step may have been scrolled.
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo(0, 0);
  }
}

function cycleActiveFile() {
  if (state.datasets.length <= 1) return;
  const i = state.datasets.findIndex((e) => e.ds.id === state.activeId);
  state.activeId = state.datasets[(i + 1) % state.datasets.length].ds.id;
  refresh();
}

export function selectFile(id) {
  if (!datasetEntry(id)) return;
  state.activeId = id;
  state.step = 'review';
  refresh();
}

export function removeFile(id) {
  const index = state.datasets.findIndex((entry) => entry.ds.id === id);
  if (index < 0) return;
  const entry = state.datasets[index];
  state.datasets.splice(index, 1);
  if (state.activeId === id) {
    state.activeId = state.datasets.length ? state.datasets[state.datasets.length - 1].ds.id : null;
    state.step = state.datasets.length ? 'review' : 'add';
  }
  refresh();
  showToast('Removed ' + entry.ds.name + '.', {
    duration: 8000,
    undo: () => {
      state.datasets.splice(Math.min(index, state.datasets.length), 0, entry);
      state.activeId = entry.ds.id;
      state.step = 'review';
      syncFileSource(entry);
      refresh();
    },
  });
}

let unloadHandler = null;

function syncUnloadGuard() {
  const should = state.datasets.length > 0 && UNLOAD_GUARD;
  if (should && !unloadHandler) {
    unloadHandler = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', unloadHandler);
  } else if (!should && unloadHandler) {
    window.removeEventListener('beforeunload', unloadHandler);
    unloadHandler = null;
  }
}

export function refresh() {
  syncUnloadGuard();
  const list = document.getElementById('file-list');
  if (!list) return;

  clear(list);
  for (const entry of state.datasets) {    const ds = entry.ds;
    const remove = h(
      'button',
      {
        class: 'file-remove btn btn-quiet btn-icon',
        'data-testid': 'file-remove',
        type: 'button',
        'aria-label': 'Remove ' + ds.name,
        title: 'Remove ' + ds.name,
        text: '\u00d7',
        onclick: (e) => {
          e.stopPropagation();
          removeFile(ds.id);
        },
      },
      []
    );
    const item = h(
      'li',
      {
        class: 'file-item',
        'data-testid': 'file-item',
        'data-id': ds.id,
        role: 'button',
        tabindex: '0',
        'aria-current': ds.id === state.activeId ? 'true' : 'false',
        onclick: () => selectFile(ds.id),
        onkeydown: (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            selectFile(ds.id);
          }
        },
      },
      [
        h('span', { class: 'file-name', text: ds.name }),
        h('span', { class: 'kind-badge', text: kindLabel(ds.kind) }),
        h('span', { class: 'file-size', text: fileSizeText(ds) }),
        remove,
      ]
    );
    list.appendChild(item);
  }

  const empty = state.datasets.length === 0;
  const headingEl = document.getElementById('file-list-heading');
  if (headingEl) headingEl.hidden = empty;
  list.hidden = empty;
  const sidebarEl = document.getElementById('file-sidebar');
  if (sidebarEl) sidebarEl.classList.toggle('is-empty', empty);
  const addAnotherEl = document.getElementById('add-another');
  if (addAnotherEl) {
    addAnotherEl.textContent = empty ? 'Add a file' : 'Add another file';
    addAnotherEl.hidden = false;
  }

  const entry = activeEntry();
  const stepAdd = document.getElementById('step-add');
  const stepReview = document.getElementById('step-review');
  const stepExport = document.getElementById('step-export');

  if (stepAdd) {
    if (state.step === 'add') stepAdd.setAttribute('aria-current', 'step');
    else stepAdd.removeAttribute('aria-current');
  }
  if (stepReview) {
    stepReview.disabled = state.datasets.length === 0;
    if (state.datasets.length === 0) {
      stepReview.setAttribute('title', 'Add a file first');
      stepReview.setAttribute('aria-description', 'Add a file first');
    } else {
      stepReview.removeAttribute('title');
      stepReview.removeAttribute('aria-description');
    }
    if (state.step === 'review' && entry) stepReview.setAttribute('aria-current', 'step');
    else stepReview.removeAttribute('aria-current');
  }
  if (stepExport) {
    stepExport.disabled = !entry;
    if (!entry) {
      stepExport.setAttribute('title', 'Add a file first');
      stepExport.setAttribute('aria-description', 'Add a file first');
    } else {
      stepExport.removeAttribute('title');
      stepExport.removeAttribute('aria-description');
    }
    if (state.step === 'export' && entry) stepExport.setAttribute('aria-current', 'step');
    else stepExport.removeAttribute('aria-current');
  }

  const hint = document.getElementById('stepper-hint');
  if (hint) hint.hidden = state.datasets.length > 0;
  syncCheckCounts(entry);

  const addEl = document.getElementById('add-step');
  if (addEl) addEl.hidden = state.step !== 'add';

  const reviewEl = document.getElementById('review-step');
  const showReview = state.step === 'review' && Boolean(entry);
  if (reviewEl) reviewEl.hidden = !showReview;

  const exportEl = document.getElementById('export-step');
  const showExport = state.step === 'export' && Boolean(entry);
  if (exportEl) {
    exportEl.hidden = !showExport;
    if (showExport) {
      clear(exportEl);
      const built = renderExportStep(entry);
      for (const child of Array.from(built.childNodes)) exportEl.appendChild(child);
    }
  }

  const activeIndex = entry
    ? Math.max(0, state.datasets.findIndex((e) => e.ds.id === entry.ds.id)) + 1
    : 0;
  if ((showReview || showExport) && state.datasets.length > 1) {
    const textEl = activeFile.querySelector('#active-file-text');
    if (textEl) {
      textEl.textContent =
        (showExport ? 'Exporting: ' : 'Reviewing: ') +
        entry.ds.name +
        ' (' +
        activeIndex +
        ' of ' +
        state.datasets.length +
        ')';
    }
    const switcher = activeFile.querySelector('#file-switcher');
    if (switcher) switcher.disabled = state.datasets.length <= 1;
    activeFile.hidden = false;
    if (showExport && exportEl) {
      exportEl.insertBefore(activeFile, exportEl.firstChild);
    } else if (showReview) {
      const reviewStepEl = document.getElementById('review-step');
      if (reviewStepEl) reviewStepEl.insertBefore(activeFile, document.getElementById('file-bar'));
    }
  } else {
    activeFile.hidden = true;
    activeFile.remove();
  }

  if (showReview) {
    const ds = entry.ds;
    document.getElementById('file-bar-name').textContent = ds.name;
    document.getElementById('file-bar-kind').textContent = kindLabel(ds.kind);
    document.getElementById('file-bar-shape').textContent = shapeText(ds, entry);
    document.getElementById('file-bar-encoding').textContent =
      ENCODING_LABEL[ds.encoding] || ds.encoding || '';

    const warnings = document.getElementById('file-warnings');
    clear(warnings);
    const messages = warningMessages(ds.warnings);
    for (const message of messages) warnings.appendChild(h('li', { text: message }));
    warnings.hidden = messages.length === 0;

    const onlyNote = document.getElementById('header-only-note');
    if (onlyNote) {
      const isTable = ds.kind === 'csv' || ds.kind === 'tsv';
      const only =
        isTable && Boolean(ds.header) && Array.isArray(ds.rows) && ds.rows.length === 1;
      onlyNote.textContent = 'This file has column names but no rows.';
      onlyNote.hidden = !only;
    }

    renderFileBarControls(entry);

    const languageWarning = document.getElementById('language-warning');
    if (languageWarning) {
      languageWarning.textContent = R.notices.languageWarning;
      languageWarning.hidden = !entry.nonEnglish;
    }

    const savedNote = document.getElementById('saved-choices-note');
    if (savedNote) {
      const count = entry.savedColumnCount || 0;
      savedNote.textContent =
        'Used your saved choices for ' + count + ' ' + (count === 1 ? 'column' : 'columns') + '.';
      savedNote.hidden = !(count > 0);
    }

    const body = document.getElementById('review-body');
    if (body) {
      const reviewStepEl = document.getElementById('review-step');
      const oldCheckBar = reviewStepEl && reviewStepEl.querySelector(':scope > #check-bar');
      if (oldCheckBar) oldCheckBar.remove();
      clear(body);
      body.appendChild(renderReviewStep(entry, refresh));
      // Lift the Check-these bar to the top of the Review step so it is the
      // first keyboard stop after the stepper; the table keeps the full width.
      const checkBar = body.querySelector('#check-bar');
      if (checkBar && reviewStepEl) reviewStepEl.insertBefore(checkBar, reviewStepEl.firstChild);
    }
  }

  syncCheck();
}

const DELIMITER_OPTIONS = [
  ['Comma', ','],
  ['Semicolon', ';'],
  ['Tab', '\t'],
  ['Pipe', '|'],
];

function renderFileBarControls(entry) {
  const extra = document.getElementById('file-bar-extra');
  if (!extra) return;
  clear(extra);
  const ds = entry.ds;
  if (ds.kind !== 'csv' && ds.kind !== 'tsv') return;

  const select = h(
    'select',
    {
      id: 'delimiter-select',
      'data-testid': 'delimiter-select',
      'aria-label': 'Delimiter',
      onchange: async (e) => {
        const value = e.target.value;
        await withUpdate(entry.ds.name, ({ onProgress }) =>
          setDelimiter(entry, value, { onProgress })
        );
        refresh();
      },
    },
    DELIMITER_OPTIONS.map(([label, value]) => h('option', { value, text: label }))
  );
  select.value = ds.delimiter;

  const checkbox = h('input', {
    type: 'checkbox',
    id: 'header-toggle',
    'data-testid': 'header-toggle',
    checked: Boolean(ds.header),
    onchange: async (e) => {
      const checked = e.target.checked;
      await withUpdate(entry.ds.name, ({ onProgress }) =>
        setHeaderOverride(entry, checked, { onProgress })
      );
      refresh();
    },
  });
  const headerLabel = h('label', { for: 'header-toggle', text: 'First row is a header' });

  extra.appendChild(h('span', { class: 'file-bar-control' }, [select]));
  extra.appendChild(h('span', { class: 'file-bar-control' }, [checkbox, headerLabel]));
}

async function runLoad(name, size, job) {
  if (busy) return { busy: true };
  busy = true;
  clearError();
  clearNote();
  hideOpenAsText();
  pendingOpenAsText = null;
  showProgress({ name, bytes: size });
  // Let the browser paint the progress bar before any parsing or scanning work
  // begins: two frames (one to flush style/layout, one to paint).
  await new Promise((resolve) => requestAnimationFrame(() => resolve()));
  await new Promise((resolve) => requestAnimationFrame(() => resolve()));
  const ctrl = new AbortController();
  controller = ctrl;
  const onProgress = (fraction) => {
    if (ctrl.signal.aborted) return;
    updateProgress(fraction);
  };
  try {
    const result = await job(ctrl.signal, onProgress);
    if (result && result.cancelled) {
      hideProgress();
      showNote('Stopped. Nothing from that file was kept.');
      setStep('add');
      return result;
    }
    if (result && result.error) {
      hideProgress();
      showError(loadErrorMessage(result.error));
      setStep('add');
      if (
        (result.error.code === 'UNCLOSED_QUOTE' || result.error.code === 'BAD_JSON') &&
        result.text != null
      ) {
        pendingOpenAsText = { name, text: result.text };
        showOpenAsText();
      }
      return result;
    }
    hideProgress();
    clearError();
    hideOpenAsText();
    pendingOpenAsText = null;
    setStep('review');
    return result;
  } catch (err) {
    hideProgress();
    hideOpenAsText();
    pendingOpenAsText = null;
    showError(SCAN_FAILED_MESSAGE);
    setStep('add');
    return { error: { code: 'SCAN_FAILED' } };
  } finally {
    busy = false;
    controller = null;
  }
}

function loadFromBytes(name, bytes, opts = {}) {
  return runLoad(name, bytes.length, (signal, onProgress) =>
    loadBytes(name, bytes, { ...opts, signal, onProgress })
  );
}

function loadFromText(name, text, opts = {}) {
  const size = new TextEncoder().encode(text).length;
  return runLoad(name, size, (signal, onProgress) =>
    loadTextSource(name, text, { ...opts, signal, onProgress })
  );
}

async function onFiles(files) {
  try {
    for (const file of files) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await loadFromBytes(file.name, bytes);
    }
  } finally {
    const input = document.getElementById('file-input');
    if (input) input.value = '';
  }
}

async function onSample(key) {
  const sample = SAMPLES[key];
  if (!sample) return;
  const size = new TextEncoder().encode(sample.text).length;
  const result = await runLoad(sample.name, size, (signal, onProgress) =>
    loadSample(key, { signal, onProgress })
  );
  if (result && result.entry) maybeStartTour();
  return result;
}

function onPaste(name, text) {
  closePasteDialog();
  return loadFromText(name, text);
}

function onOpenAsText() {
  if (!pendingOpenAsText) return;
  const pending = pendingOpenAsText;
  return loadFromText(pending.name, pending.text, { forceKind: 'text' });
}

function onCancel() {
  if (controller) controller.abort();
  cancelCurrentUpdate();
}

function applyFirstVisitNotice() {
  if (TEST_MODE) return;
  let stored = null;
  try {
    stored = localStorage.getItem(NOTICE_KEY);
  } catch {
    stored = null;
  }
  if (stored === '1') return;

  const notice = R.notices.notice;
  const ack = h(
    'button',
    {
      id: 'notice-ack',
      'data-testid': 'notice-ack',
      type: 'button',
      onclick: () => {
        try {
          localStorage.setItem(NOTICE_KEY, '1');
        } catch {
          /* storage unavailable: the notice shows again next time */
        }
        document.removeEventListener('keydown', onKey, true);
        modal.remove();
        const choose = document.getElementById('choose-file');
        if (choose) choose.focus();
      },
    },
    [notice.button]
  );

  const modal = h(
    'div',
    {
      id: 'notice-modal',
      'data-testid': 'notice-modal',
      class: 'overlay',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'notice-title',
    },
    [
      h('div', { class: 'dialog' }, [
        h('h2', { id: 'notice-title', text: notice.title }),
        ...notice.paragraphs.map((p) => h('p', { text: p })),
        ack,
      ]),
    ]
  );

  const onKey = (e) => {
    if (!document.getElementById('notice-modal')) return;
    if (e.key === 'Tab') {
      e.preventDefault();
      ack.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
    }
  };

  document.body.appendChild(modal);
  hideToast();
  document.addEventListener('keydown', onKey, true);
  ack.focus();
}

export { resetAll };
