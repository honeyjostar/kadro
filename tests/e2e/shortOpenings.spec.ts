import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import type { MediaClip, Project } from '../../src/shared/types';
import { ff, launch, media } from './kadro';

// Два сюжета с известными границами. Подменяем только распознавание, чтобы
// проверить монтаж с точностью до слова без скачивания моделей и зависимости от их версии.
test('три начала — свой вход, единый финал, просмотр и сохранение двух шортсов', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kadro-openings-'));
  const video = media('short-openings.mp4', (f) => ff([
    '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=15:d=65', '-f', 'lavfi', '-i', 'anoisesrc=d=65:a=0.01:c=pink',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', f,
  ]));
  const K = await launch({ env: { KADRO_TEST_PICK: video, KADRO_TEST_SHORTS: dir, KADRO_SKIP_HOME: '' } });
  try {
    await K.app.evaluate(({ ipcMain }) => {
      const cues = [
        ['Почему пропал звук на записи?', 'Настройки сбились вчера ночью.', 'Микрофон был включён всю ночь.', 'Посмотрим на панель управления.',
          'Решение заняло всего 5 минут.', 'Открой папку с проектами.', 'Развязка оказалась совершенно неожиданной!'],
        ['Как запомнить длинный текст?', 'Многие учат каждое слово.', 'Актёры используют другую технику.', 'Можно разделить речь на роли.',
          'Первая роль досталась другу.', 'Каждый придумал свои реплики.', 'Развязка покорила весь театр!'],
      ].flatMap((lines, n) => lines.map((text, i) => {
        const start = 36 * n + 4 * i;
        const words = text.split(' ').map((word, j) => ({ text: word, start: start + j * 0.4, end: start + j * 0.4 + 0.36 }));
        return { text, start, end: words[words.length - 1].end, words };
      }));
      ipcMain.removeHandler('ai:models');
      ipcMain.handle('ai:models', () => [{ id: 'ru', ready: true }]);
      ipcMain.removeHandler('ai:run');
      ipcMain.handle('ai:run', (_, job) => {
        if (job.kind !== 'captions') throw new Error(job.kind);
        return { ok: true, output: { kind: 'captions', cues } };
      });
    });
    const win = K.win;
    await win.getByTestId('home-shorts').click();
    await win.getByTestId('shorts-pick').click();
    await expect(win.getByTestId('shorts-src')).toContainText('short-openings.mp4');
    await win.getByTestId('shorts-len-short').click();
    await win.getByTestId('shorts-reframe').click();
    await win.getByTestId('shorts-topic').fill('развязка');
    await win.getByTestId('shorts-find').click();
    await win.getByTestId('shorts-goal-qa').click();
    const items = win.getByTestId('shorts-item');
    await expect(items).toHaveCount(2);
    const first = items.filter({ hasText: 'Почему пропал звук' });
    await first.getByTestId('shorts-compare').click();
    const editor = win.getByTestId('shorts-openings');
    await expect(editor).toBeVisible();
    await expect(editor.getByTestId('shorts-opening-C')).toBeEnabled();
    await editor.getByTestId('shorts-opening-B').click();
    await editor.getByTestId('shorts-reveal').selectOption({ value: '24' });
    await expect(editor.getByTestId('shorts-opening-B')).toHaveAttribute('aria-pressed', 'true');
    const chosen = (await editor.getByTestId('shorts-opening-B').locator('.opening-summary span').textContent())!;
    await editor.getByTestId('recut-play').click();
    await expect.poll(async () => Number(await editor.getByTestId('recut-scrub').inputValue())).toBeGreaterThan(0.1);
    await editor.getByTestId('recut-play').click();
    await editor.getByTestId('shorts-full').click();
    expect(Number(await editor.getByTestId('recut-scrub').getAttribute('max'))).toBeGreaterThan(5);
    await editor.getByTestId('shorts-opening-apply').click();
    const changed = items.filter({ hasText: chosen });
    await expect(changed.getByTestId('shorts-compare')).toHaveText('Начало B');
    await expect(items.filter({ hasText: 'Как запомнить' }).getByTestId('shorts-compare')).toHaveText('Три начала');
    await win.getByTestId('shorts-goal-auto').click();
    await win.getByTestId('shorts-goal-qa').click();
    await changed.getByTestId('shorts-compare').click();
    await expect(editor.getByTestId('shorts-reveal')).toHaveValue('24');
    await win.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
    await win.getByTestId('shorts-make').click();
    await expect(win.getByTestId('shorts-done')).toBeVisible();
    const folder = path.join(dir, 'short-openings');
    const files = fs.readdirSync(folder).filter((f) => f.endsWith('.kadro')).sort();
    expect(files).toHaveLength(2);
    const saved: Project = JSON.parse(fs.readFileSync(path.join(folder, files[0]), 'utf8'));
    const clips = saved.tracks.find((t) => t.kind === 'main')!.clips as MediaClip[];
    // Монтаж привязывает границы фраз к кадровой сетке проекта.
    const frame = 1 / saved.settings.fps;
    expect(Math.abs(clips[0].in - (chosen.startsWith('Микрофон') ? 7.75 : 3.75))).toBeLessThan(frame);
    expect(Math.abs(clips.at(-1)!.out - 25.81)).toBeLessThan(frame);
    const title = saved.tracks.flatMap((t) => t.clips).find((c) => c.type === 'text' && c.role !== 'caption');
    expect(title?.type === 'text' && title.text).toBe(chosen.toUpperCase());
  } finally { await K.app.close(); }
});
