// Comandos DETERMINÍSTICOS (sem IA). A IA nunca decide privilégios: o dono é validado por número.
import { box, mono, pointsFooter } from './ui.js';

const strip = (t) => String(t).trim().replace(/^\s*(?:ei\s+|ok\s+)?j\.?a\.?r\.?v\.?i\.?s\.?\s*[,:;\-–]?\s*/i, '').replace(/[.!?\s]+$/g, '').trim();
const n = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Tipos administrativos: só o proprietário executa.
export const ADMIN_TYPES = new Set(['admin_menu', 'add_points', 'remove_points', 'query_points', 'block', 'unblock', 'authorize', 'list_users', 'credit_history', 'audit', 'set_model', 'list_models', 'set_access_mode', 'authorize_current_group', 'remove_current_group', 'list_authorized_groups', 'access_status']);

export function parseCommand(text) {
  const c = parseCommandRaw(text);
  if (c && 'who' in c && c.who && !okWho(c.who)) return null;
  if (c && c.type === 'set_model' && !/^[\w.\-:/]{1,100}$/.test(c.model)) return null;
  return c;
}

function parseCommandRaw(text) {
  const raw = strip(text);
  const t = n(raw);
  let m;
  if ((m = /^(?:adicione|adicionar|de|dar|credite|creditar|coloque|acrescente)\s+(\d{1,6})\s+pontos?\s+(?:para|pra|ao|a)\s+(.+)$/.exec(t))) return { type: 'add_points', amount: +m[1], who: rawTail(raw, m[2]) };
  if ((m = /^(?:remova|remover|retire|retirar|tire|tirar|debite|debitar)\s+(\d{1,6})\s+pontos?\s+(?:de|do|da)\s+(.+)$/.exec(t))) return { type: 'remove_points', amount: +m[1], who: rawTail(raw, m[2]) };
  if ((m = /^(?:consulte|consultar|veja|ver|mostre|qual\s+(?:e|eh)\s+o\s+saldo)\s+(?:os\s+)?(?:pontos|saldo)\s+(?:de|do|da)\s+(.+)$/.exec(t))) return { type: 'query_points', who: rawTail(raw, m[1]) };
  if ((m = /^(?:bloqueie|bloquear)\s+(.+)$/.exec(t))) return { type: 'block', who: rawTail(raw, m[1]) };
  if ((m = /^(?:autorize|autorizar|cadastre|cadastrar)\s+(\+?[\d\s()\-]{8,})\s*(?:como\s+|chamado\s+)?(.*)$/.exec(t))) return { type: 'authorize', phone: m[1], name: rawTail(raw, m[2]) };
  if ((m = /^(?:libere|liberar|desbloqueie|desbloquear)\s+(.+)$/.exec(t))) return { type: 'unblock', who: rawTail(raw, m[1]) };
  if (/^(?:(?:menu|painel|central)\s+(?:adm|administrativo)|acessos\s+rapidos(?:\s+do\s+adm)?|atalhos\s+(?:adm|administrativos))$/.test(t)) return { type: 'admin_menu' };
  if (/^(?:mostre|liste|listar|exiba)\s+(?:todos\s+)?(?:os\s+)?usuarios$/.test(t)) return { type: 'list_users' };
  if ((m = /^(?:mostre|veja|ver|exiba)\s+(?:o\s+)?historico\s+de\s+creditos(?:\s+(?:de|do|da)\s+(.+))?$/.exec(t))) return { type: 'credit_history', who: m[1] ? rawTail(raw, m[1]) : null };
  if (/^revise\s+o\s+sistema$/.test(t)) return { type: 'audit' };
  if (/^modo\s+privado$/.test(t)) return { type: 'set_access_mode', mode: 'owner_only' };
  if (/^modo\s+grupos\s+autorizados$/.test(t)) return { type: 'set_access_mode', mode: 'authorized' };
  if (/^modo\s+geral$/.test(t)) return { type: 'set_access_mode', mode: 'general' };
  if (/^(?:autorize|autorizar)\s+(?:este\s+)?grupo$/.test(t)) return { type: 'authorize_current_group' };
  if (/^(?:remova|remover)\s+(?:este\s+)?grupo$/.test(t)) return { type: 'remove_current_group' };
  if (/^(?:liste|listar|mostre)\s+(?:os\s+)?grupos\s+autorizados$/.test(t)) return { type: 'list_authorized_groups' };
  if (/^(?:status(?:\s+de)?\s+acesso|mostre\s+o\s+status\s+(?:de\s+)?acesso)$/.test(t)) return { type: 'access_status' };
  if (/^(?:mostre|liste|exiba)\s+(?:seus|os)\s+comandos$/.test(t)) return { type: 'help' };
  if ((m = /^(?:troque|mude|use|usar)\s+o\s+modelo\s+(?:para\s+)?(\S+)$/.exec(t))) return { type: 'set_model', model: rawTail(raw, m[1]) };
  if (/^(?:liste|mostre)\s+(?:os\s+)?modelos$/.test(t)) return { type: 'list_models' };
  if (/^(?:meus\s+pontos|meu\s+saldo|quantos\s+pontos\s+(?:eu\s+)?tenho)$/.test(t)) return { type: 'my_points' };
  return null;
}

// Preserva a grafia original do final do comando (nomes com acento/maiúscula).
// Um "nome" válido é curto e sem pontuação de frase: evita tratar frases comuns como comandos.
const okWho = (w) => /^[\p{L}\p{N} .'+()-]{1,40}$/u.test(w) && w.trim().split(/\s+/).length <= 4;

function rawTail(raw, normalizedTail) {
  const rn = n(raw); const i = rn.lastIndexOf(normalizedTail);
  return i >= 0 ? raw.slice(i, i + normalizedTail.length).trim() : normalizedTail.trim();
}

const fmtDate = (ts, tz) => new Date(ts).toLocaleString('pt-BR', { timeZone: tz, dateStyle: 'short', timeStyle: 'short' });

export function adminMenuText() {
  return [
    box('PAINEL ADM — PROPRIETÁRIO'),
    'Acesso exclusivo do dono. Copie um comando e substitua os campos entre colchetes.',
    '',
    '◈ PONTOS',
    '• adicione 10 pontos para [NOME] (ou para mim)',
    '• remova 5 pontos de [NOME] (ou de mim)',
    '• consulte os pontos de [NOME] ou do proprietário',
    '• mostre o histórico de créditos [de NOME]',
    '',
    '◈ USUÁRIOS',
    '• autorize [DDI+DDD+NÚMERO] [NOME]',
    '• bloqueie [NOME]',
    '• libere [NOME]',
    '• mostre todos os usuários',
    '',
    '◈ CONTROLE DE ACESSO',
    '• modo privado',
    '• modo grupos autorizados',
    '• modo geral',
    '• autorize este grupo (dentro do grupo)',
    '• remova este grupo (dentro do grupo)',
    '• liste os grupos autorizados',
    '• status de acesso',
    '',
    '◈ SISTEMA E IA',
    '• troque o modelo para [ID]',
    '• liste os modelos',
    '• revise o sistema',
    '• Jarvis, mostre seus comandos',
    '',
    '◈ ATALHO',
    '• menu adm — abre este painel novamente',
    '',
    'A IA pode redigir e personalizar textos quando você pedir. Ações administrativas continuam protegidas por validação exclusiva do número do proprietário.'
  ].join('\n');
}

export async function executeAdmin(cmd, { users, llm, actor, tz = 'America/Fortaleza', audit, access, chat, isGroup = false }) {
  const need = (r) => (r.error ? { text: `◈ ${r.error}` } : null);
  switch (cmd.type) {
    case 'admin_menu': return { text: adminMenuText() };
    case 'add_points': case 'remove_points': {
      const r = users.resolve(cmd.who); if (need(r)) return need(r);
      if (cmd.amount < 1) return { text: '◈ A quantidade deve ser maior que zero.' };
      const a = users.adjust(r.user.phone, cmd.type === 'add_points' ? cmd.amount : -cmd.amount, actor);
      const verb = cmd.type === 'add_points' ? 'adicionado(s)' : 'removido(s)';
      const note = cmd.type === 'remove_points' && a.applied !== -cmd.amount ? ` (saldo insuficiente: removi só ${-a.applied})` : '';
      return { text: `◈ ${Math.abs(a.applied)} ponto(s) ${verb} — ${r.user.name || r.user.phone}${note}.\n◈ Saldo atual: ${a.balance}` };
    }
    case 'query_points': {
      const r = users.resolve(cmd.who); if (need(r)) return need(r);
      const u = users.get(r.user.phone);
      return { text: `◈ ${u.name || u.phone}: ${u.points} ponto(s) · ${u.status === 'blocked' ? 'BLOQUEADO' : 'autorizado'} · ${users.usageCount(u.phone)} uso(s)` };
    }
    case 'block': case 'unblock': {
      const r = users.resolve(cmd.who); if (need(r)) return need(r);
      const changed = users.setStatus(r.user.phone, cmd.type === 'block' ? 'blocked' : 'authorized');
      if (!changed) return { text: '◈ O proprietário não pode ser bloqueado por este comando.' };
      return { text: `◈ ${r.user.name || r.user.phone} ${cmd.type === 'block' ? 'BLOQUEADO' : 'LIBERADO'}.` };
    }
    case 'authorize': {
      try { const u = users.authorize(cmd.phone, cmd.name, undefined, actor); return { text: `◈ ${u.name || u.phone} autorizado com ${u.points} ponto(s).` }; } catch (e) { return { text: `◈ ${e.message}` }; }
    }
    case 'list_users': {
      const l = users.list();
      return { text: l.length ? '◈ USUÁRIOS\n' + l.map((u) => `• ${u.name || '(sem nome)'} ${u.phone} — ${u.points} pt — ${u.status === 'blocked' ? 'BLOQUEADO' : 'ok'}`).join('\n') : '◈ Nenhum usuário cadastrado além do proprietário.' };
    }
    case 'credit_history': {
      let phone = null;
      if (cmd.who) { const r = users.resolve(cmd.who); if (need(r)) return need(r); phone = r.user.phone; }
      const h = users.creditHistory(phone, 15);
      return { text: h.length ? '◈ HISTÓRICO DE CRÉDITOS\n' + h.map((x) => `${fmtDate(x.ts, tz)} · ${x.phone} · ${x.delta > 0 ? '+' : ''}${x.delta} → ${x.balance_after} · ${x.reason}`).join('\n') : '◈ Sem movimentações.' };
    }
    case 'set_model': {
      const { setSetting } = await import('../database/db.js');
      if (!/^[\w.\-:/]{1,100}$/.test(cmd.model)) return { text: '◈ Nome de modelo inválido.' };
      setSetting(users.db, 'llm_model', cmd.model);
      return { text: cmd.model === 'auto' ? '◈ Modelo: AUTO (o FreeLLMAPI escolhe).' : `◈ Modelo definido: ${cmd.model}. Use "troque o modelo para auto" para voltar ao automático.` };
    }
    case 'list_models': {
      try { const r = await llm.listModels(); return { text: `◈ ${r.models.length} modelo(s) via ${r.provider}:\n` + r.models.slice(0, 25).join('\n') + (r.models.length > 25 ? `\n… +${r.models.length - 25}` : '') }; } catch (e) { return { text: `◈ Não consegui listar modelos: ${e.message}` }; }
    }
    case 'set_access_mode': {
      if (!access) return { text: '◈ Configuração de acesso indisponível.' };
      const labels = { owner_only: 'PRIVADO / SOMENTE PROPRIETÁRIO', authorized: 'GRUPOS AUTORIZADOS', general: 'GERAL' };
      access.setMode(cmd.mode);
      return { text: `◈ MODO DE ACESSO ALTERADO\n▸ ${labels[cmd.mode]}\n▸ A configuração foi salva no banco de dados.` };
    }
    case 'authorize_current_group': {
      if (!access) return { text: '◈ Configuração de grupos indisponível.' };
      if (!isGroup) return { text: '◈ Envie este comando dentro do grupo que deseja autorizar.' };
      try { access.authorizeGroup(chat, actor); return { text: '◈ GRUPO AUTORIZADO\nEste grupo pode utilizar o J.A.R.V.I.S. no modo de grupos autorizados.' }; } catch (e) { return { text: `◈ ${e.message}` }; }
    }
    case 'remove_current_group': {
      if (!access) return { text: '◈ Configuração de grupos indisponível.' };
      if (!isGroup) return { text: '◈ Envie este comando dentro do grupo que deseja remover.' };
      return { text: access.removeGroup(chat) ? '◈ Grupo removido da lista de autorizados.' : '◈ Este grupo não estava na lista de autorizados.' };
    }
    case 'list_authorized_groups': {
      const groups = access?.listGroups?.() || [];
      return { text: groups.length ? '◈ GRUPOS AUTORIZADOS\n' + groups.map((g) => `• ${g.name || g.chat}`).join('\n') : '◈ Nenhum grupo foi autorizado individualmente.' };
    }
    case 'access_status': {
      const mode = access?.getMode?.() || 'indisponível';
      const labels = { owner_only: 'Privado: somente proprietário', authorized: 'Proprietário, usuários autorizados e grupos cadastrados', general: 'Geral: qualquer privado ou grupo (menção ao Jarvis necessária em grupos)' };
      return { text: `◈ STATUS DE ACESSO\n▸ Modo: ${labels[mode] || mode}\n▸ Grupos cadastrados: ${access?.listGroups?.().length ?? 0}` };
    }
    case 'audit': return { text: await audit() };
    default: return { text: '◈ Comando desconhecido.' };
  }
}

export async function helpText(registry, isOwner) {
  const av = await registry.availability(isOwner);
  const byCat = new Map();
  for (const t of av) { if (!byCat.has(t.category)) byCat.set(t.category, []); byCat.get(t.category).push(t); }
  const out = [box('CENTRAL DE COMANDOS'), '', 'Converse em linguagem natural; eu escolho a ferramenta. Itens marcados [✗] estão instalados mas indisponíveis agora.', ''];
  out.push('◈ GERAL', '• "Jarvis, mostre seus comandos"', '• "meus pontos" (saldo)', '');
  if (isOwner) out.push('• "menu adm" (painel de atalhos exclusivo do proprietário)', '');
  for (const [cat, list] of byCat) { out.push(`◈ ${cat.toUpperCase()}`); for (const t of list) out.push(`${t.ok ? '•' : '[✗]'} ${t.description}${t.ok ? '' : ` — ${t.reason}`}`); out.push(''); }
  if (isOwner) out.push('◈ ADMINISTRAÇÃO (somente proprietário)', '• adicione N pontos para NOME ou para mim', '• remova N pontos de NOME ou de mim', '• consulte os pontos de NOME ou do proprietário', '• bloqueie / libere NOME', '• autorize NÚMERO NOME', '• modo privado · modo grupos autorizados · modo geral', '• autorizar este grupo · remover este grupo', '• listar grupos autorizados · status de acesso', '• mostre todos os usuários', '• mostre o histórico de créditos [de NOME]', '• troque o modelo para X · liste os modelos', '• Jarvis, revise o sistema', '');
  return out.join('\n').trim();
}
