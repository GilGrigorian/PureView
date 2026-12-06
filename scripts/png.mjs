import { deflateSync } from 'node:zlib';

function chunk(name, bytes) {
  const result = Buffer.alloc(bytes.length + 12);
  result.writeUInt32BE(bytes.length);
  result.write(name, 4, 4, 'ascii');
  bytes.copy(result, 8);
  let crc = 0xffffffff;
  for (const byte of result.subarray(4, -4)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  result.writeUInt32BE((crc ^ 0xffffffff) >>> 0, result.length - 4);
  return result;
}

export function png(width, height, pixel) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const scanlines = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      scanlines.set(pixel(x, y), y * (width * 4 + 1) + 1 + x * 4);
    }
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(scanlines)), chunk('IEND', Buffer.alloc(0))]);
}

function segmentDistance(x, y, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

export function logo(size) {
  const edge = [[.5, .17], [.72, .25], [.72, .51], [.66, .65], [.5, .79], [.34, .65], [.28, .51], [.28, .25]];
  function sample(x, y) {
    if (Math.hypot(Math.max(Math.abs(x - .5) - .28, 0), Math.max(Math.abs(y - .5) - .28, 0)) > .22) return [0, 0, 0, 0];
    if (Math.min(...edge.map(([ax, ay], index) => segmentDistance(x, y, ax, ay, ...edge[(index + 1) % edge.length]))) < .019) {
      return [236, 220, 175, 255];
    }
    if (Math.min(segmentDistance(x, y, .402, .485, .473, .555), segmentDistance(x, y, .473, .555, .602, .407)) < .026) {
      return [251, 249, 230, 255];
    }
    return [Math.round(28 + y * 11), Math.round(73 + y * 14), Math.round(54 + y * 11), 255];
  }
  return png(size, size, (x, y) => {
    const colors = [];
    for (const dy of [.125, .375, .625, .875]) {
      for (const dx of [.125, .375, .625, .875]) colors.push(sample((x + dx) / size, (y + dy) / size));
    }
    const opaque = colors.filter((color) => color[3]);
    if (!opaque.length) return [0, 0, 0, 0];
    return [0, 1, 2].map((channel) => Math.round(opaque.reduce((sum, color) => sum + color[channel], 0) / opaque.length))
      .concat(Math.round(255 * opaque.length / colors.length));
  });
}
