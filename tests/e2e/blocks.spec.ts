// «Блочный мир»: видео из блоков, вблизи крупнее (глубину видит нейросеть). Через интерфейс: карточка ИИ → «Собрать
// из блоков» → копия клипа из блоков в превью; ретушь до блоков пересобирает блоки; «Убрать» — снова оригинал.
// Нужна скачанная модель глубины (KADRO_MODELS/depth_anything_v2_vits.onnx) — без неё тест пропускается.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { blockGrid } from '../../src/shared/blockWorld';
import { act, clipIds, ff, importAt, launch, media, MODELS, probe, rawFrame, ROOT, seekAndSettle, store } from './kadro';

const model = path.join(MODELS, 'depth_anything_v2_vits.onnx');

/** 4 с океана: небо (далеко) сверху, вода (близко) снизу. */
const ocean = () => media('blocks-ocean.mp4', (f) => ff(['-t', '4', '-i', path.join(ROOT, 'resources/demo/ocean.mp4'),
  '-vf', 'scale=640:360,fps=30', '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30', '-pix_fmt', 'yuv420p', f]));

/** Резких перепадов яркости по строке: чем мельче блоки, тем их больше. */
function edgesInRows(rgb: Buffer, w: number, y0: number, y1: number): number {
  let n = 0;
  for (let y = y0; y < y1; y += 3) {
    for (let x = 1; x < w; x++) {
      const a = (y * w + x) * 3, b = a - 3;
      if (Math.abs(rgb[a] + rgb[a + 1] + rgb[a + 2] - rgb[b] - rgb[b + 1] - rgb[b + 2]) > 36) n++;
    }
  }
  return n / Math.ceil((y1 - y0) / 3);
}

test('видео из блоков: вблизи блоки крупнее, вдали мельче; ретушь до блоков, «Убрать»', async () => {
  test.skip(!fs.existsSync(model), 'нет модели глубины');
  test.setTimeout(300_000);
  const K = await launch();
  const win = K.win;
  await importAt(win, [ocean()]);
  const [id] = await clipIds(win, 'main');
  await store(win, 'select', [id]);
  await win.getByTestId('tab-ai').click();
  const card = win.getByTestId('blocks-card');
  await card.getByTestId('blocks-size').getByText('Средние').click();
  await card.getByTestId('ai-blocks').click();
  const clipOf = () => win.evaluate((x) => (window as any).__kadro.useStore.getState().project.tracks[0].clips.find((c: any) => c.id === x), id);
  const ready = () => win.waitForFunction((cid) => {
    const s = (window as any).__kadro.useStore.getState();
    return s.project.tracks[0].clips.find((c: any) => c.id === cid)?.blocks?.status === 'ready' && !Object.keys(s.jobs).length;
  }, id, { timeout: 240_000 });
  await ready();
  const b1 = (await clipOf()).blocks;
  expect(b1).toMatchObject({ enabled: true, size: 'medium', range: [0, 4] });
  const info = probe(b1.path);
  expect(info.width).toBe(640);
  expect(Math.abs(info.duration - 4)).toBeLessThan(0.15);
  // превью играет копию из блоков
  await seekAndSettle(win, 1);
  expect(await win.evaluate((cid) => (window as any).__kadroEngine.media.get(`${cid}:v`)?.src.includes('blocks_'), id)).toBe(true);
  // вода внизу ближе неба — блоки там крупнее, резких перепадов меньше
  const fr = rawFrame(['-ss', '2', '-i', b1.path], 640, 360);
  const sky = edgesInRows(fr, 640, 10, 110), water = edgesInRows(fr, 640, 280, 350);
  expect(water, `перепадов: небо ${sky.toFixed(1)}, вода ${water.toFixed(1)}`).toBeLessThan(sky * 0.75);
  // сетка: мелкий блок средних — 1/72 короткой стороны
  expect(blockGrid(640, 360, 'medium').b).toBe(5);
  const log = fs.readFileSync(path.join(K.data, 'kadro.log'), 'utf8');
  expect(log).toMatch(/blocks 640x360 medium 120 frames 12 depth \d+ ms/);

  // ретушь стоит в цепочке раньше блоков: после неё блоки пересобираются из ретуши
  await win.getByTestId('ai-beauty').click();
  await win.waitForFunction(([cid, old]) => {
    const s = (window as any).__kadro.useStore.getState();
    const c = s.project.tracks[0].clips.find((x: any) => x.id === cid);
    return c?.beauty?.status === 'ready' && c?.blocks?.status === 'ready' && c.blocks.path !== old && !Object.keys(s.jobs).length;
  }, [id, b1.path] as const, { timeout: 240_000 });
  await seekAndSettle(win, 1.5);
  expect(await win.evaluate((cid) => (window as any).__kadroEngine.media.get(`${cid}:v`)?.src.includes('blocks_'), id)).toBe(true);

  // «Убрать» — превью снова без блоков (ретушь остаётся)
  await card.getByTestId('ai-blocks-off').click();
  expect((await clipOf()).blocks.enabled).toBe(false);
  await seekAndSettle(win, 2);
  expect(await win.evaluate((cid) => (window as any).__kadroEngine.media.get(`${cid}:v`)?.src.includes('beauty_'), id)).toBe(true);

  // словами: «сделай как в майнкрафте» — снова блоки
  await act(win, 'runCommands', 'сделай как в майнкрафте');
  await ready();
  expect((await clipOf()).blocks).toMatchObject({ enabled: true, size: 'medium' });
  expect(K.errors).toEqual([]);
  await K.app.close();
});
