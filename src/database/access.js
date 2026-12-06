// Política de acesso persistente. O proprietário continua sendo validado por número/LID.
import { getSetting, setSetting } from './db.js';

export const ACCESS_MODES = Object.freeze(['owner_only', 'authorized', 'general']);

export class AccessStore {
  constructor(db) { this.db = db; }

  getMode() {
    const mode = getSetting(this.db, 'access_mode', 'authorized');
    return ACCESS_MODES.includes(mode) ? mode : 'authorized';
  }

  setMode(mode) {
    if (!ACCESS_MODES.includes(mode)) throw new Error('Modo de acesso inválido.');
    setSetting(this.db, 'access_mode', mode);
    return mode;
  }

  authorizeGroup(chat, actor, name = '') {
    if (typeof chat !== 'string' || !chat.endsWith('@g.us')) throw new Error('Este comando precisa ser usado dentro do grupo que será autorizado.');
    this.db.prepare('INSERT INTO authorized_groups(chat,name,created_by,created_at) VALUES(?,?,?,?) ON CONFLICT(chat) DO UPDATE SET name=CASE WHEN excluded.name<>\'\' THEN excluded.name ELSE authorized_groups.name END')
      .run(chat, String(name || '').slice(0, 100), String(actor || ''), Date.now());
    return true;
  }

  removeGroup(chat) {
    if (typeof chat !== 'string' || !chat.endsWith('@g.us')) throw new Error('Este comando precisa ser usado dentro do grupo autorizado.');
    return this.db.prepare('DELETE FROM authorized_groups WHERE chat=?').run(chat).changes === 1;
  }

  isGroupAllowed(chat) {
    return !!this.db.prepare('SELECT 1 FROM authorized_groups WHERE chat=?').get(String(chat || ''));
  }

  listGroups() {
    return this.db.prepare('SELECT chat,name,created_by,created_at FROM authorized_groups ORDER BY created_at DESC').all();
  }
}
