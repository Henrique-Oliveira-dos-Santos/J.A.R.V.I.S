// Roda a auditoria fora do WhatsApp (o módulo WHATSAPP aparecerá como falha, pois não há conexão).
import { loadConfig } from '../src/config.js';
import { buildApp } from '../src/app.js';
import { auditModules, formatAudit } from '../src/system/audit.js';
const cfg = loadConfig();
const app = buildApp(cfg, { wa: null });
console.log(formatAudit(await auditModules(app)));
