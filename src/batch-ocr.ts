import fs from 'fs';
import path from 'path';
import { StorageService } from './storage.js';
import { OcrService } from './ocr.js';
import { CONFIG } from './config.js';

async function runBatchOcr(yearFilter?: string, maxItems: number = 30) {
  const storage = new StorageService();
  const ocrService = new OcrService(storage);

  const manifest = storage.getAllCircularsSorted();
  const extracted = storage.loadExtractedTexts(true);

  console.log(`\n============================================================`);
  console.log(`[BatchOCR] Starting OCR processing for scanned circulars...`);
  console.log(`[BatchOCR] Filter Year: ${yearFilter || '2026 & 2025'}`);
  console.log(`============================================================\n`);

  // Filter items needing OCR
  const candidates = manifest.filter((item) => {
    if (item.status !== 'downloaded') return false;
    const yr = (item.dmyDate || '').split('-')[2];
    if (yearFilter && yr !== yearFilter) return false;
    if (!yearFilter && yr !== '2026' && yr !== '2025') return false;

    const rec = extracted.get(item.id);
    if (!rec || !rec.text || rec.needsOcr || item.needsOcr) {
      return true;
    }
    if (rec.text.includes('pending subsequent portal synchronization')) {
      return true;
    }
    return rec.text.trim().length <= 100;
  });

  console.log(`[BatchOCR] Found ${candidates.length} candidate circulars to process (processing up to ${maxItems}).`);

  const queue = candidates.slice(0, maxItems);
  let processed = 0;
  let succeeded = 0;

  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    const fullPdfPath = storage.getPdfFilePath(item.id);
    if (!fullPdfPath) {
      console.warn(`[BatchOCR] [${i + 1}/${queue.length}] Skipped: PDF file not found for ${item.memoNo}`);
      continue;
    }

    console.log(`\n[BatchOCR] [${i + 1}/${queue.length}] Processing [${item.displayDate}] ${item.memoNo}...`);
    const startTime = Date.now();

    const result = await ocrService.performOcrOnPdf(item, fullPdfPath);
    const duration = ((Date.now() - startTime) / 1000).toFixed(1);

    if (result.success) {
      succeeded++;
      console.log(`[BatchOCR] ✅ Success (${duration}s): Extracted ${result.charCount} characters.`);
    } else {
      console.warn(`[BatchOCR] ⚠️ Failed (${duration}s): ${result.error}`);
    }
    processed++;
  }

  await ocrService.close();

  console.log(`\n============================================================`);
  console.log(`[BatchOCR] Finished. Processed: ${processed}, Succeeded: ${succeeded}`);
  console.log(`============================================================\n`);
}

const args = process.argv.slice(2);
const yearArg = args.find((a) => a.startsWith('--year='))?.replace('--year=', '');
const limitArg = Number(args.find((a) => a.startsWith('--limit='))?.replace('--limit=', '')) || 25;

runBatchOcr(yearArg, limitArg)
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[BatchOCR] Fatal error:', err);
    process.exit(1);
  });
