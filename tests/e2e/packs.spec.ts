// Платный пак в Мастерской: карточка с ценой и составом, «Купить», ввод кода покупки. Неверный код и опечатка —
// понятные сообщения; верный — пак расшифровывается, переходы и эффекты сразу в «Плагинах», карточка «Куплено»
// (и после перезапуска окна каталога).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import { newPackKey, sealPack } from '../../src/main/packCrypto';
import { keyToCode, type PackEntry } from '../../src/shared/packs';
import { launch, store } from './kadro';

const ROOT = path.join(__dirname, '..', '..');
const cat = fs.mkdtempSync(path.join(os.tmpdir(), 'kadro-packs-'));
fs.mkdirSync(path.join(cat, 'packs'));
const key = newPackKey();
const wipe = fs.readFileSync(path.join(ROOT, 'community-plugins/transitions/diamonds.glsl'), 'utf8').replace('// Name: Ромбы', '// Name: Тайная шторка');
const glow = fs.readFileSync(path.join(ROOT, 'community-plugins/effects/halftone.glsl'), 'utf8').replace('// Name: Полутон', '// Name: Тайный полутон');
const sealed = sealPack({ id: 'test', items: [{ kind: 'transition', file: 'secret-wipe.glsl', src: wipe }, { kind: 'effect', file: 'secret-tone.glsl', src: glow }] }, key);
fs.writeFileSync(path.join(cat, 'packs', 'test.kpack'), sealed);
const entry: PackEntry = {
  id: 'test', name: 'Тестовый пак', description: 'Два тайных плагина', price: '99 ₽', buy: 'https://t.me/kadroOffical', file: 'packs/test.kpack',
  sha256: createHash('sha256').update(Buffer.from(sealed)).digest('hex'), size: Buffer.byteLength(sealed),
  items: [{ kind: 'transition', name: 'Тайная шторка' }, { kind: 'effect', name: 'Тайный полутон' }],
};
fs.writeFileSync(path.join(cat, 'index.json'), JSON.stringify({ version: 1, plugins: [], packs: [entry, { ...entry, id: '../bad' }] }));

test('пак: «Купить», неверный код, опечатка, верный код — плагины в «Плагинах», «Куплено»', async () => {
  test.setTimeout(120_000);
  const K = await launch({ env: { KADRO_PLUGINS_URL: pathToFileURL(path.join(cat, 'index.json')).href, KADRO_NO_OPEN: '1' } });
  const win = K.win;
  const open = async () => {
    await store(win, 'setSettingsOpen', true);
    await win.getByTestId('plugins-catalog').click();
    await expect(win.getByTestId('plugin-catalog')).toBeVisible();
    await expect(win.getByTestId('catalog-loading')).toHaveCount(0, { timeout: 20_000 });
  };
  await open();
  const card = win.getByTestId('pack-test');
  await expect(win.locator('.pack-card')).toHaveCount(1); // запись с плохим id не показана
  await expect(card).toContainText('Тестовый пак');
  await expect(card).toContainText('Тайная шторка');
  await expect(card.getByTestId('pack-buy')).toHaveText('Купить за 99 ₽');

  const code = keyToCode(key);
  const tryCode = async (c: string) => { await card.getByTestId('pack-code').fill(c); await card.getByTestId('pack-activate').click(); };
  await tryCode(keyToCode(newPackKey()));
  await expect(win.locator('.toast').filter({ hasText: 'Код не подходит ни к одному паку' })).toBeVisible();
  await tryCode(code.slice(0, -2) + (code.at(-2) === 'A' ? 'B' : 'A') + code.at(-1));
  await expect(win.locator('.toast').filter({ hasText: 'В коде опечатка' })).toBeVisible();
  await tryCode('привет');
  await expect(win.locator('.toast').filter({ hasText: 'Это не код пака' })).toBeVisible();

  await tryCode(code.toLowerCase());
  await expect(win.locator('.toast').filter({ hasText: 'Пак «Тестовый пак» открыт: 2 шт.' })).toBeVisible();
  await expect(card.getByTestId('pack-owned')).toBeVisible();
  const glDef = (id: string) => win.evaluate((i) => (window as any).__kadro.gl.glDef(i)?.name ?? null, id);
  await expect.poll(() => glDef('plug:t/secret-wipe'), { timeout: 10_000 }).toBe('Тайная шторка');
  await expect.poll(() => glDef('plug:e/secret-tone'), { timeout: 10_000 }).toBe('Тайный полутон');
  expect(Object.keys(JSON.parse(fs.readFileSync(path.join(K.data, 'packs.json'), 'utf8')))).toEqual(['test']);

  // окно каталога заново — пак помнится купленным
  await win.keyboard.press('Escape');
  await open();
  await expect(win.getByTestId('pack-test').getByTestId('pack-owned')).toBeVisible();
  expect(K.errors).toEqual([]);
  await K.app.close();
});
