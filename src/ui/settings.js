// Settings dialog: remember choices on this computer, team rules, clear saved data.
import { h, trapFocusTab } from './dom.js';
import { downloadBytes } from './export.js';
import { openConfirm, isConfirmOpen } from './confirm.js';
import {
  R,
  state,
  activeEntry,
  setRemember,
  rulesFilePayload,
  importRulesText,
  clearSavedData,
} from './store.js';
import { withUpdate } from './update.js';

let refs = null;
let refreshHook = () => {};
let escapeHandler = null;

function plural(n, one, many) {
  return n + ' ' + (n === 1 ? one : many);
}

function hasSomethingToExport() {
  for (const [type, value] of Object.entries(state.chosenTreatments)) {
    const cat = R.byType.get(type);
    const def = cat ? cat.default : null;
    if (value !== def) return true;
  }
  return Object.keys(state.savedColumns).length > 0 || state.terms.length > 0;
}

function build() {
  const rememberToggle = h('input', {
    id: 'remember-toggle',
    'data-testid': 'remember-toggle',
    type: 'checkbox',
    checked: Boolean(state.remember),
    onchange: (event) => {
      setRemember(event.target.checked);
    },
  });

  const includeTerms = h('input', {
    id: 'rules-include-terms',
    'data-testid': 'rules-include-terms',
    type: 'checkbox',
  });

  const status = h('p', {
    id: 'rules-status',
    'data-testid': 'rules-status',
    role: 'status',
  });

  const exportButton = h(
    'button',
    {
      id: 'rules-export',
      'data-testid': 'rules-export',
      type: 'button',
      class: 'btn btn-secondary',
      disabled: true,
      onclick: () => {
        const payload = rulesFilePayload({ includeTerms: includeTerms.checked });
        downloadBytes(
          'simple-pii-rules.json',
          new TextEncoder().encode(JSON.stringify(payload, null, 2)),
          'application/json'
        );
      },
    },
    ['Export rules']
  );

  const exportHint = h('p', {
    id: 'rules-export-hint',
    'data-testid': 'rules-export-hint',
    text: 'Change a treatment or add a term first',
  });

  const syncExportState = () => {
    const on = hasSomethingToExport();
    exportButton.disabled = !on;
    exportHint.hidden = on;
  };

  const importInput = h('input', {
    id: 'rules-import',
    'data-testid': 'rules-import',
    type: 'file',
    accept: '.json,application/json',
    hidden: true,
    onchange: async (event) => {
      const input = event.target;
      const file = input.files && input.files[0];
      if (!file) return;
      let text = '';
      try {
        text = await file.text();
      } catch {
        text = '';
      }
      const result = await withUpdate(
        (activeEntry() && activeEntry().ds.name) || 'settings',
        ({ onProgress }) => importRulesText(text, { onProgress })
      );
      if (result && result.ok) {
        const total = result.treatments + result.columns + result.terms;
        status.textContent =
          total === 0
            ? 'Nothing to load: this rules file is empty.'
            : 'Loaded rules: ' +
              plural(result.treatments, 'treatment', 'treatments') +
              ', ' +
              plural(result.columns, 'column', 'columns') +
              ', ' +
              plural(result.terms, 'term', 'terms') +
              '.';
      } else {
        status.textContent = "That file isn't a Simple PII rules file.";
      }
      input.value = '';
      syncExportState();
      refreshHook();
    },
  });

  const clearButton = h(
    'button',
    {
      id: 'clear-saved',
      'data-testid': 'clear-saved',
      type: 'button',
      class: 'btn btn-secondary',
      onclick: () => {
        openConfirm({
          title: 'Clear saved data',
          question: 'Forget your saved choices and terms on this computer?',
          okLabel: 'Forget',
          onConfirm: async () => {
            await withUpdate(
              (activeEntry() && activeEntry().ds.name) || 'settings',
              ({ onProgress }) => clearSavedData({ onProgress })
            );
            rememberToggle.checked = Boolean(state.remember);
            status.textContent = 'Saved choices cleared.';
            refreshHook();
            document.getElementById('clear-saved')?.focus();
          },
        });
      },
    },
    ['Clear everything saved on this computer']
  );

  const closeButton = h(
    'button',
    {
      id: 'settings-close',
      'data-testid': 'settings-close',
      type: 'button',
      class: 'btn btn-secondary',
      onclick: () => closeSettings(),
    },
    ['Close']
  );

  const dialog = h(
    'div',
    {
      id: 'settings-dialog',
      'data-testid': 'settings-dialog',
      class: 'overlay',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'settings-title',
      hidden: true,
      onclick: (event) => {
        if (event.target === dialog) event.stopPropagation();
      },
    },
    [
      h('div', { class: 'dialog' }, [
        h('h2', { id: 'settings-title', text: 'Settings' }),
        h('div', { class: 'field-row' }, [
          rememberToggle,
          h('label', {
            for: 'remember-toggle',
            text: 'Remember my choices on this computer',
          }),
        ]),
        h('h3', { text: 'Team rules' }),
        h('p', {
          class: 'dialog-note',
          text: 'Export the treatments and column modes as a rules file that teammates can load.',
        }),
        h('div', { class: 'dialog-actions' }, [
          exportButton,
          h('label', { class: 'field-row inline', for: 'rules-include-terms' }, [
            includeTerms,
            'Include custom terms',
          ]),
        ]),
        exportHint,
        h('button', {
          id: 'rules-pick',
          'data-testid': 'rules-pick',
          type: 'button',
          class: 'btn btn-secondary',
          onclick: () => importInput.click(),
        }, ['Choose rules file']),
        importInput,
        status,
        h('h3', { text: 'Saved data' }),
        h('p', {
          class: 'dialog-note',
          text: 'Removes your remembered choices and the notice flag from this browser.',
        }),
        clearButton,
        h('div', { class: 'dialog-actions' }, [closeButton]),
      ]),
    ]
  );

  refs = { dialog, rememberToggle, includeTerms, status, importInput, exportHint };
  syncExportState();
  return refs;
}

export function mountSettings(onRefresh) {
  if (typeof onRefresh === 'function') refreshHook = onRefresh;
  if (document.getElementById('settings-dialog')) return;
  build();
  document.body.appendChild(refs.dialog);
}

export function openSettings() {
  if (!refs) mountSettings(refreshHook);
  refs.rememberToggle.checked = Boolean(state.remember);
  refs.dialog.hidden = false;
  if (refs.exportHint) {
    const on = hasSomethingToExport();
    const btn = refs.dialog.querySelector('#rules-export');
    if (btn) btn.disabled = !on;
    refs.exportHint.hidden = on;
  }
  refs.rememberToggle.focus();
  if (!escapeHandler) {
    escapeHandler = (event) => {
      if (isConfirmOpen()) return;
      if (event.key === 'Escape' && refs && !refs.dialog.hidden) {
        event.preventDefault();
        closeSettings();
      } else if (event.key === 'Tab' && refs && !refs.dialog.hidden) {
        trapFocusTab(refs.dialog, event);
      }
    };
    document.addEventListener('keydown', escapeHandler, true);
  }
}

export function closeSettings() {
  if (!refs) return;
  refs.dialog.hidden = true;
  if (escapeHandler) {
    document.removeEventListener('keydown', escapeHandler, true);
    escapeHandler = null;
  }
  const opener = document.getElementById('settings-open');
  if (opener && opener.isConnected) opener.focus();
}
