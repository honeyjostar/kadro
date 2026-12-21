import path from 'node:path';
import { expect, test } from '@playwright/test';
import type { MediaClip } from '../../src/shared/types';
import { act, launch, project, ROOT, state } from './kadro';

test('режиссёрская правка: закрепить, сравнить версии, применить и отменить весь участок', async () => {
  test.setTimeout(180_000);
  const K = await launch();
  const { win } = K;
  try {
    const demo = path.join(ROOT, 'resources', 'demo');
    const summary = await act(win, 'buildAutoEdit', {
      files: [path.join(demo, 'reel-wide.mp4')], music: path.join(demo, 'beat.m4a'),
      style: 'energy', aspect: '9:16', length: 'auto', title: 'Проба', videoSound: 'off', focus: 'people',
    }, { fresh: true, seed: 39 });
    expect(summary).toBeTruthy();
    const clips = (await project(win)).tracks[0].clips as MediaClip[];
    expect(clips.length).toBeGreaterThanOrEqual(3);
    const clip = (i: number) => win.locator(`[data-clip="${clips[i].id}"]`);
    const dialog = win.getByTestId('recut-dialog');
    const shot = win.getByTestId('recut-shot');
    const pin = win.getByTestId('recut-pin');
    const historySize = () => state<number>(win, '(s) => s.past.length');
    await clip(0).click({ button: 'right' });
    await win.getByTestId('recut-pin-menu').click();
    await expect(clip(0).getByTestId('recut-pin-badge')).toBeVisible();
    const before = await project(win);
    const count = await historySize();
    expect(before.tracks[0].clips[0]).toEqual({ ...clips[0], recutPinned: true });
    expect(before.tracks.some((t) => t.kind === 'audio' && t.clips.length)).toBe(true);

    await clip(1).click({ button: 'right' });
    await win.getByTestId('recut-open-menu').click();
    await expect(dialog).toBeVisible();
    await expect(shot.first()).toBeDisabled();
    await expect(shot.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(shot.nth(2)).toHaveAttribute('aria-pressed', 'false');
    await win.getByTestId('recut-all').click();
    await expect(shot.nth(2)).toHaveAttribute('aria-pressed', 'true');
    await win.getByTestId('recut-build').click();

    const variants = win.getByTestId('recut-version');
    const apply = win.getByTestId('recut-apply');
    const cursor = win.getByTestId('recut-scrub');
    await expect(variants.first()).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 });
    const at = await cursor.inputValue();
    await variants.nth(1).click();
    await expect(variants.nth(1)).toHaveAttribute('aria-pressed', 'true');
    expect(await cursor.inputValue()).toBe(at);
    await win.getByTestId('recut-original').click();
    await expect(apply).toBeDisabled();
    expect(await cursor.inputValue()).toBe(at);
    await variants.first().click();
    const play = win.getByTestId('recut-play');
    await play.click();
    await expect(play).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => cursor.inputValue()).not.toBe(at);
    await win.keyboard.press('Space');
    await expect(play).toHaveAttribute('aria-pressed', 'false');
    // У сравнения отдельный плеер. Фоновые миниатюры могут изменить assets, монтаж остаётся прежним.
    expect(await state(win, '(s) => [s.playing, s.playhead]')).toEqual([false, 0]);
    expect((await project(win)).tracks).toEqual(before.tracks);
    expect(await historySize()).toBe(count);

    await apply.click();
    await expect(dialog).toHaveCount(0);
    const after = await project(win);
    const next = after.tracks[0].clips as MediaClip[];
    expect(next[0]).toEqual(before.tracks[0].clips[0]);
    expect(next.some((c, i) => c.in !== clips[i].in)).toBe(true);
    expect(next.map((c) => c.id)).toEqual(clips.map((c) => c.id));
    next.forEach((c, i) => {
      expect(c.start).toBe(clips[i].start);
      expect(c.out - c.in).toBeCloseTo(clips[i].out - clips[i].in, 6);
      expect(c.speed).toBe(clips[i].speed);
      expect(c.transitionOut).toEqual(clips[i].transitionOut);
    });
    expect(after.tracks.slice(1)).toEqual(before.tracks.slice(1));
    expect(await historySize()).toBe(count + 1);
    await win.keyboard.press('Control+z');
    await expect.poll(async () => (await project(win)).tracks).toEqual(before.tracks);

    await win.getByTestId('recut-open').click();
    await pin.first().click();
    await expect(pin.first()).toHaveAttribute('aria-pressed', 'false');
    await win.getByTestId('recut-cancel').click();
    await expect(dialog).toHaveCount(0);
    expect((await project(win)).tracks).toEqual(before.tracks);
    expect(await historySize()).toBe(count);
    expect(K.errors).toEqual([]);
  } finally { await K.app.close(); }
});
