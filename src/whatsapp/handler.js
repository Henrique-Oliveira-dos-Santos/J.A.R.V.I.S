// Fluxo de cada mensagem: identidade → política de acesso → pontos → comando/IA → resposta.
import fs from 'node:fs';
import { parseCommand, executeAdmin, helpText, ADMIN_TYPES } from '../system/commands.js';
import { pointsFooter, greeting, cyberpunkReply } from '../system/ui.js';
import { LLMError } from '../core/llm.js';
import { onlyDigits } from '../config.js';

const CONFIRM_YES = /^(sim|s|confirmo|confirmar|pode enviar|pode|ok enviar|envie)$/i;
const CONFIRM_NO = /^(nao|não|n|cancele|cancelar|cancela)$/i;
const PENDING_TTL = 120_000;
const STALE_MS = 120_000;
const GROUP_SETUP_COMMANDS = new Set(['authorize_current_group', 'remove_current_group', 'set_access_mode', 'list_authorized_groups', 'access_status']);

function chooseReaction(msg, text) {
  const t = String(text || '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const kinds = msg.media?.kinds || [];

  if (/^j\.?a\.?r\.?v\.?i\.?s\.?$/.test(t)) return '⚡';
  if (/figurinha|sticker/.test(t) || kinds.includes('sticker') || kinds.includes('image')) return '🖼️';
  if (/musica|audio|mp3|spotify|cancao|som/.test(t) || kinds.includes('audio')) return '🎧';
  if (/video|mp4|youtube|tiktok|kwai|instagram|baixar|download/.test(t) || kinds.includes('video')) return '🎬';
  if (/obrigad|valeu|agradeco/.test(t)) return '🙏';
  if (/^(oi|ola|bom dia|boa tarde|boa noite)\b/.test(t)) return '👋';
  if (/\?/.test(t) || /^(como|quando|onde|porque|por que|qual|quais|quem)\b/.test(t)) return '🧠';

  return '👍';
}


export class Handler {
  constructor({ cfg, users, access = null, history, brain, registry, llm, media = null, downloads = null, wa, audit, logger = console, now = () => Date.now() }) {
    Object.assign(this, { cfg, users, access, history, brain, registry, llm, media, downloads, wa, audit, logger, now });
    this.pending = new Map(); // chat|phone -> {tool,args,expires}
    this.denyCooldown = new Map(); // phone -> ts do último aviso
    this.sentIds = new Set(); // ids das mensagens que o próprio bot enviou (anti-eco)
    this.menuGifCache = null;
    this.menuGifMtime = 0;
  }

  rememberSent(id) { if (!id) return; this.sentIds.add(id); if (this.sentIds.size > 500) this.sentIds.delete(this.sentIds.values().next().value); }

  async process(msg) {
    if (!msg.id || !msg.chat) return { ignored: 'sem id' };
    if (msg.fromMe && this.sentIds.has(msg.id)) return { ignored: 'eco' };
    const ts = msg.ts || this.now();
    if (this.now() - ts > STALE_MS) return { ignored: 'antiga' };

    const ownIds = [msg.ownAccount, msg.ownAccountLid].map(onlyDigits).filter(Boolean);
    const candidates = (msg.fromMe ? [...ownIds, msg.senderAlt] : [msg.sender, msg.senderAlt]).map(onlyDigits).filter(Boolean);
    const isOwner = candidates.some((c) => this.users.isOwner(c)) || (msg.fromMe && ownIds.length > 0);
    const phone = candidates.find((c) => this.users.isOwner(c))
      || (isOwner ? onlyDigits(this.users.ownerNumber) : '')
      || candidates.find((c) => this.users.get(c))
      || candidates[0] || '';
    const text = String(msg.text || '').trim();
    const cmd = parseCommand(text);

    // Mensagens próprias só são aceitas no chat do proprietário, nunca em conversas de terceiros.
    const ownChat = [msg.chat, msg.senderAlt].some((jid) => {
      const d = onlyDigits(jid);
      return this.users.isOwner(d) || (!!d && ownIds.includes(d));
    });
    const ownerGroupAdmin = !!msg.isGroup && isOwner && GROUP_SETUP_COMMANDS.has(cmd?.type) && /\bjarvis\b/i.test(text);
    if (msg.fromMe && !ownChat && !ownerGroupAdmin) return { ignored: 'fromMe em conversa de terceiro' };

    // Política central de acesso: aplicada antes de gravar a mensagem no histórico.
    const mode = this.access?.getMode?.() || 'authorized';
    if (mode === 'owner_only' && (!isOwner || msg.isGroup)) return { ignored: 'modo privado' };
    if (msg.isGroup) {
      if (!/\bjarvis\b/i.test(text)) return { ignored: 'grupo' };
      const groupAllowed = mode === 'general' || this.access?.isGroupAllowed?.(msg.chat);
      const ownerSetup = isOwner && GROUP_SETUP_COMMANDS.has(cmd?.type);
      if (!groupAllowed && !ownerSetup) return { ignored: 'grupo' };
    }
    if (!phone) return { ignored: 'remetente desconhecido' };

    let account = this.users.get(phone);
    if (!isOwner) {
      if (mode === 'general') {
        if (!account) {
          try { account = this.users.authorize(phone, msg.pushName || '', this.cfg.defaultPoints, 'sistema'); }
          catch (e) { this.logger.error?.('[access] cadastro automático falhou:', e.message); }
        }
      }
      account = this.users.get(phone);
      if (!account) return this.denyOnce(msg, phone, '◈ ACESSO NEGADO\nEste assistente exige autorização. Solicite acesso ao administrador.');
      if (account.status === 'blocked') return this.denyOnce(msg, phone, '◈ ACESSO SUSPENSO\nSeu acesso foi bloqueado pelo administrador.', pointsFooter(account.points));
    }
    account = this.users.get(phone);
    if (!account) return { ignored: 'conta não inicializada' };

    if (!text && !msg.media?.kinds?.length) return { ignored: 'vazia' };
    const fresh = this.history.record({ waId: msg.id, chat: msg.chat, phone: account.phone, name: msg.pushName || '', direction: 'in', kind: msg.media?.primary || 'text', text, ts });
    if (!fresh) return { ignored: 'duplicada' };
    if (account.phone) this.history.touchContact(account.phone, msg.pushName || '');

    // Reação contextual obrigatória antes de comandos, downloads ou respostas da IA.
    if (this.wa?.react) {
      try {
        await this.wa.react(msg, chooseReaction(msg, text));
      } catch (e) {
        this.logger.warn?.('[reaction] Não foi possível reagir:', e.message);
      }
    }

    const reply = async (t, extra = {}) => this.reply(msg, t, extra);
    const pkey = `${msg.chat}|${phone}`;

    // Confirmações não consomem pontos; a identidade e o prazo continuam vinculados ao criador.
    const pend = this.pending.get(pkey);
    if (pend && (isOwner || account.status === 'authorized')) {
      if (pend.expires < this.now()) this.pending.delete(pkey);
      else if (CONFIRM_YES.test(text) || CONFIRM_NO.test(text)) {
        this.pending.delete(pkey);
        const footer = pointsFooter(this.users.get(phone)?.points ?? 0);
        if (CONFIRM_NO.test(text)) return reply('◈ Cancelado. Nada foi executado.', { footer });
        const ctx = this.ctx(msg, phone, isOwner);
        const res = await this.registry.run(pend.tool, pend.args, ctx, { confirmed: true });
        return this.deliver(msg, res.ok ? res.text || 'Feito.' : `◈ Falha: ${res.error}`, res.attachments, { footer });
      }
    }

    // Escolha de formato/qualidade de um download aberto (não consome pontos, como as confirmações).
    if (this.downloads?.hasSession(pkey) && (isOwner || account.status === 'authorized')) {
      // Evita que dois toques seguidos disparem dois downloads enquanto o primeiro ainda envia o arquivo.
      if (this.downloads.isProcessing?.(pkey)) return { ignored: 'download em andamento' };
      const selectedId = /^jarvis:dl:(.+)$/.exec(text)?.[1];
      const r = selectedId ? (selectedId === 'cancel' ? { type: 'cancel' } : { type: 'choice', optionId: selectedId }) : this.downloads.interpret(pkey, text);
      const dlFooter = pointsFooter(this.users.get(phone)?.points ?? 0);
      if (r?.type === 'cancel') {
        this.downloads.cancel(pkey);
        return reply('◈ Download cancelado.', { footer: dlFooter });
      }
      if (r?.type === 'invalid') return reply(`◈ Opção inválida. Toque em 📋 Ver lista e escolha uma qualidade disponível, ou envie “cancelar”.`, { footer: dlFooter });
      if (r?.type === 'choice') {
        await reply('◈ Baixando… isso pode levar alguns instantes.');
        let out;
        try {
          out = await this.downloads.fulfil(pkey, r.optionId);
        } catch (e) {
          this.logger.warn?.('[downloads]', e.message);
          return reply(`◈ Falha no download: ${e.message}${e.retryable ? '\nEscolha outra opção da lista (a seleção continua aberta).' : ''}`, { footer: dlFooter });
        }
        try { return await this.deliver(msg, out.text, out.attachments, { footer: dlFooter }); }
        finally { this.downloads.complete?.(pkey); }
      }
    }

    const isGreeting = /^j\.?a\.?r\.?v\.?i\.?s\.?$/i.test(text);
    // O proprietário também usa pontos. Comandos administrativos, consulta do próprio saldo,
    // ajuda e saudação permanecem gratuitos para que ele nunca perca a capacidade de administrar/recargar.
    const ownerFree = isOwner && (isGreeting || cmd?.type === 'help' || cmd?.type === 'my_points' || ADMIN_TYPES.has(cmd?.type));
    let balance = account.points;
    if (!ownerFree) {
      const c = this.users.charge(phone, msg.id);
      if (!c.ok) return reply('◈ LIMITE DE PONTOS ESGOTADO\nNão há pontos disponíveis para processar esta solicitação. Peça uma recarga ao administrador.', { footer: pointsFooter(c.balance) });
      balance = c.balance;
    }
    let footer = pointsFooter(balance);

    // ---- saudação ----
    if (isGreeting) {
      const st = this.llm.status();
      const ia = st.some((p) => p.quotaExhausted) ? 'COTA ESGOTADA' : st.every((p) => !p.available) ? 'INDISPONÍVEL' : st.some((p) => p.lastError) ? 'INSTÁVEL' : 'PRONTA (não testada nesta sessão)';
      return reply(greeting({ whatsapp: 'CONECTADO', ia }), { footer, gif: true, channelButton: true });
    }

    // ---- comandos do sistema ----
    if (cmd) {
      if (cmd.type === 'help') return reply(await helpText(this.registry, isOwner), { footer });
      if (cmd.type === 'my_points') return reply(`◈ ${isOwner ? 'Saldo do proprietário' : 'Seu saldo'}: ${balance} ponto(s).`, { footer });
      if (ADMIN_TYPES.has(cmd.type)) {
        if (!isOwner) return reply('◈ COMANDO RESTRITO\nSomente o proprietário pode executar comandos administrativos.', { footer });
        if (cmd.type === 'admin_menu' && msg.isGroup) return reply('◈ Por segurança, abra o painel ADM na conversa privada com o JARVIS.', { footer });
        const r = await executeAdmin(cmd, { users: this.users, llm: this.llm, actor: account.phone, tz: this.cfg.tz, audit: this.audit, access: this.access, chat: msg.chat, isGroup: !!msg.isGroup });
        footer = pointsFooter(this.users.get(phone)?.points ?? balance);
        return reply(r.text, { footer });
      }
    }

    // ---- links de mídia (YouTube, TikTok, Instagram, Kwai...): mostra a ficha e as opções reais ----
    const mediaLink = this.downloads?.extractUrl(text);
    if (mediaLink) {
      try {
        const offer = await this.downloads.offer(pkey, mediaLink);
        return this.sendCard(msg, offer, footer);
      } catch (e) {
        this.logger.warn?.('[downloads]', e.message);
        try { this.users.adjust(phone, 1, 'sistema', 'estorno: falha ao consultar mídia'); } catch { /* ignora */ }
        return reply(`◈ Não consegui ler esta mídia.\n${e.message}\n(seu ponto foi devolvido)`, { footer: pointsFooter(balance + 1) });
      }
    }

    // ---- IA ----
    const ctx = this.ctx(msg, phone, isOwner);
    try {
      const out = await this.brain.handle(text || '(o usuário enviou apenas mídia)', ctx);
      if (out.pending) {
        this.pending.set(pkey, { ...out.pending, expires: this.now() + PENDING_TTL });
        return reply(`◈ CONFIRMAÇÃO NECESSÁRIA\n${out.pending.summary}\n\nResponda SIM para executar ou NÃO para cancelar (válido por 2 min).`, { footer });
      }
      return this.deliver(msg, out.text, out.attachments, { footer });
    } catch (e) {
      this.logger.error?.('[brain]', e.code || '', e.message);
      try { this.users.adjust(phone, 1, 'sistema', 'estorno: falha da IA'); } catch { /* ignora */ }
      const msgText = e instanceof LLMError ? (e.code === 'QUOTA' ? '◈ COTA GRATUITA ESGOTADA\nOs provedores gratuitos atingiram o limite. Tente mais tarde.' : '◈ IA INDISPONÍVEL\nNenhum provedor de IA respondeu agora. Tente novamente em instantes.') : '◈ ERRO INTERNO\nNão consegui processar este pedido.';
      return reply(msgText + '\n(seu ponto foi devolvido)', { footer: pointsFooter(balance + 1) });
    }
  }

  ctx(msg, phone, isOwner) {
    const kinds = msg.media?.kinds || [];
    return { isOwner, phone, chat: msg.chat, name: msg.pushName || '', history: this.history, wa: this.wa, getMedia: (want) => msg.media?.get?.(want), hasMedia: kinds.length > 0, mediaKinds: kinds };
  }

  async denyOnce(msg, phone, text, footer = false) {
    const last = this.denyCooldown.get(phone) || 0;
    if (this.now() - last < 6 * 3600_000) return { ignored: 'negado (cooldown)' };
    this.denyCooldown.set(phone, this.now());
    return this.reply(msg, text, { footer });
  }

  async deliver(msg, text, attachments = [], { footer } = {}) {
    for (const a of attachments) { try { await this.wa.sendAttachment(msg.chat, a); } catch (e) { text = `${text}\n◈ Falha ao enviar anexo: ${e.message}`; } }
    return this.reply(msg, text, { footer });
  }

  // Ficha de mídia: prévia como imagem com a legenda; sem prévia, apenas texto.
  async sendCard(msg, { text, thumb, info }, footer) {
    if (!thumb) {
      const sent = await this.reply(msg, text, { footer, channelButton: false });
      if (this.wa.sendDownloadOptions && info?.options?.length) {
        try { const id = await this.wa.sendDownloadOptions(msg.chat, { title: info.title || 'Escolha a qualidade desejada', options: info.options }); this.rememberSent(id); }
        catch (e) { this.logger.warn?.('[downloads] Lista interativa indisponível; usando seleção por texto:', e.message); }
      }
      return sent;
    }
    const styled = cyberpunkReply(text);
    const body = footer ? `${styled}\n\n${footer}` : styled;
    try {
      await this.wa.sendAttachment(msg.chat, { type: 'image', buffer: thumb, caption: body });
      this.history.record({ waId: null, chat: msg.chat, phone: 'jarvis', name: 'Jarvis', direction: 'out', text: body, ts: this.now() });
      if (this.wa.sendDownloadOptions && info?.options?.length) {
        try { const id = await this.wa.sendDownloadOptions(msg.chat, { title: info.title || 'Escolha a qualidade desejada', options: info.options }); this.rememberSent(id); }
        catch (e) { this.logger.warn?.('[downloads] Lista interativa indisponível; usando seleção por texto:', e.message); }
      }
      return { replied: true, text: body, preview: true };
    } catch (e) {
      this.logger.warn?.('[downloads] prévia não enviada:', e.message);
      const sent = await this.reply(msg, text, { footer, channelButton: false });
      if (this.wa.sendDownloadOptions && info?.options?.length) {
        try { const id = await this.wa.sendDownloadOptions(msg.chat, { title: info.title || 'Escolha a qualidade desejada', options: info.options }); this.rememberSent(id); }
        catch (sendError) { this.logger.warn?.('[downloads] Lista interativa indisponível; as opções continuam na ficha:', sendError.message); }
      }
      return sent;
    }
  }

  async reply(msg, text, { footer = null, gif = false, channelButton = !!this.cfg.channelUrl } = {}) {
    const styled = cyberpunkReply(text);
    const body = footer ? `${styled}

${footer}` : styled;
    let gifBuffer = null;
    if (gif && this.cfg.menuGifPath && this.media) {
      try {
        if (fs.existsSync(this.cfg.menuGifPath)) {
          const stat = fs.statSync(this.cfg.menuGifPath);
          if (!this.menuGifCache || this.menuGifMtime !== stat.mtimeMs) {
            const source = fs.readFileSync(this.cfg.menuGifPath);
            this.menuGifCache = await this.media.gifToMp4(source);
            this.menuGifMtime = stat.mtimeMs;
          }
          gifBuffer = this.menuGifCache;
        } else {
          this.menuGifCache = null;
          this.menuGifMtime = 0;
        }
      } catch (e) {
        this.menuGifCache = null;
        this.menuGifMtime = 0;
        this.logger.warn?.('[menu-gif] Não foi possível preparar midia/jarvis.gif:', e.message);
      }
    }
    const id = await this.wa.sendText(msg.chat, body, { ...(gifBuffer ? { gifBuffer } : {}), ...(channelButton ? { channelButton: true } : {}) });
    this.rememberSent(id);
    this.history.record({ waId: id || null, chat: msg.chat, phone: 'jarvis', name: 'Jarvis', direction: 'out', text: body, ts: this.now() });
    return { replied: true, text: body, gifSent: !!gifBuffer };
  }
}
