// Identidade visual Cyberpunk em texto (WhatsApp usa fonte monoespaçada em ```bloco```).
const W = 30;
export const rule = (c = '═') => c.repeat(W);
export function box(title) {
  return `╔${rule()}╗\n◈ ${title}\n╚${rule()}╝`;
}
export const section = (title) => `◈ ${String(title).toUpperCase()}`;
export const mark = (status) => ({ ok: '[✓]', warn: '[!]', fail: '[✗]', skip: '[–]' }[status] || '[?]');
const SMALL = Object.freeze({ '0':'₀', '1':'₁', '2':'₂', '3':'₃', '4':'₄', '5':'₅', '6':'₆', '7':'₇', '8':'₈', '9':'₉', '-':'₋' });
const smallNumber = (n) => String(Math.max(0, Math.floor(Number(n) || 0))).split('').map((c) => SMALL[c] || c).join('');
export const pointsFooter = (n) => `ᵖᵒⁿᵗᵒˢ: ${smallNumber(n)}`;

// Aplica identidade visual uma única vez, mantendo títulos e caixas já formatados.
export function cyberpunkReply(value) {
  const text = String(value ?? '').trim();
  if (!text) return '⟢ J.A.R.V.I.S. // RESPOSTA\n\nNão há conteúdo para exibir.';
  if (/^(?:╔|⟢\s*J\.A\.R\.V\.I\.S\.|◈\s*J\.A\.R\.V\.I\.S\.)/i.test(text)) return text;
  if (/^(?:◈|⟢|⌁|▸|⚡|⟡)/u.test(text)) return text;
  const kind = /\b(erro|falha|indisponível|negado|bloqueado|diagnóstico)\b/i.test(text) ? 'DIAGNÓSTICO'
    : /\b(pesquisa|resultados|encontrados|links de busca|relatório)\b/i.test(text) ? 'RELATÓRIO'
    : /\b(confirm|cancel|conclu|enviando|autorizado|alterado|salvo)\b/i.test(text) ? 'NOTIFICAÇÃO'
    : 'RESPOSTA';
  return `⟢ J.A.R.V.I.S. // ${kind}\n\n${text}`;
}
export function mono(text) { return '```\n' + text + '\n```'; }
export function greeting({ whatsapp = 'DESCONHECIDO', ia = 'DESCONHECIDO' } = {}) {
  return `${box('J.A.R.V.I.S. ONLINE')}\n\nSistemas inicializados.\n\nOlá, senhor.\nEstou operacional e aguardando suas instruções.\n\n◈ NÚCLEO: ATIVO\n◈ INTELIGÊNCIA: ${ia}\n◈ WHATSAPP: ${whatsapp}\n\nComo posso ajudá-lo?`;
}
