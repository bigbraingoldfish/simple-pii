// Settings dialog: appearance, remember choices on this computer, team rules, clear saved data.
import { h, trapFocusTab } from './dom.js';
import { downloadBytes } from './export.js';
import { openConfirm, isConfirmOpen } from './confirm.js';
import {
  readThemePreference,
  setThemePreference,
  applyThemePreference,
} from './theme.js';
import {
  R,
  state,
  activeEntry,
  setRemember,
  rulesFilePayload,
  importRulesText,
  clearSavedData,
  formatSourceDate,
  NOW,
} from './store.js';
import { withUpdate } from './update.js';

let refs = null;
let refreshHook = () => {};
let escapeHandler = null;
let settingsOpener = null;

function plural(n, one, many) {
  return n + ' ' + (n === 1 ? one : many);
}

function syncThemeSeg() {
  if (!refs) return;
  const pref = readThemePreference() || 'system';
  for (const key of ['light', 'dark', 'system']) {
    const button = refs.themeButtons && refs.themeButtons[key];
    if (button) button.setAttribute('aria-pressed', key === pref ? 'true' : 'false');
  }
}

function themeButton(pref, label) {
  return h(
    'button',
    {
      id: 'theme-' + pref,
      'data-testid': 'theme-' + pref,
      type: 'button',
      class: 'btn',
      'aria-pressed': 'false',
      onclick: () => {
        setThemePreference(pref);
        syncThemeSeg();
      },
    },
    [label]
  );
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
    checked: true,
  });

  const rulesName = h('input', {
    id: 'rules-name',
    'data-testid': 'rules-name',
    type: 'text',
    value: 'Team rules',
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
      class: 'btn btn-primary',
      onclick: () => {
        const payload = rulesFilePayload({
          includeTerms: includeTerms.checked,
          name: rulesName.value,
        });
        downloadBytes(
          'simple-pii-rules-' + formatSourceDate(NOW) + '.json',
          new TextEncoder().encode(JSON.stringify(payload, null, 2)),
          'application/json'
        );
      },
    },
    ['Export team rules']
  );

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
            : 'Loaded "' +
              (result.name || 'Rules') +
              '": ' +
              plural(result.treatments, 'type', 'types') +
              ', ' +
              plural(result.columns, 'column', 'columns') +
              ', ' +
              plural(result.terms, 'word', 'words') +
              '.';
      } else {
        status.textContent = "That file isn't a Simple PII rules file.";
      }
      input.value = '';
      refreshHook();
    },
  });

  const importButton = h(
    'button',
    {
      id: 'rules-pick',
      'data-testid': 'rules-pick',
      type: 'button',
      class: 'btn btn-secondary',
      onclick: () => importInput.click(),
    },
    ['Import team rules']
  );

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
            applyThemePreference();
            syncThemeSeg();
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

  const themeLight = themeButton('light', 'Light');
  const themeDark = themeButton('dark', 'Dark');
  const themeSystem = themeButton('system', 'Match my computer');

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
      h('div', { class: 'dialog settings-grid' }, [
        h('h2', { id: 'settings-title', text: 'Settings' }),
        h('section', { class: 'settings-section', 'data-testid': 'settings-section-appearance' }, [
          h('h3', { text: 'Appearance' }),
          h(
            'div',
            {
              id: 'theme-seg',
              'data-testid': 'theme-seg',
              class: 'seg',
              role: 'group',
              'aria-label': 'Appearance',
            },
            [themeLight, themeDark, themeSystem]
          ),
        ]),
        h('section', { class: 'settings-section', 'data-testid': 'settings-section-yours' }, [
          h('h3', { text: 'Your settings' }),
          h('div', { class: 'check-row' }, [
            rememberToggle,
            h('label', {
              for: 'remember-toggle',
              text: 'Remember my settings on this computer',
            }),
          ]),
          h('p', {
            class: 'dialog-note',
            text: 'Your settings are remembered on this computer. Your data never is.',
          }),
        ]),
        h('section', { class: 'settings-section', 'data-testid': 'settings-section-rules' }, [
          h('h3', { text: 'Team rules' }),
          h('p', {
            class: 'dialog-note',
            'data-testid': 'rules-intro',
            text: 'Share how your team treats each type: export a rules file and send it to colleagues, who import it here.',
          }),
          h('div', { class: 'settings-field' }, [
            h('label', { class: 'field-label', for: 'rules-name', text: 'Rules file name' }),
            rulesName,
          ]),
          h('div', { class: 'check-row' }, [
            includeTerms,
            h('label', { for: 'rules-include-terms', text: 'Include custom terms' }),
          ]),
          h('div', { class: 'button-row' }, [exportButton, importButton]),
          importInput,
          status,
        ]),
        h('section', { class: 'settings-section', 'data-testid': 'settings-section-saved' }, [
          h('h3', { text: 'Saved data' }),
          clearButton,
          h('p', {
            class: 'dialog-note',
            text: 'Removes your remembered choices, your light or dark choice and the notice flag from this browser.',
          }),
        ]),
        h('div', { class: 'dialog-actions' }, [closeButton]),
      ]),
    ]
  );

  refs = {
    dialog,
    rememberToggle,
    includeTerms,
    rulesName,
    status,
    importInput,
    themeButtons: { light: themeLight, dark: themeDark, system: themeSystem },
  };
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
  settingsOpener = document.activeElement;
  refs.rememberToggle.checked = Boolean(state.remember);
  refs.dialog.hidden = false;
  syncThemeSeg();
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
  if (settingsOpener && settingsOpener.isConnected) settingsOpener.focus();
  else {
    const opener = document.getElementById('settings-open');
    if (opener && opener.isConnected) opener.focus();
  }
}
