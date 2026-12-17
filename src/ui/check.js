// "Check these" drawer: the uncertain findings the person must decide on.
// Required items (restricted card and bank details) come first, then optional
// ones; when nothing is required the panel offers the cleaned file itself.
import { h, clear } from './dom.js';
import {
  R,
  activeEntry,
  decideOn,
  pendingCount,
  mustDecideCount,
  exportCleaned,
} from './store.js';
import { fieldHeader } from '../engine/json.js';
import { openTermDialog } from './terms.js';
import { withUpdate } from './update.js';
import { downloadBytes, mimeFor } from './download.js';
import { hideToast } from './toast.js';

let panel = null;
let backdrop = null;
let listEl = null;
let keysEl = null;
let keyListener = null;
let lastRefresh = null;
let pendingFocusId = null;
let checkHandlers = {};

const CARD_BANK_TYPES = new Set([
  'CARD_NUMBER',
  'CARD_CVV',
  'CARD_EXPIRY',
  'GIFT_CARD',
  'BANK_ACCOUNT',
  'BANK_CODE',
  'IBAN',
]);

const CONFIDENCE_LABELS = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  manual: 'Your term',
};

export function setCheckHandlers(handlers) {
  checkHandlers = handlers || {};
}

function catalogEntry(type) {
  return R.byType.get(type) || null;
}

function typeLabel(type) {
  const entry = catalogEntry(type);
  return entry && entry.label ? entry.label : String(type);
}

function typeColor(type) {
  const entry = catalogEntry(type);
  return entry && entry.color ? entry.color : '#888888';
}

function isRestricted(type) {
  const entry = catalogEntry(type);
  return Boolean(entry && entry.restricted);
}

function idNumber(det) {
  const n = Number(String(det.id || '').replace(/^\D+/, ''));
  return Number.isFinite(n) ? n : 0;
}

function requiredItems(entry) {
  if (!entry) return [];
  return entry.detections
    .filter((d) => d.status === 'pending' && isRestricted(d.type))
    .slice()
    .sort((a, b) => idNumber(a) - idNumber(b));
}

function optionalItems(entry) {
  if (!entry) return [];
  return entry.detections
    .filter((d) => d.status === 'pending' && !isRestricted(d.type))
    .slice()
    .sort((a, b) => idNumber(a) - idNumber(b));
}

function pendingItems(entry) {
  return requiredItems(entry).concat(optionalItems(entry));
}

function columnName(entry, col) {
  const match = (entry.columns || []).find((c) => c.index === col);
  return match ? match.name : 'Column ' + (Number(col) + 1);
}

function whereText(entry, d) {
  const kind = entry.ds.kind;
  if (kind === 'csv' || kind === 'tsv') {
    return 'Row ' + d.row + ' \u00b7 ' + columnName(entry, d.col);
  }
  if (kind === 'json' || kind === 'jsonl') {
    return 'Record ' + d.row + ' \u00b7 ' + fieldHeader(d.col);
  }
  return 'Characters ' + d.start + '\u2013' + d.end;
}

function snippetText(value) {
  const text = String(value == null ? '' : value);
  return text.length > 200 ? text.slice(0, 200) + '\u2026' : text;
}

function itemsArray() {
  return Array.from(listEl.querySelectorAll('[data-testid="check-item"]'));
}

function focusItem(index) {
  const items = itemsArray();
  const target = items[Math.max(0, Math.min(items.length - 1, index))];
  if (target) {
    target.focus();
    return;
  }
  const empty = document.getElementById('check-empty');
  if (empty) empty.focus();
}

function refreshPanel() {
  if (typeof lastRefresh === 'function') lastRefresh();
  else syncCheck();
}

async function onItemKey(e) {
  const key = e.key;
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    e.preventDefault();
    const items = itemsArray();
    const index = items.indexOf(e.currentTarget);
    if (index < 0) return;
    focusItem(index + (key === 'ArrowDown' ? 1 : -1));
    return;
  }
  if (key === 'a' || key === 'A' || key === 'n' || key === 'N') {
    e.preventDefault();
    const entry = activeEntry();
    if (!entry) return;
    const item = e.currentTarget;
    if (item.dataset.busy === '1') return;
    const items = itemsArray();
    const index = items.indexOf(item);
    const id = item.getAttribute('data-id');
    const action = key === 'a' || key === 'A' ? 'apply' : 'ignore';
    item.dataset.busy = '1';
    const buttons = item.querySelectorAll(
      '[data-testid="check-apply"], [data-testid="check-ignore"]'
    );
    for (const btn of buttons) btn.disabled = true;
    try {
      await withUpdate(entry.ds.name, ({ onProgress }) =>
        decideOn(entry, id, action, { onProgress })
      );
    } finally {
      item.dataset.busy = '0';
      for (const btn of buttons) btn.disabled = false;
    }
    const remaining = pendingCount(entry);
    pendingFocusId = remaining > 0 ? Math.min(index, remaining - 1) : null;
    refreshPanel();
  }
}

function renderItem(entry, d) {
  const where = whereText(entry, d);
  const label = typeLabel(d.type);
  let article = null;
  const act = async (action) => {
    const detId = d.id;
    if (article && article.dataset.busy === '1') return;
    if (article) article.dataset.busy = '1';
    const buttons = article
      ? article.querySelectorAll(
          '[data-testid="check-apply"], [data-testid="check-ignore"]'
        )
      : [];
    for (const btn of buttons) btn.disabled = true;
    try {
      await withUpdate(entry.ds.name, ({ onProgress }) =>
        decideOn(entry, detId, action, { onProgress })
      );
    } finally {
      if (article) article.dataset.busy = '0';
      for (const btn of buttons) btn.disabled = false;
    }
    const remaining = pendingCount(entry);
    pendingFocusId = remaining > 0 ? 0 : null;
    refreshPanel();
  };
  article = h(
    'article',
    {
      class: 'check-item',
      'data-testid': 'check-item',
      'data-id': d.id,
      'data-type': d.type,
      'data-status': d.status,
      tabindex: '0',
      role: 'group',
      'aria-label': label + ', ' + where,
      onkeydown: onItemKey,
    },
    [
      h('span', { class: 'check-type', 'data-testid': 'check-type' }, [
        h('span', {
          class: 'check-dot',
          style: { 'background-color': typeColor(d.type) },
        }),
        label,
      ]),
      d.status === 'pending' && isRestricted(d.type)
        ? h('span', {
            class: 'check-required',
            'data-testid': 'check-required',
            text: 'Required',
          })
        : null,
      h('code', {
        class: 'check-snippet',
        'data-testid': 'check-snippet',
        text: snippetText(d.value),
      }),
      h('span', { class: 'check-where', 'data-testid': 'check-where', text: where }),
      h('span', {
        class: 'check-reason',
        'data-testid': 'check-reason',
        text:
          (CONFIDENCE_LABELS[d.confidence] || String(d.confidence || '')) +
          ' confidence \u00b7 ' +
          (d.label || ''),
      }),
      h('div', { class: 'check-actions' }, [
        h(
          'button',
          {
            class: 'check-apply',
            'data-testid': 'check-apply',
            type: 'button',
            onclick: () => act('apply'),
          },
          [CARD_BANK_TYPES.has(d.type) ? 'Remove it' : 'Change it']
        ),
        h(
          'button',
          {
            class: 'check-ignore',
            'data-testid': 'check-ignore',
            type: 'button',
            onclick: () => act('ignore'),
          },
          [CARD_BANK_TYPES.has(d.type) ? 'Not a card - keep' : 'Not sensitive']
        ),
      ]),
    ]
  );
  return article;
}

function onDoneDownload() {
  return (async () => {
    const entry = activeEntry();
    if (!entry) return;
    try {
      const out = await exportCleaned();
      downloadBytes(out.name, out.bytes, mimeFor(entry.ds.kind));
    } catch {
      /* the gate is already open; nothing to report */
    }
  })();
}

function onDoneExport() {
  closeCheck();
  if (checkHandlers && typeof checkHandlers.onExport === 'function') checkHandlers.onExport();
}

function renderDoneBlock() {
  return h(
    'div',
    { id: 'check-empty', 'data-testid': 'check-empty', class: 'check-done', tabindex: '0' },
    [
      h('p', {
        class: 'check-done-text',
        text: 'All decided. Your file is ready.',
      }),
      h(
        'button',
        {
          id: 'check-done-download',
          'data-testid': 'check-done-download',
          type: 'button',
          class: 'button-primary',
          onclick: onDoneDownload,
        },
        ['Download cleaned file']
      ),
      h(
        'button',
        {
          id: 'check-done-export',
          'data-testid': 'check-done-export',
          type: 'button',
          onclick: onDoneExport,
        },
        ['Go to Export']
      ),
    ]
  );
}

function renderItems() {
  if (!listEl) return;
  const entry = activeEntry();
  clear(listEl);
  if (!entry) return;
  const required = requiredItems(entry);
  const optional = optionalItems(entry);
  for (const d of required) listEl.appendChild(renderItem(entry, d));
  if (required.length === 0) listEl.appendChild(renderDoneBlock());
  for (const d of optional) listEl.appendChild(renderItem(entry, d));
}

function visibleFocusables() {
  if (!panel) return [];
  return Array.from(
    panel.querySelectorAll(
      'button:not([disabled]), [tabindex="0"], a[href], input:not([disabled]), select, textarea'
    )
  ).filter((el) => el.offsetParent !== null);
}

function trapTab(e) {
  const list = visibleFocusables();
  if (list.length === 0) return;
  const first = list[0];
  const last = list[list.length - 1];
  const active = document.activeElement;
  const inside = Boolean(active && panel.contains(active));
  if (e.shiftKey) {
    if (!inside || active === first) {
      e.preventDefault();
      last.focus();
    }
  } else if (!inside || active === last) {
    e.preventDefault();
    first.focus();
  }
}

function onPanelKey(e) {
  if (!isCheckOpen()) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    closeCheck();
    return;
  }
  if (e.key === 'Tab') trapTab(e);
}

function installKeyListener() {
  if (keyListener) return;
  keyListener = onPanelKey;
  document.addEventListener('keydown', keyListener, true);
}

function removeKeyListener() {
  if (!keyListener) return;
  document.removeEventListener('keydown', keyListener, true);
  keyListener = null;
}

export function mountCheckPanel() {
  if (panel) return;
  backdrop = h('div', { id: 'check-backdrop', 'data-testid': 'check-backdrop', hidden: true });
  backdrop.addEventListener('click', () => closeCheck());

  listEl = h('div', { id: 'check-list', 'data-testid': 'check-list' });
  keysEl = h('div', {
    id: 'check-keys',
    'data-testid': 'check-keys',
    class: 'check-keys',
    text: '\u2191 \u2193 move between items \u00b7 a change it \u00b7 n mark not sensitive \u00b7 Esc close',
  });
  panel = h(
    'div',
    {
      id: 'check-panel',
      'data-testid': 'check-panel',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'check-title',
      hidden: true,
    },
    [
      h('div', { class: 'check-head' }, [
        h('h2', { id: 'check-title', text: 'Check these' }),
        h(
          'button',
          {
            id: 'check-close',
            'data-testid': 'check-close',
            type: 'button',
            'aria-label': 'Close Check these',
            onclick: () => closeCheck(),
          },
          ['Close']
        ),
      ]),
      listEl,
      keysEl,
    ]
  );

  document.body.appendChild(backdrop);
  document.body.appendChild(panel);
}

export function isCheckOpen() {
  return Boolean(panel && !panel.hidden);
}

export function openCheck() {
  hideToast();
  if (!panel) return;
  panel.hidden = false;
  backdrop.hidden = false;
  renderItems();
  syncCheckCounts(activeEntry());
  installKeyListener();
  const first = listEl.querySelector('[data-testid="check-item"]');
  const target = first || document.getElementById('check-empty');
  if (target) target.focus();
}

export function closeCheck() {
  if (!panel) return;
  panel.hidden = true;
  backdrop.hidden = true;
  removeKeyListener();
  const openBtn = document.getElementById('check-open');
  if (openBtn && openBtn.isConnected) openBtn.focus();
}

export function syncCheck() {
  if (!panel || panel.hidden) return;
  renderItems();
  syncCheckCounts(activeEntry());
  let target = null;
  if (pendingFocusId) {
    target = listEl.querySelector(
      '[data-testid="check-item"][data-id="' + pendingFocusId + '"]'
    );
  }
  if (!target) target = listEl.querySelector('[data-testid="check-item"]');
  if (!target) target = document.getElementById('check-empty');
  if (target) target.focus();
  pendingFocusId = null;
}

export function syncCheckCounts(entry) {
  const required = mustDecideCount(entry);
  const optional = Math.max(0, pendingCount(entry) - required);

  const reqEl = document.getElementById('check-count-required');
  if (reqEl) {
    reqEl.textContent = required > 0 ? String(required) : '';
    reqEl.hidden = required === 0;
  }
  const optEl = document.getElementById('check-count-optional');
  if (optEl) {
    optEl.textContent = optional > 0 ? optional + ' worth a look' : '';
    optEl.hidden = optional === 0;
  }
  const openBtn = document.getElementById('check-open');
  if (openBtn) {
    openBtn.setAttribute(
      'aria-label',
      'Check these: ' + required + ' that must be decided, ' + optional + ' worth a look'
    );
  }
  const badge = document.getElementById('check-badge');
  if (badge) {
    badge.textContent = String(required);
    badge.hidden = required === 0;
    badge.setAttribute('data-danger', required > 0 ? 'true' : 'false');
  }
}

export function renderCheckBar(entry, refresh) {
  if (typeof refresh === 'function') lastRefresh = refresh;
  const requiredSpan = h('span', {
    id: 'check-count-required',
    'data-testid': 'check-count-required',
    class: 'check-count check-count-required',
  });
  const optionalSpan = h('span', {
    id: 'check-count-optional',
    'data-testid': 'check-count-optional',
    class: 'check-count check-count-optional',
  });
  const openBtn = h(
    'button',
    {
      id: 'check-open',
      'data-testid': 'check-open',
      type: 'button',
      onclick: () => openCheck(),
    },
    ['Check these ', requiredSpan, optionalSpan]
  );
  const termBtn = h(
    'button',
    {
      id: 'term-open',
      'data-testid': 'term-open',
      type: 'button',
      onclick: () => openTermDialog(''),
    },
    ['Add a term']
  );
  const required = mustDecideCount(entry);
  const optional = Math.max(0, pendingCount(entry) - required);
  requiredSpan.textContent = required > 0 ? String(required) : '';
  requiredSpan.hidden = required === 0;
  optionalSpan.textContent = optional > 0 ? optional + ' worth a look' : '';
  optionalSpan.hidden = optional === 0;
  openBtn.setAttribute(
    'aria-label',
    'Check these: ' + required + ' that must be decided, ' + optional + ' worth a look'
  );
  const bar = h('div', { id: 'check-bar', 'data-testid': 'check-bar', class: 'check-bar' }, [
    openBtn,
    termBtn,
  ]);
  return bar;
}
