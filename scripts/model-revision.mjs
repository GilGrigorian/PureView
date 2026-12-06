import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function detectionRevision(source, models) {
  const hash = createHash('sha256');
  const detection = join(source, 'detection');
  for (const file of (await readdir(detection)).filter((file) => file.endsWith('.ts')).sort()) {
    hash.update(file).update(await readFile(join(detection, file)));
  }
  for (const file of (await readdir(models)).filter((file) => file.endsWith('.onnx')).sort()) {
    hash.update(file).update(await readFile(join(models, file)));
  }
  hash.update((JSON.parse(await readFile('node_modules/onnxruntime-web/package.json', 'utf8'))).version);
  return hash.digest('hex');
}
