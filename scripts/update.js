// Atualizador oficial do J.A.R.V.I.S. — multiplataforma, com confirmação.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PRIVATE_PATHS = ['.env', 'auth', 'data', 'memory', 'config/providers.json'];
const isWindows = process.platform === 'win32';

function run(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: isWindows,
    ...options
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function capture(args) {
  const result = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', shell: false });
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || 'Falha ao consultar Git').trim());
  return result.stdout.trim();
}

function makeLocalBackup() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupRoot = path.join(ROOT, 'backups', `update-${stamp}`);
  fs.mkdirSync(backupRoot, { recursive: true });
  const copied = [];
  for (const item of PRIVATE_PATHS) {
    const source = path.join(ROOT, item);
    if (!fs.existsSync(source)) continue;
    const destination = path.join(backupRoot, item);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.cpSync(source, destination, { recursive: true, preserveTimestamps: true, errorOnExist: true });
    copied.push(item);
  }
  const backupBase = path.join(ROOT, 'backups');
  const old = fs.readdirSync(backupBase, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('update-'))
    .map((entry) => entry.name)
    .sort()
    .reverse();
  for (const name of old.slice(3)) fs.rmSync(path.join(backupBase, name), { recursive: true, force: true });
  console.log(`Backup local criado em backups/${path.basename(backupRoot)}.`);
  console.log(`Itens copiados: ${copied.length ? copied.join(', ') : 'nenhum encontrado'}.`);
}

try {
  if (!fs.existsSync(path.join(ROOT, '.git'))) throw new Error('Esta pasta não parece ser um clone Git. Reinstale usando git clone.');
  if (!fs.existsSync(path.join(ROOT, '.env'))) throw new Error('Arquivo .env não encontrado. Execute npm run setup antes de atualizar.');

  const trackedPrivate = capture(['ls-files', '--', ...PRIVATE_PATHS]);
  if (trackedPrivate) throw new Error('Atualização bloqueada: arquivos privados estão rastreados pelo Git. Faça backup e remova-os do índice antes de continuar.');
  if (capture(['status', '--porcelain'])) {
    throw new Error('Há alterações locais. Atualização cancelada para não sobrescrever seu trabalho. Faça backup e deixe o repositório limpo.');
  }

  const upstream = capture(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
  console.log('Verificando atualizações oficiais...');
  run('git', ['fetch', '--prune']);
  const behind = Number(capture(['rev-list', '--count', `HEAD..${upstream}`]));
  if (!Number.isFinite(behind) || behind === 0) {
    console.log('Você já está na versão mais recente.');
    process.exit(0);
  }
  console.log(`${behind} commit(s) novo(s) disponível(is) em ${upstream}.`);
  const rl = readline.createInterface({ input: stdin, output: stdout });
  const answer = (await rl.question('Deseja fazer backup e instalar esta atualização? [s/N] ')).trim().toLowerCase();
  rl.close();
  if (!['s', 'sim', 'y', 'yes'].includes(answer)) {
    console.log('Atualização cancelada. Nenhum arquivo do projeto foi alterado.');
    process.exit(0);
  }

  makeLocalBackup();
  console.log('Aplicando atualização sem sobrescrever commits locais...');
  run('git', ['pull', '--ff-only']);
  console.log('Atualizando dependências...');
  run(isWindows ? 'npm.cmd' : 'npm', ['install', '--omit=dev', '--no-audit', '--no-fund']);
  console.log('Verificando instalação...');
  run(isWindows ? 'npm.cmd' : 'npm', ['run', 'check']);
  console.log('J.A.R.V.I.S. atualizado com sucesso.');
  console.log('Seus dados locais (.env, auth/, data/, memory/ e config/providers.json) foram preservados.');
} catch (error) {
  console.error(`Atualização não concluída: ${error.message}`);
  process.exit(1);
}
