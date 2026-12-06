// Provedor principal: yt-dlp local. Sem cota de API e sem chave. Argumentos sempre em array (sem shell).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { run as runBinary } from '../../tools/media.js';

const MAX_JSON_BYTES = 25 * 1024 * 1024;
const MEDIA_EXT = new Set(['mp3', 'm4a', 'mp4', 'webm', 'mkv', 'ogg', 'opus', 'wav', 'jpg', 'jpeg', 'png', 'webp']);
const IMAGE_EXT = new Set(['jpg', 'jpeg', 'png', 'webp']);
const has = (c) => c && c !== 'none';

function spawnCollect(cmd, args, { timeoutMs, spawnImpl = spawn, maxStdout = MAX_JSON_BYTES }) {
  return new Promise((resolve, reject) => {
    let p;
    try { p = spawnImpl(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { reject(e); return; }
    const out = []; const err = []; let n = 0; let done = false;
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); fn(v); };
    const timer = setTimeout(() => { p.kill('SIGKILL'); finish(reject, new Error('yt-dlp: tempo esgotado.')); }, timeoutMs);
    p.stdout.on('data', (d) => { n += d.length; if (n > maxStdout) { p.kill('SIGKILL'); finish(reject, new Error('yt-dlp: resposta grande demais.')); } else out.push(d); });
    p.stderr.on('data', (d) => { err.push(d); if (err.length > 200) err.shift(); });
    p.on('error', (e) => finish(reject, e.code === 'ENOENT' ? new Error('yt-dlp não está instalado (Termux: pip install -U yt-dlp).') : e));
    p.on('close', (code) => {
      const stderr = Buffer.concat(err).toString('utf8').slice(-800);
      if (code === 0) finish(resolve, { stdout: Buffer.concat(out).toString('utf8'), stderr });
      else finish(reject, Object.assign(new Error(friendlyError(stderr)), { stderr }));
    });
  });
}

// Traduz erros comuns do yt-dlp sem expor a linha de comando.
export function friendlyError(stderr) {
  const s = String(stderr || '');
  if (/no such option|unrecognized arguments|usage: yt-dlp/i.test(s)) return 'Versão do yt-dlp desatualizada. Atualize com: pip install -U yt-dlp';
  if (/sign in to confirm|confirm you.re not a bot|cookies/i.test(s)) return 'A plataforma exigiu login/verificação para este conteúdo.';
  if (/private|login required|requires login|not available|unavailable|removed/i.test(s)) return 'Conteúdo privado, removido ou indisponível.';
  if (/unsupported url/i.test(s)) return 'Plataforma/link não suportado pelo yt-dlp.';
  if (/larger than max-filesize|file is larger/i.test(s)) return 'Arquivo acima do limite de tamanho.';
  if (/http error 429|too many requests/i.test(s)) return 'A plataforma limitou temporariamente os pedidos (tente mais tarde).';
  if (/http error 403/i.test(s)) return 'A plataforma bloqueou o acesso (HTTP 403).';
  const last = s.split('\n').map((l) => l.trim()).filter(Boolean).pop() || '';
  return `yt-dlp falhou${last ? `: ${last.replace(/^ERROR:\s*/i, '').slice(0, 160)}` : '.'}`;
}

export function buildOptions(entry, { hasFfmpeg, maxBytes, maxHeight }) {
  const formats = (entry.formats || []).filter(Boolean);
  const size = (f) => Number(f.filesize || f.filesize_approx) || 0;
  const options = []; let omitted = 0;

  const audioOnly = formats.filter((f) => !has(f.vcodec) && has(f.acodec));
  const bestAudioSize = Math.max(0, ...audioOnly.map(size));
  const anyAudio = formats.some((f) => has(f.acodec));
  if (hasFfmpeg && anyAudio) options.push({ id: 'audio', kind: 'audio', label: 'MP3 (áudio)', sizeBytes: bestAudioSize || null });
  else if (audioOnly.length) options.push({ id: 'audio', kind: 'audio', label: `Áudio original (${audioOnly[audioOnly.length - 1].ext || 'm4a'})`, sizeBytes: bestAudioSize || null });

  const videoFormats = formats.filter((f) => has(f.vcodec) && Number(f.height) > 0);
  const heights = [...new Set(videoFormats.map((f) => Number(f.height)))].filter((h) => h <= maxHeight).sort((a, b) => b - a);
  const videoOpts = [];
  for (const h of heights) {
    const at = videoFormats.filter((f) => Number(f.height) === h);
    const usable = hasFfmpeg ? at : at.filter((f) => has(f.acodec)); // sem ffmpeg não há junção de vídeo+áudio
    if (!usable.length) continue;
    const progressive = usable.some((f) => has(f.acodec));
    const vs = Math.max(0, ...usable.map(size));
    const est = vs ? vs + (progressive ? 0 : bestAudioSize) : 0;
    if (est && est > maxBytes) { omitted++; continue; }
    videoOpts.push({ id: `video:${h}`, kind: 'video', height: h, label: `MP4 ${h}p`, sizeBytes: est || null });
  }
  options.push(...videoOpts.slice(0, 5));

  const playable = formats.some((f) => has(f.vcodec) && (hasFfmpeg || has(f.acodec))); // sem ffmpeg, vídeo mudo não é oferecido
  if (!videoOpts.length && !omitted && playable) options.push({ id: 'video:best', kind: 'video', height: null, label: 'Vídeo (melhor qualidade)', sizeBytes: null });
  if (!formats.length && entry.url && IMAGE_EXT.has(String(entry.ext || '').toLowerCase())) options.push({ id: 'image', kind: 'image', label: 'Imagem', sizeBytes: null });
  if (!formats.length && entry.url && !options.length && entry.ext) options.push({ id: 'video:best', kind: 'video', height: null, label: 'Mídia (melhor qualidade)', sizeBytes: null });
  return { options, omitted };
}

export class YtDlpProvider {
  constructor({ cfg, spawnImpl = spawn, hasFfmpeg = null }) {
    this.name = 'ytdlp'; this.canInfo = true; this.canDownload = true;
    this.cfg = cfg.downloads; this.spawnImpl = spawnImpl;
    this._forcedFfmpeg = typeof hasFfmpeg === 'boolean' ? hasFfmpeg : null; // usado nos testes
    this._ff = false; this._ffAt = 0; this._okAt = 0; this._ok = null;
  }

  supports() { return true; }

  async ffmpeg() {
    if (this._forcedFfmpeg !== null) return this._forcedFfmpeg;
    if (this._ffAt && Date.now() - this._ffAt < 300_000) return this._ff;
    try { await runBinary(this.cfg.ffmpegPath, ['-version'], { timeoutMs: 5000 }); this._ff = true; } catch { this._ff = false; }
    this._ffAt = Date.now(); return this._ff;
  }

  async available() {
    if (this._ok && Date.now() - this._okAt < 60_000) return this._ok;
    try {
      const { stdout } = await spawnCollect(this.cfg.ytdlpPath, ['--version'], { timeoutMs: 8000, spawnImpl: this.spawnImpl, maxStdout: 4096 });
      this._ok = { ok: true, version: stdout.trim() };
    } catch (e) { this._ok = { ok: false, reason: e.message }; }
    this._okAt = Date.now(); return this._ok;
  }

  common(url) {
    const a = ['--no-warnings', '--no-playlist', '--playlist-items', '1:3', '--use-extractors', 'default,-generic', '--socket-timeout', '20', '--no-cache-dir', '--ignore-config'];
    if (this.cfg.ytdlpCookies) a.push('--cookies', this.cfg.ytdlpCookies);
    return a;
  }

  // O YouTube exige um runtime JavaScript externo; tentamos informar o Node e, se a versão não conhecer a opção, repetimos sem ela.
  async exec(args, url, opts) {
    const isYt = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i.test(new URL(url).hostname);
    const withJs = isYt && this.cfg.ytdlpJsRuntime ? ['--js-runtimes', this.cfg.ytdlpJsRuntime] : [];
    try { return await spawnCollect(this.cfg.ytdlpPath, [...args, ...withJs, '--', url], { ...opts, spawnImpl: this.spawnImpl }); } catch (e) {
      if (withJs.length && /no such option|unrecognized arguments/i.test(e.stderr || '')) return spawnCollect(this.cfg.ytdlpPath, [...args, '--', url], { ...opts, spawnImpl: this.spawnImpl });
      throw e;
    }
  }

  async info(url) {
    const { stdout } = await this.exec(['--dump-single-json', '--skip-download', ...this.common(url)], url, { timeoutMs: this.cfg.infoTimeoutMs });
    let j; try { j = JSON.parse(stdout); } catch { throw new Error('yt-dlp devolveu dados ilegíveis.'); }
    const entries = j._type === 'playlist' ? (j.entries || []).filter(Boolean) : [j];
    if (!entries.length) throw new Error('Nenhuma mídia encontrada neste link.');
    const first = entries[0];
    const thumbs = Array.isArray(first.thumbnails) ? first.thumbnails.filter((t) => t?.url) : [];
    const thumbnail = first.thumbnail || thumbs.at(-1)?.url || j.thumbnail || null;
    const { options, omitted } = buildOptions(first, { hasFfmpeg: await this.ffmpeg(), maxBytes: this.cfg.maxBytes, maxHeight: this.cfg.maxHeight });
    return {
      provider: this.name, title: first.title || j.title || null, author: first.uploader || first.channel || first.creator || j.uploader || null,
      duration: Number(first.duration) || null, thumbnail, options, omitted, itemCount: Math.min(entries.length, 3),
    };
  }

  async search(query, n = 3) {
    const q = String(query).replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
    if (!q) throw new Error('Pesquisa vazia.');
    const { stdout } = await spawnCollect(this.cfg.ytdlpPath, ['--no-warnings', '--flat-playlist', '--dump-single-json', '--socket-timeout', '20', '--no-cache-dir', '--ignore-config', '--', `ytsearch${n}:${q}`], { timeoutMs: this.cfg.infoTimeoutMs, spawnImpl: this.spawnImpl });
    const j = JSON.parse(stdout);
    return (j.entries || []).filter((e) => e?.id).map((e) => ({
      title: e.title || 'Sem título', author: e.uploader || e.channel || null, duration: Number(e.duration) || null,
      url: `https://www.youtube.com/watch?v=${encodeURIComponent(e.id)}`,
    }));
  }

  async download({ url, option, dir, info }) {
    const ff = await this.ffmpeg();
    const out = path.join(dir, '%(autonumber)s.%(ext)s');
    const args = [...this.common(url), '--max-filesize', String(this.cfg.maxBytes), '--restrict-filenames', '-o', out];
    if (option.kind === 'audio') {
      args.push('-f', 'bestaudio[ext=m4a]/bestaudio/best');
      if (ff) args.push('-x', '--audio-format', 'mp3', '--audio-quality', '0');
    } else if (option.kind === 'image') {
      args.push('-f', 'best');
    } else {
      const h = option.height || this.cfg.maxHeight;
      if (ff) args.push('-f', `bv*[height<=${h}]+ba/b[height<=${h}]/b`, '-S', 'vcodec:h264,acodec:m4a', '--merge-output-format', 'mp4');
      else args.push('-f', `b[height<=${h}][vcodec!=none][acodec!=none]/b[height<=${h}]`);
    }
    await this.exec(args, url, { timeoutMs: this.cfg.downloadTimeoutMs });
    const files = fs.readdirSync(dir).sort().map((name) => {
      const ext = path.extname(name).slice(1).toLowerCase(); const file = path.join(dir, name);
      return { file, ext, size: fs.statSync(file).size };
    }).filter((f) => MEDIA_EXT.has(f.ext) && f.size > 0);
    if (!files.length) throw new Error('O yt-dlp terminou sem gerar arquivo.');
    return files.slice(0, info?.itemCount || 1).map((f) => ({ ...f, kind: IMAGE_EXT.has(f.ext) ? 'image' : ['mp3', 'm4a', 'ogg', 'opus', 'wav'].includes(f.ext) ? 'audio' : 'video' }));
  }
}
