// Configuração central: lê .env (sem dependências) e expõe um objeto imutável.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function parseEnv(text) {
  const out = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 1) continue;
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[line.slice(0, i).trim()] = v;
  }
  return out;
}

const csv = (v, d) => String(v ?? d).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
const clampNum = (v, d, min, max) => { const n = Number(v); return Number.isFinite(n) && v !== '' && v != null ? Math.min(max, Math.max(min, n)) : d; };
const cleanHttpUrl = (v) => { try { const u = new URL(String(v || '')); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.origin + u.pathname.replace(/\/+$/, '') : ''; } catch { return ''; } };
const cleanHttpsUrl = (v) => { const url = cleanHttpUrl(v); return url.startsWith('https://') ? url : ''; };

export function onlyDigits(s) { return String(s ?? '').replace(/\D/g, ''); }

export function loadConfig(env = process.env, root = ROOT) {
  let fileEnv = {};
  const envPath = path.join(root, '.env');
  if (fs.existsSync(envPath)) fileEnv = parseEnv(fs.readFileSync(envPath, 'utf8'));
  const e = { ...fileEnv, ...env }; // variáveis reais do ambiente têm prioridade
  const abs = (p, d) => path.resolve(root, p || d);
  return Object.freeze({
    root,
    ownerNumber: onlyDigits(e.OWNER_NUMBER),
    ownerLids: String(e.OWNER_LIDS || '').split(',').map(onlyDigits).filter(Boolean),
    tz: e.TZ || 'America/Fortaleza',
    llm: Object.freeze({
      baseUrl: (e.FREELLM_BASE_URL || 'http://127.0.0.1:3001/v1').replace(/\/+$/, ''),
      apiKey: e.FREELLM_API_KEY || '',
      model: e.LLM_MODEL || 'auto',
      timeoutMs: Number(e.LLM_TIMEOUT_MS) || 60000,
      providersFile: abs(e.LLM_PROVIDERS_FILE, 'config/providers.json'),
    }),
    dataDir: abs(e.DATA_DIR, 'data'),
    authDir: abs(e.AUTH_DIR, 'auth'),
    memoryDir: abs(e.MEMORY_DIR, 'memory'),
    tempDir: abs(e.TEMP_DIR, 'temp'),
    logsDir: abs(e.LOGS_DIR, 'logs'),
    menuGifPath: abs(e.MENU_GIF_PATH, 'midia/jarvis.gif'),
    channelUrl: cleanHttpsUrl(e.CHANNEL_URL),
    channelTitle: e.CHANNEL_TITLE || 'Jarvis Bot',
    channelBody: e.CHANNEL_BODY || 'Acesse o canal para atualizações, novidades e documentação do projeto.',
    mediaApiBaseUrl: String(e.MEDIA_API_BASE_URL || 'https://vexapi.com.br').replace(/\/+$/, ''),
    mediaApiKey: e.MEDIA_API_KEY || '',
    downloads: Object.freeze({
      providers: csv(e.DOWNLOAD_PROVIDERS, 'ytdlp,cobalt,vex'),
      ytdlpPath: e.YTDLP_PATH || 'yt-dlp',
      ytdlpJsRuntime: e.YTDLP_JS_RUNTIME === undefined ? 'node' : String(e.YTDLP_JS_RUNTIME).trim(),
      ytdlpCookies: e.YTDLP_COOKIES_FILE ? path.resolve(root, e.YTDLP_COOKIES_FILE) : '',
      ffmpegPath: e.FFMPEG_PATH || 'ffmpeg',
      maxBytes: Math.round(clampNum(e.DOWNLOAD_MAX_MB, 20, 1, 100) * 1024 * 1024),
      maxHeight: Math.round(clampNum(e.DOWNLOAD_MAX_HEIGHT, 1080, 144, 2160)),
      infoTimeoutMs: Math.round(clampNum(e.DOWNLOAD_INFO_TIMEOUT_S, 60, 10, 300) * 1000),
      downloadTimeoutMs: Math.round(clampNum(e.DOWNLOAD_TIMEOUT_S, 240, 30, 1800) * 1000),
      sessionTtlMs: Math.round(clampNum(e.DOWNLOAD_SESSION_MIN, 5, 1, 30) * 60000),
      concurrency: Math.round(clampNum(e.DOWNLOAD_CONCURRENCY, 1, 1, 3)),
      extraDomains: e.DOWNLOAD_EXTRA_DOMAINS === undefined ? Object.freeze(['twitter.com', 'x.com', 'facebook.com', 'fb.watch', 'reddit.com', 'vimeo.com', 'pinterest.com', 'pin.it', 'soundcloud.com', 'dailymotion.com', 'twitch.tv']) : Object.freeze(csv(e.DOWNLOAD_EXTRA_DOMAINS, '')),
      cobaltUrl: cleanHttpUrl(e.COBALT_API_URL),
      cobaltKey: e.COBALT_API_KEY || '',
    }),
    defaultPoints: Number.isFinite(Number(e.DEFAULT_POINTS)) ? Math.max(0, Math.floor(Number(e.DEFAULT_POINTS))) : 5,
    waBrowser: e.WA_BROWSER || '', // opcional, só diagnóstico de pareamento: macOS | ubuntu | windows
    whisperCmd: e.WHISPER_CMD || '',
    whisperModel: e.WHISPER_MODEL || '',
  });
}
