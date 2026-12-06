#!/usr/bin/env node
// Verifica, na SUA máquina/Termux, o que realmente funciona. Nada é enviado ao WhatsApp.
// Uso:  node scripts/probe-providers.js                       -> status dos provedores
//       node scripts/probe-providers.js <link> [<link> ...]   -> lê a ficha de cada link (título, autor, duração, opções)
//       node scripts/probe-providers.js --download <link>     -> baixa a 1ª opção em temp/ e mostra o tamanho (apaga depois)
import { loadConfig } from '../src/config.js';
import { DownloadManager } from '../src/downloads/manager.js';
import { YtDlpProvider } from '../src/downloads/providers/ytdlp.js';
import { CobaltProvider } from '../src/downloads/providers/cobalt.js';
import { VexProvider } from '../src/downloads/providers/vex.js';

const args = process.argv.slice(2);
const doDownload = args[0] === '--download'; const links = args.filter((a) => !a.startsWith('--'));
const cfg = loadConfig();
const m = new DownloadManager({ cfg, providers: [new YtDlpProvider({ cfg }), new CobaltProvider({ cfg }), new VexProvider({ cfg })] });

console.log('== Provedores (ordem de tentativa) ==');
const st = await m.status();
for (const p of st.providers) console.log(`${p.ok ? '[OK] ' : '[--] '}${p.name}${p.version ? ` ${p.version}` : ''}${p.reason ? ` — ${p.reason}` : ''}`);
if (!st.ok) { console.log('\nNenhum provedor disponível. Instale o yt-dlp: pkg install python ffmpeg && pip install -U yt-dlp'); process.exit(1); }

for (const link of links) {
  console.log(`\n== ${link} ==`);
  const hit = m.extractUrl(link);
  if (!hit) { console.log('Link fora das plataformas suportadas.'); continue; }
  try {
    const t0 = Date.now(); const { text, info } = await m.offer('probe', hit);
    console.log(text.split('\n').slice(0, -2).join('\n')); console.log(`(consulta em ${((Date.now() - t0) / 1000).toFixed(1)} s; provedor: ${info.provider || 'nenhum — só reserva'})`);
    if (doDownload) { const t1 = Date.now(); const out = await m.fulfil('probe', info.options[0].id); console.log(`Download: ${out.text} em ${((Date.now() - t1) / 1000).toFixed(1)} s`); }
  } catch (e) { console.log(`FALHOU: ${e.message}`); }
}
