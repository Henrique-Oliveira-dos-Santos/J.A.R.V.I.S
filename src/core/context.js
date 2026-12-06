// Memória pessoal MANUAL: o Jarvis apenas LÊ estes arquivos (nunca escreve).
import fs from 'node:fs';
import path from 'node:path';

export const MEMORY_FILES = ['SOBRE_MIM.md', 'PERSONALIDADE.md', 'PREFERENCIAS.md', 'INSTRUCOES.md'];
const MAX_CHARS = 8000;

export function loadMemory(dir) {
  const out = {};
  for (const f of MEMORY_FILES) {
    const p = path.join(dir, f);
    let text = '';
    try { text = fs.readFileSync(p, 'utf8'); } catch { /* ausente */ }
    // Remove comentários HTML do modelo; se sobrar vazio, é só o template.
    const clean = text.replace(/<!--[\s\S]*?-->/g, '').replace(/^#.*$/gm, '').trim();
    out[f] = { exists: text !== '', filled: clean.length > 0, text: text.slice(0, MAX_CHARS) };
  }
  return out;
}

export function memoryBlock(mem) {
  const parts = [];
  for (const f of MEMORY_FILES) if (mem[f].filled) parts.push(`### ${f}\n${mem[f].text.trim()}`);
  return parts.length ? parts.join('\n\n') : '(O proprietário ainda não preencheu os arquivos de memória. Não invente nada sobre ele.)';
}
