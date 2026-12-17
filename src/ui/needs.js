// Needs-you card: the one thing that needs the person appears above their data.
import { h } from './dom.js';
import { fieldHeader } from '../engine/json.js';
import { R, state } from './store.js';
import { treatmentOf } from '../engine/treat.js';

export function isRestricted(type) {
  const cat = R.byType.get(type);
  return Boolean(cat && cat.restricted);
}

export function questionFor(type) {
  if (type === 'CARD_NUMBER' || type === 'GIFT_CARD' || type === 'CARD_EXPIRY') {
    return 'Is this a card number?';
  }
  if (type === 'IBAN' || type === 'BANK_ACCOUNT' || type === 'BANK_CODE') {
    return 'Is this a bank number?';
  }
  if (type === 'SECRET') return 'Is this a password or key?';
  if (type === 'SSN' || type === 'NINO' || type === 'ID') return 'Is this an ID number?';
  if (type === 'NAME') return "Is this a person's name?";
  return 'Is this personal?';
}

export function changeVerbFor(det) {
  const treatment = treatmentOf(det.type, state.treatments, R);
  if (treatment === 'placeholder') return 'Swap it';
  if (treatment === 'mask') return 'Mask it';
  if (treatment === 'remove') return 'Remove it';
  if (treatment === 'keep') return 'Change it';
  return 'Change it';
}

export function locationText(entry, det) {
  const kind = entry.ds.kind;
  if (kind === 'csv' || kind === 'tsv') {
    const match = (entry.columns || []).find((c) => c.index === det.col);
    const name = match && match.name ? match.name : 'Column ' + (Number(det.col) + 1);
    return 'Row ' + det.row + ', ' + name;
  }
  if (kind === 'json' || kind === 'jsonl') {
    const path = det.col == null ? '' : String(det.col);
    const name = path === '' ? '(value)' : fieldHeader(path);
    return 'Record ' + det.row + ', ' + name;
  }
  const text = String(entry.ds.text || '');
  const slice = det.start == null ? '' : text.slice(0, det.start);
  const lines = (slice.match(/\r\n|\r|\n/g) || []).length;
  return 'Line ' + (lines + 1);
}

export function reasonText(det) {
  return 'Not sure \u2014 ' + (det.label || 'a rule was not sure') + '.';
}

function contextBase(entry, det) {
  const kind = entry.ds.kind;
  if (kind === 'csv' || kind === 'tsv') {
    const rows = entry.ds.rows || [];
    const row = rows[entry.ds.header ? det.row : det.row - 1];
    const cell = row ? row[det.col] : '';
    return cell == null ? '' : String(cell);
  }
  if (kind === 'json' || kind === 'jsonl') {
    const lit = (entry.ds.literals || [])[det.lit];
    return lit && lit.value != null ? String(lit.value) : '';
  }
  return String(entry.ds.text || '');
}

function contextNodes(entry, det) {
  const base = contextBase(entry, det);
  const start = Math.max(0, Number(det.start) || 0);
  const end = Math.min(base.length, Number(det.end) || 0);
  let before = base.slice(Math.max(0, start - 60), start);
  let after = base.slice(end, end + 60);
  before = before.replace(/[\r\n\t]+/g, ' ');
  after = after.replace(/[\r\n\t]+/g, ' ');
  if (start > 60) before = '\u2026' + before;
  if (end + 60 < base.length) after = after + '\u2026';
  const value = det.value != null ? String(det.value) : base.slice(start, end);
  const nodes = [];
  nodes.push(before);
  nodes.push(h('mark', { class: 'needs-you-mark' }, [value]));
  nodes.push(after);
  return nodes;
}

export function renderNeedsYou(
  entry,
  { mode, items = [], canUndo = false, onDecide, onUndo, onSkip } = {}
) {
  if (mode !== 'done' && items.length === 0) return null;
  const children = [];
  if (mode === 'done') {
    children.push(
      h('p', {
        id: 'needs-you-done',
        'data-testid': 'needs-you-done',
        class: 'needs-you-done',
        text: 'All decided. Your file is ready.',
      })
    );
    const actions = [];
    if (canUndo) {
      actions.push(
        h(
          'button',
          {
            'data-testid': 'decide-undo',
            type: 'button',
            class: 'btn btn-quiet',
            onclick: () => onUndo && onUndo(),
          },
          ['Undo']
        )
      );
    }
    if (actions.length) children.push(h('div', { class: 'needs-you-actions' }, actions));
  } else {
    const item = items[0];
    children.push(
      h('p', {
        id: 'needs-you-question',
        'data-testid': 'needs-you-question',
        class: 'needs-you-question',
        text: questionFor(item.type),
      })
    );
    const context = h(
      'p',
      {
        id: 'needs-you-context',
        'data-testid': 'needs-you-context',
        class: 'needs-you-context',
      },
      [locationText(entry, item) + ': "', ...contextNodes(entry, item), '"']
    );
    children.push(context);
    children.push(
      h('p', {
        id: 'needs-you-reason',
        'data-testid': 'needs-you-reason',
        class: 'needs-you-reason',
        text: reasonText(item),
      })
    );
    children.push(
      h('span', {
        id: 'needs-you-progress',
        'data-testid': 'needs-you-progress',
        class: 'needs-you-progress',
        text: '1 of ' + items.length,
        hidden: items.length <= 1,
      })
    );
    const actions = [
      h(
        'button',
        {
          'data-testid': 'decide-change',
          type: 'button',
          class: 'btn btn-primary',
          onclick: () => onDecide && onDecide(item, 'apply'),
        },
        [changeVerbFor(item)]
      ),
      h(
        'button',
        {
          'data-testid': 'decide-keep',
          type: 'button',
          class: 'btn btn-secondary',
          onclick: () => onDecide && onDecide(item, 'ignore'),
        },
        ['Keep it']
      ),
    ];
    if (canUndo) {
      actions.push(
        h(
          'button',
          {
            'data-testid': 'decide-undo',
            type: 'button',
            class: 'btn btn-quiet',
            onclick: () => onUndo && onUndo(),
          },
          ['Undo']
        )
      );
    }
    if (mode === 'optional') {
      actions.push(
        h(
          'button',
          {
            'data-testid': 'needs-you-skip',
            type: 'button',
            class: 'btn btn-secondary',
            onclick: () => onSkip && onSkip(),
          },
          ['Leave the rest']
        )
      );
    }
    children.push(h('div', { class: 'needs-you-actions' }, actions));
  }

  return h(
    'div',
    {
      id: 'needs-you',
      'data-testid': 'needs-you',
      role: 'region',
      'aria-label': 'Needs your decision',
      tabindex: '-1',
      class: 'needs-you' + (mode === 'done' ? ' is-done' : ''),
    },
    children
  );
}

export function renderOptionalOffer(entry, optionals, onCheck) {
  if (!optionals || optionals.length === 0) return null;
  const first = optionals[0];
  return h('div', { id: 'optional-note', 'data-testid': 'optional-note', class: 'optional-note' }, [
    optionals.length + ' more could be personal details, like ',
    h('span', { class: 'optional-value' }, [String(first.value == null ? '' : first.value)]),
    '. ',
    h(
      'button',
      {
        'data-testid': 'check-optional',
        type: 'button',
        class: 'btn btn-quiet',
        onclick: () => onCheck && onCheck(),
      },
      ['Check ' + optionals.length + ' like this']
    ),
  ]);
}
