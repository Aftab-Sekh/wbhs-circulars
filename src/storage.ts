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

export class StorageService {
  private manifestCache: Map<string, ManifestEntry> | null = null;
  private extractedTextsCache: Map<string, ExtractedTextRecord> | null = null;
  private comparisonFactsCache: Map<string, ComparisonFactsRecord> | null = null;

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
   * Load manifest database into memory.
   */
  public loadManifest(forceReload = false): Map<string, ManifestEntry> {
    if (this.manifestCache && !forceReload) {
      return this.manifestCache;
    }

    this.manifestCache = new Map<string, ManifestEntry>();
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
  }

  /**
   * Load extracted texts database into memory.
   */
  public loadExtractedTexts(forceReload = false): Map<string, ExtractedTextRecord> {
    if (this.extractedTextsCache && !forceReload) {
      return this.extractedTextsCache;
    }

    this.extractedTextsCache = new Map<string, ExtractedTextRecord>();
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
  }

  /**
   * Load comparison facts database into memory.
   */
  public loadComparisonFacts(forceReload = false): Map<string, ComparisonFactsRecord> {
    if (this.comparisonFactsCache && !forceReload) {
      return this.comparisonFactsCache;
    }

    this.comparisonFactsCache = new Map<string, ComparisonFactsRecord>();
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
   * Checks if a circular is already downloaded and present on disk with valid content.
   */
  public isAlreadyDownloaded(id: string): boolean {
    const manifest = this.loadManifest();
    const entry = manifest.get(id);
    if (!entry || entry.status !== 'downloaded') {
      return false;
    }
    const fullPath = path.resolve(CONFIG.BASE_DIR, entry.pdfPath);
    if (!fs.existsSync(fullPath)) {
      return false;
    }
    const stat = fs.statSync(fullPath);
    return stat.size > 0;
  }

  /**
   * Checks if a circular has already been handled (either downloaded or confirmed unattached on portal).
   * Prevents re-attempting dead portal links repeatedly on every routine sync.
   */
  public isAlreadyHandled(id: string): boolean {
    if (this.isAlreadyDownloaded(id)) {
      return true;
    }
    const manifest = this.loadManifest();
    const entry = manifest.get(id);
    if (!entry) return false;
    return entry.status === 'failed' || entry.status === 'skipped';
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
    if (!entry || !entry.pdfPath) return null;
    const fullPath = path.resolve(CONFIG.BASE_DIR, entry.pdfPath);
    return fs.existsSync(fullPath) ? fullPath : null;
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
