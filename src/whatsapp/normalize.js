// Converte uma mensagem crua do Baileys em um objeto simples. Sem dependência do Baileys (testável).
const WRAPPERS = ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'documentWithCaptionMessage', 'editedMessage'];
const MEDIA = { imageMessage: 'image', videoMessage: 'video', audioMessage: 'audio', stickerMessage: 'sticker', documentMessage: 'document' };
export const MAX_MEDIA_BYTES = 20 * 1024 * 1024;

export function unwrap(message) {
  let m = message || {};
  for (let i = 0; i < 5; i++) {
    const k = WRAPPERS.find((w) => m[w]?.message);
    if (!k) break;
    m = m[k].message;
  }
  return m;
}

function interactiveResponseId(m) {
  const listId = m.listResponseMessage?.singleSelectReply?.selectedRowId;
  if (typeof listId === 'string' && listId.trim()) return listId.trim();

  const buttonId = m.buttonsResponseMessage?.selectedButtonId
    || m.templateButtonReplyMessage?.selectedId;
  if (typeof buttonId === 'string' && buttonId.trim()) return buttonId.trim();

  // Baileys 7 / Native Flow: WhatsApp devolve o payload original como JSON em paramsJson.
  const raw = m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;
  if (typeof raw === 'string' && raw.length <= 16_384) {
    try {
      const data = JSON.parse(raw);
      const id = data?.selected_row_id || data?.selectedRowId || data?.row_id
        || data?.option_id || data?.optionId || data?.id;
      if (typeof id === 'string' && id.trim()) return id.trim();
    } catch { /* resposta malformada: tenta o texto visível abaixo */ }
  }

  const bodyText = m.interactiveResponseMessage?.body?.text;
  if (typeof bodyText === 'string' && bodyText.trim()) return bodyText.trim();
  return '';
}

export function textOf(m) {
  return interactiveResponseId(m) || m.conversation || m.extendedTextMessage?.text
    || m.imageMessage?.caption || m.videoMessage?.caption || m.documentMessage?.caption || '';
}

function mediaOf(m) {
  for (const [key, kind] of Object.entries(MEDIA)) if (m[key]) return { kind: key === 'videoMessage' ? 'video' : kind, node: m[key], type: key.replace('Message', '') };
  return null;
}

export function contextOf(m) {
  const k = Object.keys(m).find((x) => m[x]?.contextInfo);
  return k ? m[k].contextInfo : null;
}

const digits = (j) => String(j || '').split('@')[0].split(':')[0].replace(/\D/g, '');

// download(node, type) -> Buffer. Injetado para permitir teste sem rede.
export function normalizeMessage(raw, { ownAccount = '', ownAccountLid = '', download } = {}) {
  if (!raw?.key?.id || !raw.key.remoteJid || !raw.message) return null;
  const m = unwrap(raw.message);
  if (m.protocolMessage || m.reactionMessage || m.senderKeyDistributionMessage && Object.keys(m).length === 1) return null;
  const chat = raw.key.remoteJid;
  const isGroup = chat.endsWith('@g.us');
  if (chat === 'status@broadcast' || chat.endsWith('@broadcast') || chat.endsWith('@newsletter')) return null;
  const senderJid = isGroup ? raw.key.participant : chat;
  const senderAlt = isGroup ? (raw.key.participantAlt || raw.key.participantPn) : (raw.key.remoteJidAlt || raw.key.senderPn);

  const items = [];
  const own = mediaOf(m);
  if (own) items.push(own);
  const q = contextOf(m)?.quotedMessage ? unwrap(contextOf(m).quotedMessage) : null;
  const quoted = q ? mediaOf(q) : null;
  if (quoted) items.push({ ...quoted, fromQuote: true });

  const mk = (it) => ({
    kind: it.kind, mimetype: it.node.mimetype || '',
    get: async () => {
      if ((it.node.fileLength ? Number(it.node.fileLength) : 0) > MAX_MEDIA_BYTES) throw new Error('Arquivo grande demais (limite 20 MB).');
      return { kind: it.kind, buffer: await download(it.node, it.type) };
    },
  });
  return {
    id: raw.key.id, key: raw.key, chat, isGroup, fromMe: !!raw.key.fromMe, sender: senderJid, senderAlt, ownAccount, ownAccountLid,
    pushName: raw.pushName || '', text: textOf(m), ts: (Number(raw.messageTimestamp) || Math.floor(Date.now() / 1000)) * 1000,
    media: {
      kinds: [...new Set(items.map((i) => i.kind))], primary: own?.kind || null,
      get: (want) => { const it = items.find((i) => want.includes(i.kind)); return it ? mk(it) : null; },
    },
  };
}

export { digits };
