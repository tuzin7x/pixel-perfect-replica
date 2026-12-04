import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const key = process.env.SEVENX_UPDATER_PUBLIC_KEY;
const endpoint = process.env.SEVENX_UPDATER_ENDPOINT;
if (!key || !endpoint || !process.env.TAURI_SIGNING_PRIVATE_KEY) {
  throw new Error('Defina SEVENX_UPDATER_PUBLIC_KEY, SEVENX_UPDATER_ENDPOINT e TAURI_SIGNING_PRIVATE_KEY.');
}
if (new URL(endpoint).protocol !== 'https:') throw new Error('O feed do atualizador requer HTTPS.');
const temporary = mkdtempSync(join(tmpdir(), 'sevenx-sign-'));
const config = join(temporary, 'tauri-release.json');
try {
  writeFileSync(config, JSON.stringify({
    bundle: { createUpdaterArtifacts: true },
    plugins: { updater: { pubkey: key, endpoints: [endpoint], windows: { installMode: 'passive' } } },
  }));
  const executable = 'node_modules/@tauri-apps/cli/tauri.js';
  const result = spawnSync(process.execPath, [executable, 'build', '--config', config, ...process.argv.slice(2)], { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  if (existsSync(config)) unlinkSync(config);
  rmdirSync(temporary);
}
