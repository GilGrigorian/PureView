type Job = { priority: number; start: () => Promise<void> };

export class QueueFullError extends Error {}

export class WorkQueue {
  private readonly waiting = new Map<string, Job>();
  private running = 0;

  constructor(private readonly concurrency: number, private readonly capacity: number) {}

  submit<T>(id: string, priority: number, signal: AbortSignal, work: () => Promise<T>): Promise<T> {
    if (signal.aborted) return Promise.reject(signal.reason);
    if (this.waiting.size >= this.capacity) return Promise.reject(new QueueFullError('Queue full'));
    return new Promise((resolve, reject) => {
      const cancel = () => {
        this.waiting.delete(id);
        reject(signal.reason);
      };
      signal.addEventListener('abort', cancel, { once: true });
      this.waiting.set(id, {
        priority,
        start: async () => {
          try {
            if (signal.aborted) throw signal.reason;
            resolve(await work());
          } catch (error) { reject(error); }
          finally { signal.removeEventListener('abort', cancel); }
        },
      });
      this.drain();
    });
  }

  reprioritize(id: string, priority: number): void {
    const job = this.waiting.get(id);
    if (job) job.priority = priority;
  }

  private drain(): void {
    while (this.running < this.concurrency && this.waiting.size) {
      const next = [...this.waiting].reduce((best, job) => job[1].priority < best[1].priority ? job : best);
      this.waiting.delete(next[0]);
      this.running++;
      void next[1].start().finally(() => { this.running--; this.drain(); });
    }
  }
}
