// «Выделить объект»: навёл — под курсором обводится предмет (нейросеть SAM 2.1), кликнул — выбран, «Затемнить вокруг» —
// нейросеть ведёт его по всему клипу, фон темнеет, предмет остаётся ярким — в экспорте там, где он на каждом кадре.
// Карточка «Объект отдельно»: цвет только у объекта, отдельным клипом.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { act, ff, importAt, launch, media, project, rawFrame, seekAndSettle, store, waitAssetsReady, type Kadro } from './kadro';

let K: Kadro;
test.describe.configure({ mode: 'serial' });
test.setTimeout(420_000);
test.beforeAll(async () => { K = await launch(); });
test.afterAll(async () => { await K?.app.close(); });

// красный шар катится слева направо по серой клетке: центр x = 140 + 300·t/1.6, y = 190 (кадр 640 × 360)
const ballX = (t: number) => 140 + (300 * t) / 1.6;
const ball = () => media('object-ball.mp4', (f) => ff(['-f', 'lavfi', '-i', 'color=c=0x5a6e7d:s=640x360:r=10:d=1.6,drawgrid=w=40:h=40:t=2:c=0x8fa3b0,format=rgb24',
  '-vf', "geq=r='if(lt(hypot(X-(140+300*T/1.6),Y-190),56),215-0.9*hypot(X-(140+300*T/1.6)+18,Y-172),r(X,Y))':g='if(lt(hypot(X-(140+300*T/1.6),Y-190),56),45,g(X,Y))':b='if(lt(hypot(X-(140+300*T/1.6),Y-190),56),40,b(X,Y))'",
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '14', f]));

/** Средний цвет квадрата 9 × 9 вокруг точки кадра 640 × 360. */
function at(frame: Buffer, x: number, y: number): [number, number, number] {
  const s = [0, 0, 0];
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const i = ((Math.round(y) + dy) * 640 + Math.round(x) + dx) * 3;
    s[0] += frame[i]; s[1] += frame[i + 1]; s[2] += frame[i + 2];
  }
  return s.map((v) => v / 81) as [number, number, number];
}
const sat = (c: number[]) => Math.max(...c) - Math.min(...c);
const lum = (c: number[]) => (c[0] + c[1] + c[2]) / 3;

/** Цвет пикселя холста маски в точке (доли холста). */
const maskAlpha = (u: number, v: number) => K.win.evaluate(([u, v]) => {
  const cv = document.querySelector('[data-testid=obj-mask]') as HTMLCanvasElement | null;
  if (!cv) return -1;
  const px = cv.getContext('2d')!.getImageData(Math.round(u * cv.width), Math.round(v * cv.height), 1, 1).data;
  return px[3];
}, [u, v] as const);

test('навёл — шар обвёлся, кликнул — выбран; «Затемнить вокруг» — шар ярким по всему клипу, фон темнее; ч/б фон; отдельным клипом', async () => {
  const src = ball();
  await act(K.win, 'newProjectAction', '16:9');
  await importAt(K.win, [src], 'main', 0);
  await waitAssetsReady(K.win);
  await seekAndSettle(K.win, 0.8);
  await K.win.getByTestId('obj-tool').click();
  await expect(K.win.getByTestId('obj-pick')).toBeVisible();
  // кадр в окне: проект 16:9, видео 16:9 — шар там же, где в файле
  const wrap = (await K.win.locator('.canvas-wrap').boundingBox())!;
  const sx = (x: number) => wrap.x + (x / 640) * wrap.width, sy = (y: number) => wrap.y + (y / 360) * wrap.height;
  await K.win.mouse.move(sx(ballX(0.8)), sy(190));
  // нейросеть смотрит на кадр (≈ секунды на процессоре), дальше маска под курсором — сразу
  await expect.poll(async () => { await K.win.mouse.move(sx(ballX(0.8)) + 1, sy(190)); return K.win.getByTestId('obj-mask').getAttribute('data-mask').catch(() => null); }, { timeout: 120_000, intervals: [1000] }).toBe('hover');
  expect(await maskAlpha(ballX(0.8) / 640, 190 / 360)).toBeGreaterThan(20);
  expect(await maskAlpha(30 / 640, 30 / 360)).toBe(0);
  // уводим курсор на пустой фон — шар больше не обведён... кликаем по шару
  await K.win.mouse.click(sx(ballX(0.8)), sy(190));
  await expect(K.win.getByTestId('obj-mask')).toHaveAttribute('data-mask', 'pick');
  await expect(K.win.getByTestId('obj-bar')).toBeVisible();

  await K.win.getByTestId('obj-dim').click();
  await expect.poll(async () => ((await project(K.win)).tracks[0].clips[0] as any).objFx?.dim ?? 0, { timeout: 300_000, intervals: [2000] }).toBeGreaterThan(0);
  await expect(K.win.getByTestId('obj-pick')).toHaveCount(0); // инструмент закрылся
  const c = (await project(K.win)).tracks[0].clips[0] as any;
  expect(c.object).toMatchObject({ enabled: true, status: 'ready' });
  expect(c.object.found).toBeGreaterThan(0.9);
  expect(c.object.points).toHaveLength(1);
  expect(fs.existsSync(c.object.path)).toBe(true);

  // ч/б вокруг — в карточке «Объект отдельно»
  await K.win.getByTestId('tab-ai').click();
  await K.win.getByTestId('objfx-mono').click();
  await expect.poll(async () => ((await project(K.win)).tracks[0].clips[0] as any).objFx?.mono).toBe(true);

  // экспорт: шар яркий и красный там, где он на этом кадре; фон темнее и без цвета
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kadro-object-'));
  const out = path.join(dir, 'o.mp4');
  const r = await act(K.win, 'exportTo', out, 360, 30);
  expect(r.ok, r.error).toBe(true);
  for (const t of [0.15, 0.8, 1.45]) {
    const f = rawFrame(['-ss', String(t), '-i', out], 640, 360);
    const o = rawFrame(['-ss', String(t), '-i', src], 640, 360);
    const inBall = at(f, ballX(t), 190), inBall0 = at(o, ballX(t), 190);
    const bg = at(f, 600, 40), bg0 = at(o, 600, 40);
    expect(Math.abs(lum(inBall) - lum(inBall0)), `шар на ${t} с`).toBeLessThan(18);
    expect(sat(inBall), `шар красный на ${t} с`).toBeGreaterThan(sat(inBall0) * 0.75);
    expect(lum(bg), `фон темнее на ${t} с`).toBeLessThan(lum(bg0) * 0.6);
    expect(sat(bg), `фон без цвета на ${t} с`).toBeLessThan(6);
  }

  // отдельным клипом — на дорожке выше, с вырезанным шаром
  await K.win.getByTestId('objfx-layer').click();
  await expect.poll(async () => (await project(K.win)).tracks.filter((t) => t.kind === 'video').flatMap((t) => t.clips).length).toBe(1);
  const layer = (await project(K.win)).tracks.filter((t) => t.kind === 'video').flatMap((t) => t.clips)[0] as any;
  expect(layer.removeBg).toMatchObject({ enabled: true, path: c.object.path });
  expect(layer.muted).toBe(true);
  expect(layer.objFx).toBeUndefined();
  // Ctrl+Z убирает клип, ещё раз — ч/б
  await store(K.win, 'undo');
  await store(K.win, 'undo');
  const back = (await project(K.win));
  expect(back.tracks.filter((t) => t.kind === 'video').flatMap((t) => t.clips)).toHaveLength(0);
  expect((back.tracks[0].clips[0] as any).objFx?.mono ?? false).toBe(false);
  expect(K.errors).toEqual([]);
});

test('O — инструмент, Esc — сначала снять выбор, потом выйти; на пустом месте подсказка', async () => {
  await seekAndSettle(K.win, 0.3);
  await K.win.keyboard.press('KeyO');
  await expect(K.win.getByTestId('obj-pick')).toBeVisible();
  await expect(K.win.getByTestId('obj-chip')).toContainText(/Наведи/);
  await K.win.keyboard.press('Escape');
  await expect(K.win.getByTestId('obj-pick')).toHaveCount(0);
  expect(K.errors).toEqual([]);
});
