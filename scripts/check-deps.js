import { loadConfig } from '../src/config.js';
import { hasBinary, ffmpegHasEncoder, findFont } from '../src/tools/media.js';
import fs from 'node:fs';

const cfg = loadConfig();
const rows = [];
const add = (name, ok, hint = '', required = true) => rows.push({ name, ok, hint, required });
add('Node >= 22.13', (() => { const [a, b] = process.versions.node.split('.').map(Number); return a > 22 || (a === 22 && b >= 13); })(), `versão atual ${process.versions.node} — Termux: pkg install nodejs-lts`);
try { await import('node:sqlite'); add('node:sqlite', true); } catch { add('node:sqlite', false, 'Atualize o Node'); }
for (const m of ['baileys', 'pino', 'qrcode-terminal', '@hapi/boom']) { try { await import(m); add(`pacote ${m}`, true); } catch { add(`pacote ${m}`, false, 'rode: npm install'); } }
try { await import('sharp'); add('pacote sharp (opcional)', true, '', false); } catch { add('pacote sharp (opcional)', false, 'não é necessário: o ffmpeg faz as figurinhas', false); }
const ff = await hasBinary('ffmpeg');
add('ffmpeg', ff, 'Termux: pkg install ffmpeg');
if (ff) { add('ffmpeg: libwebp (figurinhas)', await ffmpegHasEncoder('libwebp'), 'reinstale o ffmpeg'); add('ffmpeg: libopus (voz)', await ffmpegHasEncoder('libopus'), 'reinstale o ffmpeg'); }
{ const { YtDlpProvider } = await import('../src/downloads/providers/ytdlp.js'); const y = await new YtDlpProvider({ cfg }).available(); add('yt-dlp (downloads, opcional)', y.ok, y.reason || 'Termux: pkg install python && pip install -U yt-dlp', false); }
add('fonte TTF (figurinha com texto)', !!findFont(), 'Termux: pkg install fontconfig ttf-dejavu ou defina FONT_FILE', false);
add('espeak (voz local, opcional)', (await hasBinary('espeak-ng')) || (await hasBinary('espeak')), 'Termux: pkg install espeak', false);
add('.env com OWNER_NUMBER', /^\d{10,15}$/.test(cfg.ownerNumber), 'rode: npm run setup');
add('FREELLM_API_KEY', !!cfg.llm.apiKey, 'copie a chave unificada do dashboard do FreeLLMAPI', false);
for (const f of ['SOBRE_MIM.md', 'PERSONALIDADE.md', 'PREFERENCIAS.md', 'INSTRUCOES.md']) add(`memory/${f}`, fs.existsSync(`${cfg.memoryDir}/${f}`), 'restaure do pacote');
try { const r = await fetch(`${cfg.llm.baseUrl.replace(/\/v1$/, '')}/v1/models`, { headers: cfg.llm.apiKey ? { Authorization: `Bearer ${cfg.llm.apiKey}` } : {}, signal: AbortSignal.timeout(5000) }); add('FreeLLMAPI responde', r.ok, `HTTP ${r.status} — confira URL/chave`, false); } catch (e) { add('FreeLLMAPI responde', false, `sem resposta em ${cfg.llm.baseUrl} — suba o servidor`, false); }
let bad = 0;
for (const r of rows) { console.log(`${r.ok ? '[✓]' : r.required ? '[✗]' : '[!]'} ${r.name}${r.ok ? '' : ` — ${r.hint}`}`); if (!r.ok && r.required) bad++; }
console.log(bad ? `\n${bad} item(ns) obrigatório(s) pendente(s).` : '\nTudo obrigatório está OK.');
process.exit(bad ? 1 : 0);
