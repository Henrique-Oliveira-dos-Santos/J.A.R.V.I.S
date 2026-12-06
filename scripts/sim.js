// Simulador de console: conversa com o Jarvis SEM WhatsApp (usa a IA real configurada no .env).
// Uso: npm run sim            (como proprietário)
//      npm run sim -- --as 5583988887777   (como usuário comum já cadastrado)
import readline from 'node:readline/promises';
import { loadConfig } from '../src/config.js';
import { buildApp } from '../src/app.js';

const cfg = loadConfig();
const i = process.argv.indexOf('--as');
const phone = i > 0 ? process.argv[i + 1].replace(/\D/g, '') : cfg.ownerNumber || '5500000000000';
const wa = {
  status: () => ({ connected: true, me: cfg.ownerNumber }),
  sendText: async (chat, text) => { console.log(`\n\x1b[36m${text}\x1b[0m\n`); return 'SIM' + Date.now(); },
  sendAttachment: async (chat, a) => console.log(`\n[anexo simulado: ${a.type}, ${a.buffer?.length} bytes]\n`),
};
const app = buildApp(cfg, { wa });
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
console.log(`Simulador — falando como ${phone === cfg.ownerNumber ? 'PROPRIETÁRIO' : phone}. Ctrl+C para sair.`);
let n = 0;
for (;;) {
  const text = await rl.question('> ');
  await app.handler.process({ id: `SIM${Date.now()}${n++}`, chat: `${phone}@s.whatsapp.net`, sender: phone, text, ts: Date.now(), pushName: 'Simulador' });
}
