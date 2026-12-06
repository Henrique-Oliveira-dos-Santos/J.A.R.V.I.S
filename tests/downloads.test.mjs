import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { buildApp } from '../src/app.js';
import { createDetector } from '../src/downloads/platforms.js';
import { buildOptions, friendlyError, YtDlpProvider } from '../src/downloads/providers/ytdlp.js';
import { CobaltProvider } from '../src/downloads/providers/cobalt.js';
import { DownloadManager } from '../src/downloads/manager.js';
import { fmtDuration, fmtBytes, cleanName } from '../src/downloads/format.js';

const FAKE = path.resolve('tests/fixtures/fake-ytdlp.mjs');
const OWNER = '5583999990000'; const JOAO = '5583988887777';
let seq = 0;

const INFO = {
  title: 'Música de Teste: ao vivo!', uploader: 'Canal Teste', duration: 205, thumbnail: null,
  formats: [
    { format_id: 'a', vcodec: 'none', acodec: 'mp4a', ext: 'm4a', filesize: 3_000_000 },
    { format_id: 'v360', vcodec: 'avc1', acodec: 'none', height: 360, filesize: 4_000_000 },
    { format_id: 'v720', vcodec: 'avc1', acodec: 'none', height: 720, filesize: 12_000_000 },
    { format_id: 'v1080', vcodec: 'avc1', acodec: 'none', height: 1080, filesize: 60_000_000 },
  ],
};

function env(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jv-dl-'));
  const fixture = path.join(dir, 'fx.json'); const log = path.join(dir, 'args.log');
  fs.writeFileSync(fixture, JSON.stringify({ info: INFO }));
  process.env.FAKE_FIXTURE = fixture; process.env.FAKE_LOG = log;
  const cfg = loadConfig({ OWNER_NUMBER: OWNER, DATA_DIR: path.join(dir, 'data'), TEMP_DIR: path.join(dir, 'tmp'), MEMORY_DIR: path.join(dir, 'memory'), YTDLP_PATH: FAKE, DEFAULT_POINTS: '5', ...extra }, dir);
  const setFixture = (o) => fs.writeFileSync(fixture, JSON.stringify(o));
  const args = () => fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  return { dir, cfg, setFixture, args };
}
const quiet = { warn() {}, error() {} };

test('detector: aceita plataformas conhecidas e rejeita domínios parecidos ou perigosos', () => {
  const d = createDetector();
  assert.equal(d.detect('https://www.youtube.com/watch?v=abc'), 'youtube');
  assert.equal(d.detect('https://youtu.be/abc'), 'youtube');
  assert.equal(d.detect('https://vm.tiktok.com/ZM123/'), 'tiktok');
  assert.equal(d.detect('https://www.instagram.com/reel/xyz/'), 'instagram');
  assert.equal(d.detect('https://www.kwai.com/@u/video/1'), 'kwai');
  assert.equal(d.detect('https://x.com/u/status/1'), 'outros');
  for (const bad of ['https://youtube.com.evil.com/x', 'https://evil.com/youtube.com', 'file:///etc/passwd', 'https://user:pw@youtube.com/x', 'ftp://youtube.com/a', 'http://127.0.0.1/a', 'javascript:alert(1)']) assert.equal(d.detect(bad), null, bad);
  assert.equal(d.extract('baixa isso aí (https://youtu.be/abc123), valeu!').url, 'https://youtu.be/abc123');
  assert.equal(d.extract('sem link nenhum'), null);
  assert.equal(d.extract('http://youtu.be/abc').url, 'https://youtu.be/abc');
  assert.equal(createDetector(['exemplo.com']).detect('https://exemplo.com/v'), 'outros');
});

test('formatadores', () => {
  assert.equal(fmtDuration(205), '3:25'); assert.equal(fmtDuration(3725), '1:02:05'); assert.equal(fmtDuration(0), '');
  assert.equal(fmtBytes(2048), '2 KB'); assert.equal(fmtBytes(5 * 1024 * 1024), '5.0 MB'); assert.equal(fmtBytes(null), '');
  assert.equal(cleanName('Música: ao vivo!/..\\x', 'f', 'mp3'), 'Musica_ao_vivo_x.mp3');
  assert.equal(cleanName('', 'midia', 'mp4'), 'midia.mp4');
});

test('opções de qualidade: só o que existe, respeitando limite e ffmpeg', () => {
  const lim = { maxBytes: 20 * 1024 * 1024, maxHeight: 1080 };
  const a = buildOptions(INFO, { hasFfmpeg: true, ...lim });
  assert.deepEqual(a.options.map((o) => o.id), ['audio', 'video:720', 'video:360']);
  assert.equal(a.omitted, 1); // 1080p estimado em ~63 MB passa de 20 MB
  assert.equal(a.options[0].label, 'MP3 (áudio)');
  const b = buildOptions(INFO, { hasFfmpeg: false, ...lim });
  assert.deepEqual(b.options.map((o) => o.id), ['audio']); // sem ffmpeg não há vídeo+áudio separados, e MP3 vira áudio original
  assert.match(b.options[0].label, /Áudio original \(m4a\)/);
  const prog = buildOptions({ formats: [{ vcodec: 'avc1', acodec: 'aac', height: 576, filesize: 1_000_000 }] }, { hasFfmpeg: false, ...lim });
  assert.deepEqual(prog.options.map((o) => o.id), ['video:576']);
  const noHeight = buildOptions({ formats: [{ vcodec: 'h264', acodec: 'aac' }] }, { hasFfmpeg: true, ...lim });
  assert.deepEqual(noHeight.options.map((o) => o.id), ['audio', 'video:best']);
  assert.deepEqual(buildOptions({ formats: [] }, { hasFfmpeg: true, ...lim }).options, []);
});

test('mensagens de erro do yt-dlp são amigáveis e não vazam comando', () => {
  assert.match(friendlyError('ERROR: [Instagram] login required'), /privado|login/i);
  assert.match(friendlyError('error: no such option: --js-runtimes'), /atualize/i);
  assert.match(friendlyError('ERROR: Unsupported URL: https://x'), /não suportado/i);
  assert.match(friendlyError('HTTP Error 429: Too Many Requests'), /limitou/i);
});

test('config: padrões seguros e limites', () => {
  const c = loadConfig({ OWNER_NUMBER: OWNER }, os.tmpdir()).downloads;
  assert.deepEqual(c.providers, ['ytdlp', 'cobalt', 'vex']);
  assert.equal(c.maxBytes, 20 * 1024 * 1024); assert.equal(c.maxHeight, 1080); assert.equal(c.cobaltUrl, '');
  assert.equal(loadConfig({ OWNER_NUMBER: OWNER }, os.tmpdir()).channelUrl, '', 'não existe URL fictícia padrão');
  assert.equal(loadConfig({ OWNER_NUMBER: OWNER, CHANNEL_URL: 'https://whatsapp.com/channel/real-id/' }, os.tmpdir()).channelUrl, 'https://whatsapp.com/channel/real-id');
  assert.equal(loadConfig({ OWNER_NUMBER: OWNER, CHANNEL_URL: 'javascript:alert(1)' }, os.tmpdir()).channelUrl, '');
  assert.equal(loadConfig({ OWNER_NUMBER: OWNER, CHANNEL_URL: 'http://whatsapp.com/channel/insecure' }, os.tmpdir()).channelUrl, '', 'o CTA aceita apenas HTTPS');
  const d = loadConfig({ OWNER_NUMBER: OWNER, DOWNLOAD_MAX_MB: '9999', DOWNLOAD_CONCURRENCY: '0', COBALT_API_URL: 'http://localhost:9000/', DOWNLOAD_EXTRA_DOMAINS: '' }, os.tmpdir()).downloads;
  assert.equal(d.maxBytes, 100 * 1024 * 1024); assert.equal(d.concurrency, 1); assert.equal(d.cobaltUrl, 'http://localhost:9000'); assert.deepEqual(d.extraDomains, []);
  assert.equal(loadConfig({ OWNER_NUMBER: OWNER, COBALT_API_URL: 'file:///etc' }, os.tmpdir()).downloads.cobaltUrl, '');
});

function manager(e, extra = {}, { ffmpeg = true } = {}) {
  const providers = [new YtDlpProvider({ cfg: e.cfg, hasFfmpeg: ffmpeg }), ...(extra.providers || [])];
  return new DownloadManager({ cfg: e.cfg, providers, logger: quiet, fetchImpl: extra.fetchImpl });
}

test('yt-dlp: ficha, escolha e envio de ponta a ponta (processo real, sem shell)', async () => {
  const e = env(); const m = manager(e);
  const hit = m.extractUrl('olha https://www.youtube.com/watch?v=abc');
  const offer = await m.offer('c|p', hit);
  assert.match(offer.text, /MÍDIA ENCONTRADA — YouTube/); assert.match(offer.text, /Título: Música de Teste/); assert.match(offer.text, /Autor: Canal Teste/); assert.match(offer.text, /Duração: 3:25/);
  assert.match(offer.text, /Qualidades disponíveis: 3/); assert.match(offer.text, /• MP3 \(áudio\) — ~2\.9 MB/); assert.match(offer.text, /• MP4 720p/); assert.match(offer.text, /Toque em 📋 Ver lista/); assert.match(offer.text, /omitida/);
  assert.doesNotMatch(offer.text, /1080p\b.*MB/);
  const infoArgs = e.args().find((a) => a.includes('--dump-single-json'));
  assert.ok(infoArgs.includes('--use-extractors') && infoArgs[infoArgs.indexOf('--use-extractors') + 1] === 'default,-generic');
  assert.equal(infoArgs.at(-2), '--'); assert.equal(infoArgs.at(-1), 'https://www.youtube.com/watch?v=abc');
  assert.ok(infoArgs.includes('--js-runtimes'));
  assert.deepEqual(m.interpret('c|p', '2'), { type: 'choice', optionId: 'video:720' });
  assert.deepEqual(m.interpret('c|p', '720p'), { type: 'choice', optionId: 'video:720' });
  assert.deepEqual(m.interpret('c|p', 'MP3'), { type: 'choice', optionId: 'audio' });
  assert.deepEqual(m.interpret('c|p', 'mp4'), { type: 'choice', optionId: 'video:720' });
  assert.deepEqual(m.interpret('c|p', '9'), { type: 'invalid', max: 3 });
  assert.equal(m.interpret('c|p', 'qual é a capital da França?'), null);
  assert.deepEqual(m.interpret('c|p', 'cancelar'), { type: 'cancel' });
  const out = await m.fulfil('c|p', 'video:720');
  assert.equal(out.attachments.length, 1); assert.equal(out.attachments[0].type, 'video'); assert.equal(out.attachments[0].mimetype, 'video/mp4');
  assert.match(out.text, /Download concluído: MP4 720p/);
  const dlArgs = e.args().at(-1); const f = dlArgs[dlArgs.indexOf('-f') + 1];
  assert.match(f, /height<=720/); assert.ok(dlArgs.includes('--max-filesize'));
  assert.deepEqual(fs.readdirSync(e.cfg.tempDir).filter((n) => n.startsWith('dl-')), []); // pasta temporária removida
  assert.equal(m.hasSession('c|p'), true, 'a sessão fica ativa até o handler terminar o envio');
  assert.equal(m.isProcessing('c|p'), true, 'cliques repetidos ficam bloqueados durante o envio');
  assert.equal(m.complete('c|p'), true);
  assert.equal(m.hasSession('c|p'), false);
});

test('áudio MP3 e sessão expirada', async () => {
  const e = env(); const m = manager(e);
  await m.offer('k', m.extractUrl('https://youtu.be/abc'));
  const out = await m.fulfil('k', 'audio');
  assert.equal(out.attachments[0].type, 'audio'); assert.equal(out.attachments[0].mimetype, 'audio/mpeg'); assert.match(out.attachments[0].fileName, /\.mp3$/);
  assert.equal(m.isProcessing('k'), true); m.complete('k');
  await assert.rejects(() => m.fulfil('k', 'audio'), /expirou/);
  const m2 = new DownloadManager({ cfg: e.cfg, providers: [new YtDlpProvider({ cfg: e.cfg, hasFfmpeg: true })], logger: quiet, now: (() => { let t = 0; return () => (t += 400_000); })() });
  await m2.offer('z', m2.extractUrl('https://youtu.be/abc')); // cada relógio avança 400 s: a sessão já expirou na leitura
  assert.equal(m2.hasSession('z'), false);
});

test('fallback: yt-dlp falha no download e a instância própria do cobalt entrega', async () => {
  const e = env({ COBALT_API_URL: 'https://cobalt.exemplo.invalid', COBALT_API_KEY: 'segredo' });
  e.setFixture({ info: INFO, downloadFail: true });
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url) === 'https://cobalt.exemplo.invalid/') return new Response(JSON.stringify({ status: 'tunnel', url: 'https://cobalt.exemplo.invalid/tunnel?id=1', filename: 'a.mp3' }), { status: 200, headers: { 'content-type': 'application/json' } });
    return new Response(Buffer.alloc(4096, 1), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
  };
  const m = manager(e, { providers: [new CobaltProvider({ cfg: e.cfg, fetchImpl })], fetchImpl });
  await m.offer('k', m.extractUrl('https://youtu.be/abc'));
  const out = await m.fulfil('k', 'audio');
  assert.equal(out.attachments[0].type, 'audio');
  const post = calls[0];
  assert.equal(post.init.method, 'POST'); assert.equal(post.init.headers.authorization, 'Api-Key segredo');
  assert.deepEqual(JSON.parse(post.init.body), { url: 'https://youtu.be/abc', downloadMode: 'audio', audioFormat: 'mp3', filenameStyle: 'basic' });
});

test('fallback sem ficha: yt-dlp não lê o link (ex.: login) mas há serviço de reserva', async () => {
  const e = env({ COBALT_API_URL: 'https://cobalt.exemplo.invalid' });
  e.setFixture({ info: INFO, fail: 'reel/ruim' });
  const fetchImpl = async (url) => (String(url).endsWith('/') ? new Response(JSON.stringify({ status: 'tunnel', url: 'https://cobalt.exemplo.invalid/t', filename: 'v.mp4' }), { status: 200 }) : new Response(Buffer.alloc(3000, 2), { status: 200, headers: { 'content-type': 'video/mp4' } }));
  const m = manager(e, { providers: [new CobaltProvider({ cfg: e.cfg, fetchImpl })], fetchImpl });
  const offer = await m.offer('k', m.extractUrl('https://www.instagram.com/reel/ruim/'));
  assert.match(offer.text, /Não consegui ler título e qualidades/); assert.doesNotMatch(offer.text, /Título:/); assert.equal(offer.info.limited, true);
  const out = await m.fulfil('k', offer.info.options[1].id);
  assert.equal(out.attachments[0].type, 'video'); m.complete('k');
});

test('sem nenhum provedor útil: erro claro e sem opções fictícias', async () => {
  const e = env(); e.setFixture({ info: INFO, fail: 'reel/ruim' });
  const m = manager(e);
  await assert.rejects(() => m.offer('k', m.extractUrl('https://www.instagram.com/reel/ruim/')), /privado|login/i);
  assert.equal(m.hasSession('k'), false);
});

test('arquivo acima do limite: erro orientando qualidade menor e seleção continua aberta', async () => {
  const e = env({ DOWNLOAD_MAX_MB: '1' });
  e.setFixture({ info: { ...INFO, formats: INFO.formats.map((f) => ({ ...f, filesize: undefined })) }, bytes: 2 * 1024 * 1024 });
  const m = manager(e);
  await m.offer('k', m.extractUrl('https://youtu.be/abc'));
  await assert.rejects(() => m.fulfil('k', 'video:1080'), (err) => err.retryable && /limite/.test(err.message));
  assert.equal(m.hasSession('k'), true);
});

test('post com várias mídias: envia todas (até 3)', async () => {
  const e = env();
  e.setFixture({ info: { _type: 'playlist', title: 'Carrossel', entries: [INFO, INFO, INFO, INFO] }, items: 3 });
  const m = manager(e);
  const offer = await m.offer('k', m.extractUrl('https://www.instagram.com/p/abc/'));
  assert.match(offer.text, /Mídias no post: 3/);
  const out = await m.fulfil('k', 'video:720');
  assert.equal(out.attachments.length, 3);
});

test('ferramenta quick: pesquisa por nome e download direto', async () => {
  const e = env(); e.setFixture({ info: INFO, search: [{ id: 'xyz', title: 'Achei', uploader: 'Canal', duration: 100 }] });
  const m = manager(e);
  const list = await m.quick({ query: 'minha música', format: 'pesquisar' });
  assert.match(list.text, /Achei/); assert.match(list.text, /watch\?v=xyz/);
  const got = await m.quick({ query: 'minha música', format: 'mp3' });
  assert.equal(got.attachments[0].type, 'audio');
  const bySearchArgs = e.args().find((a) => a.at(-1).startsWith('ytsearch'));
  assert.ok(bySearchArgs && bySearchArgs.at(-2) === '--');
});

// ---------- fluxo completo pelo handler do WhatsApp ----------
function chat({ points = 5, provider = null } = {}) {
  const e = env();
  const dm = manager(e);
  if (provider) dm.providers = [provider];
  const sent = []; const files = []; const menus = [];
  const wa = { sendText: async (c, t) => { const id = 'O' + ++seq; sent.push({ chat: c, text: t }); return id; }, sendAttachment: async (c, a) => { files.push({ chat: c, ...a }); }, sendDownloadOptions: async (c, payload) => { menus.push({ chat: c, ...payload }); return 'MENU' + ++seq; }, status: () => ({ connected: true }) };
  const llm = { status: () => [], listModels: async () => ({ models: [] }), chat: async () => ({ text: JSON.stringify({ action: 'final', text: 'IA' }), routedVia: 'x' }) };
  const app = buildApp(e.cfg, { wa, llm, dbFile: ':memory:', logger: quiet, downloads: dm });
  app.users.authorize(JOAO, 'João', points);
  const say = (text) => app.handler.process({ id: 'M' + ++seq, chat: `${JOAO}@s.whatsapp.net`, isGroup: false, fromMe: false, sender: `${JOAO}@s.whatsapp.net`, pushName: 'João', text, ts: Date.now() });
  return { e, app, say, sent, files, menus, last: () => sent.at(-1)?.text, points: () => app.users.get(JOAO).points };
}

test('handler: link → ficha com opções → número → arquivo; escolha não gasta ponto extra', async () => {
  const { say, sent, files, last, points } = chat();
  await say('https://www.youtube.com/watch?v=abc');
  assert.match(last(), /MÍDIA ENCONTRADA — YouTube/); assert.match(last(), /ᵖᵒⁿᵗᵒˢ: ₄/);
  assert.equal(points(), 4);
  await say('2');
  assert.equal(points(), 4); // seleção não consome ponto
  assert.ok(sent.some((s) => /Baixando/.test(s.text)));
  assert.equal(files.at(-1).type, 'video');
  assert.match(last(), /Download concluído/);
  await say('2'); // sem sessão: vira mensagem normal (consome ponto e vai para a IA)
  assert.equal(points(), 3);
});

test('handler: prévia vira imagem com a ficha na legenda (e mantém o menu quando a prévia falha)', async () => {
  const stub = { name: 'stub', canInfo: true, canDownload: true, supports: () => true, available: async () => ({ ok: true }),
    info: async () => ({ provider: 'stub', title: 'Com prévia', author: 'Fulano', duration: 61, thumbnail: 'https://8.8.8.8/t.jpg', options: [{ id: 'video:360', kind: 'video', height: 360, label: 'MP4 360p', sizeBytes: 1_000_000 }], omitted: 0, itemCount: 1 }),
    download: async () => { throw new Error('não usado'); } };
  const c = chat({ provider: stub });
  c.app.downloads.fetchImpl = async () => new Response(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), { status: 200, headers: { 'content-type': 'image/jpeg' } });
  await c.say('https://youtu.be/abc');
  const img = c.files.at(-1);
  assert.equal(img.type, 'image'); assert.match(img.caption, /Título: Com prévia/); assert.match(img.caption, /Duração: 1:01/); assert.match(img.caption, /• MP4 360p — ~977 KB/);
  assert.equal(c.menus.length, 1, 'menu segue a ficha com miniatura');
  c.app.downloads.fetchImpl = async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } });
  const before = c.files.length;
  await c.say('https://youtu.be/def');
  assert.equal(c.files.length, before); assert.match(c.last(), /Título: Com prévia/);
  assert.equal(c.menus.length, 2, 'falha na miniatura não impede seleção interativa');
});

test('handler: cancelar, opção inválida e falha com ponto devolvido', async () => {
  const c = chat();
  await c.say('https://youtu.be/abc');
  await c.say('9'); assert.match(c.last(), /Opção inválida/);
  await c.say('cancelar'); assert.match(c.last(), /Download cancelado/);
  assert.equal(c.app.downloads.hasSession(`${JOAO}@s.whatsapp.net|${JOAO}`), false);
  c.e.setFixture({ info: INFO, fail: 'reel/ruim' });
  const before = c.points();
  await c.say('https://www.instagram.com/reel/ruim/');
  assert.match(c.last(), /Não consegui ler esta mídia/); assert.match(c.last(), /ponto foi devolvido/);
  assert.equal(c.points(), before);
});

test('handler: usuário sem autorização não usa downloads', async () => {
  const c = chat();
  await c.app.handler.process({ id: 'X' + ++seq, chat: '5583911112222@s.whatsapp.net', isGroup: false, fromMe: false, sender: '5583911112222@s.whatsapp.net', pushName: 'Estranho', text: 'https://youtu.be/abc', ts: Date.now() });
  assert.match(c.last(), /ACESSO NEGADO/);
  assert.equal(c.e.args().length, 0);
});


test('sessão aceita cancelamento antes do download e bloqueia segunda seleção durante a execução', async () => {
  const e = env(); const m = manager(e);
  await m.offer('cancel-key', m.extractUrl('https://youtu.be/abc'));
  assert.equal(m.cancel('cancel-key'), true);
  assert.equal(m.hasSession('cancel-key'), false);

  await m.offer('active-key', m.extractUrl('https://youtu.be/abc'));
  // Mantém a chamada em andamento sob controle para provar que a sessão não expira nem aceita outro clique.
  const originalRun = m.run.bind(m);
  let release;
  m.run = () => new Promise((resolve) => { release = resolve; });
  const pending = m.fulfil('active-key', 'audio');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(m.isProcessing('active-key'), true);
  assert.equal(m.cancel('active-key'), false);
  await assert.rejects(() => m.fulfil('active-key', 'audio'), /já está em andamento/);
  release({ text: 'ok', attachments: [] });
  await pending;
  assert.equal(m.complete('active-key'), true);
  m.run = originalRun;
});
