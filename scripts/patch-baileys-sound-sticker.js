#!/usr/bin/env node
import { applyBaileysSoundStickerPatch } from '../src/whatsapp/sound-sticker-proto.js';

try {
  const result = await applyBaileysSoundStickerPatch();
  console.log(`[J.A.R.V.I.S.] Compatibilidade de figurinha sonora: Baileys ${result.version}; protobuf verificado${result.patched ? ' e aplicado' : ' (já aplicado)'}.`);
} catch (error) {
  console.warn(`[J.A.R.V.I.S.] AVISO: figurinhas sonoras desativadas nesta instalação: ${error.message}`);
  console.warn('[J.A.R.V.I.S.] A instalação e os comandos antigos podem continuar normalmente. Confira a versão do Baileys antes de tentar novamente.');
}
