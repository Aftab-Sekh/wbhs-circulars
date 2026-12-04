import http from 'http';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { URL } from 'url';
import { CONFIG } from './config.js';
import { StorageService } from './storage.js';
import { SyncEngine } from './sync.js';
import { OcrService } from './ocr.js';
import { FactExtractor } from './fact-extractor.js';
import { FactChecker } from './fact-checker.js';
import { ComparisonExtractor } from './comparison.js';
import { HealthDoctor } from './doctor.js';
import { SyncProgress, SyncStats } from './types.js';

export class WebServer {
  private server: http.Server | null = null;
  private storage: StorageService;
  private syncEngine: SyncEngine;
  private ocrService: OcrService;
  private currentProgress: SyncProgress = {
    isSyncing: false,
    phase: 'idle',
    current: 0,
    total: 0,
    percent: 0,
    statusText: 'Ready',
    lastSync: null
  };

  constructor() {
    this.storage = new StorageService();
    this.syncEngine = new SyncEngine(this.storage);
    this.ocrService = new OcrService(this.storage);
  }

  /**
   * Start the HTTP server.
   */
  public start(port: number = 3000): Promise<number> {
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => {
        this.handleRequest(req, res).catch((err) => {
          console.error('[WebServer] Unhandled request error:', err);
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Internal Server Error' }));
          }
        });
      });

      this.server.on('error', (err: any) => {
        if (err.code === 'EADDRINUSE') {
          console.warn(`[WebServer] Port ${port} is in use. Trying port ${port + 1}...`);
          this.start(port + 1).then(resolve, reject);
        } else {
          reject(err);
        }
      });

      this.server.listen(port, '0.0.0.0', () => {
        const actualPort = (this.server?.address() as any)?.port || port;
        const nets = os.networkInterfaces();
        const ips: string[] = [];
        for (const name of Object.keys(nets)) {
          for (const net of nets[name] || []) {
            if (net.family === 'IPv4' && !net.internal) {
              ips.push(net.address);
            }
          }
        }

        console.log(`\n============================================================`);
        console.log(`[WebServer] WBHS PDF Reader Web App is running!`);
        console.log(`[WebServer] Access locally: http://localhost:${actualPort}`);
        if (ips.length > 0) {
          console.log(`[WebServer] Access on phone (same Wi-Fi): http://${ips[0]}:${actualPort}`);
        }
        console.log(`[WebServer] Reading PDFs inline - no disk saving on client.`);
        console.log(`============================================================\n`);
        resolve(actualPort);
      });
    });
  }

  /**
   * Stop the server.
   */
  public stop(): Promise<void> {
    return new Promise((resolve) => {
      if (this.server) {
        this.server.close(() => resolve());
      } else {
        resolve();
      }
    });
  }

  /**
   * Router for HTTP requests.
   */
  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;
    const method = req.method?.toUpperCase() || 'GET';

    // CORS and Security Headers
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    // 1. Root: Serve the Web App Reader UI
    if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      const htmlPath = path.resolve(CONFIG.BASE_DIR, 'public', 'index.html');
      if (fs.existsSync(htmlPath)) {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache'
        });
        fs.createReadStream(htmlPath).pipe(res);
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Web App UI not found. Please verify public/index.html exists.');
      }
      return;
    }

    // 1b. Static frontend assets under public/ (e.g., /vendor/pdfjs/*.mjs)
    if (method === 'GET' && pathname.startsWith('/vendor/')) {
      const publicRoot = path.resolve(CONFIG.BASE_DIR, 'public');
      const requestedPath = path.resolve(publicRoot, '.' + pathname);
      if (requestedPath.startsWith(publicRoot) && fs.existsSync(requestedPath) && fs.statSync(requestedPath).isFile()) {
        const ext = path.extname(requestedPath).toLowerCase();
        const mimeTypes: Record<string, string> = {
          '.mjs': 'application/javascript; charset=utf-8',
          '.js': 'application/javascript; charset=utf-8',
          '.css': 'text/css; charset=utf-8',
          '.json': 'application/json; charset=utf-8',
          '.svg': 'image/svg+xml',
          '.png': 'image/png'
        };
        res.writeHead(200, {
          'Content-Type': mimeTypes[ext] || 'application/octet-stream',
          'Cache-Control': 'public, max-age=86400'
        });
        fs.createReadStream(requestedPath).pipe(res);
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Static asset not found.');
      }
      return;
    }

    // 2. API: Get all circulars list (sorted newest to oldest)
    if (method === 'GET' && pathname === '/api/circulars') {
      const q = (parsedUrl.searchParams.get('q') || '').toLowerCase().trim();
      let circulars = this.storage.getAllCircularsSorted();

      if (q) {
        circulars = circulars.filter((c) =>
          c.memoNo.toLowerCase().includes(q) ||
          c.subject.toLowerCase().includes(q) ||
          (c.dmyDate && c.dmyDate.toLowerCase().includes(q)) ||
          (c.displayDate && c.displayDate.toLowerCase().includes(q)) ||
          c.isoDate.includes(q) ||
          c.originalDate.includes(q)
        );
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(circulars));
      return;
    }

    // 3. API: Get circular detail + extracted text
    if (method === 'GET' && pathname.startsWith('/api/circulars/')) {
      const id = pathname.replace('/api/circulars/', '');
      const circular = this.storage.getCircularById(id);
      if (!circular) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Circular not found' }));
        return;
      }
      const textRecord = this.storage.getExtractedTextById(id);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ...circular, extractedText: textRecord?.text || null }));
      return;
    }

    // 4. API: Stream PDF inline for zero-download reading in browser
    if (method === 'GET' && pathname.startsWith('/api/pdf/')) {
      const id = pathname.replace('/api/pdf/', '');
      const circular = this.storage.getCircularById(id);
      const filePath = this.storage.getPdfFilePath(id);

      if (!circular || !filePath) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('PDF file not found on server.');
        return;
      }

      const stat = fs.statSync(filePath);
      const fileSize = stat.size;
      const range = req.headers.range;

      // Ensure inline disposition so browsers render the PDF inside the page
      const inlineFilename = circular.pdfFilename || 'document.pdf';
      const safeFilename = inlineFilename.replace(/"/g, '');

      if (range) {
        // Handle Range requests for instant page-by-page streaming
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        const chunkSize = end - start + 1;

        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunkSize,
          'Content-Type': 'application/pdf',
          'Content-Disposition': `inline; filename="${safeFilename}"`,
          'Cache-Control': 'public, max-age=86400'
        });

        const stream = fs.createReadStream(filePath, { start, end });
        stream.pipe(res);
      } else {
        res.writeHead(200, {
          'Content-Length': fileSize,
          'Content-Type': 'application/pdf',
          'Content-Disposition': `inline; filename="${safeFilename}"`,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'public, max-age=86400'
        });

        const stream = fs.createReadStream(filePath);
        stream.pipe(res);
      }
      return;
    }

    // 5. API: Get raw extracted text for a circular
    if (method === 'GET' && pathname.startsWith('/api/text/')) {
      const id = pathname.replace('/api/text/', '');
      const textRecord = this.storage.getExtractedTextById(id);
      if (!textRecord) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Text record not found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(textRecord));
      return;
    }

    // 5b. API: Get structured comparison facts for prescription checking
    if (method === 'GET' && pathname.startsWith('/api/facts/')) {
      const id = pathname.replace('/api/facts/', '');
      const circular = this.storage.getCircularById(id);
      if (!circular) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Circular not found' }));
        return;
      }
      const textRecord = this.storage.getExtractedTextById(id);
      const facts = FactExtractor.extractFacts(circular, textRecord?.text || '');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(facts));
      return;
    }

    // 5c. API: Cross-circular fact lookup (hospital, memo no, drug, test)
    if (method === 'GET' && pathname === '/api/lookup') {
      const q = (parsedUrl.searchParams.get('q') || '').trim();
      const limit = parseInt(parsedUrl.searchParams.get('limit') || '25', 10);
      const checker = new FactChecker(this.storage);
      const results = checker.searchCirculars(q, limit);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(results));
      return;
    }

    // 5d. API: Structured comparison facts (all or filtered by HCO name, code, memo no, keyword)
    if (method === 'GET' && pathname === '/api/comparison-facts') {
      const q = (parsedUrl.searchParams.get('q') || '').trim();
      const limit = parseInt(parsedUrl.searchParams.get('limit') || '500', 10);
      const facts = this.storage.searchComparisonFacts(q, limit);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(facts));
      return;
    }

    // 5e. API: Get structured comparison facts for a single circular
    if (method === 'GET' && pathname.startsWith('/api/comparison-facts/')) {
      const id = pathname.replace('/api/comparison-facts/', '');
      let facts = this.storage.getComparisonFactsById(id);
      if (!facts) {
        const circular = this.storage.getCircularById(id);
        if (!circular) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Circular not found' }));
          return;
        }
        const textRecord = this.storage.getExtractedTextById(id);
        facts = ComparisonExtractor.extract(circular, textRecord?.text || '');
        this.storage.setComparisonFacts(facts);
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(facts));
      return;
    }

    // 6. API: Trigger on-demand sync from web UI
    if (method === 'POST' && pathname === '/api/sync') {
      if (this.currentProgress.isSyncing) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'A synchronization is already in progress.' }));
        return;
      }

      this.currentProgress = {
        isSyncing: true,
        phase: 'scraping',
        current: 0,
        total: 0,
        percent: 0,
        statusText: 'Starting sync...',
        lastSync: this.currentProgress.lastSync
      };

      res.writeHead(202, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Sync process initiated successfully.' }));

      // Execute sync asynchronously with real-time progress updates
      (async () => {
        try {
          console.log('[WebServer] Web-initiated sync triggered...');
          const stats = await this.syncEngine.runSync({}, (p) => {
            this.currentProgress.phase = p.phase;
            this.currentProgress.current = p.current;
            this.currentProgress.total = p.total;
            this.currentProgress.percent = p.percent;
            this.currentProgress.currentItem = p.currentItem;
            this.currentProgress.statusText = p.statusText;
          });
          this.currentProgress.lastSync = stats;
          this.currentProgress.phase = 'completed';
          this.currentProgress.percent = 100;
          this.currentProgress.statusText = `Sync complete: ${stats.newlyDownloaded} new, ${stats.alreadyDownloaded} cached.`;
          console.log('[WebServer] Web-initiated sync completed successfully.');
        } catch (err: any) {
          console.error('[WebServer] Sync error:', err);
          this.currentProgress.phase = 'error';
          this.currentProgress.percent = 0;
          this.currentProgress.statusText = `Error: ${err.message || 'Sync failed'}`;
        } finally {
          this.storage.invalidateCache();
          this.currentProgress.isSyncing = false;
        }
      })();
      return;
    }

    // 7. API: Get sync progress & status
    if (method === 'GET' && pathname === '/api/sync-status') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(this.currentProgress));
      return;
    }

    // 8. API: Get overall storage stats
    if (method === 'GET' && pathname === '/api/stats') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(this.storage.getStats()));
      return;
    }

    // 9. API: Network info for mobile access
    if (method === 'GET' && pathname === '/api/network') {
      const actualPort = (this.server?.address() as any)?.port || 3000;
      const nets = os.networkInterfaces();
      const ips: string[] = [];
      for (const name of Object.keys(nets)) {
        for (const net of nets[name] || []) {
          if (net.family === 'IPv4' && !net.internal) {
            ips.push(net.address);
          }
        }
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        port: actualPort,
        localIps: ips,
        primaryIp: ips[0] || '127.0.0.1',
        mobileUrl: `http://${ips[0] || 'localhost'}:${actualPort}`
      }));
      return;
    }

    // 10. API: Perform on-demand OCR for a circular
    if (method === 'POST' && pathname.startsWith('/api/ocr/')) {
      const id = pathname.replace('/api/ocr/', '');
      const circular = this.storage.getCircularById(id);
      if (!circular) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Circular not found' }));
        return;
      }

      const fullPdfPath = this.storage.getPdfFilePath(id);
      if (!fullPdfPath) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'PDF file not found on disk' }));
        return;
      }

      try {
        console.log(`[WebServer] Running OCR on-demand for ${circular.memoNo}...`);
        const result = await this.ocrService.performOcrOnPdf(circular, fullPdfPath);
        if (result.success) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, text: result.text, memoNo: circular.memoNo }));
        } else {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: result.error || 'OCR failed' }));
        }
      } catch (err: any) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    // 12. API: System Doctor Diagnostics
    if (method === 'GET' && pathname === '/api/doctor') {
      try {
        const doctor = new HealthDoctor(this.storage);
        const report = await doctor.diagnose(false);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(report));
      } catch (err: any) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    // 13. API: System Doctor Auto-Fix
    if (method === 'POST' && pathname === '/api/doctor/fix') {
      try {
        const doctor = new HealthDoctor(this.storage);
        const report = await doctor.diagnose(true);
        this.storage.invalidateCache();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(report));
      } catch (err: any) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    // 404 for unknown endpoints
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not Found' }));
  }
}
