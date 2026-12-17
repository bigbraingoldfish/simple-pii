// Export step: summary of what will change, what stays, the before-you-share
// box, the work reminder, the cleaned-file and report actions, and the toast.
import { h, trapFocusTab } from './dom.js';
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
import {
  canExport,
  summarize,
  reportName,
  reportMarkdown,
  cleanName,
} from '../engine/report.js';
import { openCheck } from './check.js';
import { mimeFor, downloadBytes } from './download.js';
import { mountToast, showToast, hideToast } from './toast.js';

export { mimeFor, downloadBytes };
export { mountToast, showToast, hideToast };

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

async function withGate(entry, fn) {
  try {
    await fn();
  } catch (err) {
    if (err && err.code === 'EXPORT_BLOCKED') {
      const n = canExport(entry.detections, R).mustDecide || 0;
      showToast('Decide on ' + n + ' item' + (n === 1 ? '' : 's') + ' first');
    } else {
      showToast("Sorry, that didn't work.");
    }
  }
}

export function renderActionBar(entry, { onDownloaded } = {}) {
  const gate = canExport(entry.detections, R);
  const summary = summarize(entry.detections, state.treatments, R);
  const n = gate.mustDecide;

  const downloadClean = h(
    'button',
    {
      id: 'download-clean',
      'data-testid': 'download-clean',
      type: 'button',
      class: 'btn btn-primary',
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
      class: 'btn btn-secondary',
      disabled: !gate.ok,
    },
    ['Copy text']
  );

  const statusLine = h('div', {
    id: 'status-line',
    'data-testid': 'status-line',
    class: 'action-bar-status',
  });

  if (n > 0) {
    statusLine.appendChild(
      h('span', {
        id: 'status-blocked',
        'data-testid': 'status-blocked',
        text:
          n +
          ' item' +
          (n === 1 ? '' : 's') +
          ' ' +
          (n === 1 ? 'needs' : 'need') +
          ' you before you download',
      })
    );
    statusLine.appendChild(
      h(
        'button',
        {
          id: 'go-to-decision',
          'data-testid': 'go-to-decision',
          type: 'button',
          class: 'btn btn-quiet',
          onclick: () => openCheck(),
        },
        ['Go to it']
      )
    );
    downloadClean.setAttribute('aria-describedby', 'status-blocked');
  } else {
    statusLine.appendChild(
      h('span', {
        id: 'status-ready',
        'data-testid': 'status-ready',
        text: 'Ready. ' + String(summary.changed) + ' details changed.',
      })
    );
  }

  downloadClean.addEventListener('click', () =>
    withGate(entry, async () => {
      const out = await exportCleaned();
      downloadBytes(out.name, out.bytes, mimeFor(entry.ds.kind));
      showToast('Downloaded ' + out.name);
      if (onDownloaded) onDownloaded(entry);
    })
  );

  copyClean.addEventListener('click', () =>
    withGate(entry, async () => {
      const out = await exportCleaned();
      await copyText(out.text);
      showToast('Cleaned text copied.');
    })
  );

  return h(
    'div',
    {
      id: 'action-bar',
      'data-testid': 'action-bar',
      class: 'action-bar',
    },
    [downloadClean, copyClean, statusLine]
  );
}

export function renderDonePanel(entry, { onBack } = {}) {
  const saveKey = h(
    'button',
    {
      id: 'save-key-open',
      'data-testid': 'save-key-open',
      type: 'button',
      class: 'btn btn-secondary',
      disabled: state.session.byToken.size === 0,
      onclick: openKeyDialog,
    },
    ['Save a restore key']
  );
  const reportMd = h(
    'button',
    {
      id: 'download-report-md',
      'data-testid': 'download-report-md',
      type: 'button',
      class: 'btn btn-secondary',
    },
    ['Download report']
  );
  const reportJson = h(
    'button',
    {
      id: 'download-report-json',
      'data-testid': 'download-report-json',
      type: 'button',
      class: 'btn btn-secondary',
    },
    ['JSON']
  );
  const back = h(
    'button',
    {
      id: 'done-back',
      'data-testid': 'done-back',
      type: 'button',
      class: 'btn btn-quiet',
      onclick: () => {
        if (onBack) onBack();
      },
    },
    ['Back to ' + entry.ds.name]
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
      downloadBytes(
        name,
        new TextEncoder().encode(reportMarkdown(built.report)),
        'text/markdown'
      );
      showToast('Downloaded ' + name);
    })
  );

  return h(
    'section',
    {
      id: 'done-panel',
      'data-testid': 'done-panel',
      class: 'done-panel',
    },
    [
      h('h2', {
        id: 'done-title',
        'data-testid': 'done-title',
        text: 'Saved ' + cleanName(entry.ds.name),
      }),
      h('div', { class: 'done-actions' }, [saveKey, reportMd, reportJson, back]),
    ]
  );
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
