// Histórico de conversas (SQLite): registro, busca contextual e intervalos por dia.
import { onlyDigits } from '../config.js';

export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const STOP = new Set('a o as os um uma de do da dos das em no na nos nas por para com que e ou se me te voce eu aquela aquele essa esse sobre conversa conversamos falamos procure busque ache achar'.split(' '));

export function dayRange(label, tz = 'America/Fortaleza', now = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  const ymd = (d) => fmt.format(d); // YYYY-MM-DD no fuso
  const offsetMs = (d) => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d);
    const g = (t) => Number(parts.find((p) => p.type === t).value);
    return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - Math.floor(d.getTime() / 1000) * 1000;
  };
  let target = String(label || 'hoje').trim().toLowerCase();
  let dateStr;
  if (/^\d{4}-\d{2}-\d{2}$/.test(target)) dateStr = target;
  else {
    const shift = target === 'ontem' ? -1 : target === 'anteontem' ? -2 : 0;
    dateStr = ymd(new Date(now.getTime() + shift * 86400000));
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const startLocal = Date.UTC(y, m - 1, d, 0, 0, 0);
  const off = offsetMs(new Date(startLocal));
  const start = startLocal - off;
  return { date: dateStr, start, end: start + 86400000 };
}

export class History {
  constructor(db) { this.db = db; }

  // Retorna true se gravou; false se o wa_id já existia (evita duplicatas ao reprocessar).
  record({ waId = null, chat, phone, name = '', direction, kind = 'text', text = '', ts = Date.now() }) {
    try {
      this.db.prepare('INSERT INTO messages(wa_id,chat,phone,name,direction,kind,text,text_norm,ts) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(waId, chat, onlyDigits(phone) || String(phone), name, direction, kind, text, norm(text), ts);
      return true;
    } catch (e) {
      if (/UNIQUE/i.test(String(e.message))) return false;
      throw e;
    }
  }

  touchContact(phone, name) {
    const p = onlyDigits(phone);
    if (!p) return;
    this.db.prepare('INSERT INTO contacts(phone,name,last_seen) VALUES(?,?,?) ON CONFLICT(phone) DO UPDATE SET last_seen=excluded.last_seen, name=CASE WHEN excluded.name<>\'\' THEN excluded.name ELSE contacts.name END')
      .run(p, name || '', Date.now());
  }

  findContact(ref) {
    const d = onlyDigits(ref);
    if (d.length >= 8) return this.db.prepare('SELECT * FROM contacts WHERE phone=?').all(d);
    return this.db.prepare('SELECT * FROM contacts WHERE lower(name) LIKE ? ORDER BY last_seen DESC LIMIT 5').all(`%${norm(ref)}%`)
      .concat([]);
  }

  last(chat, { direction = null, limit = 5 } = {}) {
    const lim = Math.min(Math.max(1, limit | 0), 50);
    if (direction) return this.db.prepare('SELECT * FROM messages WHERE chat=? AND direction=? ORDER BY ts DESC, id DESC LIMIT ?').all(chat, direction, lim);
    return this.db.prepare('SELECT * FROM messages WHERE chat=? ORDER BY ts DESC, id DESC LIMIT ?').all(chat, lim);
  }

  range(chat, start, end, limit = 200) {
    return this.db.prepare('SELECT * FROM messages WHERE chat=? AND ts>=? AND ts<? ORDER BY ts, id LIMIT ?').all(chat, start, end, Math.min(limit, 500));
  }

  // Busca por todos os termos relevantes (sem acento/caixa). Só retorna o que está registrado.
  search(chat, query, limit = 10) {
    const terms = norm(query).split(/[^a-z0-9]+/).filter((t) => t.length > 2 && !STOP.has(t));
    if (!terms.length) return [];
    const where = terms.map(() => 'text_norm LIKE ?').join(' AND ');
    return this.db.prepare(`SELECT * FROM messages WHERE chat=? AND ${where} ORDER BY ts DESC LIMIT ?`)
      .all(chat, ...terms.map((t) => `%${t}%`), Math.min(limit, 30));
  }

  logCommand(phone, tool, args, ok, result) {
    this.db.prepare('INSERT INTO commands(phone,tool,args,ok,result,ts) VALUES(?,?,?,?,?,?)')
      .run(onlyDigits(phone), tool, JSON.stringify(args ?? {}).slice(0, 2000), ok ? 1 : 0, String(result ?? '').slice(0, 2000), Date.now());
  }
}
