// Configuração inicial interativa: cria/atualiza o .env (número do proprietário, FreeLLMAPI).
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { ROOT, parseEnv, onlyDigits } from '../src/config.js';

const envFile = path.join(ROOT, '.env');
const memoryDir = path.join(ROOT, 'memory');
const memoryTemplateDir = path.join(ROOT, 'templates', 'memory');
fs.mkdirSync(memoryDir, { recursive: true });
for (const name of ['SOBRE_MIM.md', 'PERSONALIDADE.md', 'PREFERENCIAS.md', 'INSTRUCOES.md']) {
  const target = path.join(memoryDir, name);
  const template = path.join(memoryTemplateDir, name);
  if (!fs.existsSync(target) && fs.existsSync(template)) fs.copyFileSync(template, target, fs.constants.COPYFILE_EXCL);
}
const cur = fs.existsSync(envFile) ? parseEnv(fs.readFileSync(envFile, 'utf8')) : parseEnv(fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8'));
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = async (q, d = '') => ((await rl.question(`${q}${d ? ` [${d}]` : ''}: `)).trim() || d);

console.log('\n╔════════════════════════════════╗\n◈ J.A.R.V.I.S. — CONFIGURAÇÃO INICIAL\n╚════════════════════════════════╝\n');
let owner = '';
for (;;) {
  owner = onlyDigits(await ask('Seu número de WhatsApp (proprietário/admin, com DDI+DDD, só dígitos. Ex.: 5583999999999)', cur.OWNER_NUMBER));
  if (/^\d{10,15}$/.test(owner)) break;
  console.log('  Número inválido. Use 10 a 15 dígitos, com DDI.');
}
cur.OWNER_NUMBER = owner;
cur.FREELLM_BASE_URL = await ask('URL do FreeLLMAPI', cur.FREELLM_BASE_URL || 'http://127.0.0.1:3001/v1');
cur.FREELLM_API_KEY = await ask('Chave unificada do FreeLLMAPI (começa com freellmapi-; deixe vazio se não houver)', cur.FREELLM_API_KEY || '');
cur.DEFAULT_POINTS = await ask('Pontos iniciais para novos usuários', cur.DEFAULT_POINTS || '5');
rl.close();

const tpl = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8').split('\n').map((l) => {
  const m = /^([A-Z_]+)=/.exec(l); return m && m[1] in cur ? `${m[1]}=${cur[m[1]]}` : l;
}).join('\n');
fs.writeFileSync(envFile, tpl, { mode: 0o600 });
console.log(`\n✔ .env salvo (permissão restrita). Proprietário: ${owner.replace(/\d(?=\d{4})/g, '•')}`);
console.log('Próximos passos:\n  1) preencha os arquivos em memory/\n  2) npm run check\n  3) npm start  (escaneie o QR)  ou  npm start -- --code\n');
