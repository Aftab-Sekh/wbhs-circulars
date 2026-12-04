import crypto from 'crypto';
import * as cheerio from 'cheerio';
import { Page } from 'playwright';
import { CONFIG } from './config.js';
import { CircularItem, RawCircularRow } from './types.js';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const SHORT_MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12
};

export class ScraperService {
  private routedPages = new WeakSet<Page>();

  /**
   * Configure lightweight route blocking on the Playwright page so images,
   * media, and external fonts do not stall slow government portal loads.
   */
  private async configureFastNavigation(page: Page): Promise<void> {
    if (this.routedPages.has(page)) return;
    this.routedPages.add(page);
    await page.route('**/*', (route) => {
      const resourceType = route.request().resourceType();
      if (resourceType === 'image' || resourceType === 'media' || resourceType === 'font') {
        return route.abort();
      }
      return route.continue();
    });
  }

  /**
   * Navigate reliably to the circulars table with retries and direct-URL fallback.
   */
  private async navigateToCircularsTable(page: Page): Promise<void> {
    await this.configureFastNavigation(page);

    const maxAttempts = CONFIG.MAX_RETRIES || 3;
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        if (attempt === 1) {
          console.log(`[Scraper] Initializing portal session at ${CONFIG.HOME_PAGE_URL}...`);
          try {
            await page.goto(CONFIG.HOME_PAGE_URL, {
              waitUntil: 'domcontentloaded',
              timeout: CONFIG.NAVIGATION_TIMEOUT_MS
            });

            console.log(`[Scraper] Navigating to circulars page: ${CONFIG.CIRCULARS_PAGE_URL}...`);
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
          } catch (homeErr: any) {
            console.warn(`[Scraper] Home navigation warning (${homeErr.message}). Falling back to direct circulars URL...`);
            await page.goto(CONFIG.CIRCULARS_PAGE_URL, {
              waitUntil: 'domcontentloaded',
              timeout: CONFIG.NAVIGATION_TIMEOUT_MS
            });
          }
        } else {
          console.log(`[Scraper] Retry attempt ${attempt}/${maxAttempts}: Navigating directly to ${CONFIG.CIRCULARS_PAGE_URL}...`);
          await page.goto(CONFIG.CIRCULARS_PAGE_URL, {
            waitUntil: 'domcontentloaded',
            timeout: CONFIG.NAVIGATION_TIMEOUT_MS
          });
        }

        console.log(`[Scraper] Waiting for circulars GridView table (${CONFIG.TABLE_SELECTOR})...`);
        await page.waitForSelector(CONFIG.TABLE_SELECTOR, { timeout: CONFIG.NAVIGATION_TIMEOUT_MS });
        return;
      } catch (err: any) {
        lastError = err;
        console.warn(`[Scraper] Navigation attempt ${attempt}/${maxAttempts} failed: ${err.message}`);
        if (attempt < maxAttempts) {
          const backoffMs = CONFIG.BACKOFF_BASE_MS * Math.pow(2, attempt - 1);
          await new Promise((resolve) => setTimeout(resolve, backoffMs));
        }
      }
    }

    throw lastError || new Error('Failed to load WBHS circulars table');
  }

  /**
   * Navigates through the ASP.NET portal session and scrapes all circulars
   * across all GridView pages (if paginated).
   */
  public async scrapeCirculars(page: Page): Promise<CircularItem[]> {
    await this.navigateToCircularsTable(page);

    const allRawRows: RawCircularRow[] = [];
    const visitedPages = new Set<string>(['1']);
    const maxPages = 25;

    for (let pageStep = 0; pageStep < maxPages; pageStep++) {
      const html = await page.content();
      console.log(`[Scraper] Table loaded (page ${pageStep + 1}). Parsing table rows with Cheerio...`);

      const pageRows = this.parseTableHtml(html, allRawRows.length);
      allRawRows.push(...pageRows);

      // Check if ASP.NET GridView has additional pagination pages
      const nextPagerTarget = this.findNextPagerTarget(html, visitedPages);
      if (!nextPagerTarget) {
        break;
      }

      visitedPages.add(nextPagerTarget.label);
      console.log(`[Scraper] Pagination detected -> navigating to page "${nextPagerTarget.label}" (${nextPagerTarget.target})...`);

      const pagerLink = page.locator(`a[href*="${nextPagerTarget.target}"]`).first();
      if (await pagerLink.count() === 0) break;

      await Promise.all([
        page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: CONFIG.NAVIGATION_TIMEOUT_MS }).catch(() => null),
        pagerLink.click()
      ]);
      await page.waitForSelector(CONFIG.TABLE_SELECTOR, { timeout: CONFIG.NAVIGATION_TIMEOUT_MS });
    }

    console.log(`[Scraper] Discovered ${allRawRows.length} total circulars from page.`);

    const seenIds = new Map<string, number>();
    const items = allRawRows.map(row => this.enrichCircular(row, seenIds));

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
   * Detect unvisited ASP.NET GridView pager links (e.g., __doPostBack(..., 'Page$2')).
   */
  private findNextPagerTarget(html: string, visitedPages: Set<string>): { label: string; target: string } | null {
    const $ = cheerio.load(html);
    const table = $(CONFIG.TABLE_SELECTOR);
    if (!table.length) return null;

    let found: { label: string; target: string } | null = null;
    table.find('a[href*="Page$"]').each((_, el) => {
      if (found) return;
      const href = $(el).attr('href') || '';
      const label = $(el).text().trim();
      const match = href.match(/Page\$(\d+)/);
      const pageNum = match ? match[1] : label;
      if (pageNum && !visitedPages.has(pageNum)) {
        found = { label: pageNum, target: `Page$${pageNum}` };
      }
    });

    return found;
  }

  /**
   * Parse GridView table markup using Cheerio for robust static extraction.
   */
  public parseTableHtml(html: string, indexOffset: number = 0): RawCircularRow[] {
    const $ = cheerio.load(html);
    const rows: RawCircularRow[] = [];

    // The GridView table has id="ContentPlaceHolder1_gd1"
    const table = $(CONFIG.TABLE_SELECTOR);
    if (!table.length) {
      console.warn(`[Scraper] Warning: GridView table ${CONFIG.TABLE_SELECTOR} not found in HTML.`);
      return rows;
    }

    // Iterate through each tr (skipping header and pager rows)
    table.find('tr').each((_, el) => {
      const tr = $(el);
      if (tr.find('th').length > 0) return;

      // Skip GridView pager rows
      if (tr.find('table').length > 0 || tr.find('a[href*="Page$"]').length > 0) return;

      const cells = tr.find('td');
      if (cells.length < 4) return;

      const tableIndex = indexOffset + rows.length;

      const memoSpan = tr.find(`[id*="lb_ttl_"]`);
      const dateSpan = tr.find(`[id*="lb_ttl1_"]`);
      const descSpan = tr.find(`[id*="lbl_desc_"]`);
      const link = tr.find(`a[id*="down_"]`);

      const memoNo = (memoSpan.length ? memoSpan.text() : cells.eq(0).text()).trim();
      const rawDate = (dateSpan.length ? dateSpan.text() : cells.eq(1).text()).trim();
      const subject = (descSpan.length ? descSpan.text() : cells.eq(2).text()).trim();
      const fileTitle = (link.attr('title') || `${memoNo}.pdf`).trim();
      const href = link.attr('href') || '';
      const elementId = link.attr('id') || `ContentPlaceHolder1_gd1_down_${rows.length}`;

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
   * Parse date strings in DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, YYYY-MM-DD,
   * or "DD MMM YYYY" formats into normalized fields.
   */
  public parseDate(rawDate: string): {
    dmyDate: string;
    displayDate: string;
    isoDate: string;
    timestamp: number;
  } {
    const trimmed = (rawDate || '').replace(/\s+/g, ' ').trim();

    let day = 0;
    let month = 0;
    let year = 0;

    // 1. DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY (anywhere in string)
    let match = trimmed.match(/(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{4})/);
    if (match) {
      day = parseInt(match[1], 10);
      month = parseInt(match[2], 10);
      year = parseInt(match[3], 10);
    } else {
      // 2. YYYY-MM-DD or YYYY/MM/DD
      match = trimmed.match(/(\d{4})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{1,2})/);
      if (match) {
        year = parseInt(match[1], 10);
        month = parseInt(match[2], 10);
        day = parseInt(match[3], 10);
      } else {
        // 3. DD MMM YYYY or DD Month YYYY
        match = trimmed.match(/(\d{1,2})\s+([A-Za-z]{3,9})[,\s]+(\d{4})/);
        if (match) {
          day = parseInt(match[1], 10);
          month = SHORT_MONTH_MAP[match[2].toLowerCase()] || 0;
          year = parseInt(match[3], 10);
        }
      }
    }

    if (day >= 1 && day <= 31 && month >= 1 && month <= 12 && year >= 1990) {
      const yyyy = year.toString().padStart(4, '0');
      const mm = month.toString().padStart(2, '0');
      const dd = day.toString().padStart(2, '0');

      const dmyDate = `${dd}-${mm}-${yyyy}`;
      const monthName = MONTH_NAMES[month - 1] || mm;
      const displayDate = `${day} ${monthName} ${year}`;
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
    const cleanMemo = memoNo
      .replace(/[\/\\?%*:|"<>]+/g, '_')
      .replace(/\s+/g, '_')
      .replace(/^_+|_+$/g, '');

    const cleanSubject = subject
      .replace(/[\/\\?%*:|"<>]+/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '')
      .substring(0, 80);

    const baseName = `${dmyDate}_${cleanMemo || 'MEMO'}_${cleanSubject || 'CIRCULAR'}`;
    return `${baseName}.pdf`;
  }

  /**
   * Enriches a raw row with normalized date, collision-safe hash ID, and clean filename.
   */
  public enrichCircular(row: RawCircularRow, seenIds?: Map<string, number>): CircularItem {
    const { dmyDate, displayDate, isoDate, timestamp } = this.parseDate(row.rawDate);
    let sanitizedFilename = this.sanitizeFilename(dmyDate, row.memoNo, row.subject);

    // Primary deterministic ID preserves compatibility with existing indexed circulars
    let hash = crypto
      .createHash('md5')
      .update(`${row.memoNo}_${dmyDate}_${row.fileTitle}`)
      .digest('hex');

    if (seenIds) {
      const count = seenIds.get(hash) || 0;
      seenIds.set(hash, count + 1);
      if (count > 0) {
        // Distinct portal row shares memoNo + date + fileTitle: disambiguate cleanly
        hash = crypto
          .createHash('md5')
          .update(`${row.memoNo}_${dmyDate}_${row.fileTitle}_${row.subject}_${count}`)
          .digest('hex');
        sanitizedFilename = sanitizedFilename.replace(/\.pdf$/i, `_${count + 1}.pdf`);
      }
    }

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
