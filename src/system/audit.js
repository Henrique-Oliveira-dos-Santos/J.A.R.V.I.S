// Auditoria: executa testes FUNCIONAIS isolados (banco temporário, sem mensagens a terceiros, sem destruição).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../database/db.js';
import { UserStore } from '../database/users.js';
import { History } from '../database/history.js';
import { parseCommand, ADMIN_TYPES } from './commands.js';
import { loadMemory, MEMORY_FILES } from '../core/context.js';
import { assertPublicUrl, parseDuckDuckGo } from '../tools/net.js';
import { Media, hasBinary, ffmpegHasEncoder, run } from '../tools/media.js';
import { box, mark } from './ui.js';

const t = async (fn) => { const t0 = Date.now(); try { const r = await fn(); return { ms: Date.now() - t0, ...r }; } catch (e) { return { ms: Date.now() - t0, status: 'fail', error: e.message }; } };
const ok = (test, extra = {}) => ({ status: 'ok', test, ...extra });
const warn = (test, error, cause, fix) => ({ status: 'warn', test, error, cause, fix });
const fail = (test, error, cause, fix) => ({ status: 'fail', test, error, cause, fix });

export async function auditModules(app) {
  const { cfg, llm, registry } = app;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-audit-'));
  const media = new Media(tmp);
  const M = [];
  const temporaryDbs = [];
  const openTemporaryDatabase = (file) => {
    const db = openDatabase(file);
    temporaryDbs.push(db);
    return db;
  };
  const add = async (name, fn) => M.push({ name, ...(await t(fn)) });

  await add('WHATSAPP', async () => {
    const st = app.wa?.status?.();
    if (!st) return fail('Estado da conexão', 'Interface do WhatsApp não inicializada', 'O bot ainda não conectou (ou a auditoria roda fora do bot)', 'Inicie com npm start e escaneie o QR Code');
    if (st.connected) return ok(`Socket conectado como ${String(st.me || '').replace(/\d(?=\d{4})/g, '•')} (nenhuma mensagem enviada)`);
    return fail('Estado da conexão', `Desconectado (${st.reason || 'sem motivo'})`, 'Sessão expirada ou rede indisponível', 'Reinicie; se persistir, apague a pasta auth/ e pareie de novo');
  });

  await add('INTELIGÊNCIA ARTIFICIAL', async () => {
    const m = await llm.listModels().catch((e) => ({ err: e }));
    if (m.err) return fail('GET /models no provedor', m.err.message, 'FreeLLMAPI parado, URL/chave incorretas ou sem rede', 'Suba o FreeLLMAPI (porta 3001), confira FREELLM_BASE_URL e FREELLM_API_KEY');
    const c = await llm.chat([{ role: 'user', content: 'Responda apenas: OK' }], { maxTokens: 10 }).catch((e) => ({ err: e }));
    if (c.err) return fail(`Chat real (${m.models.length} modelos listados)`, c.err.message, c.err.code === 'QUOTA' ? 'Cota gratuita esgotada' : 'Nenhum provedor com chave válida/saudável', 'Adicione chaves gratuitas no dashboard do FreeLLMAPI ou aguarde o reset da cota');
    return ok(`Listou ${m.models.length} modelos e completou um chat real via ${c.provider}${c.routedVia ? ` (${c.routedVia})` : ''}`);
  });

  await add('MEMÓRIA', async () => {
    const mem = loadMemory(cfg.memoryDir);
    const missing = MEMORY_FILES.filter((f) => !mem[f].exists);
    if (missing.length) return fail('Leitura dos 4 arquivos', `Ausentes: ${missing.join(', ')}`, 'Arquivos apagados', 'Recrie a partir de memory/ do pacote');
    const empty = MEMORY_FILES.filter((f) => !mem[f].filled);
    const before = MEMORY_FILES.map((f) => fs.statSync(path.join(cfg.memoryDir, f)).mtimeMs).join();
    await app.brain.system({ isOwner: true, mediaKinds: [] }); // monta o prompt (só leitura)
    const after = MEMORY_FILES.map((f) => fs.statSync(path.join(cfg.memoryDir, f)).mtimeMs).join();
    if (before !== after) return fail('Somente leitura', 'Um arquivo foi modificado ao montar o contexto', 'Bug', 'Reportar');
    return empty.length ? warn('Leitura e montagem do contexto (somente leitura confirmada)', `Ainda em branco: ${empty.join(', ')}`, 'Você ainda não preencheu', 'Edite os arquivos em memory/') : ok('4 arquivos lidos, contexto montado e arquivos intactos');
  });

  await add('HISTÓRICO', async () => {
    const db = openTemporaryDatabase(path.join(tmp, 'h.db')); const h = new History(db);
    h.record({ waId: 'a', chat: 'c', phone: '1', direction: 'in', text: 'quero estudar programação', ts: Date.now() });
    const dup = h.record({ waId: 'a', chat: 'c', phone: '1', direction: 'in', text: 'x' });
    if (dup || h.search('c', 'programacao').length !== 1 || h.search('c', 'culinaria').length !== 0) return fail('Gravar/buscar/deduplicar em banco temporário', 'Resultado inesperado', 'Bug de busca', 'Reportar');
    const real = app.db.prepare('SELECT COUNT(*) n FROM messages').get().n;
    return ok(`Gravação, deduplicação e busca sem acento OK em banco isolado (base real: ${real} mensagens registradas)`);
  });

  await add('USUÁRIOS E PONTOS', async () => {
    const db = openTemporaryDatabase(path.join(tmp, 'u.db')); const u = new UserStore(db, { ownerNumber: '5500000000001', defaultPoints: 2 });
    u.authorize('5500000000002', 'Teste', 2);
    const a = u.charge('5500000000002', 'm1'); const b = u.charge('5500000000002', 'm1'); u.charge('5500000000002', 'm2'); const c = u.charge('5500000000002', 'm3');
    if (!a.ok || !b.duplicate || c.ok || u.get('5500000000002').points !== 0) return fail('Cobrança atômica/idempotente/sem saldo negativo', JSON.stringify({ a, b, c }), 'Bug', 'Reportar');
    if (u.isOwner('5500000000002') || !u.isOwner('5500000000001')) return fail('Validação do dono', 'isOwner incorreto', 'Bug', 'Reportar');
    return ok('Cobrança única por mensagem, sem duplicidade e sem saldo negativo; dono validado por número');
  });

  await add('PERMISSÕES', async () => {
    for (const c of ['adicione 3 pontos para João', 'bloqueie João', 'revise o sistema', 'mostre todos os usuários']) { const p = parseCommand(c); if (!p || !ADMIN_TYPES.has(p.type)) return fail('Classificação de comandos admin', `"${c}" não foi tratado como administrativo`, 'Parser', 'Reportar'); }
    const r = await registry.run('send_message', { to: '5500000000009', text: 'x' }, { isOwner: false, history: app.history });
    if (r.ok || !r.denied) return fail('Ferramenta de dono chamada por usuário comum', 'Não foi negada', 'Falha de permissão', 'Corrigir com urgência');
    const c = await registry.run('send_message', { to: '5500000000009', text: 'x' }, { isOwner: true, history: app.history });
    if (!c.needsConfirmation) return fail('Confirmação antes de enviar', 'Enviaria sem confirmar', 'Falha de confirmação', 'Corrigir com urgência');
    return ok('Admin só do dono; send_message negada a usuário comum e exige confirmação (nada foi enviado)');
  });

  await add('FERRAMENTAS', async () => {
    const av = await registry.availability(true); const bad = av.filter((x) => !x.ok);
    const inv = await registry.run('history_day', { day: 'qualquer coisa' }, { isOwner: true, history: app.history, chat: 'x' });
    if (inv.ok) return fail('Validação de parâmetros', 'Parâmetro inválido foi aceito', 'Schema', 'Reportar');
    return bad.length ? warn(`${av.length - bad.length}/${av.length} ferramentas disponíveis; validação de parâmetros OK`, bad.map((b) => `${b.name}: ${b.reason}`).join('; '), 'Dependência ausente', 'Instale o que foi indicado') : ok(`${av.length}/${av.length} ferramentas disponíveis; validação de parâmetros OK`);
  });

  await add('FIGURINHAS', async () => {
    if (!(await hasBinary('ffmpeg'))) return fail('ffmpeg', 'ffmpeg não encontrado', 'Não instalado', 'Termux: pkg install ffmpeg');
    if (!(await ffmpegHasEncoder('libwebp'))) return fail('Encoder WebP', 'ffmpeg sem libwebp', 'Build limitado do ffmpeg', 'Reinstale o ffmpeg completo');
    const f = media.tmp('png'); await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=s=300x200:d=1', '-frames:v', '1', f]);
    const w = await media.imageToSticker(fs.readFileSync(f)); const png = await media.webpToPng(w);
    if (Media.sniff(w) !== 'webp' || Media.sniff(png) !== 'png') return fail('Imagem→WebP→PNG', 'Saída inválida', 'ffmpeg', 'Reinstale o ffmpeg');
    const v = media.tmp('mp4'); await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=s=200x200:d=1:r=10', '-pix_fmt', 'yuv420p', v]);
    const an = await media.videoToSticker(fs.readFileSync(v));
    if (!Media.isAnimatedWebp(an)) return warn('Imagem→WebP→PNG OK', 'Figurinha animada não saiu animada', 'libwebp_anim ausente', 'Atualize o ffmpeg');
    return ok(`Imagem→figurinha 512×512→PNG e vídeo→figurinha animada (${an.length} B) funcionam`);
  });

  await add('IMAGENS / VISÃO', async () => {
    if (!(await hasBinary('ffmpeg'))) return fail('Pré-processamento', 'ffmpeg ausente', 'Não instalado', 'pkg install ffmpeg');
    const f = media.tmp('png'); await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=2000x1000:d=1', '-frames:v', '1', f]);
    const j = await media.toJpegForVision(fs.readFileSync(f));
    if (Media.sniff(j) !== 'jpg') return fail('Redução para JPEG', 'Saída inválida', 'ffmpeg', 'Reinstale');
    // chamada real de visão: imagem 100% vermelha
    const r = await llm.chat([{ role: 'user', content: [{ type: 'text', text: 'Qual a cor predominante? Responda uma palavra em português.' }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${j.toString('base64')}` } }] }], { maxTokens: 20 }).catch((e) => ({ err: e }));
    if (r.err) return warn('Pré-processamento OK', `Modelo de visão indisponível: ${r.err.message}`, 'Nenhum provedor gratuito com visão ativo agora', 'Adicione uma chave de provedor com visão (ex.: Gemini) no FreeLLMAPI');
    return /vermelh/i.test(r.text) ? ok(`Visão real respondeu corretamente ("${r.text.slice(0, 30)}")`) : warn('Visão respondeu', `Resposta inesperada: "${r.text.slice(0, 40)}"`, 'Modelo sem visão real ou impreciso', 'Escolha outro modelo com visão');
  });

  await add('ÁUDIO', async () => {
    if (!(await hasBinary('ffmpeg'))) return fail('ffmpeg', 'ffmpeg ausente', 'Não instalado', 'pkg install ffmpeg');
    if (!(await ffmpegHasEncoder('libopus'))) return fail('Encoder Opus', 'ffmpeg sem libopus', 'Build limitado', 'Reinstale o ffmpeg completo');
    const f = media.tmp('wav'); await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:d=1', f]);
    const o = await media.toOpusVoice(fs.readFileSync(f)); const m = await media.audioConvert(fs.readFileSync(f), 'mp3');
    if (Media.sniff(o) !== 'ogg' || Media.sniff(m) !== 'mp3') return fail('Conversões WAV→Opus/MP3', 'Saída inválida', 'ffmpeg', 'Reinstale');
    return ok('Conversão de formatos e voz Opus (PTT) OK');
  });

  await add('TRANSCRIÇÃO E VOZ', async () => {
    let speech; try { speech = await app.helpers.synth('Teste de áudio do sistema Jarvis.'); } catch (e) { return warn('Síntese de voz', e.message, 'TTS gratuito indisponível no FreeLLMAPI e sem espeak local', 'Instale espeak (pkg install espeak) ou adicione provedor com TTS'); }
    if (Media.sniff(speech) !== 'ogg') return fail('Síntese de voz', 'Saída não é OGG/Opus', 'ffmpeg', 'Reinstale');
    let text; try { text = await app.helpers.transcribe(speech); } catch (e) { return warn('Voz gerada com sucesso', e.message, 'Sem provedor de transcrição gratuito nem WHISPER_CMD', 'Configure transcrição no FreeLLMAPI ou whisper.cpp local'); }
    return /teste|[aá]udio|jarvis|sistema/i.test(text) ? ok(`Ida e volta real (voz → texto): "${text.slice(0, 50)}"`) : warn('Voz→texto executado', `Transcrição divergente: "${text.slice(0, 50)}"`, 'Modelo de transcrição impreciso', 'Teste outro provedor');
  });

  await add('MÚSICAS E JOGOS', async () => {
    const m = await registry.run('music_search', { query: 'Legião Urbana Tempo Perdido', platform: 'todas' }, { isOwner: true, history: app.history });
    if (!m.ok || !/youtube\.com\/results/.test(m.text) || !/spotify\.com/.test(m.text)) return fail('Geração de links', 'Links ausentes', 'Bug', 'Reportar');
    const g = await registry.run('game_search', { query: 'Hades' }, { isOwner: true, history: app.history });
    return g.ok ? ok('Links de música gerados e busca real de jogos (Steam) funcionando') : warn('Links de música OK', `Steam: ${g.error}`, 'Sem internet ou API fora do ar', 'Verifique a conexão');
  });

  await add('PESQUISA NA INTERNET', async () => {
    try { await assertPublicUrl('http://127.0.0.1/'); return fail('Proteção SSRF', 'localhost foi aceito', 'Bug de segurança', 'Corrigir com urgência'); } catch { /* esperado */ }
    const r = await registry.run('web_search', { query: 'Campina Grande Paraíba' }, { isOwner: true, history: app.history });
    return r.ok ? ok('SSRF bloqueado e pesquisa real devolveu resultados') : warn('SSRF bloqueado (OK)', `Busca real: ${r.error}`, 'Sem internet, bloqueio do DuckDuckGo ou formato alterado', 'Verifique a rede; tente novamente depois');
  });

  await add('DEPENDÊNCIAS', async () => {
    const major = Number(process.versions.node.split('.')[0]);
    if (major < 22) return fail('Versão do Node', `Node ${process.versions.node}`, 'Muito antigo', 'Instale Node 22+ (pkg install nodejs-lts)');
    let sharp = 'ausente (opcional)'; try { await import('sharp'); sharp = 'presente'; } catch { /* opcional */ }
    let baileys = true; try { await import('baileys'); } catch { baileys = false; }
    if (!baileys) return fail('Biblioteca baileys', 'não instalada', 'npm install não executado', 'Rode npm install');
    return ok(`Node ${process.versions.node}, node:sqlite, baileys presentes; sharp ${sharp}`);
  });

  for (const db of temporaryDbs) {
    try { db.close(); } catch { /* já fechado */ }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  return M;
}

export function formatAudit(modules) {
  const sym = (s) => ({ ok: 'ok', warn: 'warn', fail: 'fail' }[s] || 'fail');
  const pass = modules.filter((m) => m.status === 'ok').length;
  const lines = ['╔══ SYSTEM DIAGNOSTICS ══╗', '◈ J.A.R.V.I.S.'];
  for (const m of modules) lines.push(`${mark(sym(m.status))} ${m.name}`);
  lines.push(`RESULTADO: ${pass}/${modules.length} APROVADOS.`, 'DIAGNÓSTICO CONCLUÍDO.', '╚═════════════════════════╝', '');
  const probs = modules.filter((m) => m.status !== 'ok');
  if (probs.length) lines.push('◈ DETALHES');
  for (const m of probs) lines.push(`\n${mark(sym(m.status))} ${m.name}`, `  Teste: ${m.test || '—'}`, `  Erro: ${m.error || '—'}`, `  Causa provável: ${m.cause || '—'}`, `  Correção: ${m.fix || '—'}`);
  const oks = modules.filter((m) => m.status === 'ok');
  if (oks.length) lines.push('', '◈ TESTES APROVADOS', ...oks.map((m) => `• ${m.name}: ${m.test} (${m.ms} ms)`));
  return lines.join('\n');
}

export async function runAudit(app) {
  return '```\n' + formatAudit(await auditModules(app)) + '\n```';
}