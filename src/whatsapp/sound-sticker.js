// Geração de figurinha sonora: WebP + faixa Ogg/Opus vinculados no protocolo WhatsApp.
// Entradas/saídas são buffers; arquivos em disco existem somente durante o processamento.
import fs from 'node:fs';
import { Media, run } from '../tools/media.js';
import { MAX_MEDIA_BYTES } from './normalize.js';

export const MAX_SOUND_STICKER_SECONDS = 15;
const MAX_OPUS_BYTES = 900_000;
const AUDIO_EXTENSIONS = new Set(['ogg', 'mp3', 'wav', 'mp4', 'webm']);

export function audioInputExtension(buffer) {
  const type = Media.sniff(buffer);
  return AUDIO_EXTENSIONS.has(type) ? type : null;
}

export function validateAudioDuration(seconds, maxSeconds = MAX_SOUND_STICKER_SECONDS) {
  const duration = Number(seconds);
  if (!Number.isFinite(duration) || duration <= 0) {
    const error = new Error('Não consegui identificar a duração do áudio. Envie um arquivo de áudio válido.');
    error.code = 'AUDIO_DURATION_UNKNOWN';
    throw error;
  }
  if (duration > maxSeconds) {
    const error = new Error(`O áudio tem ${duration.toFixed(1).replace('.', ',')} segundos. O limite é ${maxSeconds} segundos; nada foi cortado.`);
    error.code = 'AUDIO_TOO_LONG';
    error.duration = duration;
    throw error;
  }
  return duration;
}

function requireAudioBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) {
    const error = new Error('O arquivo de áudio/vídeo está vazio ou é inválido.');
    error.code = 'AUDIO_INVALID';
    throw error;
  }
  if (buffer.length > MAX_MEDIA_BYTES) {
    const error = new Error('O áudio/vídeo excede o limite de 20 MB do J.A.R.V.I.S.');
    error.code = 'AUDIO_TOO_LARGE';
    throw error;
  }
  const extension = audioInputExtension(buffer);
  if (!extension) {
    const error = new Error('Formato de áudio não reconhecido (vídeo MP4/WEBM também é aceito quando contém faixa de áudio). Envie OGG/Opus, MP3, WAV, M4A ou vídeo MP4/WEBM.');
    error.code = 'AUDIO_FORMAT_UNSUPPORTED';
    throw error;
  }
  return extension;
}

function temporaryFile(media, extension) {
  if (!media?.tempDir || typeof media.tmp !== 'function') throw new Error('Diretório temporário do J.A.R.V.I.S. indisponível.');
  fs.mkdirSync(media.tempDir, { recursive: true });
  return media.tmp(extension);
}

export async function probeAudioBuffer(buffer, media, { runCommand = run } = {}) {
  const extension = requireAudioBuffer(buffer);
  const input = temporaryFile(media, extension);
  try {
    fs.writeFileSync(input, buffer, { flag: 'wx', mode: 0o600 });
    const { stdout } = await runCommand('ffprobe', [
      '-v', 'error', '-select_streams', 'a:0',
      '-show_entries', 'stream=codec_name,duration,channels,sample_rate:format=duration',
      '-of', 'json', input,
    ], { timeoutMs: 12_000 });
    let metadata;
    try { metadata = JSON.parse(stdout.toString('utf8')); }
    catch { throw new Error('FFprobe retornou informações de áudio inválidas.'); }
    const stream = metadata.streams?.[0];
    if (!stream?.codec_name) throw new Error('O arquivo não contém uma faixa de áudio reconhecível.');
    const duration = Number(stream.duration ?? metadata.format?.duration);
    return { duration: validateAudioDuration(duration), codec: String(stream.codec_name), channels: Number(stream.channels) || 0 };
  } catch (error) {
    if (/not installed|não instalado/i.test(error.message)) {
      error.message = 'FFprobe não encontrado. Instale o FFmpeg no Termux com: pkg install ffmpeg';
      error.code ||= 'FFPROBE_MISSING';
    }
    throw error;
  } finally {
    fs.rmSync(input, { force: true });
  }
}

export async function encodeStickerAudio(buffer, media, { runCommand = run } = {}) {
  const extension = requireAudioBuffer(buffer);
  const input = temporaryFile(media, extension);
  const intermediate = temporaryFile(media, 'ogg');
  const output = temporaryFile(media, 'ogg');
  try {
    fs.writeFileSync(input, buffer, { flag: 'wx', mode: 0o600 });
    // Codificação em dois estágios: 64 kbps estéreo -> 32 kbps mono Opus.
    // A faixa final usa o mimetype específico esperado pelos clientes WhatsApp.
    await runCommand('ffmpeg', [
      '-y', '-nostdin', '-hide_banner', '-loglevel', 'error', '-i', input,
      '-map', '0:a:0', '-vn', '-sn', '-dn', '-map_metadata', '-1',
      '-ac', '2', '-ar', '48000', '-c:a', 'libopus', '-b:a', '64k', '-application', 'audio',
      '-f', 'ogg', intermediate,
    ], { timeoutMs: 45_000 });
    await runCommand('ffmpeg', [
      '-y', '-nostdin', '-hide_banner', '-loglevel', 'error', '-i', intermediate,
      '-map', '0:a:0', '-vn', '-sn', '-dn', '-map_metadata', '-1',
      '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '32k', '-application', 'audio',
      '-f', 'ogg', output,
    ], { timeoutMs: 45_000 });
    const opus = fs.readFileSync(output);
    if (Media.sniff(opus) !== 'ogg' || opus.length === 0) throw new Error('A conversão não gerou um Ogg/Opus válido.');
    if (opus.length > MAX_OPUS_BYTES) throw new Error('O áudio convertido ficou grande demais para envio como figurinha sonora.');
    return opus;
  } catch (error) {
    if (/not installed|não instalado/i.test(error.message)) {
      error.message = 'FFmpeg não encontrado. Instale-o no Termux com: pkg install ffmpeg';
      error.code ||= 'FFMPEG_MISSING';
    }
    throw error;
  } finally {
    for (const file of [input, intermediate, output]) fs.rmSync(file, { force: true });
  }
}

export class SoundStickerService {
  constructor({ media, wa, logger = console, probe = probeAudioBuffer, encode = encodeStickerAudio } = {}) {
    Object.assign(this, { media, wa, logger, probe, encode });
  }

  async createAndSend(chat, { audioBuffer = null, videoBuffer = null, imageBuffer = null } = {}) {
    if (typeof this.wa?.sendSoundSticker !== 'function') throw new Error('O envio de figurinha sonora não está disponível nesta conexão do WhatsApp.');
    // Vídeo MP4/WEBM também pode ser a fonte da faixa sonora; FFprobe e FFmpeg
    // selecionam somente a trilha de áudio e rejeitam vídeos sem áudio.
    const sourceBuffer = audioBuffer || videoBuffer;
    if (!Buffer.isBuffer(sourceBuffer)) throw new Error('Envie um áudio ou um vídeo que tenha faixa de áudio.');
    const metadata = await this.probe(sourceBuffer, this.media);
    const duration = validateAudioDuration(metadata.duration);
    const opus = await this.encode(sourceBuffer, this.media);

    let sticker;
    let imageSource = 'default';
    if (imageBuffer) {
      sticker = await this.media.imageToSticker(imageBuffer, { mode: 'fit' });
      imageSource = 'image';
    } else if (videoBuffer && typeof this.media?.firstFrame === 'function') {
      try {
        const frame = await this.media.firstFrame(videoBuffer);
        sticker = await this.media.imageToSticker(frame, { mode: 'fit' });
        imageSource = 'video-frame';
      } catch (error) {
        this.logger.warn?.('[sound-sticker] Não foi possível extrair um quadro do vídeo; usando arte padrão:', error.message);
      }
    }
    if (!sticker) sticker = await this.media.textSticker('J.A.R.V.I.S.', { color: '0x39ff14', bg: '0x07110d' });
    if (!Buffer.isBuffer(sticker) || Media.sniff(sticker) !== 'webp') throw new Error('A imagem da figurinha não foi convertida para WebP válido.');
    const id = await this.wa.sendSoundSticker(chat, {
      stickerBuffer: sticker,
      audioBuffer: opus,
      seconds: Math.ceil(duration),
    });
    this.logger.info?.(`[sound-sticker] Figurinha sonora enviada (${Math.ceil(duration)}s; imagem=${imageSource}).`);
    return { id, duration, hasImage: imageSource !== 'default', imageSource };
  }
}
