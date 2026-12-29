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
  // Inspect the true side profile without glints. Count solid spans across
  // the centre (through Play) and the two rails at their native heights.
  for (const yaw of [-Math.PI / 2, Math.PI / 2]) for (const spread of [0, .5, 1]) {
    const spans = await page.locator('.optic-stage canvas').evaluate((canvas, [yaw, spread]) => {
      const gl = canvas.getContext('webgl'), draw = gl.drawElements;
      const { width, height } = canvas;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Missing side view')), 4000);
        gl.drawElements = function (...args) {
          draw.apply(this, args);
          if (document.getElementById('glint').value !== '0') return;
          gl.drawElements = draw;
          clearTimeout(timer);
          const pixels = new Uint8Array(width * height * 4);
          gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          const rows = new Uint16Array(height);
          let top = 0, bottom = height;
          for (let y = 0; y < height; y++) {
            let solid = false;
            for (let x = 0; x < width; x++) {
              const next = pixels[(y * width + x) * 4 + 3] >= 128;
              if (next && !solid) rows[y]++;
              solid = next;
            }
            if (rows[y]) { top = y; bottom = Math.min(bottom, y); }
          }
          resolve([.2, .5, .8].map(t => rows[Math.round(bottom + (top - bottom) * t)]));
        };
        location.hash = '#art=logo,1,1,132,100,0,' + yaw + ',0,' + spread + ',0,0,0';
      });
    }, [yaw, spread]);
    assert.deepEqual(spans, spread ? [4, 5, 4] : [1, 1, 1], 'Layers and rails at ' + spread);
  }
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
