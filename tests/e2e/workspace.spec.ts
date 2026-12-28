import { expect, test } from '@playwright/test';
import { launch, project, setSlider } from './kadro';

test('рабочее место сохраняет панели, разделы и палитру независимо от проекта', async () => {
  const K = await launch();
  const ui = (id: string) => K.win.getByTestId(id);
  try {
    const before = await project(K.win);
    await ui('topbar-settings').click();
    await ui('settings-jump').selectOption('ws-settings');
    await expect(ui('ws-preset-sound')).toBeInViewport();
    await ui('ws-preset-sound').click();
    await ui('ws-panels').click();
    await setSlider(K.win, 'ws-left', 388);
    await ui('ws-sections').click();
    await ui('ws-icons').click();
    await ui('ws-hide-audio').click();
    await ui('ws-up-captions').click();
    await ui('ws-colors').click();
    await ui('ws-color-audio').fill('#624f88');
    await ui('ws-name').fill('Подкаст');
    await ui('ws-save').click();
    await expect(ui('ws-profile-0')).toHaveText('Подкаст');
    await ui('ws-color-reset').click();
    await ui('ws-preset-classic').click();
    await K.win.keyboard.press('Escape');
    await expect(ui('tab-audio')).toBeVisible();
    await expect(ui('ws-handle-left')).toHaveAttribute('aria-valuenow', '300');

    await ui('ws-switch').click();
    await ui('ws-quick-0').click();
    await expect(ui('ws-handle-left')).toHaveAttribute('aria-valuenow', '388');
    await expect(ui('workspace')).toHaveClass(/ws-icons/);
    await expect(ui('tab-audio')).toHaveCount(0);
    await expect(ui('tab-gifs')).toHaveCount(0);
    await expect(K.win.locator('.rail button').first()).toHaveAttribute('data-testid', 'tab-captions');
    expect(await ui('workspace').evaluate(el => getComputedStyle(el).getPropertyValue('--audio').trim())).toBe('#624f88');

    await ui('ws-handle-left').press('ArrowRight');
    await expect(ui('ws-handle-left')).toHaveAttribute('aria-valuenow', '396');
    await ui('ws-handle-left').dblclick();
    await expect(ui('ws-handle-left')).toHaveAttribute('aria-valuenow', '300');
    expect(await project(K.win)).toEqual(before);

    await K.win.reload();
    await ui('topbar-settings').click();
    await expect(ui('ws-profile-0')).toHaveText('Подкаст');
    await ui('ws-delete-0').click();
    await ui('ws-confirm-0').click();
    await expect(ui('ws-switch')).toHaveCount(0);
    expect(K.errors).toEqual([]);
  } finally { await K.app.close(); }
});
