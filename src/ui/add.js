// Add step, paste dialog, and scan-progress overlay.
import { h, clear, trapFocusTab } from './dom.js';
import { hideToast } from './toast.js';
import { R } from './store.js';

const refs = {};
let handlers = {};
let dialogKeydown = null;
let pasteOpener = null;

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
  const dzIcon = h('span', { class: 'dropzone-icon', 'aria-hidden': 'true' });
  dzIcon.innerHTML =
    '<svg aria-hidden="true" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M12 18v-6"/><path d="M9 15l3-3 3 3"/></svg>';
  const dzTitle = h('p', { class: 'dropzone-title', text: 'Drop a file here' });
  const dzHint = h('p', {
    class: 'dropzone-hint',
    text: 'CSV, TSV, JSON, JSON Lines, or plain text, up to 25 MB',
  });
  const chooseFile = h(
    'button',
    {
      id: 'choose-file',
      'data-testid': 'choose-file',
      type: 'button',
      class: 'btn btn-primary btn-lg',
      onclick: (e) => {
        e.stopPropagation();
        if (handlers.pickFile) handlers.pickFile();
      },
    },
    ['Choose a file']
  );
  const pasteOpen = h(
    'button',
    {
      id: 'paste-open',
      'data-testid': 'paste-open',
      type: 'button',
      class: 'btn btn-secondary btn-lg',
      onclick: (e) => {
        e.stopPropagation();
        openPasteDialog();
      },
    },
    ['Paste text instead']
  );
  const startActions = h('div', { class: 'start-actions' }, [chooseFile, pasteOpen]);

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
    [dzIcon, dzTitle, startActions, dzHint]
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

  const sample = (key, title, badge) =>
    h(
      'button',
      {
        id: 'sample-' + key,
        'data-testid': 'sample-' + key,
        type: 'button',
        class: 'btn sample-chip',
        onclick: () => {
          if (handlers.onSample) handlers.onSample(key);
        },
      },
      [
        h('span', { class: 'sample-chip-title', text: title }),
        h('span', { class: 'sample-chip-kind', text: badge }),
      ]
    );

  const sampleChips = h('div', { class: 'sample-chips' }, [
    sample('tickets', 'Support tickets', 'CSV'),
    sample('customers', 'Customer list', 'CSV'),
    sample('email', 'Email thread', 'Text'),
    sample('chats', 'Chat log', 'JSON Lines'),
  ]);

  const trustStrip = h(
    'ul',
    { id: 'trust-strip', 'data-testid': 'trust-strip' },
    [
      h('li', { text: 'Runs in this browser tab. Nothing is uploaded. You check every change before you download.' }),
    ]
  );

  const loadError = h('div', {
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

  const noticeCard = renderNoticeCard();
  refs.noticeCard = noticeCard;

  const demoCard = renderDemoCard();

  const homeFiles = h(
    'section',
    { id: 'home-files', 'data-testid': 'home-files', class: 'home-files', hidden: true },
    [
      h('h2', { class: 'home-files-title', text: 'Your files' }),
      h('div', { id: 'home-file-list', 'data-testid': 'home-file-list' }),
    ]
  );

  const startLayout = h('div', { class: 'start-layout' }, [
    h('div', { class: 'start-main' }, [
      h('h1', {
        id: 'start-headline',
        'data-testid': 'start-headline',
        text: 'Make a file safe to give to AI.',
      }),
      h('p', {
        id: 'start-sub',
        'data-testid': 'start-sub',
        text: 'Simple PII finds names, emails, card numbers and other personal details and swaps them out, right here in your browser. You check every change before you download.',
      }),
      dropzone,
      loadError,
      openAsText,
      fileInput,
      h('p', { id: 'samples-label', 'data-testid': 'samples-label', text: 'No file handy? Try one of ours:' }),
      sampleChips,
      homeFiles,
      trustStrip,
      loadNote,
      noticeCard,
    ]),
    demoCard,
  ]);

  const step = h(
    'section',
    { id: 'add-step', 'data-testid': 'add-step' },
    [startLayout]
  );
  refs.addStep = step;
  return step;
}

function renderNoticeCard() {
  const notice = R.notices.notice;
  const whatLink = h(
    'a',
    {
      id: 'notice-what-link',
      'data-testid': 'notice-what-link',
      href: '#/about',
      class: 'notice-what-link',
      text: "What it doesn't check",
      onclick: (e) => {
        e.preventDefault();
        location.hash = '#/about';
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            const s = document.getElementById('not-checked');
            if (!s) return;
            s.scrollIntoView({ block: 'start' });
            const heading = s.querySelector('h2');
            if (heading) heading.focus({ preventScroll: true });
          });
        });
      },
    },
    []
  );
  const ack = h(
    'button',
    {
      id: 'notice-ack',
      'data-testid': 'notice-ack',
      type: 'button',
      class: 'btn btn-secondary',
      onclick: () => {
        if (handlers.onNoticeAck) handlers.onNoticeAck();
      },
    },
    [notice.button]
  );
  return h(
    'div',
    { id: 'notice-card', 'data-testid': 'notice-card', class: 'start-notice', hidden: true },
    [
      h('div', { class: 'start-notice-body' }, [
        h('h2', { text: notice.title }),
        ...notice.paragraphs.map((p) => h('p', { text: p })),
        whatLink,
      ]),
      ack,
    ]
  );
}

function renderDemoCard() {
  const block = (label, children) =>
    h('div', { class: 'start-demo-block' }, [
      h('div', { class: 'start-demo-label', text: label }),
      h('div', { class: 'start-demo-text' }, children),
    ]);
  return h(
    'aside',
    {
      id: 'demo-card',
      'data-testid': 'demo-card',
      class: 'start-demo',
      'aria-label': 'What Simple PII does',
    },
    [
      h('div', { class: 'start-demo-title', text: 'What you get back' }),
      h('div', { class: 'start-demo-card' }, [
        block('Your file', [
          'Hi, this is ',
          h('mark', { class: 'hl', 'data-status': 'applied' }, ['Maria Gonzalez']),
          '. Call me on ',
          h('mark', { class: 'hl', 'data-status': 'applied' }, ['(312) 555-0148']),
          ', about card ',
          h('mark', { class: 'hl', 'data-status': 'applied' }, ['4111 1111 1111 1111']),
          '.',
        ]),
        block('What you give the AI', [
          'Hi, this is ',
          h('span', { class: 'out', 'data-status': 'applied' }, ['[NAME_1]']),
          '. Call me on ',
          h('span', { class: 'out', 'data-status': 'applied' }, ['[PHONE_1]']),
          ', about card ',
          h('span', { class: 'out', 'data-status': 'applied' }, ['**** 1111']),
          '.',
        ]),
      ]),
      h('p', { class: 'start-demo-note' }, [
        'When the AI answers with ',
        h('code', { text: '[NAME_1]' }),
        ', paste its reply into Put values back and the real name returns. The list of swaps never leaves this tab.',
      ]),
    ]
  );
}

export function showNoticeCard() {
  if (refs.noticeCard) refs.noticeCard.hidden = false;
}

export function hideNoticeCard() {
  if (refs.noticeCard) refs.noticeCard.hidden = true;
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
        closePasteDialog({ returnFocus: false });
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
  pasteOpener = document.activeElement;
  refs.pasteText.value = '';
  refs.pasteName.value = 'pasted-text.txt';
  refs.pasteSubmit.disabled = true;
  refs.paste.hidden = false;
  if (!dialogKeydown) {
    dialogKeydown = (e) => {
      if (!refs.paste || refs.paste.hidden) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        closePasteDialog();
      } else if (e.key === 'Tab') {
        trapFocusTab(refs.paste, e);
      }
    };
    document.addEventListener('keydown', dialogKeydown, true);
  }
  if (refs.pasteText) refs.pasteText.focus();
}

export function closePasteDialog({ returnFocus = true } = {}) {
  if (!refs.paste) return;
  refs.paste.hidden = true;
  if (dialogKeydown) {
    document.removeEventListener('keydown', dialogKeydown, true);
    dialogKeydown = null;
  }
  if (returnFocus) {
    const opener = pasteOpener && pasteOpener.isConnected ? pasteOpener : document.getElementById('paste-open');
    if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
  }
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

export function showErrors(entries, { nameEach = entries.length > 1 } = {}) {
  if (!refs.loadError) return;
  clear(refs.loadError);
  for (const entry of entries) {
    const text = nameEach ? entry.name + ': ' + entry.message : entry.message;
    refs.loadError.appendChild(
      h('div', {
        class: 'load-error-line',
        'data-testid': 'load-error-line',
        text,
      })
    );
  }
  refs.loadError.hidden = false;
}

export function showError(message) {
  showErrors([{ name: '', message }], { nameEach: false });
}

export function clearError() {
  if (!refs.loadError) return;
  clear(refs.loadError);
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
