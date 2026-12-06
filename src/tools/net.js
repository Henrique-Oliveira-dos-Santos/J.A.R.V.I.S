// Acesso à web com proteção SSRF (bloqueia rede local/privada) e limites de tamanho.
import dns from 'node:dns/promises';
import net from 'node:net';

export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (l.startsWith('::ffff:')) return isPrivateIp(l.slice(7));
    return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe8') || l.startsWith('fe9') || l.startsWith('fea') || l.startsWith('feb');
  }
  return true;
}

export async function assertPublicUrl(raw, resolver = (h) => dns.lookup(h, { all: true })) {
  let u; try { u = new URL(raw); } catch { throw new Error('URL inválida.'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Somente http/https são permitidos.');
  if (u.username || u.password) throw new Error('URL com credenciais não é permitida.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const ips = net.isIP(host) ? [{ address: host }] : await resolver(host).catch(() => { throw new Error('Não consegui resolver o endereço.'); });
  if (!ips.length || ips.some((i) => isPrivateIp(i.address))) throw new Error('Endereço bloqueado por segurança (rede local/privada).');
  return u;
}

export async function safeFetchText(url, { maxBytes = 600_000, timeoutMs = 15000, fetchImpl = fetch, resolver, init = {} } = {}) {
  let cur = url;
  for (let hop = 0; hop < 4; hop++) {
    const u = await assertPublicUrl(cur, resolver);
    const res = await fetchImpl(u, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': 'Mozilla/5.0 (compatible; JarvisBot/1.0)', accept: 'text/html,text/plain,application/json;q=0.9,*/*;q=0.5', ...(init.headers || {}) }, method: init.method, body: init.body });
    if ([301, 302, 303, 307, 308].includes(res.status)) { const loc = res.headers.get('location'); if (!loc) throw new Error('Redirecionamento inválido.'); cur = new URL(loc, u).href; continue; }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const reader = res.body.getReader(); const chunks = []; let n = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; n += value.length; chunks.push(value); if (n >= maxBytes) { await reader.cancel(); break; } }
    return { text: Buffer.concat(chunks).subarray(0, maxBytes).toString('utf8'), contentType: res.headers.get('content-type') || '', url: u.href };
  }
  throw new Error('Redirecionamentos demais.');
}

export function htmlToText(html) {
  return String(html).replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr)>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}

export function parseDuckDuckGo(html, limit = 6) {
  const out = [];
  const parts = String(html).split(/(?=<a[^>]+class="result__a")/i).slice(1); // um bloco por resultado
  for (const part of parts) {
    if (out.length >= limit) break;
    const a = /<a[^>]+class="result__a"[^>]*?href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(part);
    if (!a) continue;
    let href = a[1].replace(/&amp;/g, '&');
    const uddg = /[?&]uddg=([^&]+)/.exec(href); if (uddg) href = decodeURIComponent(uddg[1]);
    if (href.startsWith('//')) href = 'https:' + href;
    if (!/^https?:\/\//.test(href)) continue;
    const sn = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/i.exec(part);
    out.push({ title: htmlToText(a[2]), url: href, snippet: sn ? htmlToText(sn[1]) : '' });
  }
  return out;
}
