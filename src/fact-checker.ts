import fs from 'fs';
import path from 'path';
import { StorageService } from './storage.js';
import { FactExtractor } from './fact-extractor.js';
import {
  PrescriptionComparisonFacts,
  FactLookupResult,
  FactLookupMatch,
  ManifestEntry
} from './types.js';

export class FactChecker {
  private storage: StorageService;

  constructor(storage?: StorageService) {
    this.storage = storage || new StorageService();
  }

  /**
   * Search across all indexed circulars for a hospital name, memo number, drug, or test.
   * Returns compact comparison facts and exact matching text lines.
   */
  public searchCirculars(query: string, maxResults: number = 20): FactLookupResult {
    const q = (query || '').trim().toLowerCase();
    if (!q) {
      return { query, totalMatches: 0, matches: [] };
    }

    const manifestMap = this.storage.loadManifest();
    const extractedMap = this.storage.loadExtractedTexts();

    const matches: FactLookupMatch[] = [];

    // Search through all circulars (newest to oldest)
    const circulars = this.storage.getAllCircularsSorted();

    for (const circular of circulars) {
      const extractedRecord = extractedMap.get(circular.id);
      const rawText = extractedRecord?.text || '';
      const facts = FactExtractor.extractFacts(circular, rawText);

      const matchedFields: string[] = [];
      const matchingLines: { lineNo: number; text: string }[] = [];

      // 1. Check Memo Number
      if (circular.memoNo.toLowerCase().includes(q)) {
        matchedFields.push(`Memo Number: ${circular.memoNo}`);
      }

      // 2. Check Subject
      if (circular.subject.toLowerCase().includes(q)) {
        matchedFields.push(`Subject: ${circular.subject}`);
      }

      // 3. Check Hospital / HCO Names
      for (const h of facts.hospitals) {
        if (h.name.toLowerCase().includes(q) || (h.code && h.code.toLowerCase().includes(q))) {
          matchedFields.push(`Hospital: ${h.name} (${h.status})`);
        }
      }

      // 4. Check Covered Items (Medicines, Tests, Procedures)
      for (const c of facts.coveredItems) {
        if (c.name.toLowerCase().includes(q) || (c.code && c.code.toLowerCase().includes(q))) {
          matchedFields.push(`Covered ${c.type}: ${c.name}`);
        }
      }

      // 5. Check Rates & Limits
      for (const r of facts.ratesAndLimits) {
        if (r.item.toLowerCase().includes(q) || r.amountOrLimit.toLowerCase().includes(q)) {
          matchedFields.push(`Rate/Limit: ${r.item} (${r.amountOrLimit})`);
        }
      }

      // 6. Check Conditions & Exclusions
      for (const cond of facts.conditionsAndExclusions) {
        if (cond.toLowerCase().includes(q)) {
          matchedFields.push(`Condition/Exclusion: ${cond}`);
        }
      }

      // 7. Find Exact Matching Lines in raw document text
      if (rawText) {
        const lines = rawText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(q)) {
            matchingLines.push({
              lineNo: i + 1,
              text: lines[i]
            });
            if (matchingLines.length >= 6) break;
          }
        }
      }

      // If any field matched OR matching text lines found
      if (matchedFields.length > 0 || matchingLines.length > 0) {
        facts.matchingLines = matchingLines;
        matches.push({
          circular,
          facts,
          matchedFields,
          matchingLines
        });

        if (matches.length >= maxResults) break;
      }
    }

    return {
      query,
      totalMatches: matches.length,
      matches
    };
  }

  /**
   * Format comparison facts for CLI terminal output (compact, clean facts, NO prose).
   */
  public static formatCliLookup(result: FactLookupResult): string {
    const lines: string[] = [];
    lines.push(`================================================================================`);
    lines.push(` WBHS PRESCRIPTION CHECK & FACT COMPARISON: "${result.query}"`);
    lines.push(` Found ${result.totalMatches} matching circular(s) in local archive`);
    lines.push(`================================================================================`);

    if (result.matches.length === 0) {
      lines.push(`No circulars found matching "${result.query}".`);
      lines.push(`Try searching for a hospital name (e.g., 'Tata Medical', 'Neotia'),`);
      lines.push(`a memo number (e.g., '98-F', '96-F'), or clinical term (e.g., 'oncology', 'dialysis').`);
      lines.push(`================================================================================`);
      return lines.join('\n');
    }

    result.matches.forEach((m, idx) => {
      const f = m.facts;
      lines.push(`\n[${idx + 1}] MEMO: ${f.memoNo}  |  DATE: ${f.displayDate}  |  ID: ${f.id.substring(0, 8)}...`);
      lines.push(`    Subject: "${m.circular.subject}"`);
      lines.push(`    ----------------------------------------------------------------------------`);
      
      // Effective / Expiry Dates
      lines.push(`    📅 EFFECTIVE / EXPIRY DATES:`);
      f.effectiveDates.forEach(d => lines.push(`       • ${d}`));

      // Hospitals & Status
      lines.push(`    🏥 HOSPITALS & STATUS:`);
      f.hospitals.forEach(h => {
        const codeStr = h.code ? ` [Code: ${h.code}]` : '';
        const catStr = h.category ? ` (${h.category})` : '';
        lines.push(`       • ${h.name}${catStr}  -->  STATUS: [${h.status}]${codeStr}`);
      });

      // Covered Items
      lines.push(`    💊 COVERED MEDICINES / TESTS / PACKAGES:`);
      f.coveredItems.forEach(c => {
        const codeStr = c.code ? ` (Code: ${c.code})` : '';
        lines.push(`       • [${c.type}] ${c.name}${codeStr}`);
      });

      // Rates / Limits
      lines.push(`    💰 RATES & CEILING LIMITS:`);
      f.ratesAndLimits.forEach(r => {
        lines.push(`       • ${r.item}: ${r.amountOrLimit}`);
      });

      // Conditions & Exclusions
      lines.push(`    ⚠️ KEY CONDITIONS & EXCLUSIONS:`);
      f.conditionsAndExclusions.forEach(cond => {
        lines.push(`       • ${cond}`);
      });

      // Exact matching lines from document
      if (m.matchingLines.length > 0) {
        lines.push(`    🔍 EXACT MATCHING DOCUMENT LINES:`);
        m.matchingLines.slice(0, 4).forEach(ml => {
          lines.push(`       [Line ${ml.lineNo}] "${ml.text}"`);
        });
      }
      lines.push(`    ----------------------------------------------------------------------------`);
    });

    lines.push(`\n================================================================================`);
    lines.push(` Use these exact structured facts to verify hospital validity, rates & coverage.`);
    lines.push(`================================================================================\n`);

    return lines.join('\n');
  }
}
