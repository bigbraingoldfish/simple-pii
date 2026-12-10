// Export step: summary of what will change, what stays, the before-you-share
// box, the work reminder, the cleaned-file and report actions, and the toast.
import { h, fmt } from './dom.js';
import { R, state, exportCleaned, buildReportFor } from './store.js';
import { canExport, countsByType, summarize, reportName, reportMarkdown } from '../engine/report.js';
import { openCheck } from './check.js';

const TREATMENT_WORD = {
  placeholder: 'placeholder',
  mask: 'mask',
  remove: 'remove',
  keep: 'keep',
};

export function mimeFor(kind) {
  if (kind === 'csv') return 'text/csv';
  if (kind === 'tsv') return 'text/tab-separated-values';
  if (kind === 'json') return 'application/json';
  if (kind === 'jsonl') return 'application/x-ndjson';
  return 'text/plain';
}

export function downloadBytes(name, bytes, mime) {
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: name });
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyText(text) {
  let copied = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {
    copied = false;
  }
  if (!copied) {
    const area = h('textarea', {
      style: { position: 'fixed', top: '-1000px', left: '-1000px', opacity: '0' },
    });
    area.value = text;
    document.body.appendChild(area);
    area.focus();
    area.select();
    try {
      document.execCommand('copy');
    } catch {
      /* clipboard unavailable: lastCopied still records the text */
    }
    area.remove();
  }
  window.__pii.lastCopied = text;
}

// ---------- Toast ----------

let toastTimer = null;

export function mountToast() {
  if (document.getElementById('toast')) return;
  const toast = h('div', {
    id: 'toast',
    'data-testid': 'toast',
    class: 'toast',
    role: 'status',
    'aria-live': 'polite',
    hidden: true,
  });
  document.body.appendChild(toast);
}

export function showToast(message) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = String(message);
  toast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
    toastTimer = null;
  }, 4000);
}

function blockedMessage(n) {
  return 'Decide on ' + n + ' item' + (n === 1 ? '' : 's') + ' before exporting.';
}

async function withGate(entry, fn) {
  try {
    await fn();
  } catch (err) {
    if (err && err.code === 'EXPORT_BLOCKED') {
      const n = canExport(entry.detections, R).mustDecide || 0;
      showToast(blockedMessage(n));
    } else {
      showToast("Sorry, that didn't work.");
    }
  }
}

export function renderExportStep(entry) {
  const gate = canExport(entry.detections, R);
  const n = gate.mustDecide;
  const summary = summarize(entry.detections, state.treatments, R);
  const types = countsByType(entry.detections, state.treatments, R);

  const section = h('section', {
    id: 'export-step-body',
    'data-testid': 'export-step-body',
    class: 'export-step-body',
  });

  section.appendChild(h('h2', { text: '3 Export' }));

  section.appendChild(
    h('p', {
      id: 'export-blocked',
      'data-testid': 'export-blocked',
      class: 'export-blocked',
      role: 'alert',
      hidden: gate.ok,
      text: blockedMessage(n),
    })
  );

  section.appendChild(
    h(
      'button',
      {
        id: 'export-open-check',
        'data-testid': 'export-open-check',
        type: 'button',
        hidden: gate.ok,
        onclick: () => openCheck(),
      },
      ['Open Check these']
    )
  );

  section.appendChild(
    h('p', {
      id: 'export-ready-note',
      'data-testid': 'export-ready-note',
      class: 'export-ready-note',
      hidden: !gate.ok,
      text: 'Nothing is waiting on a decision.',
    })
  );

  // Summary: what changes, then the by-type rows.
  const summaryParagraph = h('p', {
    id: 'export-summary',
    'data-testid': 'export-summary',
    text:
      "We'll change " +
      fmt(summary.changed) +
      ' of ' +
      fmt(summary.detected) +
      (summary.detected === 1 ? ' item' : ' items') +
      ' in ' +
      entry.ds.name +
      '.',
  });
  section.appendChild(summaryParagraph);

  const typeList = h('ul', { class: 'export-types' });
  for (const row of types) {
    typeList.appendChild(
      h('li', { class: 'export-type', 'data-testid': 'export-type', dataset: { type: row.type } }, [
        h('span', { class: 'export-type-label', text: row.label }),
        h('span', { class: 'export-type-count', text: fmt(row.detected) }),
        h('span', {
          class: 'export-type-treatment',
          text: TREATMENT_WORD[row.treatment] || row.treatment,
        }),
      ])
    );
  }
  section.appendChild(typeList);

  section.appendChild(
    h('p', {
      id: 'export-kept',
      'data-testid': 'export-kept',
      text:
        'Kept as they are: ' +
        fmt(summary.keptByYou + summary.leftForReview) +
        ' (' +
        fmt(summary.leftForReview) +
        ' not sure, ' +
        fmt(summary.keptByYou) +
        ' you chose to keep).',
    })
  );

  // Before you share: what was not checked, plus the honesty reminder.
  const risk = h('section', {
    id: 'residual-risk',
    'data-testid': 'residual-risk',
    class: 'residual-risk',
  });
  risk.appendChild(h('h3', { text: 'Before you share' }));
  const notChecked = h('ul');
  for (const item of R.notices.notChecked) notChecked.appendChild(h('li', { text: item }));
  risk.appendChild(notChecked);
  risk.appendChild(
    h('p', { class: 'residual-reminder', text: R.notices.noFindingsWarning })
  );
  if (entry.nonEnglish) {
    risk.appendChild(
      h('p', {
        id: 'residual-language',
        'data-testid': 'residual-language',
        text: R.notices.languageWarning,
      })
    );
  }
  section.appendChild(risk);

  // Work reminder.
  const work = h('section', {
    id: 'work-reminder',
    'data-testid': 'work-reminder',
    class: 'work-reminder',
  });
  work.appendChild(h('p', { text: R.notices.workReminder }));
  work.appendChild(h('a', { href: '#/about', text: 'What to ask your team' }));
  section.appendChild(work);

  // Actions.
  const actions = h('div', { class: 'export-actions' });
  const downloadClean = h(
    'button',
    {
      id: 'download-clean',
      'data-testid': 'download-clean',
      type: 'button',
      disabled: !gate.ok,
    },
    ['Download cleaned file']
  );
  const copyClean = h(
    'button',
    {
      id: 'copy-clean',
      'data-testid': 'copy-clean',
      type: 'button',
      disabled: !gate.ok,
    },
    ['Copy cleaned text']
  );
  const reportJson = h(
    'button',
    {
      id: 'download-report-json',
      'data-testid': 'download-report-json',
      type: 'button',
      disabled: !gate.ok,
    },
    ['Report (.json)']
  );
  const reportMd = h(
    'button',
    {
      id: 'download-report-md',
      'data-testid': 'download-report-md',
      type: 'button',
      disabled: !gate.ok,
    },
    ['Report (.md)']
  );

  downloadClean.addEventListener('click', () =>
    withGate(entry, async () => {
      const out = await exportCleaned();
      downloadBytes(out.name, out.bytes, mimeFor(entry.ds.kind));
      showToast('Downloaded ' + out.name);
    })
  );

  copyClean.addEventListener('click', () =>
    withGate(entry, async () => {
      const out = await exportCleaned();
      await copyText(out.text);
      showToast('Cleaned text copied.');
    })
  );

  reportJson.addEventListener('click', () =>
    withGate(entry, async () => {
      const built = await buildReportFor(entry);
      const name = reportName(entry.ds.name, 'json');
      downloadBytes(name, new TextEncoder().encode(JSON.stringify(built.report, null, 2)), 'application/json');
      showToast('Downloaded ' + name);
    })
  );

  reportMd.addEventListener('click', () =>
    withGate(entry, async () => {
      const built = await buildReportFor(entry);
      const name = reportName(entry.ds.name, 'md');
      downloadBytes(name, new TextEncoder().encode(reportMarkdown(built.report)), 'text/markdown');
      showToast('Downloaded ' + name);
    })
  );

  actions.appendChild(downloadClean);
  actions.appendChild(copyClean);
  actions.appendChild(reportJson);
  actions.appendChild(reportMd);
  section.appendChild(actions);

  // Report preview: counts and the by-type table, text only.
  const preview = h('section', {
    id: 'report-preview',
    'data-testid': 'report-preview',
  });
  preview.appendChild(h('h3', { text: 'Report preview' }));
  const dl = h('dl', { class: 'report-summary' });
  const previewRows = [
    ['Found', summary.detected],
    ['Changed', summary.changed],
    ['Kept by you', summary.keptByYou],
    ['Not sure, left as they were', summary.leftForReview],
    ['From terms you added', summary.terms],
    ['Must decide', summary.mustDecide],
  ];
  for (const [label, value] of previewRows) {
    dl.appendChild(h('dt', { text: label }));
    dl.appendChild(h('dd', { 'data-testid': 'report-preview-value', text: fmt(value) }));
  }
  preview.appendChild(dl);

  const table = h('table');
  table.appendChild(h('caption', { text: 'By type' }));
  const thead = h('thead');
  const headRow = h('tr');
  for (const label of ['Type', 'Found', 'Changed', 'Treatment']) {
    headRow.appendChild(h('th', { text: label }));
  }
  thead.appendChild(headRow);
  table.appendChild(thead);
  const tbody = h('tbody');
  for (const row of types) {
    tbody.appendChild(
      h('tr', { 'data-testid': 'report-preview-row', dataset: { type: row.type } }, [
        h('td', { text: row.label }),
        h('td', { text: fmt(row.detected) }),
        h('td', { text: fmt(row.changed) }),
        h('td', { text: TREATMENT_WORD[row.treatment] || row.treatment }),
      ])
    );
  }
  table.appendChild(tbody);
  preview.appendChild(table);
  section.appendChild(preview);

  return section;
}
