import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { buildApp } from '../src/app.js';
import { auditModules, formatAudit } from '../src/system/audit.js';

const openedApps = [];
const tempDirs = [];

function mk({ connected = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jv-a-'));
  const sourceMemory = path.resolve('memory'); const testMemory = path.join(dir, 'memory');
  fs.mkdirSync(testMemory, { recursive: true });
  if (fs.existsSync(sourceMemory)) fs.cpSync(sourceMemory, testMemory, { recursive: true });
  else for (const file of ['SOBRE_MIM.md', 'PERSONALIDADE.md', 'PREFERENCIAS.md', 'INSTRUCOES.md']) fs.writeFileSync(path.join(testMemory, file), `# ${file}\n`);
  const cfg = loadConfig({ OWNER_NUMBER: '5583999990000', DATA_DIR: path.join(dir, 'data'), TEMP_DIR: path.join(dir, 'tmp'), MEMORY_DIR: path.join(dir, 'memory') }, dir);
  const sent = [];
  const wa = { sendText: async (...a) => sent.push(a), sendAttachment: async (...a) => sent.push(a), status: () => ({ connected, me: '5583999990000', reason: connected ? '' : 'código 408' }) };
  const llm = { status: () => [], listModels: async () => ({ models: ['a', 'b'], provider: 'fake' }), chat: async (m) => ({ text: Array.isArray(m[0].content) ? 'Vermelho' : 'OK', provider: 'fake', routedVia: 'fake/x' }) };
  const app = buildApp(cfg, { wa, llm, dbFile: ':memory:' });
  openedApps.push(app);
  tempDirs.push(dir);
  return { app, sent, dir };
}

test.after(() => {
  for (const app of openedApps) {
    try { app.db.close(); } catch { /* já fechado */ }
  }
  for (const dir of tempDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* limpeza best-effort */ }
  }
});

test('auditoria cobre todos os módulos pedidos, executa testes reais e não envia nada', async () => {
  const { app, sent, dir } = mk();
  app.history.record({ waId: 'x', chat: 'c', phone: '1', direction: 'in', text: 'real' });
  const before = app.db.prepare('SELECT COUNT(*) n FROM messages').get().n;
  const mods = await auditModules(app);
  const names = mods.map((m) => m.name);
  for (const n of ['WHATSAPP', 'INTELIGÊNCIA ARTIFICIAL', 'MEMÓRIA', 'HISTÓRICO', 'USUÁRIOS E PONTOS', 'PERMISSÕES', 'FERRAMENTAS', 'FIGURINHAS', 'IMAGENS / VISÃO', 'ÁUDIO', 'TRANSCRIÇÃO E VOZ', 'MÚSICAS E JOGOS', 'PESQUISA NA INTERNET', 'DEPENDÊNCIAS']) assert.ok(names.includes(n), n);
  const by = Object.fromEntries(mods.map((m) => [m.name, m]));
  for (const n of ['WHATSAPP', 'INTELIGÊNCIA ARTIFICIAL', 'HISTÓRICO', 'USUÁRIOS E PONTOS', 'PERMISSÕES', 'FIGURINHAS', 'IMAGENS / VISÃO', 'ÁUDIO']) assert.equal(by[n].status, 'ok', `${n}: ${by[n].error || ''}`);
  assert.equal(sent.length, 0, 'nenhuma mensagem enviada');
  assert.equal(app.db.prepare('SELECT COUNT(*) n FROM messages').get().n, before, 'base real intacta');
  assert.equal(fs.readdirSync(app.cfg.tempDir).length, 0, 'temporários limpos');
  const out = formatAudit(mods);
  assert.match(out, /SYSTEM DIAGNOSTICS/); assert.match(out, /RESULTADO: \d+\/\d+ APROVADOS\./); assert.match(out, /DIAGNÓSTICO CONCLUÍDO/);
  assert.match(out, /\[✓\] WHATSAPP/);
});

test('auditoria detecta WhatsApp desconectado com causa e correção', async () => {
  const { app } = mk({ connected: false });
  const w = (await auditModules(app)).find((m) => m.name === 'WHATSAPP');
  assert.equal(w.status, 'fail'); assert.match(w.error, /408/); assert.ok(w.cause && w.fix);
});

test('auditoria detecta IA fora do ar (falha real, não só arquivo existente)', async () => {
  const { app } = mk();
  app.llm.listModels = async () => { throw new Error('ECONNREFUSED'); };
  const a = (await auditModules(app)).find((m) => m.name === 'INTELIGÊNCIA ARTIFICIAL');
  assert.equal(a.status, 'fail'); assert.match(a.error, /ECONNREFUSED/); assert.match(a.fix, /FreeLLMAPI/);
});

test('auditoria detecta memória apagada e alteração indevida', async () => {
  const { app } = mk();
  fs.rmSync(path.join(app.cfg.memoryDir, 'PREFERENCIAS.md'));
  const m = (await auditModules(app)).find((x) => x.name === 'MEMÓRIA');
  assert.equal(m.status, 'fail'); assert.match(m.error, /PREFERENCIAS/);
});

test('comando "Jarvis, revise o sistema" (dono) devolve o relatório; usuário comum é barrado', async () => {
  const { app, sent } = mk();
  app.handler.audit = async () => '```\nSYSTEM DIAGNOSTICS\n```';
  app.users.authorize('5583988887777', 'João', 5);
  const say = (from, text) => app.handler.process({ id: 'Z' + Math.random(), chat: `${from}@s.whatsapp.net`, sender: from, text, ts: Date.now() });
  await say('5583999990000', 'Jarvis, revise o sistema'); assert.match(sent.at(-1)[1], /SYSTEM DIAGNOSTICS/);
  await say('5583988887777', 'Jarvis, revise o sistema'); assert.match(sent.at(-1)[1], /COMANDO RESTRITO/);
});
