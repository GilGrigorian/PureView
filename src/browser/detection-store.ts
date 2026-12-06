import { allBodyBits, labels, limbCategories, type Analysis, type PartLevel, type Parts } from '../core/protection.ts';

declare const __PUREVIEW_CACHE_VERSION__: string;

const ttl = 3 * 24 * 60 * 60_000;
const capacity = 384;
const maxPayload = 48 * 1024;
const bodyLabels = new Set<string>(labels);
const partLabels = new Set<string>(['hair', ...limbCategories]);

export type DetectionRecord = { analysis: Analysis; parts?: Parts };
type Stored = { key: string; payload: string; expires: number; lastUsed: number };

function request<T>(operation: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result);
    operation.onerror = () => reject(operation.error);
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => reject(tx.error);
  });
  // A failed request can reject before its transaction abort callback runs.
  void done.catch(() => undefined);
  return done;
}

function validRect(rect: { x?: unknown; y?: unknown; width?: unknown; height?: unknown }): boolean {
  return [rect.x, rect.y, rect.width, rect.height].every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1)
    && Number(rect.width) > 0 && Number(rect.height) > 0;
}

function validScore(score: number) { return Number.isFinite(score) && score >= 0 && score <= 1; }

export function readDetectionRecord(payload: string): DetectionRecord | undefined {
  try {
    const { analysis, parts } = JSON.parse(payload) as DetectionRecord;
    if (!analysis || analysis.parts || !Number.isInteger(analysis.width) || !Number.isInteger(analysis.height)
      || analysis.width <= 0 || analysis.height <= 0 || analysis.width * analysis.height > 32_000_000) return;
    if (!Array.isArray(analysis.detections) || !analysis.detections.every((item) => validRect(item) && validScore(item.score) && bodyLabels.has(item.label))) return;
    if (parts && (parts.transient || ![1, 2, 3].includes(parts.level) || !Array.isArray(parts.regions)
      || !parts.regions.every((item) => validRect(item) && validScore(item.score) && partLabels.has(item.category))
      || (parts.uncertainFrom !== undefined && ![1, 2, 3].includes(parts.uncertainFrom))
      || (parts.level === 3 && (!Array.isArray(parts.coverage) || !parts.coverage.every((item) => validRect(item)
        && Number.isInteger(item.candidates) && item.candidates > 0 && item.candidates <= allBodyBits && typeof item.person === 'boolean'))))) return;
    return { analysis, parts };
  } catch { return; }
}

export function coversLevel(record: DetectionRecord | undefined, level: PartLevel): boolean {
  return !!record && (!level || (record.parts?.level ?? 0) >= level);
}

export class DetectionStore {
  private readonly key: Promise<CryptoKey>;

  constructor(private readonly db: IDBDatabase, salt: Uint8Array<ArrayBuffer>) {
    this.key = crypto.subtle.importKey('raw', salt, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  }

  static async open(): Promise<DetectionStore> {
    const opening = indexedDB.open('pureview-detections', 1);
    opening.onupgradeneeded = () => {
      const db = opening.result;
      db.createObjectStore('config');
      const results = db.createObjectStore('results', { keyPath: 'key' });
      results.createIndex('lru', 'lastUsed');
      results.createIndex('expiry', 'expires');
    };
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      let blocked = false;
      opening.onblocked = () => { blocked = true; reject(new Error('Detection cache is blocked')); };
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => { if (blocked) opening.result.close(); else resolve(opening.result); };
    });
    db.onversionchange = () => db.close();
    const tx = db.transaction(['config', 'results'], 'readwrite');
    const done = transactionDone(tx);
    const config = tx.objectStore('config');
    const results = tx.objectStore('results');
    let saved = await request(config.get('current')) as { version: string; salt: Uint8Array<ArrayBuffer> } | undefined;
    if (saved?.version !== __PUREVIEW_CACHE_VERSION__ || !(saved.salt instanceof Uint8Array) || saved.salt.length !== 32) {
      saved = { version: __PUREVIEW_CACHE_VERSION__, salt: crypto.getRandomValues(new Uint8Array(32)) };
      config.put(saved, 'current');
      results.clear();
    } else {
      const cursor = results.index('expiry').openCursor(IDBKeyRange.upperBound(Date.now()));
      cursor.onsuccess = () => { if (cursor.result) { cursor.result.delete(); cursor.result.continue(); } };
    }
    await done;
    return new DetectionStore(db, saved.salt);
  }

  async fingerprint(bytes: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> {
    return crypto.subtle.sign('HMAC', await this.key, bytes);
  }

  async get(key: string): Promise<DetectionRecord | undefined> {
    const tx = this.db.transaction('results', 'readwrite');
    const done = transactionDone(tx);
    const store = tx.objectStore('results');
    const entry = await request(store.get(key)) as Stored | undefined;
    let result: DetectionRecord | undefined;
    if (entry) {
      const now = Date.now();
      if (entry.expires > now) result = readDetectionRecord(entry.payload);
      if (!result) store.delete(key);
      else if (now - entry.lastUsed > 30 * 60_000) store.put({ ...entry, lastUsed: now });
    }
    await done;
    return result;
  }

  async set(key: string, result: DetectionRecord): Promise<void> {
    const payload = JSON.stringify(result);
    if (payload.length > maxPayload) return;
    const now = Date.now();
    const tx = this.db.transaction('results', 'readwrite');
    const done = transactionDone(tx);
    const store = tx.objectStore('results');
    store.put({ key, payload, expires: now + ttl, lastUsed: now } satisfies Stored);
    const count = await request(store.count());
    let excess = count - capacity;
    if (excess > 0) {
      const cursor = store.index('lru').openCursor();
      cursor.onsuccess = () => {
        if (!cursor.result || excess <= 0) return;
        cursor.result.delete();
        excess--;
        cursor.result.continue();
      };
    }
    await done;
  }
}
