// Автомонтаж видит, что в кадре: модель CLIP опускает оценку бегущих титров (они чёткие, контрастные и движутся —
// по одним признакам картинки выглядят «хорошим» кадром), а обычные кадры не трогает. Нужна скачанная модель
// (KADRO_MODELS/clip_vit_b32_vision_q8.onnx) — без неё тест пропускается.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { act, ff, launch, media, MODELS, ROOT } from './kadro';

const FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
const model = path.join(MODELS, 'clip_vit_b32_vision_q8.onnx');

/** 24 с: бегущие титры 6 с, океан (демо Kadro) 6 с, снова титры, город. */
function creditsVideo(): string {
  return media('meaning-credits.mp4', (f) => {
    const credits = `color=0x0b0b0b:s=640x360:r=30:d=6,drawtext=fontfile=${FONT}:fontcolor=white:fontsize=26:x=(w-tw)/2:y=h-t*70:text='Directed by ANNA PETROVA',drawtext=fontfile=${FONT}:fontcolor=white:fontsize=22:x=(w-tw)/2:y=h+60-t*70:text='Music by IVAN SOKOLOV',drawtext=fontfile=${FONT}:fontcolor=white:fontsize=22:x=(w-tw)/2:y=h+120-t*70:text='Edited by MARIA ORLOVA'`;
    const demo = (n: string) => ['-t', '6', '-i', path.join(ROOT, 'resources/demo', `${n}.mp4`)];
    ff(['-f', 'lavfi', '-i', credits, ...demo('ocean'), '-f', 'lavfi', '-i', credits, ...demo('city'),
      '-filter_complex', '[0:v]setsar=1[a];[1:v]scale=640:360,fps=30,setsar=1[b];[2:v]setsar=1[c];[3:v]scale=640:360,fps=30,setsar=1[d];[a][b][c][d]concat=n=4:v=1:a=0[v]',
      '-map', '[v]', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30', '-pix_fmt', 'yuv420p', f]);
  });
}

test('титры — вниз, океан и город — как были', async () => {
  test.skip(!fs.existsSync(model) || !fs.existsSync(FONT), 'нет модели CLIP или шрифта');
  test.setTimeout(180_000);
  const K = await launch();
  const file = creditsVideo();
  const job = (smart: boolean) => act(K.win, 'runJob', 'Смотрю видео', { kind: 'highlights', jobId: `hl_t${smart ? 1 : 0}`, path: file, duration: 24, smart });
  const plain = (await job(false)).output.hl;
  const smart = (await job(true)).output.hl;
  const mean = (hl: { step: number; score: number[] }, a: number, b: number) => {
    const xs = hl.score.filter((_, i) => i * hl.step >= a && i * hl.step < b);
    return xs.reduce((s, x) => s + x, 0) / xs.length;
  };
  const credits = (hl: typeof plain) => (mean(hl, 0.5, 5.5) + mean(hl, 12.5, 17.5)) / 2;
  const scenes = (hl: typeof plain) => (mean(hl, 6.5, 11.5) + mean(hl, 18.5, 23.5)) / 2;
  // без модели титры оцениваются почти как сцены, с моделью — заметно ниже
  expect(credits(smart) / credits(plain)).toBeLessThan(0.75);
  expect(scenes(smart) / scenes(plain)).toBeGreaterThan(0.9);
  const log = fs.readFileSync(path.join(K.data, 'kadro.log'), 'utf8');
  expect(log).toMatch(/clip meaning-credits\.mp4 \d+ frames in \d+ ms/);
  expect(K.errors).toEqual([]);
  await K.app.close();
});

test('лицо крупно поднимает оценку: 6 с узора без людей, 6 с лица крупным планом', async () => {
  test.skip(!fs.existsSync(model), 'нет модели CLIP');
  test.setTimeout(180_000);
  const img = path.join(ROOT, 'tests/fixtures/astronaut.jpg');
  const file = media('meaning-face.mp4', (f) => ff(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=6', '-loop', '1', '-t', '6', '-i', img,
    '-filter_complex', "[1]scale=640:640,crop=640:360:0:'40+10*t',setsar=1,fps=30[b];[0]setsar=1[a];[a][b]concat=n=2:v=1:a=0[v]",
    '-map', '[v]', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30', '-pix_fmt', 'yuv420p', f]));
  const K = await launch();
  const job = (smart: boolean) => act(K.win, 'runJob', 'Смотрю видео', { kind: 'highlights', jobId: `hf_${smart ? 1 : 0}`, path: file, duration: 12, smart, width: 640, height: 360 });
  const plain = (await job(false)).output.hl;
  const smart = (await job(true)).output.hl;
  const mean = (hl: { step: number; score: number[] }, a: number, b: number) => {
    const xs = hl.score.filter((_, i) => i * hl.step >= a && i * hl.step < b);
    return xs.reduce((s, x) => s + x, 0) / xs.length;
  };
  // лицо — заметно выше узора без людей, чем было без ИИ (чёткий портрет и так у потолка оценки — смотрим на разницу)
  const gap = (hl: typeof plain) => mean(hl, 6.5, 11.5) / mean(hl, 0.5, 5.5);
  expect(gap(smart) / gap(plain)).toBeGreaterThan(1.12);
  expect(mean(smart, 6.5, 11.5)).toBeGreaterThan(0.95);
  const log = fs.readFileSync(path.join(K.data, 'kadro.log'), 'utf8');
  expect(log).toMatch(/clip meaning-face\.mp4 \d+ frames in \d+ ms, faces [1-9]/);
  expect(K.errors).toEqual([]);
  await K.app.close();
});
