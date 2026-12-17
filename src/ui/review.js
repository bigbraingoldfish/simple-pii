// Review step: findings panel, columns panel, toolbar, and highlighted preview.
import { h, clear, fmt } from './dom.js';
import { R, state, setTreatment, setColumnMode } from './store.js';
import { canExport } from '../engine/report.js';
import { tableShape, cellKey } from '../engine/scan.js';
import { treatmentOf, replacementFor, renderDataset } from '../engine/treat.js';
import { openDetectionPopover } from './popover.js';
import { withUpdate } from './update.js';
import { renderDocPane, docTruncated } from './doc.js';
import { renderCheckBar } from './check.js';
import { showToast } from './toast.js';

export const PAGE_SIZE = 50;

const TREATMENT_LABELS = {
  placeholder: 'Placeholder',
  mask: 'Mask',
  remove: 'Remove',
  keep: 'Keep',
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

// ---------- Findings panel ----------

export function renderFindingsPanel(entry) {
  const total = entry.detections.length;
  const groups = groupByType(entry.detections);
  const panel = h('section', {
    id: 'findings-panel',
    'data-testid': 'findings-panel',
    class: 'findings-panel',
    'aria-label': 'What we found',
  });

  panel.appendChild(h('h2', { text: 'What we found' }));
  const body = h('div', { class: 'panel-body', id: 'findings-panel-body' });
  panel.appendChild(body);
  body.appendChild(
    h('p', {
      id: 'findings-summary',
      'data-testid': 'findings-summary',
      text:
        fmt(total) +
        (total === 1 ? ' item' : ' items') +
        ' in ' +
        fmt(groups.size) +
        (groups.size === 1 ? ' type' : ' types'),
    })
  );

  if (total === 0) {
    body.appendChild(
      h('p', {
        id: 'no-findings',
        'data-testid': 'no-findings',
        text: "We didn't find anything we check for.",
      })
    );
    body.appendChild(h('p', { class: 'no-findings-warning', text: R.notices.noFindingsWarning }));
    return panel;
  }

  for (const cat of R.catalog) {
    const dets = groups.get(cat.type);
    if (!dets || dets.length === 0) continue;
    const treatment = treatmentOf(cat.type, state.treatments, R);

    const select = h(
      'select',
      {
        class: 'treatment-select',
        'data-testid': 'treatment-select',
        'data-type': cat.type,
        'aria-label': 'How to change ' + cat.label,
        onchange: async (e) => {
          const previous = treatmentOf(cat.type, state.treatments, R);
          const choice = e.target.value;
          const count = dets.length;
          const result = await withUpdate(entry.ds.name, ({ onProgress }) =>
            setTreatment(cat.type, choice, { onProgress })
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
            {
              duration: 8000,
              undo: async () => {
                await withUpdate(entry.ds.name, ({ onProgress }) =>
                  setTreatment(cat.type, previous, { onProgress })
                );
                refreshHook();
              },
            }
          );
        },
      },
      cat.allowed.map((t) =>
        h('option', { value: t, text: TREATMENT_LABELS[t] || t, selected: t === treatment })
      )
    );
    select.value = treatment;

    const example = dets.find((d) => d.status === 'applied') || dets[0];
    const exTreatment = treatmentOf(example.type, state.treatments, R);
    const exampleText =
      String(example.value) + ' \u2192 ' + replacementFor(example, exTreatment, R);

    const row = h(
      'div',
      { class: 'type-row', 'data-testid': 'type-row', 'data-type': cat.type },
      [
        h('span', {
          class: 'type-dot',
        }),
        h('span', { class: 'type-label', text: cat.label }),
        h('span', {
          class: 'type-count',
          'data-testid': 'type-count',
          text: fmt(dets.length),
        }),
        select,
        cat.restricted
          ? h('span', {
              class: 'type-lock',
              'data-testid': 'type-lock',
              title: 'Card, bank, password, and government ID values can only be masked or removed.',
              text: 'Always removed',
            })
          : null,
        h('code', {
          class: 'type-example',
          'data-testid': 'type-example',
          text: exampleText,
        }),
      ]
    );
    body.appendChild(row);
  }

  return panel;
}

// ---------- Columns panel ----------

function chipText(mode) {
  if (mode === 'SKIP') return 'Skipped';
  if (mode === 'TEXT') return 'Scanned as text';
  return typeLabel(mode);
}

export function renderColumnsPanel(entry) {
  const ds = entry.ds;
  const panel = h('section', {
    id: 'columns-panel',
    'data-testid': 'columns-panel',
    class: 'columns-panel',
    'aria-label': 'Columns',
  });
  panel.appendChild(h('h2', { text: ds.kind === 'csv' || ds.kind === 'tsv' ? 'Columns' : 'Fields' }));
  const body = h('div', { class: 'panel-body', id: 'columns-panel-body' });
  panel.appendChild(body);

  for (const c of entry.columns) {
    const key = columnKey(c);
    const stored = state.modes[ds.id] || {};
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
            showToast(columnName + ' will be left as is.', {
              duration: 8000,
              undo: async () => {
                await withUpdate(entry.ds.name, ({ onProgress }) =>
                  setColumnMode(entry, key, previousMode, { onProgress })
                );
                refreshHook();
              },
            });
          }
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

    body.appendChild(
      h('div', { class: 'column-row', 'data-testid': 'column-row', 'data-col': key }, [
        h('span', { class: 'column-name', text: c.name }),
        h('span', { class: 'column-chip', 'data-testid': 'column-chip', text: chipText(c.mode) }),
        select,
      ])
    );
  }

  return panel;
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

let railOpen = false;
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
  }

  const body = h('div', { class: 'review-body' });
  body.appendChild(renderCheckBar(entry, refresh));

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

  const railChildren = [renderFindingsPanel(entry)];
  if (!isText) railChildren.push(renderColumnsPanel(entry));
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
    if (event.key === 'Escape' && railOpen) {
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

  // ----- Preview -----
  const previewChildren = [];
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
