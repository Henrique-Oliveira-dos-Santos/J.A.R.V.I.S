// Sistema de ferramentas: parâmetros validados, permissões, confirmação e tratamento de erros.
// NÃO existe ferramenta de execução arbitrária de comandos — de propósito.

export function validateArgs(schema = {}, args = {}) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return { ok: false, error: 'Argumentos devem ser um objeto.' };
  const unknown = Object.keys(args).filter((k) => !(k in schema));
  if (unknown.length) return { ok: false, error: `Parâmetro(s) desconhecido(s): ${unknown.join(', ')}` };
  const value = {};
  for (const [k, s] of Object.entries(schema)) {
    let v = args[k];
    if (v === undefined || v === null || v === '') {
      if (s.required) return { ok: false, error: `Parâmetro obrigatório ausente: ${k}` };
      if (s.default !== undefined) value[k] = s.default;
      continue;
    }
    if (s.type === 'integer') {
      const n = typeof v === 'string' && /^-?\d+$/.test(v.trim()) ? Number(v) : v;
      if (!Number.isInteger(n)) return { ok: false, error: `${k} deve ser inteiro.` };
      if (s.min !== undefined && n < s.min) return { ok: false, error: `${k} deve ser ≥ ${s.min}.` };
      if (s.max !== undefined && n > s.max) return { ok: false, error: `${k} deve ser ≤ ${s.max}.` };
      v = n;
    } else if (s.type === 'enum') {
      if (!s.values.includes(v)) return { ok: false, error: `${k} deve ser um de: ${s.values.join(', ')}.` };
    } else {
      if (typeof v !== 'string') return { ok: false, error: `${k} deve ser texto.` };
      v = v.trim();
      if (s.max && v.length > s.max) return { ok: false, error: `${k} excede ${s.max} caracteres.` };
      if (s.pattern && !s.pattern.test(v)) return { ok: false, error: `${k} em formato inválido.` };
      if (s.required && !v) return { ok: false, error: `Parâmetro obrigatório ausente: ${k}` };
    }
    value[k] = v;
  }
  return { ok: true, value };
}

export class ToolRegistry {
  constructor() { this.tools = new Map(); }

  register(def) {
    for (const f of ['name', 'description', 'category', 'run']) if (!def[f]) throw new Error(`Ferramenta sem ${f}`);
    if (!/^[a-z_]+$/.test(def.name)) throw new Error(`Nome inválido: ${def.name}`);
    this.tools.set(def.name, { permission: 'user', confirm: false, params: {}, available: async () => ({ ok: true }), ...def });
    return this;
  }

  get(name) { return this.tools.get(name) || null; }

  // Ferramentas visíveis para o chamador (usuário comum não vê as exclusivas do dono).
  visibleTo(isOwner) { return [...this.tools.values()].filter((t) => isOwner || t.permission !== 'owner'); }

  async availability(isOwner = true) {
    const out = [];
    for (const t of this.visibleTo(isOwner)) {
      let a; try { a = await t.available(); } catch (e) { a = { ok: false, reason: e.message }; }
      out.push({ name: t.name, category: t.category, description: t.description, ok: a.ok, reason: a.reason || '' });
    }
    return out;
  }

  // Valida e executa. Nunca lança: sempre devolve {ok, ...}.
  async run(name, rawArgs, ctx, { confirmed = false } = {}) {
    const t = this.get(name);
    if (!t) return { ok: false, error: `Ferramenta inexistente: ${name}` };
    if (t.permission === 'owner' && !ctx.isOwner) return { ok: false, denied: true, error: 'Permissão negada: ferramenta exclusiva do proprietário.' };
    const v = validateArgs(t.params, rawArgs ?? {});
    if (!v.ok) return { ok: false, error: v.error };
    if (t.confirm && !confirmed) {
      const summary = t.describeAction ? t.describeAction(v.value, ctx) : `${t.name} ${JSON.stringify(v.value)}`;
      return { ok: true, needsConfirmation: true, tool: name, args: v.value, summary };
    }
    try {
      const a = await t.available();
      if (!a.ok) return { ok: false, error: `Ferramenta indisponível: ${a.reason}` };
      const r = await t.run(v.value, ctx);
      const res = { ok: true, text: '', attachments: [], ...r };
      ctx.history?.logCommand(ctx.phone, name, v.value, true, res.text);
      return res;
    } catch (e) {
      ctx.history?.logCommand(ctx.phone, name, v.value, false, e.message);
      return { ok: false, error: e.message };
    }
  }
}
