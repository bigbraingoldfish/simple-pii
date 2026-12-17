// Export step: summary of what will change, what stays, the before-you-share
// box, the work reminder, the cleaned-file and report actions, and the toast.
import { h, clear, trapFocusTab } from './dom.js';
import {
  R,
  state,
  exportCleaned,
  buildReportFor,
  NOW,
  markRestoreKeySaved,
  sourceEntriesForTab,
  ENCODING_LABEL,
  kindLabel,
  shapeText,
  fileSizeText,
  setDelimiter,
  setHeaderOverride,
} from './store.js';
import { withUpdate } from './update.js';
import { encryptKey } from '../engine/keyfile.js';
import {
  canExport,
  summarize,
  reportName,
  reportMarkdown,
  cleanName,
} from '../engine/report.js';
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

let menuOpen = false;
let detailsOpen = false;
let docListenersInstalled = false;
let currentBarRefresh = null;

function positionMenu() {
  const menu = document.getElementById('file-menu');
  const switcher = document.getElementById('file-switcher');
  if (!menu || !switcher) return;
  menu.hidden = !menuOpen;
  switcher.setAttribute('aria-expanded', String(menuOpen));
}

function closeMenu({ focusSwitcher = false } = {}) {
  if (!menuOpen) return;
  menuOpen = false;
  positionMenu();
  if (focusSwitcher) {
    const switcher = document.getElementById('file-switcher');
    if (switcher) switcher.focus();
  }
}

function installDocListeners() {
  if (docListenersInstalled) return;
  docListenersInstalled = true;
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && menuOpen) {
      event.preventDefault();
      closeMenu({ focusSwitcher: true });
    }
  });
  document.addEventListener('pointerdown', (event) => {
    if (!menuOpen) return;
    const target = event.target;
    if (target instanceof Element) {
      if (target.closest('#file-menu') || target.closest('#file-switcher')) return;
    }
    closeMenu();
  });
}

const DELIMITER_OPTIONS = [
  ['Comma', ','],
  ['Semicolon', ';'],
  ['Tab', '\t'],
  ['Pipe', '|'],
];

export function renderActionBar(
  entry,
  { onDownloaded, onSelectFile, onRemoveFile, onAddAnother, refresh } = {}
) {
  const gate = canExport(entry.detections, R);
  const summary = summarize(entry.detections, state.treatments, R);
  const n = gate.mustDecide;
  if (typeof refresh === 'function') currentBarRefresh = refresh;
  installDocListeners();

  // ----- File switcher + menu -----
  const switcherName = h('span', {
    id: 'file-switcher-name',
    class: 'file-switcher-name',
    'data-testid': 'file-switcher-name',
    text: entry.ds.name,
  });
  const switcherMeta = h('span', {
    id: 'file-switcher-meta',
    class: 'file-switcher-meta',
    'data-testid': 'file-switcher-meta',
    text: shapeText(entry.ds, entry),
  });
  const chevron = h('span', { class: 'file-switcher-chevron', 'aria-hidden': 'true', text: '\u25be' });
  const switcher = h(
    'button',
    {
      id: 'file-switcher',
      'data-testid': 'file-switcher',
      type: 'button',
      class: 'btn file-switcher',
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
      'aria-controls': 'file-menu',
      onclick: () => {
        menuOpen = !menuOpen;
        positionMenu();
        if (menuOpen) {
          const first = document.querySelector('#file-menu .file-item') || document.getElementById('add-another');
          if (first) first.focus();
        } else {
          switcher.focus();
        }
      },
    },
    [switcherName, switcherMeta, chevron]
  );

  const menuList = h('ul', {});
  for (const item of state.datasets) {
    const ds = item.ds;
    const remove = h(
      'button',
      {
        class: 'file-remove btn btn-quiet btn-icon',
        'data-testid': 'file-remove',
        type: 'button',
        'aria-label': 'Remove ' + ds.name,
        title: 'Remove ' + ds.name,
        text: '\u00d7',
        onclick: (e) => {
          e.stopPropagation();
          menuOpen = false;
          if (onRemoveFile) onRemoveFile(ds.id);
        },
      },
      []
    );
    const li = h(
      'li',
      {
        class: 'file-item',
        'data-testid': 'file-item',
        'data-id': ds.id,
        role: 'button',
        tabindex: '0',
        'aria-current': ds.id === state.activeId ? 'true' : 'false',
        onclick: () => {
          menuOpen = false;
          if (onSelectFile) onSelectFile(ds.id);
        },
        onkeydown: (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            menuOpen = false;
            if (onSelectFile) onSelectFile(ds.id);
          }
        },
      },
      [
        h('span', { class: 'file-name', text: ds.name }),
        h('span', { class: 'kind-badge', text: kindLabel(ds.kind) }),
        h('span', { class: 'file-size', text: fileSizeText(ds) }),
        remove,
      ]
    );
    menuList.appendChild(li);
  }
  const addAnother = h(
    'button',
    {
      id: 'add-another',
      'data-testid': 'add-another',
      type: 'button',
      class: 'btn btn-quiet',
      onclick: () => {
        menuOpen = false;
        if (onAddAnother) onAddAnother();
      },
    },
    ['Add another file']
  );
  const menu = h(
    'div',
    {
      id: 'file-menu',
      'data-testid': 'file-menu',
      class: 'file-menu',
      role: 'menu',
      hidden: !menuOpen,
    },
    [menuList, addAnother]
  );
  const switcherWrap = h('div', { class: 'file-switcher-wrap' }, [switcher, menu]);

  // ----- File details -----
  const detailsBody = h('div', { class: 'file-details-body' }, [
    h('span', {
      id: 'file-kind',
      'data-testid': 'file-kind',
      class: 'kind-badge',
      text: kindLabel(entry.ds.kind),
    }),
    h('span', {
      id: 'file-encoding',
      'data-testid': 'file-encoding',
      text: ENCODING_LABEL[entry.ds.encoding] || entry.ds.encoding || '',
    }),
  ]);
  if (entry.ds.kind === 'csv' || entry.ds.kind === 'tsv') {
    const select = h(
      'select',
      {
        id: 'delimiter-select',
        'data-testid': 'delimiter-select',
        'aria-label': 'Delimiter',
        onchange: async (e) => {
          const value = e.target.value;
          await withUpdate(entry.ds.name, ({ onProgress }) =>
            setDelimiter(entry, value, { onProgress })
          );
          if (currentBarRefresh) currentBarRefresh();
        },
      },
      DELIMITER_OPTIONS.map(([label, value]) => h('option', { value, text: label }))
    );
    select.value = entry.ds.delimiter;

    const checkbox = h('input', {
      type: 'checkbox',
      id: 'header-toggle',
      'data-testid': 'header-toggle',
      checked: Boolean(entry.ds.header),
      onchange: async (e) => {
        const checked = e.target.checked;
        await withUpdate(entry.ds.name, ({ onProgress }) =>
          setHeaderOverride(entry, checked, { onProgress })
        );
        if (currentBarRefresh) currentBarRefresh();
      },
    });
    detailsBody.appendChild(select);
    detailsBody.appendChild(
      h('label', { for: 'header-toggle' }, [checkbox, 'First row is a header'])
    );
  }
  const fileDetails = h(
    'details',
    { id: 'file-details', 'data-testid': 'file-details', class: 'file-details' },
    [h('summary', { text: 'File details' }), detailsBody]
  );
  fileDetails.open = detailsOpen;
  fileDetails.addEventListener('toggle', () => {
    detailsOpen = fileDetails.open;
  });

  // ----- View switch -----
  const isDoc =
    entry.ds.kind === 'text' || entry.ds.kind === 'json' || entry.ds.kind === 'jsonl';
  const viewButton = (id, testId, label, view) =>
    h(
      'button',
      {
        id,
        'data-testid': testId,
        type: 'button',
        'aria-pressed': state.view === view ? 'true' : 'false',
        onclick: () => {
          state.view = view;
          if (currentBarRefresh) currentBarRefresh();
        },
      },
      [label]
    );
  const viewSwitch = h(
    'div',
    {
      id: 'view-switch',
      'data-testid': 'view-switch',
      class: 'seg view-switch',
      role: 'group',
      'aria-label': 'Show',
    },
    [
      viewButton('view-clean', 'view-clean', 'Cleaned', 'clean'),
      viewButton('view-original', 'view-original', 'Original', 'original'),
      isDoc ? viewButton('view-split', 'view-split', 'Side by side', 'split') : null,
    ]
  );

  // ----- Status + actions -----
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
          onclick: () => {
            const card = document.querySelector('[data-testid="needs-you"]');
            if (card) card.focus();
          },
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
    [switcherWrap, fileDetails, viewSwitch, statusLine, copyClean, downloadClean]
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
