import cron from 'node-cron';
import { CONFIG } from './config.js';
import { SyncEngine } from './sync.js';
import { SyncOptions } from './types.js';

export class WatcherService {
  private syncEngine: SyncEngine;
  private isRunning: boolean = false;
  private task: cron.ScheduledTask | null = null;

  constructor() {
    this.syncEngine = new SyncEngine();
  }

  /**
   * Start the continuous sync watcher.
   */
  public async start(schedule: string = CONFIG.DEFAULT_CRON, options: SyncOptions = {}): Promise<void> {
    if (!cron.validate(schedule)) {
      throw new Error(`Invalid cron expression: "${schedule}". Standard format is "0 */6 * * *" for every 6 hours.`);
    }

    console.log(`\n============================================================`);
    console.log(`[Watcher] WBHS Continuous PDF Watcher Started`);
    console.log(`[Watcher] Schedule: "${schedule}" (checks every 6 hours)`);
    console.log(`[Watcher] Press Ctrl+C to terminate the watcher.`);
    console.log(`============================================================\n`);

    // Perform an initial sync immediately on startup
    console.log(`[Watcher] Performing initial synchronization cycle...`);
    await this.runCycle(options);

    // Schedule the recurring job
    this.task = cron.schedule(schedule, async () => {
      console.log(`\n[Watcher] [${new Date().toISOString()}] Cron trigger fired. Checking for newly published PDFs...`);
      await this.runCycle(options);
    });

    // Graceful shutdown handling
    const shutdown = () => {
      console.log(`\n[Watcher] Received termination signal. Stopping watcher gracefully...`);
      if (this.task) {
        this.task.stop();
      }
      process.exit(0);
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  }

  /**
   * Execute a single sync cycle, preventing overlapping runs.
   */
  private async runCycle(options: SyncOptions): Promise<void> {
    if (this.isRunning) {
      console.warn(`[Watcher] Previous sync cycle is still running. Skipping this trigger.`);
      return;
    }

    this.isRunning = true;
    try {
      const stats = await this.syncEngine.runSync(options);
      if (stats.newlyDownloaded > 0) {
        console.log(`[Watcher] [NEW CONTENT DETECTED] Downloaded and indexed ${stats.newlyDownloaded} newly published circular(s)!`);
      } else {
        console.log(`[Watcher] [UP TO DATE] No new circulars found on portal. Local database is fully synchronized.`);
      }
    } catch (err: any) {
      console.error(`[Watcher] [ERROR] Sync cycle encountered an error:`, err.message || err);
    } finally {
      this.isRunning = false;
    }
  }
}
