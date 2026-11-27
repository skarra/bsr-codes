# Indian Bank BSR Code Directory

A fast, zero-dependency, static web app for searching the RBI / CPAO Indian Bank Paying Branch Directory (`bnk_pay_dir.txt`).

## Features

- **Search by any field:** Quick multi-word search across all fields plus dedicated filters for **BSR Code**, **IFSC Code**, **Bank**, **State / UT**, **District**, **City / Town**, **PIN Code**, **Address / Branch**, **CPPC / Link BSR**, and **Remarks**.
- **Pure native web tech:** Plain HTML, CSS, and vanilla JavaScript with a dedicated Web Worker—no frameworks, build steps, or backend runtime required.
- **Fast:** Parses and indexes all ~91,700 branches off the main thread in ~150–250 ms; typical searches return in a few milliseconds.
- **Easy refresh:** Load a newer `bnk_pay_dir.txt` (or `.txt.gz`) directly in the browser via **Update Data** (saved optionally in IndexedDB) and export a ready-to-deploy `bnk_pay_dir.txt.gz`, or replace the file in `data/` via CLI.
- **Extras:** Bookmarkable URL filters, sortable columns, 1-click copy for BSR/IFSC codes, full branch detail dialog, CSV export of filtered results, and automatic light/dark mode.

## Local Preview

Serve the directory with any static HTTP server:

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Deploying to `https://karra.foo`

All asset and data URLs are relative (`./styles.css`, `./app.js`, `./worker.js`, `./data/bnk_pay_dir.txt.gz`), so you can copy these files directly to any static host—either at the domain root or a subpath such as `https://karra.foo/bsr/`:

```text
index.html
styles.css
app.js
worker.js
data/bnk_pay_dir.txt.gz
```

## Updating / Refreshing the Source File

Whenever RBI / CPAO publishes a newer `bnk_pay_dir.txt`:

1. **CLI (recommended):**
   ```sh
   gzip -9 -c /path/to/bnk_pay_dir.txt > data/bnk_pay_dir.txt.gz
   ```
   Commit / upload the updated `data/bnk_pay_dir.txt.gz`.

2. **In-browser (no CLI needed):**
   Click **Update Data**, drop the new `bnk_pay_dir.txt` to test it immediately, and click **Download compressed bnk_pay_dir.txt.gz** to save a ready-to-upload copy.

3. **Uncompressed fallback:**
   If you delete `data/bnk_pay_dir.txt.gz` and place an uncompressed `data/bnk_pay_dir.txt` in `data/`, the app automatically falls back to it.
