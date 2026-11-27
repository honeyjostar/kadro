// Простой режим — один путь (issue #4): видео → песня → «Смонтировать под бит» одной кнопкой → «Сохранить видео».
// И «Под бит» в режиме «Про» на длинном видео без склеек: открывает авто-ролик «вся песня» с этим видео и песней.
import { expect, test, type Page } from '@playwright/test';
import { beatMp3, colorsVideo, importAt, launch, project, store, waitAssetsReady, type Kadro } from './kadro';

let K: Kadro;
let win: Page;
test.describe.configure({ mode: 'serial' });
test.setTimeout(240_000);
test.beforeAll(async () => { K = await launch(); win = K.win; });
test.afterAll(async () => { await K?.app.close(); });
test.afterEach(async () => { expect(K.errors, K.errors.join('\n')).toEqual([]); });

const mainClips = async () => (await project(win)).tracks.find((t: any) => t.kind === 'main')!.clips;

test('простой режим: видео → песня → монтаж под бит → сохранить', async () => {
  await win.getByTestId('ui-mode').locator('[data-value=simple]').click();
  await expect(win.getByTestId('simple-flow')).toBeVisible();
  await expect(win.getByTestId('sf-make')).toBeDisabled();
  await importAt(win, [colorsVideo()], 'main', 0);
  await expect(win.getByTestId('sf-video')).toHaveClass(/done/);
  await importAt(win, [beatMp3()], 'auto', 0);
  await waitAssetsReady(win);
  await expect(win.getByTestId('sf-song')).toHaveClass(/done/);
  await expect(win.getByTestId('sf-make')).toContainText('Смонтировать под бит');
  await win.getByTestId('sf-aspect').selectOption('16:9');
  await win.getByTestId('sf-make').click();
  await expect(win.getByTestId('sf-edit')).toHaveClass(/done/, { timeout: 180_000 });
  await expect(win.getByTestId('sf-make')).toContainText('Другой вариант');
  const p = await project(win);
  expect(p.settings.width).toBeGreaterThan(p.settings.height);
  expect((await mainClips()).length).toBeGreaterThan(3);
  // песня — на дорожке звука, звук видео выключен
  expect(p.tracks.some((t: any) => t.kind === 'audio' && t.clips.length)).toBe(true);
  await win.getByTestId('sf-export').click();
  await expect(win.getByTestId('export-dialog')).toBeVisible();
  await win.keyboard.press('Escape');
  await win.getByTestId('ui-mode').locator('[data-value=pro]').click();
});

test('«Под бит» на видео одним куском — авто-ролик «вся песня» с этим видео и песней', async () => {
  await win.evaluate(() => (window as any).__kadro.actions.newProjectAction());
  const long = colorsVideo();
  await importAt(win, [long], 'main', 0);
  await importAt(win, [beatMp3()], 'auto', 0);
  await waitAssetsReady(win);
  // кусок «сырой» — длиннее RAW_CLIP: растягиваем короткий тестовый ролик замедлением
  await win.evaluate(() => {
    const s = (window as any).__kadro.useStore.getState();
    const c = s.project.tracks.find((t: any) => t.kind === 'main').clips[0];
    s.commit((p: any) => ({ ...p, tracks: p.tracks.map((t: any) => (t.kind === 'main' ? { ...t, clips: t.clips.map((x: any) => (x.id === c.id ? { ...x, speed: 0.1 } : x)) } : t)) }));
  });
  await win.getByTestId('tl-beats').click();
  await expect(win.getByTestId('auto-dialog')).toBeVisible({ timeout: 60_000 });
  await expect(win.getByTestId('auto-len-song')).toHaveClass(/active/);
  await expect(win.getByTestId('auto-file')).toHaveCount(1);
  await expect(win.getByTestId('auto-music-file')).toHaveClass(/active/);
  await win.getByTestId('auto-cancel').click();
});
