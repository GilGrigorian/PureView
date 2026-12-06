import { maxBytes } from '../core/image-bytes.ts';
import type { Analysis, Audience, Category, Preset } from '../core/protection.ts';

export type ImageSource = { bytes: string | ArrayBuffer } | { url: string };
export type AnalysisResult = { outcome: 'ok'; analysis: Analysis } | { outcome: 'busy' | 'unsupported' | 'error' };
export type PageStatus = { analyzed: number; censored: number; pending: number; failures: number };
export const emptyPage: PageStatus = { analyzed: 0, censored: 0, pending: 0, failures: 0 };

export type ModestyCommand =
  | { action: 'preset'; value: Preset }
  | { action: 'audience'; value: Audience }
  | { action: 'category'; category: Category; value: boolean }
  | { action: 'sensitivity' | 'padding'; value: number }
  | { action: 'fullImage' | 'concealFailures' | 'strictCoverage' | 'fullOnUncertain'; value: boolean }
  | { action: 'reset' };

export function remoteImageUrl(value: unknown, frameUrl: string): value is string {
  if (typeof value !== 'string' || value.length > 8192) return false;
  try {
    const url = new URL(value);
    if (url.username || url.password || !['https:', 'http:'].includes(url.protocol)) return false;
    if (url.origin === new URL(frameUrl).origin) return true;
    // Third-party fallback is restricted to standard public HTTPS image origins.
    const host = url.hostname.replace(/\.$/, '');
    return url.protocol === 'https:' && !url.port && /[a-z]$/i.test(host)
      && host.includes('.') && !/\.(localhost|local|internal|test|invalid|lan|home|onion)$/i.test(host);
  } catch { return false; }
}

export function validSource(source: unknown, frameUrl: string, binary = false): source is ImageSource {
  if (!source || typeof source !== 'object') return false;
  if ('bytes' in source) {
    if (binary && source.bytes instanceof ArrayBuffer) return source.bytes.byteLength > 0 && source.bytes.byteLength <= maxBytes;
    return typeof source.bytes === 'string' && source.bytes.length > 0 && source.bytes.length <= Math.ceil(maxBytes / 3) * 4;
  }
  return 'url' in source && remoteImageUrl(source.url, frameUrl);
}

export function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z\d-]{1,64}$/i.test(value);
}
