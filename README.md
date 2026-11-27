# West Bengal Health Scheme (WBHS) PDF Scraper, Indexer & Web Reader

A complete, production-ready Node.js and TypeScript project that automatically scrapes, downloads, and indexes all government circulars and memorandums from the [West Bengal Health Scheme Portal](https://healthscheme.wb.gov.in/Home/wbhs_view_circular_memoes.aspx) in strict chronological order (newest to oldest), keeps itself updated via scheduled background synchronization, and provides a **zero-download in-browser Web Reader** to view and read any PDF instantly without saving files to the user's personal device.

---

## Key Highlights & Capabilities

- **Zero-Download In-Browser Reading**: The web app streams PDFs with `Content-Disposition: inline` and HTTP 206 Byte-Range streaming. Clicking a circular renders it immediately inside the browser's embedded PDF viewer, preventing unwanted file downloads to the user's hard drive.
- **Clean Interactive Web UI (`npm run web`)**: A responsive dashboard listing all circulars sorted strictly from **newest to oldest**. Includes one-click reading, extracted text toggle, scanned/OCR badges, instant search (by Memo No, Subject, or Date), and a live "Sync Portal" action button.
- **ASP.NET WebForms Portal Navigation**: Handles ASP.NET session state enforcement (where direct access redirects to `First_page.aspx`) by establishing an authorized session before accessing the circulars GridView (`#ContentPlaceHolder1_gd1`).
- **Postback Download Handling**: Interacts with ASP.NET event targets (`__EVENTTARGET: ctl00$ContentPlaceHolder1$gd1$ctlXX$down`) via Playwright, capturing the server's streaming attachments and avoiding 302 error redirects.
- **Strict Chronological Sorting**: Automatically extracts dates (`DD/MM/YYYY`), normalizes them to ISO format (`YYYY-MM-DD`), and sorts all items strictly from newest to oldest (with table index as a secondary tie-breaker).
- **Smart Deduplication & State Tracking**: Maintains `./data/manifest.json` tracking deterministic hashes, memo numbers, dates, download timestamps, file sizes, and SHA-256 checksums. Already-downloaded files are never re-downloaded.
- **Standardized Clean Filenames**: Saves PDFs into `./downloads/` formatted as:
  ```
  YYYY-MM-DD_<MemoNo>_<SanitizedTitle>.pdf
  ```
  Special characters (`/`, `\`, `:`, `*`, `?`, `"`, `<`, `>`, `|`) and excessive whitespace are safely sanitized for Windows and Unix filesystems.
- **Full-Text PDF Extraction**: Extracts digital text from downloaded PDFs via `pdf-parse` and writes individual text files to `./downloads/text/YYYY-MM-DD_...txt` and a searchable indexed database in `./data/extracted_texts.json`.
- **Scanned Document / OCR Flagging**: Automatically identifies scanned/image-only PDFs where digital text is empty (`charCount < 30`), marking them with `isScanned: true` and `needsOcr: true` for downstream OCR pipelines.
- **Government Server Resilience**: Incorporates exponential backoff retries (up to 3 attempts with increasing wait times), polite request throttling (1,200ms delay), and SSL/TLS tolerance (unsafe legacy renegotiation bypass for NIC/state government servers).
- **Continuous 6-Hour Watcher**: Features `npm run watch` powered by `node-cron` running on schedule `0 */6 * * *` to detect and download newly published circulars with zero human intervention.

---

## Directory Structure

```
.
├── data/
│   ├── manifest.json              # Local state database of all tracked circulars
│   ├── extracted_texts.json       # Searchable index of all extracted PDF texts
│   └── comparison_facts.json      # Structured prescription comparison facts (NO prose summaries)
├── downloads/
│   ├── text/                      # Individual human-readable .txt text files
│   └── *.pdf                      # Downloaded PDF files (YYYY-MM-DD_<Memo>_<Title>.pdf)
├── public/
│   └── index.html                 # Sleek web reader with Comparison Facts & Prescription Check
├── src/
│   ├── comparison.ts              # Structured comparison facts extractor & backfill runner
│   ├── config.ts                  # Configuration, paths, selectors, and browser settings
│   ├── downloader.ts              # Playwright download runner with retry & backoff
│   ├── fact-checker.ts            # Cross-circular search helper with exact line matching
│   ├── fact-extractor.ts          # Clinical facts extraction dictionary & heuristics
│   ├── index.ts                   # CLI entrypoint with flag parsing & prescription lookup
│   ├── ocr.ts                     # Tesseract OCR engine for scanned image PDFs
│   ├── parser.ts                  # PDF text extraction & OCR detection
│   ├── scraper.ts                 # Portal session & GridView table scraping
│   ├── server.ts                  # Inline PDF streaming & Web API server
│   ├── storage.ts                 # Manifest, extracted text & comparison facts state management
│   ├── sync.ts                    # Main synchronization engine with auto-fact extraction
│   ├── types.ts                   # TypeScript interfaces and type definitions
│   └── watcher.ts                 # Continuous 6-hour cron watcher
├── package.json                   # Dependencies, build scripts & metadata
├── tsconfig.json                  # Strict TypeScript configuration
└── README.md                      # Project documentation
```

---

## Prerequisites

- **Node.js**: v18.0.0 or newer (tested on Node.js v26)
- **Browser**: Google Chrome or Microsoft Edge (pre-installed on Windows/macOS) or Chromium

---

## Installation & Setup

1. Open a terminal in the project directory:
   ```bash
   cd "c:\Users\user\OneDrive\Desktop\project 3"
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Build the TypeScript codebase:
   ```bash
   npm run build
   ```

---

## Usage Guide

### 1. Launch the Web Reader (`npm run web`)
Starts the local web server and opens the interactive reader at [http://localhost:3000](http://localhost:3000):

```bash
npm run web
```

*To use a custom port:*
```bash
npm run web -- --port 8080
```

#### Web Reader Features:
- **Chronological List**: Shows all circulars ordered strictly from newest to oldest with published date, memo number badge, and subject title.
- **One-Click Read**: Clicking any circular immediately opens it in the built-in PDF viewer with zero prompt to download to your computer.
- **Inline PDF Streaming**: Serves files with `Content-Disposition: inline` and Range requests for instant page-by-page streaming.
- **Comparison Facts View (`📋 Comparison Facts`)**: Structured, non-summary comparison facts view placed right next to the PDF Viewer and Orders & Guidelines tabs. Shows:
  - Memo / Order No. & File / Reference No.
  - Order Date, Effective / Start Date, and Validity / Expiry Date
  - Action / Category (Empanelment, Renewal/Extension, Nomenclature/Name Change, De-empanelment/Suspension, Rate/Package Revision, Drug/Medicine Rule, Reimbursement/Claim Rule, General Circular)
  - HCO / Hospital / Diagnostic Details (HCO Code No, Previous Name, Present/Approved Name, Address/District, Class/Specialty, Empanelment Status)
  - Medical Scope & Rules (Covered treatments/medicines, excluded items, rates/caps/limits, deadlines, prior referenced orders, and prescription conditions)
  - Status flags (`isScanned` / `needsOcr`)
  - 1-Click "📋 Copy Comparison Facts" button to copy structured tabular data for prescription verification.
- **Prescription Lookup & Deep Search**: Live search modal and sidebar filter that searches across HCO names, HCO code numbers (e.g. `0411048`), memo numbers, dates, and clinical terms, showing exact matching lines with line numbers.
- **Extracted Text Tab**: Toggle between visual PDF, comparison facts, and extracted guidelines.
- **Scanned / OCR Badges**: Circulars with no digital text layer are clearly tagged with an orange **Scanned (OCR)** badge with 1-click OCR extraction.
- **Live Sync Button**: Click "Sync Portal" directly inside the web header to check for newly published circulars on the government website in the background.

---

### 2. Auto-Fix & System Diagnostics (`autofix.bat` / `npm run autofix`)
Runs full self-healing diagnostics across all data indexes, detects missing records, broken dates, unindexed text, or missing structured facts, and automatically repairs them:

```bash
# Run auto-fix & repair all data issues
npm run autofix
# or simply double-click: autofix.bat

# Diagnostic scan without modifying files:
npm run doctor
```

Inside the Web Reader, click the **🔧 Auto-Fix & Health** button in the header to view live component status and trigger in-browser self-repair anytime.

---

### 3. Extract & Backfill Comparison Facts (`npm run extract-facts`)
Extracts purely structured, non-summary comparison facts across all existing downloaded and extracted circulars in `./downloads` and `./data/manifest.json`, storing the results in `./data/comparison_facts.json`:

```bash
npm run extract-facts
```

*Automatic Execution:* Newly downloaded PDFs during routine `npm run sync` or `npm run watch` automatically have their comparison facts extracted and stored without writing prose summaries. When OCR reads a scanned document, comparison facts are also automatically re-extracted.

---

### 3. Check Prescriptions from Terminal (`npm run check`)
Quick CLI helper to search across all indexed circulars for a hospital name, HCO code, memo number, drug, or clinical procedure and output exact structured facts and matching document lines:

```bash
# Look up hospital validity & status
npm run check -- "Tata Medical"
npm run check -- "Neotia"
npm run check -- "0411048"

# Check specific circular (e.g. Swasthya Sathi card surrender rule)
npm run check -- "98-F"

# Check treatment/procedure admissibility & rate caps
npm run check -- "oncology"
npm run check -- "dialysis"
npm run check -- "mri"
```

---

### 4. One-Time Synchronization (`npm run sync`)
Executes a full synchronization via CLI: inspects the portal, extracts all 468+ circulars, sorts them from newest to oldest, skips already-downloaded files, and downloads & indexes any missing circulars.

```bash
# Run full sync
npm run sync

# Test sync on the 5 newest circulars only
npm run sync -- --limit 5

# Dry run (inspect portal and preview downloads without writing files)
npm run sync -- --dry-run

# Force re-download even if already present in the manifest
npm run sync -- --force
```

---

### 3. Continuous 6-Hour Watcher (`npm run watch`)
Runs a persistent background watcher using `node-cron`. It performs an immediate sync cycle upon startup, then checks the portal every 6 hours (`0 */6 * * *`).

```bash
npm run watch
```

*To customize the cron schedule, pass `--cron`:*
```bash
# Check every 2 hours
npm run watch -- --cron "0 */2 * * *"
```

---

### 4. Database Statistics (`npm run stats`)
Inspects the local manifest and outputs a detailed summary of downloaded PDFs, searchable digital texts, and scanned documents flagged for OCR:

```bash
npm run stats
```

*Sample Output:*
```
============================================================
               LOCAL STORAGE STATISTICS
============================================================
  Total Manifest Records:    7
  Downloaded PDFs:           7
  Searchable Digital PDFs:   1
  Scanned / Image PDFs (OCR):6
  Failed Downloads:          0
  Total Storage Consumed:    4.63 MB
  Manifest File:             .../data/manifest.json
  Extracted Texts Index:     .../data/extracted_texts.json
  Downloads Directory:       .../downloads
============================================================
```

---

## API Endpoints

The web backend exposes clean REST endpoints:

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/` | `GET` | Serves the single-page Web Reader interface |
| `/api/circulars` | `GET` | Returns list of all circulars sorted newest to oldest (`?q=keyword` supported) |
| `/api/circulars/:id` | `GET` | Returns full metadata and extracted text for a specific circular |
| `/api/pdf/:id` | `GET` | Streams PDF with `Content-Disposition: inline` and HTTP 206 byte ranges |
| `/api/text/:id` | `GET` | Returns extracted text record and OCR metadata |
| `/api/sync` | `POST` | Initiates background synchronization with the government portal |
| `/api/sync-status` | `GET` | Returns current synchronization activity and latest sync stats |
| `/api/stats` | `GET` | Returns total counts, scanned counts, and disk storage usage |

---

## Data Schemas

### `data/manifest.json`
Tracks the exact state and integrity of every circular discovered:
```json
[
  {
    "id": "10aee99f09c18c7f093ab4b9494db717",
    "memoNo": "98-F(MED)WB",
    "originalDate": "30/10/2026",
    "isoDate": "2026-10-30",
    "subject": "Extension of Deadline for Surender of Swastha Sathi and/or Ayushman Bharat Cards",
    "fileTitle": "98-F(MED)WB.pdf",
    "postbackTarget": "ctl00$ContentPlaceHolder1$gd1$ctl02$down",
    "tableIndex": 0,
    "pdfFilename": "2026-10-30_98-F(MED)WB_Extension_of_Deadline_for_Surender_of_Swastha_Sathi_and_or_Ayushman_Bharat_Cards.pdf",
    "pdfPath": "downloads/2026-10-30_98-F(MED)WB_Extension_of_Deadline_for_Surender_of_Swastha_Sathi_and_or_Ayushman_Bharat_Cards.pdf",
    "textPath": "downloads/text/2026-10-30_98-F(MED)WB_Extension_of_Deadline_for_Surender_of_Swastha_Sathi_and_or_Ayushman_Bharat_Cards.txt",
    "fileSizeBytes": 554804,
    "sha256": "58ec87cde72b6c23343f5e8ff211cca3e64d62c08b07943f977be49a64668a93",
    "status": "downloaded",
    "downloadTimestamp": "2026-11-20T19:36:57.752Z",
    "isScanned": true,
    "needsOcr": true,
    "pageCount": 1,
    "charCount": 0
  }
]
```

### `data/extracted_texts.json`
Provides an index for full-text search:
```json
[
  {
    "id": "c09684b755a34329e17dc46489684ab9",
    "memoNo": "96-F(MED)WB",
    "date": "2026-10-14",
    "subject": "Introduction of approved rates for specialised surgical oncology procedures...",
    "pdfPath": "downloads/2026-10-14_96-F(MED)WB_Introduction_of_approved_rates...",
    "textPath": "downloads/text/2026-10-14_96-F(MED)WB_Introduction_of_approved_rates...",
    "pageCount": 14,
    "charCount": 35805,
    "isScanned": false,
    "needsOcr": false,
    "text": "No. - 96-F(MED)WB Government of West Bengal Medical Cell, Finance Department...",
    "extractedAt": "2026-11-20T19:37:01.823Z"
  }
]
```

---

## 🌐 Sharing With Others (Zero Installation For Recipient)

To send this project to a colleague or recipient without requiring them to install Node.js, Git, or run any commands:

### 1. Permanent Cloud Website (GitHub Pages - Recommended)
- Upload the repository to GitHub.
- In GitHub **Settings > Pages**, select **GitHub Actions** as the build source.
- GitHub automatically deploys the reader to `https://<your-username>.github.io/<repo-name>/`.
- The recipient simply opens this URL on any computer or smartphone.
- **Auto-Updates**: The built-in GitHub Actions workflow (`.github/workflows/sync-and-deploy.yml`) runs automatically every 6 hours in the cloud, syncing new circulars and updating comparison facts so the recipient is always up to date even when your PC is off.

### 2. Instant Public Link (Cloudflare Tunnel)
- Double-click `share-online.bat`.
- It starts the web app and prints a secure `https://....trycloudflare.com` link.
- Send this link to anyone in the world. They open it immediately in their browser without installing anything.

### 3. Local Office Wi-Fi Sharing
- Double-click `web.bat`.
- Share the displayed local network URL (e.g. `http://192.168.1.XX:3000`) with colleagues on the same Wi-Fi.
