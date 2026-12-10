// Review step: findings panel, columns panel, toolbar, and highlighted preview.
import { h, clear, fmt } from './dom.js';
import { R, state, setTreatment, setColumnMode, mustDecideCount } from './store.js';
import { tableShape } from '../engine/scan.js';
import { treatmentOf, replacementFor, renderDataset } from '../engine/treat.js';
import { openDetectionPopover } from './popover.js';
import { renderDocPane, docTruncated } from './doc.js';
import { renderCheckBar } from './check.js';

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

function typeColor(type) {
  const entry = catalogEntry(type);
  return entry && entry.color ? entry.color : '#888888';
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
  panel.appendChild(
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
    panel.appendChild(
      h('p', {
        id: 'no-findings',
        'data-testid': 'no-findings',
        text: "We didn't find anything we check for.",
      })
    );
    panel.appendChild(h('p', { class: 'no-findings-warning', text: R.notices.noFindingsWarning }));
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
        onchange: (e) => {
          setTreatment(cat.type, e.target.value);
          refreshHook();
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
          style: { 'background-color': typeColor(cat.type) },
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
              text: 'locked',
            })
          : null,
        h('code', {
          class: 'type-example',
          'data-testid': 'type-example',
          text: exampleText,
        }),
      ]
    );
    panel.appendChild(row);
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
        onchange: (e) => {
          setColumnMode(entry, key, e.target.value);
          refreshHook();
        },
      },
      [
        h('option', {
          value: 'auto',
          text: 'Automatic (' + chipText(c.auto) + ')',
        }),
        ...R.catalog.map((cat) => h('option', { value: cat.type, text: cat.label })),
        h('option', { value: 'TEXT', text: 'Scan as text' }),
        h('option', { value: 'SKIP', text: 'Skip' }),
      ]
    );
    select.value = selected;

    panel.appendChild(
      h('div', { class: 'column-row', 'data-testid': 'column-row', 'data-col': key }, [
        h('span', { class: 'column-name', text: c.name }),
        h('span', { class: 'column-chip', 'data-testid': 'column-chip', text: chipText(c.mode) }),
        select,
      ])
    );
  }

  const noticeList = h(
    'ul',
    {},
    (R.notices.notChecked || []).map((line) => h('li', { text: line }))
  );
  panel.appendChild(
    h('details', { id: 'coverage-note', 'data-testid': 'coverage-note' }, [
      h('summary', { text: "What Simple PII doesn't check" }),
      noticeList,
      h('p', { text: R.notices.noFindingsWarning }),
    ])
  );

  return panel;
}

// ---------- Toolbar and pager ----------

function renderToolbar(entry) {
  const isDoc =
    entry &&
    (entry.ds.kind === 'text' || entry.ds.kind === 'json' || entry.ds.kind === 'jsonl');
  const isTable = entry && (entry.ds.kind === 'csv' || entry.ds.kind === 'tsv');

  const original = h(
    'button',
    {
      id: 'view-original',
      'data-testid': 'view-original',
      type: 'button',
      'aria-pressed': state.view === 'original' ? 'true' : 'false',
      onclick: () => {
        state.view = 'original';
        refreshHook();
      },
    },
    ['Original']
  );

  const clean = h(
    'button',
    {
      id: 'view-clean',
      'data-testid': 'view-clean',
      type: 'button',
      'aria-pressed': state.view === 'clean' ? 'true' : 'false',
      onclick: () => {
        state.view = 'clean';
        refreshHook();
      },
    },
    ['Cleaned']
  );

  const split = h(
    'button',
    {
      id: 'view-split',
      'data-testid': 'view-split',
      type: 'button',
      'aria-pressed': state.view === 'split' ? 'true' : 'false',
      onclick: () => {
        state.view = 'split';
        refreshHook();
      },
    },
    ['Side by side']
  );

  const filter = h('input', {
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

  const decideCount = mustDecideCount(entry);
  const goLabel =
    decideCount > 0
      ? 'Decide on ' + decideCount + (decideCount === 1 ? ' item' : ' items') + ' first'
      : 'Next: Export';
  const goExport = h(
    'button',
    {
      id: 'go-export',
      'data-testid': 'go-export',
      type: 'button',
      class: 'button-primary',
      'aria-label': decideCount > 0 ? goLabel + ', then export' : 'Next: Export',
      onclick: () => {
        const n = mustDecideCount(entry);
        if (n > 0) {
          if (stepHandlers && stepHandlers.onOpenCheck) stepHandlers.onOpenCheck();
        } else if (stepHandlers && stepHandlers.onExport) {
          stepHandlers.onExport();
        }
      },
    },
    [goLabel]
  );

  return h('div', { id: 'review-toolbar', 'data-testid': 'review-toolbar', class: 'review-toolbar' }, [
    h('div', { class: 'view-group', role: 'group', 'aria-label': 'View' }, [
      original,
      clean,
      isDoc ? split : null,
    ]),
    isTable ? h('label', { class: 'filter-label' }, [filter, ' Only rows with changes']) : null,
    h('span', { class: 'toolbar-spacer' }),
    goExport,
  ]);
}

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
  return entry.detections.filter((d) => d.row === row && d.col === col);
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
              style: { '--hl': typeColor(d.type) },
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
      'data-detection': det.id,
      tabindex: '0',
      role: 'button',
      'aria-label': typeLabel(det.type) + ', ' + confidenceLabel(det.confidence) + ' confidence',
      title: (det.label || typeLabel(det.type)) + ' \u00b7 ' + det.confidence + ' confidence',
      style: { '--hl': typeColor(det.type) },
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
  return numbers.filter((rowNo) =>
    entry.detections.some(
      (d) =>
        d.row === rowNo &&
        d.status === 'applied' &&
        treatmentOf(d.type, state.treatments, R) !== 'keep'
    )
  );
}

function renderTable(entry) {
  const shape = tableShape(entry.ds);
  const clean = state.view === 'clean';
  const rows = visibleRowNumbers(entry);
  const pager = renderPager(rows.length);
  const visible = rows.slice((pager.page - 1) * PAGE_SIZE, pager.page * PAGE_SIZE);

  const table = h('table', { id: 'grid', 'data-testid': 'grid', class: 'grid' });
  const thead = h('thead', {}, [
    h(
      'tr',
      {},
      shape.names.map((name) => h('th', { scope: 'col', text: name }))
    ),
  ]);
  const tbody = h('tbody', {});

  for (const rowNo of visible) {
    const row = shape.rows[rowNo - 1] || [];
    const tr = h('tr', { 'data-row': String(rowNo) });
    for (let col = 0; col < shape.width; col += 1) {
      const td = h('td', { 'data-row': String(rowNo), 'data-col': String(col) });
      const dets = detectionsForCell(entry, rowNo, col);
      appendSegments(td, row[col], dets, clean);
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }

  table.appendChild(thead);
  table.appendChild(tbody);

  return h('div', { class: 'grid-block' }, [
    h('div', { class: 'grid-wrap' }, [table]),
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

export function renderReviewStep(entry, refresh) {
  if (typeof refresh === 'function') refreshHook = refresh;
  const body = h('div', { class: 'review-body' });
  const main = h('div', { class: 'review-main' });
  main.appendChild(renderCheckBar(entry, refresh));

  const onOpen = (det, el) =>
    openDetectionPopover(det, el, {
      entry,
      onChange: () => {
        pendingFocusId = det.id;
        refreshHook();
      },
    });
  openHandler = onOpen;

  body.appendChild(renderFindingsPanel(entry));
  main.appendChild(renderColumnsPanel(entry));
  main.appendChild(renderToolbar(entry));
  if (entry.ds.kind === 'csv' || entry.ds.kind === 'tsv') main.appendChild(renderTable(entry));
  else main.appendChild(renderDocument(entry, onOpen));
  body.appendChild(main);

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
