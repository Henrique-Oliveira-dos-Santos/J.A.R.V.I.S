// Integração de mídia baseada nos endpoints usados pelo Nazuna (Vex API).
// Não contém chave embutida: MEDIA_API_KEY deve ficar somente no .env do proprietário.
import { assertPublicUrl } from './net.js';

const MAX_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 45_000;
const ALLOWED_PLATFORMS = new Set(['youtube', 'instagram', 'tiktok']);

export function detectMediaPlatform(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be' || host === 'music.youtube.com') return 'youtube';
  if (host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am') return 'instagram';
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return 'tiktok';
  return null;
}

function cleanName(value, fallback, ext) {
  const base = String(value || fallback).normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 _.-]/g, '').replace(/[ ._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || fallback;
  return `${base}.${ext}`;
}

function apiUrl(cfg, endpoint, query) {
  if (!cfg.mediaApiKey) throw new Error('Downloads não configurados: adicione MEDIA_API_KEY ao .env do JARVIS. A chave não deve ser compartilhada.');
  const base = new URL(cfg.mediaApiBaseUrl || 'https://vexapi.com.br');
  if (base.protocol !== 'https:' || base.username || base.password) throw new Error('MEDIA_API_BASE_URL deve ser um endereço HTTPS válido.');
  const u = new URL(endpoint.replace(/^\//, ''), `${base.href.replace(/\/$/, '')}/`);
  u.searchParams.set('apikey', cfg.mediaApiKey);
  u.searchParams.set('query', query);
  return u.href;
}

async function getJson(url, { fetchImpl = fetch } = {}) {
  const safe = await assertPublicUrl(url);
  if (safe.protocol !== 'https:') throw new Error('O servidor de downloads precisa usar HTTPS.');
  const res = await fetchImpl(safe, {
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { accept: 'application/json', 'user-agent': 'JARVIS-WhatsApp/1.0' },
  });
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > 1_000_000) throw new Error('A resposta da API de mídia é grande demais.');
  if (!res.body) throw new Error('A API de mídia não enviou uma resposta.');
  const reader = res.body.getReader(); const chunks = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 1_000_000) { await reader.cancel(); throw new Error('A resposta da API de mídia é grande demais.'); }
    chunks.push(Buffer.from(value));
  }
  const text = Buffer.concat(chunks).toString('utf8');
  let data;
  try { data = JSON.parse(text); } catch { throw new Error(`A API de mídia respondeu algo que não é JSON (HTTP ${res.status}).`); }
  if (!res.ok) throw new Error(data?.error || data?.message || `API de mídia: HTTP ${res.status}.`);
  if (data?.error) throw new Error(String(data.error));
  return data;
}

async function getBuffer(rawUrl, { fetchImpl = fetch, maxBytes = MAX_BYTES } = {}) {
  let current = rawUrl;
  for (let hop = 0; hop < 4; hop++) {
    const safe = await assertPublicUrl(current);
    if (safe.protocol !== 'https:') throw new Error('O arquivo de mídia precisa ser servido por HTTPS.');
    const res = await fetchImpl(safe, {
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'user-agent': 'JARVIS-WhatsApp/1.0', accept: '*/*' },
    });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get('location');
      if (!loc) throw new Error('O servidor de mídia devolveu um redirecionamento inválido.');
      current = new URL(loc, safe).href;
      continue;
    }
    if (!res.ok) throw new Error(`Não consegui baixar a mídia (HTTP ${res.status}).`);
    const length = Number(res.headers.get('content-length') || 0);
    if (length > maxBytes) throw new Error('Arquivo acima do limite de 20 MB do JARVIS.');
    if (!res.body) throw new Error('O servidor não enviou o arquivo.');
    const reader = res.body.getReader(); const chunks = []; let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) { await reader.cancel(); throw new Error('Arquivo acima do limite de 20 MB do JARVIS.'); }
      chunks.push(Buffer.from(value));
    }
    if (!total) throw new Error('O arquivo recebido está vazio.');
    return { buffer: Buffer.concat(chunks), contentType: (res.headers.get('content-type') || '').split(';')[0].toLowerCase() };
  }
  throw new Error('O servidor de mídia redirecionou muitas vezes.');
}

function platformUrl(raw, platform) {
  let u;
  try { u = new URL(raw); } catch { throw new Error('Envie um link válido da plataforma.'); }
  const detected = detectMediaPlatform(raw);
  if (detected !== platform) throw new Error(`O link não parece ser do ${platform}.`);
  if (u.protocol !== 'https:' || u.username || u.password) throw new Error('Use um link HTTPS público, sem usuário ou senha.');
  return u.href;
}

function mediaAttachment(buffer, contentType, type, title, index = 1) {
  const ext = type === 'audio' ? 'mp3' : type === 'video' ? 'mp4' : 'jpg';
  const fileName = cleanName(title, `jarvis_${index}`, ext);
  if (type === 'audio') return { type: 'audio', buffer, mimetype: contentType || 'audio/mpeg', fileName, ptt: false };
  if (type === 'image') return { type: 'image', buffer, mimetype: contentType || 'image/jpeg', caption: title || '' };
  return { type: 'video', buffer, mimetype: contentType || 'video/mp4', fileName, caption: title || '' };
}

export async function downloadMedia({ cfg, query, platform = 'auto', format = 'mp4', fetchImpl = fetch }) {
  const q = String(query || '').trim();
  if (!q || q.length > 500) throw new Error('Informe um termo de pesquisa ou link válido (máximo 500 caracteres).');
  if (!['auto', ...ALLOWED_PLATFORMS].includes(platform)) throw new Error('Plataforma não suportada.');
  if (!['mp3', 'mp4', 'pesquisar'].includes(format)) throw new Error('Formato inválido. Use mp3, mp4 ou pesquisar.');

  const detected = detectMediaPlatform(q);
  const chosen = platform === 'auto' ? (detected || 'youtube') : platform;
  if (detected && detected !== chosen) throw new Error(`O link informado é de ${detected}, não de ${chosen}.`);
  if (chosen !== 'youtube' && format === 'mp3') throw new Error('MP3 está disponível somente para áudio do YouTube; Instagram e TikTok são tratados como mídia de vídeo/imagem.');

  if (chosen === 'youtube') {
    let videoUrl = q;
    let video = null;
    if (!detected) {
      const search = await getJson(apiUrl(cfg, '/api/pesquisa/youtube', q), { fetchImpl });
      if (!search?.status || !Array.isArray(search.results) || !search.results.length) throw new Error('Nenhum vídeo encontrado no YouTube.');
      video = search.results[0];
      videoUrl = platformUrl(video.url, 'youtube');
      if (format === 'pesquisar') {
        return { text: `◈ RESULTADO DO YOUTUBE\n${video.title || 'Vídeo'}\n${video.author?.name || video.author || 'Canal não informado'}\n${video.timestamp || ''}\n${videoUrl}` };
      }
    } else {
      videoUrl = platformUrl(q, 'youtube');
      if (format === 'pesquisar') return { text: `◈ LINK DO YOUTUBE\n${videoUrl}` };
    }

    const audio = format === 'mp3';
    const data = await getJson(apiUrl(cfg, `/api/downloads/youtube${audio ? 'mp3' : 'mp4'}`, videoUrl), { fetchImpl });
    const result = data?.resposta;
    if (!result?.dlurl) throw new Error('A API não retornou um arquivo de mídia para esse vídeo.');
    const downloaded = await getBuffer(result.dlurl, { fetchImpl });
    const title = result.title || video?.title || 'YouTube';
    const attachment = mediaAttachment(downloaded.buffer, audio ? (downloaded.contentType || 'audio/mpeg') : (downloaded.contentType || 'video/mp4'), audio ? 'audio' : 'video', title);
    return { text: `◈ YOUTUBE ${audio ? 'MP3' : 'MP4'}\n${title}\nArquivo preparado para envio.`, attachments: [attachment] };
  }

  if (chosen === 'tiktok') {
    let videoUrl;
    if (detected) videoUrl = platformUrl(q, 'tiktok');
    else {
      // A API do Nazuna também aceita pesquisa por texto no TikTok.
      const search = await getJson(apiUrl(cfg, '/api/pesquisa/tiktok', q), { fetchImpl });
      if (!search?.status || !Array.isArray(search.results) || !search.results.length) throw new Error('Nenhum vídeo encontrado no TikTok.');
      videoUrl = platformUrl(search.results[0].url, 'tiktok');
      if (format === 'pesquisar') return { text: `◈ RESULTADO DO TIKTOK\n${search.results[0].title || 'Vídeo'}\n${videoUrl}` };
    }
    if (format === 'pesquisar') return { text: `◈ LINK DO TIKTOK\n${videoUrl}` };
    const data = await getJson(apiUrl(cfg, '/api/downloads/tiktok', videoUrl), { fetchImpl });
    const result = data?.result;
    const addresses = result?.video?.playAddr;
    const direct = Array.isArray(addresses) ? addresses[0] : addresses;
    if (typeof direct !== 'string' || !direct) throw new Error('A API não retornou um endereço de vídeo do TikTok.');
    const downloaded = await getBuffer(direct, { fetchImpl });
    const title = result?.desc || 'TikTok';
    return { text: `◈ TIKTOK MP4\n${title}\nArquivo preparado para envio.`, attachments: [mediaAttachment(downloaded.buffer, downloaded.contentType || 'video/mp4', 'video', title)] };
  }

  const url = platformUrl(q, 'instagram');
  if (format === 'pesquisar') return { text: `◈ LINK DO INSTAGRAM\n${url}` };
  const data = await getJson(apiUrl(cfg, '/api/downloads/instagram', url), { fetchImpl });
  const medias = data?.resposta?.medias;
  if (!data?.status || !Array.isArray(medias) || !medias.length) throw new Error('Não encontrei mídia acessível nesse post do Instagram.');
  const attachments = [];
  let totalBytes = 0;
  for (const [i, item] of medias.slice(0, 3).entries()) {
    if (!item?.url) continue;
    const type = String(item.type).toLowerCase() === 'image' ? 'image' : 'video';
    const downloaded = await getBuffer(item.url, { fetchImpl, maxBytes: MAX_BYTES - totalBytes });
    totalBytes += downloaded.buffer.length;
    attachments.push(mediaAttachment(downloaded.buffer, downloaded.contentType || (type === 'image' ? 'image/jpeg' : 'video/mp4'), type, `Instagram_${i + 1}`, i + 1));
  }
  if (!attachments.length) throw new Error('O post não trouxe arquivos de mídia utilizáveis.');
  return { text: `◈ INSTAGRAM\n${attachments.length} mídia(s) preparada(s) para envio.`, attachments };
}
