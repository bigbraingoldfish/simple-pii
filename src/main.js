import rules from '../fixtures/rules-v1.json';
import lexicon from '../fixtures/lexicon-en.json';
import { mountCleanScreen, refresh, setStep, selectFile } from './ui/clean.js';
import { mountRestoreScreen, refreshRestore } from './ui/restore.js';
import {
  R,
  state,
  activeEntry,
  datasetEntry,
  describeDataset,
  summaryOf,
  resetAll,
  loadTextSource,
  loadSample as loadSampleStore,
  failNextScanOnce,
  setTreatment as setTreatmentStore,
  setColumnMode as setColumnModeStore,
  decideOn,
  ignoreEverywhereOn,
  addTerm as addTermStore,
  removeTerm as removeTermStore,
  termsSnapshot,
  canExportActive,
  canExportFor,
  exportCleaned as exportCleanedStore,
  buildReportFor,
  whenIdle,
  updateBusy,
  cancelUpdate,
  sessionRestoreMap,
  listSources,
  selectSource as selectSourceStore,
  selectedRestoreMap,
} from './ui/store.js';
import { openCheck, isCheckOpen } from './ui/check.js';
import { openTermDialog } from './ui/terms.js';
import { clearError, clearNote, hideProgress, hideOpenAsText } from './ui/add.js';
import { renderDataset, treatmentOf } from './engine/treat.js';
import { cleanName, canExport } from './engine/report.js';
import { restoreText } from './engine/restore.js';
import { mountSettings, openSettings } from './ui/settings.js';
import { mountAboutScreen, scrollToAboutSection } from './ui/about.js';

const VERSION = '1.0.0';
const RULES_VERSION = rules.version;

window.__pii = {
  ready: false,
  version: VERSION,
  rulesVersion: RULES_VERSION,
  lastViolation: null,
  lastCopied: null,
  lexiconVersion: lexicon.version,
};

document.addEventListener('securitypolicyviolation', (e) => {
  window.__pii.lastViolation = {
    directive: e.effectiveDirective || e.violatedDirective || '',
    blockedURI: e.blockedURI || '',
  };
});

const TEST_MODE = new URLSearchParams(location.search).get('test') === '1';

const STORAGE_KEY = 'simple-pii:theme';

function readStoredTheme() {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

function initialTheme() {
  const stored = readStoredTheme();
  if (stored) return stored;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

document.documentElement.dataset.theme = initialTheme();
if (TEST_MODE) document.documentElement.dataset.testMode = '1';

const SHIELD_PATH = 'M12 2l8 3v6c0 5-4 8-8 11-4-3-8-6-8-11V5z';

const SUN_SVG =
  '<svg class="icon-sun" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">' +
  '<circle cx="12" cy="12" r="4.5" fill="currentColor"/></svg>';

const MOON_SVG =
  '<svg class="icon-moon" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">' +
  '<path fill="currentColor" d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg>';

const GEAR_SVG =
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">' +
  '<path fill="currentColor" d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zm9 3.5-1.9-.6a7.2 7.2 0 0 0-.6-1.5l1-1.7-2.2-2.2-1.7 1a7.2 7.2 0 0 0-1.5-.6L13.5 4h-3l-.6 1.9c-.5.1-1 .3-1.5.6l-1.7-1-2.2 2.2 1 1.7c-.3.5-.5 1-.6 1.5L2 12v3l1.9.6c.1.5.3 1 .6 1.5l-1 1.7 2.2 2.2 1.7-1c.5.3 1 .5 1.5.6l.6 1.9h3l.6-1.9c.5-.1 1-.3 1.5-.6l1.7 1 2.2-2.2-1-1.7c.3-.5.5-1 .6-1.5L22 15z"/></svg>';

const ROUTES = new Map([
  ['', 'screen-clean'],
  ['#/', 'screen-clean'],
  ['#/restore', 'screen-restore'],
  ['#/about', 'screen-about'],
]);

const NAV_FOR = new Map([
  ['screen-clean', 'nav-clean'],
  ['screen-restore', 'nav-restore'],
  ['screen-about', 'nav-about'],
]);

function route() {
  const hash = location.hash;
  const target = ROUTES.get(hash) || 'screen-clean';

  for (const el of document.querySelectorAll('.screen')) {
    if (el.id === target) el.removeAttribute('hidden');
    else el.setAttribute('hidden', '');
  }

  for (const [screen, navId] of NAV_FOR) {
    const link = document.getElementById(navId);
    if (!link) continue;
    if (screen === target) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }


  if (target === 'screen-clean' && location.hash === '') {
    location.hash = '#/';
  }

  if (target === 'screen-restore') refreshRestore();
}

function openAboutSection(id) {
  location.hash = '#/about';
  route();
  scrollToAboutSection(id);
}

function syncThemeLabel() {
  const button = document.getElementById('theme-toggle');
  if (!button) return;
  const isDark = document.documentElement.dataset.theme === 'dark';
  const label = isDark ? 'Light theme' : 'Dark theme';
  button.setAttribute('aria-label', label);
  button.setAttribute('title', label);
}

function mount() {
  const app = document.getElementById('app');
  app.innerHTML =
    '<header class="app-header" data-testid="app-header">' +
    '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"><path fill="currentColor" d="' +
    SHIELD_PATH +
    '"/></svg>' +
    '<span id="app-name" data-testid="app-name">Simple PII</span>' +
    '<nav>' +
    '<a id="nav-clean" data-testid="nav-clean" href="#/">Clean data</a>' +
    '<a id="nav-restore" data-testid="nav-restore" href="#/restore">Restore</a>' +
    '<a id="nav-about" data-testid="nav-about" href="#/about">About &amp; safety</a>' +
    '</nav>' +
    '<button id="privacy-badge" data-testid="privacy-badge" type="button">' +
    '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24"><path fill="currentColor" d="' +
    SHIELD_PATH +
    '"/></svg>' +
    '<span>Offline \u00b7 nothing leaves this tab</span>' +
    '</button>' +
    '<button id="settings-open" data-testid="settings-open" type="button" aria-label="Settings" title="Settings">' +
    GEAR_SVG +
    '</button>' +
    '<button id="theme-toggle" data-testid="theme-toggle" type="button" aria-label="Dark theme" title="Dark theme">' +
    SUN_SVG +
    MOON_SVG +
    '</button>' +
    '</header>' +
    '<main>' +
    '<section id="screen-clean" data-testid="screen-clean" class="screen"><h1 class="visually-hidden">Clean data</h1><div id="clean-root"></div></section>' +
    '<section id="screen-restore" data-testid="screen-restore" class="screen" hidden><h1 class="visually-hidden">Restore</h1><div id="restore-root"></div></section>' +
    '<section id="screen-about" data-testid="screen-about" class="screen" hidden></section>' +
    '</main>' +
    '<footer id="app-footer" data-testid="app-footer" class="app-footer">' +
    'Simple PII ' +
    VERSION +
    ' \u00b7 rules ' +
    RULES_VERSION +
    " \u00b7 Runs in your browser. Not legal advice." +
    '<a id="footer-work-link" data-testid="footer-work-link" href="#/about">Using it at work?</a>' +
    '</footer>';

  const themeToggle = document.getElementById('theme-toggle');
  themeToggle.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    themeToggle.setAttribute('aria-label', next === 'dark' ? 'Light theme' : 'Dark theme');
    themeToggle.setAttribute('title', next === 'dark' ? 'Light theme' : 'Dark theme');
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* storage unavailable: theme still applies to this tab */
    }
  });

  const privacyBadge = document.getElementById('privacy-badge');
  privacyBadge.addEventListener('click', () => {
    openAboutSection('privacy');
  });

  const footerWorkLink = document.getElementById('footer-work-link');
  if (footerWorkLink) {
    footerWorkLink.addEventListener('click', (event) => {
      event.preventDefault();
      openAboutSection('work');
    });
  }

  mountSettings(refresh);
  const settingsOpen = document.getElementById('settings-open');
  settingsOpen.addEventListener('click', () => openSettings());

  window.addEventListener('hashchange', route);
  route();
  syncThemeLabel();
}

mount();

function describeControlSurface(entry) {
  const d = describeDataset(entry);
  return { id: d.id, kind: d.kind, rows: d.rows, columns: d.columns };
}

Object.assign(window.__pii, {
  reset() {
    cancelUpdate();
    resetAll();
    refresh();
    setStep('add');
    clearError();
    clearNote();
    hideProgress();
    hideOpenAsText();
  },
  loadText(name, text) {
    return loadTextSource(name, text).then((r) => {
      if (r.entry) {
        refresh();
        refreshRestore();
        return describeControlSurface(r.entry);
      }
      return { error: r.error || { code: 'CANCELLED' } };
    });
  },
  loadSample(key) {
    return loadSampleStore(key).then((r) => {
      if (r.entry) {
        refresh();
        refreshRestore();
        return describeControlSurface(r.entry);
      }
      return { error: r.error || { code: 'CANCELLED' } };
    });
  },
  datasets() {
    return state.datasets.map((entry) => describeDataset(entry));
  },
  active() {
    return state.activeId;
  },
  select(id) {
    selectFile(id);
  },
  summary(id = state.activeId) {
    return summaryOf(datasetEntry(id));
  },
  detections(id = state.activeId) {
    const entry = datasetEntry(id);
    if (!entry) return [];
    return entry.detections.map((d) => ({
      id: d.id,
      type: d.type,
      value: d.value,
      confidence: d.confidence,
      method: d.method,
      status: d.status,
      row: d.row ?? null,
      col: d.col ?? null,
      start: d.start,
      end: d.end,
      placeholder: d.placeholder ?? null,
    }));
  },
  columns(id = state.activeId) {
    const entry = datasetEntry(id);
    if (!entry) return [];
    return entry.columns.map((c) => ({
      index: c.index ?? c.path,
      name: c.name,
      mode: c.mode,
      auto: c.auto,
    }));
  },
  placeholders() {
    return Array.from(state.session.byToken.entries());
  },
  treatments() {
    return { ...state.treatments };
  },
  async setTreatment(type, treatment) {
    const res = await setTreatmentStore(type, treatment);
    refresh();
    return res && res.cancelled ? treatmentOf(type, state.treatments, R) : res;
  },
  async setColumnMode(col, mode, id = state.activeId) {
    const entry = datasetEntry(id);
    if (!entry) return null;
    const result = await setColumnModeStore(entry, col, mode);
    refresh();
    return result && result.cancelled ? summaryOf(entry) : result;
  },
  async decide(detId, action, id = state.activeId) {
    const entry = datasetEntry(id);
    if (!entry) return null;
    const result = await decideOn(entry, detId, action);
    refresh();
    return result && result.cancelled ? summaryOf(entry) : result;
  },
  async ignoreEverywhere(detId, id = state.activeId) {
    const entry = datasetEntry(id);
    if (!entry) return null;
    const result = await ignoreEverywhereOn(entry, detId);
    refresh();
    return result && result.cancelled ? summaryOf(entry) : result;
  },
  async addTerm(text, type = 'TERM') {
    const snapshot = await addTermStore(text, type);
    refresh();
    return snapshot && snapshot.cancelled ? termsSnapshot() : snapshot;
  },
  async removeTerm(text) {
    const snapshot = await removeTermStore(text);
    refresh();
    return snapshot && snapshot.cancelled ? termsSnapshot() : snapshot;
  },
  whenIdle() {
    return whenIdle();
  },
  scanBusy() {
    return updateBusy();
  },
  terms() {
    return termsSnapshot();
  },
  canExport(id = state.activeId) {
    return canExportFor(id);
  },
  exportCleaned(id = state.activeId) {
    return exportCleanedStore(id);
  },
  async report(id = state.activeId) {
    const entry = datasetEntry(id);
    if (!entry) return null;
    const built = await buildReportFor(entry);
    return built ? built.report : null;
  },
  openCheck() {
    openCheck();
    refresh();
  },
  checkOpen() {
    return isCheckOpen();
  },
  openTerms() {
    openTermDialog('');
    refresh();
  },
  output(id = state.activeId) {
    const entry = datasetEntry(id);
    if (!entry) return null;
    const ds = entry.ds;
    const gate = canExport(entry.detections, R);
    if (!gate.ok) {
      return {
        ok: false,
        code: 'EXPORT_BLOCKED',
        mustDecide: gate.mustDecide,
        name: null,
        text: null,
        bytes: 0,
      };
    }
    const text = renderDataset(ds, entry.detections, state.treatments, R);
    return {
      ok: true,
      code: null,
      mustDecide: 0,
      name: cleanName(ds.name),
      text,
      bytes: new TextEncoder().encode(text).length,
    };
  },
  sources() {
    return listSources();
  },
  selectSource(id) {
    const ok = selectSourceStore(id);
    refreshRestore();
    return ok;
  },
  restore(text) {
    return restoreText(String(text ?? ''), selectedRestoreMap(), R, {
      skip: state.session.reserved,
    });
  },
});

if (TEST_MODE) {
  window.__pii.failNextScan = () => failNextScanOnce();
}

mountCleanScreen(document.getElementById('clean-root'));
mountRestoreScreen(document.getElementById('restore-root'));
mountAboutScreen(document.getElementById('screen-about'), {
  version: VERSION,
  rulesVersion: RULES_VERSION,
  lexiconVersion: lexicon.version,
});

window.__pii.ready = true;
