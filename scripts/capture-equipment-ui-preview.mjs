import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const server = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], { stdio: 'inherit' });
let browser;
try {
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch('http://127.0.0.1:4173/equipment-ui-lab.html');
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.ok(ready, 'Vite preview server did not become ready');
  await mkdir('artifacts/equipment-ui-preview', { recursive: true });
  browser = await chromium.launch({ headless: true });

  for (const target of [
    { name: 'desktop', viewport: { width: 1440, height: 1200 }, scale: 1 },
    { name: 'mobile', viewport: { width: 390, height: 844 }, scale: 2 },
  ]) {
    const page = await browser.newPage({ viewport: target.viewport, deviceScaleFactor: target.scale });
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto('http://127.0.0.1:4173/equipment-ui-lab.html', { waitUntil: 'networkidle' });
    await page.waitForSelector('#equipment-ui-root canvas', { timeout: 15000 });
    await page.waitForTimeout(500);
    const result = await page.evaluate(() => {
      const host = document.querySelector('#equipment-ui-root');
      const canvas = host?.querySelector('canvas');
      const hostRect = host?.getBoundingClientRect();
      const canvasRect = canvas?.getBoundingClientRect();
      return {
        canvas: Boolean(canvas),
        fallback: host?.textContent?.includes('素材載入失敗') ?? false,
        viewportWidth: window.innerWidth,
        hostWidth: hostRect?.width ?? 0,
        hostHeight: hostRect?.height ?? 0,
        canvasWidth: canvasRect?.width ?? 0,
        canvasHeight: canvasRect?.height ?? 0,
        canvasRight: canvasRect?.right ?? 0,
        documentScrollWidth: document.documentElement.scrollWidth,
        designAspectRatio: canvasRect ? canvasRect.width / canvasRect.height : 0,
        designScaleX: Number(canvas?.dataset.designScaleX ?? 0),
        designScaleY: Number(canvas?.dataset.designScaleY ?? 0),
        designWidth: Number(canvas?.dataset.designWidth ?? 0),
        designHeight: Number(canvas?.dataset.designHeight ?? 0),
        layoutAudit: JSON.parse(host?.dataset.layoutAudit ?? 'null'),
      };
    });
    assert.ok(result.canvas, `${target.name}: PixiJS canvas did not mount`);
    assert.equal(result.fallback, false, `${target.name}: fallback error rendered`);
    assert.ok(result.canvasWidth > 0 && result.canvasWidth <= target.viewport.width,
      `${target.name}: canvas exceeds viewport width (${result.canvasWidth}px)`);
    assert.ok(result.canvasRight <= target.viewport.width + 1,
      `${target.name}: canvas right edge exceeds viewport`);
    assert.ok(result.documentScrollWidth <= target.viewport.width,
      `${target.name}: document horizontal overflow detected`);
    assert.ok(Math.abs(result.designAspectRatio - (15 / 44)) < 0.01,
      `${target.name}: canvas aspect ratio changed (${result.designAspectRatio})`);
    assert.ok(result.designScaleX > 0 && Math.abs(result.designScaleX - result.designScaleY) < 0.000001,
      `${target.name}: PixiJS scene is not uniformly scaled`);
    assert.equal(result.designWidth, 750, `${target.name}: unexpected logical design width`);
    assert.equal(result.designHeight, 2200, `${target.name}: unexpected logical design height`);
    assert.ok(Math.abs(result.canvasWidth / result.canvasHeight - result.designWidth / result.designHeight) < 0.01,
      `${target.name}: rendered canvas does not preserve logical design ratio`);
    assert.ok(result.layoutAudit, `${target.name}: missing PixiJS layout audit`);
    const overlaps = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
    for (let i = 0; i < result.layoutAudit.sampleRects.length; i += 1) {
      for (let j = i + 1; j < result.layoutAudit.sampleRects.length; j += 1) {
        assert.equal(overlaps(result.layoutAudit.sampleRects[i], result.layoutAudit.sampleRects[j]), false,
          `${target.name}: nine-slice samples overlap`);
      }
    }
    for (const label of result.layoutAudit.textRects) {
      for (const sample of result.layoutAudit.sampleRects) {
        assert.equal(overlaps(label, sample), false,
          `${target.name}: label occludes sample (${label.name})`);
      }
    }
    assert.equal(result.layoutAudit.sampleRects.length, 14, `${target.name}: expected 7 wide/tall NineSlice pairs`);
    assert.equal(result.layoutAudit.buttonAudit.length, 16, `${target.name}: expected 16 button image/label pairs`);
    for (const pair of result.layoutAudit.buttonAudit) {
      assert.ok(Math.abs(pair.imageX - pair.labelX) <= 0.5 && Math.abs(pair.imageY - pair.labelY) <= 0.5,
        `${target.name}: button image/label coordinates differ`);
    }
    assert.deepEqual(pageErrors, [], `${target.name}: browser runtime errors`);
    await page.screenshot({
      path: `artifacts/equipment-ui-preview/equipment-ui-${target.name}.png`,
      fullPage: true,
    });
    console.log(`PASS ${target.name} preview: ${JSON.stringify(result)}`);
    await page.close();
  }

  const fallbackPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const fallbackErrors = [];
  fallbackPage.on('pageerror', (error) => fallbackErrors.push(error.message));
  await fallbackPage.route('**/equipment-ui-atlas.json', (route) => route.abort());
  await fallbackPage.goto('http://127.0.0.1:4173/equipment-ui-lab.html', { waitUntil: 'networkidle' });
  await fallbackPage.waitForFunction(() =>
    document.querySelector('#equipment-ui-root')?.textContent?.includes('素材載入失敗') ?? false,
    { timeout: 15000 },
  );
  assert.deepEqual(fallbackErrors, [], 'Atlas failure fallback caused an uncaught browser runtime error');
  console.log('PASS atlas failure fallback');
  await fallbackPage.close();
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
