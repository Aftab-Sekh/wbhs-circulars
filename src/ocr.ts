import fs from 'fs';
import path from 'path';
import { chromium, Browser } from 'playwright';
import Tesseract from 'tesseract.js';
import { CONFIG, getBrowserOptions } from './config.js';
import { CircularItem, ExtractedTextRecord, ManifestEntry } from './types.js';
import { StorageService } from './storage.js';
import { ComparisonExtractor } from './comparison.js';

export interface OcrResult {
  id: string;
  memoNo: string;
  text: string;
  charCount: number;
  success: boolean;
  error?: string;
}

export class OcrService {
  private storage: StorageService;
  private browser: Browser | null = null;

  constructor(storage?: StorageService) {
    this.storage = storage || new StorageService();
  }

  /**
   * Acquire or reuse a browser instance for PDF page rendering.
   */
  private async getBrowser(): Promise<Browser> {
    if (!this.browser) {
      const opts = getBrowserOptions(true);
      this.browser = await chromium.launch(opts);
    }
    return this.browser;
  }

  /**
   * Close any open browser instance.
   */
  public async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close().catch(() => {});
      this.browser = null;
    }
  }

  /**
   * Perform OCR on a specific PDF file.
   */
  public async performOcrOnPdf(
    item: CircularItem | ManifestEntry,
    fullPdfPath: string,
    maxPages: number = 2
  ): Promise<OcrResult> {
    if (!fs.existsSync(fullPdfPath)) {
      return {
        id: item.id,
        memoNo: item.memoNo,
        text: '',
        charCount: 0,
        success: false,
        error: `PDF file not found at ${fullPdfPath}`
      };
    }

    try {
      const browser = await this.getBrowser();
      const page = await browser.newPage();

      // Navigate to local PDF file in Chromium
      const fileUrl = 'file:///' + fullPdfPath.replace(/\\/g, '/');
      await page.goto(fileUrl, { waitUntil: 'load', timeout: 30000 });
      await page.waitForTimeout(1500);

      // Take high-resolution screenshot of the rendered PDF
      const screenshot = await page.screenshot({ fullPage: true, type: 'png' });
      await page.close();

      // Perform OCR using tesseract.js
      const { data: { text } } = await Tesseract.recognize(screenshot, 'eng');
      const cleanOcrText = text.trim();

      if (cleanOcrText.length > 0) {
        // Update extracted texts cache & file
        const dateVal = (item as any).displayDate || (item as any).dmyDate || (item as any).originalDate || (item as any).rawDate || '';
        const textRecord: ExtractedTextRecord = {
          id: item.id,
          memoNo: item.memoNo,
          date: (item as any).dmyDate || dateVal,
          isoDate: item.isoDate || '',
          displayDate: item.displayDate || dateVal,
          subject: item.subject,
          pdfPath: (item as any).pdfPath || '',
          textPath: (item as any).textPath || '',
          pageCount: (item as any).pageCount || 1,
          charCount: cleanOcrText.length,
          isScanned: true,
          needsOcr: false,
          text: cleanOcrText,
          extractedAt: new Date().toISOString()
        };
        this.storage.setExtractedTextRecord(textRecord);

        // Re-extract and update structured Comparison Facts with OCR text
        const comparisonFacts = ComparisonExtractor.extract(item, cleanOcrText);
        this.storage.setComparisonFacts(comparisonFacts);

        // Update individual .txt file on disk
        const txtFilename = (item as any).pdfFilename
          ? (item as any).pdfFilename.replace(/\.pdf$/i, '.txt')
          : `${item.memoNo}.txt`;
        const txtPath = path.resolve(CONFIG.TEXT_DIR, txtFilename);

        const txtContent = [
          `============================================================`,
          `GOVERNMENT OF WEST BENGAL - HEALTH SCHEME ORDER (OCR PARSED)`,
          `============================================================`,
          `MEMO NUMBER:    ${item.memoNo}`,
          `DATE:           ${dateVal}`,
          `SUBJECT:        ${item.subject}`,
          `OCR PARSED AT:  ${new Date().toISOString()}`,
          `============================================================`,
          ``,
          cleanOcrText
        ].join('\n');

        fs.writeFileSync(txtPath, txtContent, 'utf8');

        return {
          id: item.id,
          memoNo: item.memoNo,
          text: cleanOcrText,
          charCount: cleanOcrText.length,
          success: true
        };
      } else {
        return {
          id: item.id,
          memoNo: item.memoNo,
          text: '',
          charCount: 0,
          success: false,
          error: 'OCR completed but detected no legible text.'
        };
      }
    } catch (err: any) {
      return {
        id: item.id,
        memoNo: item.memoNo,
        text: '',
        charCount: 0,
        success: false,
        error: err.message
      };
    }
  }
}
