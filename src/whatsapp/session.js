// Inspeção NÃO destrutiva da pasta de credenciais do Baileys (auth/creds.json).
// Nunca apaga nada: no máximo MOVE a pasta para um nome com data (recuperável), e só quando o usuário pede.
import fs from 'node:fs';
import path from 'node:path';

// Estados:
//  none       — sem credenciais (primeiro vínculo) ou credenciais geradas sem tentativa de vínculo
//  pending    — um pareamento por código foi INICIADO e não concluído (há "me" mas não há "account")
//  linked     — vínculo concluído (há "account", necessária para enviar mensagens)
//  unreadable — creds.json existe mas não pôde ser lido (não mexer)
export function inspectAuthDir(authDir) {
  const file = path.join(authDir, 'creds.json');
  if (!fs.existsSync(file)) return { state: 'none' };
  let c;
  try { c = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return { state: 'unreadable' }; }
  if (c?.account) return { state: 'linked' };
  if (c?.me?.id) return { state: 'pending' };
  return { state: 'none' };
}

export function quarantineAuthDir(authDir, now = Date.now()) {
  const base = String(authDir).replace(/[\\/]+$/, '');
  const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
  const dest = `${base}.pendente-${stamp}`;
  if (fs.existsSync(dest)) throw new Error('Destino de backup já existe; nada foi movido.');
  fs.renameSync(base, dest);
  return dest;
}
