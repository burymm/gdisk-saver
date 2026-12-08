/**
 * Logging: everything goes to the console and, if a file is configured, into
 * a log file with timestamps.
 */

import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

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

/** Creates a logger that writes to the console and optionally to a file. */
export function createLogger({ file = null, console: toConsole = true } = {}) {
  let stream = null;
  if (file) {
    mkdirSync(dirname(file), { recursive: true });
    stream = createWriteStream(file, { flags: 'a' });
  }

  const write = (level, message) => {
    const line = `${new Date().toISOString()} ${level.padEnd(5)} ${message}`;
    if (stream) stream.write(`${line}\n`);
    if (toConsole) {
      const prefix =
        level === 'ERROR' ? `${c.red('xx')} ` : level === 'WARN' ? `${c.yellow('!!')} ` : `${c.blue('>>')} `;
      console.log(`${prefix}${message}`);
    }
  };

  return {
    file,
    info: (message) => write('INFO', message),
    step: (message) => write('INFO', message),
    ok: (message) => write('INFO', message),
    warn: (message) => write('WARN', message),
    error: (message) => write('ERROR', message),
    close: () => {
      if (stream) stream.end();
    },
  };
}

/** The logger used by the code that does not receive one explicitly. */
export const log = {
  current: null,
  setSink(sink) {
    this.current = sink;
  },
  info(...args) {
    (this.current || createLogger()).info(args.join(' '));
  },
  step(...args) {
    (this.current || createLogger()).step(args.join(' '));
  },
  ok(...args) {
    (this.current || createLogger()).ok(args.join(' '));
  },
  warn(...args) {
    (this.current || createLogger()).warn(args.join(' '));
  },
  err(...args) {
    (this.current || createLogger()).error(args.join(' '));
  },
  error(...args) {
    (this.current || createLogger()).error(args.join(' '));
  },
};

/** Builds the name of a log file: logs/gdisk-2026-12-08-1015.log */
export function logFileName(prefix = 'gdisk', date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  const stamp =
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `${prefix}-${stamp}.log`;
}
