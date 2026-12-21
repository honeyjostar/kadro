import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launch, project, ROOT, state, store } from './kadro';
import type { MediaClip } from '../../src/shared/types';

test('приоритет, кадрирование и замена одного момента с отменой', async () => {
  const K = await launch();
  const { win } = K;
  try {
    const file = path.join(ROOT, 'resources/demo/reel-wide.mp4');
    await store(win, 'setAutoOpen', { files: [file], fresh: true });
    await win.getByTestId('auto-music-demo').click();
    await win.getByTestId('auto-len-15').click();
    await win.getByTestId('auto-peak').check();
    await win.getByTestId('auto-len-song').click();
    await expect(win.getByTestId('auto-peak')).toHaveCount(0);
    await win.getByTestId('auto-len-auto').click();
    await win.getByTestId('auto-focus-people').click();
    await expect(win.getByTestId('auto-focus-people')).toHaveAttribute('aria-pressed', 'true');
    await win.getByTestId('auto-follow').uncheck();
    await win.getByTestId('auto-build').click();
    await expect(win.getByTestId('auto-dialog')).toHaveCount(0, { timeout: 120_000 });
    expect(await state(win, '(s) => s.autoLast')).toMatchObject({ focus: 'people', followFaces: false, peak: false });
    const before = await project(win);
    const clips = before.tracks[0].clips as MediaClip[];
    const shot = clips.reduce((a, b) => a.out - a.in < b.out - b.in ? a : b);
    await store(win, 'select', [shot.id]);
    const take = win.getByTestId('auto-take').first();
    await expect(take).toBeVisible();
    await expect(take.locator('img')).toBeVisible();
    await take.click();
    const after = await project(win);
    const next = after.tracks[0].clips.find((c) => c.id === shot.id) as MediaClip;
    expect(next.in).not.toBe(shot.in);
    expect(next.out - next.in).toBeCloseTo(shot.out - shot.in, 6);
    expect(next.start).toBe(shot.start);
    expect(after.tracks[0].clips.filter((c) => c.id !== shot.id)).toEqual(clips.filter((c) => c.id !== shot.id));
    expect(after.tracks.slice(1)).toEqual(before.tracks.slice(1));
    await store(win, 'undo');
    expect((await project(win)).tracks).toEqual(before.tracks);
    await expect(take).toBeVisible();
    expect(K.errors).toEqual([]);
  } finally { await K.app.close(); }
});
