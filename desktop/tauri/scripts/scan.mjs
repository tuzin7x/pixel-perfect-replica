import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const input = process.argv.slice(2);
if (!input.length) throw new Error('Informe --tracked ou os arquivos a verificar.');
let files = input;
let root = process.cwd();
if (input[0] === '--tracked') {
  const base = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (base.status || !base.stdout) throw new Error('O modo --tracked exige um checkout Git.');
  root = base.stdout.trim();
  const listed = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (listed.status) throw new Error('Não foi possível enumerar os arquivos do Git.');
  files = listed.stdout.split('\0').filter(Boolean);
}

const patterns = [
  ['JWT', /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{20,}\b/],
  ['Token do Telegram', /\b\d{7,13}:[A-Za-z0-9_-]{32,}\b/],
  ['Chave privada PEM', /-----BEGIN (?:ENCRYPTED |RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/],
  ['URL com usuário e senha', /\b(?:postgres(?:ql)?|mysql|redis|amqps?|https?):\/\/[^\s:/@"'<>\x00-\x1f\x7f\ufffd]+:[^\s/@$"'<>\x00-\x1f\x7f\ufffd]+@(?:[a-z0-9.-]+|\[[a-f0-9:]+\])/i],
];
let total = 0;
let failures = 0;
for (const file of files) {
  const path = resolve(root, file);
  if (path === resolve(import.meta.dirname, 'scan.mjs') || !statSync(path, { throwIfNoEntry: false })?.isFile()) continue;
  const data = readFileSync(path);
  const buffers = [data.toString('utf8'), data.toString('utf16le'), data.subarray(1).toString('utf16le')];
  total++;
  for (const [name, expr] of patterns) {
    if (buffers.some(text => expr.test(text))) {
      failures++;
      console.error(name + ' | ' + file);
    }
  }
}
console.log(total + ' arquivos verificados; ' + failures + ' alertas.');
if (failures) process.exitCode = 1;
