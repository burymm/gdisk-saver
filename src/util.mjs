/**
 * Small helpers shared across the CLI: logging, formatting, file system utils.
 */

import { createInterface } from 'node:readline/promises';

const useColor = () => process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (text) => (useColor() ? `\u001b[${code}m${text}\u001b[0m` : text);

export const c = {
  dim: paint('2'),
  bold: paint('1'),
  red: paint('31'),
  green: paint('32'),
  yellow: paint('33'),
  blue: paint('36'),
};

export const log = {
  info: (...args) => console.log(...args),
  step: (msg) => console.log(`${c.blue('>>')} ${msg}`),
  ok: (msg) => console.log(`${c.green('ok')}  ${msg}`),
  warn: (msg) => console.log(`${c.yellow('!!')}  ${msg}`),
  err: (msg) => console.log(`${c.red('xx')}  ${msg}`),
};

export function humanSize(bytes) {
  if (!Number.isFinite(bytes)) return '?';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

/** Removes characters that are unsafe or annoying in file names. */
export function safeFileName(name, fallback = 'document') {
  const cleaned = (name || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');
  return cleaned.length ? cleaned.slice(0, 180) : fallback;
}

/**
 * Extracts a file name from a Content-Disposition header.
 * Handles both `filename="x.docx"` and RFC 5987 `filename*=UTF-8''x.docx`.
 */
export function fileNameFromDisposition(header) {
  if (!header) return null;
  const extended = /filename\*\s*=\s*([^']*)'([^']*)'([^;]+)/i.exec(header);
  if (extended) {
    try {
      return decodeURIComponent(extended[3].trim());
    } catch {
      /* fall through to the plain filename */
    }
  }
  const plain = /filename\s*=\s*"([^"]*)"/i.exec(header) || /filename\s*=\s*([^;]+)/i.exec(header);
  return plain ? plain[1].trim() : null;
}

export async function ensureDir(dir) {
  const { mkdir } = await import('node:fs/promises');
  await mkdir(dir, { recursive: true });
  return dir;
}

async function exists(path) {
  const { access } = await import('node:fs/promises');
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** Returns a path that does not exist yet by adding " (2)", " (3)", ... */
export async function uniquePath(dir, fileName) {
  const { join } = await import('node:path');
  const base = fileName.replace(/(\.[^.]{1,10})$/, '');
  const ext = fileName.slice(base.length);
  let candidate = join(dir, fileName);
  let counter = 2;
  while (await exists(candidate)) {
    candidate = join(dir, `${base} (${counter})${ext}`);
    counter += 1;
  }
  return candidate;
}

/**
 * Creates a line based prompter used by the interactive mode.
 *
 * Lines are read through the `line` event and queued, so input that arrives
 * faster than the questions (piped input, pasted text) is never lost.
 */
export function createPrompter({ input = process.stdin, output = process.stdout } = {}) {
  const rl = createInterface({ input, output });
  const waiting = [];
  const buffered = [];

  rl.on('line', (line) => {
    if (waiting.length > 0) waiting.shift()(line);
    else buffered.push(line);
  });
  rl.on('close', () => {
    while (waiting.length > 0) waiting.shift()(null);
  });

  return {
    /** Resolves with the next line, or with null when the input is closed. */
    question(prompt) {
      output.write(prompt);
      if (buffered.length > 0) return Promise.resolve(buffered.shift());
      return new Promise((resolve) => waiting.push(resolve));
    },
    close: () => rl.close(),
  };
}
