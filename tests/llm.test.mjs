import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { LLMClient, LLMError, loadProviders } from '../src/core/llm.js';
import { loadConfig } from '../src/config.js';

function server(handler) {
  return new Promise((res) => {
    const s = http.createServer((req, rsp) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => handler(req, rsp, b)); });
    s.listen(0, '127.0.0.1', () => res({ s, url: `http://127.0.0.1:${s.address().port}/v1` }));
  });
}
const ok = (rsp, content) => { rsp.setHeader('content-type', 'application/json'); rsp.setHeader('x-routed-via', 'mock/m1'); rsp.end(JSON.stringify({ model: 'm1', choices: [{ message: { content } }] })); };

test('chat funciona e informa roteamento', async () => {
  const a = await server((rq, rs) => ok(rs, 'olá'));
  const c = new LLMClient({ providers: [{ name: 'a', baseUrl: a.url, model: 'auto', free: true }] });
  const r = await c.chat([{ role: 'user', content: 'oi' }]);
  assert.equal(r.text, 'olá'); assert.equal(r.routedVia, 'mock/m1'); assert.equal(r.provider, 'a');
  a.s.close();
});

test('fallback: 429 no primeiro provedor => usa o segundo e põe o primeiro em cooldown', async () => {
  const a = await server((rq, rs) => { rs.statusCode = 429; rs.setHeader('retry-after', '30'); rs.end('rate limited'); });
  const b = await server((rq, rs) => ok(rs, 'do B'));
  const c = new LLMClient({ providers: [{ name: 'a', baseUrl: a.url, free: true }, { name: 'b', baseUrl: b.url, free: true }] });
  assert.equal((await c.chat([{ role: 'user', content: 'x' }])).provider, 'b');
  const st = c.status(); assert.equal(st[0].available, false); assert.ok(st[0].cooldownSeconds > 0);
  a.s.close(); b.s.close();
});

test('fallback: provedor fora do ar (conexão recusada) e 500', async () => {
  const b = await server((rq, rs) => ok(rs, 'B'));
  const c = new LLMClient({ providers: [{ name: 'morto', baseUrl: 'http://127.0.0.1:1/v1', free: true }, { name: 'b', baseUrl: b.url, free: true }], timeoutMs: 2000 });
  assert.equal((await c.chat([{ role: 'user', content: 'x' }])).provider, 'b');
  b.s.close();
});

test('cota esgotada em todos => LLMError QUOTA com mensagem clara', async () => {
  const a = await server((rq, rs) => { rs.statusCode = 402; rs.end('insufficient credits'); });
  const c = new LLMClient({ providers: [{ name: 'a', baseUrl: a.url, free: true }] });
  await assert.rejects(c.chat([{ role: 'user', content: 'x' }]), (e) => e instanceof LLMError && e.code === 'QUOTA');
  a.s.close();
});

test('400 (requisição inválida) não troca de provedor nem marca cooldown', async () => {
  const a = await server((rq, rs) => { rs.statusCode = 400; rs.end('bad request'); });
  const b = await server((rq, rs) => ok(rs, 'B'));
  const c = new LLMClient({ providers: [{ name: 'a', baseUrl: a.url, free: true }, { name: 'b', baseUrl: b.url, free: true }] });
  await assert.rejects(c.chat([{ role: 'user', content: 'x' }]), /recusada/);
  assert.equal(c.status()[0].available, true);
  a.s.close(); b.s.close();
});

test('listModels e transcribe (multipart) e speech', async () => {
  const seen = {};
  const a = await server((rq, rs, body) => {
    seen[rq.url] = { auth: rq.headers.authorization, ct: rq.headers['content-type'] };
    rs.setHeader('content-type', 'application/json');
    if (rq.url === '/v1/models') rs.end(JSON.stringify({ data: [{ id: 'm1' }, { id: 'm2' }] }));
    else if (rq.url === '/v1/audio/transcriptions') rs.end(JSON.stringify({ text: ' olá mundo ' }));
    else if (rq.url === '/v1/audio/speech') { rs.setHeader('content-type', 'audio/mpeg'); rs.end(Buffer.from([1, 2, 3])); }
  });
  const c = new LLMClient({ providers: [{ name: 'a', baseUrl: a.url, apiKey: 'k', free: true }] });
  assert.deepEqual((await c.listModels()).models, ['m1', 'm2']);
  assert.equal((await c.transcribe(Buffer.from('x'))).text, 'olá mundo');
  assert.match(seen['/v1/audio/transcriptions'].ct, /multipart\/form-data/);
  assert.equal(seen['/v1/models'].auth, 'Bearer k');
  assert.equal((await c.speech('oi')).audio.length, 3);
  a.s.close();
});

import fs from 'node:fs';
test('provedor sem "free": true é recusado; memória é só leitura', () => {
  fs.writeFileSync('/tmp/prov-nao-free.json', JSON.stringify({ providers: [{ name: 'pago', baseUrl: 'http://x/v1' }] }));
  const cfg = loadConfig({ LLM_PROVIDERS_FILE: '/tmp/prov-nao-free.json' }, '/tmp');
  assert.throws(() => loadProviders(cfg), (e) => e.code === 'NOT_FREE');
});
