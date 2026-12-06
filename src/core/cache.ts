export class LocalCache<T> {
  private readonly values = new Map<string, { value: T; expires: number }>();
  private readonly inflight = new Map<string, Promise<T>>();

  constructor(private readonly capacity: number, private readonly ttl: number, private readonly now = Date.now) {}

  get(key: string): T | undefined {
    const item = this.values.get(key);
    this.values.delete(key);
    if (item && item.expires > this.now()) {
      this.values.set(key, item);
      return item.value;
    }
  }

  set(key: string, value: T): void {
    this.values.delete(key);
    this.values.set(key, { value, expires: this.now() + this.ttl });
    if (this.values.size > this.capacity) {
      const oldest = this.values.keys().next();
      if (!oldest.done) this.values.delete(oldest.value);
    }
  }

  async getOrCompute(key: string, compute: () => Promise<T>): Promise<T> {
    const item = this.get(key);
    if (item !== undefined) return item;
    const existing = this.inflight.get(key);
    if (existing) return existing;
    const task = Promise.resolve().then(compute).then((value) => {
      this.set(key, value);
      return value;
    }).finally(() => this.inflight.delete(key));
    this.inflight.set(key, task);
    return task;
  }
}
