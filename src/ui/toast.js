// Bottom-left toast. Imports the DOM helper and the single undo slot so the
// Undo button always reverts the most recent change only.
import { h, clear } from './dom.js';
import { undoLastChange } from './store.js';

const DEFAULT_MS = 4000;
const UNDO_MS = 8000;

let timer = null;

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

export function showToast(message, options = {}) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  const undo = Boolean(options.undo);
  clear(toast);
  toast.appendChild(h('span', { class: 'toast-message', text: String(message) }));
  if (typeof options.detail === 'string' && options.detail.length > 0) {
    toast.appendChild(h('span', { class: 'toast-detail', text: String(options.detail) }));
  }
  if (undo) {
    toast.appendChild(
      h(
        'button',
        {
          class: 'toast-undo btn btn-quiet',
          'data-testid': 'toast-undo',
          type: 'button',
          onclick: () => {
            hideToast();
            undoLastChange();
          },
        },
        [options.undoLabel || 'Undo']
      )
    );
  }
  toast.hidden = false;
  const mobileBar = document.getElementById('mobile-bar');
  let bottom = 16;
  if (mobileBar && !mobileBar.hidden) {
    const style = window.getComputedStyle(mobileBar);
    const rect = mobileBar.getBoundingClientRect();
    if (style.display !== 'none' && rect.height > 0) bottom = rect.height + 16;
  }
  toast.style.bottom = bottom + 'px';
  if (timer) clearTimeout(timer);
  const duration =
    Number(options.duration) > 0 ? Number(options.duration) : undo ? UNDO_MS : DEFAULT_MS;
  timer = setTimeout(() => {
    toast.hidden = true;
    timer = null;
  }, duration);
}

export function hideToast() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  const toast = document.getElementById('toast');
  if (toast) toast.hidden = true;
}
