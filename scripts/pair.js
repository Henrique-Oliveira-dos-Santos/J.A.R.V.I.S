import readline from 'node:readline/promises';
import { loadConfig } from '../src/config.js';
import { startWhatsApp } from '../src/whatsapp/connection.js';
import { buildApp } from '../src/app.js';
import { createLogger } from '../src/logger.js';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const num = (await rl.question('Digite o número para receber o código (com DDI+DDD, só dígitos): ')).replace(/\D/g, '');
rl.close();

if (num.length < 10) { console.error('Número inválido.'); process.exit(1); }

const cfg = loadConfig();
const logger = createLogger(cfg.logsDir);
const app = buildApp(cfg, { wa: null, logger });
let started;
try {
  started = await startWhatsApp({ cfg, logger, getHandler: () => app.handler, pairingNumber: num, resetPending: process.argv.includes('--reset-pairing') });
} catch (e) {
  logger.error(e.message);
  process.exit(1);
}
const { wa, stop } = started;
app.wa = wa;
app.handler.wa = wa;

process.on('SIGINT', () => { stop(); process.exit(0); });