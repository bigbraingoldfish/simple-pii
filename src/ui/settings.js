// Settings dialog: remember choices on this computer, team rules, clear saved data.
import { h } from './dom.js';
import { downloadBytes } from './export.js';
import { openConfirm, isConfirmOpen } from './confirm.js';
import {
  state,
  setRemember,
  rulesFilePayload,
  importRulesText,
  clearSavedData,
} from './store.js';

let refs = null;
let refreshHook = () => {};
let escapeHandler = null;

function plural(n, one, many) {
  return n + ' ' + (n === 1 ? one : many);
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

  const importInput = h('input', {
    id: 'rules-import',
    'data-testid': 'rules-import',
    type: 'file',
    accept: '.json,application/json',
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
      const result = await importRulesText(text);
      if (result && result.ok) {
        status.textContent =
          'Loaded rules: ' +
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
      refreshHook();
    },
  });

  const clearButton = h(
    'button',
    {
      id: 'clear-saved',
      'data-testid': 'clear-saved',
      type: 'button',
      onclick: () => {
        openConfirm({
          title: 'Clear saved data',
          question: 'Forget your saved choices and terms on this computer?',
          okLabel: 'Forget',
          onConfirm: () => {
            clearSavedData();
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
        h('label', { class: 'field-row inline', for: 'rules-import', text: 'Import rules' }),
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

  refs = { dialog, rememberToggle, includeTerms, status, importInput };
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
  refs.rememberToggle.focus();
  if (!escapeHandler) {
    escapeHandler = (event) => {
      if (isConfirmOpen()) return;
      if (event.key === 'Escape' && refs && !refs.dialog.hidden) {
        event.preventDefault();
        closeSettings();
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
}
