// Needs-you card: the one thing that needs the person appears above their data.
import { h } from './dom.js';
import { fieldHeader } from '../engine/json.js';
import { R, state } from './store.js';
import { treatmentOf, replacementFor } from '../engine/treat.js';

export function isRestricted(type) {
  const cat = R.byType.get(type);
  return Boolean(cat && cat.restricted);
}

// An optional No: the person answered No to a low-confidence finding (from the
// walk or the popover), so it is not personal and must not count as kept risk.
export function isOptionalNo(det) {
  return Boolean(
    det && det.status === 'ignored' && det.confidence === 'low' && !isRestricted(det.type)
  );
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

function sameContext(kind, det, other) {
  if (kind === 'csv' || kind === 'tsv') {
    return other.row === det.row && other.col === det.col;
  }
  if (kind === 'json' || kind === 'jsonl') return other.lit === det.lit;
  return true;
}

function contextNodes(entry, det) {
  const base = contextBase(entry, det);
  const kind = entry.ds.kind;
  const ownStart = Math.max(0, Math.min(base.length, Number(det.start) || 0));
  const ownEnd = Math.max(ownStart, Math.min(base.length, Number(det.end) || 0));
  let winStart = Math.max(0, ownStart - 60);
  let winEnd = Math.min(base.length, ownEnd + 60);

  // Other findings in the same cell, record value or text, with a usable span.
  const others = (entry.detections || [])
    .filter((o) => {
      if (!o || o.id === det.id) return false;
      if (o.start == null || o.end == null) return false;
      const s = Number(o.start);
      const e = Number(o.end);
      if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return false;
      return sameContext(kind, det, o);
    })
    .map((o) => ({ det: o, start: Number(o.start), end: Number(o.end) }));

  // Widen the window to whole values before cleaning, so a value cut by the
  // 60-character window is never half-cleaned.
  let grew = true;
  while (grew) {
    grew = false;
    for (const o of others) {
      if (o.start < winEnd && o.end > winStart) {
        if (o.start < winStart) {
          winStart = o.start;
          grew = true;
        }
        if (o.end > winEnd) {
          winEnd = o.end;
          grew = true;
        }
      }
    }
  }

  const events = others
    .filter((o) => o.end > winStart && o.start < winEnd)
    .map((o) => ({ ...o, own: false }));
  events.push({ det, start: ownStart, end: ownEnd, own: true });
  events.sort((a, b) => a.start - b.start || a.end - b.end);

  const nodes = [];
  if (winStart > 0) nodes.push('\u2026');
  let pos = winStart;
  for (const ev of events) {
    const s = Math.max(ev.start, winStart);
    const e = Math.min(ev.end, winEnd);
    if (e <= s) continue;
    if (s > pos) nodes.push(base.slice(pos, s).replace(/[\r\n\t]+/g, ' '));
    if (ev.own) {
      nodes.push(h('mark', { class: 'needs-you-mark' }, [base.slice(ownStart, ownEnd)]));
    } else {
      const o = ev.det;
      const treatment = treatmentOf(o.type, state.treatments, R);
      if (o.status === 'applied' && treatment !== 'keep') {
        nodes.push(replacementFor(o, treatment, R));
      } else {
        nodes.push(base.slice(o.start, o.end));
      }
    }
    pos = Math.max(pos, e);
  }
  if (pos < winEnd) nodes.push(base.slice(pos, winEnd).replace(/[\r\n\t]+/g, ' '));
  if (winEnd < base.length) nodes.push('\u2026');
  return nodes;
}

function optionalInfoIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const attrs = {
    width: '16',
    height: '16',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.75',
    'aria-hidden': 'true',
    class: 'optional-info-icon',
  };
  for (const [key, value] of Object.entries(attrs)) svg.setAttribute(key, value);
  const circle = document.createElementNS(ns, 'circle');
  circle.setAttribute('cx', '12');
  circle.setAttribute('cy', '12');
  circle.setAttribute('r', '9');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M12 11v6M12 8h.01');
  svg.appendChild(circle);
  svg.appendChild(path);
  return svg;
}

function optionalNoteNode(optionals, variant) {
  const count = optionals.length;
  const value = String(optionals[0].value == null ? '' : optionals[0].value);
  const valueSpan = h('span', { class: 'optional-value' }, [value]);
  const children = [];
  if (variant === 'full') children.push(optionalInfoIcon());
  let prefixText;
  let restText;
  if (variant === 'muted') {
    prefixText = 'Also: ' + count + ' more could be personal details, like ';
    restText = '. You can check them after this.';
  } else {
    prefixText = count + ' more could be personal details, like ';
    restText = ". They're left as they are unless you check them.";
  }
  children.push(h('span', { class: 'optional-note-text' }, [prefixText, valueSpan, restText]));
  return h(
    'div',
    {
      id: 'optional-note',
      'data-testid': 'optional-note',
      class: 'optional-note optional-note--' + variant,
    },
    children
  );
}

export function renderNeedsYou(
  entry,
  {
    mode,
    items = [],
    canUndo = false,
    onDecide,
    onUndo,
    onSkip,
    optionalItems = [],
    onCheck,
    hadRequired = false,
    walkTotal = 0,
  } = {}
) {
  if (mode !== 'done' && items.length === 0) return null;
  const children = [];
  if (mode === 'done') {
    children.push(
      h('p', {
        id: 'needs-you-done',
        'data-testid': 'needs-you-done',
        class: 'needs-you-done',
        text: hadRequired
          ? 'All decided. Your file is ready.'
          : 'Nothing needs you. Your file is ready.',
      })
    );
    if (optionalItems.length > 0) children.push(optionalNoteNode(optionalItems, 'full'));
    const actions = [];
    if (optionalItems.length > 0) {
      actions.push(
        h(
          'button',
          {
            'data-testid': 'check-optional',
            type: 'button',
            class: 'btn btn-secondary btn-sm',
            onclick: () => onCheck && onCheck(),
          },
          ['Review these ' + optionalItems.length]
        )
      );
    }
    if (canUndo) {
      actions.push(
        h(
          'button',
          {
            'data-testid': 'decide-undo',
            type: 'button',
            class: 'btn btn-secondary btn-sm',
            onclick: () => onUndo && onUndo(),
          },
          ['Undo']
        )
      );
    }
    if (actions.length) children.push(h('div', { class: 'needs-you-actions' }, actions));
  } else {
    const item = items[0];
    const optional = mode === 'optional';
    children.push(
      h('p', {
        id: 'needs-you-question',
        'data-testid': 'needs-you-question',
        class: 'needs-you-question',
        text: (optional ? 'Optional: ' : '') + questionFor(item.type),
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
    const total = optional ? walkTotal : items.length;
    children.push(
      h('span', {
        id: 'needs-you-progress',
        'data-testid': 'needs-you-progress',
        class: 'needs-you-progress',
        text: optional ? total - items.length + 1 + ' of ' + total : '1 of ' + total,
        hidden: total <= 1,
      })
    );
    let changeLabel = changeVerbFor(item);
    if (optional) {
      const t = treatmentOf(item.type, state.treatments, R);
      changeLabel =
        t === 'mask' ? 'Yes, mask it' : t === 'remove' ? 'Yes, remove it' : 'Yes, replace it';
    }
    const actions = [
      h(
        'button',
        {
          'data-testid': 'decide-change',
          type: 'button',
          class: 'btn btn-primary',
          onclick: () => onDecide && onDecide(item, 'apply'),
        },
        [changeLabel]
      ),
      h(
        'button',
        {
          'data-testid': 'decide-keep',
          type: 'button',
          class: 'btn btn-secondary',
          onclick: () => onDecide && onDecide(item, 'ignore'),
        },
        [optional ? 'No, leave it' : 'Keep it']
      ),
    ];
    if (canUndo) {
      actions.push(
        h(
          'button',
          {
            'data-testid': 'decide-undo',
            type: 'button',
            class: 'btn btn-secondary btn-sm',
            onclick: () => onUndo && onUndo(),
          },
          [optional ? 'Undo last answer' : 'Undo']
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
    if (optionalItems.length > 0) children.push(optionalNoteNode(optionalItems, 'muted'));
  }

  return h(
    'div',
    {
      id: 'needs-you',
      'data-testid': 'needs-you',
      role: 'region',
      'aria-label': 'Needs your decision',
      tabindex: '-1',
      class:
        'needs-you' + (mode === 'done' ? ' is-done' : '') + (mode === 'optional' ? ' is-optional' : ''),
    },
    children
  );
}

