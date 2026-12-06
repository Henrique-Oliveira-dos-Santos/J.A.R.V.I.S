// Conexão WhatsApp (Baileys, API NÃO OFICIAL): QR/código de pareamento, reconexão com backoff, envio.
import fs from 'node:fs';
import { normalizeMessage, digits } from './normalize.js';
import { fmtBytes } from '../downloads/format.js';
import { inspectAuthDir, quarantineAuthDir } from './session.js';

const cmpVersion = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
const validVersion = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => Number.isInteger(n) && n >= 0);

// As funções fetchLatest* do Baileys NÃO lançam erro quando falham: devolvem a versão embutida com isLatest:false.
// Uma versão do WhatsApp Web defasada faz o WhatsApp recusar o login/vínculo (relatado como 405 e falhas de pareamento).
// Aqui pedimos as duas fontes (se existirem nesta versão da biblioteca), descartamos as que caíram no fallback
// e usamos a MAIS NOVA. Sem rede ou sem resposta em `timeoutMs`, devolve undefined (a biblioteca usa a versão embutida).
export async function resolveWaVersion(B, { logger, timeoutMs = 8000 } = {}) {
  const sources = ['fetchLatestWaWebVersion', 'fetchLatestBaileysVersion'].filter((n) => typeof B[n] === 'function');
  const ask = async (name) => {
    let timer;
    try {
      const r = await Promise.race([B[name](), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('tempo esgotado')), timeoutMs); })]);
      return validVersion(r?.version) && r.isLatest !== false ? { name, version: r.version } : null;
    } catch { return null; } finally { clearTimeout(timer); }
  };
  const found = (await Promise.all(sources.map(ask))).filter(Boolean).sort((a, b) => cmpVersion(b.version, a.version));
  if (!found.length) {
    logger?.warn('Não consegui obter a versão atual do WhatsApp Web (sem rede?). Usando a versão embutida da biblioteca; se ela estiver defasada o WhatsApp pode recusar a conexão/vínculo.');
    return undefined;
  }
  logger?.info(`Versão do WhatsApp Web: ${found[0].version.join('.')} (${found[0].name})`);
  return found[0].version;
}

// Navegador anunciado ao WhatsApp. Padrão: o mesmo de sempre. WA_BROWSER (macOS|ubuntu|windows) é só um recurso de diagnóstico.
function resolveBrowser(B, cfg, logger) {
  const want = String(cfg.waBrowser || '').trim();
  if (!want) return ['J.A.R.V.I.S.', 'Chrome', '1.0'];
  const fn = B.Browsers?.[want];
  if (typeof fn !== 'function') { logger?.warn(`WA_BROWSER="${want}" não existe nesta versão do Baileys; usando o padrão.`); return ['J.A.R.V.I.S.', 'Chrome', '1.0']; }
  return fn('Chrome');
}

const CHANNEL_BUTTON_TEXT = '📢 Acessar canal oficial';
const DOWNLOAD_LIST_BUTTON_TEXT = '📋 Ver lista';

function channelUrlButton(url) {
  return {
    name: 'cta_url',
    buttonParamsJson: JSON.stringify({ display_text: CHANNEL_BUTTON_TEXT, url, merchant_url: url }),
  };
}

function supportsInteractiveFallback(error) {
  const message = String(error?.message || error || '').toLowerCase();
  const status = error?.output?.statusCode ?? error?.statusCode;
  return status === 400 || /unsupported|not supported|unknown (?:message|type)|invalid (?:interactive|native.?flow|button)|interactive.{0,30}(?:invalid|unsupported|not supported)|native.?flow.{0,30}(?:invalid|unsupported|not supported)|protobuf.{0,30}(?:invalid|unknown)/i.test(message);
}

function downloadOptionRow(option) {
  const kind = option.kind === 'audio' ? 'ÁUDIO' : option.kind === 'image' ? 'IMAGEM' : 'VÍDEO';
  const label = String(option.label || 'Mídia').trim();
  const format = /\b(mp3|m4a|mp4|ogg|opus|wav|webm|mkv|jpg|jpeg|png|webp)\b/i.exec(label)?.[1]?.toUpperCase();
  const details = [];
  if (format) details.push(`Formato: ${format}`);
  else if (option.kind === 'audio') details.push('Formato: áudio');
  else if (option.kind === 'video') details.push('Formato: vídeo');
  else if (option.kind === 'image') details.push('Formato: imagem');
  if (Number.isFinite(Number(option.height)) && Number(option.height) > 0) details.push(`Resolução: ${Number(option.height)}p`);
  if (Number.isFinite(Number(option.sizeBytes)) && Number(option.sizeBytes) > 0) details.push(`~${fmtBytes(option.sizeBytes)}`);
  if (!details.length) details.push('Melhor qualidade disponível no provedor');
  return {
    header: kind,
    title: label.slice(0, 60),
    description: details.join(' • ').slice(0, 72),
    id: `jarvis:dl:${String(option.id)}`,
  };
}

function textDownloadFallback(title, options, channelUrl) {
  const lines = [`◈ ${String(title || 'Escolha a qualidade').slice(0, 100)}`, 'O menu interativo não está disponível neste WhatsApp. Escolha uma opção:'];
  for (const [index, option] of options.entries()) {
    const size = Number(option.sizeBytes) > 0 ? ` — ~${fmtBytes(option.sizeBytes)}` : '';
    const height = Number(option.height) > 0 ? ` · ${option.height}p` : '';
    lines.push(`${index + 1}. ${String(option.label || 'Opção')}${height}${size}`);
  }
  lines.push('0. Cancelar');
  if (channelUrl) lines.push('', `${CHANNEL_BUTTON_TEXT}: ${channelUrl}`);
  return lines.join('\n');
}

export async function startWhatsApp({ cfg, getHandler, logger, pairingNumber = null, resetPending = false, deps = {} }) {
  const phone = pairingNumber == null ? null : String(pairingNumber).replace(/\D/g, '');
  if (pairingNumber != null && (phone.length < 10 || phone.length > 15)) {
    throw new Error('Número inválido para pareamento. Use DDI + DDD + número, somente dígitos.');
  }

  // Pareamento por código iniciado e não concluído deixa credenciais "pendentes": reconectar com elas tenta um LOGIN
  // (e não um registro) de um aparelho que o WhatsApp nunca vinculou, o que tende a terminar em 401. Não insistimos
  // (tentativas repetidas aumentam o risco de bloqueio do número) e nunca apagamos: no máximo movemos a pasta, a pedido.
  const sess = inspectAuthDir(cfg.authDir);
  if (sess.state === 'pending') {
    if (!resetPending) {
      const err = new Error('Há um pareamento anterior INCOMPLETO em auth/ (código gerado, vínculo não concluído). Reconectar assim tende a falhar com 401. Nada foi apagado. Para tentar de novo do zero, rode com --reset-pairing (a pasta auth/ será MOVIDA para auth.pendente-DATA, não apagada).');
      err.code = 'PAIRING_PENDING'; throw err;
    }
    const dest = quarantineAuthDir(cfg.authDir);
    logger.warn(`Pareamento incompleto anterior movido para ${dest} (nada foi apagado).`);
  } else if (resetPending) {
    logger.info('--reset-pairing ignorado: não há pareamento incompleto em auth/ (sessões vinculadas nunca são tocadas).');
  }

  const B = deps.baileys || await import('baileys');
  const makeWASocket = B.makeWASocket || B.default;
  const { useMultiFileAuthState, DisconnectReason, makeCacheableSignalKeyStore, downloadContentFromMessage } = B;
  const pino = deps.pino || (await import('pino')).default;
  const silent = pino({ level: 'silent' });

  const state = { connected: false, me: '', reason: 'iniciando', sock: null, attempts: 0 };
  let stopping = false;
  let pairingRequested = false;
  let reconnectTimer = null;
  const queue = []; let draining = false; // processa mensagens uma a uma (evita corridas de pontos/confirmações)

  const wa = {
    status: () => ({ connected: state.connected, me: state.me, reason: state.reason }),
    async sendText(chat, text, options = {}) {
      const jid = chat.includes('@') ? chat : `${chat}@s.whatsapp.net`;
      try { await state.sock.sendPresenceUpdate('composing', jid); } catch { /* opcional */ }
      let lastId = null;
      if (options.gifBuffer) {
        const media = { video: options.gifBuffer, mimetype: 'video/mp4', gifPlayback: true, caption: text };
        const sentMedia = await state.sock.sendMessage(jid, media);
        lastId = sentMedia?.key?.id || null;
        getHandler()?.rememberSent(lastId);
        // O formato interativo não é colocado no payload de vídeo. A CTA fica em uma mensagem curta separada, sem repetir a saudação.
        if (!options.channelButton || !cfg.channelUrl) return lastId;
      } else if (!options.channelButton || !cfg.channelUrl) {
        const sent = await state.sock.sendMessage(jid, { text });
        const id = sent?.key?.id || null; getHandler()?.rememberSent(id); return id;
      }

      const interactive = {
        interactiveMessage: {
          header: { title: cfg.channelTitle || 'J.A.R.V.I.S. // NEXUS', hasMediaAttachment: false },
          body: { text: options.gifBuffer ? (cfg.channelBody || 'Acompanhe as atualizações do projeto pelo canal oficial.') : String(text || '') },
          footer: { text: 'J.A.R.V.I.S. • Canal oficial' },
          nativeFlowMessage: { buttons: [channelUrlButton(cfg.channelUrl)], messageParamsJson: '' },
        },
      };
      try {
        const sent = await state.sock.sendMessage(jid, interactive);
        const id = sent?.key?.id || lastId; getHandler()?.rememberSent(id); return id;
      } catch (e) {
        // Só faz fallback quando a falha indica incompatibilidade de botão; erro de rede não é reenviado,
        // evitando duplicidade quando a confirmação do servidor for ambígua.
        if (!supportsInteractiveFallback(e)) throw e;
        const fallbackBody = options.gifBuffer ? (cfg.channelBody || 'Acompanhe as atualizações do projeto pelo canal oficial.') : String(text || '');
        const fallback = `${fallbackBody}\n\n${CHANNEL_BUTTON_TEXT}: ${cfg.channelUrl}`;
        const sent = await state.sock.sendMessage(jid, { text: fallback });
        const id = sent?.key?.id || lastId; getHandler()?.rememberSent(id); return id;
      }
    },
    async react(msg, emoji) {
      const allowed = new Set(['⚡','🎧','🎬','🖼️','🧠','👋','👍','❤️','😂','😮','😢','🙏','🔥','👏','🤔','🎉','💡','✅','⬇️']);
      if (!msg?.key?.id || !msg?.key?.remoteJid || !allowed.has(emoji)) return false;
      await state.sock.sendMessage(msg.chat, { react: { text: emoji, key: msg.key } });
      return true;
    },
    async sendDownloadOptions(chat, { title, options }) {
      const jid = chat.includes('@') ? chat : `${chat}@s.whatsapp.net`;
      const available = (options || []).filter((o) => o && typeof o.id === 'string').slice(0, 9);
      if (!available.length) throw new Error('Nenhuma qualidade disponível para listar.');
      const rows = available.map(downloadOptionRow);
      rows.push({ header: 'AÇÃO', title: '✖ Cancelar seleção', description: 'Fechar a lista sem baixar', id: 'jarvis:dl:cancel' });
      const buttons = [{
        name: 'single_select',
        buttonParamsJson: JSON.stringify({
          title: DOWNLOAD_LIST_BUTTON_TEXT,
          sections: [{ title: 'Qualidades realmente disponíveis', rows }],
        }),
      }];
      if (cfg.channelUrl) buttons.push(channelUrlButton(cfg.channelUrl));
      const content = {
        interactiveMessage: {
          header: { title: '🎬 J.A.R.V.I.S. • DOWNLOAD', hasMediaAttachment: false },
          body: { text: `◈ ${String(title || 'Mídia encontrada').slice(0, 100)}\nEscolha o formato e a qualidade. A seleção inicia o download, sem custo adicional de pontos.` },
          footer: { text: cfg.channelUrl ? 'J.A.R.V.I.S. • Canal oficial' : 'J.A.R.V.I.S. • Selecione para enviar' },
          nativeFlowMessage: { buttons, messageParamsJson: '' },
        },
      };
      try {
        const r = await state.sock.sendMessage(jid, content);
        getHandler()?.rememberSent(r?.key?.id); return r?.key?.id;
      } catch (e) {
        if (!supportsInteractiveFallback(e)) throw e;
        const fallback = textDownloadFallback(title, available, cfg.channelUrl);
        const r = await state.sock.sendMessage(jid, { text: fallback });
        getHandler()?.rememberSent(r?.key?.id); return r?.key?.id;
      }
    },
    async sendAttachment(chat, a) {
      const content = a.type === 'sticker' ? { sticker: a.buffer }
        : a.type === 'audio' ? { audio: a.buffer, mimetype: a.mimetype || 'audio/ogg; codecs=opus', ptt: !!a.ptt }
        : a.type === 'image' ? { image: a.buffer, caption: a.caption || '' }
        : a.type === 'video' ? { video: a.buffer, mimetype: a.mimetype || 'video/mp4', fileName: a.fileName || 'video.mp4', caption: a.caption || '' }
        : { document: a.buffer, fileName: a.fileName || 'arquivo', mimetype: a.mimetype || 'application/octet-stream' };

      const r = await state.sock.sendMessage(chat, content);
      getHandler()?.rememberSent(r?.key?.id);
    },
  };

  async function download(node, type) {
    const stream = await downloadContentFromMessage(node, type);
    const chunks = []; let n = 0;
    for await (const c of stream) { n += c.length; if (n > 20 * 1024 * 1024) throw new Error('Arquivo grande demais (limite 20 MB).'); chunks.push(c); }
    return Buffer.concat(chunks);
  }

  async function drain() {
    if (draining) return; draining = true;
    while (queue.length) {
      const raw = queue.shift();
      try {
        const msg = normalizeMessage(raw, {
          ownAccount: digits(state.sock?.user?.id),
          ownAccountLid: digits(state.ownAccountLid || state.sock?.user?.lid),
          download
        });
        if (msg) {
          const result = await getHandler().process(msg);
          if (msg.fromMe) {
            const status = result?.ignored ? `ignorada: ${result.ignored}` : 'processada';
            logger.info(`[WhatsApp] Mensagem própria ${status}.`);
          }
        }
      } catch (e) { logger.error('[msg]', e.message); }
    }
    draining = false;
  }

  async function connect() {
    if (stopping) return;
    fs.mkdirSync(cfg.authDir, { recursive: true });
    const { state: auth, saveCreds } = await useMultiFileAuthState(cfg.authDir);
    state.ownAccountLid = auth.creds.me?.lid || '';
    const version = await resolveWaVersion(B, { logger });
    // "Vinculado" = existe "account" (identidade do aparelho, gravada ao concluir o vínculo). O campo "registered"
    // não serve de prova: pode ficar verdadeiro já na geração do código, antes de o usuário digitá-lo.
    const isLinked = () => !!auth.creds.account;
    const sock = makeWASocket({
      ...(version ? { version } : {}), logger: silent, browser: resolveBrowser(B, cfg, logger),
      auth: { creds: auth.creds, keys: makeCacheableSignalKeyStore(auth.keys, silent) },
      syncFullHistory: false, markOnlineOnConnect: false, generateHighQualityLinkPreview: false,
    });
    state.sock = sock;

    // Serializa a gravação para que uma reconexão não leia credenciais antes de serem salvas.
    let saveQueue = Promise.resolve();
    sock.ev.on('creds.update', () => {
      saveQueue = saveQueue.then(() => saveCreds()).catch((e) => {
        logger.error('[auth] Não foi possível salvar as credenciais:', e?.message || e);
      });
    });

    sock.ev.on('connection.update', async (u) => {
      if (state.sock !== sock) return; // evento de um socket antigo: ignora (evita reconexões duplicadas)

      // Na API atual do Baileys, o evento qr também funciona como sinal de socket pronto
      // no modo de código. Não usamos temporizador fixo para solicitar o pareamento.
      if (pairingNumber && u.qr && !isLinked() && !pairingRequested) {
        pairingRequested = true;
        try {
          const code = await sock.requestPairingCode(phone);
          if (state.sock !== sock || stopping) return;
          // O código vai SÓ para o terminal: não é gravado em logs/jarvis.log.
          console.log(`\x1b[36m◈ CÓDIGO DE PAREAMENTO: ${code}\x1b[0m`);
          logger.info('No WhatsApp: Aparelhos conectados > Conectar dispositivo > Conectar com número de telefone.');
          logger.info('Digite o código exatamente como foi exibido. Não solicite outro enquanto este estiver válido.');
        } catch (e) {
          logger.error('[pareamento] Não foi possível gerar o código:', e?.message || e);
        }
      }

      if (u.qr && !pairingNumber) {
        try {
          (await import('qrcode-terminal')).default.generate(u.qr, { small: true });
          logger.info('Escaneie o QR Code: WhatsApp > Aparelhos conectados.');
        } catch { logger.info('QR gerado, mas qrcode-terminal indisponível.'); }
      }

      if (u.connection === 'open') {
        state.connected = true;
        state.attempts = 0;
        state.me = digits(sock.user?.id);
        state.reason = '';
        logger.info(`◈ WHATSAPP CONECTADO (${state.me.replace(/\d(?=\d{4})/g, '•')})`);
      }

      if (u.connection === 'close') {
        state.connected = false;
        await saveQueue;
        const error = u.lastDisconnect?.error;
        const code = error?.output?.statusCode ?? error?.statusCode;
        const detail = error?.message ? `; detalhe: ${error.message}` : '';
        state.reason = `código ${code ?? '?'}`;
        if (stopping) return;

        if (code === DisconnectReason.loggedOut) {
          if (pairingNumber && !isLinked()) {
            const pend = inspectAuthDir(cfg.authDir).state === 'pending'
              ? ' O código chegou a ser gerado, então auth/ ficou com um pareamento incompleto: antes de nova tentativa use --reset-pairing (move auth/, não apaga).' : '';
            logger.error(`[pareamento] O WhatsApp rejeitou a tentativa de vinculação (status ${code}). Não vou apagar a sessão nem gerar novos códigos automaticamente${detail}.${pend}`);
          } else {
            logger.error(`[WhatsApp] A sessão foi encerrada pelo WhatsApp (status ${code}). Será necessário fazer um novo vínculo${detail}`);
          }
          process.exitCode = 1;
          return;
        }

        // Antes do vínculo, não gere outro código em uma reconexão automática:
        // isso pode invalidar o código que a pessoa está tentando inserir.
        if (pairingNumber && !isLinked()) {
          logger.error(`[pareamento] A conexão fechou antes da confirmação do vínculo (status ${code ?? 'desconhecido'}). Encerre o processo antes de iniciar uma nova tentativa${detail}`);
          process.exitCode = 1;
          return;
        }

        if (reconnectTimer) return; // já existe uma reconexão agendada
        const wait = code === DisconnectReason.restartRequired
          ? 250
          : Math.min(60_000, 2000 * 2 ** Math.min(state.attempts++, 5));
        logger.warn(`Conexão fechada (${state.reason}). Reconectando em ${Math.round(wait / 1000)}s…`);
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connect().catch((e) => logger.error('[reconexão]', e.message));
        }, wait);
      }
    });

    sock.ev.on('messages.upsert', ({ messages = [], type }) => {
      if (state.sock !== sock) return;
      // Diagnóstico sem conteúdo nem números: confirma se o Baileys entregou uma mensagem própria e em qual evento.
      const ownCount = messages.filter((m) => m?.key?.fromMe).length;
      if (ownCount) logger.info(`[WhatsApp] Mensagem própria recebida (evento=${type}, quantidade=${ownCount}).`);
      // 'notify' e 'append' precisam ser processados para mensagens recebidas e enviadas pelo próprio aparelho.
      if (type !== 'notify' && type !== 'append') return;
      for (const m of messages) queue.push(m);
      drain();
    });
  }

  await connect();
  return { wa, stop: () => { stopping = true; clearTimeout(reconnectTimer); try { state.sock?.end?.(); } catch { /* ok */ } } };
}
