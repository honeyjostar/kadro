// From the repo root: node scripts/check-site-optics.mjs (Chrome or Playwright Chromium).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';

const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1664, height: 970 }, reducedMotion: 'reduce' });
  await page.route(/^https?:/, route => route.abort());
  await page.goto(new URL('../site/index.html', import.meta.url).href);
  await page.waitForSelector('.prime.ready', { timeout: 10000 });
  const result = await page.locator('.optic-stage canvas').evaluate(async canvas => {
    const gl = canvas.getContext('webgl');
    const draw = gl.drawElements.bind(gl);
    let frame;
    let peak = 0, lit = 0, frames = 0;
    gl.drawElements = (...args) => {
      if (!frame || !gl.isEnabled(gl.BLEND)) return draw(...args);
      // Keep the object's depth for occlusion, but measure only the light drawn over it.
      gl.clear(gl.COLOR_BUFFER_BIT);
      draw(...args);
      const { width, height } = canvas;
      const pixels = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let opaque = 0;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 240) opaque++;
      peak = Math.max(peak, opaque / (width * height));
      if (opaque > 0) lit++;
      frames++;
      frame();
      frame = null;
    };
    for (const model of ['logo', 'lens']) {
      // Two almost identical views originally switched the first flare to an opaque square.
      for (const yaw of [-0.0756, -0.0752, -0.0748, ...Array.from({ length: 24 }, (_, i) => i * Math.PI / 12)]) {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('Missing flare pass at ' + location.hash)), 3000);
          frame = () => { clearTimeout(timer); resolve(); };
          location.hash = '#art=' + model + ',1,2,223,110,160,' + yaw + ',0.1641,0.1,-0.215,0,0';
        });
      }
    }
    return { frames, lit, peak, error: gl.getError() };
  });
  assert.equal(result.error, 0);
  assert.equal(result.frames, 54);
  assert(result.lit > 0, 'No visible highlights');
  // Normal bright cores cover <0.1% of the image. A single square covers roughly 4%.
  assert(result.peak < 0.008, 'Opaque flare area ' + result.peak);
  console.log('Kadro optics OK', result);
} finally {
  await browser.close();
}
