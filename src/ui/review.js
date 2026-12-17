// Review step: findings panel, columns panel, toolbar, and highlighted preview.
import { h, clear, fmt } from './dom.js';
import {
  R,
  state,
  setTreatment,
  setColumnMode,
  decideOn,
  undoInfo,
  undoLastChange,
} from './store.js';
import { canExport } from '../engine/report.js';
import { tableShape, cellKey } from '../engine/scan.js';
import { treatmentOf, replacementFor, renderDataset } from '../engine/treat.js';
import { openDetectionPopover } from './popover.js';
import { withUpdate } from './update.js';
import { renderDocPane, docTruncated } from './doc.js';
import { showToast, hideToast } from './toast.js';
import { renderNeedsYou, renderOptionalOffer, isRestricted } from './needs.js';
import { openTermDialog } from './terms.js';

export const PAGE_SIZE = 50;

const TREATMENT_LABELS = {
  placeholder: 'Placeholder',
  mask: 'Mask',
  remove: 'Remove',
  keep: 'Keep',
};

const TREATMENT_NOTE = {
  placeholder:
    'The same value gets the same placeholder everywhere, so the AI can still tell them apart.',
  mask: 'Most of it is hidden; the last few characters stay.',
  remove: 'It is taken out completely.',
  keep: 'It stays as it is.',
};

const RAIL_WORD = {
  placeholder: 'placeholder',
  mask: 'masked',
  remove: 'removed',
  keep: 'kept',
};

function catalogEntry(type) {
  return R.byType.get(type) || null;
}

function typeLabel(type) {
  const entry = catalogEntry(type);
  return entry && entry.label ? entry.label : String(type);
}

const CONFIDENCE_LABELS = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  manual: 'Your term',
};

// Short, display-only type tags. They are rendered through CSS ::before, so the
// highlight text, the cleaned file, the copied text and __pii results all stay
// byte-identical.
export const SHORT_TYPE_TAG = {
  SECRET: 'SECRET',
  GIFT_CARD: 'GIFT',
  CARD_NUMBER: 'CARD',
  CARD_CVV: 'CVV',
  PIN: 'PIN',
  IBAN: 'IBAN',
  BANK_ACCOUNT: 'BANK',
  SSN: 'SSN',
  NINO: 'NI',
  CARD_EXPIRY: 'EXPIRY',
  BANK_CODE: 'ROUTING',
  EMAIL: 'EMAIL',
  PHONE: 'PHONE',
  ADDRESS: 'ADDRESS',
  POSTCODE: 'POSTCODE',
  DOB: 'DOB',
  IP: 'IP',
  URL: 'LINK',
  NAME: 'NAME',
  ID: 'ID',
  TERM: 'TERM',
};

const COLUMN_LABELS = {
  SECRET: 'Secret',
  GIFT_CARD: 'Gift card',
  CARD_NUMBER: 'Card',
  CARD_CVV: 'CVV',
  PIN: 'PIN',
  IBAN: 'IBAN',
  BANK_ACCOUNT: 'Bank acct',
  SSN: 'SSN',
  NINO: 'NI number',
  CARD_EXPIRY: 'Expiry',
  BANK_CODE: 'Routing',
  EMAIL: 'Email',
  PHONE: 'Phone',
  ADDRESS: 'Address',
  POSTCODE: 'Postcode',
  DOB: 'DOB',
  IP: 'IP',
  URL: 'Link',
  NAME: 'Name',
  ID: 'ID',
  TERM: 'Term',
};

export const COLUMN_OPTIONS = [
  { value: 'auto', label: 'Auto', title: 'Automatic \u2014 use the column name and its values' },
  { value: 'TEXT', label: 'Scan text', title: 'Scan every value in this column as free text' },
  {
    value: 'SKIP',
    label: 'Skip',
    title: 'Skip this column \u2014 nothing in it is checked or changed',
  },
  ...R.catalog.map((cat) => {
    const short = COLUMN_LABELS[cat.type] || cat.label;
    return { value: cat.type, label: short, title: short + ' \u2014 ' + cat.label };
  }),
];

function confidenceLabel(confidence) {
  return CONFIDENCE_LABELS[confidence] || String(confidence || '');
}

function columnKey(c) {
  return c.index != null ? c.index : c.path;
}

function groupByType(detections) {
  const map = new Map();
  for (const d of detections) {
    if (!map.has(d.type)) map.set(d.type, []);
    map.get(d.type).push(d);
  }
  return map;
}

// ---------- Findings rail ----------

function chipText(mode) {
  if (mode === 'SKIP') return 'Skipped';
  if (mode === 'TEXT') return 'Scanned as text';
  return typeLabel(mode);
}

function railUnit(ds) {
  if (ds.kind === 'csv' || ds.kind === 'tsv') {
    return fmt(tableShape(ds).rows.length) + ' rows';
  }
  if (ds.kind === 'json' || ds.kind === 'jsonl') {
    return fmt(ds.records) + ' records';
  }
  return fmt(ds.text.length) + ' characters';
}

function renderRailIntro(entry) {
  const total = entry.detections.length;
  const intro = h('p', { id: 'rail-intro', 'data-testid': 'rail-intro', class: 'rail-intro' }, [
    'We found ',
    h('strong', { text: fmt(total) }),
    (total === 1 ? ' personal detail' : ' personal details') +
      ' in ' +
      railUnit(entry.ds) +
      '. Everything below is already handled with safe defaults.',
  ]);
  if (total !== 0) return intro;
  return h('div', {}, [
    intro,
    h('p', {
      id: 'no-findings',
      'data-testid': 'no-findings',
      class: 'no-findings-warning',
      text: R.notices.noFindingsWarning,
    }),
  ]);
}

function renderTreatmentSeg(type, entry) {
  const cat = catalogEntry(type);
  const current = treatmentOf(type, state.treatments, R);
  return h(
    'div',
    {
      class: 'seg treatment-seg',
      'data-testid': 'treatment-seg',
      'data-type': type,
      role: 'group',
      'aria-label': 'How to change ' + cat.label,
    },
    cat.allowed.map((t) =>
      h(
        'button',
        {
          type: 'button',
          'data-testid': 'treatment-opt',
          'data-value': t,
          'aria-pressed': t === current ? 'true' : 'false',
          class: 'btn btn-sm',
          onclick: () => changeTreatment(type, t, entry),
        },
        [TREATMENT_LABELS[t] || t]
      )
    )
  );
}

async function changeTreatment(type, choice, entry) {
  const cat = catalogEntry(type);
  const previous = treatmentOf(type, state.treatments, R);
  if (choice === previous) return;
  void previous;
  const count = entry.detections.filter((d) => d.type === type).length;
  const result = await withUpdate(entry.ds.name, ({ onProgress }) =>
    setTreatment(type, choice, { onProgress })
  );
  refreshHook();
  if (result && result.cancelled) return;
  showToast(
    count +
      ' ' +
      cat.label.toLowerCase() +
      ' items will now use ' +
      (TREATMENT_LABELS[choice] || choice) +
      '.',
    { duration: 8000, undo: true }
  );
}

function renderRailPeople(entry, groups) {
  const items = R.catalog.filter(
    (cat) => cat.prefix != null && (groups.get(cat.type) || []).length > 0
  );
  if (items.length === 0) return null;
  const section = h('section', {
    'data-testid': 'rail-people',
    class: 'rail-group',
  });
  section.appendChild(h('h3', { text: 'People and contact details' }));
  for (const cat of items) {
    const dets = groups.get(cat.type);
    const open = openRailKey === cat.type;
    const treatment = treatmentOf(cat.type, state.treatments, R);
    const example = dets.find((d) => d.status === 'applied') || dets[0];
    const head = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-quiet rail-type-head',
        'data-testid': 'rail-type-head',
        'aria-expanded': open ? 'true' : 'false',
        'aria-controls': 'rail-type-body-' + cat.type,
        onclick: () => {
          openRailKey = openRailKey === cat.type ? null : cat.type;
          refreshHook();
        },
      },
      [
        h('span', { class: 'rail-label', text: cat.label }),
        h('span', { class: 'rail-count', 'data-testid': 'rail-count', text: fmt(dets.length) }),
        h('code', {
          class: 'rail-example',
          'data-testid': 'rail-example',
          text: replacementFor(example, treatment, R),
        }),
      ]
    );
    const body = h(
      'div',
      {
        'data-testid': 'rail-type-body',
        id: 'rail-type-body-' + cat.type,
        hidden: !open,
      },
      [
        renderTreatmentSeg(cat.type, entry),
        h('p', {
          'data-testid': 'treatment-note',
          class: 'treatment-note',
          text: TREATMENT_NOTE[treatment],
        }),
      ]
    );
    section.appendChild(
      h(
        'div',
        {
          'data-testid': 'rail-type',
          'data-type': cat.type,
          'data-open': open ? 'true' : 'false',
        },
        [head, body]
      )
    );
  }
  return section;
}

function renderRailNumbers(entry, groups) {
  const items = R.catalog.filter(
    (cat) => cat.prefix == null && (groups.get(cat.type) || []).length > 0
  );
  if (items.length === 0) return null;
  const section = h('section', {
    'data-testid': 'rail-numbers',
    class: 'rail-group',
  });
  section.appendChild(h('h3', { text: 'Numbers and secrets' }));
  section.appendChild(
    h('p', {
      class: 'rail-caption',
      text: 'These are never swapped for placeholders.',
    })
  );
  const list = h('div', { class: 'rail-number-list' });
  for (const cat of items) {
    const dets = groups.get(cat.type);
    const open = openRailKey === cat.type;
    const treatment = treatmentOf(cat.type, state.treatments, R);
    const text =
      cat.label + ' ' + fmt(dets.length) + ', ' + (RAIL_WORD[treatment] || treatment);
    const children = [];
    if (cat.allowed.length > 1) {
      children.push(
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-quiet rail-chip',
            'data-testid': 'rail-chip',
            'data-type': cat.type,
            'aria-expanded': open ? 'true' : 'false',
            onclick: () => {
              openRailKey = openRailKey === cat.type ? null : cat.type;
              refreshHook();
            },
          },
          [text]
        )
      );
      if (open) children.push(renderTreatmentSeg(cat.type, entry));
    } else {
      children.push(
        h(
          'span',
          {
            class: 'rail-chip is-static',
            'data-testid': 'rail-chip',
            'data-type': cat.type,
          },
          [text]
        )
      );
    }
    list.appendChild(h('div', { class: 'rail-number-item' }, children));
  }
  section.appendChild(list);
  return section;
}

function renderRailTools(entry) {
  const children = [
    h(
      'button',
      {
        id: 'term-open',
        'data-testid': 'term-open',
        type: 'button',
        class: 'btn btn-quiet',
        onclick: () => openTermDialog(''),
      },
      ['Add a word to always remove']
    ),
    h('p', {
      class: 'rail-hint',
      text: 'Or select any text in your data and choose Remove this.',
    }),
  ];
  if (entry.ds.kind !== 'text') {
    children.push(
      h(
        'button',
        {
          id: 'columns-open',
          'data-testid': 'columns-open',
          type: 'button',
          class: 'btn btn-quiet',
          onclick: () => {
            columnsSheetOpen = true;
            refreshHook();
          },
        },
        ['Column settings']
      )
    );
  }
  return h('section', { 'data-testid': 'rail-tools', class: 'rail-tools' }, children);
}

function renderColumnsSheet(entry) {
  const sheet = h(
    'div',
    {
      id: 'columns-sheet',
      'data-testid': 'columns-sheet',
      class: 'overlay',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'columns-sheet-title',
    },
    []
  );
  sheet.addEventListener('click', (e) => {
    if (e.target !== sheet) return;
    columnsSheetOpen = false;
    refreshHook();
  });
  const inner = h('div', { class: 'sheet' });
  inner.appendChild(h('h2', { id: 'columns-sheet-title', text: 'Column settings' }));

  for (const c of entry.columns) {
    const key = columnKey(c);
    const stored = state.modes[entry.ds.id] || {};
    const selected = Object.prototype.hasOwnProperty.call(stored, key) ? c.mode : 'auto';

    const select = h(
      'select',
      {
        class: 'column-mode',
        'data-testid': 'column-mode',
        'data-col': key,
        'aria-label': 'How to handle ' + c.name,
        onchange: async (e) => {
          const previousMode = selected;
          const columnName = c.name;
          const nextMode = e.target.value;
          const result = await withUpdate(entry.ds.name, ({ onProgress }) =>
            setColumnMode(entry, key, nextMode, { onProgress })
          );
          refreshHook();
          if (nextMode === 'SKIP' && !(result && result.cancelled)) {
            showToast(columnName + ' will be left as is.', { duration: 8000, undo: true });
          }
          void previousMode;
        },
      },
      COLUMN_OPTIONS.map((opt) =>
        h('option', {
          value: opt.value,
          text: opt.label,
          title: opt.title,
          selected: opt.value === selected,
        })
      )
    );
    select.value = selected;
    const selectedOpt = COLUMN_OPTIONS.find((opt) => opt.value === selected);
    if (selectedOpt) select.title = selectedOpt.title;
    select.addEventListener('change', () => {
      const next = COLUMN_OPTIONS.find((opt) => opt.value === select.value);
      if (next) select.title = next.title;
    });

    inner.appendChild(
      h('div', { class: 'column-row', 'data-testid': 'column-row', 'data-col': key }, [
        h('span', { class: 'column-name', text: c.name }),
        h('span', { class: 'column-chip', 'data-testid': 'column-chip', text: chipText(c.mode) }),
        select,
      ])
    );
  }

  inner.appendChild(
    h(
      'button',
      {
        'data-testid': 'columns-sheet-close',
        type: 'button',
        class: 'btn btn-secondary',
        onclick: () => {
          columnsSheetOpen = false;
          refreshHook();
        },
      },
      ['Close']
    )
  );
  sheet.appendChild(inner);
  return sheet;
}

// ---------- Toolbar and pager ----------

function renderPager(total, { disabled = false } = {}) {
  const maxPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, state.page || 1), maxPage);
  state.page = page;
  const start = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const end = Math.min(page * PAGE_SIZE, total);

  const prev = h(
    'button',
    {
      id: 'page-prev',
      'data-testid': 'page-prev',
      type: 'button',
      class: 'btn btn-quiet',
      disabled: disabled || page <= 1,
      onclick: () => {
        state.page = Math.max(1, state.page - 1);
        refreshHook();
      },
    },
    ['Previous']
  );

  const next = h(
    'button',
    {
      id: 'page-next',
      'data-testid': 'page-next',
      type: 'button',
      class: 'btn btn-quiet',
      disabled: disabled || page >= maxPage,
      onclick: () => {
        state.page = Math.min(maxPage, state.page + 1);
        refreshHook();
      },
    },
    ['Next']
  );

  return {
    page,
    start,
    end,
    element: h('div', { class: 'pager' }, [
      prev,
      h('span', {
        id: 'page-info',
        'data-testid': 'page-info',
        text: 'Rows ' + fmt(start) + '\u2013' + fmt(end) + ' of ' + fmt(total),
      }),
      next,
    ]),
  };
}

// ---------- Cell rendering ----------

function detectionsForCell(entry, row, col) {
  const list = entry.byCell && entry.byCell.get(cellKey(row, col));
  return list || [];
}

function appendSegments(td, value, dets, clean) {
  const text = value == null ? '' : String(value);
  const ordered = dets.slice().sort((a, b) => a.start - b.start || a.end - b.end);
  let cursor = 0;
  for (const d of ordered) {
    if (d.start < cursor) continue;
    if (d.start > cursor) td.appendChild(document.createTextNode(text.slice(cursor, d.start)));
    if (clean && d.status === 'applied') {
      const treatment = treatmentOf(d.type, state.treatments, R);
      if (treatment !== 'keep') {
        td.appendChild(
          h(
            'span',
            {
              class: 'out',
              'data-testid': 'out',
              'data-type': d.type,
            },
            [replacementFor(d, treatment, R)]
          )
        );
        cursor = Math.max(cursor, d.end);
        continue;
      }
    }
    if (d.start >= d.end) continue;
    td.appendChild(makeMark(d, { text: text.slice(d.start, d.end), onOpen: openHandler }));
    cursor = Math.max(cursor, d.end);
  }
  if (cursor < text.length) td.appendChild(document.createTextNode(text.slice(cursor)));
}

// Shared highlight element used by table cells and document panes.
export function makeMark(det, { text = null, onOpen = null } = {}) {
  const body = text == null ? String(det.value == null ? '' : det.value) : String(text);
  const mark = h(
    'mark',
    {
      class: 'hl',
      'data-testid': 'hl',
      'data-id': det.id,
      'data-type': det.type,
      'data-conf': det.confidence,
      'data-status': det.status,
      'data-tag': SHORT_TYPE_TAG[det.type] || String(det.type),
      'data-detection': det.id,
      tabindex: '0',
      role: 'button',
      'aria-label': typeLabel(det.type) + ', ' + confidenceLabel(det.confidence) + ' confidence',
      title: (det.label || typeLabel(det.type)) + ' \u00b7 ' + det.confidence + ' confidence',
    },
    [body]
  );
  mark.addEventListener('click', () => {
    if (onOpen) onOpen(det, mark);
  });
  mark.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (onOpen) onOpen(det, mark);
  });
  return mark;
}

// ---------- Table preview (CSV / TSV) ----------

function visibleRowNumbers(entry) {
  const shape = tableShape(entry.ds);
  const numbers = shape.rows.map((_, i) => i + 1);
  if (!state.filterChanged) return numbers;
  return numbers.filter((n) => entry.changedRows && entry.changedRows.has(n));
}

function renderTable(entry) {
  const shape = tableShape(entry.ds);
  const clean = state.view === 'clean';
  const rows = visibleRowNumbers(entry);
  const pager = renderPager(rows.length);
  const visible = rows.slice((pager.page - 1) * PAGE_SIZE, pager.page * PAGE_SIZE);

  const modeFor = (col) => {
    const c = entry.columns.find((x) => x.index === col);
    return c ? c.mode : null;
  };

  const table = h('table', {
    id: 'grid',
    'data-testid': 'grid',
    class: 'grid',
    'aria-label': 'Table of rows',
    tabindex: '-1',
  });

  const headCells = shape.names.map((name, col) => {
    const skipped = modeFor(col) === 'SKIP';
    const children = [document.createTextNode(name)];
    if (skipped) {
      children.push(
        h('span', {
          class: 'col-mode-note',
          'data-testid': 'col-not-changed',
          text: 'Not changed',
        })
      );
    }
    return h(
      'th',
      {
        scope: 'col',
        class: 'grid-head' + (col === 0 ? ' grid-first' : '') + (skipped ? ' is-skipped' : ''),
      },
      children
    );
  });
  const thead = h('thead', {}, [h('tr', {}, headCells)]);
  const tbody = h('tbody', {});

  for (const rowNo of visible) {
    const row = shape.rows[rowNo - 1] || [];
    const tr = h('tr', { 'data-row': String(rowNo) });
    for (let col = 0; col < shape.width; col += 1) {
      const mode = modeFor(col);
      const td = h('td', {
        'data-row': String(rowNo),
        'data-col': String(col),
        'data-col-mode': mode == null ? '' : String(mode),
        class: (col === 0 ? 'grid-first' : '') + (mode === 'SKIP' ? ' is-skipped' : ''),
      });
      const full = row[col] == null ? '' : String(row[col]);
      if (full.length > 40 || full.includes('\n')) {
        td.setAttribute('title', full);
        td.setAttribute('tabindex', '0');
      }
      const clamp = h('div', { class: 'cell-clamp' });
      const dets = detectionsForCell(entry, rowNo, col);
      appendSegments(clamp, row[col], dets, clean);
      td.appendChild(clamp);
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }

  table.appendChild(thead);
  table.appendChild(tbody);

  return h('div', { class: 'grid-block' }, [
    h('div', { class: 'grid-wrap grid-wrap--table' }, [table]),
    pager.element,
  ]);
}

// ---------- Document preview (text, JSON, JSON Lines) ----------

function renderDocument(entry, onOpen) {
  const truncated = docTruncated(entry);
  const parts = [];
  if (truncated) {
    parts.push(
      h('p', {
        id: 'doc-truncated',
        'data-testid': 'doc-truncated',
        class: 'doc-truncated',
        text: truncated,
      })
    );
  }
  if (state.view === 'split') {
    parts.push(
      h('div', { id: 'doc-split', 'data-testid': 'doc-split', class: 'doc-split' }, [
        h('div', { class: 'doc-pane' }, [
          h('div', { class: 'doc-pane-label', text: 'Original' }),
          h('div', { class: 'grid-wrap' }, [
            renderDocPane(entry, { testid: 'doc-original', onOpen }),
          ]),
        ]),
        h('div', { class: 'doc-pane' }, [
          h('div', { class: 'doc-pane-label', text: 'Cleaned' }),
          h('div', { class: 'grid-wrap' }, [
            renderDocPane(entry, { clean: true, testid: 'doc-clean', onOpen }),
          ]),
        ]),
      ])
    );
  } else {
    parts.push(
      h('div', { class: 'grid-wrap' }, [
        renderDocPane(entry, { clean: state.view === 'clean', testid: 'doc', onOpen }),
      ])
    );
  }
  return h('div', { class: 'grid-block' }, parts);
}

// ---------- Composition ----------

let refreshHook = () => {};

let stepHandlers = null;

export function setReviewStepHandlers(handlers) {
  stepHandlers = handlers || null;
}
let openHandler = null;
let pendingFocusId = null;
let optionalWalk = false;
let optionalSkippedFor = null;
let pendingFocus = null;

function detIdNumber(det) {
  const n = Number(String(det.id || '').replace(/^\D+/, ''));
  return Number.isFinite(n) ? n : 0;
}

let railOpen = false;
let openRailKey = null;
let columnsSheetOpen = false;
let lastRailFileId = null;
let railEscapeHandler = null;
let railMedia = null;
let railMediaHandler = null;

function firstFocusable(container) {
  const els = container.querySelectorAll(
    'button, select, input, a[href], [tabindex]:not([tabindex="-1"])'
  );
  for (const el of els) {
    if (el.hidden || el.closest('[hidden]')) continue;
    if (el.getAttribute('aria-hidden') === 'true') continue;
    return el;
  }
  return null;
}

export function renderReviewStep(entry, refresh) {
  if (typeof refresh === 'function') refreshHook = refresh;
  const isText = entry.ds.kind === 'text';
  const isTable = entry.ds.kind === 'csv' || entry.ds.kind === 'tsv';
  if (lastRailFileId !== entry.ds.id) {
    lastRailFileId = entry.ds.id;
    railOpen = false;
    openRailKey = null;
    columnsSheetOpen = false;
    optionalWalk = false;
    optionalSkippedFor = null;
  }

  const body = h('div', { class: 'review-body' });

  const onOpen = (det, el) =>
    openDetectionPopover(det, el, {
      entry,
      onChange: () => {
        pendingFocusId = det.id;
        refreshHook();
      },
    });
  openHandler = onOpen;

  const total = entry.detections.length;
  const mustDecide = canExport(entry.detections, R).mustDecide || 0;
  const handled = total - mustDecide;
  const railSummary = h(
    'button',
    {
      id: 'rail-summary',
      'data-testid': 'rail-summary',
      type: 'button',
      class: 'rail-summary',
      'aria-controls': 'rail',
      'aria-expanded': 'false',
    },
    [
      fmt(total) +
        (total === 1 ? ' detail found, ' : ' details found, ') +
        fmt(handled) +
        ' handled',
    ]
  );

  const groups = groupByType(entry.detections);
  const railChildren = [renderRailIntro(entry)];
  const people = renderRailPeople(entry, groups);
  if (people) railChildren.push(people);
  const numbers = renderRailNumbers(entry, groups);
  if (numbers) railChildren.push(numbers);
  railChildren.push(renderRailTools(entry));
  if (columnsSheetOpen && !isText) railChildren.push(renderColumnsSheet(entry));
  const rail = h(
    'aside',
    {
      id: 'rail',
      'data-testid': 'rail',
      class: 'rail' + (railOpen ? ' is-open' : ''),
      'aria-label': 'What we found',
    },
    railChildren
  );

  const railBackdrop = h('div', {
    id: 'rail-backdrop',
    'data-testid': 'rail-backdrop',
    class: 'rail-backdrop',
    hidden: !railOpen,
  });

  function openRail() {
    railOpen = true;
    rail.classList.add('is-open');
    railBackdrop.hidden = false;
    railSummary.setAttribute('aria-expanded', 'true');
    const first = firstFocusable(rail);
    if (first) first.focus();
  }

  function closeRail({ focusSummary = false } = {}) {
    if (!railOpen) return;
    railOpen = false;
    rail.classList.remove('is-open');
    railBackdrop.hidden = true;
    railSummary.setAttribute('aria-expanded', 'false');
    if (focusSummary) railSummary.focus();
  }

  railSummary.addEventListener('click', () => {
    if (railOpen) closeRail({ focusSummary: true });
    else openRail();
  });
  railBackdrop.addEventListener('click', () => closeRail({ focusSummary: true }));

  if (railEscapeHandler) document.removeEventListener('keydown', railEscapeHandler);
  railEscapeHandler = (event) => {
    if (event.key !== 'Escape') return;
    if (columnsSheetOpen) {
      event.preventDefault();
      columnsSheetOpen = false;
      refreshHook();
      return;
    }
    if (railOpen) {
      event.preventDefault();
      closeRail({ focusSummary: true });
    }
  };
  document.addEventListener('keydown', railEscapeHandler);

  if (railMedia && railMediaHandler) railMedia.removeEventListener('change', railMediaHandler);
  if (typeof window.matchMedia === 'function') {
    railMedia = window.matchMedia('(max-width: 1179.98px)');
    railMediaHandler = () => {
      if (!railMedia.matches) {
        railOpen = false;
        rail.classList.remove('is-open');
        railBackdrop.hidden = true;
        railSummary.setAttribute('aria-expanded', 'false');
      }
    };
    railMedia.addEventListener('change', railMediaHandler);
  }

  // ----- Needs-you card -----
  const requiredPending = entry.detections
    .filter((d) => d.status === 'pending' && isRestricted(d.type))
    .slice()
    .sort((a, b) => detIdNumber(a) - detIdNumber(b));
  const optionalPending = entry.detections
    .filter((d) => d.status === 'pending' && !isRestricted(d.type))
    .slice()
    .sort((a, b) => detIdNumber(a) - detIdNumber(b));
  if (requiredPending.length > 0) optionalWalk = false;
  const undoI = undoInfo();
  const canUndo = Boolean(
    undoI && undoI.kind === 'decision' && undoI.entryId === entry.ds.id
  );
  let cardMode = null;
  let cardItems = [];
  if (requiredPending.length > 0) {
    cardMode = 'required';
    cardItems = requiredPending;
  } else if (optionalWalk) {
    if (optionalPending.length > 0) {
      cardMode = 'optional';
      cardItems = optionalPending;
    } else {
      optionalWalk = false;
    }
  } else if (canUndo) {
    cardMode = 'done';
  }

  const onDecide = async (det, action) => {
    const result = await withUpdate(entry.ds.name, ({ onProgress }) =>
      decideOn(entry, det.id, action, { onProgress })
    );
    if (result && result.cancelled) return;
    hideToast();
    const req = entry.detections.filter(
      (d) => d.status === 'pending' && isRestricted(d.type)
    );
    const opt = entry.detections.filter(
      (d) => d.status === 'pending' && !isRestricted(d.type)
    );
    if (req.length > 0) pendingFocus = 'decide-change';
    else if (cardMode === 'required') pendingFocus = 'download-clean';
    else if (cardMode === 'optional' && opt.length > 0) pendingFocus = 'decide-change';
    else if (cardMode === 'optional') {
      optionalWalk = false;
      const info = undoInfo();
      pendingFocus =
        info && info.kind === 'decision' && info.entryId === entry.ds.id
          ? 'decide-undo'
          : 'download-clean';
    } else pendingFocus = 'download-clean';
    refreshHook();
  };
  const onUndo = async () => {
    pendingFocus = 'decide-change';
    await undoLastChange();
    refreshHook();
  };
  const onSkip = () => {
    optionalWalk = false;
    optionalSkippedFor = entry.ds.id;
    pendingFocus = 'download-clean';
    refreshHook();
  };

  let card = null;
  if (cardMode) {
    card = renderNeedsYou(entry, {
      mode: cardMode,
      items: cardItems,
      canUndo,
      onDecide,
      onUndo,
      onSkip,
    });
    if (card) {
      const shown = cardItems[0] || null;
      card.addEventListener('keydown', (e) => {
        if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
        const tag = e.target && e.target.tagName ? String(e.target.tagName).toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
        if (e.key === 'Escape') {
          e.preventDefault();
          const target =
            document.getElementById('grid') ||
            document.getElementById('doc') ||
            document.getElementById('doc-clean') ||
            document.getElementById('doc-original');
          if (target) target.focus();
          return;
        }
        if (cardMode === 'required' || cardMode === 'optional') {
          if ((e.key === 'c' || e.key === 'C') && shown) {
            e.preventDefault();
            onDecide(shown, 'apply');
          } else if ((e.key === 'k' || e.key === 'K') && shown) {
            e.preventDefault();
            onDecide(shown, 'ignore');
          }
        }
      });
    }
  }

  // ----- Preview -----
  const previewChildren = [];
  if (card) previewChildren.push(card);
  previewChildren.push(h('ul', { id: 'file-warnings', 'data-testid': 'file-warnings', hidden: true }));
  previewChildren.push(
    h('p', { id: 'header-only-note', 'data-testid': 'header-only-note', class: 'file-note', hidden: true })
  );
  previewChildren.push(h('p', { id: 'language-warning', 'data-testid': 'language-warning', hidden: true }));
  previewChildren.push(
    h('p', {
      id: 'saved-choices-note',
      'data-testid': 'saved-choices-note',
      class: 'saved-choices-note',
      hidden: true,
    })
  );
  previewChildren.push(
    h('details', { id: 'coverage-note', 'data-testid': 'coverage-note' }, [
      h('summary', { text: "What Simple PII doesn't check" }),
      h('ul', {}, (R.notices.notChecked || []).map((line) => h('li', { text: line }))),
      h('p', { text: R.notices.noFindingsWarning }),
    ])
  );

  let filterChanged = null;
  if (isTable) {
    filterChanged = h('input', {
      type: 'checkbox',
      id: 'filter-changed',
      'data-testid': 'filter-changed',
      checked: Boolean(state.filterChanged),
      onchange: (e) => {
        state.filterChanged = Boolean(e.target.checked);
        state.page = 1;
        refreshHook();
      },
    });
  }
  const skipToTable = h(
    'button',
    {
      id: 'skip-to-table',
      'data-testid': 'skip-to-table',
      type: 'button',
      class: 'skip-to-table btn btn-quiet',
      hidden: !isTable,
      onclick: () => {
        const grid = document.getElementById('grid');
        if (!grid) return;
        grid.setAttribute('tabindex', '-1');
        grid.focus();
      },
    },
    ['Skip to table']
  );
  const previewNote = h('div', { id: 'preview-note', 'data-testid': 'preview-note' }, [
    skipToTable,
    isTable
      ? h('label', { class: 'filter-label' }, [filterChanged, ' Only rows with changes'])
      : null,
  ]);
  if (optionalPending.length > 0 && !optionalWalk && optionalSkippedFor !== entry.ds.id) {
    const offer = renderOptionalOffer(entry, optionalPending, () => {
      optionalWalk = true;
      pendingFocus = 'decide-change';
      refreshHook();
    });
    if (offer) previewNote.appendChild(offer);
  }
  previewChildren.push(previewNote);
  if (isTable) previewChildren.push(renderTable(entry));
  else previewChildren.push(renderDocument(entry, onOpen));

  const preview = h(
    'div',
    { id: 'preview', 'data-testid': 'preview', class: 'preview' },
    previewChildren
  );

  const reviewLayout = h('div', { class: 'review-layout' }, [
    railSummary,
    rail,
    railBackdrop,
    preview,
  ]);
  body.appendChild(reviewLayout);

  const fragment = document.createDocumentFragment();
  fragment.appendChild(body);
  setTimeout(() => {
    if (pendingFocus) {
      const token = pendingFocus;
      pendingFocus = null;
      const isIdToken =
        token === 'grid' ||
        token === 'doc' ||
        token === 'doc-clean' ||
        token === 'doc-original';
      const target = isIdToken
        ? document.getElementById(token)
        : document.querySelector('[data-testid="' + token + '"]');
      if (target && target.offsetParent !== null) target.focus();
    }
    if (!pendingFocusId) return;
    const id = pendingFocusId;
    pendingFocusId = null;
    const el = document.querySelector('[data-testid="hl"][data-id="' + id + '"]');
    if (el) el.focus();
  }, 0);
  return fragment;
}

export function cleanedText(entry) {
  if (!entry) return '';
  return renderDataset(entry.ds, entry.detections, state.treatments, R);
}

export function refreshReview() {
  refreshHook();
}
