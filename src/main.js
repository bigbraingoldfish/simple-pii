import rules from '../fixtures/rules-v1.json';
import lexicon from '../fixtures/lexicon-en.json';
import { mountCleanScreen, refresh, setStep, selectFile, applyRouteStep } from './ui/clean.js';
import { onRoute, notifyRoute, replaceRoute, navigate } from './ui/router.js';
import { mountRestoreScreen, refreshRestore, closeRestoreKeyPanel } from './ui/restore.js';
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
  undoLastChange,
} from './ui/store.js';
import { openTermDialog } from './ui/terms.js';
import { clearError, clearNote, hideProgress, hideOpenAsText } from './ui/add.js';
import { renderDataset, treatmentOf } from './engine/treat.js';
import { cleanName, canExport } from './engine/report.js';
import { restoreText } from './engine/restore.js';
import { mountSettings, openSettings } from './ui/settings.js';
import { mountAboutScreen, scrollToAboutSection } from './ui/about.js';
import { setAboutOpener } from './ui/export.js';
import { initTheme } from './ui/theme.js';
import { hideToast } from './ui/toast.js';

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

initTheme();
if (TEST_MODE) document.documentElement.dataset.testMode = '1';

// Start loading the inlined faces early so table measurements use the real fonts.
if (typeof document !== 'undefined' && document.fonts && typeof document.fonts.load === 'function') {
  for (const face of [
    '400 13px "IBM Plex Sans"',
    '500 13px "IBM Plex Sans"',
    '600 13px "IBM Plex Sans"',
    '400 13px "IBM Plex Mono"',
    '500 13px "IBM Plex Mono"',
  ]) {
    try {
      document.fonts.load(face);
    } catch {
      /* ignore */
    }
  }
}

const SHIELD_PATH = 'M12 2l8 3v6c0 5-4 8-8 11-4-3-8-6-8-11V5z';

const GEAR_SVG =
  '<svg class="icon-cog" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round">' +
  '<path d="M 10.8 4.597 L 10.8 2.072 A 10 10 0 0 1 13.2 2.072 L 13.2 4.597 A 7.5 7.5 0 0 1 16.386 5.916 L 18.171 4.132 A 10 10 0 0 1 19.868 5.829 L 18.084 7.614 A 7.5 7.5 0 0 1 19.403 10.8 L 21.928 10.8 A 10 10 0 0 1 21.928 13.2 L 19.403 13.2 A 7.5 7.5 0 0 1 18.084 16.386 L 19.868 18.171 A 10 10 0 0 1 18.171 19.868 L 16.386 18.084 A 7.5 7.5 0 0 1 13.2 19.403 L 13.2 21.928 A 10 10 0 0 1 10.8 21.928 L 10.8 19.403 A 7.5 7.5 0 0 1 7.614 18.084 L 5.829 19.868 A 10 10 0 0 1 4.132 18.171 L 5.916 16.386 A 7.5 7.5 0 0 1 4.597 13.2 L 2.072 13.2 A 10 10 0 0 1 2.072 10.8 L 4.597 10.8 A 7.5 7.5 0 0 1 5.916 7.614 L 4.132 5.829 A 10 10 0 0 1 5.829 4.132 L 7.614 5.916 A 7.5 7.5 0 0 1 10.8 4.597 Z"/><circle cx="12" cy="12" r="3"/></svg>';

let aboutMounted = false;

function closeNavMenu() {
  const headerEl = document.querySelector('.app-header');
  const menuEl = document.getElementById('nav-menu');
  if (headerEl && menuEl) {
    headerEl.classList.remove('nav-open');
    menuEl.setAttribute('aria-expanded', 'false');
  }
}

function applyRoute() {
  closeNavMenu();
  hideToast();
  const hash = location.hash;
  if (hash === '') {
    replaceRoute('#/');
    return;
  }
  if (hash === '#/files' && state.datasets.length === 0) {
    replaceRoute('#/');
    return;
  }
  if (hash === '#/files' && state.datasets.length > 0 && state.activeId == null) {
    state.activeId = state.datasets[state.datasets.length - 1].ds.id;
  }
  let target = 'screen-clean';
  if (hash === '#/restore') target = 'screen-restore';
  else if (hash === '#/about') target = 'screen-about';

  if (target !== 'screen-restore') closeRestoreKeyPanel();

  if (target === 'screen-about') {
    if (!aboutMounted) {
      mountAboutScreen(document.getElementById('screen-about'), {
        version: VERSION,
        rulesVersion: RULES_VERSION,
        lexiconVersion: lexicon.version,
      });
      aboutMounted = true;
    }
  } else if (aboutMounted) {
    const aboutEl = document.getElementById('screen-about');
    if (aboutEl) aboutEl.replaceChildren();
    aboutMounted = false;
  }

  for (const el of document.querySelectorAll('.screen')) {
    if (el.id === target) el.removeAttribute('hidden');
    else el.setAttribute('hidden', '');
  }

  const navClean = document.getElementById('nav-clean');
  const navRestore = document.getElementById('nav-restore');
  const navAbout = document.getElementById('nav-about');
  if (navClean) {
    if (hash === '#/files') navClean.setAttribute('aria-current', 'page');
    else navClean.removeAttribute('aria-current');
  }
  if (navRestore) {
    if (hash === '#/restore') navRestore.setAttribute('aria-current', 'page');
    else navRestore.removeAttribute('aria-current');
  }
  if (navAbout) {
    if (hash === '#/about') navAbout.setAttribute('aria-current', 'page');
    else navAbout.removeAttribute('aria-current');
  }

  if (target === 'screen-clean') {
    applyRouteStep(location.hash);
    refresh();
  }
  if (target === 'screen-restore') refreshRestore();
}

function route() {
  applyRoute();
}

function openAboutSection(id) {
  location.hash = '#/about';
  applyRoute();
  scrollToAboutSection(id);
}

// Export/review links share the synchronous route+scroll path so About is
// mounted before the scroll runs (no lazy-mount timing race).
setAboutOpener(openAboutSection);

function mount() {
  const app = document.getElementById('app');
  app.innerHTML =
    '<header class="app-header" data-testid="app-header">' +
    '<a id="app-name" data-testid="app-name" href="#/">' +
    '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"><path fill="currentColor" d="' +
    SHIELD_PATH +
    '"/></svg>' +
    'Simple PII' +
    '</a>' +
    '<button id="nav-menu" data-testid="nav-menu" type="button" class="btn btn-quiet btn-icon" aria-label="Menu" aria-expanded="false" aria-controls="main-nav">' +
    '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>' +
    '</button>' +
    '<nav id="main-nav">' +
    '<a id="nav-clean" data-testid="nav-clean" href="#/">Your files</a>' +
    '<a id="nav-restore" data-testid="nav-restore" href="#/restore">Put values back</a>' +
    '<a id="nav-about" data-testid="nav-about" href="#/about">About and safety</a>' +
    '</nav>' +
    '<button id="privacy-badge" data-testid="privacy-badge" type="button" class="btn btn-quiet btn-icon" aria-label="Works offline. Nothing leaves this tab.">' +
    '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24"><path fill="currentColor" d="' +
    SHIELD_PATH +
    '"/></svg>' +
    '<span>Works offline. Nothing leaves this tab.</span>' +
    '</button>' +
    '<button id="settings-open" data-testid="settings-open" type="button" class="btn btn-quiet btn-icon" aria-label="Settings" title="Settings">' +
    GEAR_SVG +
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

  const header = document.querySelector('.app-header');
  const navMenu = document.getElementById('nav-menu');
  const closeNavMenu = () => {
    if (!header || !navMenu) return;
    header.classList.remove('nav-open');
    navMenu.setAttribute('aria-expanded', 'false');
  };
  if (navMenu) {
    navMenu.addEventListener('click', (event) => {
      event.stopPropagation();
      const open = !header.classList.contains('nav-open');
      header.classList.toggle('nav-open', open);
      navMenu.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    for (const link of document.querySelectorAll('#main-nav a')) {
      link.addEventListener('click', closeNavMenu);
    }
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && header.classList.contains('nav-open')) {
        closeNavMenu();
        navMenu.focus();
      }
    });
    document.addEventListener('click', (event) => {
      if (header.classList.contains('nav-open') && !header.contains(event.target)) closeNavMenu();
    });
    window.addEventListener('resize', () => {
      if (window.innerWidth > 759) closeNavMenu();
    });
  }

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

  onRoute(applyRoute);
  route();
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
        refreshRestore();
        if (location.hash !== '#/files') navigate('#/files');
        else refresh();
        return describeControlSurface(r.entry);
      }
      return { error: r.error || { code: 'CANCELLED' } };
    });
  },
  loadSample(key) {
    return loadSampleStore(key).then((r) => {
      if (r.entry) {
        refreshRestore();
        if (location.hash !== '#/files') navigate('#/files');
        else refresh();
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
  async undo() {
    await undoLastChange();
    refresh();
    return true;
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
    const omit = (entry.columns || [])
      .filter((c) => c.mode === 'OMIT' && typeof c.index === 'number')
      .map((c) => c.index);
    const text = renderDataset(ds, entry.detections, state.treatments, R, omit);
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

window.__pii.ready = true;
