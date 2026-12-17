// Export step: summary of what will change, what stays, the before-you-share
// box, the work reminder, the cleaned-file and report actions, and the toast.
import { h, fmt, trapFocusTab } from './dom.js';
import {
  R,
  state,
  exportCleaned,
  buildReportFor,
  NOW,
  markRestoreKeySaved,
  sourceEntriesForTab,
} from './store.js';
import { encryptKey } from '../engine/keyfile.js';
import { treatmentOf } from '../engine/treat.js';
import { canExport, countsByType, summarize, reportName, reportMarkdown, redactedColumns } from '../engine/report.js';
import { openCheck } from './check.js';
import { mimeFor, downloadBytes } from './download.js';
import { mountToast, showToast, hideToast } from './toast.js';

export { mimeFor, downloadBytes };
export { mountToast, showToast, hideToast };

const TREATMENT_WORD = {
  placeholder: 'Placeholder',
  mask: 'Mask',
  remove: 'Remove',
  keep: 'Keep',
};

function keptLine(summary) {
  const clauses = [];
  if (summary.keptByYou > 0) {
    const n = summary.keptByYou;
    clauses.push(
      fmt(n) +
        ' item' +
        (n === 1 ? '' : 's') +
        ' left unchanged because you chose to keep ' +
        (n === 1 ? 'it' : 'them') +
        '.'
    );
  }
  if (summary.leftForReview > 0) {
    const n = summary.leftForReview;
    clauses.push(
      fmt(n) +
        ' item' +
        (n === 1 ? '' : 's') +
        ' still need' +
        (n === 1 ? 's' : '') +
        ' your decision.'
    );
  }
  if (clauses.length === 0) return 'Nothing was left unchanged.';
  return clauses.join(' ');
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

function blockedMessage(n) {
  return decideReason(n);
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

function decideReason(n) {
  return 'Decide on ' + n + ' item' + (n === 1 ? '' : 's') + ' first';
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

  // ---------- Primary actions first ----------
  const primary = h('div', {
    id: 'export-primary-actions',
    'data-testid': 'export-primary-actions',
    class: 'export-primary-actions',
  });

  const downloadClean = h(
    'button',
    {
      id: 'download-clean',
      'data-testid': 'download-clean',
      type: 'button',
      class: 'btn btn-primary btn-lg',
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
      class: 'btn btn-secondary btn-lg',
      disabled: !gate.ok,
    },
    ['Copy cleaned text']
  );
  const reason = h(
    'div',
    {
      id: 'export-blocked-reason',
      'data-testid': 'export-blocked-reason',
      class: 'export-blocked-reason',
      role: 'alert',
      hidden: gate.ok,
    },
    [
      h('span', {
        id: 'export-blocked-text',
        'data-testid': 'export-blocked-text',
        text: decideReason(n),
      }),
      h(
        'button',
        {
          id: 'export-open-check',
          'data-testid': 'export-open-check',
          type: 'button',
          onclick: () => openCheck(),
        },
        ['Open Check these']
      ),
    ]
  );

  primary.appendChild(downloadClean);
  primary.appendChild(copyClean);
  primary.appendChild(reason);
  section.appendChild(primary);

  // ---------- Headline ----------
  section.appendChild(
    h('p', {
      id: 'export-headline',
      'data-testid': 'export-headline',
      class: 'export-headline',
      text:
        "We'll change " +
        fmt(summary.changed) +
        ' of ' +
        fmt(summary.detected) +
        (summary.detected === 1 ? ' item' : ' items'),
    })
  );

  section.appendChild(
    h('p', {
      id: 'export-kept',
      'data-testid': 'export-kept',
      text: keptLine(summary),
    })
  );

  // ---------- Collapsible details (built lazily) ----------
  const details = h('div', {
    id: 'export-details',
    'data-testid': 'export-details',
    class: 'export-details',
    hidden: true,
  });
  let detailsBuilt = false;

  const buildDetails = () => {
    const typeList = h('ul', { class: 'export-types' });
    for (const row of types) {
      typeList.appendChild(
        h(
          'li',
          { class: 'export-type', 'data-testid': 'export-type', dataset: { type: row.type } },
          [
            h('span', { class: 'export-type-label', text: row.label }),
            h('span', { class: 'export-type-count', text: fmt(row.detected) }),
            h('span', {
              class: 'export-type-treatment',
              text: TREATMENT_WORD[row.treatment] || row.treatment,
            }),
          ]
        )
      );
    }
    details.appendChild(typeList);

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
    details.appendChild(table);
    detailsBuilt = true;
  };

  const detailsToggle = h(
    'button',
    {
      id: 'export-details-toggle',
      'data-testid': 'export-details-toggle',
      type: 'button',
      'aria-expanded': 'false',
      'aria-controls': 'export-details',
      onclick: () => {
        const open = detailsToggle.getAttribute('aria-expanded') === 'true';
        if (!open && !detailsBuilt) buildDetails();
        detailsToggle.setAttribute('aria-expanded', open ? 'false' : 'true');
        detailsToggle.textContent = open ? 'Show details' : 'Hide details';
        details.hidden = open;
      },
    },
    ['Show details']
  );

  section.appendChild(detailsToggle);
  section.appendChild(details);

  // ---------- Before you share: what was not checked ----------
  const risk = h('section', {
    id: 'residual-risk',
    'data-testid': 'residual-risk',
    class: 'residual-risk',
  });
  risk.appendChild(h('h3', { text: 'Before you share' }));
  const notChecked = h('ul');
  for (const item of R.notices.notChecked) notChecked.appendChild(h('li', { text: item }));
  risk.appendChild(notChecked);
  risk.appendChild(h('p', { class: 'residual-reminder', text: R.notices.noFindingsWarning }));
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

  // ---------- Work reminder ----------
  const work = h('section', {
    id: 'work-reminder',
    'data-testid': 'work-reminder',
    class: 'work-reminder',
  });
  work.appendChild(h('p', { text: R.notices.workReminder }));
  work.appendChild(h('a', { href: '#/about', text: 'What to ask your team' }));
  section.appendChild(work);

  // ---------- Secondary actions ----------
  const actions = h('div', { class: 'export-actions' });
  const reportJson = h(
    'button',
    {
      id: 'download-report-json',
      'data-testid': 'download-report-json',
      type: 'button',
      class: 'btn btn-secondary',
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
      class: 'btn btn-secondary',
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
      downloadBytes(
        name,
        new TextEncoder().encode(JSON.stringify(built.report, null, 2)),
        'application/json'
      );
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

  actions.appendChild(reportJson);
  actions.appendChild(reportMd);
  if (state.session.byToken.size > 0) {
    actions.appendChild(
      h(
        'button',
        {
          id: 'save-key-open',
          'data-testid': 'save-key-open',
          type: 'button',
          class: 'btn btn-secondary',
          onclick: openKeyDialog,
        },
        ['Save restore key\u2026']
      )
    );
  }
  section.appendChild(actions);

  // ---------- Report preview: counts only ----------
  const preview = h('section', {
    id: 'report-preview',
    'data-testid': 'report-preview',
  });
  const dl = h('dl', {
    id: 'export-summary',
    'data-testid': 'export-summary',
    class: 'report-summary',
  });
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

  const cols = redactedColumns(entry.columns || [], R);
  if (cols.length > 0) {
    const list = h('ul', {
      id: 'report-preview-columns',
      'data-testid': 'report-preview-columns',
    });
    for (const c of cols) {
      let handling;
      if (c.mode === 'TEXT') handling = 'scanned as text';
      else if (c.mode === 'SKIP') handling = 'skipped';
      else handling = `${c.mode} (${treatmentOf(c.mode, state.treatments, R)})`;
      list.appendChild(
        h('li', {
          'data-testid': 'report-preview-column',
          text: `${c.name}: ${handling}`,
        })
      );
    }
    preview.appendChild(list);
  }
  section.appendChild(preview);

  return section;
}

// ---------- Save restore key dialog ----------

let keyDialog = null;
let keyRefs = null;
let keyEscapeHandler = null;

function buildKeyDialog() {
  const pass1 = h('input', {
    id: 'key-pass-1',
    'data-testid': 'key-pass-1',
    type: 'password',
    autocomplete: 'new-password',
  });
  const pass2 = h('input', {
    id: 'key-pass-2',
    'data-testid': 'key-pass-2',
    type: 'password',
    autocomplete: 'new-password',
  });
  const error = h('p', {
    id: 'key-error',
    'data-testid': 'key-error',
    role: 'alert',
    hidden: true,
  });
  const cancel = h(
    'button',
    { id: 'key-cancel', 'data-testid': 'key-cancel', type: 'button', class: 'btn btn-quiet', onclick: closeKeyDialog },
    ['Cancel']
  );
  const save = h(
    'button',
    { id: 'key-save', 'data-testid': 'key-save', type: 'button', class: 'btn btn-primary', disabled: true },
    ['Save key']
  );

  const dialog = h(
    'div',
    {
      id: 'key-dialog',
      'data-testid': 'key-dialog',
      class: 'overlay',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'key-title',
      hidden: true,
    },
    [
      h('div', { class: 'dialog' }, [
        h('h2', { id: 'key-title', text: 'Save a restore key' }),
        h('p', {
          class: 'key-hint',
          text: 'There is no way to recover a forgotten passphrase.',
        }),
        h('label', { for: 'key-pass-1', text: 'Passphrase' }),
        pass1,
        h('label', { for: 'key-pass-2', text: 'Enter it again' }),
        pass2,
        error,
        h('div', { class: 'dialog-actions' }, [cancel, save]),
      ]),
    ]
  );

  const refs = { dialog, pass1, pass2, error, cancel, save };
  const validate = () => {
    const p1 = pass1.value;
    const p2 = pass2.value;
    let message = '';
    if (p1.length === 0) message = '';
    else if (p1.length < 12) message = 'Use at least 12 characters.';
    else if (p2.length > 0 && p1 !== p2) message = "The passphrases don't match.";
    error.textContent = message;
    error.hidden = message === '';
    save.disabled = !(p1.length >= 12 && p2 === p1);
  };
  pass1.addEventListener('input', validate);
  pass2.addEventListener('input', validate);

  save.addEventListener('click', async () => {
    const p1 = pass1.value;
    if (!(p1.length >= 12 && pass2.value === p1)) return;
    save.disabled = true;
    try {
      const text = await encryptKey(sourceEntriesForTab(), p1, {
        iterations: 600000,
        now: NOW,
      });
      downloadBytes(
        'simple-pii-restore-key.json',
        new TextEncoder().encode(text),
        'application/json'
      );
      markRestoreKeySaved();
      closeKeyDialog();
      showToast('Restore key saved.');
    } catch {
      save.disabled = false;
      showToast("Sorry, that didn't work.");
    }
  });

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) event.stopPropagation();
  });

  return refs;
}

export function openKeyDialog() {
  hideToast();
  if (!keyDialog) {
    keyRefs = buildKeyDialog();
    keyDialog = keyRefs.dialog;
    document.body.appendChild(keyDialog);
  }
  keyRefs.pass1.value = '';
  keyRefs.pass2.value = '';
  keyRefs.error.textContent = '';
  keyRefs.error.hidden = true;
  keyRefs.save.disabled = true;
  keyDialog.hidden = false;
  keyRefs.pass1.focus();
  if (!keyEscapeHandler) {
    keyEscapeHandler = (event) => {
      if (event.key === 'Escape' && keyDialog && !keyDialog.hidden) {
        event.preventDefault();
        closeKeyDialog();
      } else if (event.key === 'Tab' && keyDialog && !keyDialog.hidden) {
        trapFocusTab(keyDialog, event);
      }
    };
    document.addEventListener('keydown', keyEscapeHandler, true);
  }
}

export function closeKeyDialog() {
  if (!keyDialog) return;
  keyDialog.hidden = true;
  keyRefs.pass1.value = '';
  keyRefs.pass2.value = '';
  const opener = document.getElementById('save-key-open');
  if (opener && opener.isConnected) opener.focus();
}
