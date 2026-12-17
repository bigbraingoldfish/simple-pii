// Dependency-free hash router. No imports from main/clean/export.

let handler = null;
let scheduled = false;
let listening = false;

function schedule() {
  if (scheduled) return;
  scheduled = true;
  Promise.resolve().then(() => {
    if (!scheduled) return;
    scheduled = false;
    if (handler) handler();
  });
}

function ensureListeners() {
  if (listening) return;
  if (typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('popstate', schedule);
  window.addEventListener('hashchange', schedule);
}

export function onRoute(fn) {
  handler = typeof fn === 'function' ? fn : null;
  ensureListeners();
}

export function notifyRoute() {
  scheduled = false;
  if (handler) handler();
}

export function dispatch() {
  scheduled = false;
  if (handler) handler();
}

export function navigate(hash) {
  if (typeof window === 'undefined') return;
  window.history.pushState(null, '', window.location.pathname + window.location.search + hash);
  dispatch();
}

export function replaceRoute(hash) {
  if (typeof window === 'undefined') return;
  window.history.replaceState(null, '', window.location.pathname + window.location.search + hash);
  dispatch();
}

export function goHome() {
  navigate('#/');
}

export function goFiles() {
  navigate('#/files');
}
