# Probe scripts

One-off investigation scripts, kept for reference while the screenshot -> PDF
path is being built. They all attach to the Chrome instance that the tool
starts (debugging port 9222) and need it to be running:

```bash
node bin/gdisk-saver.mjs --cdp http://localhost:9222 --dry-run "<url>"   # start it
node test/probes/<script>.mjs <doc-id>
```

| Script | What it checks |
|--------|----------------|
| `debug-export.mjs` | status of the page / export endpoints, cookie names |
| `debug-export2.mjs` | export in several formats plus the drive endpoints |
| `debug-uc.mjs` | the `drive.google.com/uc?export=download` chain |
| `debug-endpoints.mjs` | `/preview`, gdata feed, `/pdf`, `/txt`, `?output=html` |
| `debug-page.mjs` | visible text of the 403 page and of the document |
| `debug-dom.mjs` | where the text lives (canvas vs DOM) |
| `debug-canvas.mjs` | `canvas.toDataURL()` vs CDP screenshots |
| `probe-pdf.mjs` | canvas geometry and `Page.printToPDF` in a headed Chrome |
| `probe-render.mjs` | canvas tiles with the restrictions popup |
| `probe-clean.mjs` | hiding the application chrome |
| `probe-nopopup.mjs` / `probe-final.mjs` | dismissing / hiding the popup |
| `probe-geom.mjs` | scroll container and sheet geometry |
| `debug-clipboard.mjs` | select all + copy through the system clipboard |
| `debug-menu.mjs` / `debug-ui.mjs` | the File menu of the Docs UI |
| `debug-token.mjs` / `debug-requests.mjs` | requests of the editor page |
| `debug-close.mjs` | what `browser.close()` does to the user tabs |

Findings that matter for the implementation:

* the document text is drawn on `kix-canvas-tile-content` canvases, the DOM has
  no text at all;
* `canvas.toDataURL()` and `Page.captureScreenshot` both contain the content,
  but the restrictions callout overlaps it and has to be hidden first;
* `Page.printToPDF` works in the headed Chrome and can turn PNG pages into a
  PDF;
* all export endpoints answer 403 for a view-only document;
* the text cannot be extracted from the page: the DOM holds no text and both
  the clipboard and "Copy as Markdown" are disabled for a viewer, so a PDF of
  page images is the only option Google leaves open.
