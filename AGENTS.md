# gdisk-saver — knowledge file

Everything an agent needs to know about this repository. Read it before
changing the code; it saves a lot of digging through the sources.

## What the tool is

`gdisk-saver` saves Google Docs / Sheets / Slides and ordinary Google Drive
files to disk. It drives a **real Chrome** with a persistent profile, so the
Google session (with 2FA) is established once and reused by every later run.

The output mirrors the Drive folder tree under `downloads/`, a `state.json`
keeps the progress of every run (a repeated run is a resume) and every run
writes `logs/gdisk-<date>-<time>.log`.

## Commands

```bash
npm install                       # playwright-core only, no browser download
npm test                          # unit + pipeline tests (node:test)
npm run smoke                     # browser smoke test, needs a document id
node bin/gdisk-saver.mjs --help   # all options
./gdisk --folder "<drive-folder-url>" --recursive
./gdisk --file queue.txt --out ~/Documents
```

`./gdisk` is the bash wrapper, `gdisk.cmd` / `gdisk.ps1` the Windows ones.
The tool works on macOS, Linux and Windows (CI runs all three).

## Layout

| Path | What it is |
|------|------------|
| `bin/gdisk-saver.mjs` | the CLI: options, the queue, the workers, the summary |
| `src/links.mjs` | link parsing, the export / open / uc URLs, the kinds |
| `src/download.mjs` | kind detection (via the `open?id=` redirect), editor exports |
| `src/binary.mjs` | streaming of the binary files (`uc?export=download`), resumable |
| `src/html.mjs` | the html answers of Google: the confirmation form, the refusal |
| `src/retry.mjs` | retry of the requests that failed because of the network |
| `src/drive.mjs` | reading of a folder from the Drive web UI, the recursive walk |
| `src/browser.mjs` | Chrome lifecycle (persistent profile, CDP attach), the sign-in |
| `src/intercept.mjs` | saving a file that cannot be downloaded but can be previewed |
| `src/capture.mjs` / `src/capture-pdf.mjs` | screenshot of a document that cannot be exported |
| `src/pdf.mjs` | the screenshots -> PDF assembler (page borders found in the pixels) |
| `src/save.mjs` / `src/state.mjs` / `src/util.mjs` | writing, the state, the small helpers |
| `src/logger.mjs` | the console + the log file |
| `test/` | `node:test` suites, `test/probes/` one off investigation scripts |
| `config.json` | the defaults of the tool, every value overridable on the CLI |

## Conventions

- Plain Node.js, ES modules (`.mjs`), no build step, no framework.
- Node >= 20. The only dependency is `playwright-core`.
- Comments and the code are in English, the README exists in English and in
  Russian (`README.md`, `README.ru.md`) — both have to be updated together.
- Every module opens with a short comment that says what it is for.
- Functions are small and pure where possible; the browser is only touched in
  `src/browser.mjs`, `src/capture*.mjs`, `src/intercept.mjs` and `src/drive.mjs`.
- Errors are thrown with a message that says what to do, never swallowed
  silently — the log is the product.
- `log.info` for the normal course, `log.warn` for a fallback, `log.error` for
  a failure. The summary at the end of a run repeats the failures.
- Tests are plain `node:test` files; `npm test` lists them explicitly in
  `package.json`.

## How Google behaves (the hard won knowledge)

**Kinds.** `drive.google.com/open?id=<id>` answers with a redirect to the
owning application. The redirect tells the kind: `docs.google.com/document/`
= Doc, `/spreadsheets/` = Sheet, `/presentation/` = Slides,
`drive.google.com/file/` = an ordinary file, `/drive/folders/` = a folder.
The tool downloads with the id of the *shortcut*, not of the target, so a
shortcut has to be resolved first (`resolveTargetId`).

**Editor documents.** `docs.google.com/document/d/<id>/export?format=docx`
answers with the file. When the owner disabled the download for the viewers
Google answers **403** on every export endpoint, and the only way left is the
capture of the rendered page (the text is drawn on a canvas, the DOM does not
contain it) -> PDF of page images.

**Binary files.** `drive.google.com/uc?export=download&id=<id>` answers with
the bytes. Two html answers are possible:
- the **virus scan warning** of the big files: a page with a
  `<form id="download-form" action="...">` that has to be submitted once;
- the **refusal**: the owner disabled the download. The page has no form.
  The preview of the file still loads the bytes, so the file is saved from
  there (the tool does that on its own, `--intercept` widens it to every
  failed download).

**The names in the Drive grid** are the name glued to the type description
(`Файл PDF`, `Файл Microsoft Word`, `Файл Видео`, `Файл Изображение`), so the
same name can occur twice in one folder and the extension is missing. The
destination path of every file is therefore reserved in the state before the
download (`claimPath`): two files of the same name never overwrite each other
and the resume always continues the right file. The server sends the true name
in the `Content-Disposition` header (`Закрытие смены.mp4`), the file is
renamed to it afterwards (`renameClaim`).

**Shared drives** (`Общая папка`) answer `drive.google.com/open?id=` with a
redirect that carries a `resourcekey`. The walk keeps the canonical url of a
folder and the key of it, because the children of a shared drive are only
reachable with that key — without it Drive answers with a web page instead of
the file. The key comes from the link of the folder (the root of a run) or
from the redirect of the folder itself.

**Shortcuts** point at another file. The `open?id=` redirect names the target,
so `resolveTarget` returns the kind, the target id and the key of a file in one
request. A shortcut to a video or to a photo is downloaded like every other
file.

**The folder list** is rendered by JavaScript and virtualised: the tool waits
until the list stops growing and scrolls the container that really scrolls
(the window does not).

## The log

`logs/gdisk-<date>-<time>.log`, one line per event:

```
<ISO time> INFO  folder <path> (<n> item(s))
<ISO time> INFO  Drive file <name> (<size>)
<ISO time> INFO  Google Doc <name> (<size>)
<ISO time> WARN  HTTP 403 while downloading Google Doc <id>. ...
<ISO time> ERROR Drive file <name>: <reason>
```

At the end: `Done. saved: N, skipped: N, failed: N`, then the folders that
could not be read, the files that failed and the files that were skipped.

## Reading a failed run

```bash
grep -c ' ERROR ' logs/gdisk-*.log          # how many failures
grep ' ERROR ' logs/gdisk-*.log | sed 's/.*: //' | sort | uniq -c | sort -rn
```

Group the failures by their message, not by their file: the message says the
cause (refused, no permission, the network, the scroller of a sheet).

What the messages mean:

| Message | Cause |
|---------|-------|
| `the download is not allowed (an html page came instead of the file)` | the download was refused, the preview is used instead |
| `the download is not allowed (the owner of the file disabled it ...)` | the owner disabled the download, the preview is used instead |
| `HTTP 403 while downloading Google Doc <id>` | the owner disabled the export, the capture is used instead |
| `HTTP 404 while downloading Google Doc <id>` | the id is a shortcut, the target is resolved |
| `getaddrinfo ENOTFOUND drive.google.com` | the network was down for a moment, the request is retried now |
| `fetch failed` | the connection died, the request is retried now |
| `Could not find the document scroller.` | a sheet that fits on one screen, it is captured as one page |

Two runs are enough to get everything: the state remembers what is on the
disk, the second run continues where the first one stopped.

### What a long run looks like when something goes wrong

The run of the 9th of December 2026 (3840 saved, 189 failed) showed three
different causes, and they are worth telling apart:

- **178 × "html answer instead of the file"** — the biggest group. They came
  in bursts of 4 to 12 files and hit whole folders (the tree
  `Документы поставщиков` failed 62 of 63 files). Two causes: the name
  collision (the same display name in one folder) and the missing
  `resourcekey` of a shared drive. Both are fixed in the code.
- **13 × `getaddrinfo ENOTFOUND drive.google.com`** — the network was down
  for a moment at the end of the run, and 13 folders were lost with it. The
  requests are retried now.
- **4 × "Could not find the document scroller."** — a sheet that fits on one
  screen has no scrollable container.

A useful way to read a log: group the failures by their message, not by their
file, and look at the *time* of the failures. Failures that come in bursts
and hit whole folders are a property of the folders (the key, the name), a
failure that stands alone is a property of the file.

## The name of a file on the disk

The grid shows the name with the type of the file and without the extension
(`Закрытие смены Видео`), and that name is not unique inside a folder. The
path of a file is therefore reserved in the state before the download
(`claimPath`), and the true name of the server (`Content-Disposition`) is used
to rename the file afterwards (`renameClaim`).

The two steps have to stay in this order, and the state has to carry the new
path:

- the path of a file that is being downloaded may not change, the resume
  continues it;
- the name of the grid is only a fallback, the name of the server is the
  real one;
- two files of a folder can carry the same name *and* the same real name, so
  the rename needs a reservation of its own.

## The preview as a fallback

When the download of a binary file is refused, the file is saved from the
preview of Drive: the browser asks for the bytes and the answer is written to
the disk. The preview of a video is played in pieces, so the tool takes the
address of the media and asks for it again from the beginning. The type of the
media is taken from the name of the grid (`expectedMedia`), the preview asks
for the pictures of the page as well.

## Debugging a run

- The tool prints the log file path at the start and at the end.
- `test/probes/` holds the one off scripts that answered the questions during
  the development (`debug-uc.mjs` for the download chain, `debug-export2.mjs`
  for the endpoints, `probe-pdf.mjs` for the geometry of a capture). They
  attach to the Chrome of the tool on the debugging port 9222.
- `--dry-run` lists what the tool found without downloading it.
- `--log <file>` writes the log somewhere else, `--no-log` switches it off.
- With `--cdp http://localhost:9222` the tool borrows the session of a Chrome
  that the user started himself.

## Gotchas

- The `data-id` of an item is the id of the file; the *name* of the item in
  the grid is not unique and carries no extension.
- A binary file and an editor document need different endpoints, and only
  the editor document has a capture as a fallback.
- The capture of a sheet needs a scroller; a sheet that fits on the screen
  has none and is captured as a single page.
- The state file is written after every file, so a crash keeps the progress.
