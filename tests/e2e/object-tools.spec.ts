import path from 'node:path';
import { expect, test } from '@playwright/test';
import type { MediaClip } from '../../src/shared/types';
import { act, ff, importAt, launch, previewPixel, project, rawFrame, seekAndSettle, setSlider, store, waitAssetsReady } from './kadro';

// Белая полоса на терракотовом фоне пересекает границу маски x=218. Оба файла
// строятся локально. Готовый прозрачный WebM заменяет результат SAM в проекте.
function makeFixture(dir: string) {
  const video = path.join(dir, 'stripe.mp4');
  const cut = path.join(dir, 'selection.webm');
  ff(['-f', 'lavfi', '-i', 'color=c=0xa04020:s=640x360:r=30:d=1.2,drawbox=x=0:y=176:w=640:h=8:c=white:t=fill',
    '-c:v', 'libx264', '-crf', '12', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', video]);
  ff(['-i', video, '-f', 'lavfi', '-i', 'color=black:s=640x360:r=30:d=1.2,drawbox=x=218:y=100:w=204:h=160:c=white:t=fill',
    '-filter_complex', "[1:v]format=gray,lut=y='if(gt(val,127),255,0)'[mask];[0:v][mask]alphamerge,format=yuva420p[v]",
    '-map', '[v]', '-c:v', 'libvpx-vp9', '-auto-alt-ref', '0', '-deadline', 'realtime', '-cpu-used', '8', cut]);
  return { video, cut };
}

test('объект без SAM: цвет и отмена, мозаика и размытие остаются внутри маски в плеере и экспорте', async () => {
  test.setTimeout(180_000);
  const { app, win, data, errors } = await launch();
  try {
    const { video, cut } = makeFixture(data);
    await act(win, 'newProjectAction', '16:9');
    await importAt(win, [video], 'main');
    await waitAssetsReady(win);
    const p = await project(win);
    const clip = p.tracks[0].clips[0] as MediaClip;
    // Хромакей не должен повторно закрашивать область за пределами альфа-маски.
    clip.chroma = { color: '#00ff00', similarity: 0.06, smoothness: 0.04, spill: 0.4 };
    clip.object = { enabled: true, status: 'ready', path: cut, range: [clip.in, clip.out], found: 1,
      at: 0.5, points: [{ x: 0.5, y: 0.5, label: 1 }] };
    await store(win, 'replace', p);
    await store(win, 'select', [clip.id]);
    await win.getByTestId('tab-ai').click();
    const ui = (id: string) => win.getByTestId('objfx-' + id);
    const fx = async () => ((await project(win)).tracks[0].clips[0] as MediaClip).objFx;
    const spread = (rgb: number[]) => Math.max(...rgb) - Math.min(...rgb);

    await seekAndSettle(win, 0.5);
    expect((await previewPixel(win, 0.5, 0.5))[1]).toBeGreaterThan(220);
    await ui('brighter').click();
    await ui('vivid').click();
    expect(await fx()).toMatchObject({ brightness: 1.2, saturation: 1.35 });
    await setSlider(win, 'objfx-saturation', 0);
    await expect.poll(fx).toMatchObject({ brightness: 1.2, saturation: 0 });
    await seekAndSettle(win, 0.5);
    expect(spread(await previewPixel(win, 0.5, 0.4))).toBeLessThan(14);
    expect(spread(await previewPixel(win, 0.2, 0.4))).toBeGreaterThan(85);
    await ui('color-reset').click();
    expect(await fx()).toBeUndefined();
    await store(win, 'undo');
    expect(await fx()).toMatchObject({ brightness: 1.2, saturation: 0 });
    await store(win, 'redo');
    expect(await fx()).toBeUndefined();

    await ui('hide').click();
    await expect(ui('hide-warning')).toBeVisible();
    await setSlider(win, 'objfx-hide-amount', 0.9);
    await expect.poll(fx).toEqual({ pixelate: 0.9 });
    for (const mode of ['pixelate', 'objectBlur']) {
      if (mode === 'objectBlur') await ui('hide-mode').locator('[data-value=objectBlur]').click();
      expect(await fx()).toEqual({ [mode]: 0.9 });
      await seekAndSettle(win, 0.5);
      // В центре пропадает белая деталь. В шести пикселях от маски она остаётся.
      expect((await previewPixel(win, 0.5, 0.5))[1], mode).toBeLessThan(190);
      expect((await previewPixel(win, 212 / 640, 0.5))[1], mode).toBeGreaterThan(220);
      const file = path.join(data, mode + '.mp4');
      const result = await act(win, 'exportTo', file, 360, 30);
      expect(result.ok, result.error).toBe(true);
      const frame = rawFrame(['-ss', '0.5', '-i', file], 640, 360);
      const green = (x: number) => frame[(180 * 640 + x) * 3 + 1];
      expect(green(320), mode).toBeLessThan(190);
      expect(green(212), mode).toBeGreaterThan(220);
    }
    await ui('hide').click();
    await expect(ui('hide-warning')).toHaveCount(0);
    expect(await fx()).toBeUndefined();
    await store(win, 'undo');
    expect(await fx()).toEqual({ objectBlur: 0.9 });
    expect(errors).toEqual([]);
  } finally { await app.close(); }
});
