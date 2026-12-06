import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMessage, unwrap } from '../src/whatsapp/normalize.js';

const dl = async (node, type) => Buffer.from(`${type}:${node.id}`);
const base = (message, key = {}) => ({ key: { id: 'A1', remoteJid: '5583999990000@s.whatsapp.net', fromMe: false, ...key }, pushName: 'Tiago', messageTimestamp: 1761800000, message });

test('texto simples, extendido e legenda', () => {
  assert.equal(normalizeMessage(base({ conversation: 'oi' }), { download: dl }).text, 'oi');
  assert.equal(normalizeMessage(base({ extendedTextMessage: { text: 'link' } }), { download: dl }).text, 'link');
  const m = normalizeMessage(base({ imageMessage: { caption: 'foto', id: 'i' } }), { download: dl });
  assert.equal(m.text, 'foto'); assert.deepEqual(m.media.kinds, ['image']); assert.equal(m.media.primary, 'image');
});

test('desembrulha mensagens efêmeras e de visualização única', () => {
  const m = normalizeMessage(base({ ephemeralMessage: { message: { viewOnceMessage: { message: { conversation: 'secreto' } } } } }), { download: dl });
  assert.equal(m.text, 'secreto');
});

test('mídia respondida (quoted) é encontrada e baixada sob demanda', async () => {
  const m = normalizeMessage(base({ extendedTextMessage: { text: 'faça figurinha', contextInfo: { quotedMessage: { stickerMessage: { id: 's1', mimetype: 'image/webp' } } } } }), { download: dl });
  assert.deepEqual(m.media.kinds, ['sticker']); assert.equal(m.media.primary, null);
  const got = await m.media.get(['sticker']).get(); assert.equal(got.buffer.toString(), 'sticker:s1');
  assert.equal(m.media.get(['audio']), null);
});

test('mídia atual tem prioridade sobre a respondida', async () => {
  const m = normalizeMessage(base({ imageMessage: { id: 'cur', contextInfo: { quotedMessage: { imageMessage: { id: 'old' } } } } }), { download: dl });
  assert.equal((await m.media.get(['image']).get()).buffer.toString(), 'image:cur');
});

test('arquivo acima de 20 MB é recusado antes de baixar', async () => {
  const m = normalizeMessage(base({ audioMessage: { id: 'a', fileLength: 30 * 1024 * 1024 } }), { download: dl });
  await assert.rejects(m.media.get(['audio']).get(), /grande demais/);
});

test('remetente em grupo e PN alternativo (LID)', () => {
  const g = normalizeMessage(base({ conversation: 'x' }, { remoteJid: '1203@g.us', participant: '99@lid', participantAlt: '5583999990000@s.whatsapp.net' }), { download: dl });
  assert.equal(g.isGroup, true); assert.equal(g.sender, '99@lid'); assert.equal(g.senderAlt, '5583999990000@s.whatsapp.net');
  const p = normalizeMessage(base({ conversation: 'x' }, { remoteJid: '99@lid', remoteJidAlt: '5583999990000@s.whatsapp.net' }), { download: dl });
  assert.equal(p.senderAlt, '5583999990000@s.whatsapp.net');
});

test('ignora status, newsletters, reações, protocolo e mensagens sem conteúdo', () => {
  assert.equal(normalizeMessage(base({ conversation: 'x' }, { remoteJid: 'status@broadcast' }), { download: dl }), null);
  assert.equal(normalizeMessage(base({ reactionMessage: { text: '👍' } }), { download: dl }), null);
  assert.equal(normalizeMessage(base({ protocolMessage: {} }), { download: dl }), null);
  assert.equal(normalizeMessage({ key: { id: 'x', remoteJid: 'a@s.whatsapp.net' } }, { download: dl }), null);
});


test('seleção da lista Native Flow é normalizada para o ID da qualidade', () => {
  const rowId = 'jarvis:dl:video:720';
  const m = normalizeMessage(base({ interactiveResponseMessage: {
    body: { text: 'MP4 720p' },
    nativeFlowResponseMessage: { name: 'single_select', paramsJson: JSON.stringify({ id: rowId }) },
  } }), { download: dl });
  assert.equal(m.text, rowId);

  const alternate = normalizeMessage(base({ interactiveResponseMessage: {
    body: { text: 'Enviado' },
    nativeFlowResponseMessage: { name: 'single_select', paramsJson: JSON.stringify({ selected_row_id: 'jarvis:dl:audio' }) },
  } }), { download: dl });
  assert.equal(alternate.text, 'jarvis:dl:audio');
});

test('respostas de lista, botões e template continuam reconhecidas', () => {
  assert.equal(normalizeMessage(base({ listResponseMessage: { singleSelectReply: { selectedRowId: 'jarvis:dl:cancel' } } }), { download: dl }).text, 'jarvis:dl:cancel');
  assert.equal(normalizeMessage(base({ buttonsResponseMessage: { selectedButtonId: 'jarvis:dl:audio' } }), { download: dl }).text, 'jarvis:dl:audio');
  assert.equal(normalizeMessage(base({ templateButtonReplyMessage: { selectedId: 'jarvis:dl:video:360' } }), { download: dl }).text, 'jarvis:dl:video:360');
});
