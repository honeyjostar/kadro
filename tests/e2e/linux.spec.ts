// Linux, AppImage: при запуске Kadro кладёт ярлык в меню приложений (~/.local/share/applications) и значок;
// переложили файл — ярлык обновляется.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launch } from './kadro';

test('AppImage: ярлык в меню и значок; новый путь к файлу — ярлык обновился', async () => {
  test.skip(process.platform !== 'linux', 'только Linux');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kadro-xdg-'));
  const entry = path.join(home, 'applications', 'kadro-appimage.desktop');
  const icon = path.join(home, 'icons', 'hicolor', '256x256', 'apps', 'kadro-appimage.png');
  const img1 = path.join(home, 'Мои программы', 'Kadro-x86_64.AppImage');
  let K = await launch({ env: { APPIMAGE: img1, XDG_DATA_HOME: home } });
  await expect.poll(() => fs.existsSync(entry), { timeout: 15_000 }).toBe(true);
  expect(fs.readFileSync(entry, 'utf8')).toContain(`Exec="${img1}" %F`);
  expect(fs.statSync(icon).size).toBeGreaterThan(1000);
  expect(K.errors).toEqual([]);
  await K.app.close();
  const img2 = path.join(home, 'Apps', 'Kadro-x86_64.AppImage');
  K = await launch({ env: { APPIMAGE: img2, XDG_DATA_HOME: home } });
  await expect.poll(() => fs.readFileSync(entry, 'utf8'), { timeout: 15_000 }).toContain(`Exec=${img2} %F`);
  await K.app.close();
});
