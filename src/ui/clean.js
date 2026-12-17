// Clean data screen: file list, stepper, Add step, Review file bar, first-visit notice.
import { h, clear, fmt } from './dom.js';
import {
  R,
  TEST_MODE,
  state,
  activeEntry,
  datasetEntry,
  describeDataset,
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
import {
  renderActionBar,
  renderDonePanel,
  mountToast,
  showToast,
  hideToast,
} from './export.js';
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
  showNoticeCard,
} from './add.js';

const NOTICE_KEY = 'simple-pii:notice:v1';
const SCAN_FAILED_MESSAGE =
  "We couldn't finish checking this file. Nothing was changed. Try again, or open it as plain text.";
let controller = null;
let busy = false;
let pendingOpenAsText = null;

export function mountCleanScreen(root) {
  const reviewBody = h('div', { id: 'review-body', 'data-testid': 'review-body' });
  const reviewStep = h(
    'section',
    { id: 'review-step', 'data-testid': 'review-step', hidden: true },
    [reviewBody]
  );
  const addStep = renderAddStep({
    pickFile,
    onFiles,
    onSample,
    onPaste,
    onOpenAsText,
    onCancel,
    onNoticeAck: acknowledgeNotice,
    onBackToReview: () => setStep('review'),
  });

  const progress = renderProgress();

  const layout = h('div', { class: 'clean-layout' }, [
    h('div', { class: 'clean-main' }, [addStep, reviewStep, progress]),
  ]);

  root.appendChild(layout);

  document.body.appendChild(renderPasteDialog());

  setupHandlers({
    pickFile,
    onFiles,
    onSample,
    onPaste,
    onOpenAsText,
    onCancel,
    onNoticeAck: acknowledgeNotice,
    onBackToReview: () => setStep('review'),
  });

  setReviewStepHandlers({ onOpenCheck: () => openCheck() });
  setCheckHandlers({});

  mountCheckPanel();
  mountTermDialog({ refresh });
  mountSelectionButton();
  mountToast();

  refresh();
  applyFirstVisitNotice();
}

export function setStep(step) {
  state.step = step === 'review' ? 'review' : 'add';
  if (state.step !== 'review') state.doneFor = null;
  refresh();
  // Each step starts at its own top: the previous step may have been scrolled.
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo(0, 0);
  }
}

export function selectFile(id) {
  if (!datasetEntry(id)) return;
  state.activeId = id;
  state.step = 'review';
  state.doneFor = null;
  refresh();
}

export function removeFile(id) {
  const index = state.datasets.findIndex((entry) => entry.ds.id === id);
  if (index < 0) return;
  const entry = state.datasets[index];
  state.datasets.splice(index, 1);
  if (state.doneFor === id) state.doneFor = null;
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
  const back = document.getElementById('back-to-review');
  if (back) back.hidden = state.datasets.length === 0;

  const entry = activeEntry();
  syncCheckCounts(entry);

  const addEl = document.getElementById('add-step');
  if (addEl) addEl.hidden = state.step !== 'add';

  const reviewEl = document.getElementById('review-step');
  const showReview = state.step === 'review' && Boolean(entry);
  if (reviewEl) reviewEl.hidden = !showReview;
  const showDone = showReview && state.doneFor === entry.ds.id;

  if (reviewEl) {
    const oldBar = reviewEl.querySelector(':scope > #action-bar');
    if (showReview) {
      const bar = renderActionBar(entry, {
        onDownloaded: () => {
          state.doneFor = entry.ds.id;
          refresh();
        },
        onSelectFile: (id) => selectFile(id),
        onRemoveFile: (id) => removeFile(id),
        onAddAnother: () => setStep('add'),
        refresh,
      });
      if (oldBar) oldBar.remove();
      reviewEl.insertBefore(bar, reviewEl.firstChild);
    } else if (oldBar) {
      oldBar.remove();
    }
  }

  if (showReview) {
    const body = document.getElementById('review-body');
    if (body) {
      const reviewStepEl = document.getElementById('review-step');
      const oldCheckBar = reviewStepEl && reviewStepEl.querySelector(':scope > #check-bar');
      if (oldCheckBar) oldCheckBar.remove();
      clear(body);
      if (showDone) {
        body.appendChild(
          renderDonePanel(entry, {
            onBack: () => {
              state.doneFor = null;
              refresh();
            },
          })
        );
      } else {
        body.appendChild(renderReviewStep(entry, refresh));
        const checkBar = body.querySelector('#check-bar');
        const bar = reviewStepEl && reviewStepEl.querySelector(':scope > #action-bar');
        if (checkBar && reviewStepEl && bar) {
          reviewStepEl.insertBefore(checkBar, bar.nextSibling);
        }
      }
    }

    if (!showDone) {
      const ds = entry.ds;
      const warnings = document.getElementById('file-warnings');
      if (warnings) {
        clear(warnings);
        const messages = warningMessages(ds.warnings);
        for (const message of messages) warnings.appendChild(h('li', { text: message }));
        warnings.hidden = messages.length === 0;
      }

      const onlyNote = document.getElementById('header-only-note');
      if (onlyNote) {
        const isTable = ds.kind === 'csv' || ds.kind === 'tsv';
        const only = isTable && Boolean(ds.header) && Array.isArray(ds.rows) && ds.rows.length === 1;
        onlyNote.textContent = 'This file has column names but no rows.';
        onlyNote.hidden = !only;
      }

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
    }
  }

  syncCheck();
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

function acknowledgeNotice() {
  try {
    localStorage.setItem(NOTICE_KEY, '1');
  } catch {
    /* storage unavailable: the notice shows again next time */
  }
  const card = document.getElementById('notice-card');
  if (card) card.remove();
  const choose = document.getElementById('choose-file');
  if (choose) choose.focus();
}

function applyFirstVisitNotice() {
  if (TEST_MODE) return;
  let stored = null;
  try {
    stored = localStorage.getItem(NOTICE_KEY);
  } catch {
    stored = null;
  }
  if (stored === '1') {
    const card = document.getElementById('notice-card');
    if (card) card.remove();
    return;
  }
  showNoticeCard();
  hideToast();
}

export { resetAll };
