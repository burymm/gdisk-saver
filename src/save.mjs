/**
 * Persisting downloads to disk and recording them in the manifest.
 */

import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { safeFileName, uniquePath } from './util.mjs';

/**
 * Writes a downloaded document into the output directory without overwriting
 * existing files. The optional `path` keeps the structure of the Drive folders.
 */
export async function saveDownload(result, outDir, path = []) {
  const fileName = safeFileName(result.fileName, 'document.bin');
  const targetDir = path.length ? join(outDir, ...path.map((part) => safeFileName(part, 'folder'))) : outDir;
  await mkdir(targetDir, { recursive: true });
  const fullPath = await uniquePath(targetDir, fileName);
  await writeFile(fullPath, result.body);
  return {
    path: fullPath,
    relative: path.length ? join(...path.map((part) => safeFileName(part, 'folder')), fileName) : fileName,
    fileName,
    size: result.size,
  };
}

/** Appends one JSON line describing the download to <outDir>/_manifest.jsonl. */
export async function appendManifest(outDir, entry) {
  await appendFile(join(outDir, '_manifest.jsonl'), `${JSON.stringify(entry)}\n`);
}
