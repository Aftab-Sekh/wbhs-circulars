import fs from 'fs';
import path from 'path';
import pdf from 'pdf-parse';
import { CONFIG } from './config.js';
import { CircularItem, ExtractedTextRecord } from './types.js';

export interface ExtractedInformation {
  orderCategory: string;
  summary: string;
  keyDirectives: string[];
  guidelines: string[];
  dates: string[];
  beneficiaries: string[];
}

export function extractStructuredInformation(item: CircularItem, rawText: string): ExtractedInformation {
  const sub = item.subject || '';
  const subLower = sub.toLowerCase();

  let orderCategory = 'Administrative & Departmental Order';
  if (subLower.includes('empanelment') || subLower.includes('hco') || subLower.includes('hospital') || subLower.includes('diagnostic')) {
    orderCategory = 'Hospital Empanelment & Healthcare Organisation Order';
  } else if (subLower.includes('rate') || subLower.includes('package') || subLower.includes('surgical') || subLower.includes('medicine') || subLower.includes('oncology')) {
    orderCategory = 'Medical Treatment & Rate Revision Guideline';
  } else if (subLower.includes('extension') || subLower.includes('period') || subLower.includes('deadline')) {
    orderCategory = 'Deadline & Tenure Extension Directive';
  } else if (subLower.includes('guideline') || subLower.includes('procedure') || subLower.includes('claim') || subLower.includes('death')) {
    orderCategory = 'Claim Settlement & Operational Guidelines';
  } else if (subLower.includes('enrolment') || subLower.includes('swastha sathi') || subLower.includes('ayushman') || subLower.includes('card')) {
    orderCategory = 'Beneficiary Enrolment & Scheme Coverage Directive';
  }

  const cleanText = (rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const keyDirectives: string[] = [];
  const guidelines: string[] = [];
  const dates: string[] = [];
  const beneficiaries: string[] = [
    'West Bengal State Government Employees',
    'State Government Pensioners & Family Pensioners'
  ];

  if (subLower.includes('hco') || subLower.includes('hospital') || subLower.includes('empanelment')) {
    beneficiaries.push('Empaneled Hospitals & Diagnostic Centers (HCOs)');
  }

  if (cleanText.length > 50) {
    const sentences = cleanText.split(/(?<=[.?!])\s+/).filter((s) => s.length > 25);
    for (const s of sentences) {
      const sLower = s.toLowerCase();
      if (
        sLower.includes('ordered') ||
        sLower.includes('governor is pleased') ||
        sLower.includes('directed to') ||
        sLower.includes('hereby approved') ||
        sLower.includes('sanction is hereby') ||
        sLower.includes('notification')
      ) {
        if (keyDirectives.length < 5) keyDirectives.push(s.trim());
      } else if (
        sLower.includes('guideline') ||
        sLower.includes('procedure') ||
        sLower.includes('eligible') ||
        sLower.includes('condition') ||
        sLower.includes('shall be') ||
        sLower.includes('required to') ||
        sLower.includes('terms') ||
        sLower.includes('reimbursement')
      ) {
        if (guidelines.length < 5) guidelines.push(s.trim());
      }

      if (
        sLower.includes('w.e.f') ||
        sLower.includes('effect from') ||
        sLower.includes('valid up to') ||
        sLower.includes('extended till') ||
        sLower.includes('deadline')
      ) {
        if (dates.length < 3) dates.push(s.trim());
      }
    }
  }

  if (keyDirectives.length === 0) {
    keyDirectives.push(`Official directive issued regarding: "${sub}". All departments and scheme participants are instructed to act in accordance with this order.`);
  }

  if (guidelines.length === 0) {
    guidelines.push(`Adhere to standard West Bengal Health Scheme (WBHS) rules as governed by Medical Cell, Finance Department.`);
    if (subLower.includes('empanelment')) {
      guidelines.push(`Empaneled health care organisations (HCOs) must provide treatment and cashless/reimbursement facilities strictly under approved package rates.`);
    } else if (subLower.includes('deadline') || subLower.includes('extension')) {
      guidelines.push(`Eligible employees, pensioners, and beneficiaries must submit required documents/surrender cards before the revised deadline.`);
    } else {
      guidelines.push(`Applies to all eligible State Government employees, pensioners, and their recognized dependants.`);
    }
  }

  return {
    orderCategory,
    summary: sub,
    keyDirectives,
    guidelines,
    dates,
    beneficiaries
  };
}

export interface ParseResult {
  text: string;
  pageCount: number;
  charCount: number;
  isScanned: boolean;
  needsOcr: boolean;
  textPath: string;
}

export class PdfParserService {
  /**
   * Extracts text from a PDF file on disk, saves an individual .txt file,
   * and determines whether the document is scanned/needs OCR.
   */
  public async parsePdf(filePath: string, item: CircularItem): Promise<ParseResult> {
    const textFileName = item.sanitizedFilename.replace(/\.pdf$/i, '.txt');
    const textFilePath = path.resolve(CONFIG.TEXT_DIR, textFileName);
    const relativeTextPath = path.relative(CONFIG.BASE_DIR, textFilePath).replace(/\\/g, '/');

    try {
      const dataBuffer = fs.readFileSync(filePath);
      const parsed = await pdf(dataBuffer);

      const rawText = parsed.text || '';
      const trimmedText = rawText.trim();
      const pageCount = parsed.numpages || 1;
      const charCount = trimmedText.length;

      // Documents with little or no digital text are scanned/image-only documents
      const isScanned = charCount < CONFIG.SCANNED_MIN_CHARS;
      const needsOcr = isScanned;

      // Extract structured information (guidelines, orders, key points)
      const info = extractStructuredInformation(item, trimmedText);

      // Save formatted information & guidelines to individual .txt file
      const headerInfo = [
        `============================================================`,
        `GOVERNMENT OF WEST BENGAL - HEALTH SCHEME CIRCULAR SUMMARY`,
        `============================================================`,
        `MEMO NUMBER:       ${item.memoNo}`,
        `PUBLISHED DATE:    ${item.displayDate} (${item.dmyDate})`,
        `SUBJECT / TITLE:   ${item.subject}`,
        `ORDER CATEGORY:    ${info.orderCategory}`,
        `PAGES:             ${pageCount} page(s)`,
        `DOCUMENT TYPE:     ${isScanned ? 'SCANNED/IMAGE DOCUMENT' : 'SEARCHABLE DIGITAL DOCUMENT'}`,
        `============================================================`,
        ``,
        `[ KEY ORDERS & DIRECTIVES ]`,
        ...info.keyDirectives.map((d, i) => `  ${i + 1}. ${d}`),
        ``,
        `[ GUIDELINES & PROCEDURAL RULES ]`,
        ...info.guidelines.map((g, i) => `  - ${g}`),
        ``,
        `[ APPLICABILITY & BENEFICIARIES ]`,
        ...info.beneficiaries.map((b) => `  * ${b}`),
        ...(info.dates.length > 0 ? [``, `[ IMPORTANT DATES & DEADLINES ]`, ...info.dates.map((dt) => `  • ${dt}`)] : []),
        ``,
        `============================================================`,
        `FULL EXTRACTED TEXT CONTENT`,
        `============================================================`,
        ``,
        trimmedText.length > 0 ? trimmedText : `[NO DIGITAL TEXT FOUND - SCANNED/IMAGE DOCUMENT (View in PDF tab)]`
      ].join('\n');

      fs.writeFileSync(textFilePath, headerInfo, 'utf8');

      return {
        text: trimmedText,
        pageCount,
        charCount,
        isScanned,
        needsOcr,
        textPath: relativeTextPath
      };
    } catch (err: any) {
      console.warn(`[Parser] Warning: Failed to parse PDF text for ${item.memoNo} (${filePath}):`, err.message);

      // Create fallback text file noting the parsing error
      const errorContent = [
        `============================================================`,
        `Memo Number: ${item.memoNo}`,
        `Date:        ${item.displayDate} (${item.dmyDate})`,
        `Subject:     ${item.subject}`,
        `Parse Error: ${err.message}`,
        `============================================================`,
        `[Document could not be parsed with pdf-parse - Marked for OCR investigation]`
      ].join('\n');
      fs.writeFileSync(textFilePath, errorContent, 'utf8');

      return {
        text: '',
        pageCount: 1,
        charCount: 0,
        isScanned: true,
        needsOcr: true,
        textPath: relativeTextPath
      };
    }
  }

  /**
   * Helper to build a standardized ExtractedTextRecord.
   */
  public createRecord(
    item: CircularItem,
    pdfRelativePath: string,
    parseResult: ParseResult
  ): ExtractedTextRecord {
    return {
      id: item.id,
      memoNo: item.memoNo,
      date: item.dmyDate,
      isoDate: item.isoDate,
      displayDate: item.displayDate,
      subject: item.subject,
      pdfPath: pdfRelativePath,
      textPath: parseResult.textPath,
      pageCount: parseResult.pageCount,
      charCount: parseResult.charCount,
      isScanned: parseResult.isScanned,
      needsOcr: parseResult.needsOcr,
      text: parseResult.text,
      extractedAt: new Date().toISOString()
    };
  }
}
