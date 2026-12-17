// Confirmation dialog for actions that throw work away.
import { h } from './dom.js';
import { hideToast } from './toast.js';

let dialog = null;
let titleEl = null;
let questionEl = null;
let okBtn = null;
let cancelBtn = null;
let keyListener = null;
let currentOk = null;
let currentCancel = null;
let returnFocus = null;

function build() {
  titleEl = h('h2', { id: 'confirm-title', 'data-testid': 'confirm-title', text: 'Are you sure?' });
  questionEl = h('p', { id: 'confirm-question', 'data-testid': 'confirm-question' });
  cancelBtn = h(
    'button',
    {
      id: 'confirm-cancel',
      'data-testid': 'confirm-cancel',
      type: 'button',
      class: 'btn btn-secondary',
      onclick: () => closeConfirm(false),
    },
    ['Cancel']
  );
  okBtn = h(
    'button',
    {
      id: 'confirm-ok',
      'data-testid': 'confirm-ok',
      type: 'button',
      class: 'btn btn-primary',
      onclick: () => closeConfirm(true),
    },
    ['OK']
  );

  dialog = h(
    'div',
    {
      id: 'confirm-dialog',
      'data-testid': 'confirm-dialog',
      class: 'overlay',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'confirm-title',
      hidden: true,
      onclick: (event) => {
        if (event.target === dialog) closeConfirm(false);
      },
    },
    [
      h('div', { class: 'dialog' }, [
        titleEl,
        questionEl,
        h('div', { class: 'dialog-actions' }, [cancelBtn, okBtn]),
      ]),
    ]
  );
  document.body.appendChild(dialog);
}

function installKeyListener() {
  if (keyListener) return;
  keyListener = (event) => {
    if (!dialog || dialog.hidden) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeConfirm(false);
    } else if (event.key === 'Tab') {
      const other = document.activeElement === okBtn ? cancelBtn : okBtn;
      if (document.activeElement === okBtn || document.activeElement === cancelBtn) {
        event.preventDefault();
        other.focus();
      }
    }
  };
  document.addEventListener('keydown', keyListener, true);
}

function removeKeyListener() {
  if (!keyListener) return;
  document.removeEventListener('keydown', keyListener, true);
  keyListener = null;
}

function closeConfirm(confirmed) {
  if (!dialog) return;
  dialog.hidden = true;
  removeKeyListener();
  const ok = currentOk;
  const cancel = currentCancel;
  currentOk = null;
  currentCancel = null;
  const back = returnFocus;
  returnFocus = null;
  if (confirmed) {
    if (ok) ok();
  } else {
    if (back && back.isConnected && typeof back.focus === 'function') back.focus();
    if (cancel) cancel();
  }
}

export function openConfirm({
  title = 'Are you sure?',
  question = '',
  okLabel = 'OK',
  onConfirm = null,
  onCancel = null,
} = {}) {
  if (!dialog) build();
  hideToast();
  titleEl.textContent = String(title);
  questionEl.textContent = String(question);
  okBtn.textContent = String(okLabel);
  currentOk = typeof onConfirm === 'function' ? onConfirm : null;
  currentCancel = typeof onCancel === 'function' ? onCancel : null;
  returnFocus = document.activeElement;
  dialog.hidden = false;
  installKeyListener();
  cancelBtn.focus();
}

export function isConfirmOpen() {
  return Boolean(dialog && !dialog.hidden);
}
