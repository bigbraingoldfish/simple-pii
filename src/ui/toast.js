// Bottom-centre toast. Leaf module: imports only the DOM helper so every other
// module can raise a message without forming an import cycle.
import { h, clear } from './dom.js';

const DEFAULT_MS = 4000;
const UNDO_MS = 8000;

let timer = null;
let pendingUndo = null;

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
  const undo = typeof options.undo === 'function' ? options.undo : null;
  clear(toast);
  toast.appendChild(h('span', { class: 'toast-message', text: String(message) }));
  if (undo) {
    toast.appendChild(
      h(
        'button',
        {
          class: 'toast-undo btn btn-quiet',
          'data-testid': 'toast-undo',
          type: 'button',
          onclick: () => {
            const action = pendingUndo;
            hideToast();
            if (action) action();
          },
        },
        [options.undoLabel || 'Undo']
      )
    );
  }
  toast.hidden = false;
  if (timer) clearTimeout(timer);
  pendingUndo = undo;
  const duration = Number(options.duration) > 0 ? Number(options.duration) : undo ? UNDO_MS : DEFAULT_MS;
  timer = setTimeout(() => {
    toast.hidden = true;
    timer = null;
    pendingUndo = null;
  }, duration);
}

export function hideToast() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  pendingUndo = null;
  const toast = document.getElementById('toast');
  if (toast) toast.hidden = true;
}
