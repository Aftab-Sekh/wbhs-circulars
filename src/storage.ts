import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { CONFIG } from './config.js';
import { ManifestEntry, ExtractedTextRecord, ComparisonFactsRecord } from './types.js';

/**
 * Robust synchronous file writer with retry to handle Windows / OneDrive file locks.
 */
function safeWriteFile(filePath: string, data: string): void {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.writeFileSync(filePath, data, 'utf8');
      return;
    } catch (err: any) {
      if (attempt === 4) throw err;
      const waitTill = Date.now() + 150;
      while (Date.now() < waitTill) {}
    }
  }
}

function getFileMtime(filePath: string): number {
  try {
    return fs.existsSync(filePath) ? fs.statSync(filePath).mtimeMs : 0;
  } catch {
    return 0;
  }
}

/**
 * Resolve a stored relative path safely across Windows and Linux/macOS
 * (converts stored Windows backslashes `\` to forward slashes `/`).
 */
export function resolveRepoPath(relPath: string): string {
  const normalized = (relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  return path.resolve(CONFIG.BASE_DIR, normalized);
}

/**
 * Checks if a file on disk is a non-empty valid PDF (starts with %PDF-).
 */
export function isValidPdfFile(filePath: string): boolean {
  try {
    if (!fs.existsSync(filePath)) return false;
    const stat = fs.statSync(filePath);
    if (stat.size < 16) return false;
    const fd = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(5);
    fs.readSync(fd, header, 0, 5, 0);
    fs.closeSync(fd);
    return header.toString('ascii') === '%PDF-';
  } catch {
    return false;
  }
}

export class StorageService {
  private manifestCache: Map<string, ManifestEntry> | null = null;
  private manifestMtime = 0;

  private extractedTextsCache: Map<string, ExtractedTextRecord> | null = null;
  private textsMtime = 0;

  private comparisonFactsCache: Map<string, ComparisonFactsRecord> | null = null;
  private factsMtime = 0;

  constructor() {
    this.ensureDirectories();
  }

  /**
   * Ensure required project directories exist on disk.
   */
  public ensureDirectories(): void {
    const dirs = [CONFIG.DOWNLOADS_DIR, CONFIG.TEXT_DIR, CONFIG.DATA_DIR];
    for (const d of dirs) {
      if (!fs.existsSync(d)) {
        fs.mkdirSync(d, { recursive: true });
      }
    }
  }

  /**
   * Invalidate all in-memory caches so next reads reflect the latest disk files.
   */
  public invalidateCache(): void {
    this.manifestCache = null;
    this.manifestMtime = 0;
    this.extractedTextsCache = null;
    this.textsMtime = 0;
    this.comparisonFactsCache = null;
    this.factsMtime = 0;
  }

  /**
   * Load manifest database into memory (auto-reloads if modified on disk).
   */
  public loadManifest(forceReload = false): Map<string, ManifestEntry> {
    const diskMtime = getFileMtime(CONFIG.MANIFEST_FILE);
    if (this.manifestCache && !forceReload && diskMtime === this.manifestMtime) {
      return this.manifestCache;
    }

    this.manifestCache = new Map<string, ManifestEntry>();
    this.manifestMtime = diskMtime;
    if (fs.existsSync(CONFIG.MANIFEST_FILE)) {
      try {
        const raw = fs.readFileSync(CONFIG.MANIFEST_FILE, 'utf8');
        const entries: ManifestEntry[] = JSON.parse(raw);
        for (const item of entries) {
          this.manifestCache.set(item.id, item);
        }
      } catch (err) {
        console.warn(`[Storage] Warning: Failed to parse manifest.json. Initializing new manifest.`, err);
      }
    }
    return this.manifestCache;
  }

  /**
   * Save manifest database to disk with Windows/OneDrive lock protection.
   */
  public saveManifest(): void {
    if (!this.manifestCache) return;
    const entries = Array.from(this.manifestCache.values());
    safeWriteFile(CONFIG.MANIFEST_FILE, JSON.stringify(entries, null, 2));
    this.manifestMtime = getFileMtime(CONFIG.MANIFEST_FILE);
  }

  /**
   * Load extracted texts database into memory (auto-reloads if modified on disk).
   */
  public loadExtractedTexts(forceReload = false): Map<string, ExtractedTextRecord> {
    const diskMtime = getFileMtime(CONFIG.EXTRACTED_TEXTS_FILE);
    if (this.extractedTextsCache && !forceReload && diskMtime === this.textsMtime) {
      return this.extractedTextsCache;
    }

    this.extractedTextsCache = new Map<string, ExtractedTextRecord>();
    this.textsMtime = diskMtime;
    if (fs.existsSync(CONFIG.EXTRACTED_TEXTS_FILE)) {
      try {
        const raw = fs.readFileSync(CONFIG.EXTRACTED_TEXTS_FILE, 'utf8');
        const list: ExtractedTextRecord[] = JSON.parse(raw);
        for (const item of list) {
          this.extractedTextsCache.set(item.id, item);
        }
      } catch (err) {
        console.warn(`[Storage] Warning: Failed to parse extracted_texts.json. Initializing new index.`, err);
      }
    }
    return this.extractedTextsCache;
  }

  /**
   * Save extracted texts database to disk with Windows/OneDrive lock protection.
   */
  public saveExtractedTexts(): void {
    if (!this.extractedTextsCache) return;
    const entries = Array.from(this.extractedTextsCache.values());
    safeWriteFile(CONFIG.EXTRACTED_TEXTS_FILE, JSON.stringify(entries, null, 2));
    this.textsMtime = getFileMtime(CONFIG.EXTRACTED_TEXTS_FILE);
  }

  /**
   * Load comparison facts database into memory (auto-reloads if modified on disk).
   */
  public loadComparisonFacts(forceReload = false): Map<string, ComparisonFactsRecord> {
    const diskMtime = getFileMtime(CONFIG.COMPARISON_FACTS_FILE);
    if (this.comparisonFactsCache && !forceReload && diskMtime === this.factsMtime) {
      return this.comparisonFactsCache;
    }

    this.comparisonFactsCache = new Map<string, ComparisonFactsRecord>();
    this.factsMtime = diskMtime;
    if (fs.existsSync(CONFIG.COMPARISON_FACTS_FILE)) {
      try {
        const raw = fs.readFileSync(CONFIG.COMPARISON_FACTS_FILE, 'utf8');
        const list: ComparisonFactsRecord[] = JSON.parse(raw);
        for (const item of list) {
          this.comparisonFactsCache.set(item.id, item);
        }
      } catch (err) {
        console.warn(`[Storage] Warning: Failed to parse comparison_facts.json. Initializing new index.`, err);
      }
    }
    return this.comparisonFactsCache;
  }

  /**
   * Save comparison facts database to disk with Windows/OneDrive lock protection.
   */
  public saveComparisonFacts(): void {
    if (!this.comparisonFactsCache) return;
    const entries = Array.from(this.comparisonFactsCache.values());
    safeWriteFile(CONFIG.COMPARISON_FACTS_FILE, JSON.stringify(entries, null, 2));
    this.factsMtime = getFileMtime(CONFIG.COMPARISON_FACTS_FILE);
  }

  /**
   * Record or update a comparison facts entry.
   */
  public setComparisonFacts(record: ComparisonFactsRecord): void {
    const facts = this.loadComparisonFacts();
    facts.set(record.id, record);
    this.saveComparisonFacts();
  }

  /**
   * Retrieve comparison facts record by circular ID.
   */
  public getComparisonFactsById(id: string): ComparisonFactsRecord | undefined {
    const facts = this.loadComparisonFacts();
    return facts.get(id);
  }

  /**
   * Get all comparison facts records.
   */
  public getAllComparisonFacts(): ComparisonFactsRecord[] {
    const facts = this.loadComparisonFacts(true);
    return Array.from(facts.values());
  }

  /**
   * Search comparison facts across HCO names, HCO code, memo number, date, or clinical terms.
   */
  public searchComparisonFacts(query: string, limit: number = 25): ComparisonFactsRecord[] {
    const q = (query || '').toLowerCase().trim();
    if (!q) return this.getAllComparisonFacts().slice(0, limit);

    const facts = this.getAllComparisonFacts();
    const results: ComparisonFactsRecord[] = [];

    for (const f of facts) {
      const matchMemo = f.memoNo.toLowerCase().includes(q);
      const matchFile = (f.fileNo || '').toLowerCase().includes(q);
      const matchDate = f.orderDate.toLowerCase().includes(q) || f.displayDate.toLowerCase().includes(q);
      const matchCategory = f.actionCategory.toLowerCase().includes(q);
      const matchEffective = (f.effectiveStartDate || '').toLowerCase().includes(q);
      const matchValidity = (f.validityExpiryDate || '').toLowerCase().includes(q);

      let matchHco = false;
      for (const h of f.hcoDetails) {
        if (
          h.presentName.toLowerCase().includes(q) ||
          (h.hcoCode && h.hcoCode.toLowerCase().includes(q)) ||
          (h.previousName && h.previousName.toLowerCase().includes(q)) ||
          (h.addressDistrict && h.addressDistrict.toLowerCase().includes(q)) ||
          (h.categorySpecialty && h.categorySpecialty.toLowerCase().includes(q)) ||
          h.status.toLowerCase().includes(q)
        ) {
          matchHco = true;
          break;
        }
      }

      let matchScope = false;
      for (const t of f.medicalScope.coveredTreatments) {
        if (t.name.toLowerCase().includes(q) || (t.code && t.code.toLowerCase().includes(q))) {
          matchScope = true;
          break;
        }
      }
      if (!matchScope) {
        for (const r of f.medicalScope.ratesAndCaps) {
          if (r.item.toLowerCase().includes(q) || r.amountOrLimit.toLowerCase().includes(q)) {
            matchScope = true;
            break;
          }
        }
      }
      if (!matchScope) {
        for (const c of f.medicalScope.conditions) {
          if (c.toLowerCase().includes(q)) {
            matchScope = true;
            break;
          }
        }
      }

      if (matchMemo || matchFile || matchDate || matchCategory || matchEffective || matchValidity || matchHco || matchScope) {
        results.push(f);
        if (results.length >= limit) break;
      }
    }

    return results;
  }

  /**
   * Checks if a circular is already downloaded and present on disk with valid non-empty PDF content.
   */
  public isAlreadyDownloaded(id: string): boolean {
    const manifest = this.loadManifest();
    const entry = manifest.get(id);
    if (!entry || entry.status !== 'downloaded') {
      return false;
    }
    const fullPath = this.getPdfFilePath(id);
    return fullPath ? isValidPdfFile(fullPath) : false;
  }

  /**
   * Checks if a circular has already been handled.
   * - Valid downloaded PDFs are handled.
   * - Missing or corrupt/0-byte downloaded PDFs are NEVER considered handled (always retried).
   * - Failed downloads are retried immediately if published in the last 30 days, or once every 7 days for older archives.
   */
  public isAlreadyHandled(id: string): boolean {
    if (this.isAlreadyDownloaded(id)) {
      return true;
    }
    const manifest = this.loadManifest();
    const entry = manifest.get(id);
    if (!entry) return false;
    if (entry.status === 'skipped') return true;
    if (entry.status === 'failed') {
      const circularAgeDays = entry.isoDate
        ? (Date.now() - Date.parse(entry.isoDate)) / (1000 * 60 * 60 * 24)
        : 9999;
      if (circularAgeDays <= 30) {
        return false; // Always retry recent circulars
      }
      const lastAttemptMs = entry.downloadTimestamp ? Date.parse(entry.downloadTimestamp) : 0;
      const daysSinceAttempt = (Date.now() - lastAttemptMs) / (1000 * 60 * 60 * 24);
      // Skip only if retried within the last 7 days
      return daysSinceAttempt < 7;
    }
    return false;
  }

  /**
   * Returns true if a downloaded circular is missing its extracted text or comparison facts record.
   */
  public needsMetadataBackfill(id: string): boolean {
    const texts = this.loadExtractedTexts();
    const facts = this.loadComparisonFacts();
    return !texts.has(id) || !facts.has(id);
  }

  /**
   * Record or update a manifest entry.
   */
  public setManifestEntry(entry: ManifestEntry): void {
    const manifest = this.loadManifest();
    manifest.set(entry.id, entry);
    this.saveManifest();
  }

  /**
   * Record or update an extracted text entry.
   */
  public setExtractedTextRecord(record: ExtractedTextRecord): void {
    const texts = this.loadExtractedTexts();
    texts.set(record.id, record);
    this.saveExtractedTexts();
  }

  /**
   * Retrieve a single circular by its unique ID.
   */
  public getCircularById(id: string): ManifestEntry | undefined {
    const manifest = this.loadManifest();
    return manifest.get(id);
  }

  /**
   * Retrieve extracted text record by circular ID.
   */
  public getExtractedTextById(id: string): ExtractedTextRecord | undefined {
    const texts = this.loadExtractedTexts();
    return texts.get(id);
  }

  /**
   * Return absolute file path to a circular's PDF on disk, or null if not available.
   */
  public getPdfFilePath(id: string): string | null {
    const entry = this.getCircularById(id);
    if (!entry) return null;
    if (entry.pdfPath) {
      const candidate = resolveRepoPath(entry.pdfPath);
      if (fs.existsSync(candidate)) return candidate;
    }
    if (entry.pdfFilename) {
      const byFilename = path.resolve(CONFIG.DOWNLOADS_DIR, entry.pdfFilename);
      if (fs.existsSync(byFilename)) return byFilename;
    }
    return null;
  }

  /**
   * Return all circulars sorted strictly from NEWEST to OLDEST.
   */
  public getAllCircularsSorted(): ManifestEntry[] {
    const manifest = this.loadManifest(true);
    const list = Array.from(manifest.values());

    return list.sort((a, b) => {
      // Primary sort: ISO date descending (newest first)
      if (b.isoDate !== a.isoDate) {
        return b.isoDate.localeCompare(a.isoDate);
      }
      // Secondary sort: table index ascending (items appearing earlier on portal are newer)
      return a.tableIndex - b.tableIndex;
    });
  }

  /**
   * Compute sha256 checksum of a file.
   */
  public static computeSha256(filePath: string): string {
    const fileBuffer = fs.readFileSync(filePath);
    return crypto.createHash('sha256').update(fileBuffer).digest('hex');
  }

  /**
   * Get overall stats of current storage state.
   */
  public getStats() {
    const manifest = this.loadManifest(true);
    const entries = Array.from(manifest.values());
    const downloaded = entries.filter(e => e.status === 'downloaded');
    const scanned = entries.filter(e => e.isScanned);
    const failed = entries.filter(e => e.status === 'failed');

    let totalBytes = 0;
    for (const d of downloaded) {
      totalBytes += d.fileSizeBytes || 0;
    }

    return {
      totalRecorded: entries.length,
      downloadedCount: downloaded.length,
      scannedCount: scanned.length,
      searchableCount: downloaded.length - scanned.length,
      failedCount: failed.length,
      totalStorageMB: (totalBytes / (1024 * 1024)).toFixed(2)
    };
  }
}
