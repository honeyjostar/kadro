import { expect, test } from '@playwright/test';
import { launch, store } from './kadro';

for (const lang of ['ru', 'en'] as const) {
  test(`Главный экран — как отличить оригинальный Kadro (${lang})`, async () => {
    const { app, win, errors } = await launch({ env: { KADRO_LANG: lang, KADRO_SKIP_HOME: '', KADRO_NO_OPEN: '1' } });
    try {
      const en = lang === 'en';
      const home = win.getByTestId('home');
      const banner = home.getByTestId('home-original');
      const toggle = banner.getByTestId('home-original-toggle');
      const details = banner.getByTestId('home-original-details');
      const github = banner.getByTestId('home-original-github');
      await expect(win.locator('html')).toHaveAttribute('lang', lang);
      await expect(banner).toBeVisible();
      await expect(banner.locator('svg.logo-mark')).toHaveAttribute('aria-hidden', 'true');
      await expect(banner).toContainText(en ? 'The original Kadro' : 'Оригинальный Kadro', { useInnerText: true });
      await expect(banner).toContainText('honeyjostar/kadro', { useInnerText: true });
      await expect(toggle).toHaveRole('button');
      await expect(toggle).toHaveAccessibleName(en ? 'How to tell' : 'Как отличить');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(details).toHaveAttribute('id', /\S+/);
      await expect(toggle).toHaveAttribute('aria-controls', (await details.getAttribute('id'))!);
      await expect(details).toBeHidden();

      // Доступ с клавиатуры. Проверяем соответствие каждой даты своему репозиторию.
      await toggle.press('Enter');
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(details).toBeVisible();
      const rows = details.getByRole('listitem');
      await expect(rows).toHaveCount(2);
      await expect(rows.first().locator('time[datetime="2026-10-19"]')).toHaveText('19.10.2026');
      await expect(rows.first()).toContainText('honeyjostar/kadro');
      await expect(rows.last().locator('time[datetime="2026-10-22"]')).toHaveText('22.10.2026');
      await expect(rows.last()).toContainText(en ? /another repository/i : /другой репозиторий/i);
      if (en) await expect(banner).not.toContainText(/[А-Яа-яЁё]/);

      // Сверяем адрес без запуска внешнего браузера.
      await expect(github).toBeVisible();
      await expect(github).toHaveAccessibleName(en ? 'Open GitHub' : 'Открыть GitHub');
      await expect(github).toHaveAttribute('title', 'https://github.com/honeyjostar/kadro');
      await toggle.press('Space');
      await expect(toggle).toBeFocused();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(details).toBeHidden();

      await toggle.click();
      await expect(details).toBeVisible();
      await store(win, 'setHome', false);
      await expect(home).toHaveCount(0);
      await store(win, 'setHome', true);
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(details).toBeHidden();
      await expect(home.getByTestId('home-new-16-9')).toBeEnabled();
      expect(errors).toEqual([]);
    } finally { await app.close(); }
  });
}
