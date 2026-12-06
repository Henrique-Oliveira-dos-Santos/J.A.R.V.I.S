// Usuários, pontos e créditos. Toda mudança de saldo passa por transação + log.
import { tx } from './db.js';
import { onlyDigits } from '../config.js';

export class UserStore {
  constructor(db, { ownerNumber = '', ownerLids = [], defaultPoints = 5 } = {}) {
    this.db = db;
    this.ownerNumber = onlyDigits(ownerNumber);
    this.ownerLids = new Set(ownerLids.map(onlyDigits));
    this.defaultPoints = defaultPoints;
    if (this.ownerNumber) {
      const now = Date.now();
      this.db.prepare("INSERT INTO users(phone,name,points,status,created_at,is_owner) VALUES(?,?,?,'authorized',?,1) ON CONFLICT(phone) DO UPDATE SET is_owner=1,status='authorized'")
        .run(this.ownerNumber, 'Proprietário', this.defaultPoints, now);
    }
  }

  // Única fonte da verdade sobre "quem é o dono": número/LID configurados. Nome não conta.
  isOwner(id) {
    const d = onlyDigits(id);
    if (!d) return false;
    return (this.ownerNumber && d === this.ownerNumber) || this.ownerLids.has(d);
  }

  canonical(phone) {
    const d = onlyDigits(phone);
    return this.isOwner(d) ? this.ownerNumber : d;
  }

  get(phone) {
    const p = this.canonical(phone);
    return p ? (this.db.prepare('SELECT * FROM users WHERE phone = ?').get(p) || null) : null;
  }

  findByName(name) {
    const n = String(name).trim().toLowerCase();
    return this.db.prepare('SELECT * FROM users WHERE lower(name) = ? AND is_owner=0').all(n);
  }

  list() {
    return this.db.prepare('SELECT * FROM users WHERE is_owner=0 ORDER BY name COLLATE NOCASE, phone').all();
  }

  // Resolve "João" ou "5583..." para um usuário único. Retorna {user} | {error}.
  resolve(ref) {
    const normalized = String(ref ?? '').trim().toLowerCase();
    if (['mim', 'eu', 'proprietario', 'proprietário', 'dono'].includes(normalized) && this.ownerNumber) return { user: this.get(this.ownerNumber) };
    const digits = onlyDigits(ref);
    if (digits.length >= 8) {
      const u = this.get(digits);
      return u ? { user: u } : { error: `Usuário ${digits} não está cadastrado.` };
    }
    const found = this.findByName(ref);
    if (found.length === 1) return { user: found[0] };
    if (found.length === 0) return { error: `Não encontrei usuário chamado "${String(ref).trim()}".` };
    return { error: `Há ${found.length} usuários chamados "${String(ref).trim()}". Use o número.` };
  }

  authorize(phone, name = '', points = this.defaultPoints, actor = 'owner') {
    const p = this.canonical(phone);
    if (p.length < 8) throw new Error('Número inválido.');
    if (this.isOwner(p)) throw new Error('O proprietário não precisa de cadastro.');
    return tx(this.db, () => {
      const now = Date.now();
      const ex = this.get(p);
      if (ex) {
        this.db.prepare("UPDATE users SET status='authorized', name=CASE WHEN ?<>'' THEN ? ELSE name END WHERE phone=?").run(name, name, p);
      } else {
        this.db.prepare('INSERT INTO users(phone,name,points,status,created_at) VALUES(?,?,?,?,?)').run(p, name, points, 'authorized', now);
        this.db.prepare('INSERT INTO credit_log(phone,delta,balance_after,reason,actor,ts) VALUES(?,?,?,?,?,?)').run(p, points, points, 'cadastro', actor, now);
      }
      return this.get(p);
    });
  }

  setStatus(phone, status) {
    if (this.isOwner(phone)) return false;
    const r = this.db.prepare('UPDATE users SET status=? WHERE phone=?').run(status, this.canonical(phone));
    return r.changes === 1;
  }

  // Ajuste administrativo. Nunca deixa o saldo negativo (remove no máximo o saldo atual).
  adjust(phone, delta, actor, reason = 'ajuste do administrador') {
    const p = this.canonical(phone);
    if (!Number.isInteger(delta) || delta === 0) throw new Error('Quantidade inválida.');
    return tx(this.db, () => {
      const u = this.get(p);
      if (!u) throw new Error('Usuário não cadastrado.');
      const applied = delta < 0 ? -Math.min(-delta, u.points) : delta;
      const balance = u.points + applied;
      this.db.prepare('UPDATE users SET points=? WHERE phone=?').run(balance, p);
      this.db.prepare('INSERT INTO credit_log(phone,delta,balance_after,reason,actor,ts) VALUES(?,?,?,?,?,?)').run(p, applied, balance, reason, actor, Date.now());
      return { applied, balance, requested: delta };
    });
  }

  // Cobra 1 ponto por mensagem. Idempotente por messageId: reprocessar nunca cobra duas vezes.
  charge(phone, messageId) {
    const p = this.canonical(phone);
    if (!messageId) throw new Error('messageId obrigatório para cobrança.');
    return tx(this.db, () => {
      const dup = this.db.prepare('SELECT 1 FROM charges WHERE message_id=?').get(messageId);
      if (dup) return { ok: true, duplicate: true, balance: this.get(p)?.points ?? 0 };
      const r = this.db.prepare("UPDATE users SET points = points - 1 WHERE phone=? AND status='authorized' AND points >= 1").run(p);
      if (r.changes !== 1) {
        const u = this.get(p);
        return { ok: false, reason: !u ? 'unknown' : u.status === 'blocked' ? 'blocked' : 'no_points', balance: u?.points ?? 0 };
      }
      const now = Date.now();
      const balance = this.get(p).points;
      this.db.prepare('INSERT INTO charges(message_id,phone,ts) VALUES(?,?,?)').run(messageId, p, now);
      this.db.prepare('INSERT INTO credit_log(phone,delta,balance_after,reason,actor,ts) VALUES(?,?,?,?,?,?)').run(p, -1, balance, 'uso', 'sistema', now);
      return { ok: true, duplicate: false, balance };
    });
  }

  creditHistory(phone = null, limit = 20) {
    const lim = Math.min(Math.max(1, limit | 0), 100);
    if (phone) return this.db.prepare('SELECT * FROM credit_log WHERE phone=? ORDER BY id DESC LIMIT ?').all(this.canonical(phone), lim);
    return this.db.prepare('SELECT * FROM credit_log ORDER BY id DESC LIMIT ?').all(lim);
  }

  usageCount(phone) {
    return this.db.prepare("SELECT COUNT(*) n FROM credit_log WHERE phone=? AND reason='uso'").get(this.canonical(phone)).n;
  }
}
