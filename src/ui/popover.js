// Finding details popover: explains why a value was flagged and lets the person
// change it or mark it not sensitive.
import { h, fmt, trapFocusTab } from './dom.js';
import { R, state, activeEntry, decideOn, ignoreEverywhereOn } from './store.js';
import { withUpdate } from './update.js';
import { treatmentOf, replacementFor } from '../engine/treat.js';
import { showToast } from './toast.js';

let current = null;
let listeners = null;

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

const CARD_OR_BANK_TYPES = new Set([
  'CARD_NUMBER',
  'GIFT_CARD',
  'CARD_CVV',
  'CARD_EXPIRY',
  'IBAN',
  'BANK_ACCOUNT',
  'BANK_CODE',
]);

function sameValueCount(det) {
  return Math.max(
    1,
    state.datasets.reduce(
      (sum, e) =>
        sum +
        (e.detections || []).filter((d) => d.type === det.type && d.norm === det.norm).length,
      0
    )
  );
}

function becomesText(det) {
  const treatment = treatmentOf(det.type, state.treatments, R);
  if (det.status === 'pending') return 'Not changed unless you choose Change it';
  if (det.status === 'applied' && treatment !== 'keep') {
    return 'Becomes: ' + replacementFor(det, treatment, R);
  }
  return 'Stays as it is';
}

function columnNameFor(det, entry) {
  const columns = entry && Array.isArray(entry.columns) ? entry.columns : [];
  if (det.col == null || det.col === '') return null;
  const match = columns.find((c) =>
    typeof det.col === 'number' ? c.index === det.col : c.path === det.col
  );
  return match && match.name ? match.name : null;
}

function reasonSentence(det, entry) {
  const method = det.method || '';
  if (method === 'column') {
    const name = columnNameFor(det, entry);
    const type = typeLabel(det.type).toLowerCase();
    return name
      ? 'Found because the ' + name + ' column holds ' + type + ' values.'
      : 'Found because this column holds ' + type + ' values.';
  }
  if (method.startsWith('names:')) {
    return 'Found because it looks like a person name (' + (det.label || 'name rule') + ').';
  }
  if (method === 'term') {
    return 'Found because you added it as a term to hide.';
  }
  return 'Found because it matches the ' + (det.label || 'rule') + '.';
}

function removeListeners() {
  if (!listeners) return;
  document.removeEventListener('keydown', listeners.keydown, true);
  document.removeEventListener('pointerdown', listeners.pointerdown, true);
  listeners = null;
}

export function popoverOpen() {
  return Boolean(current && current.isConnected);
}

export function closeDetectionPopover() {
  const anchor = current ? current.anchor : null;
  if (current && current.el && current.el.parentNode) current.el.parentNode.removeChild(current.el);
  const wasOpen = Boolean(current);
  current = null;
  removeListeners();
  if (wasOpen && anchor && anchor.isConnected && typeof anchor.focus === 'function') {
    anchor.focus();
  }
}

export function openDetectionPopover(det, anchorEl, { entry, onChange } = {}) {
  if (current) closeDetectionPopover();
  if (!det || !anchorEl) return null;

  const el = h('div', {
    id: 'det-popover',
    'data-testid': 'det-popover',
    class: 'det-popover',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-labelledby': 'det-popover-title',
    tabindex: '-1',
  });

  el.appendChild(h('div', { class: 'det-row' }, [
    h('strong', {
      id: 'det-popover-title',
      'data-testid': 'det-type',
      text: typeLabel(det.type),
    }),
  ]));
  el.appendChild(h('div', { class: 'det-row' }, [
    h('span', { 'data-testid': 'det-method', text: reasonSentence(det, entry) }),
  ]));
  el.appendChild(h('div', { class: 'det-row' }, [
    h('span', {
      'data-testid': 'det-confidence',
      text: 'Confidence: ' + (CONFIDENCE_LABELS[det.confidence] || String(det.confidence)),
    }),
  ]));
  el.appendChild(h('div', { class: 'det-row' }, [
    h('span', { 'data-testid': 'det-becomes', text: becomesText(det) }),
  ]));
  const originalValue = det.value == null ? '' : String(det.value);
  const originalTreatment = treatmentOf(det.type, state.treatments, R);
  const currentOutput =
    det.status === 'applied' && originalTreatment !== 'keep'
      ? replacementFor(det, originalTreatment, R)
      : originalValue;
  el.appendChild(h('div', { class: 'det-row' }, [
    h('span', {
      'data-testid': 'det-original',
      class: 'det-original',
      text: originalValue + ' \u2192 ' + currentOutput,
    }),
  ]));

  const finish = () => {
    closeDetectionPopover();
    if (typeof onChange === 'function') onChange();
  };

  const actions = h('div', { class: 'det-actions' });
  if (det.status === 'pending' || det.status === 'ignored') {
    actions.appendChild(
      h(
        'button',
        {
          type: 'button',
          'data-testid': 'det-apply',
          class: 'btn btn-primary',
          onclick: async () => {
            let res = null;
            if (entry) {
              const name = (activeEntry() && activeEntry().ds.name) || entry.ds.name || '';
              res = await withUpdate(name, ({ onProgress }) =>
                decideOn(entry, det.id, 'apply', { onProgress, undoKind: 'popover' })
              );
            }
            if (!(res && res.cancelled)) showToast('Changed it.', { undo: true });
            finish();
          },
        },
        ['Change it']
      )
    );
  }
  actions.appendChild(
    h(
      'button',
      {
        type: 'button',
        'data-testid': 'det-ignore',
        class: 'btn btn-secondary',
        onclick: async () => {
          let res = null;
          if (entry) {
            const name = (activeEntry() && activeEntry().ds.name) || entry.ds.name || '';
            res = await withUpdate(name, ({ onProgress }) =>
              decideOn(entry, det.id, 'ignore', { onProgress, undoKind: 'popover' })
            );
          }
          if (!(res && res.cancelled)) showToast('Marked as not sensitive.', { undo: true });
          finish();
        },
      },
      [CARD_OR_BANK_TYPES.has(det.type) ? 'Not a real card or bank number' : 'Leave just this one']
    )
  );
  actions.appendChild(
    h(
      'button',
      {
        type: 'button',
        'data-testid': 'det-ignore-all',
        class: 'btn btn-secondary',
        onclick: async () => {
          let res = null;
          if (entry) {
            const name = (activeEntry() && activeEntry().ds.name) || entry.ds.name || '';
            const n = sameValueCount(det);
            res = await withUpdate(name, ({ onProgress }) =>
              ignoreEverywhereOn(entry, det.id, { onProgress, undoKind: 'popover' })
            );
            if (!(res && res.cancelled)) {
              showToast('Marked ' + fmt(n) + ' values not sensitive.', { undo: true });
            }
          }
          finish();
        },
      },
      ['Leave all ' + fmt(sameValueCount(det)) + ' in this tab']
    )
  );
  actions.appendChild(
    h(
      'button',
      {
        type: 'button',
        'data-testid': 'det-close',
        class: 'btn btn-quiet btn-icon',
        onclick: () => closeDetectionPopover(),
      },
      ['Close']
    )
  );
  el.appendChild(actions);

  document.body.appendChild(el);

  // Placement.
  const r = anchorEl.getBoundingClientRect();
  let top = r.bottom + 8;
  let left = r.left;
  el.style.top = top + 'px';
  el.style.left = left + 'px';
  const box = el.getBoundingClientRect();
  if (left + box.width > window.innerWidth - 8) {
    left = Math.max(8, window.innerWidth - 8 - box.width);
  }
  if (left < 8) left = 8;
  if (top + box.height > window.innerHeight - 8) {
    top = Math.max(8, r.top - box.height - 8);
  }
  el.style.top = top + 'px';
  el.style.left = left + 'px';

  current = { el, anchor: anchorEl };

  listeners = {
    keydown: (e) => {
      if (e.key === 'Tab') {
        trapFocusTab(current && current.el, e);
        return;
      }
      if (e.key !== 'Escape') return;
      e.preventDefault();
      closeDetectionPopover();
    },
    pointerdown: (e) => {
      if (!current) return;
      if (current.el.contains(e.target)) return;
      if (e.target === anchorEl) return;
      closeDetectionPopover();
    },
  };
  document.addEventListener('keydown', listeners.keydown, true);
  document.addEventListener('pointerdown', listeners.pointerdown, true);

  const first = el.querySelector('button:not([disabled])');
  if (first) first.focus();
  return el;
}
