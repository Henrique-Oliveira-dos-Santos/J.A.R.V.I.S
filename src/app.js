// Composição: liga banco, usuários, histórico, IA, ferramentas, cérebro e handler.
import fs from 'node:fs';
import path from 'node:path';
import { openDatabase } from './database/db.js';
import { UserStore } from './database/users.js';
import { AccessStore } from './database/access.js';
import { History } from './database/history.js';
import { LLMClient, loadProviders } from './core/llm.js';
import { Brain } from './core/brain.js';
import { ToolRegistry } from './tools/registry.js';
import { registerBuiltins } from './tools/builtin.js';
import { Media } from './tools/media.js';
import { Handler } from './whatsapp/handler.js';
import { DownloadManager } from './downloads/manager.js';
import { YtDlpProvider } from './downloads/providers/ytdlp.js';
import { CobaltProvider } from './downloads/providers/cobalt.js';
import { VexProvider } from './downloads/providers/vex.js';
import { runAudit } from './system/audit.js';

export function buildApp(cfg, { wa, llm = null, dbFile = null, logger = console, downloads = null } = {}) {
  const db = openDatabase(dbFile || path.join(cfg.dataDir, 'jarvis.db'));
  for (const d of ['audio', 'files']) fs.mkdirSync(path.join(cfg.dataDir, d), { recursive: true });
  fs.mkdirSync(path.dirname(cfg.menuGifPath), { recursive: true });
  const users = new UserStore(db, { ownerNumber: cfg.ownerNumber, ownerLids: cfg.ownerLids, defaultPoints: cfg.defaultPoints });
  const access = new AccessStore(db);
  const history = new History(db);
  const client = llm || new LLMClient({ providers: loadProviders(cfg), db, timeoutMs: cfg.llm.timeoutMs });
  const media = new Media(cfg.tempDir);
  const dl = downloads || new DownloadManager({ cfg, providers: [new YtDlpProvider({ cfg }), new CobaltProvider({ cfg }), new VexProvider({ cfg })], logger });
  const registry = new ToolRegistry();
  const helpers = registerBuiltins(registry, { cfg, llm: client, media, downloads: dl });
  const brain = new Brain({ llm: client, registry, history, cfg });
  const app = { cfg, db, users, access, history, llm: client, media, downloads: dl, registry, brain, helpers, wa, logger };
  app.audit = () => runAudit(app);
  app.handler = new Handler({ cfg, users, access, history, brain, registry, llm: client, media, downloads: dl, wa, audit: app.audit, logger });
  return app;
}
