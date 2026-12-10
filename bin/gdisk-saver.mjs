#!/usr/bin/env node
/**
 * gdisk-saver - save Google Docs / Sheets / Slides / Drive files to disk.
 *
 * Usage examples:
 *   node bin/gdisk-saver.mjs                       # interactive mode
 *   node bin/gdisk-saver.mjs <url> [<url> ...]     # one shot mode
 *   node bin/gdisk-saver.mjs --file links.txt      # batch mode
 *   node bin/gdisk-saver.mjs --folder <folder-url> # whole folder
 */

import { existsSync } from 'node:fs';
import { readFile, rename, rm, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { archiveName, writeZip } from '../src/archive.mjs';
import { ensureAuthenticated, openBrowser, resolveChannel } from '../src/browser.mjs';
import { captureAsPdf } from '../src/capture-pdf.mjs';
import { applyCookies, parseCookies } from '../src/cookies.mjs';
import { streamToFile } from '../src/binary.mjs';
import { walkFolder } from '../src/drive.mjs';
import { assertFormatSupported, fetchDocument, resolveKind, resolveTargetId } from '../src/download.mjs';
import { interceptFile } from '../src/intercept.mjs';
import { binaryDownloadUrl, KIND, NATIVE_FORMAT, kindLabel, parseLink, resourceKeyFrom } from '../src/links.mjs';
import { createLogger, log, logFileName } from '../src/logger.mjs';
import { appendManifest, saveDownload } from '../src/save.mjs';
import { isDownloaded, claimPath, loadState, remember, renameClaim, saveState } from '../src/state.mjs';
import { c, createPrompter, ensureDir, humanSize, safeFileName } from '../src/util.mjs';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const HELP = `
${c.bold('gdisk-saver')} - download Google Docs / Sheets / Slides / Drive files

${c.bold('Usage')}
  gdisk-saver [options] [link ...]

${c.bold('Options')}
  -f, --file <path>       file with links (one per line, # for comments), repeatable
      --folder <url>      download every item of a Drive folder, repeatable
      --recursive         descend into sub folders (default)
      --no-recursive      stay in the given folder
  -o, --out <dir>         output directory (default: <tool dir>/downloads)
      --format <fmt>      force the export format (docx, pdf, xlsx, csv, ...)
      --profile <dir>     browser profile directory (default: ./.browser-profile)
      --channel <name>    chrome | chromium (default: installed Google Chrome)
      --cdp <url>         attach to a running Chrome (http://127.0.0.1:9222)
      --cookies <file>    use cookies exported from a normal browser
      --cookie-header <s> raw "Cookie: a=1; b=2" header of a google request
      --port <n>          debugging port of the Chrome started by the tool
      --concurrency <n>   how many documents are downloaded at a time (default: 1)
      --intercept         save files that cannot be downloaded from the preview
      --log <file>        write the log into this file (default: logs/gdisk-<date>.log)
      --no-log            do not write a log file
      --state <file>      file with the state of the downloads (default: state.json)
      --no-resume         ignore the state, download everything again
      --headless          run the browser without a window
      --no-login          never open the login page, fail if not signed in
      --login-only        sign in, then exit
      --dry-run           only detect the document type, do not download
      --capture           capture the rendered document as a PDF (skip the export)
      --no-capture        never fall back to the capture, fail on a blocked export
      --paper <name>      paper format of the captured PDF: A4 | Letter
      --archive           pack the run into a dated zip (only when everything worked)
      --no-archive        do not create the zip
      --archive-dir <dir> where the zip is written (default: the tool directory)
      --cleanup           delete the downloaded files after the archive was written
      --no-color          disable ANSI colors
  -h, --help              show this help

${c.bold('Examples')}
  gdisk-saver
  gdisk-saver https://docs.google.com/document/d/<id>/edit
  gdisk-saver --file queue.txt --out ~/Documents
  gdisk-saver --folder https://drive.google.com/drive/folders/<id> --recursive
  gdisk-saver --folder <url> --concurrency 3 --intercept --archive
`;

/** Reads config.json of the tool, every value is optional. */
async function loadConfig() {
  try {
    const content = await readFile(join(PROJECT_ROOT, 'config.json'), 'utf8');
    const config = JSON.parse(content);
    return config && typeof config === 'object' ? config : {};
  } catch {
    return {};
  }
}

/** Resolves a path from the config against the tool directory. */
function fromRoot(value, fallback) {
  if (!value) return fallback;
  return isAbsolute(value) ? value : join(PROJECT_ROOT, value);
}

function parseArgs(argv, config) {
  const options = {
    links: [],
    files: [],
    folders: [],
    recursive: config.recursive !== false,
    out: fromRoot(config.out, join(PROJECT_ROOT, 'downloads')),
    format: config.format || null,
    profile: fromRoot(config.profile, join(PROJECT_ROOT, '.browser-profile')),
    channel: config.channel || null,
    port: config.port || 9222,
    cdp: null,
    cookiesFile: null,
    cookieHeader: null,
    concurrency: Number(config.concurrency || 1),
    intercept: Boolean(config.intercept),
    logFile: config.logFile === null ? null : fromRoot(config.logFile, null),
    noLog: false,
    stateFile: fromRoot(config.state, join(PROJECT_ROOT, 'state.json')),
    resume: config.resume !== false,
    headless: false,
    noLogin: false,
    loginOnly: false,
    dryRun: false,
    capture: false,
    noCapture: false,
    paper: config.paper || 'A4',
    viewport: config.viewport || { width: 1440, height: 900 },
    archive: Boolean(config.archive),
    archiveDir: fromRoot(config.archiveDir, PROJECT_ROOT),
    cleanup: Boolean(config.cleanup),
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`Option ${arg} requires a value.`);
      i += 1;
      return value;
    };

    switch (arg) {
      case '-h':
      case '--help':
        options.help = true;
        break;
      case '-f':
      case '--file':
        options.files.push(next());
        break;
      case '--folder':
        options.folders.push(next());
        break;
      case '--recursive':
        options.recursive = true;
        break;
      case '--no-recursive':
        options.recursive = false;
        break;
      case '-o':
      case '--out':
        options.out = next();
        break;
      case '--format':
        options.format = next();
        break;
      case '--profile':
        options.profile = next();
        break;
      case '--channel':
        options.channel = next();
        break;
      case '--cdp':
        options.cdp = next();
        break;
      case '--port':
        options.port = Number(next());
        break;
      case '--concurrency':
        options.concurrency = Math.max(1, Number(next()));
        break;
      case '--intercept':
        options.intercept = true;
        break;
      case '--log':
        options.logFile = next();
        break;
      case '--no-log':
        options.noLog = true;
        break;
      case '--state':
        options.stateFile = next();
        break;
      case '--no-resume':
        options.resume = false;
        break;
      case '--headless':
        options.headless = true;
        break;
      case '--no-login':
        options.noLogin = true;
        break;
      case '--login-only':
        options.loginOnly = true;
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      case '--capture':
        options.capture = true;
        break;
      case '--no-capture':
        options.noCapture = true;
        break;
      case '--paper':
        options.paper = next();
        break;
      case '--archive':
        options.archive = true;
        break;
      case '--no-archive':
        options.archive = false;
        break;
      case '--archive-dir':
        options.archiveDir = next();
        break;
      case '--cleanup':
        options.cleanup = true;
        break;
      case '--no-color':
        process.env.NO_COLOR = '1';
        break;
      default:
        if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}`);
        options.links.push(arg);
    }
  }

  return options;
}

async function readLinkFile(path) {
  const content = await readFile(path, 'utf8');
  return content
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
}

/** A queue that hands the found files over to the download workers. */
class AsyncQueue {
  constructor() {
    this.items = [];
    this.waiters = [];
    this.closed = false;
  }

  push(item) {
    const waiter = this.waiters.shift();
    if (waiter) waiter(item);
    else this.items.push(item);
  }

  close() {
    this.closed = true;
    while (this.waiters.length > 0) this.waiters.shift()(null);
  }

  async next() {
    if (this.items.length > 0) return this.items.shift();
    if (this.closed) return null;
    return new Promise((resolveItem) => this.waiters.push(resolveItem));
  }
}

/**
 * Downloads one file.
 *
 * @returns {Promise<{ok: boolean, path?: string, relative?: string, size?: number}>}
 */
async function downloadOne(context, page, item, options, state, statePath, summary, claims) {
  const label = kindLabel(item.kind);
  const target = {
    id: item.id,
    kind: item.kind,
    name: item.name,
    path: item.path || [],
    resourceKey: item.resourceKey || null,
    targetId: item.targetId || null,
  };

  if (options.dryRun) {
    log.info(`dry-run ${label} ${item.id} -> ${options.format || NATIVE_FORMAT[item.kind] || 'original'}`);
    return { ok: false };
  }

  // Already on the disk?
  if (options.resume && (await isDownloaded(state, item.id, options.out))) {
    log.info(`skip ${label} ${target.name || item.id} (already downloaded)`);
    summary.skipped += 1;
    summary.skippedNames.push(target.name || item.id);
    return { ok: true, skipped: true };
  }

  const format = item.kind === KIND.FILE ? null : options.format || NATIVE_FORMAT[item.kind];
  if (options.format) assertFormatSupported(item.kind, options.format);

  try {
    let result;

    if (item.kind === KIND.FILE) {
      result = await downloadBinary(context, page, target, options, summary, state, claims);
    } else if (options.capture) {
      log.step(`Capturing ${target.name || item.id} ...`);
      result = await captureAsPdf(context, page, {
        id: item.id,
        kind: item.kind,
        paper: options.paper,
        viewport: options.viewport,
      });
      const saved = await saveDownload(result, options.out, target.path);
      result = { ...result, ...saved };
    } else {
      let exportId = item.targetId || item.id;
      const resourceKey = target.resourceKey;
      try {
        result = await fetchDocument(context, {
          kind: item.kind,
          id: exportId,
          format,
          resourceKey,
        });
      } catch (error) {
        // A shortcut in Drive answers 404, the export wants the id of the target.
        const targetId = await resolveTargetId(context, exportId);
        if (targetId && targetId !== exportId) {
          log.info(`${target.name || item.id} is a shortcut, using the target ${targetId}.`);
          exportId = targetId;
          try {
            result = await fetchDocument(context, {
              kind: item.kind,
              id: exportId,
              format,
              resourceKey,
            });
          } catch {
            result = null;
          }
        } else {
          result = null;
        }

        if (!result) {
          if (options.noCapture) throw error;
          log.warn(`${error.message}`);
          log.warn(`Capturing ${target.name || item.id} instead (the export is not allowed).`);
          result = await captureAsPdf(context, page, {
            id: exportId,
            kind: item.kind,
            paper: options.paper,
            viewport: options.viewport,
          });
        }
      }
      const saved = await saveDownload(result, options.out, target.path);
      result = { ...result, ...saved };
    }

    log.ok(`${label} ${c.bold(result.fileName || target.name)} ${c.dim(`(${humanSize(result.size)})`)}`);
    await appendManifest(options.out, {
      ts: new Date().toISOString(),
      id: item.id,
      kind: item.kind,
      file: result.fileName || target.name,
      path: result.path,
      bytes: result.size,
      source: item.url || item.id,
    });

    remember(state, item.id, {
      path: result.relative,
      size: result.size,
      name: result.fileName || target.name,
    });
    await saveState(statePath, state);

    summary.ok += 1;
    summary.files.push(result);
    return { ok: true, path: result.path, relative: result.relative, size: result.size };
  } catch (error) {
    summary.failed += 1;
    summary.errors.push({ id: item.id, name: target.name, message: error.message });
    log.error(`${label} ${target.name || item.id}: ${error.message}`);
    return { ok: false };
  }
}

/**
 * The kind of media that is expected, from the name of the grid.
 *
 * The name that the Drive grid shows carries the type of the file
 * ("Закрытие смены Видео"), and the preview of a folder asks for the
 * pictures of the page as well. The type tells the two apart.
 */
function expectedMedia(name) {
  const text = String(name || '');
  if (/Видео$/.test(text)) return 'video';
  if (/Изображение$/.test(text)) return 'image';
  if (/PDF$/.test(text)) return 'pdf';
  return null;
}

/**
 * Binary files: a direct download, the preview interception as a fallback.
 *
 * Three things make the download harder than it looks:
 *
 *  - the name that the Drive grid shows is not unique (it carries the type
 *    of the file and it has no extension), so the path of the file is
 *    reserved before the download. Without that the second file of a name
 *    would land on the first one and the resume would continue the wrong file.
 *  - the server sends the true name of the file in the content disposition
 *    header ("Закрытие смены.mp4"), the file is renamed to it afterwards.
 *  - a shortcut points at another file, the download wants the target.
 */
async function downloadBinary(context, page, target, options, summary, state, claims) {
  const folder = target.path.map((part) => safeFileName(part, 'folder'));
  const gridName = safeFileName(target.name || `${target.id}.bin`, `${target.id}.bin`);
  const relative = claimPath(state, claims, target.id, folder, gridName);
  const destination = join(options.out, relative);

  // A shortcut in Drive cannot be downloaded, the target can.
  const downloadId = target.targetId || target.id;
  const url = binaryDownloadUrl(downloadId, target.resourceKey);

  const attempt = async () => {
    const result = await streamToFile(context, { url, destination, resume: true });
    return { ...result, bytes: result.bytes };
  };

  let result;
  try {
    result = await attempt();
  } catch (error) {
    // The owner of the file disabled the download: the preview still loads the
    // bytes, so the file is saved from there. The other failures are not worth
    // a preview, they need --intercept.
    const refused = error.kind === 'refused';
    if (!options.intercept && !refused) throw error;

    log.warn(`${error.message} - trying the preview interception.`);
    result = await interceptFile(context, page, {
      id: downloadId,
      destination,
      timeout: refused ? 30000 : 60000,
      expected: expectedMedia(target.name),
      referer: `https://drive.google.com/file/d/${downloadId}/preview`,
    });
  }

  // The server knows the true name of the file, the grid does not.
  const trueName = result.fileName ? safeFileName(result.fileName, gridName) : null;
  let finalRelative = relative;
  let finalPath = destination;

  if (trueName && trueName !== gridName) {
    const renamed = renameClaim(state, claims, target.id, folder, trueName);
    const renamedPath = join(options.out, renamed);
    if (renamedPath !== destination) {
      await rename(destination, renamedPath).catch((error) => {
        log.warn(`Could not rename ${gridName} to ${trueName}: ${error.message}`);
      });
      finalRelative = renamed;
      finalPath = renamedPath;
    }
  }

  return {
    ...result,
    path: finalPath,
    relative: finalRelative,
    fileName: finalRelative.split(/[\\/]/).pop(),
    size: result.bytes,
  };
}

/** Walks the sources and hands the files over to the workers. */
async function runSources(context, navigator, pages, sources, options, state, statePath, summary) {
  const queue = new AsyncQueue();

  // The paths of the files that are already taken, so that two files of the
  // same name do not land on each other.
  const claims = new Map();

  const workers = pages.map(async (page) => {
    for (;;) {
      const item = await queue.next();
      if (!item) break;
      // eslint-disable-next-line no-await-in-loop
      await downloadOne(context, page, item, options, state, statePath, summary, claims);
    }
  });

  const producer = (async () => {
    for (const source of sources) {
      if (source.kind === 'folder') {
        // eslint-disable-next-line no-await-in-loop
        for await (const event of walkFolder(context, navigator, {
          folderId: source.folderId,
          recursive: options.recursive,
          resourceKey: source.resourceKey || null,
        })) {
          if (event.type === 'file') {
            queue.push({
              id: event.id,
              kind: event.kind,
              name: event.name,
              path: event.path,
              url: event.id,
              resourceKey: event.resourceKey || null,
              targetId: event.targetId || null,
            });
          } else if (event.type === 'folder') {
            log.info(
              `folder ${event.path.length ? event.path.join(' / ') : '/'} (${event.count} item(s))`,
            );
          } else if (event.type === 'error') {
            summary.failedFolders.push({
              path: event.path,
              folderId: event.folderId,
              message: event.error?.message || String(event.error),
            });
            log.error(
              `folder ${event.path.length ? event.path.join(' / ') : '/'} failed: ${
                event.error?.message || event.error
              }`,
            );
          } else if (event.type === 'skipped') {
            log.warn(`skipped ${event.path.join(' / ')} (${event.reason})`);
          }
        }
      } else {
        queue.push(source);
      }
    }
    queue.close();
  })();

  await Promise.all([...workers, producer]);
}

/** Collects the sources of a run: links, link files and folders. */
async function collectSources(options, context) {
  const sources = [];
  const seen = new Set();

  const addLink = async (link) => {
    const parsed = parseLink(link);
    if (!parsed.id) {
      log.error(`Not a Google link: ${link}`);
      return;
    }
    if (parsed.kind === KIND.FOLDER) {
      if (seen.has(parsed.id)) return;
      seen.add(parsed.id);
      sources.push({ kind: 'folder', folderId: parsed.id });
      return;
    }
    let kind = parsed.kind;
    if (kind === KIND.UNKNOWN) kind = await resolveKind(context, parsed.id);
    sources.push({ kind: 'file', id: parsed.id, kind, name: null, path: [], url: link });
  };

  for (const link of options.links) {
    // eslint-disable-next-line no-await-in-loop
    await addLink(link);
  }

  for (const file of options.files) {
    const links = await readLinkFile(file);
    log.info(`Read ${links.length} link(s) from ${file}`);
    for (const link of links) {
      // eslint-disable-next-line no-await-in-loop
      await addLink(link);
    }
  }

  for (const folder of options.folders) {
    const parsed = parseLink(folder);
    if (parsed.kind !== KIND.FOLDER) {
      log.error(`Not a folder link: ${folder}`);
      continue;
    }
    if (seen.has(parsed.id)) continue;
    seen.add(parsed.id);
    // The key of a shared drive comes with the link, it is needed for the
    // files of the drive.
    sources.push({
      kind: 'folder',
      folderId: parsed.id,
      resourceKey: resourceKeyFrom(parsed.raw),
    });
  }

  return sources;
}

async function main() {
  const config = await loadConfig();
  const options = parseArgs(process.argv.slice(2), config);

  if (options.help) {
    console.log(HELP);
    return;
  }

  const logPath = options.noLog
    ? null
    : options.logFile || join(PROJECT_ROOT, 'logs', logFileName());
  const logger = createLogger({ file: logPath });
  log.setSink(logger);
  if (logPath) log.info(`log file: ${logPath}`);

  const channel = options.channel || resolveChannel();

  await ensureDir(options.out);
  if (!options.cdp) await ensureDir(options.profile);

  log.step(
    options.cdp
      ? `Attaching to the running Chrome at ${options.cdp}`
      : `Starting ${channel} (profile: ${options.profile})`,
  );

  const { context, page, browser, mode } = await openBrowser({
    profileDir: options.profile,
    headless: options.headless,
    channel,
    cdp: options.cdp,
    port: options.port,
  });

  const state = await loadState(options.stateFile);
  const summary = {
    ok: 0,
    failed: 0,
    skipped: 0,
    skippedNames: [],
    files: [],
    errors: [],
    failedFolders: [],
  };

  try {
    if (options.cookiesFile || options.cookieHeader) {
      const content = options.cookieHeader
        ? options.cookieHeader
        : await readFile(options.cookiesFile, 'utf8');
      const cookies = parseCookies(content);
      await applyCookies(context, cookies);
      log.ok(
        `${cookies.length} cookie(s) loaded${options.cookiesFile ? ` from ${options.cookiesFile}` : ''}.`,
      );
    }

    await ensureAuthenticated(context, page, {
      interactive: !options.noLogin,
      required: !options.dryRun,
      // In CDP mode the user signs in in his own browser window.
      openLoginPage: !options.cdp,
    });

    if (options.loginOnly) {
      log.ok('Login finished, nothing else to do.');
      return;
    }

    const hasStaticTargets =
      options.links.length > 0 || options.files.length > 0 || options.folders.length > 0;

    if (!hasStaticTargets) {
      await interactiveLoop(context, page, options, summary, state);
    } else {
      const sources = await collectSources(options, context);
      const workerCount = Math.max(1, Math.min(options.concurrency, 8));
      // A separate page walks the folders, the workers download the files.
      const navigator = await context.newPage();
      const pages = [page];
      for (let i = 1; i < workerCount; i += 1) {
        pages.push(await context.newPage());
      }
      log.info(`Downloading with ${workerCount} tab(s).`);
      await runSources(context, navigator, pages, sources, options, state, options.stateFile, summary);
    }
  } finally {
    if (mode === 'cdp' && browser) {
      // Disconnect only, the user keeps his browser open.
      await browser.close();
    } else {
      await context.close();
    }
  }

  report(summary, options, logPath);

  if (options.archive && summary.failed === 0) {
    const entries = await collectArchiveEntries(state, options, summary.files);
    if (entries.length) {
      await createArchive(entries, options);
      if (options.cleanup) await cleanup(entries, options);
    } else {
      log.warn('There is nothing to archive.');
    }
  } else if (options.archive && summary.failed > 0) {
    log.warn('The archive is skipped because some files failed.');
  }

  logger.close();
}

/**
 * The archive holds everything that is on the disk: the state knows the files
 * of the earlier runs as well, so a resumed run ends up with a complete dump.
 */
async function collectArchiveEntries(state, options, files) {
  const entries = [];
  const seen = new Set();

  for (const entry of Object.values(state.files || {})) {
    if (!entry.path) continue;
    const path = join(options.out, entry.path);
    try {
      const data = await readFile(path);
      entries.push({ name: entry.path, data, path });
      seen.add(path);
    } catch {
      /* the file is gone, it is not part of the archive */
    }
  }

  for (const file of files) {
    if (!file.path || seen.has(file.path)) continue;
    try {
      const data = await readFile(file.path);
      entries.push({ name: file.relative, data, path: file.path });
    } catch {
      /* ignore */
    }
  }

  return entries;
}

/** Prints the summary of the run. */
function report(summary, options, logPath) {
  log.info('');
  log.info(
    `Done. saved: ${summary.ok}, skipped: ${summary.skipped}, failed: ${summary.failed}, directory: ${options.out}`,
  );

  if (summary.failedFolders.length) {
    log.info('');
    log.info('Folders that could not be read (run again to continue):');
    for (const folder of summary.failedFolders) {
      log.info(`  ${folder.path.length ? folder.path.join(' / ') : '/'} - ${folder.message}`);
    }
  }

  if (summary.errors.length) {
    log.info('');
    log.info('Files that failed:');
    for (const error of summary.errors) {
      log.info(`  ${error.name || error.id} - ${error.message}`);
    }
  }

  if (summary.skippedNames.length) {
    log.info('');
    log.info(`Files that were skipped (${summary.skippedNames.length}, already on the disk):`);
    for (const name of summary.skippedNames) {
      log.info(`  ${name}`);
    }
  }

  if (logPath) log.info(`log: ${logPath}`);
}

/** Packs the files of this run into a dated archive, like a database dump. */
async function createArchive(entries, options) {
  try {
    await ensureDir(options.archiveDir);
    let name = archiveName('gdisk');
    let destination = join(options.archiveDir, name);
    let counter = 2;
    while (existsSync(destination)) {
      name = archiveName('gdisk').replace(/\.zip$/, `-${counter}.zip`);
      destination = join(options.archiveDir, name);
      counter += 1;
    }

    const result = await writeZip(destination, entries);
    log.ok(
      `Archive: ${c.bold(name)} ${c.dim(`(${result.entries} file(s), ${humanSize(result.bytes)})`)} -> ${c.dim(result.path)}`,
    );
  } catch (error) {
    log.warn(`Could not create the archive: ${error.message}`);
  }
}

/** Removes the downloaded files after the archive was written. */
async function cleanup(entries, options) {
  for (const entry of entries) {
    if (!entry.path) continue;
    try {
      await rm(entry.path, { force: true });
    } catch (error) {
      log.warn(`Could not remove ${entry.path}: ${error.message}`);
    }
  }
  log.info(`Removed ${entries.length} file(s), the archive holds the data.`);
}

async function interactiveLoop(context, page, options, summary, state) {
  log.info('');
  log.info('Paste a link to a Google Doc / Sheet / Slides / Drive file, or a folder link.');
  log.info('Type "q" to quit.');

  const prompter = createPrompter();
  try {
    for (;;) {
      const answer = (await prompter.question(`${c.blue('link>')} `))?.trim();
      if (answer === null || answer === undefined) break;
      if (!answer) continue;
      if (['q', 'quit', 'exit', 'выход', 'ы'].includes(answer.toLowerCase())) break;

      const parsed = parseLink(answer);
      if (!parsed.id) {
        log.error('Not a Google link.');
        continue;
      }

      try {
        if (parsed.kind === KIND.FOLDER) {
          const sources = [{ kind: 'folder', folderId: parsed.id }];
          const navigator = await context.newPage();
          await runSources(
            context,
            navigator,
            [page],
            sources,
            options,
            state,
            options.stateFile,
            summary,
          );
        } else {
          let kind = parsed.kind;
          if (kind === KIND.UNKNOWN) kind = await resolveKind(context, parsed.id);
          await downloadOne(
            context,
            page,
            { id: parsed.id, kind, name: null, path: [], url: answer },
            options,
            state,
            options.stateFile,
            summary,
            new Map(),
          );
        }
      } catch (error) {
        summary.failed += 1;
        log.error(error.message);
      }
    }
  } finally {
    prompter.close();
  }
}

main().catch((error) => {
  log.error(error.message);
  process.exitCode = 1;
});
