import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../src/database/db.js';
import { UserStore } from '../src/database/users.js';
import { History, dayRange } from '../src/database/history.js';
import { AccessStore } from '../src/database/access.js';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite');

const mk = () => {
  const db = openDatabase(':memory:');
  return { db, users: new UserStore(db, { ownerNumber: '5583999990000', ownerLids: ['1234567890'], defaultPoints: 3 }), hist: new History(db) };
};

test('dono: validado só por número/LID, nunca por nome', () => {
  const { users } = mk();
  assert.equal(users.isOwner('5583999990000@s.whatsapp.net'), true);
  assert.equal(users.isOwner('1234567890@lid'), true);
  assert.equal(users.isOwner('5583999991111'), false);
  assert.equal(users.isOwner(''), false);
  assert.equal(users.isOwner('Dono'), false);
});

test('cadastro, cobrança e saldo nunca negativo', () => {
  const { users } = mk();
  users.authorize('5583988887777', 'João', 2);
  assert.equal(users.charge('5583988887777', 'm1').balance, 1);
  assert.equal(users.charge('5583988887777', 'm2').balance, 0);
  const r = users.charge('5583988887777', 'm3');
  assert.equal(r.ok, false); assert.equal(r.reason, 'no_points');
  assert.equal(users.get('5583988887777').points, 0);
});

test('cobrança é idempotente por messageId (sem desconto duplicado)', () => {
  const { users } = mk();
  users.authorize('5583988887777', 'João', 5);
  users.charge('5583988887777', 'same');
  const again = users.charge('5583988887777', 'same');
  assert.equal(again.duplicate, true);
  assert.equal(users.get('5583988887777').points, 4);
});

test('usuário bloqueado ou desconhecido não consome nem usa', () => {
  const { users } = mk();
  users.authorize('5583988887777', 'João', 5);
  users.setStatus('5583988887777', 'blocked');
  assert.equal(users.charge('5583988887777', 'x').reason, 'blocked');
  assert.equal(users.charge('5583900000000', 'y').reason, 'unknown');
  assert.equal(users.get('5583988887777').points, 5);
});

test('ajuste administrativo: remover mais que o saldo zera, sem negativo, com log', () => {
  const { users } = mk();
  users.authorize('5583988887777', 'João', 2);
  const r = users.adjust('5583988887777', -10, 'owner');
  assert.equal(r.balance, 0); assert.equal(r.applied, -2);
  users.adjust('5583988887777', 3, 'owner');
  assert.equal(users.get('5583988887777').points, 3);
  assert.ok(users.creditHistory('5583988887777').length >= 3);
});

test('proprietário não pode ser cadastrado como usuário comum', () => {
  const { users } = mk();
  assert.throws(() => users.authorize('5583999990000', 'Eu'));
});

test('resolve nome único, ambíguo e inexistente', () => {
  const { users } = mk();
  users.authorize('5583988887777', 'João', 1);
  users.authorize('5583988886666', 'Maria', 1);
  users.authorize('5583988885555', 'Maria', 1);
  assert.equal(users.resolve('joão').user.phone, '5583988887777');
  assert.match(users.resolve('Maria').error, /2 usuários/);
  assert.match(users.resolve('Zé').error, /Não encontrei/);
});

test('concorrência: 50 cobranças simultâneas com saldo 10 => exatamente 10 aprovadas', async () => {
  const { users } = mk();
  users.authorize('5583988887777', 'João', 10);
  const rs = await Promise.all(Array.from({ length: 50 }, (_, i) => Promise.resolve().then(() => users.charge('5583988887777', 'c' + i))));
  assert.equal(rs.filter((r) => r.ok).length, 10);
  assert.equal(users.get('5583988887777').points, 0);
});

test('histórico: grava, deduplica, busca sem acento e por intervalo', () => {
  const { hist } = mk();
  const now = Date.now();
  assert.equal(hist.record({ waId: 'A1', chat: 'c', phone: '1', direction: 'in', text: 'Quero aprender programação em Python', ts: now - 1000 }), true);
  assert.equal(hist.record({ waId: 'A1', chat: 'c', phone: '1', direction: 'in', text: 'duplicada', ts: now }), false);
  hist.record({ waId: 'A2', chat: 'c', phone: '1', direction: 'out', text: 'Claro, vamos de Python.', ts: now });
  assert.equal(hist.search('c', 'conversa sobre programacao').length, 1);
  assert.equal(hist.search('c', 'receita de bolo').length, 0);
  assert.equal(hist.last('c', { direction: 'in', limit: 1 })[0].wa_id, 'A1');
  assert.equal(hist.range('c', now - 5000, now + 5000).length, 2);
});

test('dayRange: ontem cobre exatamente 24h no fuso', () => {
  const r = dayRange('ontem', 'America/Fortaleza', new Date('2026-10-30T15:00:00Z'));
  assert.equal(r.date, '2026-10-29');
  assert.equal(r.end - r.start, 86400000);
  assert.equal(new Date(r.start).toISOString(), '2026-10-29T03:00:00.000Z');
});


test('proprietário tem saldo persistente e pontos usam a mesma cobrança idempotente', () => {
  const { users, db } = mk();
  assert.equal(users.get('5583999990000').points, 3);
  const charged = users.charge('5583999990000', 'owner-message');
  assert.equal(charged.ok, true);
  assert.equal(charged.balance, 2);
  assert.equal(users.charge('5583999990000', 'owner-message').duplicate, true);
  assert.equal(users.get('5583999990000').points, 2);
  assert.equal(users.resolve('mim').user.is_owner, 1);
  assert.equal(users.list().some((u) => u.is_owner), false);
  assert.equal(users.setStatus('5583999990000', 'blocked'), false);
  assert.ok(users.creditHistory('5583999990000').some((x) => x.reason === 'uso'));
});

test('modos e grupos autorizados persistem no SQLite', () => {
  const db = openDatabase(':memory:');
  const access = new AccessStore(db);
  assert.equal(access.getMode(), 'authorized');
  access.setMode('general');
  access.authorizeGroup('120012345678@g.us', 'owner');
  assert.equal(access.getMode(), 'general');
  assert.equal(access.isGroupAllowed('120012345678@g.us'), true);
  assert.equal(access.listGroups().length, 1);
  assert.equal(access.removeGroup('120012345678@g.us'), true);
  assert.equal(access.isGroupAllowed('120012345678@g.us'), false);
});

test('banco antigo recebe coluna is_owner sem recriar ou apagar usuários', () => {
  const file = path.join(os.tmpdir(), `jarvis-old-${Date.now()}.sqlite`);
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE users (phone TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', points INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'authorized', created_at INTEGER NOT NULL); INSERT INTO users(phone,name,points,status,created_at) VALUES('5583988887777','João',4,'authorized',1);`);
  old.close();
  const db = openDatabase(file);
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  assert.ok(cols.includes('is_owner'));
  assert.equal(db.prepare('SELECT points FROM users WHERE phone=?').get('5583988887777').points, 4);
  db.close(); fs.rmSync(file, { force: true });
});
