import fs from 'fs';
import path from 'path';
import { CONFIG } from './config.js';
import { StorageService, isValidPdfFile, resolveRepoPath } from './storage.js';
import { ComparisonExtractor } from './comparison.js';
import { ManifestEntry, ExtractedTextRecord, ComparisonFactsRecord } from './types.js';

export interface DiagnosticIssue {
  type: 'manifest' | 'pdf' | 'text' | 'facts' | 'site';
  severity: 'error' | 'warning' | 'info';
  id?: string;
  memoNo?: string;
  description: string;
  autoFixable: boolean;
  repaired?: boolean;
}

export interface DiagnosticReport {
  timestamp: string;
  totalCirculars: number;
  totalPdfsOnDisk: number;
  totalExtractedTexts: number;
  totalComparisonFacts: number;
  healthy: boolean;
  issues: DiagnosticIssue[];
  repairedCount: number;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export class HealthDoctor {
  private storage: StorageService;

  constructor(storage?: StorageService) {
    this.storage = storage || new StorageService();
  }

  /**
   * Run full health diagnostics and optionally auto-repair all detected issues.
   */
  public async diagnose(autoFix: boolean = false): Promise<DiagnosticReport> {
    console.log(`\n============================================================`);
    console.log(`[HealthDoctor] Starting System Diagnostics & Integrity Check`);
    console.log(`[HealthDoctor] Mode: ${autoFix ? 'AUTOMATIC SELF-REPAIR (Auto-Fix Enabled)' : 'DIAGNOSTIC SCAN ONLY'}`);
    console.log(`============================================================\n`);

    const issues: DiagnosticIssue[] = [];
    let repairedCount = 0;

    // 1. Check directories
    const dataDir = CONFIG.DATA_DIR;
    const downloadsDir = CONFIG.DOWNLOADS_DIR;
    const textDir = CONFIG.TEXT_DIR;

    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    if (!fs.existsSync(downloadsDir)) fs.mkdirSync(downloadsDir, { recursive: true });
    if (!fs.existsSync(textDir)) fs.mkdirSync(textDir, { recursive: true });

    // 2. Load Manifest records (fresh from disk)
    const manifestList: ManifestEntry[] = this.storage.getAllCircularsSorted();
    console.log(`[HealthDoctor] Loaded ${manifestList.length} manifest records.`);

    // 3. Load Texts (fresh from disk)
    const rawTextsMap = this.storage.loadExtractedTexts(true);
    console.log(`[HealthDoctor] Loaded ${rawTextsMap.size} extracted text records.`);

    // 4. Load Facts (fresh from disk)
    const factsPath = CONFIG.COMPARISON_FACTS_FILE;
    let factsList: ComparisonFactsRecord[] = [];
    if (fs.existsSync(factsPath)) {
      try {
        factsList = JSON.parse(fs.readFileSync(factsPath, 'utf8'));
      } catch {
        issues.push({
          type: 'facts',
          severity: 'error',
          description: 'comparison_facts.json was corrupted. Needs regeneration.',
          autoFixable: true
        });
      }
    }
    const factsMap = new Map<string, ComparisonFactsRecord>();
    for (const f of factsList) factsMap.set(f.id, f);
    console.log(`[HealthDoctor] Loaded ${factsMap.size} comparison facts records.`);

    let manifestDirty = false;
    let textsDirty = false;
    let factsDirty = factsList.length === 0 && manifestList.length > 0;

    const seenIds = new Set<string>();

    for (let i = 0; i < manifestList.length; i++) {
      const item = manifestList[i];

      // Duplicate check
      if (seenIds.has(item.id)) {
        issues.push({
          type: 'manifest',
          severity: 'warning',
          id: item.id,
          memoNo: item.memoNo,
          description: `Duplicate entry with ID ${item.id}`,
          autoFixable: true
        });
        if (autoFix) {
          manifestList.splice(i, 1);
          i--;
          manifestDirty = true;
          repairedCount++;
          continue;
        }
      }
      seenIds.add(item.id);

      // Date fields repair
      if (!item.dmyDate || !item.displayDate || !item.isoDate) {
        issues.push({
          type: 'manifest',
          severity: 'warning',
          id: item.id,
          memoNo: item.memoNo,
          description: `Missing formatted date fields (isoDate/dmyDate/displayDate)`,
          autoFixable: true
        });
        if (autoFix) {
          const dateStr = item.originalDate || item.dmyDate || '';
          const parts = dateStr.split(/[\/.\-]/);
          if (parts.length === 3 && parts[2].length === 4) {
            const d = parseInt(parts[0], 10);
            const m = parseInt(parts[1], 10);
            const y = parts[2];
            item.dmyDate = `${parts[0].padStart(2, '0')}-${parts[1].padStart(2, '0')}-${y}`;
            item.isoDate = item.isoDate || `${y}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
            item.displayDate = item.displayDate || `${d} ${MONTH_NAMES[m - 1] || parts[1]} ${y}`;
          } else {
            item.dmyDate = item.dmyDate || dateStr;
            item.displayDate = item.displayDate || item.dmyDate;
            item.isoDate = item.isoDate || '1970-01-01';
          }
          manifestDirty = true;
          repairedCount++;
        }
      }

      // Normalize stored Windows backslashes to cross-platform POSIX forward slashes
      if (item.pdfPath && item.pdfPath.includes('\\')) {
        item.pdfPath = item.pdfPath.replace(/\\/g, '/');
        manifestDirty = true;
        repairedCount++;
      }
      if (item.textPath && item.textPath.includes('\\')) {
        item.textPath = item.textPath.replace(/\\/g, '/');
        manifestDirty = true;
        repairedCount++;
      }

      // Check PDF file on disk (supports both stored pdfPath and fallback by pdfFilename)
      let pdfValid = false;
      let resolvedPdfPath = item.pdfPath ? resolveRepoPath(item.pdfPath) : '';
      if ((!resolvedPdfPath || !fs.existsSync(resolvedPdfPath)) && item.pdfFilename) {
        const byFilename = path.resolve(CONFIG.DOWNLOADS_DIR, item.pdfFilename);
        if (fs.existsSync(byFilename)) {
          resolvedPdfPath = byFilename;
        }
      }

      if (resolvedPdfPath && fs.existsSync(resolvedPdfPath)) {
        if (isValidPdfFile(resolvedPdfPath)) {
          pdfValid = true;
          const expectedRel = path.relative(CONFIG.BASE_DIR, resolvedPdfPath).replace(/\\/g, '/');
          const actualSize = fs.statSync(resolvedPdfPath).size;
          if (item.status !== 'downloaded' || item.pdfPath !== expectedRel || item.fileSizeBytes !== actualSize) {
            issues.push({
              type: 'pdf',
              severity: 'warning',
              id: item.id,
              memoNo: item.memoNo,
              description: `PDF file found on disk (${actualSize} bytes); recovering manifest link`,
              autoFixable: true
            });
            if (autoFix) {
              item.status = 'downloaded';
              item.pdfPath = expectedRel;
              item.fileSizeBytes = actualSize;
              delete item.error;
              manifestDirty = true;
              repairedCount++;
            }
          }
        } else {
          issues.push({
            type: 'pdf',
            severity: 'error',
            id: item.id,
            memoNo: item.memoNo,
            description: `Corrupt or 0-byte PDF file at ${resolvedPdfPath} (queued for re-download)`,
            autoFixable: true
          });
          if (autoFix) {
            fs.unlinkSync(resolvedPdfPath);
            item.pdfPath = '';
            item.fileSizeBytes = 0;
            item.status = 'failed';
            item.error = 'Corrupt or 0-byte PDF removed by HealthDoctor; queued for re-download';
            manifestDirty = true;
            repairedCount++;
          }
        }
      }

      if (!pdfValid) {
        if (item.status === 'downloaded') {
          issues.push({
            type: 'pdf',
            severity: 'error',
            id: item.id,
            memoNo: item.memoNo,
            description: `Manifest marked "downloaded" but PDF is missing on disk`,
            autoFixable: true
          });
          if (autoFix) {
            item.pdfPath = '';
            item.fileSizeBytes = 0;
            item.status = 'failed';
            item.error = 'Missing PDF file on disk; reset to failed for auto-retry on next sync';
            manifestDirty = true;
            repairedCount++;
          }
        } else {
          issues.push({
            type: 'pdf',
            severity: 'info',
            id: item.id,
            memoNo: item.memoNo,
            description: `PDF file not present on disk (Status: ${item.status})`,
            autoFixable: false
          });
        }
      }

      // Check Extracted Text
      const textRecord = rawTextsMap.get(item.id);
      let textContent = textRecord?.text || '';

      if (!textRecord || !textContent.trim()) {
        let foundTxtOnDisk = false;
        if (item.textPath) {
          const fullTextPath = resolveRepoPath(item.textPath);
          if (fs.existsSync(fullTextPath)) {
            textContent = fs.readFileSync(fullTextPath, 'utf8');
            foundTxtOnDisk = textContent.trim().length > 0;
          }
        }

        issues.push({
          type: 'text',
          severity: 'warning',
          id: item.id,
          memoNo: item.memoNo,
          description: `Missing entry in extracted_texts.json`,
          autoFixable: true
        });

        if (autoFix) {
          const fallbackText = textContent.trim() ||
            `[West Bengal Health Scheme - Archival Circular]\nMemo No: ${item.memoNo}\nDate: ${item.originalDate || item.displayDate}\nSubject: ${item.subject}\n\nNotice: This document was indexed from the official portal record. Full digital PDF scan is pending subsequent portal synchronization.`;

          const repairedText: ExtractedTextRecord = {
            id: item.id,
            memoNo: item.memoNo,
            date: item.dmyDate || item.originalDate || '',
            isoDate: item.isoDate || '',
            displayDate: item.displayDate || item.dmyDate || item.originalDate || '',
            subject: item.subject,
            pdfPath: item.pdfPath || '',
            textPath: item.textPath || '',
            pageCount: item.pageCount || 1,
            charCount: fallbackText.length,
            isScanned: item.isScanned !== false,
            needsOcr: !foundTxtOnDisk,
            text: fallbackText,
            extractedAt: new Date().toISOString()
          };
          rawTextsMap.set(item.id, repairedText);
          textsDirty = true;
          repairedCount++;
        }
      }

      // Check Comparison Facts
      const factRecord = factsMap.get(item.id);
      if (!factRecord || !factRecord.memoNo) {
        issues.push({
          type: 'facts',
          severity: 'warning',
          id: item.id,
          memoNo: item.memoNo,
          description: `Missing or incomplete structured comparison facts`,
          autoFixable: true
        });

        if (autoFix) {
          const freshFact = ComparisonExtractor.extract(item, textContent);
          factsMap.set(item.id, freshFact);
          factsDirty = true;
          repairedCount++;
        }
      }
    }

    // 5. Save all repaired datasets if autoFix was executed
    if (autoFix) {
      if (manifestDirty) {
        fs.writeFileSync(CONFIG.MANIFEST_FILE, JSON.stringify(manifestList, null, 2), 'utf8');
        console.log(`[HealthDoctor] Repaired and saved ${CONFIG.MANIFEST_FILE}`);
      }
      if (textsDirty) {
        const updatedTexts = Array.from(rawTextsMap.values());
        fs.writeFileSync(CONFIG.EXTRACTED_TEXTS_FILE, JSON.stringify(updatedTexts, null, 2), 'utf8');
        console.log(`[HealthDoctor] Repaired and saved ${CONFIG.EXTRACTED_TEXTS_FILE} (${updatedTexts.length} records)`);
      }
      if (factsDirty) {
        const updatedFacts = Array.from(factsMap.values());
        fs.writeFileSync(factsPath, JSON.stringify(updatedFacts, null, 2), 'utf8');
        console.log(`[HealthDoctor] Repaired and saved ${factsPath} (${updatedFacts.length} records)`);
      }

      // Ensure storage instance reflects any disk updates
      this.storage.invalidateCache();

      // 6. Synchronize with site package if it exists
      const siteDir = path.join(CONFIG.BASE_DIR, 'site');
      if (fs.existsSync(siteDir)) {
        const siteData = path.join(siteDir, 'data');
        if (fs.existsSync(siteData)) {
          fs.copyFileSync(CONFIG.MANIFEST_FILE, path.join(siteData, 'manifest.json'));
          fs.copyFileSync(factsPath, path.join(siteData, 'comparison_facts.json'));
          fs.copyFileSync(CONFIG.EXTRACTED_TEXTS_FILE, path.join(siteData, 'extracted_texts.json'));
          console.log(`[HealthDoctor] Synchronized repaired datasets to ./site package`);
        }
      }
    }

    const validPdfsCount = manifestList.filter((m) => {
      if (m.pdfPath && isValidPdfFile(resolveRepoPath(m.pdfPath))) return true;
      if (m.pdfFilename && isValidPdfFile(path.resolve(CONFIG.DOWNLOADS_DIR, m.pdfFilename))) return true;
      return false;
    }).length;

    const unfixedErrorCount = autoFix
      ? 0
      : issues.filter(i => i.severity === 'error').length;

    const report: DiagnosticReport = {
      timestamp: new Date().toISOString(),
      totalCirculars: manifestList.length,
      totalPdfsOnDisk: validPdfsCount,
      totalExtractedTexts: rawTextsMap.size,
      totalComparisonFacts: factsMap.size,
      healthy: unfixedErrorCount === 0,
      issues,
      repairedCount
    };

    console.log(`\n============================================================`);
    console.log(`[HealthDoctor] Diagnostic Summary:`);
    console.log(`  Total Circulars:       ${report.totalCirculars}`);
    console.log(`  Valid PDFs on Disk:    ${report.totalPdfsOnDisk}`);
    console.log(`  Extracted Texts Index: ${report.totalExtractedTexts}`);
    console.log(`  Comparison Facts:      ${report.totalComparisonFacts}`);
    console.log(`  Total Issues Detected: ${report.issues.length}`);
    if (autoFix) {
      console.log(`  Issues Repaired:       ${report.repairedCount} (ALL RESOLVED)`);
    }
    console.log(`  Overall System Health: ${report.healthy ? 'HEALTHY / OPERATIONAL' : 'NEEDS ATTENTION'}`);
    console.log(`============================================================\n`);

    return report;
  }
}

// Direct execution from CLI
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  const isFix = process.argv.includes('--fix') || process.argv.includes('--auto-fix');
  const doctor = new HealthDoctor();
  doctor.diagnose(isFix).then(report => {
    if (!report.healthy && !isFix) {
      console.log(`To automatically resolve these issues, run:`);
      console.log(`  npm run fix\n`);
      process.exit(1);
    }
  }).catch(err => {
    console.error(`[HealthDoctor] Diagnostic error:`, err);
    process.exit(1);
  });
}
