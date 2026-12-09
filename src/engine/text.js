// Pure text/byte handling for Simple PII. No browser APIs beyond TextEncoder/TextDecoder.

export const MAX_BYTES = 26214400;
export const WARN_BYTES = 5242880;

const REFUSED = {
  SPREADSHEET: new Set(['xlsx', 'xls', 'xlsm', 'xlsb', 'ods', 'numbers']),
  DOCUMENT: new Set(['pdf', 'doc', 'docx', 'rtf', 'odt', 'pages', 'ppt', 'pptx', 'key', 'odp']),
  IMAGE: new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'heif', 'bmp', 'tif', 'tiff', 'svg', 'ico']),
  MEDIA: new Set(['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'mp4', 'mov', 'avi', 'mkv', 'webm', 'wmv']),
  ARCHIVE: new Set(['zip', 'gz', 'tgz', 'tar', '7z', 'rar', 'bz2', 'xz']),
};

const KIND_BY_EXTENSION = {
  csv: 'csv',
  tsv: 'tsv',
  tab: 'tsv',
  json: 'json',
  jsonl: 'jsonl',
  ndjson: 'jsonl',
  txt: 'text',
  text: 'text',
  md: 'text',
  markdown: 'text',
  log: 'text',
};

export function extensionOf(name) {
  const s = String(name == null ? '' : name);
  const dot = s.lastIndexOf('.');
  if (dot < 0 || dot === s.length - 1) return '';
  return s
    .slice(dot + 1)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function detectKind(name, bytes) {
  const ext = extensionOf(name);
  for (const [code, set] of Object.entries(REFUSED)) {
    if (set.has(ext)) return { error: code };
  }
  const data = bytes || new Uint8Array(0);
  if (data.length === 0) return { error: 'EMPTY' };
  if (data.length > MAX_BYTES) return { error: 'TOO_LARGE' };
  if (Object.prototype.hasOwnProperty.call(KIND_BY_EXTENSION, ext)) {
    return { kind: KIND_BY_EXTENSION[ext] };
  }
  const head = data.subarray(0, 8192);
  let zeroAt = -1;
  for (let i = 0; i < head.length; i += 1) {
    if (head[i] === 0) {
      zeroAt = i;
      break;
    }
  }
  const utf16bom =
    (data.length >= 2 && data[0] === 0xff && data[1] === 0xfe) ||
    (data.length >= 2 && data[0] === 0xfe && data[1] === 0xff);
  if (zeroAt >= 0 && !utf16bom) return { error: 'BINARY' };
  return { kind: 'text' };
}

export function decodeBytes(bytes) {
  const data = bytes || new Uint8Array(0);
  if (data.length >= 3 && data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) {
    return {
      text: new TextDecoder('utf-8').decode(data.subarray(3)),
      encoding: 'utf-8',
      bom: true,
      warnings: [],
    };
  }
  if (data.length >= 2 && data[0] === 0xff && data[1] === 0xfe) {
    return {
      text: new TextDecoder('utf-16le').decode(data.subarray(2)),
      encoding: 'utf-16le',
      bom: true,
      warnings: [],
    };
  }
  if (data.length >= 2 && data[0] === 0xfe && data[1] === 0xff) {
    return {
      text: new TextDecoder('utf-16be').decode(data.subarray(2)),
      encoding: 'utf-16be',
      bom: true,
      warnings: [],
    };
  }
  try {
    return {
      text: new TextDecoder('utf-8', { fatal: true }).decode(data),
      encoding: 'utf-8',
      bom: false,
      warnings: [],
    };
  } catch {
    return {
      text: new TextDecoder('windows-1252').decode(data),
      encoding: 'windows-1252',
      bom: false,
      warnings: ['NOT_UTF8'],
    };
  }
}

export function encodeText(text, bom) {
  const bytes = new TextEncoder().encode(String(text == null ? '' : text));
  if (!bom) return bytes;
  const out = new Uint8Array(bytes.length + 3);
  out[0] = 0xef;
  out[1] = 0xbb;
  out[2] = 0xbf;
  out.set(bytes, 3);
  return out;
}

export function lineEndingOf(text) {
  const s = String(text == null ? '' : text);
  if (s.includes('\r\n')) return '\r\n';
  if (s.includes('\n')) return '\n';
  if (s.includes('\r')) return '\r';
  return '\n';
}
