import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launch, store } from './kadro';

test('Профиль монтажа обновляется при повторной проверке ПК и сохраняет ручные настройки', async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kadro-perf-'));
  const hw = path.join(data, 'hardware.json');
  fs.writeFileSync(hw, JSON.stringify({
    cpu: 'Desktop', threads: 16, ramGb: 32, gpus: [{ name: 'RTX', vendor: 'nvidia', vramGb: 8 }],
  }));
  const { win, app } = await launch({ data, env: { KADRO_TEST_HW: hw } });
  try {
    await store(win, 'setSettingsOpen', true);
    const mode = win.getByTestId('perf-mode');
    const info = win.getByTestId('perf-state');
    const limits = win.getByTestId('perf-limits');
    const copies = win.getByTestId('light-copy');
    await expect(info).toContainText('Сейчас включён профиль «Максимум»');
    await expect(limits).toContainText('1080p');
    await mode.locator('[data-value=balanced]').click();
    await expect(limits).toContainText('900p');
    fs.writeFileSync(hw, JSON.stringify({ cpu: 'Office', threads: 4, ramGb: 8, gpus: [] }));
    await win.getByTestId('hw-recheck').click();
    await expect(info).toContainText('Выбор Kadro — «Экономия»');
    await expect(info).toContainText('Сейчас включён профиль «Баланс»');
    await mode.locator('[data-value=auto]').click();
    await expect(limits).toContainText('720p · до 30 к/с');
    await expect(win.locator('html')).toHaveClass(/low-end/);
    await store(win, 'setPreviewQuality', 'high');
    await expect(limits).toContainText('1080p · до 30 к/с');
    await copies.locator('[data-value=off]').click();
    await expect(copies.locator('[data-value=off]')).toHaveClass(/active/);
    await store(win, 'setSettingsOpen', false);
    await expect(mode).toHaveCount(0);
    await store(win, 'setSettingsOpen', true);
    await expect(copies.locator('[data-value=off]')).toHaveClass(/active/);
    await expect(mode.locator('[data-value=auto]')).toHaveClass(/active/);
  } finally { await app.close(); }
});
