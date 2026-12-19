import { treatmentOf } from './treat.js';
import { detectText } from './detect.js';

export function columnNameIsPersonal(text, R) {
  const value = String(text == null ? '' : text);
  if (value.trim().length === 0) return false;
  const hits = detectText(value, { R, names: false, terms: [] });
  return hits.length > 0;
}

export function redactedColumns(columns, R) {
  const list = Array.isArray(columns) ? columns : [];
  let n = 0;
  return list.map((c) => {
    const source =
      typeof c.path === 'string' && c.path.length > 0 ? c.path : c.name;
    if (!columnNameIsPersonal(source, R)) return { ...c };
    n += 1;
    return { ...c, name: '[redacted field ' + n + ']' };
  });
}

export async function sha256Hex(data) {
  let bytes;
  if (typeof data === 'string') bytes = new TextEncoder().encode(data);
  else if (data instanceof Uint8Array) bytes = data;
  else if (data instanceof ArrayBuffer) bytes = new Uint8Array(data);
  else bytes = new TextEncoder().encode(String(data == null ? '' : data));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const view = new Uint8Array(digest);
  let hex = '';
  for (const b of view) hex += b.toString(16).padStart(2, '0');
  return hex;
}

export function baseName(name) {
  const s = String(name == null ? '' : name);
  const dot = s.lastIndexOf('.');
  if (dot <= 0) return { base: s, ext: 'txt' };
  return { base: s.slice(0, dot), ext: s.slice(dot + 1).toLowerCase() };
}

export function cleanName(name) {
  const { base, ext } = baseName(name);
  return `${base}-clean.${ext}`;
}

export function reportName(name, fmt) {
  const { base } = baseName(name);
  return `${base}-report.${fmt}`;
}

function isRestricted(type, R) {
  const entry = R && R.byType && R.byType.get(type);
  return Boolean(entry && entry.restricted);
}

export function summarize(detections, treatments, R) {
  const list = detections || [];
  let changed = 0;
  let keptByYou = 0;
  let leftForReview = 0;
  let mustDecide = 0;
  let terms = 0;
  for (const d of list) {
    const treatment = treatmentOf(d.type, treatments, R);
    if (d.status === 'applied' && treatment !== 'keep') changed += 1;
    if (d.status === 'ignored') keptByYou += 1;
    else if (d.status === 'applied' && treatment === 'keep') keptByYou += 1;
    if (d.status === 'pending') {
      if (isRestricted(d.type, R)) mustDecide += 1;
      else leftForReview += 1;
    }
    if (d.method === 'term') terms += 1;
  }
  return {
    detected: list.length,
    changed,
    keptByYou,
    leftForReview,
    mustDecide,
    terms,
  };
}

export function canExport(detections, R) {
  let mustDecide = 0;
  for (const d of detections || []) {
    if (d.status === 'pending' && isRestricted(d.type, R)) mustDecide += 1;
  }
  return { ok: mustDecide === 0, mustDecide };
}

export function countsByType(detections, treatments, R) {
  const list = detections || [];
  const byType = new Map();
  for (const d of list) {
    if (!byType.has(d.type)) byType.set(d.type, []);
    byType.get(d.type).push(d);
  }
  const out = [];
  for (const entry of R.catalog) {
    const items = byType.get(entry.type);
    if (!items || items.length === 0) continue;
    let changed = 0;
    for (const d of items) {
      const treatment = treatmentOf(d.type, treatments, R);
      if (d.status === 'applied' && treatment !== 'keep') changed += 1;
    }
    out.push({
      type: entry.type,
      label: entry.label,
      detected: items.length,
      changed,
      treatment: treatmentOf(entry.type, treatments, R),
    });
  }
  return out;
}

export function buildReport({
  ds,
  detections,
  columns,
  treatments,
  nonEnglish,
  now,
  inputSha256,
  output,
  restoreKeySaved,
  termsCount,
  version,
  R,
}) {
  const isTable = ds.kind === 'csv' || ds.kind === 'tsv';
  const isJson = ds.kind === 'json' || ds.kind === 'jsonl';
  let rows = null;
  if (isTable) rows = (ds.rows ? ds.rows.length : 0) - (ds.header ? 1 : 0);
  else if (isJson) rows = ds.records == null ? null : ds.records;
  const reportColumns =
    isTable || isJson
      ? redactedColumns(
          (Array.isArray(columns) ? columns : [])
            .filter((c) => c.mode !== 'OMIT')
            .map((c) => ({
            name: c.name,
            path: c.path,
            mode: c.mode,
            treatment:
              c.mode === 'TEXT' || c.mode === 'SKIP' ? null : treatmentOf(c.mode, treatments, R),
          })),
          R
        ).map(({ name, mode, treatment }) => ({ name, mode, treatment }))
      : [];
  const columnCount = isTable || isJson ? (Array.isArray(columns) ? columns.length : null) : null;

  return {
    tool: 'Simple PII',
    version,
    rulesVersion: R.version,
    generatedAt: now,
    input: {
      name: ds.name,
      kind: ds.kind,
      bytes: ds.bytes,
      sha256: inputSha256,
      encoding: ds.encoding,
      rows,
      columns: columnCount,
      delimiter: isTable ? ds.delimiter : null,
      header: isTable ? ds.header : null,
    },
    output: {
      name: output.name,
      bytes: output.bytes,
      sha256: output.sha256,
    },
    summary: summarize(detections, treatments, R),
    types: countsByType(detections, treatments, R),
    columns: reportColumns,
    customTerms: termsCount,
    restoreKeySaved: Boolean(restoreKeySaved),
    warnings: nonEnglish ? [R.notices.languageWarning] : [],
    notChecked: R.notices.notChecked,
    notice: R.notices.notice.paragraphs,
  };
}

export function reportMarkdown(report) {
  const lines = [];
  lines.push(`# Simple PII report: ${report.input.name}`);
  lines.push('');
  lines.push(
    `Generated ${report.generatedAt} by Simple PII ${report.version} (rules ${report.rulesVersion}).`
  );
  lines.push('');
  lines.push('## Files');
  lines.push(
    `- Original: ${report.input.name}, ${report.input.bytes} bytes, SHA-256 ${report.input.sha256}`
  );
  lines.push(
    `- Cleaned: ${report.output.name}, ${report.output.bytes} bytes, SHA-256 ${report.output.sha256}`
  );
  lines.push('');
  lines.push('## Summary');
  lines.push(`- Found: ${report.summary.detected}`);
  lines.push(`- Changed: ${report.summary.changed}`);
  lines.push(`- Kept by you: ${report.summary.keptByYou}`);
  lines.push(`- Not sure, left as they were: ${report.summary.leftForReview}`);
  lines.push(`- From terms you added: ${report.summary.terms}`);
  lines.push('');
  lines.push('## By type');
  lines.push('| Type | Found | Changed | Treatment |');
  lines.push('| --- | --- | --- | --- |');
  for (const t of report.types || []) {
    lines.push(`| ${t.label} | ${t.detected} | ${t.changed} | ${t.treatment} |`);
  }
  lines.push('');
  const cols = report.columns || [];
  if (cols.length > 0) {
    lines.push('## Columns');
    lines.push('| Column | Handling |');
    lines.push('| --- | --- |');
    for (const c of cols) {
      let handling;
      if (c.mode === 'TEXT') handling = 'scanned as text';
      else if (c.mode === 'SKIP') handling = 'skipped';
      else handling = `${c.mode} (${c.treatment})`;
      lines.push(`| ${c.name} | ${handling} |`);
    }
    lines.push('');
  }
  const warnings = report.warnings || [];
  if (warnings.length > 0) {
    lines.push('## Warnings');
    for (const w of warnings) lines.push(`- ${w}`);
    lines.push('');
  }
  lines.push('## Not checked');
  for (const n of report.notChecked || []) lines.push(`- ${n}`);
  lines.push('');
  lines.push('## Before you share');
  lines.push('');
  for (const p of report.notice || []) {
    lines.push(p);
    lines.push('');
  }
  return lines.join('\n');
}
