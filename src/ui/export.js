// Export step: summary of what will change, what stays, the before-you-share
// box, the work reminder, the cleaned-file and report actions, and the toast.
import { h, clear, trapFocusTab, fmt } from './dom.js';
import { navigate } from './router.js';
import {
  R,
  state,
  exportCleaned,
  buildReportFor,
  NOW,
  markRestoreKeySaved,
  cleanedFileSources,
  JOIN_NOTE,
  keyCoverageText,
  savedPanelReminder,
  saveKeyNameForFiles,
  tabFileEntries,
  ENCODING_LABEL,
  kindLabel,
  shapeText,
  fileSizeText,
  setDelimiter,
  setHeaderOverride,
  activeEntry,
  selectSource,
  placeholderReminder,
  saveKeyNameFor,
  selectType,
} from './store.js';
import { withUpdate } from './update.js';
import { isOptionalNo } from './needs.js';
import { encryptKey } from '../engine/keyfile.js';
import {
  canExport,
  summarize,
  reportName,
  reportMarkdown,
  cleanName,
} from '../engine/report.js';
import { mimeFor, downloadBytes } from './download.js';
import { treatmentOf } from '../engine/treat.js';
import { tableShape } from '../engine/scan.js';
import { mountToast, showToast, hideToast } from './toast.js';

export { mimeFor, downloadBytes };
export { mountToast, showToast, hideToast };

export async function copyText(text) {
  let copied = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {
    copied = false;
  }
  if (!copied) {
    const area = h('textarea', {
      style: { position: 'fixed', top: '-1000px', left: '-1000px', opacity: '0' },
    });
    area.value = text;
    document.body.appendChild(area);
    area.focus();
    area.select();
    try {
      document.execCommand('copy');
    } catch {
      /* clipboard unavailable: lastCopied still records the text */
    }
    area.remove();
  }
  window.__pii.lastCopied = text;
}

async function withGate(entry, fn) {
  try {
    await fn();
  } catch (err) {
    if (err && err.code === 'EXPORT_BLOCKED') {
      const n = canExport(entry.detections, R).mustDecide || 0;
      showToast('Decide on ' + n + ' item' + (n === 1 ? '' : 's') + ' first');
    } else {
      showToast("Sorry, that didn't work.");
    }
  }
}

let copyToastShown = false;

let keptDialog = null;
let keptRefs = null;
let keptKeyHandler = null;
let keptOpener = null;
let keptAction = null;
let keptEntryRef = null;
let keptRun = null;

function isKeptDetection(d) {
  if (isOptionalNo(d)) return false;
  return (
    d.status === 'ignored' ||
    (d.status === 'applied' && treatmentOf(d.type, state.treatments, R) === 'keep')
  );
}

function keptRiskCount(entry) {
  let count = 0;
  for (const d of entry.detections || []) {
    if (isOptionalNo(d)) continue;
    if (
      d.status === 'ignored' ||
      (d.status === 'applied' && treatmentOf(d.type, state.treatments, R) === 'keep')
    ) {
      count += 1;
    }
  }
  return count;
}

function keptByType(entry) {
  const byType = new Map();
  for (const d of entry.detections || []) {
    if (isOptionalNo(d)) continue;
    if (!isKeptDetection(d)) continue;
    let item = byType.get(d.type);
    if (!item) {
      item = [];
      byType.set(d.type, item);
    }
    item.push(d.value);
  }
  const out = [];
  const add = (cat) => {
    const values = byType.get(cat.type);
    if (!values || !values.length) return;
    out.push({
      type: cat.type,
      label: cat.label,
      count: values.length,
      values,
    });
  };
  for (const cat of R.catalog) if (cat.prefix != null) add(cat);
  for (const cat of R.catalog) if (cat.prefix == null) add(cat);
  return out;
}

function uncheckedColumns(entry) {
  const kind = entry.ds && entry.ds.kind;
  if (kind !== 'csv' && kind !== 'tsv' && kind !== 'json' && kind !== 'jsonl') return [];
  const table = kind === 'csv' || kind === 'tsv';
  const count = table ? tableShape(entry.ds).rows.length : entry.ds.records || 0;
  const unit = table ? 'rows' : 'records';
  return (entry.columns || [])
    .filter((c) => c.mode === 'SKIP')
    .map((c) => ({
      key: c.index != null ? c.index : c.path,
      name: c.name,
      count,
      unit,
    }));
}

let menuOpen = false;
let menuOpener = null;
let detailsOpen = false;
let docListenersInstalled = false;
let keptListOpen = false;
let currentBarRefresh = null;
let currentPlace = null;
const narrowQuery =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(max-width: 759.98px)')
    : null;
let narrowListenerAttached = false;
function attachNarrowListener() {
  if (!narrowQuery || narrowListenerAttached) return;
  narrowListenerAttached = true;
  narrowQuery.addEventListener('change', () => {
    if (typeof currentBarRefresh === 'function') currentBarRefresh();
    else if (typeof currentPlace === 'function') currentPlace();
  });
}

function positionMenu() {
  const menu = document.getElementById('file-menu');
  const switcher = document.getElementById('file-switcher');
  if (!menu || !switcher) return;
  menu.hidden = !menuOpen;
  switcher.setAttribute('aria-expanded', String(menuOpen));
}

function closeMenu({ focusSwitcher = false } = {}) {
  if (!menuOpen) return;
  menuOpen = false;
  positionMenu();
  if (focusSwitcher) {
    const target =
      menuOpener && menuOpener.isConnected
        ? menuOpener
        : document.getElementById('file-switcher');
    if (target && typeof target.focus === 'function') target.focus();
  }
}

function closeKeptList({ focusSummary = false } = {}) {
  if (!keptListOpen) return;
  keptListOpen = false;
  const list = document.getElementById('kept-list');
  const summary = document.getElementById('kept-summary');
  if (list) list.hidden = true;
  if (summary) {
    summary.setAttribute('aria-expanded', 'false');
    if (focusSummary) summary.focus();
  }
}

function keptTypeCounts(entry) {
  const counts = new Map();
  for (const d of entry.detections || []) {
    if (isOptionalNo(d)) continue;
    const kept =
      d.status === 'ignored' ||
      (d.status === 'applied' && treatmentOf(d.type, state.treatments, R) === 'keep');
    if (kept) counts.set(d.type, (counts.get(d.type) || 0) + 1);
  }
  const out = [];
  for (const cat of R.catalog) {
    const count = counts.get(cat.type);
    if (count) {
      out.push({ type: cat.type, label: cat.label, count });
      counts.delete(cat.type);
    }
  }
  for (const [type, count] of counts) {
    const cat = R.byType.get(type);
    out.push({ type, label: (cat && cat.label) || type, count });
  }
  return out;
}

function installDocListeners() {
  if (docListenersInstalled) return;
  docListenersInstalled = true;
  document.addEventListener('keydown', (event) => {
    if (menuOpen && event.key === 'Tab') {
      const menu = document.getElementById('file-menu');
      if (menu) trapFocusTab(menu, event);
      return;
    }
    if (event.key === 'Escape' && menuOpen) {
      event.preventDefault();
      closeMenu({ focusSwitcher: true });
      return;
    }
    if (event.key === 'Escape' && keptListOpen) {
      event.preventDefault();
      closeKeptList({ focusSummary: true });
    }
  });
  document.addEventListener('pointerdown', (event) => {
    const target = event.target;
    if (keptListOpen) {
      if (
        !(target instanceof Element) ||
        (!target.closest('#kept-list') && !target.closest('#kept-summary'))
      ) {
        closeKeptList();
      }
    }
    if (!menuOpen) return;
    if (target instanceof Element) {
      if (target.closest('#file-menu') || target.closest('#file-switcher')) return;
    }
    closeMenu();
  });
}

function ensureKeptDialog() {
  if (keptDialog) return;
  const title = h('h2', {
    id: 'kept-confirm-title',
    'data-testid': 'kept-confirm-title',
  });
  const sub = h('p', {
    class: 'kept-confirm-sub',
    text: 'These go to the AI exactly as they are in your file.',
  });
  const list = h('ul', {
    id: 'kept-confirm-list',
    'data-testid': 'kept-confirm-list',
    class: 'kept-confirm-list',
  });
  const go = h('button', {
    id: 'kept-confirm-go',
    'data-testid': 'kept-confirm-go',
    type: 'button',
    class: 'btn btn-primary',
  });
  const review = h(
    'button',
    {
      id: 'kept-confirm-review',
      'data-testid': 'kept-confirm-review',
      type: 'button',
      class: 'btn btn-secondary',
      text: 'Review kept details',
    },
    []
  );
  const cancel = h(
    'button',
    {
      id: 'kept-confirm-cancel',
      'data-testid': 'kept-confirm-cancel',
      type: 'button',
      class: 'btn btn-quiet',
      text: 'Cancel',
    },
    []
  );
  const dialog = h(
    'div',
    {
      id: 'kept-confirm',
      'data-testid': 'kept-confirm',
      class: 'overlay',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'kept-confirm-title',
      hidden: true,
    },
    [h('div', { class: 'dialog' }, [title, sub, list, h('div', { class: 'dialog-actions' }, [go, review, cancel])])]
  );
  document.body.appendChild(dialog);
  keptDialog = dialog;
  keptRefs = { title, list, go, review, cancel };
  cancel.addEventListener('click', () => closeKeptConfirm());
  dialog.addEventListener('click', (event) => {
    if (event.target === keptDialog) closeKeptConfirm();
  });
  review.addEventListener('click', () => {
    const entry = keptEntryRef;
    keptListOpen = false;
    closeKeptConfirm();
    if (!entry) return;
    const kept = keptByType(entry);
    if (kept.length === 1) {
      selectType(kept[0].type);
      if (typeof currentBarRefresh === 'function') currentBarRefresh();
    } else if (kept.length > 1) {
      keptListOpen = true;
      const listEl = document.getElementById('kept-list');
      if (listEl) listEl.hidden = false;
      const summaryEl = document.getElementById('kept-summary');
      if (summaryEl) summaryEl.setAttribute('aria-expanded', 'true');
    }
  });
  go.addEventListener('click', () => {
    const entry = keptEntryRef;
    if (!entry) return;
    const gate = canExport(entry.detections, R);
    if (!gate.ok) {
      closeKeptConfirm();
      showToast(
        'Decide on ' + gate.mustDecide + ' item' + (gate.mustDecide === 1 ? '' : 's') + ' first'
      );
      return;
    }
    const run = keptRun;
    closeKeptConfirm();
    if (typeof run === 'function') withGate(entry, () => run());
  });
}

function fillKeptDialog(entry, action) {
  const act = action == null ? keptAction : action;
  const k = keptRiskCount(entry);
  const kept = keptByType(entry);
  const unchecked = uncheckedColumns(entry);
  const c = unchecked.length;
  let title;
  if (k > 0 && c > 0) {
    title =
      'Send ' +
      fmt(k) +
      ' ' +
      (k === 1 ? 'detail' : 'details') +
      ' and ' +
      fmt(c) +
      ' ' +
      (c === 1 ? 'unchecked column' : 'unchecked columns') +
      ' as written?';
  } else if (c > 0) {
    title =
      'Send ' +
      fmt(c) +
      ' ' +
      (c === 1 ? 'unchecked column' : 'unchecked columns') +
      ' as written?';
  } else {
    title =
      'Send ' + fmt(k) + ' ' + (k === 1 ? 'detail' : 'details') + ' as written?';
  }
  keptRefs.title.textContent = title;
  clear(keptRefs.list);
  for (const item of kept) {
    const typeSpan = h('span', {
      class: 'kept-confirm-type',
      text: item.label + ' (' + fmt(item.count) + ')',
    });
    let valuesText = ' ' + item.values.slice(0, 3).join(', ');
    if (item.count > 3) valuesText += ' and ' + fmt(item.count - 3) + ' more';
    const valuesSpan = h('span', {
      class: 'kept-confirm-values',
      text: valuesText,
    });
    keptRefs.list.appendChild(
      h(
        'li',
        {
          'data-testid': 'kept-confirm-item',
          'data-type': item.type,
          class: 'kept-confirm-item',
        },
        [typeSpan, valuesSpan]
      )
    );
  }
  const isField = entry.ds && (entry.ds.kind === 'json' || entry.ds.kind === 'jsonl');
  for (const col of unchecked) {
    const typeSpan = h('span', {
      class: 'kept-confirm-type',
      text: col.name + (isField ? ' field' : ' column'),
    });
    const valuesSpan = h('span', {
      class: 'kept-confirm-values',
      text: ' (' + fmt(col.count) + ' ' + col.unit + ', not checked)',
    });
    keptRefs.list.appendChild(
      h(
        'li',
        {
          'data-testid': 'kept-confirm-item',
          'data-kind': 'column',
          'data-col': String(col.key),
          class: 'kept-confirm-item',
        },
        [typeSpan, valuesSpan]
      )
    );
  }
  keptRefs.review.hidden = kept.length === 0;
  keptRefs.go.textContent = act === 'download' ? 'Download anyway' : 'Copy anyway';
}

function closeKeptConfirm({ focusBack = true } = {}) {
  if (!keptDialog) return;
  const action = keptAction;
  const opener = keptOpener;
  keptDialog.hidden = true;
  if (keptKeyHandler) {
    document.removeEventListener('keydown', keptKeyHandler, true);
    keptKeyHandler = null;
  }
  keptEntryRef = null;
  keptRun = null;
  keptAction = null;
  if (focusBack) {
    const fallback = document.getElementById(
      action === 'copy' ? 'copy-clean' : 'download-clean'
    );
    const target = opener && opener.isConnected ? opener : fallback;
    if (target && typeof target.focus === 'function') target.focus();
  }
}

function openKeptConfirm(entry, action, opener, run) {
  ensureKeptDialog();
  keptEntryRef = entry;
  keptAction = action;
  keptOpener = opener;
  keptRun = run;
  fillKeptDialog(entry, action);
  hideToast();
  keptDialog.hidden = false;
  keptKeyHandler = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeKeptConfirm();
    } else if (event.key === 'Tab') {
      trapFocusTab(keptDialog, event);
    }
  };
  document.addEventListener('keydown', keptKeyHandler, true);
  keptRefs.cancel.focus();
}

const DELIMITER_OPTIONS = [
  ['Comma', ','],
  ['Semicolon', ';'],
  ['Tab', '\t'],
  ['Pipe', '|'],
];

export function renderActionBar(
  entry,
  { onDownloaded, onSelectFile, onRemoveFile, onAddAnother, refresh, done = false } = {}
) {
  const gate = canExport(entry.detections, R);
  const summary = summarize(entry.detections, state.treatments, R);
  const n = gate.mustDecide;
  keptListOpen = false;
  if (typeof refresh === 'function') currentBarRefresh = refresh;
  installDocListeners();

  // ----- File switcher + menu -----
  const metaText = shapeText(entry.ds, entry);
  const switcherName = h('span', {
    id: 'file-switcher-name',
    class: 'file-switcher-name',
    'data-testid': 'file-switcher-name',
    title: entry.ds.name,
    text: entry.ds.name,
  });
  const switcherMeta = h('span', {
    id: 'file-switcher-meta',
    class: 'file-switcher-meta',
    'data-testid': 'file-switcher-meta',
    title: metaText,
    text: metaText,
  });
  const chevron = h('span', { class: 'file-switcher-chevron', 'aria-hidden': 'true', text: '\u25be' });
  const switcher = h(
    'button',
    {
      id: 'file-switcher',
      'data-testid': 'file-switcher',
      type: 'button',
      class: 'btn file-switcher',
      title: entry.ds.name,
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
      'aria-controls': 'file-menu',
      onclick: () => {
        if (!menuOpen) menuOpener = document.activeElement;
        menuOpen = !menuOpen;
        positionMenu();
        if (menuOpen) {
          const first = document.querySelector('#file-menu .file-item') || document.getElementById('add-another');
          if (first) first.focus();
        } else {
          switcher.focus();
        }
      },
    },
    [switcherName, switcherMeta, chevron]
  );

  const menuList = h('ul', {});
  for (const item of state.datasets) {
    const ds = item.ds;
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
          menuOpen = false;
          if (onRemoveFile) onRemoveFile(ds.id);
        },
      },
      []
    );
    const li = h(
      'li',
      {
        class: 'file-item',
        'data-testid': 'file-item',
        'data-id': ds.id,
        role: 'button',
        tabindex: '0',
        'aria-current': ds.id === state.activeId ? 'true' : 'false',
        onclick: () => {
          menuOpen = false;
          if (onSelectFile) onSelectFile(ds.id);
        },
        onkeydown: (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            menuOpen = false;
            if (onSelectFile) onSelectFile(ds.id);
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
    menuList.appendChild(li);
  }
  const addAnother = h(
    'button',
    {
      id: 'add-another',
      'data-testid': 'add-another',
      type: 'button',
      class: 'btn btn-quiet',
      onclick: () => {
        menuOpen = false;
        navigate('#/');
      },
    },
    ['Add another file']
  );
  const menu = h(
    'div',
    {
      id: 'file-menu',
      'data-testid': 'file-menu',
      class: 'file-menu',
      role: 'menu',
      hidden: !menuOpen,
    },
    [menuList, addAnother]
  );
  const switcherWrap = h('div', { class: 'file-switcher-wrap' }, [switcher, menu]);

  // ----- File details -----
  const detailsBody = h('div', { class: 'file-details-body' }, [
    h('span', {
      id: 'file-kind',
      'data-testid': 'file-kind',
      class: 'kind-badge',
      text: kindLabel(entry.ds.kind),
    }),
    h('span', {
      id: 'file-encoding',
      'data-testid': 'file-encoding',
      text: ENCODING_LABEL[entry.ds.encoding] || entry.ds.encoding || '',
    }),
  ]);
  if (entry.ds.kind === 'csv' || entry.ds.kind === 'tsv') {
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
          if (currentBarRefresh) currentBarRefresh();
        },
      },
      DELIMITER_OPTIONS.map(([label, value]) => h('option', { value, text: label }))
    );
    select.value = entry.ds.delimiter;

    const checkbox = h('input', {
      type: 'checkbox',
      id: 'header-toggle',
      'data-testid': 'header-toggle',
      checked: Boolean(entry.ds.header),
      onchange: async (e) => {
        const checked = e.target.checked;
        await withUpdate(entry.ds.name, ({ onProgress }) =>
          setHeaderOverride(entry, checked, { onProgress })
        );
        if (currentBarRefresh) currentBarRefresh();
      },
    });
    detailsBody.appendChild(select);
    detailsBody.appendChild(
      h('label', { for: 'header-toggle' }, [checkbox, 'First row is a header'])
    );
  }
  const fileDetails = h(
    'details',
    { id: 'file-details', 'data-testid': 'file-details', class: 'file-details' },
    [h('summary', { text: 'File details' }), detailsBody]
  );
  fileDetails.open = detailsOpen;
  fileDetails.addEventListener('toggle', () => {
    detailsOpen = fileDetails.open;
  });
  menu.appendChild(fileDetails);

  // ----- View switch -----
  const isDoc =
    entry.ds.kind === 'text' || entry.ds.kind === 'json' || entry.ds.kind === 'jsonl';
  const viewButton = (id, testId, label, view) =>
    h(
      'button',
      {
        id,
        'data-testid': testId,
        type: 'button',
        'aria-pressed': state.view === view ? 'true' : 'false',
        onclick: () => {
          state.view = view;
          if (currentBarRefresh) currentBarRefresh();
          const el = document.querySelector('[data-testid="' + testId + '"]');
          if (el) el.focus();
        },
      },
      [label]
    );
  const viewSwitch = h(
    'div',
    {
      id: 'view-switch',
      'data-testid': 'view-switch',
      class: 'seg view-switch',
      role: 'group',
      'aria-label': 'Show',
      onkeydown: (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const buttons = Array.from(e.currentTarget.querySelectorAll('button'));
        const idx = buttons.indexOf(document.activeElement);
        if (idx < 0) return;
        e.preventDefault();
        const step = e.key === 'ArrowRight' ? 1 : -1;
        buttons[(idx + step + buttons.length) % buttons.length].click();
      },
    },
    [
      viewButton('view-clean', 'view-clean', 'Cleaned', 'clean'),
      viewButton('view-original', 'view-original', 'Original', 'original'),
      isDoc ? viewButton('view-split', 'view-split', 'Side by side', 'split') : null,
    ]
  );

  // ----- Status + actions -----
  const downloadClean = h(
    'button',
    {
      id: 'download-clean',
      'data-testid': 'download-clean',
      type: 'button',
      class: 'btn btn-primary',
      disabled: !gate.ok,
    },
    ['Download cleaned file']
  );
  const copyClean = h(
    'button',
    {
      id: 'copy-clean',
      'data-testid': 'copy-clean',
      type: 'button',
      class: 'btn btn-secondary',
      disabled: !gate.ok,
    },
    ['Copy text']
  );

  const statusLine = h('div', {
    id: 'status-line',
    'data-testid': 'status-line',
    class: 'action-bar-status',
  });

  if (n > 0) {
    statusLine.appendChild(
      h('span', {
        id: 'status-blocked',
        'data-testid': 'status-blocked',
        text:
          n +
          ' item' +
          (n === 1 ? '' : 's') +
          ' ' +
          (n === 1 ? 'needs' : 'need') +
          ' you before you download',
      })
    );
    statusLine.appendChild(
      h(
        'button',
        {
          id: 'go-to-decision',
          'data-testid': 'go-to-decision',
          type: 'button',
          class: 'btn btn-quiet',
          onclick: () => {
            if (state.typeFilter) {
              const visible = new Set();
              for (const d of entry.detections || []) {
                if (d.type === state.typeFilter && typeof d.row === 'number') visible.add(d.row);
              }
              if (state.filterChanged && entry.changedRows) {
                for (const row of Array.from(visible)) {
                  if (!entry.changedRows.has(row)) visible.delete(row);
                }
              }
              const target = (entry.detections || []).find(
                (d) =>
                  d.status === 'pending' &&
                  R.byType.get(d.type) &&
                  R.byType.get(d.type).restricted === true
              );
              if (target && !(typeof target.row === 'number' && visible.has(target.row))) {
                state.typeFilter = null;
                state.page = 1;
                if (typeof refresh === 'function') refresh();
                else if (typeof currentBarRefresh === 'function') currentBarRefresh();
              }
            }
            const card = document.querySelector('[data-testid="needs-you"]');
            if (card) card.focus();
          },
        },
        ['Go to it']
      )
    );
    downloadClean.setAttribute('aria-describedby', 'status-blocked');
  } else {
    statusLine.appendChild(
      h('span', {
        id: 'status-ready',
        'data-testid': 'status-ready',
        text: 'Ready. ' + String(summary.changed) + ' details changed.',
      })
    );
    const unchecked = uncheckedColumns(entry);
    const k = keptRiskCount(entry);
    if (k > 0 || unchecked.length > 0) {
      const keptEntries = keptTypeCounts(entry);
      const toggleKeptList = () => {
        keptListOpen = !keptListOpen;
        const list = document.getElementById('kept-list');
        if (list) list.hidden = !keptListOpen;
        const btn = document.getElementById('kept-summary');
        if (btn) btn.setAttribute('aria-expanded', String(keptListOpen));
      };
      const parts = [];
      if (k > 0) parts.push(fmt(k) + ' kept as written');
      if (unchecked.length > 0) {
        parts.push(
          fmt(unchecked.length) + ' ' + (unchecked.length === 1 ? 'column' : 'columns') + ' not checked'
        );
      }
      const keptText = parts.join(', ');
      if (keptEntries.length >= 1) {
        const keptSummaryAttrs = {
          id: 'kept-summary',
          'data-testid': 'kept-summary',
          type: 'button',
          class: 'btn btn-quiet kept-summary',
          text: keptText,
          onclick: () => {
            if (keptEntries.length === 1) {
              selectType(keptEntries[0].type);
              if (typeof currentBarRefresh === 'function') currentBarRefresh();
            } else {
              toggleKeptList();
            }
          },
        };
        if (keptEntries.length > 1) {
          keptSummaryAttrs['aria-haspopup'] = 'menu';
          keptSummaryAttrs['aria-expanded'] = 'false';
          keptSummaryAttrs['aria-controls'] = 'kept-list';
        }
        statusLine.appendChild(h('button', keptSummaryAttrs));
      } else {
        statusLine.appendChild(
          h('span', {
            id: 'kept-summary',
            'data-testid': 'kept-summary',
            class: 'kept-summary',
            text: keptText,
          })
        );
      }
      if (keptEntries.length > 1) {
        statusLine.appendChild(
          h(
            'div',
            {
              id: 'kept-list',
              'data-testid': 'kept-list',
              class: 'kept-list',
              role: 'menu',
              hidden: true,
            },
            keptEntries.map((keptEntry) =>
              h('button', {
                type: 'button',
                class: 'btn btn-quiet kept-list-item',
                'data-testid': 'kept-list-item',
                'data-type': keptEntry.type,
                role: 'menuitem',
                text: keptEntry.label + ' (' + fmt(keptEntry.count) + ')',
                onclick: () => {
                  closeKeptList();
                  selectType(keptEntry.type);
                  if (typeof currentBarRefresh === 'function') currentBarRefresh();
                },
              })
            )
          )
        );
      }
    }
  }

  async function runDownload() {
    const out = await exportCleaned();
    downloadBytes(out.name, out.bytes, mimeFor(entry.ds.kind));
    if (onDownloaded) {
      hideToast();
      onDownloaded(entry);
    } else {
      showToast('Downloaded ' + out.name);
    }
  }

  async function runCopy() {
    const toastEl = document.getElementById('toast');
    if (toastEl) {
      clear(toastEl);
      toastEl.hidden = true;
      hideToast();
    }
    const out = await exportCleaned();
    await copyText(out.text);
    const kept = keptRiskCount(entry);
    const rem = copyToastShown ? null : placeholderReminder(entry);
    copyToastShown = true;
    const detail = kept > 0 ? kept + ' details are kept as written.' : rem ? rem.sentence : null;
    showToast('Cleaned text copied. Paste it into your AI tool.', detail ? { detail } : {});
  }

  function attemptExport(action, opener) {
    return withGate(entry, async () => {
      const gateNow = canExport(entry.detections, R);
      if (!gateNow.ok) {
        showToast(
          'Decide on ' +
            gateNow.mustDecide +
            ' item' +
            (gateNow.mustDecide === 1 ? '' : 's') +
            ' first'
        );
        return;
      }
      const kept = keptRiskCount(entry);
      if (kept > 0 || uncheckedColumns(entry).length > 0) {
        openKeptConfirm(entry, action, opener, action === 'download' ? runDownload : runCopy);
        return;
      }
      await (action === 'download' ? runDownload() : runCopy());
    });
  }

  downloadClean.addEventListener('click', (event) =>
    attemptExport('download', event.currentTarget)
  );

  copyClean.addEventListener('click', (event) => attemptExport('copy', event.currentTarget));

  const actionControls = h(
    'div',
    {
      id: 'action-controls',
      'data-testid': 'action-controls',
      class: 'action-controls ' + (gate.ok ? 'is-ready' : 'is-blocked'),
    },
    [statusLine, copyClean, downloadClean]
  );
  const addFile = h(
    'a',
    {
      id: 'add-file',
      'data-testid': 'add-file',
      class: 'btn btn-secondary add-file',
      href: '#/',
      'aria-label': 'Add a file',
    },
    [
      (() => {
        const NS = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('width', '16');
        svg.setAttribute('height', '16');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '1.75');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('aria-hidden', 'true');
        const path = document.createElementNS(NS, 'path');
        path.setAttribute('d', 'M12 5v14M5 12h14');
        svg.appendChild(path);
        return svg;
      })(),
      h('span', { class: 'add-file-text', text: 'Add a file' }),
    ]
  );

  const actionBar = h(
    'div',
    {
      id: 'action-bar',
      'data-testid': 'action-bar',
      class: 'action-bar',
    },
    [switcherWrap, addFile, viewSwitch]
  );
  const mobileBar = h('div', {
    id: 'mobile-bar',
    'data-testid': 'mobile-bar',
    class: 'mobile-bar',
  });
  mobileBar.hidden = Boolean(done);
  const place = () => {
    if (narrowQuery && narrowQuery.matches) mobileBar.appendChild(actionControls);
    else actionBar.appendChild(actionControls);
  };
  place();
  currentPlace = place;
  attachNarrowListener();
  const fragment = document.createDocumentFragment();
  fragment.appendChild(actionBar);
  fragment.appendChild(mobileBar);
  return fragment;
}

let aboutOpener = null;

export function setAboutOpener(fn) {
  aboutOpener = typeof fn === 'function' ? fn : null;
}

export function openAboutSection(id) {
  if (aboutOpener) {
    aboutOpener(id);
    return;
  }
  location.hash = '#/about';
  const apply = () => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ block: 'start' });
    const heading = el.querySelector('h2');
    if (heading) heading.focus({ preventScroll: true });
  };
  apply();
  requestAnimationFrame(() => requestAnimationFrame(apply));
}

export function renderDonePanel(entry, { onBack } = {}) {
  const summary = summarize(entry.detections, state.treatments, R);
  const changed = summary.changed || 0;
  const left = summary.leftForReview || 0;
  const kept = summary.keptByYou || 0;
  let summaryText =
    changed +
    ' personal ' +
    (changed === 1 ? 'detail was' : 'details were') +
    ' changed';
  let leftText = null;
  if (left > 0) {
    leftText = ' and ' + left + (left === 1 ? ' was left as it was' : ' were left as they were');
  }
  const suffixText =
    ". It's in your Downloads folder, ready to give to your AI tool.";
  summaryText += (leftText || '') +
    (kept > 0 ? ' and ' + kept + (kept === 1 ? ' was kept by you' : ' were kept by you') : '') +
    suffixText;

  const reminder = savedPanelReminder(entry);
  const fileCount = cleanedFileSources().length;
  const joinNote =
    fileCount >= 2
      ? h('p', {
          id: 'join-note',
          'data-testid': 'join-note',
          class: 'done-join-note',
          text: JOIN_NOTE,
        })
      : null;

  const back = h(
    'button',
    {
      id: 'done-back',
      'data-testid': 'done-back',
      type: 'button',
      class: 'btn btn-secondary',
      onclick: () => {
        if (onBack) onBack();
      },
    },
    ['Back to file']
  );

  const status = h('span', {
    id: 'done-status',
    'data-testid': 'done-status',
    class: 'done-status',
  });
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.4');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', 'M5 12l5 5 9-10');
  svg.appendChild(path);
  status.appendChild(svg);
  status.appendChild(h('span', { text: 'Downloaded' }));

  const skipsLink = h(
    'a',
    {
      id: 'done-skips-link',
      'data-testid': 'done-skips-link',
      href: '#/about',
      onclick: (e) => {
        e.preventDefault();
        openAboutSection('not-checked');
      },
    },
    ['See everything it skips']
  );
  const teamLink = h(
    'a',
    {
      id: 'done-team-link',
      'data-testid': 'done-team-link',
      href: '#/about',
      onclick: (e) => {
        e.preventDefault();
        openAboutSection('work');
      },
    },
    ['What to ask your team']
  );

  const checkItem2 = h('li', {}, [
    "It doesn't look for health details, passport or driving licence numbers, or names written in all capitals. ",
    skipsLink,
  ]);
  const checkItem3 = h('li', {}, [
    "Using customer data at work? Make sure your company allows it with the AI tool you're using. ",
    teamLink,
  ]);

  const doneCheck = h(
    'section',
    {
      id: 'done-check',
      'data-testid': 'done-check',
      class: 'done-card',
    },
    [
      h('h2', { text: 'Before you paste it' }),
      h('ul', {}, [
        h('li', {
          text:
            "Skim the free-text columns once more. Simple PII lowers the risk; it can't promise it caught everything.",
        }),
        checkItem2,
        checkItem3,
      ]),
    ]
  );

  const keyCopy = h('div', { class: 'done-key-copy' }, [
    ...(joinNote ? [joinNote] : []),
    h('h2', { text: "Want the real names back in the AI's answer?" }),
    h('p', {}, [
      reminder ? reminder.sentence.split(reminder.token)[0] : '',
      reminder ? h('code', { text: reminder.token }) : null,
      reminder ? reminder.sentence.split(reminder.token)[1] : '',
      ' To use them tomorrow, save a restore key: a locked file that opens only with a passphrase you choose.',
    ]),
  ]);

  const saveKey = h(
    'button',
    {
      id: 'save-key-open',
      'data-testid': 'save-key-open',
      type: 'button',
      class: 'btn btn-primary',
      disabled: state.session.byToken.size === 0,
      onclick: () => openKeyDialog(entry.ds.name),
    },
    ['Save a restore key']
  );
  const doneRestore = h(
    'a',
    {
      id: 'done-restore',
      'data-testid': 'done-restore',
      class: 'btn btn-secondary',
      href: '#/restore',
      onclick: () => {
        selectSource('file:' + entry.ds.id);
        state.doneFor = null;
      },
    },
    ['Put values back now']
  );
  const doneKey = h(
    'section',
    {
      id: 'done-key',
      'data-testid': 'done-key',
      class: 'done-key-card',
      hidden: reminder === null,
    },
    [keyCopy, h('div', { class: 'done-key-actions' }, [saveKey, doneRestore])]
  );

  const reportMd = h(
    'button',
    {
      id: 'download-report-md',
      'data-testid': 'download-report-md',
      type: 'button',
      class: 'btn btn-secondary',
    },
    ['Download report']
  );
  const reportJson = h(
    'button',
    {
      id: 'download-report-json',
      'data-testid': 'download-report-json',
      type: 'button',
      class: 'btn btn-secondary',
    },
    ['JSON']
  );

  reportJson.addEventListener('click', () =>
    withGate(entry, async () => {
      const built = await buildReportFor(entry);
      const name = reportName(entry.ds.name, 'json');
      downloadBytes(
        name,
        new TextEncoder().encode(JSON.stringify(built.report, null, 2)),
        'application/json'
      );
      showToast('Downloaded ' + name);
    })
  );

  reportMd.addEventListener('click', () =>
    withGate(entry, async () => {
      const built = await buildReportFor(entry);
      const name = reportName(entry.ds.name, 'md');
      downloadBytes(
        name,
        new TextEncoder().encode(reportMarkdown(built.report)),
        'text/markdown'
      );
      showToast('Downloaded ' + name);
    })
  );

  return h(
    'section',
    {
      id: 'done-panel',
      'data-testid': 'done-panel',
      class: 'done-panel',
    },
    [
      h('div', { class: 'done-top' }, [back, status]),
      h('h1', {
        id: 'done-title',
        'data-testid': 'done-title',
        title: 'Saved ' + cleanName(entry.ds.name),
        text: 'Saved ' + cleanName(entry.ds.name),
      }),
      (() => {
        const p = h('p', {
          id: 'done-summary',
          'data-testid': 'done-summary',
        });
        p.appendChild(
          document.createTextNode(
            changed +
              ' personal ' +
              (changed === 1 ? 'detail was' : 'details were') +
              ' changed'
          )
        );
        if (leftText) p.appendChild(document.createTextNode(leftText));
        if (kept > 0) {
          p.appendChild(
            h('span', {
              class: 'done-summary-kept',
              'data-testid': 'done-summary-kept',
              text: ' and ' + kept + (kept === 1 ? ' was kept by you' : ' were kept by you'),
            })
          );
        }
        p.appendChild(document.createTextNode(suffixText));
        return p;
      })(),
      doneCheck,
      doneKey,
      h('div', { class: 'done-report-row' }, [
        h('span', { text: 'For your records:' }),
        reportMd,
        reportJson,
        h('span', { text: 'It lists what changed, never the values themselves.' }),
      ]),
    ]
  );
}

// ---------- Save restore key dialog ----------

let keyDialog = null;
let keyRefs = null;
let keyEscapeHandler = null;
let keyFileName = 'text.txt';
let keyOpener = null;

function buildKeyDialog() {
  const pass1 = h('input', {
    id: 'key-pass-1',
    'data-testid': 'key-pass-1',
    type: 'password',
    autocomplete: 'new-password',
    'aria-describedby': 'key-pass-1-hint',
  });
  const pass2 = h('input', {
    id: 'key-pass-2',
    'data-testid': 'key-pass-2',
    type: 'password',
    autocomplete: 'new-password',
  });
  const error = h('p', {
    id: 'key-error',
    'data-testid': 'key-error',
    role: 'alert',
    hidden: true,
  });
  const cancel = h(
    'button',
    { id: 'key-cancel', 'data-testid': 'key-cancel', type: 'button', class: 'btn btn-quiet', onclick: closeKeyDialog },
    ['Cancel']
  );
  const save = h(
    'button',
    { id: 'key-save', 'data-testid': 'key-save', type: 'button', class: 'btn btn-primary', disabled: true },
    ['Save key']
  );

  const coverage = h('p', {
    id: 'key-coverage',
    'data-testid': 'key-coverage',
    class: 'key-hint',
    hidden: true,
  });

  const dialog = h(
    'div',
    {
      id: 'key-dialog',
      'data-testid': 'key-dialog',
      class: 'overlay',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'key-title',
      hidden: true,
    },
    [
      h('div', { class: 'dialog' }, [
        h('h2', { id: 'key-title', text: 'Save a restore key' }),
        coverage,
        h('p', {
          class: 'key-hint key-sensitivity',
          text: 'A restore key holds the real values. Keep it as safe as the original file.',
        }),
        h('p', {
          class: 'key-hint',
          text: 'There is no way to recover a forgotten passphrase.',
        }),
        h('label', { for: 'key-pass-1', text: 'Passphrase' }),
        pass1,
        h('p', {
          id: 'key-pass-1-hint',
          'data-testid': 'key-pass-1-hint',
          class: 'key-hint',
          text: 'At least 12 characters.',
        }),
        h('label', { for: 'key-pass-2', text: 'Enter it again' }),
        pass2,
        error,
        h('div', { class: 'dialog-actions' }, [cancel, save]),
      ]),
    ]
  );

  const refs = { dialog, pass1, pass2, error, cancel, save, coverage };
  const validate = () => {
    const p1 = pass1.value;
    const p2 = pass2.value;
    let message = '';
    if (p1.length === 0) message = '';
    else if (p1.length < 12) message = 'Use at least 12 characters.';
    else if (p2.length > 0 && p1 !== p2) message = "The passphrases don't match.";
    error.textContent = message;
    error.hidden = message === '';
    save.disabled = !(p1.length >= 12 && p2 === p1);
  };
  pass1.addEventListener('input', validate);
  pass2.addEventListener('input', validate);

  save.addEventListener('click', async () => {
    const p1 = pass1.value;
    if (!(p1.length >= 12 && pass2.value === p1)) return;
    save.disabled = true;
    try {
      const text = await encryptKey(tabFileEntries(), p1, {
        iterations: 600000,
        now: NOW,
      });
      const keyName =
        cleanedFileSources().length >= 2
          ? saveKeyNameForFiles(cleanedFileSources().length)
          : saveKeyNameFor(keyFileName);
      downloadBytes(keyName, new TextEncoder().encode(text), 'application/json');
      markRestoreKeySaved();
      closeKeyDialog();
      showToast('Restore key saved.');
    } catch {
      save.disabled = false;
      showToast("Sorry, that didn't work.");
    }
  });

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) event.stopPropagation();
  });

  return refs;
}

export function openKeyDialog(fileName) {
  if (fileName) keyFileName = fileName;
  else {
    const active = activeEntry();
    keyFileName = (active && active.ds && active.ds.name) || 'text.txt';
  }
  hideToast();
  keyOpener = document.activeElement;
  if (!keyDialog) {
    keyRefs = buildKeyDialog();
    keyDialog = keyRefs.dialog;
    document.body.appendChild(keyDialog);
  }
  const cov = keyCoverageText();
  keyRefs.coverage.textContent = cov ? cov.text : '';
  keyRefs.coverage.hidden = !cov;
  keyRefs.pass1.value = '';
  keyRefs.pass2.value = '';
  keyRefs.error.textContent = '';
  keyRefs.error.hidden = true;
  keyRefs.save.disabled = true;
  keyDialog.hidden = false;
  keyRefs.pass1.focus();
  if (!keyEscapeHandler) {
    keyEscapeHandler = (event) => {
      if (event.key === 'Escape' && keyDialog && !keyDialog.hidden) {
        event.preventDefault();
        closeKeyDialog();
      } else if (event.key === 'Tab' && keyDialog && !keyDialog.hidden) {
        trapFocusTab(keyDialog, event);
      }
    };
    document.addEventListener('keydown', keyEscapeHandler, true);
  }
}

export function closeKeyDialog() {
  if (!keyDialog) return;
  keyDialog.hidden = true;
  keyRefs.pass1.value = '';
  keyRefs.pass2.value = '';
  const target =
    keyOpener && keyOpener.isConnected ? keyOpener : document.getElementById('save-key-open');
  if (target && target.isConnected && typeof target.focus === 'function') target.focus();
}
