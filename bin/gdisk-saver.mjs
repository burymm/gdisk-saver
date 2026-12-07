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
import { readFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { archiveName, writeZip } from '../src/archive.mjs';
import { ensureAuthenticated, openBrowser, resolveChannel } from '../src/browser.mjs';
import { captureAsPdf } from '../src/capture-pdf.mjs';
import { applyCookies, parseCookies } from '../src/cookies.mjs';
import { listFolder } from '../src/drive.mjs';
import { assertFormatSupported, fetchDocument, resolveCanonicalUrl, resolveKind } from '../src/download.mjs';
import { KIND, NATIVE_FORMAT, kindLabel, parseLink } from '../src/links.mjs';
import { appendManifest, saveDownload } from '../src/save.mjs';
import { c, createPrompter, ensureDir, humanSize, log } from '../src/util.mjs';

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
      --archive           pack the run into a dated zip (default)
      --no-archive        do not create the zip
      --archive-dir <dir> where the zip is written (default: the tool directory)
  -o, --out <dir>         output directory (default: <tool dir>/downloads)
      --format <fmt>      force the export format (docx, pdf, xlsx, csv, ...)
      --profile <dir>     browser profile directory (default: ./.browser-profile)
      --channel <name>    chrome | chromium (default: installed Google Chrome)
      --cdp <url>         attach to a running Chrome (http://127.0.0.1:9222)
      --cookies <file>    use cookies exported from a normal browser
      --cookie-header <s> raw "Cookie: a=1; b=2" header of a google request
      --port <n>          debugging port of the Chrome started by the tool
      --headless          run the browser without a window
      --no-login          never open the login page, fail if not signed in
      --login-only        sign in, then exit
      --dry-run           only detect the document type, do not download
      --capture           capture the rendered document as a PDF (skip the export)
      --no-capture        never fall back to the capture, fail on a blocked export
      --paper <name>      paper format of the captured PDF: A4 | Letter
      --no-color          disable ANSI colors
  -h, --help              show this help

${c.bold('Examples')}
  gdisk-saver
  gdisk-saver https://docs.google.com/document/d/<id>/edit
  gdisk-saver --file queue.txt --out ~/Documents
  gdisk-saver --folder https://drive.google.com/drive/folders/<id> --recursive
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
    headless: false,
    noLogin: false,
    loginOnly: false,
    dryRun: false,
    capture: false,
    noCapture: false,
    paper: config.paper || 'A4',
    viewport: config.viewport || { width: 1440, height: 900 },
    archive: config.archive !== false,
    archiveDir: fromRoot(config.archiveDir, PROJECT_ROOT),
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
      case '--archive':
        options.archive = true;
        break;
      case '--no-archive':
        options.archive = false;
        break;
      case '--archive-dir':
        options.archiveDir = next();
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
      case '--cookies':
        options.cookiesFile = next();
        break;
      case '--cookie-header':
        options.cookieHeader = next();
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

/**
 * Turns a Drive folder into a flat list of targets.
 * With `recursive` enabled, sub folders are expanded as well.
 * Every target remembers the path of folders it came from.
 */
async function collectFolderTargets(context, page, folderId, recursive, seen = new Set(), path = []) {
  const targets = [];
  const items = await listFolder(context, page, { folderId });
  log.ok(`${items.length} item(s) found in the folder${path.length ? ` ${path.join(' / ')}` : ''}.`);

  for (const item of items) {
    // eslint-disable-next-line no-await-in-loop
    const kind = await resolveKind(context, item.id);

    if (kind === KIND.FOLDER) {
      if (!recursive || seen.has(item.id)) {
        log.warn(`Skipping sub folder: ${item.name}`);
        continue;
      }
      seen.add(item.id);
      // The canonical URL keeps the resourcekey of shared folders.
      // eslint-disable-next-line no-await-in-loop
      const canonical = await resolveCanonicalUrl(context, item.id);
      log.step(`Descending into ${item.name} ...`);
      // eslint-disable-next-line no-await-in-loop
      const nested = await collectFolderTargets(
        context,
        page,
        canonical || item.id,
        recursive,
        seen,
        [...path, item.name],
      );
      targets.push(...nested);
      continue;
    }

    targets.push({ id: item.id, kind, name: item.name, url: item.id, path });
  }

  return targets;
}

/** Builds the list of targets to download. */
async function collectTargets(options, context, page) {
  const targets = [];
  const seen = new Set();

  const add = (target) => {
    if (seen.has(target.id)) {
      log.warn(`Skipping the duplicate ${target.id}`);
      return;
    }
    seen.add(target.id);
    targets.push(target);
  };

  const pushLink = async (link) => {
    const parsed = parseLink(link);
    if (!parsed.id) {
      log.err(`Not a Google link: ${link}`);
      return;
    }

    if (parsed.kind === KIND.FOLDER) {
      log.step(`Reading folder ${parsed.id} ...`);
      const folderTargets = await collectFolderTargets(
        context,
        page,
        parsed.id,
        options.recursive,
      );
      folderTargets.forEach(add);
      return;
    }

    let kind = parsed.kind;
    if (kind === KIND.UNKNOWN) kind = await resolveKind(context, parsed.id);
    add({ id: parsed.id, kind, url: link });
  };

  for (const link of options.links) {
    // eslint-disable-next-line no-await-in-loop
    await pushLink(link);
  }

  for (const file of options.files) {
    const links = await readLinkFile(file);
    log.info(`Read ${links.length} link(s) from ${file}`);
    for (const link of links) {
      // eslint-disable-next-line no-await-in-loop
      await pushLink(link);
    }
  }

  for (const folder of options.folders) {
    const parsed = parseLink(folder);
    if (parsed.kind !== KIND.FOLDER) {
      log.err(`Not a folder link: ${folder}`);
      continue;
    }
    log.step(`Reading folder ${parsed.id} ...`);
    const folderTargets = await collectFolderTargets(
      context,
      page,
      parsed.id,
      options.recursive,
    );
    folderTargets.forEach(add);
  }

  return targets;
}

async function downloadTarget(context, page, target, options) {
  const label = kindLabel(target.kind);
  const format = target.kind === KIND.FILE ? null : options.format || NATIVE_FORMAT[target.kind];

  if (options.format) assertFormatSupported(target.kind, options.format);

  if (options.dryRun) {
    log.info(`   ${c.dim('dry-run')} ${label} ${target.id} -> ${format || 'original file'}`);
    return { ok: false, dryRun: true };
  }

  let result;
  if (options.capture) {
    log.step(`Capturing the rendered document (${target.id}) ...`);
    result = await captureAsPdf(context, page, {
      id: target.id,
      kind: target.kind,
      paper: options.paper,
      viewport: options.viewport,
    });
    log.info(`   ${result.pageCount} page(s) captured`);
  } else {
    try {
      result = await fetchDocument(context, { kind: target.kind, id: target.id, format });
    } catch (error) {
      if (target.kind === KIND.FILE || options.noCapture) throw error;
      log.warn(`${error.message}`);
      log.warn('Capturing the rendered document instead (the export is not allowed).');
      result = await captureAsPdf(context, page, {
        id: target.id,
        kind: target.kind,
        paper: options.paper,
        viewport: options.viewport,
      });
      log.info(`   ${result.pageCount} page(s) captured`);
    }
  }

  const saved = await saveDownload(result, options.out, target.path);

  log.ok(
    `${label} ${c.bold(saved.fileName)} ${c.dim(`(${humanSize(saved.size)})`)} -> ${c.dim(saved.path)}`,
  );
  await appendManifest(options.out, {
    ts: new Date().toISOString(),
    id: target.id,
    kind: target.kind,
    file: saved.fileName,
    path: saved.path,
    bytes: saved.size,
    source: target.url,
  });

  return {
    ok: true,
    path: saved.path,
    fileName: saved.fileName,
    size: saved.size,
    relative: saved.relative,
  };
}

async function main() {
  const config = await loadConfig();
  const options = parseArgs(process.argv.slice(2), config);

  if (options.help) {
    console.log(HELP);
    return;
  }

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

  const summary = { ok: 0, failed: 0, files: [] };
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

    if (hasStaticTargets) {
      const targets = await collectTargets(options, context, page);
      for (const target of targets) {
        try {
          // eslint-disable-next-line no-await-in-loop
          const result = await downloadTarget(context, page, target, options);
          if (result.ok) {
            summary.ok += 1;
            summary.files.push(result);
          }
        } catch (error) {
          summary.failed += 1;
          log.err(`${kindLabel(target.kind)} ${target.id}: ${error.message}`);
        }
      }
    } else {
      await interactiveLoop(context, page, options, summary);
    }
  } finally {
    if (mode === 'cdp' && browser) {
      // Disconnect only, the user keeps his browser open.
      await browser.close();
    } else {
      await context.close();
    }
  }

  log.info('');
  log.info(
    `${c.green('Done.')} saved: ${summary.ok}, failed: ${summary.failed}, directory: ${options.out}`,
  );

  if (options.archive && summary.files.length) {
    await createArchive(summary.files, options);
  }
}

/** Packs the files of this run into a dated archive, like a database dump. */
async function createArchive(files, options) {
  try {
    const entries = [];
    for (const file of files) {
      const data = await readFile(file.path);
      entries.push({ name: file.relative, data });
    }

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

async function interactiveLoop(context, page, options, summary) {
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
        log.err('Not a Google link.');
        continue;
      }

      try {
        if (parsed.kind === KIND.FOLDER) {
          const folderTargets = await collectFolderTargets(
            context,
            page,
            parsed.id,
            options.recursive,
          );
          for (const target of folderTargets) {
            // eslint-disable-next-line no-await-in-loop
            const result = await downloadTarget(context, page, target, options);
            if (result.ok) {
              summary.ok += 1;
              summary.files.push(result);
            }
          }
        } else {
          let kind = parsed.kind;
          if (kind === KIND.UNKNOWN) kind = await resolveKind(context, parsed.id);
          const result = await downloadTarget(
            context,
            page,
            { id: parsed.id, kind, url: answer },
            options,
          );
          if (result.ok) {
            summary.ok += 1;
            summary.files.push(result);
          }
        }
      } catch (error) {
        summary.failed += 1;
        log.err(error.message);
      }
    }
  } finally {
    prompter.close();
  }
}

main().catch((error) => {
  log.err(error.message);
  process.exitCode = 1;
});
