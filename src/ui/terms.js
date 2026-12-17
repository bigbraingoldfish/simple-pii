// Custom terms dialog and the "Mark as personal" selection button.
import { h, clear, trapFocusTab } from './dom.js';
import { R, addTerm, removeTerm, termsSnapshot, activeEntry } from './store.js';
import { hideToast } from './toast.js';
import { withUpdate } from './update.js';

const TERM_TYPES = [
  ['Other', 'TERM'],
  ['Person name', 'NAME'],
  ['Email address', 'EMAIL'],
  ['Phone number', 'PHONE'],
  ['Street address', 'ADDRESS'],
  ['Customer or account ID', 'ID'],
];

let dialog = null;
let textInput = null;
let typeSelect = null;
let listEl = null;
let addBtn = null;
let refreshFn = null;
let termKeyListener = null;
let termMounted = false;
let termOpener = null;

function typeLabel(type) {
  const entry = R.byType.get(type);
  return entry && entry.label ? entry.label : String(type);
}

function termMatchCount(term) {
  const entry = activeEntry();
  if (!entry) return 0;
  const wanted = String(term.text).trim().toLowerCase();
  return (entry.detections || []).filter(
    (d) =>
      d.method === 'term' &&
      d.type === term.type &&
      String(d.value).trim().toLowerCase() === wanted
  ).length;
}

export function isTermDialogOpen() {
  return Boolean(dialog && !dialog.hidden);
}

export function syncTermList() {
  if (!listEl) return;
  clear(listEl);
  for (const term of termsSnapshot()) {
    const count = termMatchCount(term);
    const item = h(
      'li',
      {
        class: 'term-item',
        'data-testid': 'term-item',
        'data-term': term.text.toLowerCase(),
        'data-type': term.type,
      },
      [
        h('span', { class: 'term-text', text: term.text }),
        h('span', { class: 'term-type-label', text: typeLabel(term.type) }),
        h('span', {
          class: 'term-count' + (count === 0 ? ' is-zero' : ''),
          'data-testid': 'term-count',
          text: 'Found ' + count + ' times in this file',
        }),
        h(
          'button',
          {
            class: 'term-remove btn btn-quiet',
            'data-testid': 'term-remove',
            type: 'button',
            'aria-label': 'Remove term ' + term.text,
            onclick: async () => {
              await withUpdate(activeEntry()?.ds.name || 'this file', ({ onProgress }) =>
                removeTerm(term.text, { onProgress })
              );
              syncTermList();
              if (typeof refreshFn === 'function') refreshFn();
            },
          },
          ['Remove']
        ),
      ]
    );
    listEl.appendChild(item);
  }
}

function onTermKey(e) {
  if (e.key === 'Tab') {
    trapFocusTab(dialog, e);
    return;
  }
  if (e.key !== 'Escape') return;
  e.preventDefault();
  closeTermDialog();
}

function installTermKeyListener() {
  if (termKeyListener) return;
  termKeyListener = onTermKey;
  document.addEventListener('keydown', termKeyListener, true);
}

function removeTermKeyListener() {
  if (!termKeyListener) return;
  document.removeEventListener('keydown', termKeyListener, true);
  termKeyListener = null;
}

export function mountTermDialog(options = {}) {
  if (termMounted) return;
  termMounted = true;
  if (typeof options.refresh === 'function') refreshFn = options.refresh;

  textInput = h('input', {
    id: 'term-text',
    'data-testid': 'term-text',
    type: 'text',
    autocomplete: 'off',
    oninput: () => {
      addBtn.disabled = textInput.value.trim() === '';
    },
  });

  typeSelect = h(
    'select',
    { id: 'term-type', 'data-testid': 'term-type' },
    TERM_TYPES.map(([label, value]) => h('option', { value, text: label }))
  );

  addBtn = h(
    'button',
    {
      id: 'term-add',
      'data-testid': 'term-add',
      type: 'button',
      class: 'btn btn-primary',
      disabled: true,
      onclick: async () => {
        const text = textInput.value.trim();
        if (!text) return;
        const type = typeSelect.value;
        await withUpdate(activeEntry()?.ds.name || 'this file', ({ onProgress }) =>
          addTerm(text, type, { onProgress })
        );
        textInput.value = '';
        textInput.setSelectionRange(0, 0);
        textInput.focus();
        syncTermList();
        if (typeof refreshFn === 'function') refreshFn();
      },
    },
    ['Add term']
  );

  listEl = h('ul', { id: 'term-list', 'data-testid': 'term-list' });

  dialog = h(
    'div',
    {
      id: 'term-dialog',
      'data-testid': 'term-dialog',
      class: 'overlay',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'term-title',
      hidden: true,
    },
    [
      h('div', { class: 'dialog' }, [
        h('h2', { id: 'term-title', text: 'Add a term' }),
        h('label', { for: 'term-text', text: 'Word or phrase' }),
        textInput,
        h('label', { for: 'term-type', text: 'Treat as' }),
        typeSelect,
        listEl,
        h('div', { class: 'dialog-actions' }, [
          addBtn,
          h(
            'button',
            {
              id: 'term-close',
              'data-testid': 'term-close',
              type: 'button',
              class: 'btn btn-secondary',
              onclick: () => closeTermDialog(),
            },
            ['Close']
          ),
        ]),
      ]),
    ]
  );

  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) closeTermDialog();
  });

  document.body.appendChild(dialog);
}

export function openTermDialog(prefill = '') {
  if (!dialog) return;
  hideToast();
  termOpener = document.activeElement;
  textInput.value = prefill == null ? '' : String(prefill);
  typeSelect.value = 'TERM';
  addBtn.disabled = textInput.value.trim() === '';
  syncTermList();
  dialog.hidden = false;
  installTermKeyListener();
  textInput.focus();
}

export function closeTermDialog({ returnFocus = true } = {}) {
  if (!dialog) return;
  dialog.hidden = true;
  removeTermKeyListener();
  if (returnFocus) {
    const opener =
      termOpener && termOpener.isConnected ? termOpener : document.getElementById('term-open');
    if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
  }
}

// ---------- Mark as personal ----------

let selBtn = null;
let pendingSelection = '';
let selMounted = false;

function hostOf(node) {
  if (!node) return null;
  return node.nodeType === 1 ? node : node.parentElement;
}

function hideSelection() {
  pendingSelection = '';
  if (selBtn) selBtn.hidden = true;
}

function updateSelection() {
  if (!selBtn) return;
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
    hideSelection();
    return;
  }
  const range = sel.getRangeAt(0);
  const text = sel.toString().trim();
  if (!text) {
    hideSelection();
    return;
  }
  const selector = '#doc, #doc-original, #doc-clean, td[data-row], #row-detail';
  const startHost = hostOf(range.startContainer);
  const endHost = hostOf(range.endContainer);
  const startTarget = startHost && startHost.closest(selector);
  const endTarget = endHost && endHost.closest(selector);
  if (!startTarget || startTarget !== endTarget) {
    hideSelection();
    return;
  }
  const inRowDetail = Boolean(startTarget.closest('#row-detail'));
  selBtn.textContent = inRowDetail ? 'Remove this' : 'Mark as personal';
  pendingSelection = text;
  selBtn.hidden = false;
  const rect = range.getBoundingClientRect();
  const left = Math.min(Math.max(rect.left, 8), window.innerWidth - 180);
  const top = rect.top > 60 ? rect.top - 40 : rect.bottom + 8;
  selBtn.style.left = left + 'px';
  selBtn.style.top = top + 'px';
}

export function mountSelectionButton() {
  if (selMounted) return;
  selMounted = true;
  selBtn = h(
    'button',
    {
      id: 'mark-selection',
      'data-testid': 'mark-selection',
      type: 'button',
      class: 'mark-selection btn btn-quiet',
      hidden: true,
      onmousedown: (e) => e.preventDefault(),
      onclick: () => {
        const text = pendingSelection;
        hideSelection();
        if (text) openTermDialog(text);
      },
    },
    ['Mark as personal']
  );
  document.body.appendChild(selBtn);
  document.addEventListener('selectionchange', updateSelection);
  document.addEventListener('scroll', hideSelection, true);
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') hideSelection();
    },
    true
  );
}
