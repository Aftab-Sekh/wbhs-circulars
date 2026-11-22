#!/usr/bin/env node
import { SyncEngine } from './sync.js';
import { WatcherService } from './watcher.js';
import { StorageService } from './storage.js';
import { WebServer } from './server.js';
import { FactChecker } from './fact-checker.js';
import { backfillAllComparisonFacts } from './comparison.js';
import { SyncOptions } from './types.js';
import { CONFIG } from './config.js';

function parseArgs(): {
  mode: 'sync' | 'watch' | 'stats' | 'web' | 'check' | 'extract-facts' | 'help';
  options: SyncOptions;
  cronExpr: string;
  port: number;
  query: string;
} {
  const args = process.argv.slice(2);
  let mode: 'sync' | 'watch' | 'stats' | 'web' | 'check' | 'extract-facts' | 'help' = 'sync';
  const options: SyncOptions = {};
  let cronExpr = CONFIG.DEFAULT_CRON;
  let port = Number(process.env.PORT) || 3000;
  let query = '';

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--extract-facts') {
      mode = 'extract-facts';
    } else if (arg === '--check' || arg === '-c' || arg === '--lookup') {
      mode = 'check';
      const queryParts: string[] = [];
      while (i + 1 < args.length && !args[i + 1].startsWith('--')) {
        queryParts.push(args[++i]);
      }
      query = queryParts.join(' ');
    } else if (arg === '--web' || (arg === '-w' && args.length === 1 && !args.includes('--watch'))) {
      mode = 'web';
    } else if (arg === '--web') {
      mode = 'web';
    } else if (arg === '--sync' || arg === '-s') {
      mode = 'sync';
    } else if (arg === '--watch') {
      mode = 'watch';
    } else if (arg === '--stats') {
      mode = 'stats';
    } else if (arg === '--help' || arg === '-h') {
      mode = 'help';
    } else if (arg === '--port' || arg === '-p') {
      const val = parseInt(args[++i], 10);
      if (!isNaN(val)) port = val;
    } else if (arg === '--force' || arg === '-f') {
      options.force = true;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--limit' || arg === '-l') {
      const val = parseInt(args[++i], 10);
      if (!isNaN(val)) options.limit = val;
    } else if (arg === '--cron') {
      cronExpr = args[++i];
    } else if (arg === '--headless') {
      const val = args[++i];
      options.headless = val !== 'false';
    } else if (arg === '--delay') {
      const val = parseInt(args[++i], 10);
      if (!isNaN(val)) options.delayMs = val;
    } else if (!arg.startsWith('-') && !query) {
      query = arg;
    }
  }

  // If invoked with "npm run web", tsx passes --web
  if (args.includes('--web')) {
    mode = 'web';
  }

  // Clean up quotes/backslashes from Windows shell escaping
  query = query.replace(/^["'\\]+|["'\\]+$/g, '').trim();

  return { mode, options, cronExpr, port, query };
}

function showHelp() {
  console.log(`
========================================================================
 WBHS Circulars & Memos PDF Scraper, Downloader & Searchable Indexer
========================================================================

Usage:
  npm run web                  Launch web reader app (http://localhost:3000)
  npm run check -- "<term>"    Prescription check: extract structured facts for hospital, memo, or drug/test
  npm run sync                 Run one-time sync (newest to oldest)
  npm run watch                Run continuous watcher (checks every 6 hours)
  npm run stats                Display summary of downloaded & indexed files

CLI Options:
  --check <query>, -c <query>  Lookup comparison facts across circulars (NO prose, purely structured)
  --lookup <query>             Alias for --check
  --web                        Start the web reader application
  --port <port>, -p <port>     Port for the web server (default: 3000)
  --sync, -s                   Execute a one-time synchronization
  --watch                      Start recurring 6-hour cron watcher
  --stats                      Display local manifest & index statistics
  --limit <n>, -l <n>          Process up to <n> new items (useful for testing)
  --force, -f                  Force re-download even if already in manifest
  --dry-run                    Scrape portal and list items without downloading
  --cron <expression>          Custom cron expression (default: "0 */6 * * *")
  --headless <true|false>      Toggle headless browser mode (default: true)
  --delay <ms>                 Polite delay between downloads in ms (default: 1200)
  --help, -h                   Show this help message

Examples:
  npm run check -- "Tata Medical"
  npm run check -- "98-F"
  npm run check -- "oncology"
  npm run web
  npx tsx src/index.ts --web --port 8080
  npx tsx src/index.ts --sync --limit 5
  npx tsx src/index.ts --watch --cron "0 */6 * * *"
========================================================================
`);
}

async function main() {
  const { mode, options, cronExpr, port, query } = parseArgs();

  if (mode === 'help') {
    showHelp();
    return;
  }

  if (mode === 'extract-facts') {
    await backfillAllComparisonFacts();
    return;
  }

  if (mode === 'check') {
    const checker = new FactChecker();
    const q = (query || '').trim();
    if (!q) {
      console.log('\n[FactChecker] Please specify a search term to check against circulars.');
      console.log('Examples:');
      console.log('  npm run check -- "Tata Medical"');
      console.log('  npm run check -- "98-F"');
      console.log('  npm run check -- "oncology"');
      console.log('  npm run check -- "dialysis"\n');
      return;
    }
    const result = checker.searchCirculars(q, 20);
    console.log(FactChecker.formatCliLookup(result));
    return;
  }

  if (mode === 'web') {
    const webServer = new WebServer();
    await webServer.start(port);

    const shutdown = async () => {
      console.log('\n[WebServer] Shutting down web reader server...');
      await webServer.stop();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    return;
  }

  if (mode === 'stats') {
    const storage = new StorageService();
    const stats = storage.getStats();
    console.log(`\n============================================================`);
    console.log(`               LOCAL STORAGE STATISTICS`);
    console.log(`============================================================`);
    console.log(`  Total Manifest Records:    ${stats.totalRecorded}`);
    console.log(`  Downloaded PDFs:           ${stats.downloadedCount}`);
    console.log(`  Searchable Digital PDFs:   ${stats.searchableCount}`);
    console.log(`  Scanned / Image PDFs (OCR):${stats.scannedCount}`);
    console.log(`  Failed Downloads:          ${stats.failedCount}`);
    console.log(`  Total Storage Consumed:    ${stats.totalStorageMB} MB`);
    console.log(`  Manifest File:             ${CONFIG.MANIFEST_FILE}`);
    console.log(`  Extracted Texts Index:     ${CONFIG.EXTRACTED_TEXTS_FILE}`);
    console.log(`  Downloads Directory:       ${CONFIG.DOWNLOADS_DIR}`);
    console.log(`============================================================\n`);
    return;
  }

  if (mode === 'watch') {
    const watcher = new WatcherService();
    await watcher.start(cronExpr, options);
    return;
  }

  // Default mode: sync
  const syncEngine = new SyncEngine();
  await syncEngine.runSync(options);
}

main().catch((err) => {
  console.error('[Fatal Error]', err);
  process.exit(1);
});
