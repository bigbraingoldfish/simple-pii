// Review step: findings panel, columns panel, toolbar, and highlighted preview.
import { h, clear, fmt } from './dom.js';
import { R, state, setTreatment, setColumnMode, mustDecideCount } from './store.js';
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

  const noticeList = h(
    'ul',
    {},
    (R.notices.notChecked || []).map((line) => h('li', { text: line }))
  );
  body.appendChild(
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

  const skipToTable = h(
    'button',
    {
      id: 'skip-to-table',
      'data-testid': 'skip-to-table',
      type: 'button',
      class: 'skip-to-table',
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

  return h('div', { id: 'review-toolbar', 'data-testid': 'review-toolbar', class: 'review-toolbar' }, [
    skipToTable,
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
      'data-tag': SHORT_TYPE_TAG[det.type] || String(det.type),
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

let panelOpen = { findings: null, columns: null };
let panelResizeHandler = null;
let panelApply = null;

function panelDefault(width) {
  return width >= 1400;
}

function togglePanel(key) {
  const current = panelOpen[key] == null ? panelDefault(window.innerWidth) : panelOpen[key];
  panelOpen[key] = !current;
  if (panelApply) panelApply();
}

export function renderReviewStep(entry, refresh) {
  if (typeof refresh === 'function') refreshHook = refresh;
  const isText = entry.ds.kind === 'text';
  const isTable = entry.ds.kind === 'csv' || entry.ds.kind === 'tsv';
  const body = h('div', { class: 'review-body' });
  body.appendChild(renderCheckBar(entry, refresh));

  const findingsPanel = renderFindingsPanel(entry);
  const columnsPanel = isText ? null : renderColumnsPanel(entry);

  const findingsToggle = h(
    'button',
    {
      id: 'panel-toggle-findings',
      'data-testid': 'panel-toggle-findings',
      type: 'button',
      class: 'panel-toggle',
      'aria-expanded': 'false',
      'aria-controls': 'findings-panel-body',
      onclick: () => togglePanel('findings'),
    },
    ['What we found']
  );
  const columnsToggle = isText
    ? null
    : h(
        'button',
        {
          id: 'panel-toggle-columns',
          'data-testid': 'panel-toggle-columns',
          type: 'button',
          class: 'panel-toggle',
          'aria-expanded': 'false',
          'aria-controls': 'columns-panel-body',
          onclick: () => togglePanel('columns'),
        },
        [isTable ? 'Columns' : 'Fields']
      );
  const panelsBar = h('div', { class: 'panels-bar', 'data-testid': 'panels-bar' }, [
    findingsToggle,
    columnsToggle,
  ]);
  body.appendChild(panelsBar);
  body.appendChild(findingsPanel);
  if (columnsPanel) body.appendChild(columnsPanel);

  const panels = { findings: findingsPanel, columns: columnsPanel };
  const toggles = { findings: findingsToggle, columns: columnsToggle };
  panelApply = () => {
    for (const key of ['findings', 'columns']) {
      const panel = panels[key];
      if (!panel) continue;
      const panelBody = panel.querySelector('.panel-body');
      const btn = toggles[key];
      const open = panelOpen[key] == null ? panelDefault(window.innerWidth) : panelOpen[key];
      if (panelBody) panelBody.hidden = !open;
      // A collapsed panel shows nothing at all: the toggle above it is the only
      // affordance, so no empty bordered box is left behind.
      panel.hidden = !open;
      if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
  };
  panelApply();

  if (panelResizeHandler) window.removeEventListener('resize', panelResizeHandler);
  panelResizeHandler = () => {
    if (panelApply) panelApply();
  };
  window.addEventListener('resize', panelResizeHandler);

  const onOpen = (det, el) =>
    openDetectionPopover(det, el, {
      entry,
      onChange: () => {
        pendingFocusId = det.id;
        refreshHook();
      },
    });
  openHandler = onOpen;

  body.appendChild(renderToolbar(entry));
  if (isTable) body.appendChild(renderTable(entry));
  else body.appendChild(renderDocument(entry, onOpen));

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
