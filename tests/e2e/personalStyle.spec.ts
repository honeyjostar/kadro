import { expect, test } from '@playwright/test';
import { grayImage, importAt, launch, patternImage, project, state, store } from './kadro';
import type { MediaClip } from '../../src/shared/types';

test('Мой стиль — запомнить, применить на других кадрах, отменить и забыть', async () => {
  const K = await launch();
  const { win } = K;
  try {
    const open = async () => {
      await store(win, 'setAutoOpen', { files: [patternImage()], fresh: false, music: null });
      await win.getByTestId('auto-style-personal').click();
    };
    await open();
    await expect(win.getByTestId('personal-learn')).toHaveCount(0);
    await expect(win.getByTestId('auto-build')).toBeDisabled();
    await win.getByTestId('auto-cancel').click();

    await importAt(win, [grayImage(), patternImage()], 'main');
    await win.evaluate(() => {
      const k = (window as any).__kadro;
      k.useStore.getState().commit((p: any) => {
        const q = structuredClone(p);
        const shots = q.tracks[0].clips;
        for (const c of shots) c.color = { ...c.color, preset: 'warm', presetAmount: 0.62, contrast: 1.15 };
        return k.timeline.setTransition(q, shots[0].id, { type: 'fade', duration: 0.4 });
      });
    });
    const before = (await project(win)).tracks;
    await open();
    await win.getByTestId('personal-learn').click();
    await expect(win.getByTestId('personal-summary')).toContainText('Тёплый');
    await expect(win.getByTestId('personal-learn')).toBeDisabled();
    await win.getByTestId('auto-cancel').click();
    expect((await project(win)).tracks).toEqual(before);

    await open();
    await expect(win.getByTestId('personal-summary')).toContainText('Растворение');
    await win.getByTestId('auto-len-15').click();
    await win.getByTestId('auto-build').click();
    await expect(win.getByTestId('auto-dialog')).toHaveCount(0);
    const shots = (await project(win)).tracks[0].clips as MediaClip[];
    expect(shots.length).toBeGreaterThan(2);
    expect(shots[0].color).toMatchObject({ preset: 'warm', presetAmount: 0.62, contrast: 1.15 });
    expect(shots[0].transitionOut).toEqual({ type: 'fade', duration: 0.4 });
    expect(await state(win, '(s) => !!s.autoLast.personal')).toBe(true);
    await store(win, 'undo');
    expect((await project(win)).tracks).toEqual(before);

    await open();
    await win.getByTestId('personal-reset').click();
    await expect(win.getByTestId('personal-summary')).toBeVisible();
    await win.getByTestId('personal-confirm').click();
    await expect(win.getByTestId('personal-summary')).toHaveCount(0);
    await expect(win.getByTestId('auto-build')).toBeDisabled();
    expect(await state(win, '(s) => !!s.autoLast?.personal')).toBe(false);
    await win.getByTestId('auto-style-clean').click();
    await expect(win.getByTestId('auto-build')).toBeEnabled();
    await win.getByTestId('auto-cancel').click();
    expect(K.errors).toEqual([]);
  } finally { await K.app.close(); }
});
