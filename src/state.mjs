/**
 * State of the tool: which documents are already on the disk.
 *
 * The state makes a repeated run a resume: a document is skipped when its file
 * exists and has the expected size. The file is written after every download,
 * so a crashed run keeps the progress.
 */

import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const STATE_VERSION = 1;

export async function loadState(path) {
  try {
    const content = await readFile(path, 'utf8');
    const parsed = JSON.parse(content);
    if (!parsed || typeof parsed !== 'object' || !parsed.files) {
      return { version: STATE_VERSION, files: {} };
    }
    return { version: parsed.version || STATE_VERSION, files: parsed.files };
  } catch {
    return { version: STATE_VERSION, files: {} };
  }
}

export async function saveState(path, state) {
  await writeFile(path, `${JSON.stringify(state, null, 2)}\n`);
}

/**
 * True when the document is already downloaded: the file is on the disk and
 * has the recorded size.
 */
export async function isDownloaded(state, id, outDir) {
  const entry = state.files[id];
  if (!entry || !entry.path || !Number.isFinite(entry.size)) return false;
  try {
    const info = await stat(join(outDir, entry.path));
    return info.size === entry.size;
  } catch {
    return false;
  }
}

/** Remembers a downloaded document. */
export function remember(state, id, { path, size, name }) {
  state.files[id] = {
    path,
    size,
    name: name || null,
    at: new Date().toISOString(),
  };
}

/**
 * Reserves the path of a document that is about to be downloaded.
 *
 * The name that the Drive grid shows is not unique: it carries the type of
 * the file and it has no extension, so two files of a folder can carry the
 * same name. Without a reservation the second file would land on the first
 * one and the resume would continue the wrong file. The reservation is kept
 * in the state, so the next run finds the same path again.
 *
 * @param {object} state
 * @param {Map<string, string>} claims the paths that are already taken
 * @param {string} id
 * @param {string[]} folder the path of the folder inside the output
 * @param {string} name the name that the grid shows
 * @returns {string} the path relative to the output directory
 */
export function claimPath(state, claims, id, folder, name) {
  const known = state.files[id]?.path;
  if (known) {
    claims.set(id, known);
    return known;
  }

  const taken = new Set([
    ...Object.values(state.files).map((entry) => entry.path),
    ...claims.values(),
  ]);

  let relative = join(...folder, name);
  let counter = 2;
  while (taken.has(relative)) {
    relative = join(...folder, `${name} (${counter})`);
    counter += 1;
  }

  claims.set(id, relative);
  state.files[id] = {
    path: relative,
    size: null,
    name: name || null,
    at: new Date().toISOString(),
  };
  return relative;
}
