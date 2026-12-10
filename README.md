# gdisk-saver

[![CI](https://github.com/burymm/gdisk-saver/actions/workflows/ci.yml/badge.svg)](https://github.com/burymm/gdisk-saver/actions/workflows/ci.yml)

Save Google Docs, Sheets, Slides and ordinary Google Drive files to disk.

## Using it on your own (no assistant needed)

```bash
cd /Users/mikalaibury/work/gdisk-saver

# 1. one document
./gdisk "https://docs.google.com/document/d/<id>/edit"

# 2. a Google Drive folder
./gdisk --folder "https://drive.google.com/drive/folders/<id>"

# 3. a queue: links in queue.txt (documents and folders mixed)
./gdisk --file queue.txt

# 4. interactive mode: the tool asks for the links
./gdisk
```

To get the command in every directory, run it once:

```bash
cd /Users/mikalaibury/work/gdisk-saver && npm link
```

After that `gdisk-saver <url>` works anywhere (the same as `./gdisk`).
Undo it with `npm unlink -g gdisk-saver`.

### Windows

The code is cross platform (plain Node.js), with a few differences:

- the `gdisk` wrapper is a bash script, on Windows use `gdisk.cmd` (cmd) or
  `gdisk.ps1` (PowerShell), or simply `node bin\gdisk-saver.mjs`;
- Google Chrome is looked up in the standard locations
  (`C:\Program Files\Google\Chrome\Application\chrome.exe`,
  `C:\Program Files (x86)\...`, `%LOCALAPPDATA%\...`). If Chrome is missing,
  run `npm run install-browser` and start the tool with `--channel chromium`;
- the paths in `config.json` may be windows paths
  (`"out": "C:\\Users\\me\\Downloads\\gdocs"`), relative ones are resolved
  against the directory of the tool;
- the tests run on macOS, Ubuntu and Windows (GitHub Actions).

Commands, folder structure, archives and formats are the same everywhere.

### Defaults

The file `config.json` next to the script:

```json
{
  "out": "downloads",
  "paper": "A4",
  "recursive": true,
  "archive": true,
  "archiveDir": ".",
  "profile": ".browser-profile",
  "channel": null,
  "viewport": { "width": 1440, "height": 900 }
}
```

Every value can be overridden on the command line (`--out`, `--paper`,
`--recursive`, ...). Relative paths are resolved against the directory of the
tool.

### What is where

| Path | What it is |
|------|------------|
| `downloads/` | the downloaded files, the structure of the Drive folders is kept (+ `_manifest.jsonl` with the log) |
| `gdisk-<date>-<time>.zip` | the archive of this run, like a dump: every run creates a new file |
| `queue.txt` | your queue of links, one per line, `#` starts a comment |
| `.browser-profile/` | the Chrome profile with the Google session (never commit it) |
| `config.json` | the defaults |
| `test/probes/` | one off investigation scripts, see the README inside |

### Folder structure and the archive

Sub folders are walked by default and their structure is repeated in
`downloads/`:

```
downloads/
├── TEST Общая папка/
│   ├── Копия Test.pdf
│   └── test1.docx
└── test2 Общая папка/
    └── new test.docx
```

At the end of the run an archive `gdisk-YYYY-MM-DD-HHMM.zip` is built - exactly
the files that were downloaded in this run, with the same structure. Every run
creates a new archive, older ones are never overwritten. Disable it with
`--no-archive`, choose the directory with `--archive-dir <dir>`.

> The old Info-ZIP `unzip` cannot read UTF-8 names and mangles them. Extract
> with `ditto -x -k gdisk-....zip ./unpacked` instead (or double click in
> Finder, or use the python `zipfile` module).

### Common cases

```bash
# look at what would be downloaded without downloading anything
./gdisk --dry-run --file queue.txt

# everything into one folder
./gdisk --file queue.txt --out ~/Documents/gdocs

# with nested folders (this is the default behaviour)
./gdisk --folder "https://drive.google.com/drive/folders/<id>" --recursive

# without nested folders
./gdisk --folder "https://drive.google.com/drive/folders/<id>" --no-recursive

# without the archive at the end
./gdisk --file queue.txt --no-archive

# only PDF images, skipping the native export
./gdisk --capture --file queue.txt

# sign in separately and close the browser
./gdisk --login-only
```

> Russian version: [README.ru.md](README.ru.md)

The script drives a real Chrome instance with a persistent profile, so the Google
session is established once (with 2FA, if needed) and reused by every later run.
Downloads keep the native storage format of the document:

| Google object | Saved as |
|---------------|----------|
| Google Doc    | `.docx`  |
| Google Sheet  | `.xlsx`  |
| Google Slides | `.pptx`  |
| Drive file (pdf, images, archives, ...) | original file |
| Document without download permission (view only) | `.pdf` with page images |

## Big folders: log, resume, parallelism

Walking a folder and downloading run **together**: a file is downloaded as soon
as it is found, so a failure at the end of the tree does not cancel what was
already downloaded. An error in one folder does not stop the walk: the folder
lands in the list of "could not be read" and the download continues.

| Option | What it does |
|--------|--------------|
| `--concurrency <n>` | how many documents are downloaded at a time (default 1, maximum 8) |
| `--log <file>` | the log file, by default `logs/gdisk-<date>-<time>.log` |
| `--no-log` | do not write a log file |
| `--state <file>` | the state file, by default `state.json` |
| `--no-resume` | ignore the state and download everything again |
| `--intercept` | save files that cannot be downloaded but can be opened in the preview (a file whose download was refused is saved from the preview anyway) |
| `--archive` | build the archive `gdisk-<date>-<time>.zip` (only when everything worked) |
| `--cleanup` | delete the downloaded files after the archive was written |

### Resume

`state.json` keeps the path, the size and the date of every document. The next
run skips a document when the file exists and its size matches; a file that was
cut short (the size does not match) is downloaded again. An interrupted **large**
file continues where it stopped (HTTP range).

```bash
gdisk-saver --folder "<url>"      # first pass
gdisk-saver --folder "<url>"      # second pass: finishes the rest
```

### Log

Every run writes `logs/gdisk-<date>-<time>.log` with timestamps: every folder,
every file, every error. At the end there is a summary: how many were saved,
skipped, failed and which folders could not be read.

The log shows how many items were found in every folder:

```
folder 9. Стандарты VARKA Общая папка (20 item(s))
```

When the number is lower than in the Drive interface, the list was not rendered
completely. The tool waits until the list stops growing and scrolls it, but if
the interface returns less than it shows, it is easier to open that folder and
download it on its own.

The summary also lists the skipped files (the ones that were already on the
disk), they are visible apart from the errors:

```
Done. saved: 1, skipped: 2, failed: 0
Files that were skipped (2, already on the disk):
  14. Стандарт ...
  15. Стандарт ...
```

### Files that are not docx

| Type | How it is fetched | When the download is forbidden |
|------|-------------------|-------------------------------|
| Google Doc / Sheet / Slides | export (docx / xlsx / pptx) | capture of the pages → PDF ✔ |
| Video, archives, `.rb`, uploaded files | streamed to the disk (`uc?export=download`), resumable with a range request | the file is opened in the preview and the answer of the browser is written to the disk ✔ |

The streaming download does not hold the file in memory, so the size of a file is
not limited by the memory of the process.

Two files of a folder can carry the same name (the grid shows the name with
the type of the file and without the extension), so the path of every file is
reserved in the state before the download. Two files of one name therefore
never overwrite each other, and the resume always continues the right file.

The name of the grid has no extension ("Закрытие смены Видео"), the server
sends the true name of the file in the `Content-Disposition` header
("Закрытие смены.mp4"). The file is renamed to it, so the videos and the
photos keep their extension.

The files of a shared drive (`Общая папка`) are only reachable with the key
that the link of the drive carries. The tool keeps that key while it walks the
drive and sends it with every download, otherwise Drive answers with a web
page instead of the file.

A shortcut in Drive points at another file. The tool reads the target of the
shortcut and downloads that, so a shortcut to a video or to a photo is saved
like every other file.

## Documents that cannot be exported

When the owner of a document disabled the download for viewers, Google answers
`403 Нет доступа` on every export endpoint (`/export?format=docx`,
`drive.google.com/uc?export=download` and even on `drive.google.com/open`).

The tool then switches automatically to a **capture of the rendered page**: the
document is opened in the browser, the pages are grabbed as screenshots (Google
Docs draws the text on a canvas, the DOM does not contain it), the borders of
the sheet and of the pages are found in the pixels, and a PDF is assembled from
the resulting images. One PDF page carries exactly one document page.

The price is a PDF without a text layer: searching and selecting do not work.
The textual export (`Copy as Markdown`, `Cmd+C`) is not available to a viewer,
so Google offers no other way.

Force the path with `--capture`, disable the fallback with `--no-capture`,
choose the paper format with `--paper A4` (default) or `--paper Letter`.

## Requirements

- Node.js >= 20
- Google Chrome (used through Playwright's `chrome` channel). If Chrome is not
  installed, fall back to the bundled Chromium: `npm run install-browser` and
  start the tool with `--channel chromium`.

## Tests and CI

```bash
npm test          # 19 checks: helpers, download, page detection, zip
```

The tests run on macOS, Ubuntu and Windows (GitHub Actions, badge above). If a
run did not start on its own after a push, trigger it by hand:

```bash
gh workflow run ci.yml
```

## Install

```bash
cd /Users/mikalaibury/work/gdisk-saver
npm install
```

## First run

The very first run has no Google session, so the tool opens the sign-in page:

1. `node bin/gdisk-saver.mjs` - a Chrome window opens on the Google login page.
2. Sign in (2FA is fine). The script waits until the session cookie appears.
3. The session is stored in `.browser-profile/` and reused by every later run,
   so the login step happens only once.

To only check the login and exit: `node bin/gdisk-saver.mjs --login-only`.

### "This browser or app may not be secure"

Google blocks the sign-in when it detects an automated browser. The tool already
hides the usual signals (`--enable-automation` is removed and
`navigator.webdriver` reports `false`, see `test/detection.mjs`), but Google
sometimes still refuses. Two fallbacks are available:

**A. Attach to your own Chrome (recommended).** Start Chrome yourself with a
debugging port, sign in as usual, and let the script borrow the session:

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --remote-debugging-port=9222 --user-data-dir=/tmp/gds-chrome-profile

# in a second terminal
node bin/gdisk-saver.mjs --cdp http://localhost:9222 "<url>"
```

The script waits for the session, downloads the files and disconnects - your
browser stays open.

**B. Export the cookies.** Log in in a normal browser, export the cookies of
`google.com` (extension "Get cookies.txt LOCALLY" produces a `cookies.txt`),
then:

```bash
node bin/gdisk-saver.mjs --cookies cookies.txt "<url>"
```

A raw cookie header works too: `--cookie-header "SSID=...; SID=..."`.

## Usage

### Interactive mode (default)

```bash
node bin/gdisk-saver.mjs
```

1. A Chrome window opens. Sign in to the Google account that owns (or can read)
   the documents. The script waits until the session cookie appears.
2. After the login the script prompts for a link:

```
link> https://docs.google.com/document/d/<id>/edit
```

Paste links one by one, `q` quits. A folder link is expanded automatically and
every item of that folder is downloaded.

### One shot mode

```bash
node bin/gdisk-saver.mjs "https://docs.google.com/document/d/<id>/edit"
```

### Batch mode

```bash
node bin/gdisk-saver.mjs --file links.txt --out ~/Documents
```

`links.txt` contains one link per line, `#` starts a comment.

### Folder mode

```bash
node bin/gdisk-saver.mjs --folder "https://drive.google.com/drive/folders/<id>"
```

The folder content is read from the Drive web UI (the account needs access to
that folder). Sub folders are not followed; use `--recursive` to enable it.

### Options

| Option | Meaning |
|--------|---------|
| `-f, --file <path>` | file with links (one per line) |
| `--folder <url>` | download every item of a Drive folder |
| `--recursive` | descend into sub folders |
| `-o, --out <dir>` | output directory, default `<tool dir>/downloads` |
| `--format <fmt>` | force the export format (`docx`, `pdf`, `txt`, `csv`, `xlsx`, ...) |
| `--profile <dir>` | browser profile directory, default `./.browser-profile` |
| `--channel <name>` | `chrome` (default) or `chromium` |
| `--cdp <url>` | attach to a running Chrome, e.g. `http://localhost:9222` |
| `--cookies <file>` | use cookies exported from a normal browser (`cookies.txt`) |
| `--cookie-header <s>` | raw `Cookie: a=1; b=2` header of a google request |
| `--headless` | run the browser without a window (sign-in usually fails in this mode) |
| `--no-login` | never open the login page, fail if there is no session |
| `--login-only` | sign in and exit |
| `--dry-run` | only detect the document type, download nothing |
| `--capture` | capture the rendered document as a PDF (skip the export) |
| `--no-capture` | never fall back to the capture, fail on a blocked export |
| `--paper <name>` | paper format of the captured PDF: `A4` (default) or `Letter` |
| `--no-color` | disable ANSI colors |

Every run appends a line to `<out>/_manifest.jsonl` with the id, kind, file name,
size and source link of each downloaded object.

## Tests

```bash
npm test                            # unit + pipeline tests (14 checks)
node test/smoke.mjs <doc-id>        # browser + endpoint check (expects HTTP 401 without a session)
node test/detection.mjs             # checks that navigator.webdriver is false
```

The pipeline tests run a local mock server, so they verify the whole
"request -> file name -> file on disk -> manifest" chain without touching
Google.

## Troubleshooting

**`HTTP 401` / "Нямагчыма атрымаць доступ"** - the session cookie was missing or
expired. Run the tool again and sign in; the profile in `.browser-profile` is
reused.

**Google: "This browser or app may not be secure"** - Google blocks the sign-in
in automated browsers. The tool hides the usual automation signals, but if it
still happens use `--cdp <url>` (attach to your own Chrome) or `--cookies
<file>`; see "First run" above.

**A file is saved with an unexpected name** - the name is taken from the
`Content-Disposition` header of the export request, i.e. from the document title.
Existing files are never overwritten: the tool adds ` (2)`, ` (3)`, ...

**Folder listing is empty** - the folder view is rendered by JavaScript and the
DOM selectors are tied to the current Drive UI. Run with `--headless` disabled
and check that the folder opens in the browser window.

## Notes

- The profile directory holds the session cookies in plain browser format. Treat
  it like a password and do not commit it (see `.gitignore`).
- Nothing is uploaded or modified in Google Drive: the tool only reads.
