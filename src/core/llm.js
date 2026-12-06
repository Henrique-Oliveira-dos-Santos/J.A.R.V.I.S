// Cliente de IA: FreeLLMAPI (OpenAI-compatível) + provedores extras opcionais, com fallback,
// cooldown por falha e detecção de cota gratuita esgotada. Nunca ativa serviços pagos.
import fs from 'node:fs';
import { getSetting } from '../database/db.js';

export class LLMError extends Error {
  constructor(message, code, details = []) { super(message); this.code = code; this.details = details; }
}

export function loadProviders(cfg, env = process.env) {
  let list = [{ name: 'freellmapi', baseUrl: cfg.llm.baseUrl, apiKey: cfg.llm.apiKey, model: cfg.llm.model, free: true }];
  if (fs.existsSync(cfg.llm.providersFile)) {
    const raw = JSON.parse(fs.readFileSync(cfg.llm.providersFile, 'utf8'));
    list = (raw.providers || []).filter((p) => p.enabled !== false).map((p) => ({
      name: p.name, baseUrl: String(p.baseUrl).replace(/\/+$/, ''), model: p.model || 'auto', free: p.free === true,
      apiKey: p.apiKey || (p.apiKeyEnv ? env[p.apiKeyEnv] || (p.apiKeyEnv === 'FREELLM_API_KEY' ? cfg.llm.apiKey : '') : ''),
    }));
  }
  const rejected = list.filter((p) => !p.free).map((p) => p.name);
  if (rejected.length) throw new LLMError(`Provedor(es) sem "free": true recusado(s): ${rejected.join(', ')}. O Jarvis só usa recursos gratuitos.`, 'NOT_FREE');
  return list;
}

const QUOTA_RE = /quota|insufficient|billing|payment|credit|exceeded your|limit reached|daily limit/i;

export class LLMClient {
  constructor({ providers, db = null, timeoutMs = 60000, fetchImpl = globalThis.fetch, now = () => Date.now() }) {
    this.providers = providers.map((p) => ({ ...p, cooldownUntil: 0, quotaExhausted: false, lastError: '' }));
    this.db = db; this.timeoutMs = timeoutMs; this.fetch = fetchImpl; this.now = now;
  }

  get modelOverride() { return this.db ? getSetting(this.db, 'llm_model', null) : null; }

  status() {
    return this.providers.map((p) => ({
      name: p.name, baseUrl: p.baseUrl, model: p.model, quotaExhausted: p.quotaExhausted,
      available: p.cooldownUntil <= this.now(), cooldownSeconds: Math.max(0, Math.ceil((p.cooldownUntil - this.now()) / 1000)), lastError: p.lastError,
    }));
  }

  _headers(p, extra = {}) {
    return { ...(p.apiKey ? { Authorization: `Bearer ${p.apiKey}` } : {}), ...extra };
  }

  async _request(p, path, init) {
    const res = await this.fetch(`${p.baseUrl}${path}`, { ...init, signal: AbortSignal.timeout(this.timeoutMs) });
    return res;
  }

  _fail(p, err, status = 0, body = '', retryAfter = 0) {
    const quota = status === 402 || QUOTA_RE.test(body);
    p.lastError = `${status || 'rede'}: ${String(body || err?.message || err).slice(0, 160)}`;
    if (quota || status === 429) {
      p.quotaExhausted = quota;
      p.cooldownUntil = this.now() + (retryAfter ? retryAfter * 1000 : quota ? 3600_000 : 60_000);
    } else if (status === 401 || status === 403) p.cooldownUntil = this.now() + 600_000;
    else p.cooldownUntil = this.now() + 20_000;
  }

  // Tenta cada provedor disponível em ordem. Erros 4xx de requisição (400/404/422) não trocam de provedor.
  async _try(fn, { needs } = {}) {
    const errors = [];
    for (const p of this.providers) {
      if (p.cooldownUntil > this.now()) { errors.push(`${p.name}: em espera`); continue; }
      try {
        const out = await fn(p);
        p.lastError = ''; p.quotaExhausted = false;
        return { ...out, provider: p.name };
      } catch (e) {
        if (e.fatal) throw e;
        this._fail(p, e, e.status, e.body, e.retryAfter);
        errors.push(`${p.name}: ${p.lastError}`);
      }
    }
    const quota = this.providers.some((p) => p.quotaExhausted);
    throw new LLMError(quota ? 'Cota gratuita esgotada nos provedores disponíveis.' : 'Nenhum provedor de IA respondeu.', quota ? 'QUOTA' : 'ALL_FAILED', errors);
  }

  async _json(p, path, body) {
    const res = await this._request(p, path, { method: 'POST', headers: this._headers(p, { 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`); err.status = res.status; err.body = text; err.retryAfter = Number(res.headers.get('retry-after')) || 0;
      if ([400, 404, 422].includes(res.status) && !QUOTA_RE.test(text)) { err.fatal = true; err.message = `Requisição recusada (${res.status}): ${text.slice(0, 200)}`; }
      throw err;
    }
    try { return { data: JSON.parse(text), routedVia: res.headers.get('x-routed-via') || '' }; } catch { const e = new Error('Resposta inválida'); e.body = text; throw e; }
  }

  // messages: [{role, content}] — content pode ter partes {type:'image_url'} para visão.
  async chat(messages, { model, temperature = 0.4, maxTokens = 900 } = {}) {
    const r = await this._try(async (p) => {
      const { data, routedVia } = await this._json(p, '/chat/completions', {
        model: model || this.modelOverride || p.model, messages, temperature, max_tokens: maxTokens, stream: false,
      });
      const text = data?.choices?.[0]?.message?.content;
      if (typeof text !== 'string' || !text.trim()) { const e = new Error('Resposta vazia'); e.body = 'vazia'; throw e; }
      return { text: text.trim(), routedVia, model: data.model || '' };
    });
    return r;
  }

  async listModels() {
    return this._try(async (p) => {
      const res = await this._request(p, '/models', { headers: this._headers(p) });
      const text = await res.text();
      if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status; e.body = text; throw e; }
      const ids = (JSON.parse(text).data || []).map((m) => m.id).filter(Boolean);
      return { models: ids };
    });
  }

  async transcribe(buffer, { filename = 'audio.ogg', mime = 'audio/ogg', language = 'pt' } = {}) {
    return this._try(async (p) => {
      const form = new FormData();
      form.append('file', new Blob([buffer], { type: mime }), filename);
      form.append('model', 'auto'); form.append('language', language);
      const res = await this._request(p, '/audio/transcriptions', { method: 'POST', headers: this._headers(p), body: form });
      const text = await res.text();
      if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status; e.body = text; if (res.status === 404) e.status = 503; throw e; }
      const t = JSON.parse(text).text;
      if (typeof t !== 'string') { const e = new Error('sem texto'); e.body = text; throw e; }
      return { text: t.trim() };
    });
  }

  async speech(text, { voice = 'alloy', format = 'mp3' } = {}) {
    return this._try(async (p) => {
      const res = await this._request(p, '/audio/speech', { method: 'POST', headers: this._headers(p, { 'Content-Type': 'application/json' }), body: JSON.stringify({ model: 'auto', input: text, voice, response_format: format }) });
      if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status === 404 ? 503 : res.status; e.body = await res.text(); throw e; }
      return { audio: Buffer.from(await res.arrayBuffer()), format };
    });
  }
}
