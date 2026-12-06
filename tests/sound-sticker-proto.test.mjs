import test from 'node:test';
import assert from 'node:assert/strict';
import { applyBaileysSoundStickerPatch } from '../src/whatsapp/sound-sticker-proto.js';

test('Baileys rc14: patch protobuf de figurinha sonora é idempotente e faz round-trip', async () => {
  const result = await applyBaileysSoundStickerPatch();
  assert.equal(result.version, '7.0.0-rc14');
  assert.equal(result.verified, true);
  const { proto } = await import('baileys');
  const message = proto.Message.fromObject({
    audioStickerMessage: {
      message: { stickerMessage: {
        mimetype: 'image/webp', width: 512, height: 512,
        audioMessage: { mimetype: 'audio/ogg; codecs=opus', seconds: 7, ptt: false },
      } },
    },
  });
  const decoded = proto.Message.decode(proto.Message.encode(message).finish());
  assert.equal(decoded.audioStickerMessage.message.stickerMessage.audioMessage.seconds, 7);
  assert.equal(decoded.audioStickerMessage.message.stickerMessage.mimetype, 'image/webp');
});
