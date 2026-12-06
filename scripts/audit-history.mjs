import { execFileSync } from 'node:child_process';

const git = (...args) => execFileSync('git', args, { maxBuffer: 128 * 1024 * 1024 });
const objects = git('rev-list', '--all', '--objects').toString().trim().split('\n');
const secrets = /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|AIza[\w-]{35}|xox[baprs]-[\w-]{20,}|sk-(?:proj-)?[\w-]{35,}/g;
const privatePaths = /(?:^|\/)(?:\.env(?:\.|$)|id_rsa|credentials|secrets?\.[^/]+|\.aws\/|\.ssh\/)|\.(?:p12|pfx)$/i;
const findings = [];
let blobs = 0;
for (const line of objects) {
  const separator = line.indexOf(' ');
  const hash = separator < 0 ? line : line.slice(0, separator);
  const path = separator < 0 ? '' : line.slice(separator + 1);
  if (git('cat-file', '-t', hash).toString().trim() !== 'blob') continue;
  blobs++;
  const text = git('cat-file', 'blob', hash).toString('utf8');
  if (privatePaths.test(path) || text.match(secrets)) findings.push({ object: hash, path });
}
const identities = new Set(git('log', '--all', '--format=%ae%n%ce').toString().trim().split('\n'));
const report = { commits: Number(git('rev-list', '--all', '--count').toString()), blobs,
  credentialFindings: findings, distinctCommitEmails: identities.size,
  historyPublication: 'Commit identity metadata exists. The source ZIP excludes .git and history.' };
console.log(JSON.stringify(report, null, 2));
if (findings.length) process.exitCode = 1;
