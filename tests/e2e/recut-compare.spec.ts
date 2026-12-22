import path from 'node:path';
import { expect, test } from '@playwright/test';
import { act, launch, project, ROOT, state } from './kadro';

test('до и после: граница, переходы по ленте замен и отмена без изменений проекта', async () => {
  test.setTimeout(180_000);
  const { app, win, errors } = await launch();
  try {
    const demo = path.join(ROOT, 'resources', 'demo');
    const summary = await act(win, 'buildAutoEdit', {
      files: [path.join(demo, 'reel-wide.mp4')], music: path.join(demo, 'beat.m4a'),
      style: 'energy', aspect: '9:16', length: 'auto', title: '', videoSound: 'off', focus: 'people',
    }, { fresh: true, seed: 39 });
    expect(summary).toBeTruthy();
    const tracks = (await project(win)).tracks;
    const editor = () => state(win, '(s) => [s.past.length, s.future.length, s.playhead, s.playing]');
    const before = await editor();
    const ui = (name: string) => win.getByTestId('recut-' + name);
    await ui('open').click();
    await ui('build').click();
    await expect(ui('version').first()).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 });
    await expect(ui('strip')).toBeVisible();
    const segments = ui('strip').locator('[data-testid="recut-segment"][data-changed="true"]');
    await expect(segments.nth(1)).toBeVisible();
    await segments.first().click();
    const time = async () => Number(await ui('scrub').inputValue());
    const first = await time();
    await ui('compare').click();
    await expect(ui('compare')).toHaveAttribute('aria-pressed', 'true');
    const divider = ui('divider');
    await expect(divider).toHaveAttribute('role', 'slider');
    await expect(divider).toHaveAttribute('aria-valuenow', '50');

    // В скрытом окне загрузка и первая отрисовка двух видео могут занять несколько кадров.
    // Проверяем содержимое холстов, а не только наличие элементов.
    await expect.poll(() => win.evaluate(() => {
      const sample = (name: string) => {
        const c = document.querySelector<HTMLCanvasElement>('[data-testid="recut-' + name + '"]');
        if (!c?.width || !c.height) return [];
        const rgba = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
        const rgb: number[] = [];
        for (let i = 0; i < rgba.length; i += 4 * 211) rgb.push(rgba[i], rgba[i + 1], rgba[i + 2]);
        return rgb;
      };
      const a = sample('before'), b = sample('after');
      return a.some((x) => x > 24) && b.some((x) => x > 24) && a.some((x, i) => x !== b[i]);
    }), { timeout: 25_000 }).toBe(true);

    const position = async () => Number(await divider.getAttribute('aria-valuenow'));
    await divider.press('ArrowRight');
    await expect.poll(position).toBeGreaterThan(50);
    await divider.dblclick();
    await expect(divider).toHaveAttribute('aria-valuenow', '50');
    const box = (await ui('before').boundingBox())!;
    expect(box.width / box.height).toBeCloseTo(9 / 16, 2);
    const mid = box.y + box.height / 2;
    await win.mouse.move(box.x + box.width / 2, mid);
    await win.mouse.down();
    await win.mouse.move(box.x + box.width * 0.75, mid, { steps: 4 });
    await win.mouse.up();
    await expect.poll(position).toBeGreaterThan(70);
    await expect(ui('play')).toHaveAttribute('aria-pressed', 'false');
    await divider.press('Home');
    await expect.poll(position).toBe(Number(await divider.getAttribute('aria-valuemin') ?? 0));
    await divider.press('End');
    await expect.poll(position).toBe(Number(await divider.getAttribute('aria-valuemax') ?? 100));
    await win.keyboard.press('0');
    await expect(divider).toBeHidden();
    await win.keyboard.press('1');
    await expect(divider).toBeVisible();
    expect(await time()).toBe(first);
    await ui('next').click();
    await expect.poll(time).toBeGreaterThan(first);
    const second = await time();
    await ui('prev').click();
    await expect.poll(time).toBeLessThan(second);
    await divider.press('Enter');
    await expect(divider).toHaveAttribute('aria-valuenow', '50');
    await win.keyboard.press('Space');
    await expect.poll(time, { timeout: 10_000 }).toBeGreaterThan(first);
    await win.keyboard.press('Space');
    await expect(ui('play')).toHaveAttribute('aria-pressed', 'false');
    const paused = await time();
    await ui('compare').click();
    await expect(ui('before')).toHaveCount(0);
    expect(await time()).toBe(paused);

    await ui('cancel').click();
    await expect(ui('dialog')).toHaveCount(0);
    expect((await project(win)).tracks).toEqual(tracks);
    expect(await editor()).toEqual(before);
    expect(errors).toEqual([]);
  } finally { await app.close(); }
});
