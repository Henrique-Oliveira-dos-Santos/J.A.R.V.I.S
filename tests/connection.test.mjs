// Testes CONTROLADOS da conexão: usam um Baileys falso (sem rede, sem WhatsApp real).
// Eles verificam a LÓGICA do projeto (quando pedir o código, quando reconectar, o que NUNCA fazer),
// não o comportamento real do servidor do WhatsApp — isso só pode ser validado no aparelho.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startWhatsApp, resolveWaVersion } from '../src/whatsapp/connection.js';
import { inspectAuthDir, quarantineAuthDir } from '../src/whatsapp/session.js';

const PHONE = '5583999990000';
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jv-c-'));

function makeLogger() {
  const lines = [];
  const mk = (lvl) => (...a) => lines.push(`${lvl} ${a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ')}`);
  return { info: mk('INFO'), warn: mk('WARN'), error: mk('ERRO'), lines };
}

// Baileys falso. `pairing.accept=false` simula o WhatsApp recusando; creds.json é gravado como o real faria.
function fakeBaileys({ authDir, versions = {} } = {}) {
  const sockets = []; const pairingCalls = []; const outboundMessages = [];
  const B = {
    DisconnectReason: { loggedOut: 401, restartRequired: 515, timedOut: 408 },
    makeCacheableSignalKeyStore: (k) => k,
    downloadContentFromMessage: async () => (async function* () {})(),
    useMultiFileAuthState: async (dir) => {
      const file = path.join(dir, 'creds.json');
      const creds = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { registered: false };
      return { state: { creds, keys: {} }, saveCreds: async () => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(creds)); } };
    },
    makeWASocket: (cfg) => {
      const handlers = new Map();
      const sock = {
        cfg, ended: false, user: { id: `${PHONE}:1@s.whatsapp.net` },
        ev: { on: (n, f) => { handlers.set(n, [...(handlers.get(n) || []), f]); } },
        end() { this.ended = true; },
        async sendPresenceUpdate() {},
        async sendMessage(jid, content) { outboundMessages.push({ jid, content }); return { key: { id: `FAKE${outboundMessages.length}` } }; },
        async requestPairingCode(phone) {
          pairingCalls.push(phone);
          cfg.auth.creds.me = { id: `${phone}@s.whatsapp.net`, name: '~' }; cfg.auth.creds.registered = true; // como relatado: registered já na geração do código
          await emit('creds.update', {});
          return 'ABCD1234';
        },
      };
      const emit = async (n, p) => { for (const f of handlers.get(n) || []) await f(p); };
      sock.emit = emit; sock.creds = cfg.auth.creds;
      sockets.push(sock); return sock;
    },
    ...versions,
  };
  return { B, sockets, pairingCalls, outboundMessages };
}
const pino = () => ({});
async function boot(opts = {}) {
  const authDir = opts.authDir || path.join(tmpDir(), 'auth');
  const fb = fakeBaileys({ authDir, versions: opts.versions });
  const logger = makeLogger();
  const handler = { rememberSent() {}, process: async () => {} };
  const r = await startWhatsApp({ cfg: { authDir, waBrowser: opts.waBrowser || '', channelUrl: opts.channelUrl ?? 'https://whatsapp.com/channel/0029VbEBOJZE50UjAA5kj81Q', channelTitle: 'Jarvis Bot', channelBody: 'Acesse o canal para atualizações do projeto.' }, getHandler: () => handler, logger, pairingNumber: opts.pairingNumber ?? null, resetPending: !!opts.resetPending, deps: { baileys: fb.B, pino } });
  return { ...r, ...fb, logger, authDir };
}
const capture = (fn) => async () => { const out = []; const orig = console.log; console.log = (...a) => out.push(a.join(' ')); try { return await fn(out); } finally { console.log = orig; } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const resetExit = () => { process.exitCode = 0; };

test('resolveWaVersion: usa a fonte mais nova, descarta fallback (isLatest:false) e nunca trava sem rede', async () => {
  const log = makeLogger();
  const v = await resolveWaVersion({
    fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 1035194821], isLatest: true }),
    fetchLatestWaWebVersion: async () => ({ version: [2, 3000, 1043857760], isLatest: true }),
  }, { logger: log });
  assert.deepEqual(v, [2, 3000, 1043857760]); assert.match(log.lines.join('\n'), /2\.3000\.1043857760/);

  const log2 = makeLogger();
  const v2 = await resolveWaVersion({ fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 1], isLatest: false, error: new Error('x') }) }, { logger: log2 });
  assert.equal(v2, undefined); assert.match(log2.lines.join('\n'), /WARN .*versão atual/);

  const t0 = Date.now();
  const v3 = await resolveWaVersion({ fetchLatestWaWebVersion: () => new Promise(() => {}), fetchLatestBaileysVersion: async () => { throw new Error('rede'); } }, { logger: makeLogger(), timeoutMs: 60 });
  assert.equal(v3, undefined); assert.ok(Date.now() - t0 < 1000);
  assert.equal(await resolveWaVersion({}, { logger: makeLogger() }), undefined);
});

test('pareamento: pede o código UMA vez, só no terminal (nunca no arquivo de log), e usa a versão resolvida', capture(async (out) => {
  const c = await boot({ pairingNumber: PHONE, versions: { fetchLatestWaWebVersion: async () => ({ version: [2, 3000, 1043857760], isLatest: true }) } });
  const s = c.sockets[0];
  assert.deepEqual(s.cfg.version, [2, 3000, 1043857760]);
  await s.emit('connection.update', { qr: 'qr1' }); await s.emit('connection.update', { qr: 'qr2' }); await s.emit('connection.update', { qr: 'qr3' });
  assert.deepEqual(c.pairingCalls, [PHONE]);
  assert.ok(out.some((l) => l.includes('ABCD1234')), 'código aparece no terminal');
  assert.ok(!c.logger.lines.some((l) => l.includes('ABCD1234')), 'código NÃO pode ir para o logger (arquivo)');
  c.stop();
}));

test('pareamento recusado (401) antes do vínculo: NÃO reconecta, NÃO gera novo código, NÃO apaga auth/', async () => {
  const c = await boot({ pairingNumber: PHONE });
  const s = c.sockets[0];
  await s.emit('connection.update', { qr: 'q' });
  assert.equal(inspectAuthDir(c.authDir).state, 'pending');
  await s.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 401 }, message: 'Connection Failure' } } });
  await wait(400);
  assert.equal(c.sockets.length, 1, 'não pode criar outro socket');
  assert.equal(c.pairingCalls.length, 1, 'não pode pedir outro código');
  assert.ok(fs.existsSync(path.join(c.authDir, 'creds.json')), 'credenciais preservadas');
  assert.match(c.logger.lines.join('\n'), /rejeitou a tentativa.*--reset-pairing/s);
  assert.equal(process.exitCode, 1); resetExit(); c.stop();
});

test('fechamento antes do vínculo (ex.: 408) no modo código: não entra em laço de reconexão', async () => {
  const c = await boot({ pairingNumber: PHONE });
  const s = c.sockets[0];
  await s.emit('connection.update', { qr: 'q' });
  await s.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 408 }, message: 'QR refs ended' } } });
  await wait(300);
  assert.equal(c.sockets.length, 1); assert.equal(c.pairingCalls.length, 1);
  resetExit(); c.stop();
});

test('vínculo concluído (account gravada) + restartRequired (515): reconecta sem pedir novo código', async () => {
  const c = await boot({ pairingNumber: PHONE });
  const s = c.sockets[0];
  await s.emit('connection.update', { qr: 'q' });
  s.creds.account = { details: 'x' }; s.creds.me = { id: `${PHONE}:2@s.whatsapp.net` }; await s.emit('creds.update', {}); // o que o Baileys faz no pair-success
  await s.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 515 } } } });
  await wait(450);
  assert.equal(c.sockets.length, 2, 'reconectou');
  await c.sockets[1].emit('connection.update', { qr: 'x' });
  assert.equal(c.pairingCalls.length, 1, 'sem segundo código');
  assert.equal(inspectAuthDir(c.authDir).state, 'linked');
  c.stop();
});

test('sessão vinculada que recebe 401 (loggedOut): para, avisa, não apaga e não reconecta', async () => {
  const authDir = path.join(tmpDir(), 'auth'); fs.mkdirSync(authDir);
  fs.writeFileSync(path.join(authDir, 'creds.json'), JSON.stringify({ account: { a: 1 }, me: { id: `${PHONE}:1@s.whatsapp.net` }, registered: true }));
  const c = await boot({ authDir });
  await c.sockets[0].emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 401 } } } });
  await wait(300);
  assert.equal(c.sockets.length, 1); assert.ok(fs.existsSync(path.join(authDir, 'creds.json')));
  assert.match(c.logger.lines.join('\n'), /sessão foi encerrada/); resetExit(); c.stop();
});

test('queda de rede (modo normal): reconecta com espera; evento tardio de socket antigo não duplica a reconexão', async (t) => {
  const authDir = path.join(tmpDir(), 'auth'); fs.mkdirSync(authDir);
  fs.writeFileSync(path.join(authDir, 'creds.json'), JSON.stringify({ account: { a: 1 }, me: { id: `${PHONE}:1@s.whatsapp.net` } }));
  const c = await boot({ authDir });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const old = c.sockets[0]; const closeEv = { connection: 'close', lastDisconnect: { error: { output: { statusCode: 428 } } } };
  await old.emit('connection.update', closeEv);
  await old.emit('connection.update', closeEv); // segundo close do mesmo socket: não pode agendar outra reconexão
  const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); }; // setTimeout simulado: use setImmediate
  t.mock.timers.tick(70_000); await flush();
  assert.equal(c.sockets.length, 2, 'exatamente uma reconexão');
  await old.emit('connection.update', closeEv); // socket antigo, depois de já haver um novo
  t.mock.timers.tick(70_000); await flush();
  t.mock.timers.reset();
  assert.equal(c.sockets.length, 2, 'evento tardio do socket antigo não pode reconectar de novo');
  c.stop();
});

test('credenciais PENDENTES de pareamento anterior: recusa conectar, nada é apagado; --reset-pairing MOVE a pasta (recuperável)', async () => {
  const authDir = path.join(tmpDir(), 'auth'); fs.mkdirSync(authDir);
  const creds = { registered: true, me: { id: `${PHONE}@s.whatsapp.net`, name: '~' }, pairingCode: 'ZZZZ9999' };
  fs.writeFileSync(path.join(authDir, 'creds.json'), JSON.stringify(creds));
  await assert.rejects(() => boot({ authDir, pairingNumber: PHONE }), (e) => e.code === 'PAIRING_PENDING' && /--reset-pairing/.test(e.message));
  assert.ok(fs.existsSync(path.join(authDir, 'creds.json')), 'nada apagado nem movido sem pedido');

  const c = await boot({ authDir, pairingNumber: PHONE, resetPending: true });
  const moved = fs.readdirSync(path.dirname(authDir)).filter((n) => n.startsWith('auth.pendente-'));
  assert.equal(moved.length, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(path.dirname(authDir), moved[0], 'creds.json'), 'utf8')), creds, 'conteúdo preservado intacto');
  assert.equal(c.sockets.length, 1); c.stop();
});

test('--reset-pairing NUNCA toca em sessão vinculada', async () => {
  const authDir = path.join(tmpDir(), 'auth'); fs.mkdirSync(authDir);
  fs.writeFileSync(path.join(authDir, 'creds.json'), JSON.stringify({ account: { a: 1 }, me: { id: `${PHONE}:1@s.whatsapp.net` } }));
  const c = await boot({ authDir, resetPending: true });
  assert.deepEqual(fs.readdirSync(path.dirname(authDir)), ['auth']); c.stop();
});

test('inspectAuthDir: sem pasta, vazio, ilegível e destino de backup já existente', () => {
  const d = tmpDir();
  assert.equal(inspectAuthDir(path.join(d, 'nada')).state, 'none');
  fs.writeFileSync(path.join(d, 'creds.json'), '{quebrado'); assert.equal(inspectAuthDir(d).state, 'unreadable');
  fs.writeFileSync(path.join(d, 'creds.json'), JSON.stringify({ registered: false })); assert.equal(inspectAuthDir(d).state, 'none');
  const a = path.join(d, 'auth'); fs.mkdirSync(a); const now = Date.now();
  fs.mkdirSync(`${a}.pendente-${new Date(now).toISOString().replace(/[:.]/g, '-')}`);
  assert.throws(() => quarantineAuthDir(a, now), /já existe/); assert.ok(fs.existsSync(a));
});

test('número inválido para pareamento é rejeitado antes de qualquer conexão', async () => {
  await assert.rejects(() => boot({ pairingNumber: '123' }), /Número inválido/);
});

test('WA_BROWSER: padrão inalterado; opção válida usa Browsers; inexistente cai no padrão com aviso', async () => {
  const c1 = await boot(); assert.deepEqual(c1.sockets[0].cfg.browser, ['J.A.R.V.I.S.', 'Chrome', '1.0']); c1.stop();
  const c2 = await boot({ waBrowser: 'macOS', versions: { Browsers: { macOS: (n) => ['Mac OS', n, '14.4.1'] } } }); assert.deepEqual(c2.sockets[0].cfg.browser, ['Mac OS', 'Chrome', '14.4.1']); c2.stop();
  const c3 = await boot({ waBrowser: 'xyz' }); assert.deepEqual(c3.sockets[0].cfg.browser, ['J.A.R.V.I.S.', 'Chrome', '1.0']); assert.match(c3.logger.lines.join('\n'), /WA_BROWSER/); c3.stop();
});


test('CTA do canal usa Native Flow e abre exatamente CHANNEL_URL, sem mensagem promocional duplicada', async () => {
  const channelUrl = 'https://whatsapp.com/channel/TESTE-OFICIAL';
  const c = await boot({ channelUrl });
  await c.wa.sendText(`${PHONE}@s.whatsapp.net`, 'Resposta do JARVIS', { channelButton: true });
  assert.equal(c.outboundMessages.length, 1);
  const { content } = c.outboundMessages[0];
  const buttons = content.interactiveMessage.nativeFlowMessage.buttons;
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].name, 'cta_url');
  const params = JSON.parse(buttons[0].buttonParamsJson);
  assert.equal(params.display_text, '📢 Acessar canal oficial');
  assert.equal(params.url, channelUrl);
  assert.equal(params.merchant_url, channelUrl);
  assert.match(content.interactiveMessage.body.text, /Resposta do JARVIS/);
  c.stop();
});

test('lista de qualidade usa single_select, só inclui opções recebidas e descreve formato, resolução e tamanho', async () => {
  const c = await boot();
  await c.wa.sendDownloadOptions(`${PHONE}@s.whatsapp.net`, {
    title: 'Vídeo de teste',
    options: [
      { id: 'audio', kind: 'audio', label: 'MP3 (áudio)', sizeBytes: 500 * 1024 },
      { id: 'video:720', kind: 'video', label: 'MP4 720p', height: 720, sizeBytes: 8 * 1048576 },
    ],
  });
  assert.equal(c.outboundMessages.length, 1);
  const content = c.outboundMessages[0].content.interactiveMessage;
  const buttons = content.nativeFlowMessage.buttons;
  assert.equal(buttons[0].name, 'single_select');
  assert.equal(buttons[1].name, 'cta_url');
  const menu = JSON.parse(buttons[0].buttonParamsJson);
  assert.equal(menu.title, '📋 Ver lista');
  const rows = menu.sections[0].rows;
  assert.equal(rows.length, 3, 'duas qualidades reais e a ação cancelar');
  assert.equal(rows[0].id, 'jarvis:dl:audio');
  assert.match(rows[0].description, /MP3/);
  assert.match(rows[0].description, /500 KB/);
  assert.equal(rows[1].id, 'jarvis:dl:video:720');
  assert.match(rows[1].description, /MP4/);
  assert.match(rows[1].description, /720p/);
  assert.match(rows[1].description, /8\.0 MB/);
  assert.equal(rows[2].id, 'jarvis:dl:cancel');
  c.stop();
});

test('fallback de compatibilidade envia texto com URL; erro de rede não dispara reenvio duplicado', async () => {
  const c = await boot();
  const sock = c.sockets[0];
  const original = sock.sendMessage.bind(sock);
  let attempts = 0;
  sock.sendMessage = async (jid, content) => {
    attempts++;
    if (content.interactiveMessage) throw new Error('Unsupported interactive message');
    return original(jid, content);
  };
  await c.wa.sendText(`${PHONE}@s.whatsapp.net`, 'Resposta', { channelButton: true });
  assert.equal(attempts, 2);
  assert.equal(c.outboundMessages.length, 1, 'somente o fallback chegou a ser enviado');
  assert.match(c.outboundMessages[0].content.text, /📢 Acessar canal oficial/);
  assert.match(c.outboundMessages[0].content.text, /whatsapp\.com\/channel/);

  attempts = 0;
  sock.sendMessage = async () => { attempts++; throw new Error('ETIMEDOUT: network timeout'); };
  await assert.rejects(() => c.wa.sendText(`${PHONE}@s.whatsapp.net`, 'Não duplicar', { channelButton: true }), /ETIMEDOUT/);
  assert.equal(attempts, 1, 'falha de rede ambígua não provoca uma segunda mensagem');
  c.stop();
});


test('saudação com GIF mantém a legenda uma única vez e apresenta CTA compacto separado', async () => {
  const c = await boot({ channelUrl: 'https://whatsapp.com/channel/TESTE', });
  const gif = Buffer.from('fake-mp4');
  await c.wa.sendText(`${PHONE}@s.whatsapp.net`, 'Saudação JARVIS', { gifBuffer: gif, channelButton: true });
  assert.equal(c.outboundMessages.length, 2, 'um envio de mídia e um CTA são necessários');
  assert.deepEqual(c.outboundMessages[0].content.video, gif);
  assert.equal(c.outboundMessages[0].content.caption, 'Saudação JARVIS');
  const cta = c.outboundMessages[1].content.interactiveMessage;
  assert.equal(cta.body.text, 'Acesse o canal para atualizações do projeto.');
  assert.doesNotMatch(cta.body.text, /Saudação JARVIS/);
  c.stop();
});

test('fallback da lista de qualidade só ocorre para incompatibilidade e preserva anexos', async () => {
  const c = await boot();
  const sock = c.sockets[0];
  const original = sock.sendMessage.bind(sock);
  let attempts = 0;
  sock.sendMessage = async (jid, content) => {
    attempts++;
    if (content.interactiveMessage) throw new Error('Unsupported interactive message');
    return original(jid, content);
  };
  await c.wa.sendDownloadOptions(`${PHONE}@s.whatsapp.net`, {
    title: 'Vídeo de fallback',
    options: [{ id: 'video:480', kind: 'video', label: 'MP4 480p', height: 480 }],
  });
  assert.equal(attempts, 2);
  assert.equal(c.outboundMessages.length, 1);
  assert.match(c.outboundMessages[0].content.text, /1\. MP4 480p/);

  const buffer = Buffer.from('arquivo');
  for (const a of [
    { type: 'image', buffer, caption: 'imagem' },
    { type: 'video', buffer, mimetype: 'video/mp4', fileName: 'v.mp4', caption: 'vídeo' },
    { type: 'audio', buffer, mimetype: 'audio/mpeg', ptt: false },
    { type: 'document', buffer, fileName: 'doc.pdf', mimetype: 'application/pdf' },
    { type: 'sticker', buffer },
  ]) await c.wa.sendAttachment(`${PHONE}@s.whatsapp.net`, a);
  const payloads = c.outboundMessages.slice(1).map((m) => m.content);
  assert.ok(payloads[0].image); assert.ok(payloads[1].video); assert.ok(payloads[2].audio);
  assert.ok(payloads[3].document); assert.ok(payloads[4].sticker);
  c.stop();
});

test('sem CHANNEL_URL o bot não inventa link nem cria botão de canal', async () => {
  const c = await boot({ channelUrl: '' });
  await c.wa.sendText(`${PHONE}@s.whatsapp.net`, 'Resposta', { channelButton: true });
  assert.deepEqual(c.outboundMessages[0].content, { text: 'Resposta' });
  c.stop();
});
