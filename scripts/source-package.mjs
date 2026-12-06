import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { zipSync } from 'fflate';

const version = JSON.parse(await readFile('package.json', 'utf8')).version;
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const status = execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], { encoding: 'utf8' });
if (status.trim()) throw new Error('Commit and review the release tree before packaging source');
const excluded = { 'test/assets/strict/reclining-swimwear.jpg': 'Optional archival test fixture has conflicting rights metadata. See test/assets/strict/ATTRIBUTION.md.' };
const files = tracked.filter((file) => !Object.hasOwn(excluded, file)).sort();
if (files.some((file) => /^(?:\.git|\.cache|dist|node_modules)\//.test(file))) throw new Error('Source tree contains private or generated paths');
const entries = Object.fromEntries(await Promise.all(files.map(async (file) => [file.replaceAll('\\', '/'), await readFile(file)])));
entries['SOURCE-MANIFEST.json'] = Buffer.from(JSON.stringify({ commit, version, excluded, files: Object.fromEntries(
  files.map((file) => [file.replaceAll('\\', '/'), createHash('sha256').update(entries[file.replaceAll('\\', '/')]).digest('hex')])) }, null, 2) + '\n');
await mkdir('dist', { recursive: true });
const path = `dist/pureview-${version}-source.zip`;
await writeFile(path, zipSync(entries, { level: 6, mtime: new Date(2020, 0, 1) }));
console.log(`Prepared ${path} from ${commit} with ${files.length} verified source files.`);
