// "Check these" drawer: the uncertain findings the person must decide on.
// Restricted items first, then keyboard decisions (a = apply, n = ignore).
import { h, clear } from './dom.js';
import { R, activeEntry, decideOn, pendingCount } from './store.js';
import { fieldHeader } from '../engine/json.js';
import { openTermDialog } from './terms.js';

let panel = null;
let backdrop = null;
let listEl = null;
let keyListener = null;
let lastRefresh = null;
let pendingFocusId = null;

const CONFIDENCE_LABELS = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  manual: 'Your term',
};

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

function pendingItems(entry) {
  if (!entry) return [];
  return entry.detections
    .filter((d) => d.status === 'pending')
    .slice()
    .sort((a, b) => {
      const ra = isRestricted(a.type) ? 0 : 1;
      const rb = isRestricted(b.type) ? 0 : 1;
      if (ra !== rb) return ra - rb;
      return idNumber(a) - idNumber(b);
    });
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

function onItemKey(e) {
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
    const items = itemsArray();
    const index = items.indexOf(e.currentTarget);
    const id = e.currentTarget.getAttribute('data-id');
    decideOn(entry, id, key === 'a' || key === 'A' ? 'apply' : 'ignore');
    const remaining = pendingCount(entry);
    pendingFocusId = remaining > 0 ? Math.min(index, remaining - 1) : null;
    if (typeof lastRefresh === 'function') lastRefresh();
    else syncCheck();
  }
}

function renderItem(entry, d) {
  const where = whereText(entry, d);
  const label = typeLabel(d.type);
  const article = h(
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
            class: 'must-decide',
            'data-testid': 'must-decide',
            text: 'Must decide',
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
            onclick: () => {
              const detId = d.id;
              decideOn(entry, detId, 'apply');
              const remaining = pendingCount(entry);
              pendingFocusId = remaining > 0 ? 0 : null;
              if (typeof lastRefresh === 'function') lastRefresh();
              else syncCheck();
            },
          },
          ['Change it']
        ),
        h(
          'button',
          {
            class: 'check-ignore',
            'data-testid': 'check-ignore',
            type: 'button',
            onclick: () => {
              const detId = d.id;
              decideOn(entry, detId, 'ignore');
              const remaining = pendingCount(entry);
              pendingFocusId = remaining > 0 ? 0 : null;
              if (typeof lastRefresh === 'function') lastRefresh();
              else syncCheck();
            },
          },
          [isRestricted(d.type) ? 'Not a real card or bank number' : 'Not sensitive']
        ),
      ]),
    ]
  );
  return article;
}

function renderItems() {
  if (!listEl) return;
  clear(listEl);
  const entry = activeEntry();
  const items = pendingItems(entry);
  if (items.length === 0) {
    listEl.appendChild(
      h('p', {
        id: 'check-empty',
        'data-testid': 'check-empty',
        tabindex: '0',
        text: 'Nothing left to check.',
      })
    );
    return;
  }
  for (const d of items) listEl.appendChild(renderItem(entry, d));
}

function onEscape(e) {
  if (e.key !== 'Escape') return;
  e.preventDefault();
  closeCheck();
}

function installKeyListener() {
  if (keyListener) return;
  keyListener = onEscape;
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
    ]
  );

  document.body.appendChild(backdrop);
  document.body.appendChild(panel);
}

export function isCheckOpen() {
  return Boolean(panel && !panel.hidden);
}

export function openCheck() {
  if (!panel) return;
  panel.hidden = false;
  backdrop.hidden = false;
  renderItems();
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

export function renderCheckBar(entry, refresh) {
  if (typeof refresh === 'function') lastRefresh = refresh;
  const count = h('span', {
    id: 'check-count',
    'data-testid': 'check-count',
    class: 'check-count',
    text: String(pendingCount(entry)),
  });
  const openBtn = h(
    'button',
    {
      id: 'check-open',
      'data-testid': 'check-open',
      type: 'button',
      onclick: () => openCheck(),
    },
    ['Check these ', count]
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
  return h('div', { id: 'check-bar', 'data-testid': 'check-bar', class: 'check-bar' }, [
    openBtn,
    termBtn,
  ]);
}
