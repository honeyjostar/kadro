// Обложки GitHub, примеры фильтров и кнопки загрузок. Из корня проекта: node scripts/make-banner.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const target = fileURLToPath(new URL('../docs/brand/', import.meta.url));
const exe = [process.env.CHROMIUM, '/opt/pw-browsers/chromium',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', chromium.executablePath(),
].find(p => p && fs.existsSync(p));
const browser = await chromium.launch({ executablePath: exe });
try {
  for (const lang of ['ru', 'en', 'social']) {
    const social = lang === 'social';
    const page = await browser.newPage({ viewport: { width: 1280, height: 1180 }, deviceScaleFactor: social ? 0.9375 : 1 });
    const suffix = lang === 'en' ? '.en' : '';
    await page.goto(new URL('banner.html?' + (social ? 'social' : 'lang=' + lang), import.meta.url).href);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map(img => img.decode()));
    });
    const save = async (selector, file) => {
      await page.locator(selector).screenshot({ path: path.join(target, file), omitBackground: true });
      console.log(file);
    };
    await save('main', social ? 'social-preview.png' : 'banner' + suffix + '.png');
    if (!social) await save('#styles', 'styles' + suffix + '.png');
    if (lang === 'ru') await save('#shorts', 'shorts.png');
    if (lang === 'ru') for (const id of ['windows', 'portable', 'linux']) await save('#' + id, id + '.png');
    await page.close();
  }
} finally {
  await browser.close();
}
