export const maxBytes = 8 * 1024 * 1024;

export class ImageLimitError extends Error {}

export async function readImageBytes(response: Response): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.ok || !response.body) {
    if (response.body) await response.body.cancel().catch(() => undefined);
    throw new Error('Image unavailable');
  }
  if (Number(response.headers.get('content-length')) > maxBytes) {
    await response.body.cancel().catch(() => undefined);
    throw new ImageLimitError('Image too large');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new ImageLimitError('Image too large');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (chunks.length === 1 && chunks[0].buffer instanceof ArrayBuffer) return chunks[0] as Uint8Array<ArrayBuffer>;
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

export function encodeBytes(bytes: Uint8Array): string {
  const modern = bytes as Uint8Array & { toBase64?: () => string };
  if (modern.toBase64) return modern.toBase64();
  const parts = [];
  for (let i = 0; i < bytes.length; i += 8192) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  }
  return btoa(parts.join(''));
}

export function decodeBytes(data: string): Uint8Array<ArrayBuffer> {
  const modern = Uint8Array as typeof Uint8Array & { fromBase64?: (source: string) => Uint8Array<ArrayBuffer> };
  if (modern.fromBase64) return modern.fromBase64(data);
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

// Allow only formats and features for which one decoded bitmap represents the image.
export function staticImageType(bytes: Uint8Array): string | undefined {
  if (bytes.length < 24 || bytes.length > maxBytes) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const validArea = (width: number, height: number) => width > 0 && height > 0 && width * height <= 32_000_000;
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) {
    for (let offset = 2; offset + 8 < bytes.length;) {
      if (bytes[offset++] !== 255) return;
      while (bytes[offset] === 255) offset++;
      const marker = bytes[offset++];
      if (marker === 0xd9 || marker === 0xda || offset + 7 >= bytes.length) return;
      const size = view.getUint16(offset);
      if (size < 2 || offset + size > bytes.length) return;
      if ([0xc0, 0xc1, 0xc2].includes(marker) && size >= 8) {
        return validArea(view.getUint16(offset + 5), view.getUint16(offset + 3)) ? 'image/jpeg' : undefined;
      }
      offset += size;
    }
  } else if (view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a) {
    if (ascii(bytes, 12, 16) !== 'IHDR' || !validArea(view.getUint32(16), view.getUint32(20))) return;
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const length = view.getUint32(offset);
      if (offset + length + 12 > bytes.length) return;
      const chunk = ascii(bytes, offset + 4, offset + 8);
      if (chunk === 'acTL' || chunk === 'fcTL' || chunk === 'fdAT') return;
      if (chunk === 'IEND') return 'image/png';
      offset += length + 12;
    }
  } else if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') {
    let dimensionsValid = false;
    for (let offset = 12; offset + 12 <= bytes.length;) {
      const name = ascii(bytes, offset, offset + 4);
      const length = view.getUint32(offset + 4, true);
      const data = offset + 8;
      if (data + length > bytes.length || name === 'ANIM' || name === 'ANMF') return;
      if (name === 'VP8X' && (length < 10 || (bytes[data] & 2))) return;
      if (name === 'VP8 ' && length >= 10) {
        dimensionsValid = validArea(view.getUint16(data + 6, true) & 0x3fff, view.getUint16(data + 8, true) & 0x3fff);
      }
      if (name === 'VP8L' && length >= 5 && bytes[data] === 0x2f) {
        const dimensions = view.getUint32(data + 1, true);
        dimensionsValid = validArea((dimensions & 0x3fff) + 1, ((dimensions >> 14) & 0x3fff) + 1);
      }
      offset += 8 + length + (length % 2);
    }
    if (dimensionsValid) return 'image/webp';
  }
}
