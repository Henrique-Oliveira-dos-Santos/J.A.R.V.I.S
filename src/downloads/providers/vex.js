// Fallback opcional: Vex API (serviço externo com chave em MEDIA_API_KEY). Os endpoints abaixo vêm do código antigo do projeto
// e NÃO foram verificados nesta pesquisa (não achei documentação oficial). Só entra se MEDIA_API_KEY existir e "vex" estiver em DOWNLOAD_PROVIDERS.
import path from 'node:path';
import fs from 'node:fs';
import { requestJson, downloadToFile } from '../http.js';
import { extFrom } from './cobalt.js';

const first = (...v) => v.find((x) => typeof x === 'string' && x.startsWith('http')) || null;

export class VexProvider {
  constructor({ cfg, fetchImpl = fetch }) {
    this.name = 'vex'; this.canInfo = false; this.canDownload = true;
    this.cfg = cfg; this.fetchImpl = fetchImpl;
  }

  supports(platform) { return ['youtube', 'tiktok', 'instagram'].includes(platform); }
  async available() { return this.cfg.mediaApiKey ? { ok: true } : { ok: false, reason: 'MEDIA_API_KEY não configurada' }; }
  capabilities(platform) {
    if (platform === 'youtube') return [{ id: 'audio', kind: 'audio', label: 'MP3 (áudio)' }, { id: 'video:best', kind: 'video', height: null, label: 'MP4 (qualidade do serviço)' }];
    if (platform === 'tiktok') return [{ id: 'video:best', kind: 'video', height: null, label: 'Vídeo (qualidade do serviço)' }];
    if (platform === 'instagram') return [{ id: 'video:best', kind: 'video', height: null, label: 'Mídia do post (qualidade do serviço)' }];
    return [];
  }

  endpoint(platform, option) {
    const u = new URL(this.cfg.mediaApiBaseUrl);
    u.pathname = platform === 'youtube' ? (option.kind === 'audio' ? '/download/youtubemp3' : '/download/youtubemp4') : platform === 'tiktok' ? '/download/tiktok' : '/download/instagram';
    return u;
  }

  async download({ url, platform, option, dir }) {
    const u = this.endpoint(platform, option);
    u.searchParams.set('apikey', this.cfg.mediaApiKey); u.searchParams.set('url', url);
    const data = await requestJson(u.href, { fetchImpl: this.fetchImpl }).catch((e) => { throw new Error(`vex: ${String(e.message).replace(this.cfg.mediaApiKey, '***')}`); });
    const d = data?.resultado || data?.result || data?.data || data || {};
    const link = platform === 'instagram' ? first(...(Array.isArray(d.medias) ? d.medias.map((m) => m?.url) : []), d.url)
      : first(d.download_url, d.downloadUrl, d.url, d.link, d.video, d.audio, d.play);
    if (!link) throw new Error('vex: o serviço não devolveu link de arquivo.');
    const tmp = path.join(dir, '1.part');
    const { size, contentType } = await downloadToFile(link, tmp, { fetchImpl: this.fetchImpl, maxBytes: this.cfg.downloads.maxBytes });
    const ext = extFrom(path.basename(new URL(link).pathname), contentType, option.kind);
    const file = path.join(dir, `1.${ext}`); fs.renameSync(tmp, file);
    return [{ file, ext, size, kind: ['mp3', 'm4a', 'ogg', 'opus', 'wav'].includes(ext) ? 'audio' : ['jpg', 'png', 'webp'].includes(ext) ? 'image' : 'video' }];
  }
}
