import { loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { buildApp } from './app.js';
import { startWhatsApp } from './whatsapp/connection.js';

const cfg = loadConfig();
const logger = createLogger(cfg.logsDir);
const args = process.argv.slice(2);

if (!cfg.ownerNumber || cfg.ownerNumber.length < 10) {
  logger.error('OWNER_NUMBER não configurado (falha fechada: nada será processado). Rode: npm run setup');
  process.exit(1);
}
const app = buildApp(cfg, { wa: null, logger });
const holder = { stop: () => {} };
const pairIdx = args.indexOf('--code');
const nextArg = pairIdx >= 0 ? args[pairIdx + 1] : undefined; // só vale como número se não for outra opção (--...)
let started;
try {
  started = await startWhatsApp({ cfg, logger, getHandler: () => app.handler, resetPending: args.includes('--reset-pairing'), pairingNumber: pairIdx >= 0 ? (nextArg && !nextArg.startsWith('--') ? nextArg : cfg.ownerNumber) : null });
} catch (e) {
  logger.error(e.message);
  process.exit(1);
}
const { wa, stop } = started;
app.wa = wa; app.handler.wa = wa; holder.stop = stop;
logger.info('◈ J.A.R.V.I.S. inicializado. Aguardando conexão com o WhatsApp…');
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { logger.info('Encerrando…'); holder.stop(); setTimeout(() => process.exit(0), 500); });
process.on('unhandledRejection', (e) => logger.error('[unhandledRejection]', e));
