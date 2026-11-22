/**
 * Type definitions for the West Bengal Health Scheme (WBHS) PDF scraper & indexer.
 */

export interface RawCircularRow {
  memoNo: string;
  rawDate: string;
  subject: string;
  fileTitle: string;
  postbackTarget: string;
  elementId: string;
  tableIndex: number;
}

export interface CircularItem extends RawCircularRow {
  id: string; // Unique hash based on memoNo, dmyDate, and fileTitle
  isoDate: string; // YYYY-MM-DD (kept for sorting & standard representation)
  dmyDate: string; // DD-MM-YYYY (Date Month Year format)
  displayDate: string; // e.g. "30 October 2026"
  timestamp: number; // Unix timestamp for chronological sorting
  sanitizedFilename: string; // DD-MM-YYYY_<MemoNo>_<SanitizedTitle>.pdf
}

export interface ManifestEntry {
  id: string;
  memoNo: string;
  originalDate: string;
  isoDate: string;
  dmyDate: string; // DD-MM-YYYY
  displayDate: string; // e.g. "30 October 2026"
  subject: string;
  fileTitle: string;
  postbackTarget: string;
  tableIndex: number;
  pdfFilename: string;
  pdfPath: string;
  textPath: string | null;
  fileSizeBytes: number;
  sha256?: string;
  status: 'downloaded' | 'failed' | 'skipped';
  downloadTimestamp: string;
  isScanned: boolean;
  needsOcr: boolean;
  pageCount: number;
  charCount: number;
  error?: string;
}

export interface ExtractedTextRecord {
  id: string;
  memoNo: string;
  date: string; // DD-MM-YYYY (Date Month Year)
  isoDate: string; // YYYY-MM-DD
  displayDate: string; // e.g. "30 October 2026"
  subject: string;
  pdfPath: string;
  textPath: string;
  pageCount: number;
  charCount: number;
  isScanned: boolean;
  needsOcr: boolean;
  text: string;
  extractedAt: string;
}

export interface SyncStats {
  totalDiscovered: number;
  alreadyDownloaded: number;
  newlyDownloaded: number;
  failedDownloads: number;
  textExtracted: number;
  scannedFlagged: number;
  startTime: string;
  endTime: string;
  durationSeconds: number;
}

export interface SyncOptions {
  limit?: number;
  force?: boolean;
  dryRun?: boolean;
  headless?: boolean;
  delayMs?: number;
}

export interface SyncProgress {
  isSyncing: boolean;
  phase: 'idle' | 'scraping' | 'deduplicating' | 'downloading' | 'completed' | 'error';
  current: number;
  total: number;
  percent: number;
  currentItem?: string;
  statusText: string;
  lastSync?: SyncStats | null;
}

export type ProgressCallback = (progress: {
  phase: 'scraping' | 'deduplicating' | 'downloading' | 'completed' | 'error';
  current: number;
  total: number;
  percent: number;
  currentItem?: string;
  statusText: string;
}) => void;

export type ComparisonActionCategory =
  | 'Empanelment'
  | 'Renewal/Extension'
  | 'Nomenclature/Name Change'
  | 'De-empanelment/Suspension'
  | 'Rate/Package Revision'
  | 'Drug/Medicine Rule'
  | 'Reimbursement/Claim Rule'
  | 'General Circular';

export interface HcoDetailFact {
  hcoCode?: string;
  presentName: string;
  previousName?: string;
  addressDistrict?: string;
  categorySpecialty?: string;
  status: 'Empaneled' | 'Renewed' | 'De-empaneled' | 'Suspended' | 'Name Changed' | 'Unchanged' | 'Mentioned';
}

export interface MedicalScopeRulesFact {
  coveredTreatments: Array<{ name: string; type: 'Medicine' | 'Investigation' | 'Procedure' | 'Package' | 'Treatment' | 'Other'; code?: string }>;
  excludedTreatments: string[];
  ratesAndCaps: Array<{ item: string; amountOrLimit: string }>;
  deadlines: string[];
  priorOrders: string[];
  conditions: string[];
}

export interface ComparisonFactsRecord {
  id: string;
  memoNo: string;
  fileNo?: string;
  orderDate: string;
  displayDate: string;
  effectiveStartDate?: string;
  validityExpiryDate?: string;
  actionCategory: ComparisonActionCategory;
  hcoDetails: HcoDetailFact[];
  medicalScope: MedicalScopeRulesFact;
  isScanned: boolean;
  needsOcr: boolean;
  rawTextPreview?: string;
  extractedAt: string;
}

/**
 * Structured facts for prescription verification (NO prose summaries).
 */
export interface HospitalFact {
  name: string;
  status: 'Empaneled' | 'Renewed' | 'De-empaneled' | 'Suspended' | 'Mentioned';
  code?: string;
  category?: string;
}

export interface CoveredItemFact {
  name: string;
  type: 'Medicine' | 'Investigation' | 'Procedure' | 'Package' | 'Treatment' | 'Other';
  code?: string;
}

export interface RateLimitFact {
  item: string;
  amountOrLimit: string;
}

export interface PrescriptionComparisonFacts {
  id: string;
  memoNo: string;
  circularDate: string;
  displayDate: string;
  effectiveDates: string[];
  hospitals: HospitalFact[];
  coveredItems: CoveredItemFact[];
  ratesAndLimits: RateLimitFact[];
  conditionsAndExclusions: string[];
  matchingLines?: { lineNo: number; text: string }[];
}

export interface FactLookupMatch {
  circular: ManifestEntry;
  facts: PrescriptionComparisonFacts;
  matchedFields: string[];
  matchingLines: { lineNo: number; text: string }[];
}

export interface FactLookupResult {
  query: string;
  totalMatches: number;
  matches: FactLookupMatch[];
}
