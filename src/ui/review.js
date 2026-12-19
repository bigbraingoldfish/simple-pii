// Review step: findings panel, columns panel, toolbar, and highlighted preview.
import { h, clear, fmt, trapFocusTab } from './dom.js';
import {
  R,
  state,
  setTreatment,
  setColumnMode,
  decideOn,
  undoInfo,
  undoLastChange,
  isSavedTreatment,
} from './store.js';
import { canExport } from '../engine/report.js';
import { tableShape, cellKey } from '../engine/scan.js';
import {
  treatmentOf,
  replacementFor,
  renderDataset,
  maskValue,
  removeText,
  normalizeValue,
} from '../engine/treat.js';
import { openDetectionPopover } from './popover.js';
import { withUpdate } from './update.js';
import {
  renderDocPane,
  docTruncated,
  typeLines,
  typeRecords,
  typeValueCount,
} from './doc.js';
import { showToast, hideToast } from './toast.js';
import { renderNeedsYou, isRestricted, isOptionalNo } from './needs.js';
import { openTermDialog } from './terms.js';
import { openAboutSection } from './export.js';

export const PAGE_SIZE = 50;

const TREATMENT_LABELS = {
  placeholder: 'Placeholder',
  mask: 'Mask',
  remove: 'Remove',
  keep: 'Keep',
};

const TREATMENT_EFFECT = {
  placeholder:
    'Each different value gets its own label, the same in every file you clean in this tab. The AI can count and compare them, and you can put them back.',
  mask: 'Hides most of it, as shown. Different values can end up looking the same. Can\'t be put back.',
  remove: 'Every value becomes the same marker. The AI can\'t tell them apart. Can\'t be put back.',
  keep: 'Goes to the AI as written. You\'ll be asked to confirm before you copy or download.',
};

const TREATMENT_WORD = {
  placeholder: 'Placeholder',
  mask: 'Masked',
  remove: 'Removed',
  keep: 'Kept as written',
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

export const COLUMN_GROUPS = [
  {
    label: 'Find details automatically',
    options: [
      { value: 'auto', label: 'Auto (recommended)', title: 'Automatic \u2014 use the column name and its values' },
      { value: 'TEXT', label: 'Scan as free text', title: 'Scan every value in this column as free text' },
    ],
  },
  {
    label: 'Treat the whole column as',
    options: R.catalog.map((cat) => {
      const short = COLUMN_LABELS[cat.type] || cat.label;
      return { value: cat.type, label: short, title: short + ' \u2014 ' + cat.label };
    }),
  },
  {
    label: "Don't change this column",
    options: [
      {
        value: 'SKIP',
        label: 'Send as written (not checked)',
        title: 'Send this column as written, unchecked; you will be asked to confirm on each export',
      },
      {
        value: 'OMIT',
        label: 'Leave out of the download',
        title: 'Drop this column from the download, Copy text and the report',
      },
    ],
  },
];

export const COLUMN_OPTIONS = COLUMN_GROUPS.flatMap((group) => group.options);

function columnGroups(isTable) {
  return COLUMN_GROUPS.map((group, i) =>
    i === 2 && !isTable
      ? { ...group, options: group.options.filter((opt) => opt.value !== 'OMIT') }
      : group
  );
}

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
  if (mode === 'SKIP') return 'Not checked';
  if (mode === 'OMIT') return 'Left out';
  if (mode === 'TEXT') return 'Scanned as text';
  return 'Found: ' + typeLabel(mode);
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

function previewFor(type, treatment, first) {
  if (treatment === 'placeholder') return first.placeholder;
  if (treatment === 'mask') return maskValue(type, first.value);
  if (treatment === 'remove') return removeText(type, R);
  return first.value;
}

function renderTreatmentPanel(type, entry) {
  const cat = catalogEntry(type);
  if (!cat) return null;
  const current = treatmentOf(type, state.treatments, R);
  const first = entry.detections.find((d) => d.type === type);
  if (!first) return null;
  const seg = h(
    'div',
    {
      class: 'seg treatment-seg',
      'data-testid': 'treatment-seg',
      'data-type': type,
      role: 'radiogroup',
      'aria-label': 'How to change ' + cat.label,
    },
    cat.allowed.map((t) =>
      h(
        'button',
        {
          type: 'button',
          role: 'radio',
          'aria-checked': t === current ? 'true' : 'false',
          'data-testid': 'treatment-opt',
          'data-value': t,
          class: 'treatment-opt',
          onclick: () => changeTreatment(type, t, entry),
        },
        [
          h('span', {
            'data-testid': 'treatment-name',
            class: 'treatment-name',
            text: TREATMENT_LABELS[t] || t,
          }),
          h('code', {
            'data-testid': 'treatment-preview',
            class: 'treatment-preview',
            text: previewFor(type, t, first),
          }),
          h('span', {
            'data-testid': 'treatment-effect',
            class: 'treatment-effect',
            text: TREATMENT_EFFECT[t] || '',
          }),
        ]
      )
    )
  );
  const warning = renderMergeWarning(type, entry, current);
  const help = h('a', {
    id: 'treatment-help',
    'data-testid': 'treatment-help',
    class: 'treatment-help',
    href: '#/about',
    text: 'Which should I use?',
    onclick: (e) => {
      e.preventDefault();
      openAboutSection('choices');
    },
  });
  return h('div', { 'data-testid': 'treatment-panel', class: 'treatment-panel' }, [
    seg,
    warning,
    help,
  ]);
}

function renderMergeWarning(type, entry, treatment) {
  if (treatment !== 'mask' && treatment !== 'remove') return null;
  const applied = entry.detections.filter(
    (d) => d.type === type && d.status === 'applied'
  );
  const originals = new Set(applied.map((d) => normalizeValue(type, d.value, R)));
  let text = null;
  if (treatment === 'mask') {
    const byMasked = new Map();
    for (const d of applied) {
      const masked = maskValue(type, d.value);
      if (!byMasked.has(masked)) byMasked.set(masked, new Set());
      byMasked.get(masked).add(normalizeValue(type, d.value, R));
    }
    const m = Math.max(0, originals.size - byMasked.size);
    if (m === 0) return null;
    let worstMasked = null;
    let worstSize = 0;
    for (const [masked, set] of byMasked) {
      if (set.size > worstSize) {
        worstSize = set.size;
        worstMasked = masked;
      }
    }
    text =
      m +
      ' different values now look the same as another one, like ' +
      worstMasked +
      ' (' +
      worstSize +
      ' values). The AI will count them as one. Use Placeholder to keep them apart.';
  } else {
    const n = originals.size;
    if (n <= 1) return null;
    const marker = removeText(type, R);
    text = 'All ' + n + ' values now read ' + marker + ". The AI can't tell them apart.";
  }
  return h('div', { 'data-testid': 'merge-warning', class: 'merge-warning' }, [
    railIcon('warning'),
    h('span', { text }),
  ]);
}

async function changeTreatment(type, choice, entry) {
  const cat = catalogEntry(type);
  const previous = treatmentOf(type, state.treatments, R);
  if (choice === previous) return;
  void previous;
  const count = entry.detections.filter((d) => d.type === type).length;
  const files = state.datasets.length;
  const total = state.datasets.reduce(
    (sum, item) => sum + item.detections.filter((d) => d.type === type).length,
    0
  );
  const result = await withUpdate(entry.ds.name, ({ onProgress }) =>
    setTreatment(type, choice, { onProgress })
  );
  refreshHook();
  if (result && result.cancelled) return;
  const label = TREATMENT_LABELS[choice] || choice;
  const message =
    files >= 2
      ? cat.label +
        ' now uses ' +
        label +
        ' in all ' +
        files +
        ' files (' +
        total +
        ' values).'
      : count + ' ' + cat.label.toLowerCase() + ' items will now use ' + label + '.';
  showToast(message, { duration: 8000, undo: true });
}

function railCountNode(dets, treatment) {
  const n = dets.length;
  const counted = dets.filter((d) => !isOptionalNo(d));
  const k =
    treatment === 'keep'
      ? counted.length
      : counted.filter((d) => d.status === 'ignored').length;
  return h('span', { class: 'rail-count', 'data-testid': 'rail-count' }, [
    fmt(n) + ' found',
    k > 0
      ? h('span', {
          class: 'rail-count-kept',
          'data-testid': 'rail-count-kept',
          text: ', ' + fmt(k) + ' kept',
        })
      : null,
  ]);
}

function renderColorLegend() {
  return h('div', { id: 'color-legend', 'data-testid': 'color-legend', class: 'color-legend' }, [
    h('span', { class: 'legend-item' }, [
      h('span', { class: 'out legend-chip', 'aria-hidden': 'true', text: '[NAME_1]' }),
      h('span', { class: 'legend-word', text: 'Changed' }),
    ]),
    h('span', { class: 'legend-item' }, [
      h('span', {
        class: 'hl legend-mark',
        'data-status': 'pending',
        'aria-hidden': 'true',
        text: 'Dallas',
      }),
      h('span', { class: 'legend-word', text: 'Needs a look' }),
    ]),
    h('span', { class: 'legend-item' }, [
      h('span', { class: 'legend-word legend-kept', text: 'Kept as written' }),
    ]),
  ]);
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
    const selected = state.typeFilter === cat.type;
    const multi = cat.allowed.length > 1;
    const treatment = treatmentOf(cat.type, state.treatments, R);
    const example = dets.find((d) => d.status === 'applied') || dets[0];
    const headAttrs = {
      type: 'button',
      class: 'btn btn-quiet rail-type-head',
      'data-testid': 'rail-type-head',
      'data-type': cat.type,
      'aria-pressed': selected ? 'true' : 'false',
      'aria-expanded': selected && multi ? 'true' : 'false',
      onclick: () => selectRailType(cat.type),
    };
    if (multi) headAttrs['aria-controls'] = 'rail-type-body-' + cat.type;
    const headChildren = [
      h('span', { class: 'rail-label', text: cat.label }),
      railCountNode(dets, treatment),
      treatment === 'keep'
        ? h('span', { class: 'rail-kept', 'data-testid': 'rail-kept' }, [
            railIcon('warning'),
            h('span', {
              class: 'rail-kept-text',
              text: 'kept as written' + (isSavedTreatment(cat.type) ? ' (saved setting)' : ''),
            }),
          ])
        : h('code', {
            class: 'rail-example',
            'data-testid': 'rail-example',
            text: replacementFor(example, treatment, R),
          }),
    ];
    if (treatment !== 'keep') headChildren.push(railTreatmentNode(cat, treatment));
    const head = h('button', headAttrs, headChildren);
    const row = [head];
    if (selected && multi) {
      row.push(
        h(
          'div',
          {
            'data-testid': 'rail-type-body',
            id: 'rail-type-body-' + cat.type,
          },
          [renderTreatmentPanel(cat.type, entry)]
        )
      );
    }
    section.appendChild(
      h(
        'div',
        {
          'data-testid': 'rail-type',
          'data-type': cat.type,
          'data-open': selected ? 'true' : 'false',
        },
        row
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
    id: 'rail-numbers',
    'data-testid': 'rail-numbers',
    class: 'rail-group',
  });
  section.appendChild(h('h3', { text: 'Numbers and secrets' }));
  section.appendChild(
    h('p', {
      class: 'rail-caption',
      text: 'Card, bank, password, Social Security and National Insurance numbers never get placeholders, so they can never come back into an AI answer. Masked numbers keep the last 4 digits.',
    })
  );
  const list = h('div', { class: 'rail-number-list' });
  for (const cat of items) {
    const dets = groups.get(cat.type);
    const selected = state.typeFilter === cat.type;
    const treatment = treatmentOf(cat.type, state.treatments, R);
    const chip = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-quiet rail-chip',
        'data-testid': 'rail-chip',
        'data-type': cat.type,
        'aria-pressed': selected ? 'true' : 'false',
        onclick: () => selectRailType(cat.type),
      },
      (() => {
        const chipChildren = [
          h('span', { class: 'rail-label', text: cat.label }),
          railCountNode(dets, treatment),
        ];
        if (treatment === 'keep') {
          chipChildren.push(
            h('span', { class: 'rail-kept', 'data-testid': 'rail-kept' }, [
              railIcon('warning'),
              h('span', {
                class: 'rail-kept-text',
                text:
                  'kept as written' + (isSavedTreatment(cat.type) ? ' (saved setting)' : ''),
              }),
            ])
          );
        } else {
          chipChildren.push(railTreatmentNode(cat, treatment));
        }
        return chipChildren;
      })()
    );
    const children = [chip];
    if (selected && cat.allowed.length > 1) {
      children.push(renderTreatmentPanel(cat.type, entry));
    }
    list.appendChild(h('div', { class: 'rail-number-item' }, children));
  }
  section.appendChild(list);
  return section;
}

function railIcon(kind) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  const smallIcon = kind === 'warning' || kind === 'chevron';
  svg.setAttribute('width', smallIcon ? '14' : '16');
  svg.setAttribute('height', smallIcon ? '14' : '16');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('aria-hidden', 'true');
  if (kind === 'chevron') {
    svg.setAttribute('class', 'rail-chevron');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', 'M6 9l6 6 6-6');
    svg.appendChild(path);
    return svg;
  }
  if (kind === 'warning') {
    svg.setAttribute('class', 'rail-kept-icon');
    for (const d of ['M12 3 22 20H2Z', 'M12 9v5', 'M12 17h.01']) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d);
      svg.appendChild(path);
    }
    return svg;
  }
  if (kind === 'columns') {
    const rect = document.createElementNS(NS, 'rect');
    rect.setAttribute('x', '3');
    rect.setAttribute('y', '4');
    rect.setAttribute('width', '18');
    rect.setAttribute('height', '16');
    rect.setAttribute('rx', '2');
    svg.appendChild(rect);
    for (const x of ['9', '15']) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', 'M' + x + ' 4v16');
      svg.appendChild(path);
    }
  } else {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', 'M12 5v14M5 12h14');
    svg.appendChild(path);
  }
  return svg;
}

function railTreatmentNode(cat, treatment) {
  return h('span', { class: 'rail-treatment', 'data-testid': 'rail-treatment' }, [
    TREATMENT_WORD[treatment] || treatment,
    cat.allowed.length > 1 ? railIcon('chevron') : null,
  ]);
}

function renderRailTools(entry) {
  const children = [
    h(
      'button',
      {
        id: 'term-open',
        'data-testid': 'term-open',
        type: 'button',
        class: 'btn btn-secondary btn-sm',
        onclick: () => openTermDialog(''),
      },
      [railIcon('plus'), 'Add a word to always remove']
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
          class: 'btn btn-secondary btn-sm',
          onclick: () => {
            openColumnsSheet();
          },
        },
        [railIcon('columns'), 'Column settings']
      )
    );
  }
  return h('section', { 'data-testid': 'rail-tools', class: 'rail-tools' }, children);
}

let columnsOpener = null;

function openColumnsSheet() {
  columnsOpener = document.activeElement;
  columnsSheetOpen = true;
  refreshHook();
}

function closeColumnsSheet({ returnFocus = true } = {}) {
  if (!columnsSheetOpen) return;
  columnsSheetOpen = false;
  refreshHook();
  if (returnFocus) {
    const opener =
      columnsOpener && columnsOpener.isConnected
        ? columnsOpener
        : document.getElementById('columns-open');
    if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
  }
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
    closeColumnsSheet();
  });
  sheet.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeColumnsSheet();
    } else if (e.key === 'Tab') {
      trapFocusTab(sheet, e);
    }
  });
  const inner = h('div', { class: 'sheet' });
  inner.appendChild(h('h2', { id: 'columns-sheet-title', text: 'Column settings' }));
  inner.appendChild(
    h('p', {
      id: 'column-help',
      'data-testid': 'column-help',
      class: 'column-help',
      text: 'Auto finds details for you. Send as written skips the column and asks you to confirm each export. Leave out drops it from the download.',
    })
  );

  const isTable = entry.ds.kind === 'csv' || entry.ds.kind === 'tsv';
  const groups = columnGroups(isTable);
  const options = groups.flatMap((group) => group.options);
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
      groups.map((group) =>
        h(
          'optgroup',
          { label: group.label },
          group.options.map((opt) =>
            h('option', {
              value: opt.value,
              text: opt.label,
              title: opt.title,
              selected: opt.value === selected,
            })
          )
        )
      )
    );
    select.value = selected;
    const selectedOpt = options.find((opt) => opt.value === selected);
    if (selectedOpt) select.title = selectedOpt.title;
    select.addEventListener('change', () => {
      const next = options.find((opt) => opt.value === select.value);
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
          closeColumnsSheet();
        },
      },
      ['Close']
    )
  );
  sheet.appendChild(inner);
  setTimeout(() => {
    if (!columnsSheetOpen) return;
    const first = sheet.querySelector('select.column-mode');
    if (first && first.isConnected) first.focus();
  }, 0);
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

const VALUE_BREAK_CHARS = new Set(['@', '.', '/', '_']);

function valueBreakSegments(text) {
  const s = String(text == null ? '' : text);
  const out = [];
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    if (VALUE_BREAK_CHARS.has(s[i])) {
      out.push({ text: s.slice(start, i + 1), start, end: i + 1 });
      start = i + 1;
    } else if (/\s/.test(s[i])) {
      if (i > start) out.push({ text: s.slice(start, i), start, end: i });
      start = i + 1;
    }
  }
  if (start < s.length) out.push({ text: s.slice(start), start, end: s.length });
  return out;
}

function detectionsForCell(entry, row, col) {
  const list = entry.byCell && entry.byCell.get(cellKey(row, col));
  return list || [];
}

function appendSegments(td, value, dets, clean, onOpen = null, { table = false } = {}) {
  const text = value == null ? '' : String(value);
  const ordered = dets.slice().sort((a, b) => a.start - b.start || a.end - b.end);
  let cursor = 0;
  for (const d of ordered) {
    if (d.start < cursor) continue;
    if (d.start > cursor) td.appendChild(document.createTextNode(text.slice(cursor, d.start)));
    if (clean && d.status === 'applied') {
      const treatment = treatmentOf(d.type, state.treatments, R);
      if (treatment !== 'keep') {
        const chipAttrs = {
          class: 'out' + (state.typeFilter === d.type ? ' type-hit' : ''),
          'data-testid': 'out',
          'data-type': d.type,
          'data-status': 'applied',
          title: typeLabel(d.type),
          'aria-label': typeLabel(d.type) + ', changed',
        };
        if (table) {
          chipAttrs['data-id'] = d.id;
          chipAttrs.role = 'button';
          chipAttrs.tabindex = '-1';
        }
        const chip = h('span', chipAttrs, [replacementFor(d, treatment, R)]);
        if (table) {
          chip.addEventListener('click', (e) => {
            e.stopPropagation();
            if (onOpen) onOpen(d, chip);
          });
          chip.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (onOpen) onOpen(d, chip);
          });
        }
        td.appendChild(chip);
        cursor = Math.max(cursor, d.end);
        continue;
      }
    }
    if (d.start >= d.end) continue;
    const markEl = makeMark(d, {
      text: text.slice(d.start, d.end),
      onOpen: onOpen || openHandler,
      tabbable: !table,
      wbr: table,
    });
    if (state.typeFilter === d.type) markEl.classList.add('type-hit');
    td.appendChild(markEl);
    cursor = Math.max(cursor, d.end);
  }
  if (cursor < text.length) td.appendChild(document.createTextNode(text.slice(cursor)));
}

// Shared highlight element used by table cells and document panes.
export function makeMark(det, { text = null, onOpen = null, tabbable = true, wbr = false } = {}) {
  const body = text == null ? String(det.value == null ? '' : det.value) : String(text);
  const status =
    treatmentOf(det.type, state.treatments, R) === 'keep' ? 'kept' : det.status;
  const kept = status === 'ignored' || status === 'kept';
  const optionalNo = isOptionalNo(det);
  let children = [body];
  if (wbr) {
    children = [];
    let cursor = 0;
    for (const seg of valueBreakSegments(body)) {
      if (seg.start > cursor) {
        children.push(document.createTextNode(body.slice(cursor, seg.start)));
      }
      children.push(h('span', { class: 'hl-seg' }, [seg.text]));
      if (VALUE_BREAK_CHARS.has(body[seg.end - 1])) children.push(h('wbr', {}));
      cursor = seg.end;
    }
    if (cursor < body.length) children.push(document.createTextNode(body.slice(cursor)));
  }
  const mark = h(
    'mark',
    {
      class: 'hl' + (optionalNo ? ' hl-optional-no' : ''),
      'data-testid': 'hl',
      'data-id': det.id,
      'data-type': det.type,
      'data-conf': det.confidence,
      'data-status': status,
      'data-detection': det.id,
      tabindex: tabbable ? '0' : '-1',
      role: 'button',
      'aria-label': typeLabel(det.type) + ', ' + confidenceLabel(det.confidence) + ' confidence',
      title: optionalNo
        ? typeLabel(det.type) + ', not sensitive'
        : kept
        ? typeLabel(det.type) + ', kept as written'
        : (det.label || typeLabel(det.type)) + ' \u00b7 ' + det.confidence + ' confidence',
    },
    children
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

// Rows holding a detection of one type (all statuses), memoised per detection
// list so repeated renders on a large file stay cheap.
function typeRows(entry, type) {
  const dets = entry.detections || [];
  if (!entry._typeRowsCache || entry._typeRowsCache.dets !== dets) {
    entry._typeRowsCache = { dets, map: new Map() };
  }
  const cache = entry._typeRowsCache;
  let rows = cache.map.get(type);
  if (!rows) {
    rows = new Set();
    for (const d of dets) {
      if (d.type === type && typeof d.row === 'number') rows.add(d.row);
    }
    cache.map.set(type, rows);
  }
  return rows;
}

function typeFilterText(entry, type) {
  const label = typeLabel(type);
  const kind = entry.ds.kind;
  if (kind === 'json') {
    const n = typeValueCount(entry, type);
    return fmt(n) + ' ' + (n === 1 ? 'value' : 'values') + ' of ' + label + ' outlined';
  }
  if (kind === 'jsonl') {
    const n = typeRecords(entry, type).size;
    return 'Showing ' + fmt(n) + ' ' + (n === 1 ? 'record' : 'records') + ' with ' + label;
  }
  if (kind === 'text') {
    const n = typeLines(entry, type).size;
    return 'Showing ' + fmt(n) + ' ' + (n === 1 ? 'line' : 'lines') + ' with ' + label;
  }
  const n = typeRows(entry, type).size;
  return 'Showing ' + fmt(n) + ' ' + (n === 1 ? 'row' : 'rows') + ' with ' + label;
}

function visibleRowNumbers(entry) {
  const shape = tableShape(entry.ds);
  let numbers = shape.rows.map((_, i) => i + 1);
  if (state.typeFilter) {
    const allowed = typeRows(entry, state.typeFilter);
    numbers = numbers.filter((n) => allowed.has(n));
  }
  if (!state.filterChanged) return numbers;
  return numbers.filter((n) => entry.changedRows && entry.changedRows.has(n));
}

function tableColumnInfo(entry) {
  const shape = tableShape(entry.ds);
  const width = shape.width;
  const findingSet = new Set();
  for (const d of entry.detections || []) {
    if (typeof d.col === 'number') findingSet.add(d.col);
  }
  const findingCols = Array.from(findingSet)
    .filter((c) => c >= 0 && c < width)
    .sort((a, b) => a - b);
  const all = [];
  for (let i = 0; i < width; i += 1) all.push(i);
  const skipCols = (entry.columns || [])
    .filter((c) => c.mode === 'SKIP' && typeof c.index === 'number')
    .map((c) => c.index);
  const omitCols = (entry.columns || [])
    .filter((c) => c.mode === 'OMIT' && typeof c.index === 'number')
    .map((c) => c.index);
  const baseVisible = Array.from(
    new Set([0, ...findingCols, ...skipCols].filter((c) => c < width))
  ).sort((a, b) => a - b);
  const visible = showAllColumns ? all : baseVisible;
  const freeCols = [];
  for (let col = 0; col < width; col += 1) {
    let total = 0;
    let n = 0;
    for (const row of shape.rows) {
      if (n >= 200) break;
      const raw = row && row[col] != null ? String(row[col]).trim() : '';
      if (!raw) continue;
      total += raw.length;
      n += 1;
    }
    if (n > 0 && total / n > 40) freeCols.push(col);
  }
  const hasHidden = baseVisible.length < width;
  return { width, findingCols, visible, freeCols, omitCols, hasHidden };
}

function rowChips(table, rowNo) {
  if (rowNo == null) return [];
  const tr = table.querySelector('tr[data-row="' + rowNo + '"]');
  if (!tr) return [];
  return Array.from(tr.querySelectorAll('[data-testid="hl"], [data-testid="out"]'));
}

function setActiveRow(table, rowNo) {
  for (const tr of table.querySelectorAll('tbody tr')) {
    tr.classList.remove('is-active');
    tr.removeAttribute('aria-current');
  }
  const target = table.querySelector('tr[data-row="' + rowNo + '"]');
  if (target) {
    target.classList.add('is-active');
    target.setAttribute('aria-current', 'true');
  }
}

let rowDetailEl = null;
let rowDetailKeyHandler = null;
let rowDetailOpener = null;

function closeRowDetail({ focusGrid = true } = {}) {
  if (rowDetailKeyHandler) {
    document.removeEventListener('keydown', rowDetailKeyHandler, true);
    rowDetailKeyHandler = null;
  }
  if (rowDetailEl) {
    if (rowDetailEl.parentNode) rowDetailEl.parentNode.removeChild(rowDetailEl);
    rowDetailEl = null;
  }
  if (focusGrid) {
    const target =
      rowDetailOpener && rowDetailOpener.isConnected
        ? rowDetailOpener
        : document.getElementById('grid');
    if (target && target.isConnected && typeof target.focus === 'function') target.focus();
  }
}

function openRowDetail(entry, rowNo) {
  if (rowDetailEl) closeRowDetail({ focusGrid: false });
  rowDetailOpener = document.activeElement;
  const shape = tableShape(entry.ds);
  const row = shape.rows[rowNo - 1] || [];
  const fields = [];
  for (let col = 0; col < shape.width; col += 1) {
    const name = shape.names[col] || 'Column ' + (col + 1);
    const value = row[col] == null ? '' : String(row[col]);
    fields.push(
      h(
        'div',
        {
          class: 'row-detail-field',
          'data-testid': 'row-detail-field',
          'data-col': String(col),
        },
        [
          h('dt', { text: name }),
          h(
            'dd',
            {
              class: 'row-detail-value',
              'data-testid': 'row-detail-value',
              text: value,
            }
          ),
        ]
      )
    );
  }
  const closeBtn = h(
    'button',
    {
      'data-testid': 'row-detail-close',
      class: 'btn btn-secondary',
      type: 'button',
      onclick: () => closeRowDetail(),
    },
    ['Close']
  );
  const sheet = h('div', { class: 'sheet row-detail-sheet' }, [
    h('h2', { id: 'row-detail-title', text: 'Row ' + rowNo }),
    h('dl', { class: 'row-detail-list' }, fields),
    closeBtn,
  ]);
  const overlay = h(
    'div',
    {
      id: 'row-detail',
      'data-testid': 'row-detail',
      class: 'overlay',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'row-detail-title',
    },
    [sheet]
  );
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeRowDetail();
  });
  rowDetailKeyHandler = (e) => {
    if (e.key === 'Escape') {
      const termDialog = document.getElementById('term-dialog');
      if (termDialog && !termDialog.hidden) return;
      e.preventDefault();
      e.stopPropagation();
      closeRowDetail();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      closeBtn.focus();
    }
  };
  document.addEventListener('keydown', rowDetailKeyHandler, true);
  document.body.appendChild(overlay);
  rowDetailEl = overlay;
  closeBtn.focus();
}

const narrowQuery =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(max-width: 759.98px)')
    : null;
let narrowListenerBound = false;
function bindNarrowListener() {
  if (!narrowQuery || narrowListenerBound) return;
  narrowListenerBound = true;
  narrowQuery.addEventListener('change', () => {
    if (typeof refreshHook === 'function') refreshHook();
  });
}

function renderRowCards(entry, onOpen, { shape, rowsPage, pager, visibleCols, info }) {
  const clean = state.view === 'clean';
  let longCol = info.freeCols.length > 0 ? info.freeCols[0] : null;
  if (longCol == null) {
    let best = visibleCols[0];
    let bestAvg = -1;
    for (const col of visibleCols) {
      let total = 0;
      let n = 0;
      for (const row of shape.rows) {
        const raw = row && row[col] != null ? String(row[col]).trim() : '';
        if (!raw) continue;
        total += raw.length;
        n += 1;
      }
      const avg = n > 0 ? total / n : 0;
      if (avg > bestAvg) {
        bestAvg = avg;
        best = col;
      }
    }
    longCol = best;
  }
  const chipCols = visibleCols.filter((c) => c !== longCol);
  let secondCaptionCol = null;
  for (let col = 1; col < shape.width; col += 1) {
    let hasDet = false;
    for (const d of entry.detections || []) {
      if (d.col === col) {
        hasDet = true;
        break;
      }
    }
    if (hasDet) continue;
    let total = 0;
    let n = 0;
    let digit = false;
    for (const row of shape.rows) {
      const raw = row && row[col] != null ? String(row[col]).trim() : '';
      if (!raw) continue;
      if (/\d/.test(raw)) {
        digit = true;
        break;
      }
      total += raw.length;
      n += 1;
    }
    if (digit || n === 0) continue;
    const avg = total / n;
    if (avg >= 8 && avg <= 40) {
      secondCaptionCol = col;
      break;
    }
  }

  const cellText = (rowNo, col) => {
    const row = shape.rows[rowNo - 1] || [];
    const holder = h('div', {});
    appendSegments(holder, row[col], detectionsForCell(entry, rowNo, col), clean, onOpen, {
      table: true,
    });
    return holder.textContent;
  };

  const list = h('div', { id: 'row-cards', 'data-testid': 'row-cards', class: 'row-cards' });
  for (const rowNo of rowsPage) {
    const row = shape.rows[rowNo - 1] || [];
    const card = h('article', {
      class: 'row-card',
      'data-testid': 'row-card',
      'data-row': String(rowNo),
      tabindex: '0',
      role: 'group',
      'aria-label': 'Row ' + rowNo,
    });
    const caption = h('div', { class: 'row-card-caption' });
    caption.appendChild(
      h('span', { class: 'row-card-caption-main', text: cellText(rowNo, 0) })
    );
    if (secondCaptionCol != null) {
      caption.appendChild(
        h('span', {
          class: 'row-card-caption-text',
          text: cellText(rowNo, secondCaptionCol),
        })
      );
    }
    card.appendChild(caption);

    const chips = h('div', {
      class: 'row-card-chips',
      'data-testid': 'row-card-chips',
    });
    for (const col of chipCols) {
      const dets = detectionsForCell(entry, rowNo, col);
      if (dets.length === 0) continue;
      const holder = h('div', {});
      appendSegments(holder, row[col], dets, clean, onOpen, { table: true });
      for (const node of Array.from(holder.querySelectorAll('[data-id]'))) {
        node.classList.add('row-chip');
        chips.appendChild(node);
      }
    }
    if (chips.childNodes.length > 0) card.appendChild(chips);

    const text = h('div', {
      class: 'row-card-text',
      'data-testid': 'row-card-text',
    });
    appendSegments(text, row[longCol], detectionsForCell(entry, rowNo, longCol), clean, onOpen, {
      table: true,
    });
    card.appendChild(text);

    card.addEventListener('click', (e) => {
      const target =
        e.target && e.target.closest
          ? e.target.closest('[data-testid="hl"], [data-testid="out"]')
          : null;
      if (target) return;
      card.focus();
      gridRow = rowNo;
      openRowDetail(entry, rowNo);
    });
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target === card) {
        e.preventDefault();
        gridRow = rowNo;
        openRowDetail(entry, rowNo);
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const cards = Array.from(list.querySelectorAll('.row-card'));
        const idx = cards.indexOf(card);
        const nextIdx =
          e.key === 'ArrowDown' ? Math.min(idx + 1, cards.length - 1) : Math.max(idx - 1, 0);
        if (cards[nextIdx] && cards[nextIdx] !== card) {
          e.preventDefault();
          cards[nextIdx].focus();
        }
      }
    });
    list.appendChild(card);
  }
  return h('div', { class: 'grid-block' }, [list, pager.element]);
}

let measureCtx = null;
function measureWidth(text, font) {
  if (!measureCtx) {
    const canvas = document.createElement('canvas');
    measureCtx = canvas.getContext('2d');
  }
  measureCtx.font = font;
  return measureCtx.measureText(String(text)).width;
}

function headerSegments(name) {
  return String(name == null ? '' : name)
    .split(/(?<= )|(?<=_)/)
    .filter((s) => s.length > 0);
}

// Column min-width measurement runs on every table render (and every rescan),
// so memoize the expensive canvas measurements. Text extracted from a dataset
// repeats across rescans, so the string-keyed width caches stay warm even when
// a mutation produces a fresh detections array.
const MAX_WIDTH_CACHE = 100000;
const VALUE_FONT = '400 13px "IBM Plex Sans"';
const CHIP_FONT = '400 13px "IBM Plex Mono"';
const HEADER_FONT = '600 13px "IBM Plex Sans"';
const valueSegWidthCache = new Map();
const chipWidthCache = new Map();
const headerSegWidthCache = new Map();
let chWidthCache = null;

function cachedWidth(cache, text, font) {
  let w = cache.get(text);
  if (w === undefined) {
    w = measureWidth(text, font);
    if (cache.size >= MAX_WIDTH_CACHE) cache.clear();
    cache.set(text, w);
  }
  return w;
}

function chWidth() {
  if (chWidthCache == null) chWidthCache = measureWidth('0000000000', VALUE_FONT);
  return chWidthCache;
}

// Same segmentation as valueBreakSegments (split at spaces and after @ . / _),
// returning the widest unbreakable segment's measured width without allocating.
function longestValueSegmentWidth(text) {
  const s = String(text == null ? '' : text);
  let start = 0;
  let longest = 0;
  const consider = (a, b) => {
    if (b <= a) return;
    const w = cachedWidth(valueSegWidthCache, s.slice(a, b), VALUE_FONT);
    if (w > longest) longest = w;
  };
  for (let i = 0; i < s.length; i += 1) {
    if (VALUE_BREAK_CHARS.has(s[i])) {
      consider(start, i + 1);
      start = i + 1;
    } else if (/\s/.test(s[i])) {
      consider(start, i);
      start = i + 1;
    }
  }
  if (start < s.length) consider(start, s.length);
  return longest;
}

const columnMinsCache = new WeakMap();

function treatmentsSignature() {
  const t = state.treatments || {};
  const keys = Object.keys(t).sort();
  let sig = '';
  for (const k of keys) sig += k + '=' + t[k] + ';';
  return sig;
}

function columnMinimums(entry, shape, visibleCols) {
  const dets = entry.detections || [];
  const headerNames = visibleCols.map((c) => shape.names[c] || '');
  const cacheKey =
    treatmentsSignature() + '|' + visibleCols.join(',') + '|' + headerNames.join('\u0001');
  const cached = columnMinsCache.get(entry);
  if (cached && cached.dets === dets && cached.key === cacheKey) return cached.mins;

  const mins = new Map();
  const ch = chWidth();
  for (const col of visibleCols) {
    let widestChip = 0;
    let longestValueSeg = 0;
    for (const d of dets) {
      if (typeof d.col !== 'number' || d.col !== col) continue;
      const w = longestValueSegmentWidth(d.value);
      if (w > longestValueSeg) longestValueSeg = w;
      if (d.status !== 'applied') continue;
      const treatment = treatmentOf(d.type, state.treatments, R);
      if (treatment === 'keep') continue;
      const replacement = replacementFor(d, treatment, R);
      let cw = chipWidthCache.get(replacement);
      if (cw === undefined) {
        cw = cachedWidth(chipWidthCache, replacement, CHIP_FONT) + 4;
        chipWidthCache.set(replacement, cw);
      }
      if (cw > widestChip) widestChip = cw;
    }
    longestValueSeg = Math.min(200, longestValueSeg);
    let longestHeader = 0;
    for (const seg of headerSegments(shape.names[col] || '')) {
      const w = cachedWidth(headerSegWidthCache, seg.trim(), HEADER_FONT);
      if (w > longestHeader) longestHeader = w;
    }
    const min = Math.ceil(Math.max(widestChip, longestHeader, longestValueSeg, ch)) + 16;
    mins.set(col, min);
  }
  columnMinsCache.set(entry, { dets, key: cacheKey, mins });
  return mins;
}

let gridCueObserver = null;

function updateGridScrollCue(wrap) {
  if (!wrap.isConnected) return;
  const table = wrap.querySelector('#grid');
  if (!table) return;
  const maxScroll = wrap.scrollWidth - wrap.clientWidth;
  const canRight = maxScroll > 1 && wrap.scrollLeft < maxScroll - 1;
  const canLeft = wrap.scrollLeft > 1;
  wrap.classList.toggle('is-scroll-right', canRight);
  wrap.classList.toggle('is-scroll-left', canLeft);
  const n = Array.from(table.querySelectorAll('thead th[data-col]')).filter(
    (th) => th.getBoundingClientRect().left >= wrap.getBoundingClientRect().right - 1
  ).length;
  const el = wrap.parentElement
    ? wrap.parentElement.querySelector('[data-testid="more-columns"]')
    : null;
  if (el) {
    el.textContent = n + ' more columns \u2192';
    el.hidden = !(canRight && n > 0);
  }
}

function scheduleGridScrollCue(wrap) {
  if (gridCueObserver) {
    gridCueObserver.disconnect();
    gridCueObserver = null;
  }
  if (wrap.isConnected) updateGridScrollCue(wrap);
  requestAnimationFrame(() => updateGridScrollCue(wrap));
  wrap.addEventListener('scroll', () => updateGridScrollCue(wrap), { passive: true });
  if (typeof ResizeObserver === 'function') {
    gridCueObserver = new ResizeObserver(() => updateGridScrollCue(wrap));
    const table = wrap.querySelector('#grid');
    gridCueObserver.observe(wrap);
    if (table) gridCueObserver.observe(table);
  }
}

function renderTable(entry, onOpen) {
  const shape = tableShape(entry.ds);
  const clean = state.view === 'clean';
  const rows = visibleRowNumbers(entry);
  const pager = renderPager(rows.length);
  const visibleRows = rows.slice((pager.page - 1) * PAGE_SIZE, pager.page * PAGE_SIZE);
  if (gridRow != null && !visibleRows.includes(gridRow)) gridRow = null;

  const info = tableColumnInfo(entry);
  const visibleCols = info.visible;
  const freeSet = new Set(info.freeCols);
  if (narrowQuery && narrowQuery.matches) {
    return renderRowCards(entry, onOpen, {
      shape,
      rowsPage: visibleRows,
      pager,
      visibleCols,
      info,
    });
  }
  const freeVisible = visibleCols.filter((c) => freeSet.has(c));
  const mins = columnMinimums(entry, shape, visibleCols);
  let widths = visibleCols.map(() => 0);
  if (visibleCols.length > 0) {
    if (freeVisible.length > 0 && freeVisible.length === visibleCols.length) {
      widths = visibleCols.map(() => 100 / visibleCols.length);
    } else if (freeVisible.length > 0) {
      // A hair over 30% so border-collapse rounding never dips below the 30% minimum.
      const fw = Math.min(30.5, 90 / freeVisible.length);
      const nonFree = visibleCols.length - freeVisible.length;
      const nw = (100 - fw * freeVisible.length) / nonFree;
      widths = visibleCols.map((c) => (freeSet.has(c) ? fw : nw));
    } else {
      widths = visibleCols.map(() => 100 / visibleCols.length);
    }
    widths = widths.map((w) => Math.round(w * 100) / 100);
    const sum = widths.reduce((a, b) => a + b, 0);
    widths[widths.length - 1] = Math.round((widths[widths.length - 1] + (100 - sum)) * 100) / 100;
  }

  // Grow the table past the box when percentage shares would squeeze any
  // column below its minimum; the table then scrolls sideways inside the box.
  let minTableWidth = 0;
  if (visibleCols.length > 0) {
    visibleCols.forEach((col, i) => {
      const share = widths[i] / 100;
      if (share > 0) {
        const needed = mins.get(col) / share;
        if (needed > minTableWidth) minTableWidth = needed;
      }
    });
    minTableWidth = Math.ceil(minTableWidth);
  }

  const modeFor = (col) => {
    const c = entry.columns.find((x) => x.index === col);
    return c ? c.mode : null;
  };

  const table = h('table', {
    id: 'grid',
    'data-testid': 'grid',
    class: 'grid',
    'aria-label': 'Table of rows',
    tabindex: '0',
    style: minTableWidth > 0 ? { 'min-width': minTableWidth + 'px' } : {},
  });

  const colgroup = h(
    'colgroup',
    {},
    visibleCols.map((col, i) =>
      h('col', { 'data-col': String(col), style: { width: widths[i] + '%' } })
    )
  );

  const headCells = visibleCols.map((col) => {
    const name = shape.names[col];
    const skipped = modeFor(col) === 'SKIP';
    const omitted = modeFor(col) === 'OMIT';
    const children = [];
    const segments = headerSegments(name);
    for (let i = 0; i < segments.length; i += 1) {
      children.push(document.createTextNode(segments[i]));
      if (i < segments.length - 1) children.push(h('wbr', {}));
    }
    if (skipped) {
      children.push(
        h('span', {
          class: 'col-mode-note',
          'data-testid': 'col-not-changed',
          text: 'Not checked',
        })
      );
    }
    if (omitted) {
      children.push(
        h('span', {
          class: 'col-mode-note',
          'data-testid': 'col-left-out',
          text: 'Left out',
        })
      );
    }
    return h(
      'th',
      {
        scope: 'col',
        'data-col': String(col),
        class:
          'grid-head' +
          (col === 0 ? ' grid-first' : '') +
          (skipped ? ' is-skipped' : '') +
          (omitted ? ' is-omitted' : ''),
        style: { 'min-width': mins.get(col) + 'px' },
      },
      children
    );
  });
  const thead = h('thead', {}, [h('tr', {}, headCells)]);
  const tbody = h('tbody', {});

  for (const rowNo of visibleRows) {
    const row = shape.rows[rowNo - 1] || [];
    const tr = h('tr', { 'data-row': String(rowNo) });
    if (rowNo === gridRow) {
      tr.classList.add('is-active');
      tr.setAttribute('aria-current', 'true');
    }
    for (const col of visibleCols) {
      const mode = modeFor(col);
      const cls = [
        col === 0 ? 'grid-first' : '',
        mode === 'SKIP' ? 'is-skipped' : '',
        mode === 'OMIT' ? 'is-omitted' : '',
        freeSet.has(col) ? 'is-free' : '',
      ]
        .filter(Boolean)
        .join(' ');
      const td = h('td', {
        'data-row': String(rowNo),
        'data-col': String(col),
        'data-col-mode': mode == null ? '' : String(mode),
        class: cls,
        style: { 'min-width': mins.get(col) + 'px' },
      });
      const clamp = h('div', { class: 'cell-clamp' });
      const dets = detectionsForCell(entry, rowNo, col);
      appendSegments(clamp, row[col], dets, clean, onOpen, { table: true });
      td.appendChild(clamp);
      tr.appendChild(td);
    }
    tr.addEventListener('click', (e) => {
      const target =
        e.target && e.target.closest
          ? e.target.closest('[data-testid="hl"], [data-testid="out"]')
          : null;
      if (target) return;
      gridRow = rowNo;
      setActiveRow(table, rowNo);
      openRowDetail(entry, rowNo);
    });
    tbody.appendChild(tr);
  }

  table.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return;
    const active = document.activeElement;
    const chip =
      active && active.closest
        ? active.closest('[data-testid="hl"], [data-testid="out"]')
        : null;
    const onChip = Boolean(chip && table.contains(chip));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (visibleRows.length === 0) return;
      const curIdx = gridRow == null ? -1 : visibleRows.indexOf(gridRow);
      let nextIdx;
      if (e.key === 'ArrowDown') {
        nextIdx = curIdx === -1 ? 0 : Math.min(curIdx + 1, visibleRows.length - 1);
      } else {
        nextIdx = curIdx === -1 ? visibleRows.length - 1 : Math.max(curIdx - 1, 0);
      }
      e.preventDefault();
      const prevRow = gridRow;
      gridRow = visibleRows[nextIdx];
      setActiveRow(table, gridRow);
      if (onChip) {
        const prevChips = rowChips(table, prevRow);
        const idx = prevChips.indexOf(chip);
        const newChips = rowChips(table, gridRow);
        if (newChips.length > 0) {
          const pick = newChips[idx] || newChips[0];
          pick.focus();
        } else {
          table.focus();
        }
      }
      return;
    }
    if (e.key === 'Enter') {
      if (e.target === table && gridRow != null) {
        e.preventDefault();
        openRowDetail(entry, gridRow);
      }
      return;
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      if (!onChip && e.target !== table) return;
      if (gridRow == null) return;
      const chips = rowChips(table, gridRow);
      if (chips.length === 0) return;
      e.preventDefault();
      if (!onChip) {
        (e.key === 'ArrowRight' ? chips[0] : chips[chips.length - 1]).focus();
      } else {
        const idx = chips.indexOf(chip);
        if (idx === -1) {
          chips[0].focus();
          return;
        }
        const next = e.key === 'ArrowRight' ? idx + 1 : idx - 1;
        if (next >= 0 && next < chips.length) chips[next].focus();
      }
      return;
    }
    if (e.key === 'Escape' && onChip) {
      e.preventDefault();
      table.focus();
    }
  });

  table.appendChild(colgroup);
  table.appendChild(thead);
  table.appendChild(tbody);

  const wrap = h('div', { class: 'grid-wrap grid-wrap--table' }, [table]);
  scheduleGridScrollCue(wrap);
  return h('div', { class: 'grid-block' }, [
    wrap,
    h('div', { class: 'more-columns', 'data-testid': 'more-columns', hidden: true }),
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
let optionalWalkTotal = 0;
let optionalSkippedFor = null;
let pendingFocus = null;
let showAllColumns = false;
let gridRow = null;

function detIdNumber(det) {
  const n = Number(String(det.id || '').replace(/^\D+/, ''));
  return Number.isFinite(n) ? n : 0;
}

let railOpen = false;
let pendingScrollToType = false;
let columnsSheetOpen = false;
let lastRailFileId = null;
let railEscapeHandler = null;
let railOpener = null;
let railMedia = null;
let railMediaHandler = null;

function selectRailType(type) {
  if (state.typeFilter === type) {
    state.typeFilter = null;
  } else {
    state.typeFilter = type;
    state.page = 1;
    pendingScrollToType = true;
  }
  refreshHook();
}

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
  bindNarrowListener();
  const isText = entry.ds.kind === 'text';
  const isTable = entry.ds.kind === 'csv' || entry.ds.kind === 'tsv';
  if (lastRailFileId !== entry.ds.id) {
    lastRailFileId = entry.ds.id;
    railOpen = false;
    state.typeFilter = null;
    columnsSheetOpen = false;
    optionalWalk = false;
    optionalWalkTotal = 0;
    optionalSkippedFor = null;
    showAllColumns = false;
    gridRow = null;
    closeRowDetail({ focusGrid: false });
  }
  if (state.scrollToType) {
    state.scrollToType = false;
    pendingScrollToType = true;
  }
  if (state.openRailIfNarrow) {
    state.openRailIfNarrow = false;
    if (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1179.98px)').matches) {
      railOpen = true;
    }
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
      'aria-expanded': railOpen ? 'true' : 'false',
    },
    [
      fmt(total) +
        (total === 1 ? ' detail found, ' : ' details found, ') +
        fmt(handled) +
        ' handled',
    ]
  );

  const groups = groupByType(entry.detections);
  const narrow =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(max-width: 1179.98px)').matches;
  const railChildren = [];
  if (narrow) {
    railChildren.push(
      h('div', { class: 'rail-head', 'data-testid': 'rail-head' }, [
        h('h2', { text: 'What we found' }),
        h('button', {
          type: 'button',
          class: 'btn btn-quiet rail-close',
          'data-testid': 'rail-close',
          'aria-label': 'Close findings',
          onclick: () => closeRail({ focusSummary: true }),
          text: '\u00D7',
        }),
      ])
    );
  }
  railChildren.push(renderRailIntro(entry));
  const people = renderRailPeople(entry, groups);
  if (people) railChildren.push(people);
  const numbers = renderRailNumbers(entry, groups);
  if (numbers) railChildren.push(numbers);
  railChildren.push(renderRailTools(entry));
  if (columnsSheetOpen && !isText) railChildren.push(renderColumnsSheet(entry));
  if (narrow && state.typeFilter) {
    railChildren.push(
      h('div', { class: 'rail-show-rows' }, [
        h('button', {
          type: 'button',
          class: 'btn btn-secondary rail-show-rows-btn',
          'data-testid': 'rail-show-rows',
          onclick: () => closeRail({ focusSummary: true }),
          text: 'Show these rows',
        }),
      ])
    );
  }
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
    railOpener = document.activeElement;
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
    if (focusSummary) {
      const target = railOpener && railOpener.isConnected ? railOpener : railSummary;
      if (target && target.isConnected && typeof target.focus === 'function') target.focus();
    }
  }

  railSummary.addEventListener('click', () => {
    if (railOpen) closeRail({ focusSummary: true });
    else openRail();
  });
  railBackdrop.addEventListener('click', () => closeRail({ focusSummary: true }));

  if (railEscapeHandler) document.removeEventListener('keydown', railEscapeHandler);
  railEscapeHandler = (event) => {
    if (columnsSheetOpen) return;
    if (event.key === 'Tab' && railOpen) {
      trapFocusTab(rail, event);
      return;
    }
    if (event.key !== 'Escape') return;
    if (event.defaultPrevented) return;
    if (railOpen) {
      event.preventDefault();
      closeRail({ focusSummary: true });
      return;
    }
    const overlayOpen = Array.from(
      document.querySelectorAll(
        '[data-testid="det-popover"], #row-detail, #term-dialog, #paste-dialog, #columns-sheet, #check-panel, .overlay'
      )
    ).some(
      (el) =>
        !el.hidden &&
        el.getClientRects().length > 0 &&
        getComputedStyle(el).visibility !== 'hidden'
    );
    if (overlayOpen) return;
    if (!state.typeFilter) return;
    const active = document.activeElement;
    const preview = document.getElementById('preview');
    const inRail = Boolean(active && rail.contains(active));
    const inPreview = Boolean(active && preview && preview.contains(active));
    if (!inRail && !inPreview) return;
    event.preventDefault();
    state.typeFilter = null;
    state.page = 1;
    refreshHook();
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
        if (typeof refreshHook === 'function') refreshHook();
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
  if (requiredPending.length > 0) {
    optionalWalk = false;
    optionalWalkTotal = 0;
    entry.hadMustDecide = true;
  }
  const undoI = undoInfo();
  const canUndo = Boolean(
    undoI && undoI.kind === 'card' && undoI.entryId === entry.ds.id
  );
  let cardMode = null;
  let cardItems = [];
  if (requiredPending.length > 0) {
    cardMode = 'required';
    cardItems = requiredPending;
  } else if (optionalWalk && optionalPending.length > 0) {
    cardMode = 'optional';
    cardItems = optionalPending;
  } else {
    if (optionalWalk) {
      optionalWalk = false;
      optionalWalkTotal = 0;
    }
    const offer = optionalPending.length > 0 && optionalSkippedFor !== entry.ds.id;
    if (offer || canUndo) cardMode = 'done';
  }
  const showOptional =
    optionalPending.length > 0 && !optionalWalk && optionalSkippedFor !== entry.ds.id;

  const onDecide = async (det, action) => {
    const result = await withUpdate(entry.ds.name, ({ onProgress }) =>
      decideOn(entry, det.id, action, { onProgress, undoKind: 'card' })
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
      optionalWalkTotal = 0;
      const info = undoInfo();
      pendingFocus =
        info && info.kind === 'card' && info.entryId === entry.ds.id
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
    optionalWalkTotal = 0;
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
      optionalItems: showOptional ? optionalPending : [],
      walkTotal: optionalWalkTotal,
      onCheck: () => {
        optionalWalk = true;
        optionalWalkTotal = optionalPending.length;
        pendingFocus = 'decide-change';
        refreshHook();
      },
      hadRequired: Boolean(entry.hadMustDecide),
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
  let filterSeg = null;
  if (isTable) {
    filterSeg = h(
      'div',
      {
        id: 'filter-changed',
        'data-testid': 'filter-changed',
        class: 'seg',
        role: 'group',
        'aria-label': 'Rows to show',
      },
      [
        h(
          'button',
          {
            id: 'rows-all',
            'data-testid': 'rows-all',
            type: 'button',
            class: 'btn btn-sm',
            'aria-pressed': !state.typeFilter && !state.filterChanged ? 'true' : 'false',
            onclick: () => {
              state.typeFilter = null;
              state.filterChanged = false;
              state.page = 1;
              pendingFocus = 'rows-all';
              refreshHook();
            },
          },
          ['All rows']
        ),
        h(
          'button',
          {
            id: 'rows-changed',
            'data-testid': 'rows-changed',
            type: 'button',
            class: 'btn btn-sm',
            'aria-pressed': !state.typeFilter && state.filterChanged ? 'true' : 'false',
            onclick: () => {
              state.typeFilter = null;
              state.filterChanged = true;
              state.page = 1;
              refreshHook();
            },
          },
          ['Rows with personal details']
        ),
        ...(state.typeFilter
          ? [
              h(
                'button',
                {
                  id: 'type-filter-clear',
                  'data-testid': 'type-filter-clear',
                  type: 'button',
                  class: 'btn btn-sm',
                  'aria-pressed': 'true',
                  onclick: () => {
                    state.typeFilter = null;
                    state.page = 1;
                    pendingFocus = 'rows-all';
                    refreshHook();
                  },
                },
                [typeLabel(state.typeFilter) + ' \u00d7']
              ),
            ]
          : []),
      ]
    );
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
  const info = isTable ? tableColumnInfo(entry) : null;
  let columnSeg = null;
  if (isTable && info.hasHidden) {
    columnSeg = h(
      'div',
      {
        id: 'column-filter',
        'data-testid': 'column-filter',
        class: 'seg',
        role: 'group',
        'aria-label': 'Columns',
        title: 'View only. Downloads include every column that isn\'t left out.',
      },
      [
        h(
          'button',
          {
            id: 'cols-personal',
            'data-testid': 'cols-personal',
            type: 'button',
            class: 'btn btn-sm',
            'aria-pressed': showAllColumns ? 'false' : 'true',
            onclick: () => {
              if (!showAllColumns) return;
              showAllColumns = false;
              pendingFocus = 'cols-personal';
              refreshHook();
            },
          },
          ['Columns with personal details']
        ),
        h(
          'button',
          {
            id: 'show-all-columns',
            'data-testid': 'show-all-columns',
            type: 'button',
            class: 'btn btn-sm',
            'aria-pressed': showAllColumns ? 'true' : 'false',
            onclick: () => {
              if (showAllColumns) return;
              showAllColumns = true;
              pendingFocus = 'show-all-columns';
              refreshHook();
            },
          },
          ['All ' + info.width + ' columns']
        ),
      ]
    );
  }
  const leftGroup = h(
    'div',
    { id: 'preview-note-left', 'data-testid': 'preview-note-left', class: 'preview-note-left' },
    [skipToTable, renderColorLegend()]
  );
  if (state.typeFilter) {
    leftGroup.appendChild(
      h('span', {
        id: 'type-filter',
        'data-testid': 'type-filter',
        class: 'visually-hidden',
        role: 'status',
        text: typeFilterText(entry, state.typeFilter),
      })
    );
  }
  leftGroup.appendChild(
    h('a', {
      id: 'coverage-link',
      'data-testid': 'coverage-link',
      class: 'coverage-link',
      href: '#/about',
      text: "What it doesn't check",
      onclick: (e) => {
        e.preventDefault();
        openAboutSection('not-checked');
      },
    })
  );
  const viewFilters = h(
    'div',
    { id: 'view-filters', 'data-testid': 'view-filters', class: 'view-filters' },
    [filterSeg, columnSeg].filter(Boolean)
  );
  const previewNote = h('div', { id: 'preview-note', 'data-testid': 'preview-note' }, [
    leftGroup,
    viewFilters,
  ]);
  previewChildren.push(previewNote);
  if (isTable) previewChildren.push(renderTable(entry, onOpen));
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
  // Restore focus in a microtask: the caller appends this fragment synchronously
  // on return, so the deferred callback runs against the connected DOM before
  // the next task (and before a user's next keypress can be lost to <body>).
  queueMicrotask(() => {
    if (pendingScrollToType) {
      pendingScrollToType = false;
      if (state.typeFilter) {
        const firstHit = document.querySelector(
          '#grid .type-hit, #row-cards .type-hit, [data-testid="doc"] .type-hit, [data-testid="doc-original"] .type-hit, [data-testid="doc-clean"] .type-hit'
        );
        if (firstHit) firstHit.scrollIntoView({ block: 'center', inline: 'nearest' });
      }
    }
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
  });
  return fragment;
}

function omitColumnsOf(entry) {
  return (entry.columns || [])
    .filter((c) => c.mode === 'OMIT' && typeof c.index === 'number')
    .map((c) => c.index);
}

export function cleanedText(entry) {
  if (!entry) return '';
  return renderDataset(entry.ds, entry.detections, state.treatments, R, omitColumnsOf(entry));
}

export function refreshReview() {
  refreshHook();
}
