// Blob downloads: a tiny module of its own so the Check these panel can
// trigger the cleaned-file download without importing the export screen.
import { h } from './dom.js';

export function mimeFor(kind) {
  if (kind === 'csv') return 'text/csv';
  if (kind === 'tsv') return 'text/tab-separated-values';
  if (kind === 'json') return 'application/json';
  if (kind === 'jsonl') return 'application/x-ndjson';
  return 'text/plain';
}

export function downloadBytes(name, bytes, mime) {
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: name });
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
