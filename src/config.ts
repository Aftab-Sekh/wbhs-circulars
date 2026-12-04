import path from 'path';
import fs from 'fs';

export const CONFIG = {
  // URLs
  PORTAL_BASE_URL: 'https://healthscheme.wb.gov.in',
  HOME_PAGE_URL: 'https://healthscheme.wb.gov.in/First_page.aspx',
  CIRCULARS_PAGE_URL: 'https://healthscheme.wb.gov.in/Home/wbhs_view_circular_memoes.aspx',

  // Selectors
  TABLE_SELECTOR: '#ContentPlaceHolder1_gd1',
  CIRCULARS_LINK_SELECTOR: 'a[href="Home/wbhs_view_circular_memoes.aspx"]',

  // Directories & Output Paths
  BASE_DIR: process.cwd(),
  DOWNLOADS_DIR: path.resolve(process.cwd(), 'downloads'),
  TEXT_DIR: path.resolve(process.cwd(), 'downloads', 'text'),
  DATA_DIR: path.resolve(process.cwd(), 'data'),
  MANIFEST_FILE: path.resolve(process.cwd(), 'data', 'manifest.json'),
  EXTRACTED_TEXTS_FILE: path.resolve(process.cwd(), 'data', 'extracted_texts.json'),
  COMPARISON_FACTS_FILE: path.resolve(process.cwd(), 'data', 'comparison_facts.json'),

  // Networking & Retries
  USER_AGENT: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  DOWNLOAD_RATE_LIMIT_MS: Number(process.env.DOWNLOAD_RATE_LIMIT_MS) || 400,
  MAX_RETRIES: Number(process.env.MAX_RETRIES) || 3,
  BACKOFF_BASE_MS: Number(process.env.BACKOFF_BASE_MS) || 1500,
  NAVIGATION_TIMEOUT_MS: Number(process.env.NAVIGATION_TIMEOUT_MS) || 60000,
  DOWNLOAD_TIMEOUT_MS: Number(process.env.DOWNLOAD_TIMEOUT_MS) || 30000,

  // OCR threshold: if extracted characters are less than this, flag as scanned/image-only
  SCANNED_MIN_CHARS: 30,

  // Cron schedule: Every 6 hours ("0 */6 * * *")
  DEFAULT_CRON: process.env.SYNC_CRON || '0 */6 * * *'
};

/**
 * Determine the best available browser executable or channel.
 */
export function getBrowserOptions(headless: boolean = true) {
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

  let channel: 'chrome' | 'msedge' | undefined;
  if (fs.existsSync(chromePath)) {
    channel = 'chrome';
  } else if (fs.existsSync(edgePath)) {
    channel = 'msedge';
  }

  return {
    channel,
    headless,
    args: [
      '--ignore-certificate-errors',
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-blink-features=AutomationControlled'
    ]
  };
}
