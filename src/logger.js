// Log técnico em arquivo + console. NUNCA registra o conteúdo das mensagens; números são mascarados.
import fs from 'node:fs';
import path from 'node:path';

export function createLogger(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'jarvis.log');
  const mask = (s) => String(s).replace(/\b(\d{2})\d{5,9}(\d{2})\b/g, '$1•••••$2');
  const w = (lvl, args) => {
    const line = `${new Date().toISOString()} ${lvl} ${mask(args.map((a) => (a instanceof Error ? a.message : typeof a === 'string' ? a : JSON.stringify(a))).join(' '))}`;
    try { if (fs.existsSync(file) && fs.statSync(file).size > 2_000_000) fs.renameSync(file, file + '.1'); fs.appendFileSync(file, line + '\n'); } catch { /* sem disco */ }
    return line;
  };
  return {
    info: (...a) => console.log(`\x1b[36m${w('INFO', a)}\x1b[0m`), warn: (...a) => console.warn(`\x1b[33m${w('WARN', a)}\x1b[0m`), error: (...a) => console.error(`\x1b[31m${w('ERRO', a)}\x1b[0m`),
  };
}
