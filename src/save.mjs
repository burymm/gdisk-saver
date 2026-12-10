/**
 * Persisting downloads to disk and recording them in the manifest.
 */

import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { safeFileName, uniquePath } from './util.mjs';

/**
 * Writes a downloaded document into the output directory without overwriting
 * existing files. The optional `path` keeps the structure of the Drive folders.
 *
 * Two documents of a folder can carry the same name, so the file is written
 * next to the others under a free name ("name (2).docx"). The path that is
 * returned is the path of the file that was really written - the state needs
 * it to find the file again.
 */
export async function saveDownload(result, outDir, path = []) {
  const fileName = safeFileName(result.fileName, 'document.bin');
  const folder = path.map((part) => safeFileName(part, 'folder'));
  const targetDir = folder.length ? join(outDir, ...folder) : outDir;
  await mkdir(targetDir, { recursive: true });
  const fullPath = await uniquePath(targetDir, fileName);
  await writeFile(fullPath, result.body);
  return {
    path: fullPath,
    relative: folder.length ? join(...folder, basename(fullPath)) : basename(fullPath),
    fileName,
    size: result.size,
  };
}

/** Appends one JSON line describing the download to <outDir>/_manifest.jsonl. */
export async function appendManifest(outDir, entry) {
  await appendFile(join(outDir, '_manifest.jsonl'), `${JSON.stringify(entry)}\n`);
}
