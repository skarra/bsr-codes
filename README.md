# Indian Bank BSR Code Directory

A fast, zero-dependency, static web app for searching the RBI / CPAO Indian Bank Paying Branch Directory (`bnk_pay_dir.txt`).

## Context

I got tired of looking up BSR codes, which I need to do once a year or
two. The Reserve Bank of India (RBI) is the sole issuing authority for
Basic Statistical Return (BSR) codes, but does not provide a public
search tool. The CPAO (Ministry of Finance, Government of India) does
have an official, regularly updated <a
[BSR Code Directory](https://cpao.nic.in/Ministry/BSR.php). The problem is the website sort of sucks. Luckily I
managed to get a one time dump of the whole list on 26 November 2026,
and naturally proceeded to vibe code this interface up.

This entire page was one-shotted in Google Antigravity using Gemini 4
Neon High. You are currently viewing the generated source. This is also hosted at [https://karra.foo/bsr-codes](https://karra.foo/bsr-codes)

## Features

- **Search by any field:** Quick multi-word search across all fields plus dedicated filters for **BSR Code**, **IFSC Code**, **Bank**, **State / UT**, **District**, **City / Town**, **PIN Code**, **Address / Branch**, **CPPC / Link BSR**, and **Remarks**.
- **Pure native web tech:** Plain HTML, CSS, and vanilla JavaScript with a dedicated Web Worker—no frameworks, build steps, or backend runtime required.
- **Fast:** Parses and indexes all ~91,700 branches off the main thread in ~150–250 ms; typical searches return in a few milliseconds.
- **Easy refresh:** Replace `data/bnk_pay_dir.txt.gz` (or drop an uncompressed `data/bnk_pay_dir.txt`) whenever RBI publishes a new file—no code changes or rebuild required.
- **Extras:** Bookmarkable URL filters, sortable columns, 1-click copy for BSR/IFSC codes, full branch detail dialog, CSV export of filtered results, and automatic light/dark mode.

## Local Preview

Serve the directory with any static HTTP server:

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Deploying to any website

All asset and data URLs are relative (`./styles.css`, `./app.js`, `./worker.js`, `./data/bnk_pay_dir.txt.gz`), so you can copy these files directly to any static host—either at the domain root or a subpath such as `https://your.foo/bsr/`:

```text
index.html
styles.css
app.js
worker.js
data/bnk_pay_dir.txt.gz
```

## Updating / Refreshing the Source File

Whenever RBI / CPAO publishes a newer `bnk_pay_dir.txt`:

1. **Compressed (recommended — ~3 MB):**
   ```sh
   gzip -9 -c /path/to/bnk_pay_dir.txt > data/bnk_pay_dir.txt.gz
   ```
   Commit / upload the updated `data/bnk_pay_dir.txt.gz`.

2. **Uncompressed fallback:**
   If you delete `data/bnk_pay_dir.txt.gz` and place the raw `bnk_pay_dir.txt` in `data/`, the page automatically falls back to loading `data/bnk_pay_dir.txt`.
