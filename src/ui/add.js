// Add step, paste dialog, and scan-progress overlay.
import { h, clear } from './dom.js';
import { hideToast } from './toast.js';

const refs = {};
let handlers = {};
let dialogKeydown = null;

export function renderProgress() {
  refs.progress = h('div', {
    id: 'scan-progress',
    'data-testid': 'scan-progress',
    role: 'progressbar',
    'aria-valuemin': '0',
    'aria-valuemax': '100',
    'aria-valuenow': '0',
    hidden: true,
  });
  refs.progressText = h('p', { id: 'scan-progress-text', 'data-testid': 'scan-progress-text' });
  refs.largeNote = h('p', {
    id: 'scan-large-note',
    'data-testid': 'scan-large-note',
    hidden: true,
    text: 'This is a large file. Checking it may take a minute.',
  });
  refs.cancel = h(
    'button',
    {
      id: 'scan-cancel',
      'data-testid': 'scan-cancel',
      type: 'button',
      onclick: () => {
        if (handlers.onCancel) handlers.onCancel();
      },
    },
    ['Cancel']
  );
  refs.progress.append(refs.progressText, refs.largeNote, refs.cancel);
  return refs.progress;
}

export function renderAddStep(handlersIn) {
  handlers = handlersIn;
  const dzTitle = h('p', { class: 'dropzone-title', text: 'Drop a file here' });
  const dzHint = h('p', {
    class: 'dropzone-hint',
    text: 'CSV, TSV, JSON, JSON Lines, or text \u00b7 up to 25 MB',
  });
  const chooseFile = h(
    'button',
    {
      id: 'choose-file',
      'data-testid': 'choose-file',
      type: 'button',
      onclick: (e) => {
        e.stopPropagation();
        if (handlers.pickFile) handlers.pickFile();
      },
    },
    ['Choose a file']
  );

  const dropzone = h(
    'div',
    {
      id: 'dropzone',
      'data-testid': 'dropzone',
      role: 'button',
      tabindex: '0',
      'aria-label': 'Drop a file here',
      onclick: () => {
        if (handlers.pickFile) handlers.pickFile();
      },
      onkeydown: (e) => {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
          e.preventDefault();
          if (handlers.pickFile) handlers.pickFile();
        }
      },
      ondragover: (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
      },
      ondragenter: (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
      },
      ondragleave: () => {
        dropzone.classList.remove('dragover');
      },
      ondrop: (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        if (handlers.onFiles) handlers.onFiles(Array.from(e.dataTransfer.files || []));
      },
    },
    [dzTitle, dzHint, chooseFile]
  );

  const fileInput = h('input', {
    id: 'file-input',
    'data-testid': 'file-input',
    type: 'file',
    multiple: true,
    hidden: true,
    onchange: () => {
      if (handlers.onFiles) handlers.onFiles(Array.from(fileInput.files || []));
    },
  });
  refs.fileInput = fileInput;

  const pasteOpen = h(
    'button',
    {
      id: 'paste-open',
      'data-testid': 'paste-open',
      type: 'button',
      onclick: () => openPasteDialog(),
    },
    ['Paste text']
  );

  const sample = (id, key, title, desc, badge) =>
    h(
      'button',
      {
        id: 'sample-' + key,
        'data-testid': 'sample-' + key,
        type: 'button',
        class: 'sample-card',
        onclick: () => {
          if (handlers.onSample) handlers.onSample(key);
        },
      },
      [
        h('span', { class: 'sample-title', text: title }),
        h('span', { class: 'sample-desc', text: desc }),
        h('span', { class: 'kind-badge', text: badge }),
      ]
    );

  const sampleGrid = h('div', { class: 'sample-grid' }, [
    sample('sample-tickets', 'tickets', 'Support tickets', '24 tickets with card numbers, addresses, and passwords in the text', 'CSV'),
    sample('sample-customers', 'customers', 'Customer list', 'A 12-row customer export with names, emails, birthdays, and ZIP codes', 'CSV'),
    sample('sample-email', 'email', 'Email thread', 'A billing email with a card number, bank details, and signatures', 'Text'),
    sample('sample-chats', 'chats', 'Chat log', 'Five support chats in JSON Lines', 'JSON Lines'),
  ]);

  const trustStrip = h(
    'ul',
    { id: 'trust-strip', 'data-testid': 'trust-strip' },
    [
      h('li', { text: 'Runs in this browser tab. Nothing is uploaded.' }),
      h('li', {
        text: 'Your files never leave this computer and are gone when you close the tab. Only your settings are remembered if you turn that on.',
      }),
      h('li', { text: 'You review every change before you export.' }),
    ]
  );

  const loadError = h('p', {
    id: 'load-error',
    'data-testid': 'load-error',
    class: 'load-error',
    role: 'alert',
    hidden: true,
  });
  const openAsText = h(
    'button',
    {
      id: 'open-as-text',
      'data-testid': 'open-as-text',
      type: 'button',
      class: 'btn btn-secondary',
      hidden: true,
      onclick: () => {
        if (handlers.onOpenAsText) handlers.onOpenAsText();
      },
    },
    ['Open as plain text']
  );
  const loadNote = h('p', { id: 'load-note', 'data-testid': 'load-note', hidden: true });

  refs.loadError = loadError;
  refs.openAsText = openAsText;
  refs.loadNote = loadNote;

  const step = h(
    'section',
    { id: 'add-step', 'data-testid': 'add-step' },
    [
      dropzone,
      loadError,
      openAsText,
      fileInput,
      pasteOpen,
      h('p', { text: 'No data handy? Try a sample:' }),
      sampleGrid,
      trustStrip,
      loadNote,
    ]
  );
  refs.addStep = step;
  return step;
}

export function renderPasteDialog() {
  const textarea = h('textarea', {
    id: 'paste-text',
    'data-testid': 'paste-text',
    oninput: () => {
      submit.disabled = textarea.value.trim().length === 0;
    },
  });
  const nameInput = h('input', {
    id: 'paste-name',
    'data-testid': 'paste-name',
    type: 'text',
    value: 'pasted-text.txt',
  });
  const submit = h(
    'button',
    {
      id: 'paste-submit',
      'data-testid': 'paste-submit',
      type: 'button',
      disabled: true,
      onclick: () => {
        const name = nameInput.value.trim() || 'pasted-text.txt';
        const text = textarea.value;
        closePasteDialog();
        if (handlers.onPaste) handlers.onPaste(name, text);
      },
    },
    ['Check this text']
  );
  const cancel = h(
    'button',
    {
      id: 'paste-cancel',
      'data-testid': 'paste-cancel',
      type: 'button',
      onclick: () => closePasteDialog(),
    },
    ['Cancel']
  );

  refs.paste = h(
    'div',
    {
      id: 'paste-dialog',
      'data-testid': 'paste-dialog',
      class: 'overlay',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'paste-title',
      hidden: true,
    },
    [
      h('div', { class: 'dialog' }, [
        h('h2', { id: 'paste-title', text: 'Paste text' }),
        h('label', { for: 'paste-text', text: 'Text' }),
        textarea,
        h('label', { for: 'paste-name', text: 'File name' }),
        nameInput,
        h('div', { class: 'dialog-actions' }, [cancel, submit]),
      ]),
    ]
  );
  refs.pasteText = textarea;
  refs.pasteName = nameInput;
  refs.pasteSubmit = submit;
  return refs.paste;
}

export function openPasteDialog() {
  hideToast();
  if (!refs.paste) return;
  refs.paste.hidden = false;
  if (!dialogKeydown) {
    dialogKeydown = (e) => {
      if (e.key === 'Escape' && refs.paste && !refs.paste.hidden) {
        e.preventDefault();
        closePasteDialog();
      }
    };
    document.addEventListener('keydown', dialogKeydown, true);
  }
  if (refs.pasteText) refs.pasteText.focus();
}

export function closePasteDialog() {
  if (!refs.paste) return;
  refs.paste.hidden = true;
}

export function showProgress({ name, bytes, mode = 'checking' } = {}) {
  if (!refs.progress) return;
  refs.progressName = name || '';
  refs.progressMode = mode;
  refs.progress.hidden = false;
  refs.progress.setAttribute('aria-valuenow', '0');
  refs.progress.classList.toggle('progress-update', mode === 'updating');
  const prefix = mode === 'updating' ? 'Updating ' : 'Checking ';
  if (refs.progressText) {
    refs.progressText.textContent = prefix + refs.progressName + '\u2026 0%';
  }
  if (refs.largeNote) {
    if (mode === 'updating') refs.largeNote.hidden = true;
    else refs.largeNote.hidden = !(Number(bytes) >= 5242880);
  }
}

export function updateProgress(fraction) {
  if (!refs.progress) return;
  const pct = Math.max(0, Math.min(100, Math.round((Number(fraction) || 0) * 100)));
  refs.progress.setAttribute('aria-valuenow', String(pct));
  const prefix = refs.progressMode === 'updating' ? 'Updating ' : 'Checking ';
  if (refs.progressText) {
    refs.progressText.textContent = prefix + (refs.progressName || '') + '\u2026 ' + pct + '%';
  }
}

export function hideProgress() {
  if (refs.progress) refs.progress.hidden = true;
}

export function showError(message) {
  if (!refs.loadError) return;
  refs.loadError.textContent = String(message);
  refs.loadError.hidden = false;
}

export function clearError() {
  if (!refs.loadError) return;
  refs.loadError.textContent = '';
  refs.loadError.hidden = true;
}

export function showOpenAsText() {
  if (refs.openAsText) refs.openAsText.hidden = false;
}

export function hideOpenAsText() {
  if (refs.openAsText) refs.openAsText.hidden = true;
}

export function showNote(text) {
  if (!refs.loadNote) return;
  refs.loadNote.textContent = String(text);
  refs.loadNote.hidden = false;
}

export function clearNote() {
  if (!refs.loadNote) return;
  refs.loadNote.textContent = '';
  refs.loadNote.hidden = true;
}

export function pickFile() {
  if (refs.fileInput) refs.fileInput.click();
}

export function addStepElement() {
  return refs.addStep;
}

export function setupHandlers(h) {
  handlers = h;
}
