import fs from 'fs';
import path from 'path';
import { Page } from 'playwright';
import { CONFIG } from './config.js';
import { CircularItem } from './types.js';
import { StorageService } from './storage.js';

export interface DownloadResult {
  success: boolean;
  filePath?: string;
  relativePdfPath?: string;
  fileSizeBytes?: number;
  sha256?: string;
  error?: string;
}

export class DownloaderService {
  /**
   * Rejuvenates the ASP.NET portal session to prevent session expiration
   * during large batch downloads across the entire 2008-present archive.
   */
  public async rejuvenateSession(page: Page): Promise<void> {
    try {
      console.log(`[Downloader] Rejuvenating portal session to prevent ASP.NET session timeout...`);
      await page.goto(CONFIG.HOME_PAGE_URL, {
        waitUntil: 'domcontentloaded',
        timeout: CONFIG.NAVIGATION_TIMEOUT_MS
      });

      const navLink = page.locator(CONFIG.CIRCULARS_LINK_SELECTOR);
      if (await navLink.count() > 0) {
        await Promise.all([
          page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: CONFIG.NAVIGATION_TIMEOUT_MS }),
          navLink.first().click()
        ]);
      } else {
        await page.goto(CONFIG.CIRCULARS_PAGE_URL, {
          waitUntil: 'domcontentloaded',
          timeout: CONFIG.NAVIGATION_TIMEOUT_MS
        });
      }

      await page.waitForSelector(CONFIG.TABLE_SELECTOR, { timeout: CONFIG.NAVIGATION_TIMEOUT_MS });
      console.log(`[Downloader] Portal session rejuvenated successfully.`);
    } catch (err: any) {
      console.warn(`[Downloader] Session rejuvenation warning:`, err.message);
    }
  }

  /**
   * Downloads a circular PDF using Playwright postback clicking,
   * with automatic exponential backoff retries and session recovery.
   */
  public async downloadPdfWithRetry(
    page: Page,
    item: CircularItem,
    attempt: number = 1
  ): Promise<DownloadResult> {
    try {
      return await this.performDownload(page, item);
    } catch (err: any) {
      console.warn(`[Downloader] Attempt ${attempt}/${CONFIG.MAX_RETRIES} failed for "${item.memoNo}": ${err.message}`);

      if (attempt < CONFIG.MAX_RETRIES) {
        const backoffMs = CONFIG.BACKOFF_BASE_MS * Math.pow(2, attempt - 1);
        console.log(`[Downloader] Waiting ${backoffMs}ms before retrying "${item.memoNo}"...`);
        await this.sleep(backoffMs);

        // Always rejuvenate session before retry
        await this.rejuvenateSession(page);

        return this.downloadPdfWithRetry(page, item, attempt + 1);
      }

      return {
        success: false,
        error: err.message || 'Download failed after max retries'
      };
    }
  }

  /**
   * Internal routine to click the postback download anchor and capture the download stream.
   */
  private async performDownload(page: Page, item: CircularItem): Promise<DownloadResult> {
    const targetSelector = `#${item.elementId}, a[id*="down_${item.tableIndex}"]`;
    const locator = page.locator(targetSelector).first();

    if (await locator.count() === 0) {
      throw new Error(`Download element "${targetSelector}" not found in current DOM.`);
    }

    const savePath = path.resolve(CONFIG.DOWNLOADS_DIR, item.sanitizedFilename);
    const relativePdfPath = path.relative(CONFIG.BASE_DIR, savePath);

    // Set up download event listener and trigger postback click
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: CONFIG.DOWNLOAD_TIMEOUT_MS }),
      locator.click()
    ]);

    // Save download to destination
    await download.saveAs(savePath);

    if (!fs.existsSync(savePath)) {
      throw new Error(`File was not created on disk at ${savePath}`);
    }

    const stat = fs.statSync(savePath);
    if (stat.size === 0) {
      fs.unlinkSync(savePath);
      throw new Error(`Downloaded file is 0 bytes.`);
    }

    const sha256 = StorageService.computeSha256(savePath);

    return {
      success: true,
      filePath: savePath,
      relativePdfPath,
      fileSizeBytes: stat.size,
      sha256
    };
  }

  /**
   * Polite rate-limiting sleep between downloads.
   */
  public async applyRateLimit(delayMs: number = CONFIG.DOWNLOAD_RATE_LIMIT_MS): Promise<void> {
    if (delayMs > 0) {
      await this.sleep(delayMs);
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
