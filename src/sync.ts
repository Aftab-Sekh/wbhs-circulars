import fs from 'fs';
import path from 'path';
import { chromium, Browser, BrowserContext, Page } from 'playwright';
import { CONFIG, getBrowserOptions } from './config.js';
import { StorageService } from './storage.js';
import { ScraperService } from './scraper.js';
import { DownloaderService } from './downloader.js';
import { PdfParserService } from './parser.js';
import { OcrService } from './ocr.js';
import { ComparisonExtractor } from './comparison.js';
import { HealthDoctor } from './doctor.js';
import { exportSite } from './export-site.js';
import { CircularItem, ManifestEntry, ProgressCallback, SyncOptions, SyncStats } from './types.js';

export class SyncEngine {
  private storage: StorageService;
  private scraper: ScraperService;
  private downloader: DownloaderService;
  private parser: PdfParserService;

  constructor(storage?: StorageService) {
    this.storage = storage || new StorageService();
    this.scraper = new ScraperService();
    this.downloader = new DownloaderService();
    this.parser = new PdfParserService();
  }

  /**
   * Run the sync process across all circulars dating from 2008 to present.
   */
  public async runSync(options: SyncOptions = {}, onProgress?: ProgressCallback): Promise<SyncStats> {
    const startTime = new Date();
    console.log(`\n============================================================`);
    console.log(`[SyncEngine] Starting WBHS Circulars Sync at ${startTime.toISOString()}`);
    console.log(`[SyncEngine] Scope: Archive from 2008 to Present (Newest to Oldest)`);
    console.log(`[SyncEngine] Options: limit=${options.limit ?? 'all (2008-present)'}, force=${!!options.force}, dryRun=${!!options.dryRun}`);
    console.log(`============================================================\n`);

    if (onProgress) {
      onProgress({
        phase: 'scraping',
        current: 0,
        total: 0,
        percent: 0,
        statusText: 'Connecting to WBHS portal and inspecting circulars table...'
      });
    }

    const stats: SyncStats = {
      totalDiscovered: 0,
      alreadyDownloaded: 0,
      newlyDownloaded: 0,
      failedDownloads: 0,
      textExtracted: 0,
      scannedFlagged: 0,
      startTime: startTime.toISOString(),
      endTime: '',
      durationSeconds: 0
    };

    let browser: Browser | null = null;
    let context: BrowserContext | null = null;
    let page: Page | null = null;

    try {
      const browserOpts = getBrowserOptions(options.headless !== false);
      console.log(`[SyncEngine] Launching browser (channel: ${browserOpts.channel || 'chromium default'})...`);
      browser = await chromium.launch(browserOpts);

      context = await browser.newContext({
        ignoreHTTPSErrors: true,
        acceptDownloads: true,
        userAgent: CONFIG.USER_AGENT
      });

      page = await context.newPage();

      // Step 1: Scrape all circulars from the portal
      const allCirculars = await this.scraper.scrapeCirculars(page);
      stats.totalDiscovered = allCirculars.length;

      console.log(`\n[SyncEngine] Total circulars discovered on portal: ${allCirculars.length}`);
      if (allCirculars.length > 0) {
        console.log(`[SyncEngine] Newest circular: [${allCirculars[0].displayDate} / ${allCirculars[0].dmyDate}] ${allCirculars[0].memoNo} - ${allCirculars[0].subject}`);
        console.log(`[SyncEngine] Oldest circular: [${allCirculars[allCirculars.length - 1].displayDate} / ${allCirculars[allCirculars.length - 1].dmyDate}] ${allCirculars[allCirculars.length - 1].memoNo}`);
      }

      // Reload fresh disk state before deduplication
      this.storage.loadManifest(true);

      // Step 2: Separate into already-handled vs. pending (including retrying previously failed/missing PDFs)
      const pendingItems: CircularItem[] = [];
      const cachedNeedsBackfill: CircularItem[] = [];

      for (const item of allCirculars) {
        if (!options.force && this.storage.isAlreadyHandled(item.id)) {
          stats.alreadyDownloaded++;
          if (this.storage.isAlreadyDownloaded(item.id) && this.storage.needsMetadataBackfill(item.id)) {
            cachedNeedsBackfill.push(item);
          }
        } else {
          pendingItems.push(item);
        }
      }

      console.log(`[SyncEngine] Deduplication check: ${stats.alreadyDownloaded} already cached, ${pendingItems.length} pending download (${cachedNeedsBackfill.length} cached need metadata backfill).`);

      // Backfill any already-downloaded PDFs missing extracted_texts or comparison_facts
      if (!options.dryRun && cachedNeedsBackfill.length > 0) {
        for (const cachedItem of cachedNeedsBackfill) {
          const pdfPath = this.storage.getPdfFilePath(cachedItem.id);
          const entry = this.storage.getCircularById(cachedItem.id);
          if (pdfPath && entry) {
            console.log(`[SyncEngine] Backfilling text & comparison facts for cached circular ${cachedItem.memoNo}...`);
            const parseResult = await this.parser.parsePdf(pdfPath, cachedItem);
            const textRecord = this.parser.createRecord(cachedItem, entry.pdfPath, parseResult);
            this.storage.setExtractedTextRecord(textRecord);
            const comparisonFacts = ComparisonExtractor.extract(cachedItem, parseResult.text);
            this.storage.setComparisonFacts(comparisonFacts);
          }
        }
      }

      if (onProgress) {
        onProgress({
          phase: 'deduplicating',
          current: stats.alreadyDownloaded,
          total: allCirculars.length,
          percent: Math.round((stats.alreadyDownloaded / (allCirculars.length || 1)) * 100),
          statusText: `Verified ${stats.alreadyDownloaded} circulars cached; ${pendingItems.length} to sync.`
        });
      }

      // Apply limit if specified (e.g. for testing batches)
      const queueToProcess = options.limit && options.limit > 0
        ? pendingItems.slice(0, options.limit)
        : pendingItems;

      if (options.limit && options.limit > 0 && pendingItems.length > options.limit) {
        console.log(`[SyncEngine] Processing first ${queueToProcess.length} items due to limit=${options.limit}.`);
      }

      if (options.dryRun) {
        console.log(`\n[SyncEngine] Dry Run Mode Active. Would download the following ${queueToProcess.length} items:`);
        queueToProcess.slice(0, 10).forEach((item, i) => {
          console.log(`  ${i + 1}. [${item.displayDate} / ${item.dmyDate}] ${item.memoNo} -> ${item.sanitizedFilename}`);
        });
        if (queueToProcess.length > 10) {
          console.log(`  ... and ${queueToProcess.length - 10} more items dating back to 2008.`);
        }
      } else {
        // Step 3: Download & Parse PDFs sequentially in chronological order (newest to oldest)
        for (let i = 0; i < queueToProcess.length; i++) {
          const item = queueToProcess[i];
          const progress = `[${i + 1}/${queueToProcess.length}]`;
          const percent = Math.round(((i + 1) / queueToProcess.length) * 100);

          console.log(`\n${progress} (${percent}%) Downloading: [${item.displayDate} / ${item.dmyDate}] ${item.memoNo} ("${item.subject.substring(0, 45)}...")`);

          if (onProgress) {
            onProgress({
              phase: 'downloading',
              current: i + 1,
              total: queueToProcess.length,
              percent,
              currentItem: `${item.memoNo}: ${item.subject}`,
              statusText: `[${i + 1}/${queueToProcess.length}] Downloading ${item.memoNo}...`
            });
          }

          // Every 30 downloads, rejuvenate session to prevent ASP.NET session timeout
          if (i > 0 && i % 30 === 0) {
            console.log(`[SyncEngine] Rejuvenating portal session at item ${i}...`);
            await this.downloader.rejuvenateSession(page).catch((e) => {
              console.warn(`[SyncEngine] Session rejuvenation warning: ${e.message}`);
            });
          }

          const downloadResult = await this.downloader.downloadPdfWithRetry(page, item);

          if (downloadResult.success && downloadResult.filePath && downloadResult.relativePdfPath) {
            stats.newlyDownloaded++;
            console.log(`     Saved (${downloadResult.fileSizeBytes} bytes) -> ${item.sanitizedFilename}`);

            // Step 4: Extract text & index atomically
            const parseResult = await this.parser.parsePdf(downloadResult.filePath, item);
            stats.textExtracted++;

            if (parseResult.isScanned) {
              stats.scannedFlagged++;
              console.log(`     [ALERT] Text empty/scanned (${parseResult.charCount} chars) -> Running automatic OCR...`);
            } else {
              console.log(`     Text extracted: ${parseResult.charCount} characters across ${parseResult.pageCount} pages`);
            }

            // Save extracted text record
            const textRecord = this.parser.createRecord(item, downloadResult.relativePdfPath, parseResult);
            this.storage.setExtractedTextRecord(textRecord);

            // Automatically extract & save structured Comparison Facts (non-summary)
            const comparisonFacts = ComparisonExtractor.extract(item, parseResult.text);
            this.storage.setComparisonFacts(comparisonFacts);

            // Update manifest entry
            const manifestEntry: ManifestEntry = {
              id: item.id,
              memoNo: item.memoNo,
              originalDate: item.rawDate,
              isoDate: item.isoDate,
              dmyDate: item.dmyDate,
              displayDate: item.displayDate,
              subject: item.subject,
              fileTitle: item.fileTitle,
              postbackTarget: item.postbackTarget,
              tableIndex: item.tableIndex,
              pdfFilename: item.sanitizedFilename,
              pdfPath: downloadResult.relativePdfPath,
              textPath: parseResult.textPath,
              fileSizeBytes: downloadResult.fileSizeBytes || 0,
              sha256: downloadResult.sha256,
              status: 'downloaded',
              downloadTimestamp: new Date().toISOString(),
              isScanned: parseResult.isScanned,
              needsOcr: parseResult.needsOcr,
              pageCount: parseResult.pageCount,
              charCount: parseResult.charCount
            };
            this.storage.setManifestEntry(manifestEntry);

            // Auto-OCR newly downloaded scanned PDF so facts & search are immediately populated
            if (parseResult.isScanned) {
              const ocrService = new OcrService(this.storage);
              try {
                const ocrRes = await ocrService.performOcrOnPdf(manifestEntry, downloadResult.filePath);
                if (ocrRes.success) {
                  console.log(`     [OCR] Extracted ${ocrRes.charCount} characters and refreshed Comparison Facts.`);
                }
              } catch (ocrErr: any) {
                console.warn(`     [OCR] Warning (can retry later via BatchOCR): ${ocrErr.message}`);
              } finally {
                await ocrService.close();
              }
            }

            // Apply polite rate limiting before next request
            await this.downloader.applyRateLimit(options.delayMs);
          } else {
            stats.failedDownloads++;
            console.error(`     [ERROR] Failed to download "${item.memoNo}": ${downloadResult.error}`);

            const manifestEntry: ManifestEntry = {
              id: item.id,
              memoNo: item.memoNo,
              originalDate: item.rawDate,
              isoDate: item.isoDate,
              dmyDate: item.dmyDate,
              displayDate: item.displayDate,
              subject: item.subject,
              fileTitle: item.fileTitle,
              postbackTarget: item.postbackTarget,
              tableIndex: item.tableIndex,
              pdfFilename: item.sanitizedFilename,
              pdfPath: '',
              textPath: null,
              fileSizeBytes: 0,
              status: 'failed',
              downloadTimestamp: new Date().toISOString(),
              isScanned: false,
              needsOcr: false,
              pageCount: 0,
              charCount: 0,
              error: downloadResult.error
            };
            this.storage.setManifestEntry(manifestEntry);
          }
        }
      }
    } finally {
      if (browser) {
        await browser.close().catch(() => {});
      }
    }

    // Step 5: Atomic HealthDoctor verification & auto-repair (ensures manifest, texts, facts, and ./site are 100% consistent)
    if (!options.dryRun) {
      const doctor = new HealthDoctor(this.storage);
      await doctor.diagnose(true);

      const siteDir = path.join(CONFIG.BASE_DIR, 'site');
      if (fs.existsSync(siteDir) && stats.newlyDownloaded > 0) {
        await exportSite(true);
        console.log(`[SyncEngine] Refreshed static ./site bundle with ${stats.newlyDownloaded} newly downloaded circular(s).`);
      }
      this.storage.invalidateCache();
    }

    const endTime = new Date();
    stats.endTime = endTime.toISOString();
    stats.durationSeconds = Math.round((endTime.getTime() - startTime.getTime()) / 1000);

    if (onProgress) {
      onProgress({
        phase: 'completed',
        current: stats.newlyDownloaded,
        total: stats.totalDiscovered,
        percent: 100,
        statusText: `Sync complete: ${stats.newlyDownloaded} downloaded, ${stats.alreadyDownloaded} cached.`
      });
    }

    this.printSummary(stats);
    return stats;
  }

  /**
   * Pretty-print final sync summary.
   */
  private printSummary(stats: SyncStats): void {
    console.log(`\n============================================================`);
    console.log(`               SYNC EXECUTION SUMMARY`);
    console.log(`============================================================`);
    console.log(`  Total Portal Circulars:   ${stats.totalDiscovered}`);
    console.log(`  Already Cached / Skipped: ${stats.alreadyDownloaded}`);
    console.log(`  Newly Downloaded:         ${stats.newlyDownloaded}`);
    console.log(`  Texts Extracted:          ${stats.textExtracted}`);
    console.log(`  Flagged as Scanned (OCR): ${stats.scannedFlagged}`);
    console.log(`  Failed Downloads:         ${stats.failedDownloads}`);
    console.log(`  Total Duration:           ${stats.durationSeconds} seconds`);
    console.log(`============================================================\n`);
  }
}
