/**
 * Minimal ZIP writer.
 *
 * The archive is written with stored (uncompressed) entries, which is fine for
 * the documents in question: docx and pdf are compressed already and png
 * hardly shrinks.
 */

import { open } from 'node:fs/promises';

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let value = i;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[i] = value;
  }
  return table;
})();

function crc32(buffer) {
  let crc = -1;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ -1) >>> 0;
}

/** Converts a date into the MS-DOS time and date fields of the ZIP format. */
function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  const time =
    (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

/**
 * Writes a ZIP archive.
 *
 * @param {string} destination path of the archive
 * @param {{name: string, data: Buffer}[]} entries files with their path inside the archive
 * @returns {Promise<{path: string, entries: number, bytes: number}>}
 */
export async function writeZip(destination, entries) {
  const handle = await open(destination, 'w');
  const { time, day } = dosDateTime(new Date());
  const central = [];
  let offset = 0;

  try {
    for (const entry of entries) {
      const name = Buffer.from(entry.name, 'utf8');
      const crc = crc32(entry.data);

      const header = Buffer.alloc(30);
      header.writeUInt32LE(0x04034b50, 0);
      header.writeUInt16LE(20, 4);
      header.writeUInt16LE(0x0800, 6); // names are UTF-8
      header.writeUInt16LE(0, 8); // stored
      header.writeUInt16LE(time, 10);
      header.writeUInt16LE(day, 12);
      header.writeUInt32LE(crc, 14);
      header.writeUInt32LE(entry.data.length, 18);
      header.writeUInt32LE(entry.data.length, 22);
      header.writeUInt16LE(name.length, 26);
      header.writeUInt16LE(0, 28);

      await handle.write(header);
      await handle.write(name);
      await handle.write(entry.data);

      central.push({ name, crc, size: entry.data.length, offset });
      offset += header.length + name.length + entry.data.length;
    }

    const directorySize = central.reduce((sum, item) => sum + 46 + item.name.length, 0) + 22;
    const directory = Buffer.alloc(directorySize);
    let cursor = 0;
    for (const item of central) {
      directory.writeUInt32LE(0x02014b50, cursor);
      directory.writeUInt16LE(20, cursor + 4);
      directory.writeUInt16LE(20, cursor + 6);
      directory.writeUInt16LE(0x0800, cursor + 8);
      directory.writeUInt16LE(0, cursor + 10);
      directory.writeUInt16LE(time, cursor + 12);
      directory.writeUInt16LE(day, cursor + 14);
      directory.writeUInt32LE(item.crc, cursor + 16);
      directory.writeUInt32LE(item.size, cursor + 20);
      directory.writeUInt32LE(item.size, cursor + 24);
      directory.writeUInt16LE(item.name.length, cursor + 28);
      directory.writeUInt16LE(0, cursor + 30);
      directory.writeUInt16LE(0, cursor + 32);
      directory.writeUInt16LE(0, cursor + 34);
      directory.writeUInt16LE(0, cursor + 36);
      directory.writeUInt32LE(0, cursor + 38);
      directory.writeUInt32LE(item.offset, cursor + 42);
      item.name.copy(directory, cursor + 46);
      cursor += 46 + item.name.length;
    }

    directory.writeUInt32LE(0x06054b50, cursor);
    directory.writeUInt16LE(0, cursor + 4);
    directory.writeUInt16LE(0, cursor + 6);
    directory.writeUInt16LE(central.length, cursor + 8);
    directory.writeUInt16LE(central.length, cursor + 10);
    directory.writeUInt32LE(cursor, cursor + 12);
    directory.writeUInt32LE(offset, cursor + 16);
    directory.writeUInt16LE(0, cursor + 20);

    await handle.write(directory);
  } finally {
    await handle.close();
  }

  return { path: destination, entries: entries.length, bytes: offset };
}

/** Builds a name for a dump archive: gdisk-2026-12-07-1432.zip */
export function archiveName(prefix = 'gdisk', date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  const stamp =
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `${prefix}-${stamp}.zip`;
}
