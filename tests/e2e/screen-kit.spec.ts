import { expect, test } from '@playwright/test';
import type { MediaClip } from '../../src/shared/types';
import { act, greenVideo, importAt, launch, near, previewPixel, project, seekAndSettle, setSlider, solidVideo, store, waitAssetsReady } from './kadro';

test('автоцвет на живом кадре, перенос хромакея на исходник и по выделению, отмена', async () => {
  const { win, app, errors } = await launch();
  try {
    await act(win, 'newProjectAction', '16:9');
    const [green] = await importAt(win, [greenVideo()], 'main');
    await act(win, 'addAssetToTimeline', green, 'main', 4);
    await importAt(win, [solidVideo('red3.mp4', 'red', 3)], 'main', 8);
    await waitAssetsReady(win);
    const clips = async () => (await project(win)).tracks[0].clips as MediaClip[];
    const [a, b, c] = await clips();
    expect(b.assetId).toBe(a.assetId);
    await store(win, 'select', [a.id]);
    await seekAndSettle(win, 1);
    await win.getByTestId('itab-mask').click();
    await win.getByTestId('chroma-auto').click();
    await expect(win.getByTestId('chroma-spill')).toBeVisible();
    const key = (await clips())[0].chroma!;
    expect(near([1, 3, 5].map(i => parseInt(key.color.slice(i, i + 2), 16)), [0, 177, 64], 9)).toBe(true);
    await seekAndSettle(win, 1);
    expect(near(await previewPixel(win, 0.1, 0.2), [0, 0, 0], 10)).toBe(true);
    expect(near(await previewPixel(win, 0.45, 0.5), [255, 0, 0], 25)).toBe(true);
    await setSlider(win, 'chroma-spill', 0.67);
    await win.getByTestId('chroma-series').click();
    expect((await clips()).map(x => x.chroma?.spill)).toEqual([0.67, 0.67, undefined]);
    await store(win, 'undo');
    expect((await clips()).map(x => x.chroma?.spill)).toEqual([0.67, undefined, undefined]);
    await store(win, 'select', [b.id, c.id]);
    await win.getByTestId('chroma-blue').click();
    expect((await clips()).map(x => x.chroma?.color)).toEqual([key.color, '#0000ff', '#0000ff']);
    await store(win, 'undo');
    expect((await clips()).map(x => x.chroma?.color)).toEqual([key.color, undefined, undefined]);
    expect(errors).toEqual([]);
  } finally { await app.close(); }
});

test('переходы Kadro меняют параметры, сохраняют длительность и применяются ко всем стыкам одним действием', async () => {
  const { win, app, errors } = await launch();
  try {
    await importAt(win, [solidVideo('red3.mp4', 'red', 3), solidVideo('blue3.mp4', 'blue', 3), greenVideo()], 'main');
    const transitions = async () => ((await project(win)).tracks[0].clips as MediaClip[]).map(c => c.transitionOut);
    await store(win, 'select', [(await project(win)).tracks[0].clips[0].id]);
    await store(win, 'setLeftTab', 'transitions');
    await win.getByTestId('tr-gl:KadroFilm').click();
    await setSlider(win, 'tr-param-tilt', -0.75);
    expect((await transitions())[0]?.params?.tilt).toBeCloseTo(-0.75);
    await win.getByTestId('tr-gl:KadroGlass').click();
    await setSlider(win, 'tr-param-flutes', 8);
    const first = (await transitions())[0]!;
    expect(first.params).toEqual({ flutes: 8 });
    await win.getByTestId('tr-all').click();
    expect(await transitions()).toEqual([first, first, undefined]);
    await store(win, 'undo');
    expect(await transitions()).toEqual([first, undefined, undefined]);
    await win.getByTestId('tr-gl:KadroTrail').click();
    await win.getByTestId('tr-params').locator('input[type=color]').fill('#ff0088');
    expect((await transitions())[0]?.params?.trailColor).toEqual([1, 0, 136 / 255]);
    await win.getByTestId('tr-reset').click();
    const reset = (await transitions())[0]!;
    expect(reset.params).toBeUndefined();
    expect(reset.duration).toBe(first.duration);
    expect(errors).toEqual([]);
  } finally { await app.close(); }
});
