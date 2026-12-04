// Publica uma versão nova do app desktop. Quem já tem o app instalado atualiza sozinho (sem baixar .exe).
// Uso: npm run release            (sobe o patch: 2.0.3 -> 2.0.4)
//      npm run release -- 2.1.0   (versão explícita)
// Requer: chave privada em ~/.7x/updater.key (backup no VPS em /root/.7x-tauri-updater.key) e ssh ~/.ssh/polybot.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const HOST = 'root@70.34.199.35', DIR = '/var/www/7x-tauri-update', BASE = 'https://7x.70-34-199-35.sslip.io/windows/tauri/';
const SSH = ['-i', join(homedir(), '.ssh', 'polybot'), '-o', 'BatchMode=yes'];
const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: false, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} falhou (${r.status ?? r.error})`);
};

const keyFile = join(homedir(), '.7x', 'updater.key');
if (!existsSync(keyFile)) throw new Error('Falta ~/.7x/updater.key (copie de /root/.7x-tauri-updater.key no VPS).');

const confPath = 'src-tauri/tauri.conf.json', conf = JSON.parse(readFileSync(confPath, 'utf8'));
const [M, m, p] = conf.version.split('.').map(Number);
const version = process.argv[2] ?? `${M}.${m}.${p + 1}`;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('versão inválida: ' + version);
conf.version = version;
writeFileSync(confPath, JSON.stringify(conf, null, 2) + '\n');
const pkg = JSON.parse(readFileSync('package.json', 'utf8')); pkg.version = version; writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n');
const cargo = 'src-tauri/Cargo.toml'; writeFileSync(cargo, readFileSync(cargo, 'utf8').replace(/^version = "[^"]+"/m, `version = "${version}"`));

const env = { ...process.env, TAURI_SIGNING_PRIVATE_KEY: readFileSync(keyFile, 'utf8'), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '' };
run(process.execPath, ['node_modules/@tauri-apps/cli/tauri.js', 'build'], { env });

const out = `src-tauri/target/release/bundle/nsis/${conf.productName}_${version}_x64-setup.exe`;
if (!existsSync(out) || !existsSync(out + '.sig')) throw new Error('instalador/assinatura não encontrados: ' + out);
const file = `7x-setup-${version}.exe`;
const latest = { version, notes: `7x Intelligence ${version}`, pub_date: new Date().toISOString(),
  platforms: { 'windows-x86_64': { signature: readFileSync(out + '.sig', 'utf8').trim(), url: BASE + file } } };
writeFileSync('latest.json', JSON.stringify(latest, null, 2));
run('scp', [...SSH, '-q', out, `${HOST}:${DIR}/${file}`]);
run('scp', [...SSH, '-q', 'latest.json', `${HOST}:${DIR}/latest.next.json`]);
run('ssh', [...SSH, HOST, `mv ${DIR}/latest.next.json ${DIR}/latest.json`]);
console.log(`\nPublicado ${version}. Apps instalados atualizam sozinhos em até 20 min (ou ao abrir).`);
console.log(`Instalador para quem ainda não tem: ${BASE}${file}`);
