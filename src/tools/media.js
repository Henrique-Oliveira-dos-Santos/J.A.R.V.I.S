// Processamento de mídia via ffmpeg (argumentos em array — nunca passa por shell).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function run(cmd, args, { timeoutMs = 60000, input = null } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = []; const err = [];
    const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error(`${cmd}: tempo esgotado`)); }, timeoutMs);
    p.stdout.on('data', (d) => out.push(d)); p.stderr.on('data', (d) => err.push(d));
    p.on('error', (e) => { clearTimeout(timer); reject(e.code === 'ENOENT' ? new Error(`${cmd} não instalado`) : e); });
    p.on('close', (code) => {
      clearTimeout(timer);
      const stderr = Buffer.concat(err).toString().slice(-400);
      code === 0 ? resolve({ stdout: Buffer.concat(out), stderr }) : reject(new Error(`${cmd} falhou (${code}): ${stderr}`));
    });
    if (input) p.stdin.end(input); else p.stdin.end();
  });
}

export async function hasBinary(cmd) {
  try { await run(cmd, ['-version'], { timeoutMs: 5000 }); return true; } catch (e) { return !/não instalado/.test(e.message) && e.message.includes('falhou') ? true : false; }
}

export async function ffmpegHasEncoder(name) {
  try { const { stdout } = await run('ffmpeg', ['-hide_banner', '-encoders'], { timeoutMs: 8000 }); return stdout.toString().includes(name); } catch { return false; }
}

export class Media {
  constructor(tempDir) { this.tempDir = tempDir; fs.mkdirSync(tempDir, { recursive: true }); }

  tmp(ext) { return path.join(this.tempDir, `${Date.now()}-${crypto.randomBytes(5).toString('hex')}.${ext.replace(/[^a-z0-9]/gi, '')}`); }

  async withFiles(inExt, buffer, outExt, argsFn, opts) {
    const inp = this.tmp(inExt); const out = this.tmp(outExt);
    try {
      fs.writeFileSync(inp, buffer);
      await run('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...argsFn(inp, out)], opts);
      return fs.readFileSync(out);
    } finally { for (const f of [inp, out]) fs.rmSync(f, { force: true }); }
  }

  static sniff(buf) {
    if (buf.length < 12) return 'bin';
    const h4 = buf.subarray(0, 4).toString('latin1');
    if (h4 === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
    if (buf[0] === 0x89 && h4.slice(1) === 'PNG') return 'png';
    if (buf[0] === 0xff && buf[1] === 0xd8) return 'jpg';
    if (h4 === 'GIF8') return 'gif';
    if (buf.subarray(4, 8).toString('latin1') === 'ftyp') return 'mp4';
    if (h4 === 'OggS') return 'ogg';
    if (h4 === 'RIFF') return 'wav';
    if (h4.startsWith('ID3') || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return 'mp3';
    if (h4 === '\x1aE\xdf\xa3') return 'webm';
    return 'bin';
  }

  static isAnimatedWebp(buf) { return Media.sniff(buf) === 'webp' && buf.includes(Buffer.from('ANIM')); }

  // Imagem -> figurinha WebP 512x512 (fundo transparente, sem distorcer). mode: 'fit' | 'crop'
  async imageToSticker(buffer, { mode = 'fit' } = {}) {
    const vf = mode === 'crop'
      ? 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=rgba'
      : 'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000';
    let q = 80;
    for (;;) {
      const out = await this.withFiles(Media.sniff(buffer), buffer, 'webp', (i, o) => ['-i', i, '-vf', vf, '-frames:v', '1', '-c:v', 'libwebp', '-lossless', '0', '-quality', String(q), o]);
      if (out.length <= 100_000 || q <= 30) return out;
      q -= 15;
    }
  }

  // GIF/vídeo curto -> figurinha animada (máx. 6 s, 15 fps, ≤ ~500 KB)
  async videoToSticker(buffer, { seconds = 6, mode = 'fit' } = {}) {
    const base = mode === 'crop' ? 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512' : 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000';
    let q = 60; let fps = 15;
    for (;;) {
      const out = await this.withFiles(Media.sniff(buffer), buffer, 'webp', (i, o) => ['-i', i, '-t', String(seconds), '-vf', `fps=${fps},${base},format=rgba`, '-an', '-c:v', 'libwebp_anim', '-loop', '0', '-lossless', '0', '-quality', String(q), '-preset', 'default', o], { timeoutMs: 120000 });
      if (out.length <= 500_000 || (q <= 25 && fps <= 8)) return out;
      q = Math.max(25, q - 15); fps = Math.max(8, fps - 3);
    }
  }

  async webpToPng(buffer) {
    return this.withFiles('webp', buffer, 'png', (i, o) => ['-i', i, '-frames:v', '1', o]);
  }

  async toOpusVoice(buffer) {
    return this.withFiles(Media.sniff(buffer) === 'bin' ? 'ogg' : Media.sniff(buffer), buffer, 'ogg', (i, o) => ['-i', i, '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '32k', '-application', 'voip', o]);
  }

  // WhatsApp apresenta GIF animado como vídeo MP4 com gifPlayback=true.
  async gifToMp4(buffer) {
    if (Media.sniff(buffer) !== 'gif') throw new Error('O arquivo de saudação não é um GIF válido.');
    if (buffer.length > 15 * 1024 * 1024) throw new Error('O GIF de saudação excede o limite de 15 MB.');
    return this.withFiles('gif', buffer, 'mp4', (i, o) => ['-i', i, '-vf', 'fps=15,scale=trunc(iw/2)*2:trunc(ih/2)*2', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', o], { timeoutMs: 90000 });
  }

  async audioConvert(buffer, format) {
    const f = { mp3: ['libmp3lame', 'mp3'], ogg: ['libopus', 'ogg'], wav: ['pcm_s16le', 'wav'], m4a: ['aac', 'm4a'] }[format];
    if (!f) throw new Error('Formato não suportado. Use: mp3, ogg, wav ou m4a.');
    return this.withFiles(Media.sniff(buffer) === 'bin' ? 'ogg' : Media.sniff(buffer), buffer, f[1], (i, o) => ['-i', i, '-vn', '-c:a', f[0], o]);
  }

  // Quadro de vídeo/figurinha animada -> PNG (para visão computacional)
  async firstFrame(buffer) {
    return this.withFiles(Media.sniff(buffer), buffer, 'png', (i, o) => ['-i', i, '-frames:v', '1', o]);
  }

  async toJpegForVision(buffer, maxSide = 1280) {
    return this.withFiles(Media.sniff(buffer), buffer, 'jpg', (i, o) => ['-i', i, '-frames:v', '1', '-vf', `scale='min(${maxSide},iw)':'min(${maxSide},ih)':force_original_aspect_ratio=decrease`, '-q:v', '4', o]);
  }

  // Figurinha personalizada: texto (via arquivo, sem interpolar no filtro) sobre imagem ou fundo liso.
  async textSticker(text, { buffer = null, color = 'white', bg = '0x1b1f3a' } = {}) {
    const font = findFont();
    if (!font) throw new Error('Nenhuma fonte encontrada para desenhar texto (no Termux: pkg install fontconfig-utils ttf-dejavu / noto-fonts).');
    const txt = this.tmp('txt'); fs.writeFileSync(txt, wrap(String(text).slice(0, 120), 14));
    const args = (inp, out) => (buffer
      ? ['-i', inp, '-vf', `scale=512:512:force_original_aspect_ratio=increase,crop=512:512,drawtext=fontfile=${font}:textfile=${txt}:fontcolor=${color}:fontsize=52:borderw=4:bordercolor=black:x=(w-text_w)/2:y=h-text_h-30,format=rgba`, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '80', out]
      : ['-f', 'lavfi', '-i', `color=c=${bg}:s=512x512`, '-vf', `drawtext=fontfile=${font}:textfile=${txt}:fontcolor=${color}:fontsize=56:borderw=3:bordercolor=black:x=(w-text_w)/2:y=(h-text_h)/2,format=rgba`, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '80', out]);
    try {
      if (buffer) return await this.withFiles(Media.sniff(buffer), buffer, 'webp', args);
      const out = this.tmp('webp');
      try { await run('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args(null, out)]); return fs.readFileSync(out); } finally { fs.rmSync(out, { force: true }); }
    } finally { fs.rmSync(txt, { force: true }); }
  }
}

function wrap(s, n) { return s.split(/\s+/).reduce((l, w) => { const last = l[l.length - 1]; if (last !== undefined && (last + ' ' + w).length <= n) l[l.length - 1] = last + ' ' + w; else l.push(w); return l; }, []).join('\n'); }

export function findFont() {
  const cands = [process.env.FONT_FILE, '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf',
    '/data/data/com.termux/files/usr/share/fonts/TTF/DejaVuSans-Bold.ttf', '/data/data/com.termux/files/usr/share/fonts/noto/NotoSans-Bold.ttf', '/system/fonts/Roboto-Bold.ttf', '/system/fonts/Roboto-Regular.ttf'].filter(Boolean);
  return cands.find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } }) || null;
}
