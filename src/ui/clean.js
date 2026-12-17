// Clean data screen: file list, stepper, Add step, Review file bar, first-visit notice.
import { h, clear, fmt } from './dom.js';
import { navigate, replaceRoute } from './router.js';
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
  kindLabel,
  shapeText,
  canExportFor,
  setDelimiter,
  setHeaderOverride,
  setUndo,
  setUndoRefresh,
  UNLOAD_GUARD,
} from './store.js';
import { renderReviewStep, setReviewStepHandlers } from './review.js';
import { withUpdate, cancelCurrentUpdate } from './update.js';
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
  showErrors,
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
let loadChain = Promise.resolve();

function enqueue(job) {
  const run = loadChain.then(job, job);
  loadChain = run.catch(() => {});
  return run;
}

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
  });

  const progress = renderProgress();

  const layout = h('div', { class: 'clean-layout' }, [
    h('div', { class: 'clean-main' }, [addStep, reviewStep, progress]),
  ]);

  root.appendChild(layout);

  const loadErr = layout.querySelector('.clean-main #load-error');
  const cleanMain = layout.querySelector('.clean-main');
  if (loadErr && cleanMain) cleanMain.insertBefore(loadErr, cleanMain.firstChild);

  document.body.appendChild(renderPasteDialog());

  setupHandlers({
    pickFile,
    onFiles,
    onSample,
    onPaste,
    onOpenAsText,
    onCancel,
    onNoticeAck: acknowledgeNotice,
  });

  setUndoRefresh(refresh);
  mountTermDialog({ refresh });
  mountSelectionButton();
  mountToast();

  refresh();
  applyFirstVisitNotice();
}

export function applyRouteStep(hash) {
  state.step = hash === '#/files' ? 'review' : 'add';
}

export function setStep(step) {
  const next = step === 'review' ? 'review' : 'add';
  state.step = next;
  if (next !== 'review') state.doneFor = null;
  const target = next === 'review' ? '#/files' : '#/';
  if (location.hash === target) refresh();
  else navigate(target);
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
  if (location.hash === '#/files') refresh();
  else navigate('#/files');
}

export function removeFile(id) {
  const index = state.datasets.findIndex((entry) => entry.ds.id === id);
  if (index < 0) return;
  const entry = state.datasets[index];
  state.datasets.splice(index, 1);
  if (state.doneFor === id) state.doneFor = null;
  if (state.activeId === id) {
    state.activeId = state.datasets.length ? state.datasets[state.datasets.length - 1].ds.id : null;
  }
  if (state.datasets.length === 0) {
    state.step = 'add';
    state.activeId = null;
    replaceRoute('#/');
  } else {
    state.step = location.hash === '#/' ? 'add' : 'review';
    refresh();
  }
  setUndo(() => {
    state.datasets.splice(Math.min(index, state.datasets.length), 0, entry);
    state.activeId = entry.ds.id;
    state.step = 'review';
    syncFileSource(entry);
    if (location.hash !== '#/files') navigate('#/files');
    else refresh();
  }, 'other');
  showToast('Removed ' + entry.ds.name + '.', { duration: 8000, undo: true });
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

  const homeEl = document.getElementById('home-files');
  const homeList = document.getElementById('home-file-list');
  if (homeEl && homeList) {
    clear(homeList);
    homeEl.hidden = state.datasets.length === 0;
    for (const item of state.datasets) {
      const ds = item.ds;
      const mustDecide = canExportFor(ds.id).mustDecide;
      const statusText =
        mustDecide === 1
          ? '1 item needs you'
          : mustDecide > 1
            ? mustDecide + ' items need you'
            : 'Ready';
      homeList.appendChild(
        h('div', { class: 'home-file', 'data-testid': 'home-file', 'data-id': ds.id }, [
          h('div', { class: 'home-file-main' }, [
            h('div', { class: 'home-file-name', text: ds.name }),
            h('div', {
              class: 'home-file-meta',
              text: kindLabel(ds.kind) + ' \u00b7 ' + shapeText(ds, item),
            }),
            h('div', {
              class:
                'home-file-status ' + (mustDecide > 0 ? 'is-attn' : 'is-safe'),
              text: statusText,
            }),
          ]),
          h('div', { class: 'home-file-actions' }, [
            h(
              'button',
              {
                'data-testid': 'home-file-open',
                type: 'button',
                class: 'btn btn-secondary btn-sm',
                text: 'Open',
                onclick: () => selectFile(ds.id),
              },
              []
            ),
            h(
              'button',
              {
                'data-testid': 'home-file-remove',
                type: 'button',
                class: 'btn btn-quiet btn-sm',
                'aria-label': 'Remove ' + ds.name,
                title: 'Remove ' + ds.name,
                text: 'Remove',
                onclick: () => removeFile(ds.id),
              },
              []
            ),
          ]),
        ])
      );
    }
  }

  const navClean = document.getElementById('nav-clean');
  if (navClean) navClean.setAttribute('href', state.datasets.length > 0 ? '#/files' : '#/');

  const entry = activeEntry();

  const addEl = document.getElementById('add-step');
  if (addEl) addEl.hidden = state.step !== 'add';

  const reviewEl = document.getElementById('review-step');
  const showReview = state.step === 'review' && Boolean(entry);
  if (reviewEl) reviewEl.hidden = !showReview;
  const showDone = showReview && state.doneFor === entry.ds.id;

  if (reviewEl) {
    const oldBar = reviewEl.querySelector(':scope > #action-bar');
    const oldMobile = reviewEl.querySelector(':scope > #mobile-bar');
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
        done: showDone,
      });
      if (oldBar) oldBar.remove();
      if (oldMobile) oldMobile.remove();
      reviewEl.insertBefore(bar, reviewEl.firstChild);
    } else {
      if (oldBar) oldBar.remove();
      if (oldMobile) oldMobile.remove();
    }
  }

  if (showReview) {
    const body = document.getElementById('review-body');
    if (body) {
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

  if (state.focusSwitcher) {
    state.focusSwitcher = false;
    const switcher = document.getElementById('file-switcher');
    if (switcher && switcher.isConnected) switcher.focus();
  }
}

async function runLoad(name, size, job, { quietErrors = false } = {}) {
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
      if (!quietErrors) {
        showError(loadErrorMessage(result.error));
        setStep('add');
        if (
          (result.error.code === 'UNCLOSED_QUOTE' || result.error.code === 'BAD_JSON') &&
          result.text != null
        ) {
          pendingOpenAsText = { name, text: result.text };
          showOpenAsText();
        }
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
    if (!quietErrors) {
      showError(SCAN_FAILED_MESSAGE);
      setStep('add');
    }
    return { error: { code: 'SCAN_FAILED' } };
  } finally {
    busy = false;
    controller = null;
  }
}

function loadFromBytes(name, bytes, opts = {}, runOpts = {}) {
  return enqueue(() =>
    runLoad(
      name,
      bytes.length,
      (signal, onProgress) => loadBytes(name, bytes, { ...opts, signal, onProgress }),
      runOpts
    )
  );
}

function loadFromText(name, text, opts = {}, runOpts = {}) {
  const size = new TextEncoder().encode(text).length;
  return enqueue(() =>
    runLoad(
      name,
      size,
      (signal, onProgress) => loadTextSource(name, text, { ...opts, signal, onProgress }),
      runOpts
    )
  );
}

async function onFiles(files) {
  try {
    if (files.length === 1) {
      const file = files[0];
      const bytes = new Uint8Array(await file.arrayBuffer());
      await loadFromBytes(file.name, bytes);
      return;
    }
    if (files.length === 0) return;
    const failures = [];
    let loaded = 0;
    for (const file of files) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const result = await loadFromBytes(file.name, bytes, {}, { quietErrors: true });
      if (result && result.error) {
        failures.push({ name: file.name, message: loadErrorMessage(result.error) });
      } else if (result && !result.cancelled) {
        loaded += 1;
      }
    }
    if (failures.length > 0) showErrors(failures);
    setStep(loaded > 0 ? 'review' : 'add');
  } finally {
    const input = document.getElementById('file-input');
    if (input) input.value = '';
  }
}

async function onSample(key) {
  const sample = SAMPLES[key];
  if (!sample) return;
  const size = new TextEncoder().encode(sample.text).length;
  const result = await enqueue(() =>
    runLoad(sample.name, size, (signal, onProgress) =>
      loadSample(key, { signal, onProgress })
    )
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
