// Мем-кнопки: каждая — правка клипа у курсора и свой звук на дорожке звука одним шагом (Ctrl+Z убирает всё),
// «Продолжение следует…» — стоп-кадр в сепии с плашкой-стрелкой, одинаково в плеере и в экспорте.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { act, importAt, launch, probe, project, seekAndSettle, store, talkVideo, waitAssetsReady, type Kadro } from './kadro';

let K: Kadro;
test.describe.configure({ mode: 'serial' });
test.setTimeout(240_000);
test.beforeAll(async () => { K = await launch(); });
test.afterAll(async () => { await K?.app.close(); });

async function fresh(): Promise<string> {
  await act(K.win, 'newProjectAction', '16:9');
  await importAt(K.win, [talkVideo()], 'main', 0);
  await waitAssetsReady(K.win);
  await seekAndSettle(K.win, 1);
  await K.win.getByTestId('tab-effects').click();
  return (await project(K.win)).tracks[0].clips[0].id;
}
const audioClips = async () => (await project(K.win)).tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.clips) as any[];

test('драматический зум: ключевые кадры и «дун-дун-дууун»; Ctrl+Z убирает всё', async () => {
  await fresh();
  await K.win.getByTestId('meme-drama').click();
  await expect.poll(async () => (await audioClips()).length).toBe(1);
  const c = (await project(K.win)).tracks[0].clips[0] as any;
  expect(c.keyframes.scale.length).toBeGreaterThanOrEqual(6);
  const snd = (await audioClips())[0];
  const a = (await project(K.win)).assets.find((x) => x.id === snd.assetId)!;
  expect(a.path).toMatch(/meme-drama\.m4a$/);
  expect(snd.start).toBeCloseTo(1, 1);
  await K.win.locator('body').click({ position: { x: 700, y: 300 } });
  await K.win.keyboard.press('Control+z');
  await expect.poll(async () => (await audioClips()).length).toBe(0);
  expect(((await project(K.win)).tracks[0].clips[0] as any).keyframes?.scale ?? []).toHaveLength(0);
});

test('басс-буст: кусок с тряской и звуком в басы, «дроп»', async () => {
  await fresh();
  await K.win.getByTestId('meme-bass').click();
  await expect.poll(async () => (await audioClips()).length, { timeout: 60_000 }).toBe(1);
  const main = (await project(K.win)).tracks[0].clips as any[];
  expect(main).toHaveLength(3);
  expect(main[1].effects.map((e: any) => e.type)).toEqual(['shake', 'pulse']);
  expect(main[1].voice).toMatchObject({ enabled: true, effect: 'bassboost', status: 'ready' });
});

test('замедление с «бум»: кусок в 0,3 раза', async () => {
  await fresh();
  const before = await K.win.evaluate(() => (window as any).__kadro.timeline.projectDuration((window as any).__kadro.useStore.getState().project));
  await K.win.getByTestId('meme-slowmo').click();
  await expect.poll(async () => (await audioClips()).length).toBe(1);
  const main = (await project(K.win)).tracks[0].clips as any[];
  expect(main[1].speed).toBe(0.3);
  const after = await K.win.evaluate(() => (window as any).__kadro.timeline.projectDuration((window as any).__kadro.useStore.getState().project));
  expect(after - before).toBeCloseTo(0.8 / 0.3 - 0.8, 0);
});

test('«Продолжение следует…»: стоп-кадр в сепии, плашка и музыка — в плеере и в экспорте', async () => {
  await fresh();
  await K.win.getByTestId('meme-tbc').click();
  await expect.poll(async () => (await audioClips()).length, { timeout: 60_000 }).toBe(1);
  const p = await project(K.win);
  const fz = (p.tracks[0].clips as any[]).find((c) => p.assets.find((a) => a.id === c.assetId)?.kind === 'image');
  expect(fz.start).toBeCloseTo(1, 1);
  expect(fz.color.preset).toBe('sepia');
  const txt = p.tracks.flatMap((t) => t.clips).find((c: any) => c.widget === 'tbc') as any;
  expect(txt.duration).toBeCloseTo(3.4);
  await seekAndSettle(K.win, 2.5);
  await K.win.getByTestId('preview').screenshot({ path: path.join(os.tmpdir(), 'kadro-meme-tbc.png') });
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kadro-meme-')), 'm.mp4');
  const r = await act(K.win, 'exportTo', out, 360, 30);
  expect(r.ok, r.error).toBe(true);
  expect(probe(out).duration).toBeGreaterThan(4);
  expect(K.errors).toEqual([]);
});

test('«Напряжение»: от курсора до конца клипа — эффект и гул с сердцем ровно на кусок; в экспорте кадр темнеет к краям и теряет цвет', async () => {
  const id = await fresh();
  await K.win.getByTestId('meme-tension').click();
  await expect.poll(async () => (await audioClips()).length).toBe(1);
  const p = await project(K.win);
  const main = p.tracks[0].clips as any[];
  const mid = main.find((c) => c.effects?.some((e: any) => e.type === 'gl:tension'));
  expect(mid.start).toBeCloseTo(1, 1);
  expect(main[0].id).toBe(id); // до курсора клип как был
  expect(main[0].effects ?? []).toHaveLength(0);
  // свой звук куска глохнет («туннельный слух»), до курсора — как был
  expect(mid.voice).toMatchObject({ enabled: true, effect: 'tunnel', status: 'ready' });
  expect(main[0].voice?.enabled ?? false).toBe(false);
  const len = mid.out - mid.in;
  const snd = (await audioClips())[0];
  expect(p.assets.find((a) => a.id === snd.assetId)!.path).toMatch(/meme-tension\.m4a$/);
  expect(snd.start).toBeCloseTo(1, 1);
  expect(snd.out - snd.in).toBeCloseTo(len, 1);
  expect(snd.fadeIn).toBeGreaterThan(0);
  expect(snd.fadeOut).toBeGreaterThan(0);
  // экспорт: к концу куска кадр бледнее и края темнее, чем в начале
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kadro-tension-')), 't.mp4');
  const r = await act(K.win, 'exportTo', out, 360, 30);
  expect(r.ok, r.error).toBe(true);
  const stats = (t: number) => {
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', out, '-frames:v', '1', '-vf', 'scale=64:36', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    let sat = 0, edge = 0, center = 0, ne = 0, nc = 0;
    for (let y = 0; y < 36; y++) for (let x = 0; x < 64; x++) {
      const i = (y * 64 + x) * 3, r = raw[i], g = raw[i + 1], b = raw[i + 2];
      sat += Math.max(r, g, b) - Math.min(r, g, b);
      const l = r + g + b;
      if (x < 8 || x > 55) { edge += l; ne++; } else if (x > 24 && x < 40 && y > 10 && y < 26) { center += l; nc++; }
    }
    return { sat: sat / 2304, vig: (edge / ne) / Math.max(1, center / nc) };
  };
  const a = stats(1.05), b = stats(1 + len - 0.3);
  const o = stats(0.5); // до «Напряжения»
  expect(b.sat, `насыщенность ${o.sat.toFixed(1)} → ${a.sat.toFixed(1)} → ${b.sat.toFixed(1)}`).toBeLessThan(o.sat * 0.8);
  expect(b.vig, `края/центр ${o.vig.toFixed(2)} → ${b.vig.toFixed(2)}`).toBeLessThan(o.vig * 0.85);
  // свой звук куска: в начале как в записи, к концу верх ушёл (готовый файл обработки против исходника)
  const hi = (file: string, t: number) => {
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-t', '1', '-i', file, '-vn', '-af', 'highpass=f=2500,highpass=f=2500', '-f', 's16le', '-ac', '1', '-ar', '48000', '-']);
    const s = new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1);
    let e = 0;
    for (const v of s) e += v * v;
    return Math.sqrt(e / Math.max(1, s.length));
  };
  const srcPath = p.assets.find((x) => x.id === mid.assetId)!.path;
  const early = hi(mid.voice.path, 0) / hi(srcPath, mid.in), late = hi(mid.voice.path, len - 1.5) / hi(srcPath, mid.in + len - 1.5);
  expect(early, 'начало куска').toBeGreaterThan(0.5);
  expect(late, 'конец куска').toBeLessThan(0.05);
  expect(K.errors).toEqual([]);
});
