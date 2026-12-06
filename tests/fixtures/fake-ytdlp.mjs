#!/usr/bin/env node
// yt-dlp falso para testes: lê FAKE_FIXTURE (JSON) e registra os argumentos em FAKE_LOG.
import fs from 'node:fs';
import path from 'node:path';
const argv = process.argv.slice(2);
if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(argv) + '\n');
if (argv.includes('--version')) { console.log('2099.01.01'); process.exit(0); }
const url = argv[argv.length - 1];
const fx = JSON.parse(fs.readFileSync(process.env.FAKE_FIXTURE, 'utf8'));
if (fx.fail && url.includes(fx.fail)) { console.error('ERROR: [Instagram] login required'); process.exit(1); }
if (argv.includes('--dump-single-json')) {
  if (url.startsWith('ytsearch')) { console.log(JSON.stringify({ entries: fx.search || [] })); process.exit(0); }
  console.log(JSON.stringify(fx.info)); process.exit(0);
}
const out = argv[argv.indexOf('-o') + 1];
const dir = path.dirname(out);
if (fx.downloadFail) { console.error('ERROR: HTTP Error 403: Forbidden'); process.exit(1); }
const audio = argv.includes('-x') || argv.includes('bestaudio[ext=m4a]/bestaudio/best');
const ext = audio ? (argv.includes('-x') ? 'mp3' : 'm4a') : 'mp4';
const n = fx.items || 1;
for (let i = 1; i <= n; i++) fs.writeFileSync(path.join(dir, `${String(i).padStart(5, '0')}.${ext}`), Buffer.alloc(fx.bytes || 2048, 7));
