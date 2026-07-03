/**
 * Headless smoke test: boots the game in chromium, fails on console errors,
 * simulates play (bypasses pointer lock), and saves a screenshot.
 *
 * Usage: node scripts/smoke.mjs [url] [screenshot-path]
 */
import { chromium } from 'playwright';
import { createServer } from 'vite';

const shotPath = process.argv[3] ?? 'scripts/smoke.png';
let url = process.argv[2];
let server = null;
if (!url) {
  server = await createServer({ server: { port: 0 } });
  await server.listen();
  url = server.resolvedUrls.local[0];
}

// full chromium (not the headless shell): far more reliable software-WebGL
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-swiftshader'] });
// small viewport: software GL (SwiftShader) is slow, and we only need a sanity image
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });

const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (err) => errors.push(String(err)));

await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForTimeout(1000);

// Start a run through the real title menu with a fixed seed.
await page.fill('#seedIn', 'smoke');
await page.click('#start');
await page.waitForTimeout(500);

// Bypass pointer lock (headless denies it): pretend we're locked and drive via keyboard.
await page.evaluate(() => {
  const canvas = document.querySelector('canvas');
  Object.defineProperty(document, 'pointerLockElement', { get: () => canvas, configurable: true });
  document.dispatchEvent(new Event('pointerlockchange'));
});
await page.keyboard.down('KeyW');
await page.waitForTimeout(1500);
await page.keyboard.up('KeyW');
await page.evaluate(() => {
  const canvas = document.querySelector('canvas');
  canvas?.dispatchEvent(new MouseEvent('mousemove', { movementX: 250, movementY: 0, bubbles: true }));
});
await page.waitForTimeout(700);

await page.screenshot({ path: shotPath, timeout: 60000 });

const state = await page.evaluate(() => {
  const f = globalThis.__fated;
  return f ? { state: f.state, player: f.player, enemies: f.enemies.length } : null;
});
await browser.close();
await server?.close();

console.log('game state:', JSON.stringify(state));
if (errors.length) {
  console.error('CONSOLE ERRORS:\n' + errors.join('\n'));
  process.exit(1);
}
console.log('SMOKE OK — screenshot at', shotPath);
