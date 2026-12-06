export class SourceRevision {
  private generation = 0;
  private controller = new AbortController();
  source = '';

  replace(source: string, force = false): boolean {
    if (!force && source === this.source) return false;
    this.controller.abort();
    this.controller = new AbortController();
    this.source = source;
    this.generation++;
    return true;
  }

  attempt() {
    const generation = this.generation;
    return { signal: this.controller.signal, current: () => this.generation === generation };
  }
}
