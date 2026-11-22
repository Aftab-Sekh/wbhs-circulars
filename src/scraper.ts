import crypto from 'crypto';
import * as cheerio from 'cheerio';
import { Page } from 'playwright';
import { CONFIG } from './config.js';
import { CircularItem, RawCircularRow } from './types.js';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export class ScraperService {
  /**
   * Navigates through the ASP.NET portal session and scrapes all circulars from the GridView.
   */
  public async scrapeCirculars(page: Page): Promise<CircularItem[]> {
    console.log(`[Scraper] Initializing portal session at ${CONFIG.HOME_PAGE_URL}...`);

    await page.goto(CONFIG.HOME_PAGE_URL, {
      waitUntil: 'domcontentloaded',
      timeout: CONFIG.NAVIGATION_TIMEOUT_MS
    });

    console.log(`[Scraper] Navigating to circulars page: ${CONFIG.CIRCULARS_PAGE_URL}...`);
    // Click the navigation link or navigate directly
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

    console.log(`[Scraper] Waiting for circulars GridView table (${CONFIG.TABLE_SELECTOR})...`);
    await page.waitForSelector(CONFIG.TABLE_SELECTOR, { timeout: CONFIG.NAVIGATION_TIMEOUT_MS });

    const html = await page.content();
    console.log(`[Scraper] Table loaded. Parsing table rows with Cheerio...`);

    const rawRows = this.parseTableHtml(html);
    console.log(`[Scraper] Discovered ${rawRows.length} total circulars from page.`);

    const items = rawRows.map(row => this.enrichCircular(row));

    // Sort strictly from NEWEST to OLDEST based on published date (with table index as tie-breaker)
    items.sort((a, b) => {
      if (b.timestamp !== a.timestamp) {
        return b.timestamp - a.timestamp;
      }
      return a.tableIndex - b.tableIndex;
    });

    return items;
  }

  /**
   * Parse GridView table markup using Cheerio for robust static extraction.
   */
  public parseTableHtml(html: string): RawCircularRow[] {
    const $ = cheerio.load(html);
    const rows: RawCircularRow[] = [];

    // The GridView table has id="ContentPlaceHolder1_gd1"
    const table = $(CONFIG.TABLE_SELECTOR);
    if (!table.length) {
      console.warn(`[Scraper] Warning: GridView table ${CONFIG.TABLE_SELECTOR} not found in HTML.`);
      return rows;
    }

    // Iterate through each tr (skipping the th header row)
    table.find('tr').each((idx, el) => {
      const tr = $(el);
      // Skip the th header row
      if (tr.find('th').length > 0) return;

      const cells = tr.find('td');
      if (cells.length < 4) return;

      const tableIndex = rows.length;

      // Selectors based on live inspection:
      // lb_ttl_<index>: Circular / Memo No
      // lb_ttl1_<index>: Date (DD/MM/YYYY)
      // lbl_desc_<index>: Subject
      // down_<index>: Download link with title="filename.pdf"
      const memoSpan = tr.find(`[id*="lb_ttl_"]`);
      const dateSpan = tr.find(`[id*="lb_ttl1_"]`);
      const descSpan = tr.find(`[id*="lbl_desc_"]`);
      const link = tr.find(`a[id*="down_"]`);

      const memoNo = memoSpan.length ? memoSpan.text().trim() : cells.eq(0).text().trim();
      const rawDate = dateSpan.length ? dateSpan.text().trim() : cells.eq(1).text().trim();
      const subject = descSpan.length ? descSpan.text().trim() : cells.eq(2).text().trim();
      const fileTitle = link.attr('title') || `${memoNo}.pdf`;
      const href = link.attr('href') || '';
      const elementId = link.attr('id') || `ContentPlaceHolder1_gd1_down_${tableIndex}`;

      // Extract ASP.NET postback target from href: javascript:__doPostBack('TARGET','')
      const unescapedHref = href.replace(/&#39;/g, "'").replace(/&quot;/g, '"');
      const postbackMatch = unescapedHref.match(/__doPostBack\(['"]([^,'"]+)['"]/);
      const postbackTarget = postbackMatch ? postbackMatch[1] : '';

      if (memoNo || subject) {
        rows.push({
          memoNo,
          rawDate,
          subject,
          fileTitle,
          postbackTarget,
          elementId,
          tableIndex
        });
      }
    });

    return rows;
  }

  /**
   * Parse date strings in DD/MM/YYYY format to Date-Month-Year (DD-MM-YYYY),
   * readable display date ("30 October 2026"), ISO date, and epoch timestamp.
   */
  public parseDate(rawDate: string): {
    dmyDate: string;
    displayDate: string;
    isoDate: string;
    timestamp: number;
  } {
    const trimmed = rawDate.trim();
    // Matches DD/MM/YYYY or DD-MM-YYYY
    const match = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (match) {
      const day = parseInt(match[1], 10);
      const month = parseInt(match[2], 10);
      const year = parseInt(match[3], 10);

      const yyyy = year.toString().padStart(4, '0');
      const mm = month.toString().padStart(2, '0');
      const dd = day.toString().padStart(2, '0');

      // Date-Month-Year: DD-MM-YYYY
      const dmyDate = `${dd}-${mm}-${yyyy}`;
      // Readable Display Date: e.g. "30 October 2026"
      const monthName = MONTH_NAMES[month - 1] || mm;
      const displayDate = `${day} ${monthName} ${year}`;
      // ISO Date: YYYY-MM-DD
      const isoDate = `${yyyy}-${mm}-${dd}`;
      const timestamp = Date.UTC(year, month - 1, day);

      return { dmyDate, displayDate, isoDate, timestamp };
    }

    // Fallback if date is missing or unusual format
    console.warn(`[Scraper] Could not parse date format: "${rawDate}". Defaulting to 01-01-1970.`);
    return {
      dmyDate: '01-01-1970',
      displayDate: '1 January 1970',
      isoDate: '1970-01-01',
      timestamp: 0
    };
  }

  /**
   * Creates a clean, safe filename formatted with Date Month Year:
   * DD-MM-YYYY_<MemoNo>_<SanitizedTitle>.pdf
   */
  public sanitizeFilename(dmyDate: string, memoNo: string, subject: string): string {
    // Replace characters forbidden in Windows and Unix filesystems: / \ ? % * : | " < >
    const cleanMemo = memoNo
      .replace(/[\/\\?%*:|"<>]+/g, '_')
      .replace(/\s+/g, '_')
      .replace(/^_+|_+$/g, '');

    const cleanSubject = subject
      .replace(/[\/\\?%*:|"<>]+/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '')
      .substring(0, 80); // Truncate long titles to prevent MAX_PATH overflow

    const baseName = `${dmyDate}_${cleanMemo || 'MEMO'}_${cleanSubject || 'CIRCULAR'}`;
    return `${baseName}.pdf`;
  }

  /**
   * Enriches a raw row with normalized date, hash ID, and clean filename.
   */
  public enrichCircular(row: RawCircularRow): CircularItem {
    const { dmyDate, displayDate, isoDate, timestamp } = this.parseDate(row.rawDate);
    const sanitizedFilename = this.sanitizeFilename(dmyDate, row.memoNo, row.subject);

    // Deterministic ID based on memo number, date, and original file title
    const hash = crypto
      .createHash('md5')
      .update(`${row.memoNo}_${dmyDate}_${row.fileTitle}`)
      .digest('hex');

    return {
      ...row,
      id: hash,
      dmyDate,
      displayDate,
      isoDate,
      timestamp,
      sanitizedFilename
    };
  }
}
