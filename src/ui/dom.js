// Tiny DOM helper. No HTML parsing of dynamic values: user data can only
// reach the page as text nodes or attribute values.

const BOOLEAN_ATTRS = new Set(['hidden', 'disabled', 'multiple', 'checked', 'selected', 'readonly']);

function appendChildren(node, children) {
  if (children == null) return;
  if (Array.isArray(children)) {
    for (const child of children) appendChildren(node, child);
    return;
  }
  if (typeof children === 'string' || typeof children === 'number') {
    node.appendChild(document.createTextNode(String(children)));
    return;
  }
  if (children instanceof Node) node.appendChild(children);
}

export function h(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null) continue;
    if (key === 'class') {
      node.setAttribute('class', String(value));
    } else if (key === 'text') {
      node.textContent = String(value);
    } else if (key === 'dataset') {
      for (const [dk, dv] of Object.entries(value)) {
        if (dv === undefined || dv === null) continue;
        node.setAttribute('data-' + dk, String(dv));
      }
    } else if (key === 'style') {
      for (const [sk, sv] of Object.entries(value)) node.style.setProperty(sk, String(sv));
    } else if (BOOLEAN_ATTRS.has(key)) {
      if (value) node.setAttribute(key, '');
      else node.removeAttribute(key);
      if (key === 'hidden' || key === 'disabled' || key === 'multiple') node[key] = Boolean(value);
    } else if (/^on[a-z]+$/.test(key)) {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else {
      node.setAttribute(key, String(value));
    }
  }
  appendChildren(node, children);
  return node;
}

export function clear(node) {
  if (!node) return;
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function fmt(n) {
  return Number(n).toLocaleString('en-US');
}
