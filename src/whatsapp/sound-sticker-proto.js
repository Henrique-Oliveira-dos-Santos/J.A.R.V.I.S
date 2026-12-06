// Compatibilidade local para figurinhas sonoras no Baileys 7.0.0-rc14.
// A versão usada pelo J.A.R.V.I.S. ainda não declara Message.audioStickerMessage (134)
// nem StickerMessage.audioMessage (26). O patch é aplicado com âncoras estritas,
// validado por round-trip protobuf e interrompe a inicialização se o schema mudar.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const EXPECTED_BAILEYS = '7.0.0-rc14';

const MESSAGE_EDITS = [
  {
    name: 'Message.prototype.audioStickerMessage',
    anchor: '        Message.prototype.pollResultSnapshotMessageV3 = null;\n',
    insert: '        Message.prototype.audioStickerMessage = null;\n',
  },
  {
    name: 'Message.prototype._audioStickerMessage',
    anchor: '        Object.defineProperty(Message.prototype, "_pollResultSnapshotMessageV3", {\n'
      + '            get: $util.oneOfGetter($oneOfFields = ["pollResultSnapshotMessageV3"]),\n'
      + '            set: $util.oneOfSetter($oneOfFields)\n'
      + '        });\n',
    insert: '\n        // Virtual OneOf for proto3 optional field\n'
      + '        Object.defineProperty(Message.prototype, "_audioStickerMessage", {\n'
      + '            get: $util.oneOfGetter($oneOfFields = ["audioStickerMessage"]),\n'
      + '            set: $util.oneOfSetter($oneOfFields)\n'
      + '        });\n',
  },
  {
    name: 'Message.encode audioStickerMessage',
    anchor: '            if (m.pollResultSnapshotMessageV3 != null && Object.hasOwnProperty.call(m, "pollResultSnapshotMessageV3"))\n'
      + '                $root.proto.Message.PollResultSnapshotMessage.encode(m.pollResultSnapshotMessageV3, w.uint32(914).fork()).ldelim();\n',
    insert: '            if (m.audioStickerMessage != null && Object.hasOwnProperty.call(m, "audioStickerMessage"))\n'
      + '                $root.proto.Message.FutureProofMessage.encode(m.audioStickerMessage, w.uint32(1074).fork()).ldelim();\n',
  },
  {
    name: 'Message.decode audioStickerMessage',
    anchor: '                case 114: {\n'
      + '                        m.pollResultSnapshotMessageV3 = $root.proto.Message.PollResultSnapshotMessage.decode(r, r.uint32());\n'
      + '                        break;\n'
      + '                    }\n',
    insert: '                case 134: {\n'
      + '                        m.audioStickerMessage = $root.proto.Message.FutureProofMessage.decode(r, r.uint32());\n'
      + '                        break;\n'
      + '                    }\n',
  },
  {
    name: 'Message.fromObject audioStickerMessage',
    anchor: '            if (d.pollResultSnapshotMessageV3 != null) {\n'
      + '                if (typeof d.pollResultSnapshotMessageV3 !== "object")\n'
      + '                    throw TypeError(".proto.Message.pollResultSnapshotMessageV3: object expected");\n'
      + '                m.pollResultSnapshotMessageV3 = $root.proto.Message.PollResultSnapshotMessage.fromObject(d.pollResultSnapshotMessageV3);\n'
      + '            }\n',
    insert: '            if (d.audioStickerMessage != null) {\n'
      + '                if (typeof d.audioStickerMessage !== "object")\n'
      + '                    throw TypeError(".proto.Message.audioStickerMessage: object expected");\n'
      + '                m.audioStickerMessage = $root.proto.Message.FutureProofMessage.fromObject(d.audioStickerMessage);\n'
      + '            }\n',
  },
  {
    name: 'Message.toObject audioStickerMessage',
    anchor: '            if (m.pollResultSnapshotMessageV3 != null && m.hasOwnProperty("pollResultSnapshotMessageV3")) {\n'
      + '                d.pollResultSnapshotMessageV3 = $root.proto.Message.PollResultSnapshotMessage.toObject(m.pollResultSnapshotMessageV3, o);\n'
      + '                if (o.oneofs)\n'
      + '                    d._pollResultSnapshotMessageV3 = "pollResultSnapshotMessageV3";\n'
      + '            }\n',
    insert: '            if (m.audioStickerMessage != null && m.hasOwnProperty("audioStickerMessage")) {\n'
      + '                d.audioStickerMessage = $root.proto.Message.FutureProofMessage.toObject(m.audioStickerMessage, o);\n'
      + '                if (o.oneofs)\n'
      + '                    d._audioStickerMessage = "audioStickerMessage";\n'
      + '            }\n',
  },
];

const STICKER_EDITS = [
  {
    name: 'StickerMessage.prototype.audioMessage',
    anchor: '            StickerMessage.prototype.isLottie = null;\n'
      + '            StickerMessage.prototype.accessibilityLabel = null;\n'
      + '            StickerMessage.prototype.mediaKeyDomain = null;\n',
    insert: '            StickerMessage.prototype.audioMessage = null;\n',
  },
  {
    name: 'StickerMessage.prototype._audioMessage',
    anchor: '            Object.defineProperty(StickerMessage.prototype, "_mediaKeyDomain", {\n'
      + '                get: $util.oneOfGetter($oneOfFields = ["mediaKeyDomain"]),\n'
      + '                set: $util.oneOfSetter($oneOfFields)\n'
      + '            });\n',
    insert: '\n            // Virtual OneOf for proto3 optional field\n'
      + '            Object.defineProperty(StickerMessage.prototype, "_audioMessage", {\n'
      + '                get: $util.oneOfGetter($oneOfFields = ["audioMessage"]),\n'
      + '                set: $util.oneOfSetter($oneOfFields)\n'
      + '            });\n',
  },
  {
    name: 'StickerMessage.encode audioMessage',
    anchor: '                if (m.mediaKeyDomain != null && Object.hasOwnProperty.call(m, "mediaKeyDomain"))\n'
      + '                    w.uint32(184).int32(m.mediaKeyDomain);\n',
    insert: '                if (m.audioMessage != null && Object.hasOwnProperty.call(m, "audioMessage"))\n'
      + '                    $root.proto.Message.AudioMessage.encode(m.audioMessage, w.uint32(210).fork()).ldelim();\n',
  },
  {
    name: 'StickerMessage.decode audioMessage',
    anchor: '                    case 23: {\n'
      + '                            m.mediaKeyDomain = r.int32();\n'
      + '                            break;\n'
      + '                        }\n',
    insert: '                    case 26: {\n'
      + '                            m.audioMessage = $root.proto.Message.AudioMessage.decode(r, r.uint32());\n'
      + '                            break;\n'
      + '                        }\n',
  },
  {
    name: 'StickerMessage.fromObject audioMessage',
    anchor: '                case "BOT":\n'
      + '                case 4:\n'
      + '                    m.mediaKeyDomain = 4;\n'
      + '                    break;\n'
      + '                }\n',
    insert: '                if (d.audioMessage != null) {\n'
      + '                    if (typeof d.audioMessage !== "object")\n'
      + '                        throw TypeError(".proto.Message.StickerMessage.audioMessage: object expected");\n'
      + '                    m.audioMessage = $root.proto.Message.AudioMessage.fromObject(d.audioMessage);\n'
      + '                }\n',
  },
  {
    name: 'StickerMessage.toObject audioMessage',
    anchor: '                if (m.mediaKeyDomain != null && m.hasOwnProperty("mediaKeyDomain")) {\n'
      + '                    d.mediaKeyDomain = o.enums === String ? $root.proto.Message.MediaKeyDomain[m.mediaKeyDomain] === undefined ? m.mediaKeyDomain : $root.proto.Message.MediaKeyDomain[m.mediaKeyDomain] : m.mediaKeyDomain;\n'
      + '                    if (o.oneofs)\n'
      + '                        d._mediaKeyDomain = "mediaKeyDomain";\n'
      + '                }\n',
    insert: '                if (m.audioMessage != null && m.hasOwnProperty("audioMessage")) {\n'
      + '                    d.audioMessage = $root.proto.Message.AudioMessage.toObject(m.audioMessage, o);\n'
      + '                    if (o.oneofs)\n'
      + '                        d._audioMessage = "audioMessage";\n'
      + '                }\n',
  },
];

function applyEdits(source, edits) {
  let result = source;
  for (const edit of edits) {
    const first = result.indexOf(edit.anchor);
    if (first < 0) throw new Error(`Âncora ausente para "${edit.name}". A versão do Baileys mudou; nada foi alterado.`);
    if (result.indexOf(edit.anchor, first + edit.anchor.length) >= 0) {
      throw new Error(`Âncora duplicada para "${edit.name}". Patch cancelado para não corromper o Baileys.`);
    }
    result = result.slice(0, first + edit.anchor.length) + edit.insert + result.slice(first + edit.anchor.length);
  }
  return result;
}

function patchScopedBlock(source, startMarker, endMarker, edits) {
  const start = source.indexOf(startMarker);
  if (start < 0) throw new Error('Bloco Message.StickerMessage não encontrado no WAProto.');
  const end = source.indexOf(endMarker, start);
  if (end < 0) throw new Error('Fim do bloco StickerMessage não encontrado no WAProto.');
  const endAt = end + endMarker.length;
  return source.slice(0, start) + applyEdits(source.slice(start, endAt), edits) + source.slice(endAt);
}

async function verifyRoundTrip(target) {
  const { proto } = await import(pathToFileURL(target).href);
  const sample = proto.Message.fromObject({
    audioStickerMessage: {
      message: {
        stickerMessage: {
          mimetype: 'image/webp',
          isAnimated: false,
          width: 512,
          height: 512,
          audioMessage: {
            mimetype: 'audio/ogg; codecs=opus',
            seconds: 4,
            ptt: false,
          },
        },
      },
    },
  });
  const encoded = proto.Message.encode(sample).finish();
  const decoded = proto.Message.decode(encoded);
  const sticker = decoded.audioStickerMessage?.message?.stickerMessage;
  if (!sticker || sticker.mimetype !== 'image/webp' || sticker.audioMessage?.mimetype !== 'audio/ogg; codecs=opus' || Number(sticker.audioMessage.seconds) !== 4) {
    throw new Error('Falha no teste protobuf de ida e volta para audioStickerMessage (134) / StickerMessage.audioMessage (26).');
  }
  return true;
}

export async function applyBaileysSoundStickerPatch({ rootDir = ROOT } = {}) {
  const pkgPath = path.join(rootDir, 'node_modules', 'baileys', 'package.json');
  const target = path.join(rootDir, 'node_modules', 'baileys', 'WAProto', 'index.js');
  if (!fs.existsSync(pkgPath) || !fs.existsSync(target)) {
    throw new Error('Baileys não encontrado. Entre na pasta ~/jarvis e execute npm install --omit=dev.');
  }
  const version = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version;
  if (version !== EXPECTED_BAILEYS) {
    throw new Error(`Patch de figurinha sonora preparado para Baileys ${EXPECTED_BAILEYS}; encontrado ${version}. Não foi feita nenhuma alteração no schema.`);
  }

  const original = fs.readFileSync(target, 'utf8');
  const has134 = original.includes('Message.prototype.audioStickerMessage = null;');
  const has26 = original.includes('StickerMessage.prototype.audioMessage = null;');
  if (has134 && has26) {
    await verifyRoundTrip(target);
    return { patched: false, version, verified: true };
  }
  if (has134 || has26) throw new Error('Patch protobuf parcial detectado. Restaure node_modules/baileys/WAProto/index.js ou reinstale as dependências antes de continuar.');

  let updated = applyEdits(original, MESSAGE_EDITS);
  updated = patchScopedBlock(
    updated,
    'Message.StickerMessage = (function() {',
    'return StickerMessage;\n        })();',
    STICKER_EDITS,
  );

  const backup = `${target}.jarvis-sound-sticker-backup`;
  if (!fs.existsSync(backup)) fs.copyFileSync(target, backup, fs.constants.COPYFILE_EXCL);
  fs.writeFileSync(target, updated, 'utf8');
  try {
    await verifyRoundTrip(target);
  } catch (error) {
    fs.copyFileSync(backup, target);
    throw error;
  }
  return { patched: true, version, verified: true };
}
