// Fallback opcional: instância PRÓPRIA do cobalt (COBALT_API_URL). Não gera ficha de mídia (a API não lista qualidades).
// Formato do pedido conforme a documentação pública da API v10 do cobalt; confirme com scripts/probe-providers.js.
import fs from 'node:fs';
import path from 'node:path';
import { requestJson, downloadToFile } from '../http.js';

const PLATFORMS = new Set(['youtube', 'tiktok', 'instagram', 'outros']);

export class CobaltProvider {
  constructor({ cfg, fetchImpl = fetch }) {
    this.name = 'cobalt'; this.canInfo = false; this.canDownload = true;
    this.cfg = cfg.downloads; this.fetchImpl = fetchImpl;
    this.origin = this.cfg.cobaltUrl ? new URL(this.cfg.cobaltUrl).origin : null;
  }

  supports(platform) { return PLATFORMS.has(platform); }
  async available() { return this.cfg.cobaltUrl ? { ok: true } : { ok: false, reason: 'COBALT_API_URL não configurada' }; }
  capabilities(platform) {
    if (!this.supports(platform)) return [];
    return [{ id: 'audio', kind: 'audio', label: 'MP3 (áudio)' }, { id: 'video:best', kind: 'video', height: null, label: 'Vídeo (melhor qualidade disponível)' }];
  }

  async download({ url, option, dir }) {
    const body = option.kind === 'audio'
      ? { url, downloadMode: 'audio', audioFormat: 'mp3', filenameStyle: 'basic' }
      : { url, downloadMode: 'auto', videoQuality: option.height ? String(option.height) : String(this.cfg.maxHeight), filenameStyle: 'basic' };
    const headers = this.cfg.cobaltKey ? { authorization: `Api-Key ${this.cfg.cobaltKey}` } : {};
    const r = await requestJson(`${this.cfg.cobaltUrl}/`, { method: 'POST', body, headers, fetchImpl: this.fetchImpl, allowOrigin: this.origin });
    if (r.status === 'error') throw new Error(`cobalt: ${r.error?.code || 'erro desconhecido'}`);
    if (r.status === 'picker') {
      const items = (r.picker || []).filter((p) => p?.url).slice(0, 3);
      if (!items.length) throw new Error('cobalt: nenhuma mídia no post.');
      const out = [];
      for (const [i, it] of items.entries()) out.push(await this.save(it.url, path.join(dir, `${i + 1}`), it.type === 'photo' ? 'image' : 'video'));
      return out;
    }
    if (!['tunnel', 'redirect'].includes(r.status) || !r.url) throw new Error(`cobalt: resposta não suportada (${r.status || 'sem status'}).`);
    return [await this.save(r.url, path.join(dir, '1'), option.kind, r.filename)];
  }

  async save(fileUrl, base, kind, filename = '') {
    const tmp = `${base}.part`;
    const { size, contentType } = await downloadToFile(fileUrl, tmp, { fetchImpl: this.fetchImpl, maxBytes: this.cfg.maxBytes, allowOrigin: this.origin });
    const ext = extFrom(filename, contentType, kind);
    const file = `${base}.${ext}`;
    fs.renameSync(tmp, file);
    return { file, ext, size, kind: ['jpg', 'png', 'webp'].includes(ext) ? 'image' : ['mp3', 'm4a', 'ogg', 'opus', 'wav'].includes(ext) ? 'audio' : 'video' };
  }
}

export function extFrom(filename, contentType, kind) {
  const byName = path.extname(String(filename || '')).slice(1).toLowerCase();
  if (['mp3', 'm4a', 'mp4', 'webm', 'ogg', 'opus', 'wav', 'jpg', 'jpeg', 'png', 'webp', 'mkv'].includes(byName)) return byName === 'jpeg' ? 'jpg' : byName;
  const map = { 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'video/mp4': 'mp4', 'video/webm': 'webm', 'audio/ogg': 'ogg', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  return map[contentType] || (kind === 'audio' ? 'mp3' : kind === 'image' ? 'jpg' : 'mp4');
}
