// Bounded in-process async queue with concurrency cap, exponential-backoff retries,
// and explicit backpressure for non-critical work (Apps Script mirror sync, emails).
// NOTE: For durable cross-invocation delivery in production serverless bursts, replace
// with a managed queue (e.g. Upstash QStash / Cloud Tasks) once approved.

import { withRetry } from './retry.js';
import { logEvent, recordMetric } from './telemetry.js';

export interface QueueJob {
  id: string;
  kind: string;
  run: () => Promise<void>;
  maxRetries?: number;
}

export interface QueueOptions {
  maxQueueSize?: number;
  maxConcurrency?: number;
  onDrop?: (job: QueueJob, reason: string) => void;
}

export class BoundedBackgroundQueue {
  private readonly pending: QueueJob[] = [];
  private activeCount = 0;
  private readonly maxQueueSize: number;
  private readonly maxConcurrency: number;
  private readonly onDrop?: (job: QueueJob, reason: string) => void;
  private drainWaiters: Array<() => void> = [];

  public enqueued = 0;
  public completed = 0;
  public failed = 0;
  public dropped = 0;

  constructor(options: QueueOptions = {}) {
    this.maxQueueSize = Math.max(1, options.maxQueueSize ?? 200);
    this.maxConcurrency = Math.max(1, options.maxConcurrency ?? 4);
    this.onDrop = options.onDrop;
  }

  enqueue(job: QueueJob): { accepted: boolean; reason?: string } {
    if (this.pending.length >= this.maxQueueSize) {
      this.dropped++;
      recordMetric('queueDropped');
      const reason = 'QUEUE_FULL_BACKPRESSURE';
      logEvent('warn', 'background_queue_drop', { jobId: job.id, kind: job.kind, reason });
      this.onDrop?.(job, reason);
      return { accepted: false, reason };
    }

    this.pending.push(job);
    this.enqueued++;
    recordMetric('queueEnqueued');
    this.pump();
    return { accepted: true };
  }

  private pump(): void {
    while (this.activeCount < this.maxConcurrency && this.pending.length > 0) {
      const job = this.pending.shift();
      if (!job) break;
      this.activeCount++;
      void this.execute(job);
    }
    if (this.activeCount === 0 && this.pending.length === 0) {
      const waiters = this.drainWaiters.splice(0, this.drainWaiters.length);
      for (const resolve of waiters) resolve();
    }
  }

  private async execute(job: QueueJob): Promise<void> {
    try {
      await withRetry(() => job.run(), {
        maxRetries: job.maxRetries ?? 2,
        baseDelayMs: 150,
        maxDelayMs: 1500,
      });
      this.completed++;
      recordMetric('queueCompleted');
    } catch (err) {
      this.failed++;
      recordMetric('queueFailed');
      logEvent('error', 'background_queue_failed', {
        jobId: job.id,
        kind: job.kind,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      this.activeCount--;
      this.pump();
    }
  }

  async flush(): Promise<void> {
    if (this.activeCount === 0 && this.pending.length === 0) return;
    await new Promise<void>((resolve) => {
      this.drainWaiters.push(resolve);
    });
  }

  stats() {
    return {
      pending: this.pending.length,
      active: this.activeCount,
      maxQueueSize: this.maxQueueSize,
      maxConcurrency: this.maxConcurrency,
      enqueued: this.enqueued,
      completed: this.completed,
      failed: this.failed,
      dropped: this.dropped,
    };
  }
}

export const backgroundQueue = new BoundedBackgroundQueue({
  maxQueueSize: 200,
  maxConcurrency: 4,
});
