// Detecção de plataforma pelo link. Somente domínios da lista (allowlist) são aceitos.
const BASE = Object.freeze({
  youtube: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'],
  tiktok: ['tiktok.com'],
  instagram: ['instagram.com', 'instagr.am'],
  kwai: ['kwai.com', 'kw.ai'],
});
// Plataformas adicionais tratadas apenas pelo yt-dlp (podem ser ajustadas em DOWNLOAD_EXTRA_DOMAINS).
export const DEFAULT_EXTRA_DOMAINS = Object.freeze(['twitter.com', 'x.com', 'facebook.com', 'fb.watch', 'reddit.com', 'vimeo.com', 'pinterest.com', 'pin.it', 'soundcloud.com', 'dailymotion.com', 'twitch.tv']);
export const PLATFORM_LABEL = Object.freeze({ youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram', kwai: 'Kwai', outros: 'Web' });

const hostMatches = (host, domain) => host === domain || host.endsWith(`.${domain}`);
const URL_RE = /https?:\/\/[^\s<>"'`]+/gi;

export function createDetector(extraDomains = DEFAULT_EXTRA_DOMAINS) {
  const extra = [...new Set(extraDomains.map((d) => String(d).trim().toLowerCase()).filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)))];

  function parse(raw) {
    let u;
    try { u = new URL(String(raw).trim()); } catch { return null; }
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null;
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    for (const [platform, domains] of Object.entries(BASE)) if (domains.some((d) => hostMatches(host, d))) return { url: toHttps(u), platform };
    if (extra.some((d) => hostMatches(host, d))) return { url: toHttps(u), platform: 'outros' };
    return null;
  }
  const toHttps = (u) => { u.protocol = 'https:'; return u.href; };

  return {
    parse,
    detect: (raw) => parse(raw)?.platform || null,
    // Primeiro link suportado dentro de um texto livre (ignora pontuação colada no final).
    extract(text) {
      for (const m of String(text || '').matchAll(URL_RE)) {
        const hit = parse(m[0].replace(/[),.;!?]+$/, ''));
        if (hit) return hit;
      }
      return null;
    },
  };
}
