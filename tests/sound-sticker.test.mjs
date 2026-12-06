import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Media, run, hasBinary, findFont } from '../src/tools/media.js';
import {
  audioInputExtension, validateAudioDuration, probeAudioBuffer,
  encodeStickerAudio, SoundStickerService, MAX_SOUND_STICKER_SECONDS,
} from '../src/whatsapp/sound-sticker.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-sound-sticker-'));
const media = new Media(path.join(root, 'temp'));
const ffmpeg = await hasBinary('ffmpeg');
const ffprobe = await hasBinary('ffprobe');

async function makeWav(seconds = 1) {
  const file = media.tmp('wav');
  await run('ffmpeg', ['-y', '-nostdin', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`, '-c:a', 'pcm_s16le', file]);
  const buffer = fs.readFileSync(file);
  fs.rmSync(file, { force: true });
  return buffer;
}

async function makeMp4WithAudio(seconds = 1) {
  const file = media.tmp('mp4');
  await run('ffmpeg', ['-y', '-nostdin', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc=size=96x96:rate=10',
    '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`,
    '-t', String(seconds), '-c:v', 'mpeg4', '-c:a', 'aac', '-shortest', file]);
  const buffer = fs.readFileSync(file);
  fs.rmSync(file, { force: true });
  return buffer;
}

test('extensão real reconhece formatos de áudio e rejeita bytes desconhecidos', () => {
  assert.equal(audioInputExtension(Buffer.from('OggS' + 'x'.repeat(20))), 'ogg');
  assert.equal(audioInputExtension(Buffer.from('RIFF' + 'xxxx' + 'WAVE' + 'x'.repeat(20))), 'wav');
  assert.equal(audioInputExtension(Buffer.from('ID3' + 'x'.repeat(20))), 'mp3');
  assert.equal(audioInputExtension(Buffer.from('0000ftyp' + 'x'.repeat(20))), 'mp4'); // M4A usa contêiner MP4
  assert.equal(audioInputExtension(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, ...Buffer.alloc(20)])), 'webm');
  assert.equal(audioInputExtension(Buffer.from('não é áudio')), null);
});

test('limite de 15 segundos: aceita exatamente 15 e rejeita mais sem truncar', () => {
  assert.equal(validateAudioDuration(15), 15);
  assert.equal(MAX_SOUND_STICKER_SECONDS, 15);
  assert.throws(() => validateAudioDuration(15.01), (error) => error.code === 'AUDIO_TOO_LONG' && /nada foi cortado/.test(error.message));
  assert.throws(() => validateAudioDuration(0), /duração/);
});

test('formato vazio, corrompido ou não reconhecido é recusado', { skip: !ffprobe && 'ffprobe ausente' }, async () => {
  await assert.rejects(probeAudioBuffer(Buffer.from('arquivo corrompido que não é mídia'), media), /Formato de áudio não reconhecido/);
  assert.equal(fs.readdirSync(media.tempDir).length, 0);
});


test('OGG com cabeçalho reconhecível mas conteúdo corrompido é recusado e limpo', { skip: !ffprobe ? 'FFprobe ausente' : false }, async () => {
  const corrupted = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(128, 0xff)]);
  await assert.rejects(probeAudioBuffer(corrupted, media));
  assert.deepEqual(fs.readdirSync(media.tempDir), []);
});

test('falha do FFmpeg é propagada e remove todos os temporários', async () => {
  const wav = Buffer.concat([Buffer.from('RIFF0000WAVE', 'latin1'), Buffer.alloc(32)]);
  const failingRunner = async () => { throw new Error('ffmpeg falhou (1): erro simulado'); };
  await assert.rejects(encodeStickerAudio(wav, media, { runCommand: failingRunner }), /erro simulado/);
  assert.deepEqual(fs.readdirSync(media.tempDir), []);
});

test('FFmpeg/FFprobe: WAV curto gera Ogg/Opus mono e limpa todos os temporários', { skip: !ffmpeg || !ffprobe ? 'FFmpeg/FFprobe ausente' : false }, async () => {
  const wav = await makeWav(2);
  const meta = await probeAudioBuffer(wav, media);
  assert.ok(meta.duration > 1.8 && meta.duration <= 2.1);
  const opus = await encodeStickerAudio(wav, media);
  assert.equal(Media.sniff(opus), 'ogg');
  const file = media.tmp('ogg');
  try {
    fs.writeFileSync(file, opus);
    const info = JSON.parse((await run('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name,channels,sample_rate', '-show_entries', 'format=duration', '-of', 'json', file])).stdout.toString());
    assert.equal(info.streams[0].codec_name, 'opus');
    assert.equal(info.streams[0].channels, 1);
    assert.equal(Number(info.streams[0].sample_rate), 48000);
  } finally { fs.rmSync(file, { force: true }); }
  assert.deepEqual(fs.readdirSync(media.tempDir), []);
});

test('vídeo MP4 com faixa de áudio é convertido em Ogg/Opus', { skip: !ffmpeg || !ffprobe ? 'FFmpeg/FFprobe ausente' : false }, async () => {
  const video = await makeMp4WithAudio(2);
  assert.equal(Media.sniff(video), 'mp4');
  const metadata = await probeAudioBuffer(video, media);
  assert.ok(metadata.duration > 1.8 && metadata.duration <= 2.2);
  const opus = await encodeStickerAudio(video, media);
  assert.equal(Media.sniff(opus), 'ogg');
  assert.deepEqual(fs.readdirSync(media.tempDir), []);
});

test('entrada acima de 15 segundos é recusada antes da conversão e sem deixar arquivos', { skip: !ffmpeg || !ffprobe ? 'FFmpeg/FFprobe ausente' : false }, async () => {
  const wav = await makeWav(16);
  await assert.rejects(probeAudioBuffer(wav, media), (error) => error.code === 'AUDIO_TOO_LONG');
  assert.deepEqual(fs.readdirSync(media.tempDir), []);
});

test('serviço usa imagem padrão para áudio isolado e imagem enviada quando disponível', async () => {
  const calls = [];
  const fakeMedia = {
    imageToSticker: async (buf) => { calls.push('image'); return Buffer.from('RIFF0000WEBPxxxx', 'latin1'); },
    textSticker: async (text) => { calls.push(`default:${text}`); return Buffer.from('RIFF0000WEBPxxxx', 'latin1'); },
  };
  const fakeWa = { sendSoundSticker: async (_chat, payload) => { calls.push(payload); return 'SOUND1'; } };
  const service = new SoundStickerService({
    media: fakeMedia, wa: fakeWa,
    probe: async () => ({ duration: 4.2 }),
    encode: async () => Buffer.from('OggS' + 'opus'),
    logger: { info() {} },
  });
  const defaultResult = await service.createAndSend('chat@s.whatsapp.net', { audioBuffer: Buffer.from('audio') });
  assert.equal(defaultResult.id, 'SOUND1');
  assert.ok(calls.includes('default:J.A.R.V.I.S.'));
  const imageResult = await service.createAndSend('chat@s.whatsapp.net', { audioBuffer: Buffer.from('audio'), imageBuffer: Buffer.from('png') });
  assert.equal(imageResult.hasImage, true);
  assert.ok(calls.includes('image'));
});

test('serviço extrai um quadro do vídeo para a imagem da figurinha sonora', async () => {
  const calls = [];
  const webp = Buffer.from('RIFF0000WEBPxxxx', 'latin1');
  const fakeMedia = {
    firstFrame: async (video) => { calls.push(['frame', video]); return Buffer.from('png-frame'); },
    imageToSticker: async (frame) => { calls.push(['image', frame]); return webp; },
    textSticker: async () => { throw new Error('não deveria usar arte padrão'); },
  };
  const service = new SoundStickerService({
    media: fakeMedia,
    wa: { sendSoundSticker: async (_chat, payload) => { calls.push(['send', payload]); return 'VIDEO-SOUND'; } },
    probe: async () => ({ duration: 3 }),
    encode: async () => Buffer.from('OggS' + 'opus'),
    logger: { info() {}, warn() {} },
  });
  const video = Buffer.from('mp4-container');
  const result = await service.createAndSend('chat', { videoBuffer: video });
  assert.equal(result.imageSource, 'video-frame');
  assert.equal(result.hasImage, true);
  assert.deepEqual(calls[0], ['frame', video]);
  assert.deepEqual(calls[1], ['image', Buffer.from('png-frame')]);
});

test('serviço não envia se exceder duração e não cria imagem', async () => {
  let sent = false;
  const service = new SoundStickerService({
    media: { textSticker: async () => { throw new Error('não deveria chamar'); } },
    wa: { sendSoundSticker: async () => { sent = true; } },
    probe: async () => ({ duration: 15.4 }), encode: async () => Buffer.from('OggS'), logger: { info() {} },
  });
  await assert.rejects(service.createAndSend('chat', { audioBuffer: Buffer.from('audio') }), (error) => error.code === 'AUDIO_TOO_LONG');
  assert.equal(sent, false);
});

test('fonte de imagem padrão depende apenas da fonte já suportada pelo projeto', () => {
  assert.ok(!ffmpeg || findFont() || process.platform === 'win32', 'Termux install script installs DejaVu fonts for the fallback sticker');
});

after(() => fs.rmSync(root, { recursive: true, force: true }));
