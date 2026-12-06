// HTTP seguro para provedores: bloqueio de rede privada (SSRF), limites de tamanho e redirecionamento controlado.
import fs from 'node:fs';
import { assertPublicUrl } from '../tools/net.js';

const TIMEOUT_MS = 45_000;
const UA = 'JARVIS-WhatsApp/1.0';

// allowOrigin: origem explicitamente configurada pelo dono no .env (ex.: instância própria do cobalt na rede local).
async function checkUrl(raw, { allowOrigin = null } = {}) {
  let u; try { u = new URL(raw); } catch { throw new Error('Endereço inválido.'); }
  if (allowOrigin && u.origin === allowOrigin && !u.username && !u.password) return u;
  const safe = await assertPublicUrl(raw);
  if (safe.protocol !== 'https:') throw new Error('O servidor precisa usar HTTPS.');
  return safe;
}

async function readLimited(res, maxBytes, tooBig) {
  if (Number(res.headers.get('content-length') || 0) > maxBytes) throw new Error(tooBig);
  if (!res.body) throw new Error('O servidor não enviou conteúdo.');
  const reader = res.body.getReader(); const chunks = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > maxBytes) { await reader.cancel(); throw new Error(tooBig); }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

export async function requestJson(url, { method = 'GET', body = null, headers = {}, fetchImpl = fetch, allowOrigin = null, maxBytes = 1_000_000 } = {}) {
  const safe = await checkUrl(url, { allowOrigin });
  const res = await fetchImpl(safe, {
    method, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { accept: 'application/json', 'user-agent': UA, ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = (await readLimited(res, maxBytes, 'A resposta do serviço é grande demais.')).toString('utf8');
  let data; try { data = JSON.parse(text); } catch { throw new Error(`O serviço respondeu algo que não é JSON (HTTP ${res.status}).`); }
  if (!res.ok && !data?.status) throw new Error(data?.error?.code || data?.error || data?.message || `HTTP ${res.status}.`);
  return data;
}

// Baixa para disco com limite rígido de bytes (apaga o arquivo parcial em caso de erro).
export async function downloadToFile(rawUrl, file, { fetchImpl = fetch, maxBytes, allowOrigin = null } = {}) {
  let current = rawUrl;
  for (let hop = 0; hop < 4; hop++) {
    const safe = await checkUrl(current, { allowOrigin });
    const res = await fetchImpl(safe, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS * 4), headers: { 'user-agent': UA, accept: '*/*' } });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get('location'); if (!loc) throw new Error('Redirecionamento inválido.');
      current = new URL(loc, safe).href; continue;
    }
    if (!res.ok) throw new Error(`Não consegui baixar o arquivo (HTTP ${res.status}).`);
    const tooBig = `Arquivo acima do limite de ${Math.round(maxBytes / 1024 / 1024)} MB.`;
    if (Number(res.headers.get('content-length') || 0) > maxBytes) throw new Error(tooBig);
    if (!res.body) throw new Error('O servidor não enviou o arquivo.');
    const out = fs.createWriteStream(file); let n = 0;
    try {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        n += value.length;
        if (n > maxBytes) { await reader.cancel(); throw new Error(tooBig); }
        if (!out.write(value)) await new Promise((r) => out.once('drain', r));
      }
      await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
    } catch (e) { out.destroy(); fs.rmSync(file, { force: true }); throw e; }
    if (!n) { fs.rmSync(file, { force: true }); throw new Error('O arquivo recebido está vazio.'); }
    return { size: n, contentType: (res.headers.get('content-type') || '').split(';')[0].toLowerCase() };
  }
  throw new Error('Redirecionamentos demais.');
}

export async function fetchSmallBuffer(rawUrl, { fetchImpl = fetch, maxBytes = 3 * 1024 * 1024 } = {}) {
  const safe = await checkUrl(rawUrl);
  const res = await fetchImpl(safe, { redirect: 'error', signal: AbortSignal.timeout(15_000), headers: { 'user-agent': UA, accept: 'image/*' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = (res.headers.get('content-type') || '').split(';')[0].toLowerCase();
  if (!type.startsWith('image/')) throw new Error('Prévia não é uma imagem.');
  return { buffer: await readLimited(res, maxBytes, 'Prévia grande demais.'), contentType: type };
}
