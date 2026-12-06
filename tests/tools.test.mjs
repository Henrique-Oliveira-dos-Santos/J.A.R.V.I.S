import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isPrivateIp, assertPublicUrl, htmlToText, parseDuckDuckGo, safeFetchText } from '../src/tools/net.js';
import { validateArgs } from '../src/tools/registry.js';
import { safeJoin } from '../src/tools/builtin.js';
import { parseCommand } from '../src/system/commands.js';
import { extractJson } from '../src/core/brain.js';
import { parseEnv } from '../src/config.js';

test('SSRF: IPs privados/locais/metadata bloqueados; públicos liberados', async () => {
  for (const ip of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.16.0.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:127.0.0.1', '0.0.0.0']) assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700::1111']) assert.equal(isPrivateIp(ip), false, ip);
  for (const u of ['http://localhost:3001/', 'http://127.0.0.1/', 'http://[::1]/', 'file:///etc/passwd', 'ftp://x.com', 'http://user:pw@8.8.8.8/']) await assert.rejects(assertPublicUrl(u, async (h) => (h === 'localhost' ? [{ address: '127.0.0.1' }] : [{ address: '8.8.8.8' }])), undefined, u);
  assert.equal((await assertPublicUrl('https://exemplo.com/a', async () => [{ address: '93.184.216.34' }])).hostname, 'exemplo.com');
  await assert.rejects(assertPublicUrl('https://interno.exemplo.com', async () => [{ address: '8.8.8.8' }, { address: '10.0.0.1' }]), /bloqueado/);
});

test('SSRF: redirecionamento para rede local é barrado a cada salto', async () => {
  const fakeFetch = async (u) => (String(u).includes('bom.com') ? new Response(null, { status: 302, headers: { location: 'http://interno.local/segredo' } }) : new Response('segredo'));
  const resolver = async (h) => [{ address: h === 'interno.local' ? '192.168.0.9' : '8.8.8.8' }];
  await assert.rejects(safeFetchText('https://bom.com/x', { fetchImpl: fakeFetch, resolver }), /bloqueado/);
});

test('safeFetchText limita tamanho', async () => {
  const big = new Response('a'.repeat(2_000_000));
  const r = await safeFetchText('https://bom.com/', { fetchImpl: async () => big, resolver: async () => [{ address: '8.8.8.8' }], maxBytes: 50_000 });
  assert.ok(r.text.length < 200_000);
});

test('parser do DuckDuckGo (fixture) e htmlToText', () => {
  const html = `<div class="result"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fpt.wikipedia.org%2Fwiki%2FCampina_Grande&amp;rut=abc">Campina Grande &amp; região</a><a class="result__snippet" href="x">Cidade da <b>Paraíba</b>.</a></div>`;
  const r = parseDuckDuckGo(html);
  assert.equal(r[0].url, 'https://pt.wikipedia.org/wiki/Campina_Grande'); assert.equal(r[0].title, 'Campina Grande & região'); assert.match(r[0].snippet, /Cidade da Paraíba/);
  assert.equal(htmlToText('<script>x()</script><p>Olá&nbsp;mundo</p>'), 'Olá mundo');
});

test('validateArgs: tipos, limites, desconhecidos, obrigatórios, enum, padrão', () => {
  const s = { q: { type: 'string', required: true, max: 5 }, n: { type: 'integer', min: 1, max: 9, default: 3 }, k: { type: 'enum', values: ['a', 'b'] } };
  assert.deepEqual(validateArgs(s, { q: ' ab ' }).value, { q: 'ab', n: 3 });
  assert.equal(validateArgs(s, { q: 'abcdefg' }).ok, false);
  assert.equal(validateArgs(s, {}).ok, false);
  assert.equal(validateArgs(s, { q: 'a', n: 99 }).ok, false);
  assert.equal(validateArgs(s, { q: 'a', n: '4' }).value.n, 4);
  assert.equal(validateArgs(s, { q: 'a', k: 'z' }).ok, false);
  assert.equal(validateArgs(s, { q: 'a', extra: 1 }).ok, false);
  assert.equal(validateArgs(s, null).ok, false);
  assert.equal(validateArgs(s, { q: { $ne: 1 } }).ok, false);
});

test('safeJoin: bloqueia ../ e links simbólicos para fora', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sj-')); fs.mkdirSync(path.join(d, 'ok')); fs.writeFileSync(path.join(d, 'ok', 'a.mp3'), 'x'); fs.writeFileSync(path.join(d, 'segredo.txt'), 's');
  fs.symlinkSync(path.join(d, 'segredo.txt'), path.join(d, 'ok', 'link.txt'));
  assert.ok(safeJoin(path.join(d, 'ok'), 'a.mp3'));
  for (const n of ['../segredo.txt', '/etc/passwd', 'link.txt', 'nao-existe.mp3', '..\\segredo.txt']) assert.equal(safeJoin(path.join(d, 'ok'), n), null, n);
});

test('parseCommand: variações naturais dos comandos pedidos', () => {
  const c = (t) => parseCommand(t);
  assert.deepEqual(c('Jarvis, adicione 3 pontos para João'), { type: 'add_points', amount: 3, who: 'João' });
  assert.deepEqual(c('jarvis adicione 10 pontos pra Maria da Silva.'), { type: 'add_points', amount: 10, who: 'Maria da Silva' });
  assert.deepEqual(c('Jarvis, remova 2 pontos de João'), { type: 'remove_points', amount: 2, who: 'João' });
  assert.deepEqual(c('Jarvis, consulte os pontos de João'), { type: 'query_points', who: 'João' });
  assert.equal(c('Jarvis, bloqueie João').type, 'block'); assert.equal(c('Jarvis, libere João').type, 'unblock');
  assert.equal(c('Jarvis, mostre todos os usuários').type, 'list_users');
  assert.equal(c('Jarvis, mostre o histórico de créditos').type, 'credit_history');
  assert.equal(c('Jarvis, revise o sistema').type, 'audit'); assert.equal(c('Jarvis, mostre seus comandos').type, 'help');
  assert.deepEqual(c('Jarvis, modo privado'), { type: 'set_access_mode', mode: 'owner_only' });
  assert.deepEqual(c('Jarvis, modo grupos autorizados'), { type: 'set_access_mode', mode: 'authorized' });
  assert.deepEqual(c('Jarvis, modo geral'), { type: 'set_access_mode', mode: 'general' });
  assert.equal(c('Jarvis, autorizar este grupo').type, 'authorize_current_group');
  assert.equal(c('Jarvis, listar grupos autorizados').type, 'list_authorized_groups');
  assert.equal(c('Jarvis, status de acesso').type, 'access_status');
  assert.equal(c('Jarvis, autorize +55 83 98888-7777 João').type, 'authorize');
  for (const t of ['como adicionar pontos no meu jogo?', 'me conte uma piada', 'bloqueie o trânsito da rua? não entendi', 'o que conversamos ontem?']) assert.equal(c(t), null, t);
});

test('extractJson: tolera cercas de código e texto extra', () => {
  assert.deepEqual(extractJson('```json\n{"action":"final","text":"oi"}\n```'), { action: 'final', text: 'oi' });
  assert.deepEqual(extractJson('Claro! {"action":"tool","tool":"x","args":{"a":{"b":1}}} fim'), { action: 'tool', tool: 'x', args: { a: { b: 1 } } });
  assert.equal(extractJson('sem json'), null);
});

test('parseEnv: comentários, aspas e valores com =', () => {
  assert.deepEqual(parseEnv('# c\nA=1\nB="x y"\nC=a=b\n\nD=\n'), { A: '1', B: 'x y', C: 'a=b', D: '' });
});
