// Gerenciador central: detecta a plataforma, consulta a mídia, apresenta opções reais, baixa e entrega, com fallback.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createDetector, PLATFORM_LABEL } from './platforms.js';
import { fmtBytes, fmtDuration, cleanName, MIME } from './format.js';
import { fetchSmallBuffer } from './http.js';

export class DownloadError extends Error {
  constructor(message, { retryable = false } = {}) { super(message); this.retryable = retryable; }
}
const AUDIO_EXT = new Set(['mp3', 'm4a', 'ogg', 'opus', 'wav']);

export class DownloadManager {
  constructor({ cfg, providers, fetchImpl = fetch, logger = console, now = () => Date.now() }) {
    this.cfg = cfg.downloads; this.tempDir = cfg.tempDir; this.logger = logger; this.now = now; this.fetchImpl = fetchImpl;
    this.detector = createDetector(this.cfg.extraDomains);
    const byName = new Map(providers.map((p) => [p.name, p]));
    this.providers = this.cfg.providers.map((n) => byName.get(n)).filter(Boolean);
    this.sessions = new Map();
    this.running = 0; this.waiters = [];
    fs.mkdirSync(this.tempDir, { recursive: true });
    this.cleanupStale();
  }

  // ---------- utilidades ----------
  extractUrl(text) { return this.detector.extract(text); }
  cleanupStale(maxAgeMs = 3600_000) {
    try {
      for (const n of fs.readdirSync(this.tempDir)) {
        if (!n.startsWith('dl-')) continue;
        const p = path.join(this.tempDir, n);
        if (this.now() - fs.statSync(p).mtimeMs > maxAgeMs) fs.rmSync(p, { recursive: true, force: true });
      }
    } catch { /* pasta ainda não existe */ }
  }

  async status() {
    const list = [];
    for (const p of this.providers) { let a; try { a = await p.available(); } catch (e) { a = { ok: false, reason: e.message }; } list.push({ name: p.name, ok: !!a.ok, reason: a.reason || '', version: a.version || '' }); }
    return { ok: list.some((p) => p.ok), providers: list };
  }
  async availability() {
    const s = await this.status();
    return s.ok ? { ok: true } : { ok: false, reason: `nenhum provedor disponível (${s.providers.map((p) => `${p.name}: ${p.reason}`).join('; ')})` };
  }

  async withSlot(fn) {
    if (this.running >= this.cfg.concurrency) await new Promise((r) => this.waiters.push(r));
    this.running++;
    try { return await fn(); } finally { this.running--; this.waiters.shift()?.(); }
  }

  async usable(platform, need) {
    const out = [];
    for (const p of this.providers) {
      if (!p.supports(platform) || (need === 'info' ? !p.canInfo : !p.canDownload)) continue;
      try { if ((await p.available()).ok) out.push(p); } catch { /* ignora */ }
    }
    return out;
  }

  // ---------- consulta ----------
  async inspect(hit) {
    const { url, platform } = hit; const errors = [];
    for (const p of await this.usable(platform, 'info')) {
      try {
        const info = await p.info(url);
        if (!info.options.length) throw new Error(info.omitted ? `todas as qualidades passam do limite de ${fmtBytes(this.cfg.maxBytes)}` : 'nenhum formato disponível');
        return { ...info, platform, url, limited: false };
      } catch (e) { errors.push(`${p.name}: ${e.message}`); this.logger.warn?.(`[downloads] info ${p.name}: ${e.message}`); }
    }
    // Sem ficha: oferece apenas o que os provedores de reserva realmente sabem fazer, avisando que faltam detalhes.
    const caps = new Map();
    for (const p of await this.usable(platform, 'download')) for (const c of p.capabilities?.(platform) || []) if (!caps.has(c.id)) caps.set(c.id, c);
    if (caps.size) return { provider: null, platform, url, title: null, author: null, duration: null, thumbnail: null, options: [...caps.values()], omitted: 0, itemCount: 1, limited: true, errors };
    throw new DownloadError(errors.length ? errors[0].replace(/^[a-z]+: /, '') : 'Nenhum provedor de download está disponível agora.');
  }

  card(info) {
    const L = [`◈ MÍDIA ENCONTRADA — ${PLATFORM_LABEL[info.platform] || 'Web'}`];
    if (info.title) L.push(`Título: ${info.title.slice(0, 120)}`);
    if (info.author) L.push(`Autor: ${info.author.slice(0, 80)}`);
    const d = fmtDuration(info.duration); if (d) L.push(`Duração: ${d}`);
    if (info.itemCount > 1) L.push(`Mídias no post: ${info.itemCount} (todas serão enviadas)`);
    if (info.limited) L.push('Não consegui ler título e qualidades; as opções vêm dos serviços de reserva.');
    L.push('', `Qualidades disponíveis: ${info.options.length}`);
    info.options.forEach((o) => L.push(`• ${o.label}${o.sizeBytes ? ` — ~${fmtBytes(o.sizeBytes)}` : ''}`));
    if (info.omitted) L.push(`(${info.omitted} qualidade(s) omitida(s) por passarem de ${fmtBytes(this.cfg.maxBytes)})`);
    L.push('', 'Toque em 📋 Ver lista para selecionar a qualidade. Você também pode enviar “cancelar”.');
    L.push(`Seleção válida por ${Math.round(this.cfg.sessionTtlMs / 60000)} min.`);
    return L.join('\n');
  }

  // Cria a sessão e devolve texto + prévia (quando houver) para o handler enviar.
  async offer(key, hit) {
    const info = await this.inspect(hit);
    this.sessions.set(key, { info, expires: this.now() + this.cfg.sessionTtlMs });
    let thumb = null;
    if (info.thumbnail) { try { thumb = (await fetchSmallBuffer(info.thumbnail, { fetchImpl: this.fetchImpl })).buffer; } catch (e) { this.logger.warn?.('[downloads] prévia indisponível:', e.message); } }
    return { text: this.card(info), thumb, info };
  }

  // ---------- resposta do usuário ----------
  session(key) {
    const s = this.sessions.get(key);
    if (!s) return null;
    // Um download em andamento não expira enquanto o arquivo está sendo preparado/enviado.
    if (!s.processing && s.expires < this.now()) { this.sessions.delete(key); return null; }
    return s;
  }
  hasSession(key) { return !!this.session(key); }
  isProcessing(key) { return !!this.session(key)?.processing; }
  cancel(key) {
    const s = this.session(key);
    if (!s || s.processing) return false;
    this.sessions.delete(key);
    return true;
  }
  complete(key) {
    const s = this.sessions.get(key);
    if (!s?.processing) return false;
    this.sessions.delete(key);
    return true;
  }

  interpret(key, text) {
    const s = this.session(key); if (!s) return null;
    const t = String(text || '').trim().toLowerCase();
    const opts = s.info.options;
    if (/^(cancelar|cancela|cancel|n[aã]o|nao|n)$/.test(t)) return { type: 'cancel' };
    if (/^\d{1,2}$/.test(t)) { const o = opts[Number(t) - 1]; return o ? { type: 'choice', optionId: o.id } : { type: 'invalid', max: opts.length }; }
    if (/^(mp3|[aá]udio|m[uú]sica)$/.test(t)) { const o = opts.find((x) => x.kind === 'audio'); return o ? { type: 'choice', optionId: o.id } : { type: 'invalid', max: opts.length }; }
    if (/^(mp4|v[ií]deo|video)$/.test(t)) { const o = opts.find((x) => x.kind === 'video'); return o ? { type: 'choice', optionId: o.id } : { type: 'invalid', max: opts.length }; }
    const h = /^(\d{3,4})p?$/.exec(t);
    if (h) { const o = opts.find((x) => x.height === Number(h[1])); return o ? { type: 'choice', optionId: o.id } : { type: 'invalid', max: opts.length }; }
    return null;
  }

  // ---------- download ----------
  async fulfil(key, optionId) {
    const s = this.session(key); if (!s) throw new DownloadError('Esta seleção expirou. Envie o link novamente.');
    if (s.processing) throw new DownloadError('Este download já está em andamento.');
    const { info } = s; const option = info.options.find((o) => o.id === optionId);
    if (!option) throw new DownloadError('Opção inválida.');
    s.processing = true;
    try {
      // A sessão fica bloqueada até Handler.complete() confirmar o fim da tentativa de envio.
      return await this.run(info, option);
    } catch (e) {
      if (e.retryable) {
        s.processing = false;
        s.expires = this.now() + this.cfg.sessionTtlMs; // permite escolher uma qualidade menor
      } else {
        this.sessions.delete(key);
      }
      throw e;
    }
  }

  async run(info, option) {
    return this.withSlot(async () => {
      const dir = path.join(this.tempDir, `dl-${crypto.randomBytes(6).toString('hex')}`);
      fs.mkdirSync(dir, { recursive: true });
      try {
        const ordered = [];
        const main = this.providers.find((p) => p.name === info.provider); if (main) ordered.push(main);
        for (const p of await this.usable(info.platform, 'download')) if (!ordered.includes(p)) ordered.push(p);
        if (!ordered.length) throw new DownloadError('Nenhum provedor de download está disponível agora.');
        const errors = []; let tooBig = null;
        for (const p of ordered) {
          const sub = path.join(dir, p.name); fs.mkdirSync(sub, { recursive: true });
          try {
            const files = await p.download({ url: info.url, platform: info.platform, option, info, dir: sub });
            const big = files.find((f) => f.size > this.cfg.maxBytes);
            if (big) { tooBig = big.size; errors.push(`${p.name}: arquivo de ${fmtBytes(big.size)} acima do limite`); continue; }
            return this.deliverable(info, option, files);
          } catch (e) { errors.push(`${p.name}: ${e.message}`); this.logger.warn?.(`[downloads] ${p.name} falhou: ${e.message}`); }
        }
        if (tooBig || errors.some((m) => /limite de tamanho|max-filesize|acima do limite/i.test(m))) throw new DownloadError(`O arquivo passa do limite de ${fmtBytes(this.cfg.maxBytes)} do WhatsApp. Escolha uma qualidade menor ou o áudio.`, { retryable: true });
        throw new DownloadError(`Não consegui baixar agora. ${errors.map((m) => m.slice(0, 160)).join(' | ')}`);
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    });
  }

  deliverable(info, option, files) {
    const attachments = files.map((f, i) => {
      const buffer = fs.readFileSync(f.file); const mimetype = MIME[f.ext] || 'application/octet-stream';
      const name = cleanName(info.title, `midia_${i + 1}`, f.ext);
      if (f.kind === 'audio' && ['mp3', 'm4a', 'ogg', 'opus'].includes(f.ext)) return { type: 'audio', buffer, mimetype, fileName: name, ptt: false };
      if (f.kind === 'video' && f.ext === 'mp4') return { type: 'video', buffer, mimetype, fileName: name, caption: info.title ? info.title.slice(0, 200) : '' };
      if (f.kind === 'image' && ['jpg', 'png', 'webp'].includes(f.ext)) return { type: 'image', buffer, mimetype, caption: '' };
      return { type: 'document', buffer, mimetype, fileName: name }; // formatos que o WhatsApp pode não reproduzir seguem como arquivo
    });
    const total = files.reduce((n, f) => n + f.size, 0);
    return { text: `◈ Download concluído: ${option.label}${info.title ? ` — ${info.title.slice(0, 80)}` : ''} (${fmtBytes(total)}).`, attachments };
  }

  // ---------- uso direto (ferramenta do assistente) ----------
  async search(query) {
    for (const p of await this.usable('youtube', 'info')) if (p.search) return p.search(query);
    throw new DownloadError('A pesquisa exige o yt-dlp instalado.');
  }

  async quick({ query, format }) {
    let hit = this.detector.extract(query);
    if (!hit) {
      const results = await this.search(query);
      if (!results.length) throw new DownloadError('Nenhum resultado encontrado.');
      if (format === 'pesquisar') return { text: 'Resultados:\n' + results.map((r, i) => `${i + 1}. ${r.title}${r.author ? ` — ${r.author}` : ''}${r.duration ? ` (${fmtDuration(r.duration)})` : ''}\n${r.url}`).join('\n') };
      hit = this.detector.extract(results[0].url);
    }
    const info = await this.inspect(hit);
    if (format === 'pesquisar') return { text: this.card(info) };
    const option = info.options.find((o) => o.kind === (format === 'mp3' ? 'audio' : 'video'));
    if (!option) throw new DownloadError(`Este link não oferece ${format === 'mp3' ? 'áudio' : 'vídeo'} nas condições atuais.`);
    return this.run(info, option);
  }
}
