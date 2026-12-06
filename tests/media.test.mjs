import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Media, run, hasBinary, findFont } from '../src/tools/media.js';

const m = new Media(fs.mkdtempSync(path.join(os.tmpdir(), 'jv-')));
const gen = async (args, ext) => { const f = m.tmp(ext); await run('ffmpeg', ['-y', '-loglevel', 'error', ...args, f]); const b = fs.readFileSync(f); fs.rmSync(f); return b; };
const ffok = await hasBinary('ffmpeg');

test('ffmpeg disponível', { skip: !ffok && 'ffmpeg ausente' }, () => assert.ok(ffok));

test('imagem retangular -> figurinha WebP 512x512 válida', { skip: !ffok }, async () => {
  const png = await gen(['-f', 'lavfi', '-i', 'testsrc=s=640x360:d=1', '-frames:v', '1'], 'png');
  const w = await m.imageToSticker(png);
  assert.equal(Media.sniff(w), 'webp');
  const info = (await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', '-i', '-'], { input: w })).stdout.toString().trim();
  assert.equal(info, '512,512');
});

test('vídeo curto -> figurinha animada WebP (ANIM) ≤ 500KB', { skip: !ffok }, async () => {
  const mp4 = await gen(['-f', 'lavfi', '-i', 'testsrc=s=320x240:d=2:r=15', '-pix_fmt', 'yuv420p'], 'mp4');
  const w = await m.videoToSticker(mp4);
  assert.equal(Media.isAnimatedWebp(w), true); assert.ok(w.length <= 500_000);
});

test('figurinha -> PNG (visão) e quadro de vídeo', { skip: !ffok }, async () => {
  const png0 = await gen(['-f', 'lavfi', '-i', 'color=c=red:s=100x100:d=1', '-frames:v', '1'], 'png');
  const png = await m.webpToPng(await m.imageToSticker(png0));
  assert.equal(Media.sniff(png), 'png');
});

test('áudio: converte para voz Opus/OGG e para mp3/wav; formato inválido é recusado', { skip: !ffok }, async () => {
  const wav = await gen(['-f', 'lavfi', '-i', 'sine=frequency=440:d=1'], 'wav');
  assert.equal(Media.sniff(await m.toOpusVoice(wav)), 'ogg');
  assert.equal(Media.sniff(await m.audioConvert(wav, 'mp3')), 'mp3');
  await assert.rejects(m.audioConvert(wav, 'exe'), /não suportado/);
});

test('figurinha com texto (quando há fonte)', { skip: !ffok || !findFont() }, async () => {
  const w = await m.textSticker('Oi: $(touch /tmp/pwn) \'; rm -rf\' %{x}');
  assert.equal(Media.sniff(w), 'webp'); assert.equal(fs.existsSync('/tmp/pwn'), false);
});

test('sem shell: argumentos com metacaracteres não são interpretados', async () => {
  await assert.rejects(run('ffmpeg', ['-i', '/nao/existe; touch /tmp/pwn2']));
  assert.equal(fs.existsSync('/tmp/pwn2'), false);
});
