// «Бесконечный ролик»: Ctrl+K → «Бесконечный ролик» — конец плавно перетекает в начало. Проверяем по готовому
// файлу: последний кадр совпадает с первым (а до цикла — совсем другой), ролик короче на время перетекания,
// музыка затихает в конце и нарастает копией начала; превью в конце показывает то же, что в начале.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { act, ff, frameDiff, importAt, launch, media, probe, project, rawFrame, waitAssetsReady, type Kadro } from './kadro';

let K: Kadro;
test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);
test.beforeAll(async () => { K = await launch(); });
test.afterAll(async () => { await K?.app.close(); });
test.afterEach(async () => { expect(K.errors, K.errors.join('\n')).toEqual([]); });

/** Видео, где каждый кадр другой (бегущий узор и часы), со звуком. */
const moving = () => media('loop-moving.mp4', (f) => ff(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=6', '-f', 'lavfi', '-i', 'sine=frequency=300:sample_rate=48000:duration=6',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '15', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', f]));
const last = (file: string, w: number, h: number) => rawFrame(['-sseof', '-0.05', '-i', file], w, h);
const first = (file: string, w: number, h: number) => rawFrame(['-i', file], w, h);

test('Ctrl+K → «Бесконечный ролик»: последний кадр = первый, ролик короче на 0,5 с', async () => {
  const win = K.win;
  await act(win, 'newProjectAction', '16:9');
  await importAt(win, [moving()], 'main', 0);
  await waitAssetsReady(win);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kadro-loop-'));
  // до цикла конец и начало совсем разные
  const before = path.join(dir, 'before.mp4');
  expect((await act(win, 'exportTo', before, 360, 30)).ok).toBe(true);
  const d0 = frameDiff(first(before, 160, 90), last(before, 160, 90));
  expect(d0.mean).toBeGreaterThan(8);

  await win.keyboard.press('Control+k');
  await win.getByTestId('search-input').fill('бесконечн');
  await win.keyboard.press('Enter');
  await expect(win.locator('.toast').filter({ hasText: 'Ролик зациклен' })).toBeVisible();
  const p = await project(win);
  const loopTrack = p.tracks[1];
  expect(loopTrack.kind).toBe('video');
  expect(loopTrack.clips).toHaveLength(1);

  const after = path.join(dir, 'after.mp4');
  expect((await act(win, 'exportTo', after, 360, 30)).ok).toBe(true);
  const info = probe(after);
  expect(info.duration).toBeGreaterThan(5.4);
  expect(info.duration).toBeLessThan(5.65);
  expect(info.hasAudio).toBe(true);
  // склейка цикла: последний кадр — ровно предыдущий к первому, разница как между двумя соседними кадрами исходника
  const d1 = frameDiff(first(after, 160, 90), last(after, 160, 90));
  // (кадры исходника 0,467 и 0,5 с: -ss берёт первый кадр не раньше указанного времени)
  const prev = rawFrame(['-ss', '0.45', '-i', before], 160, 90);
  const adj = frameDiff(rawFrame(['-ss', '0.49', '-i', before], 160, 90), prev);
  expect(frameDiff(last(after, 160, 90), prev).mean, 'последний кадр — копия начала целиком, без примеси конца').toBeLessThan(1.5);
  expect(d1.mean, JSON.stringify({ d0, d1, adj })).toBeLessThan(adj.mean * 1.3 + 0.5);
  expect(d1.mean).toBeLessThan(d0.mean / 2);
  // и одна секунда в середине не задета: ролик тот же, только начинается на 0,5 с позже
  const mid = frameDiff(rawFrame(['-ss', '2', '-i', after], 160, 90), rawFrame(['-ss', '2.5', '-i', before], 160, 90));
  expect(mid.mean).toBeLessThan(4);
});

test('Ctrl+Z — как было; голосом/текстом: «зацикли»', async () => {
  const win = K.win;
  await win.keyboard.press('Control+z');
  await expect.poll(async () => (await project(win)).tracks.length).toBe(1);
  const r = await act(win, 'runCommands', 'зацикли');
  expect(r.done).toEqual(['ролик зациклен']);
  const p = await project(win);
  expect(p.tracks.map((t: { kind: string }) => t.kind)).toEqual(['main', 'video']);
});
