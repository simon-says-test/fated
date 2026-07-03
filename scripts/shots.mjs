/**
 * Screenshot gallery for visual iteration: tech spawn, deep level (hell-heavy), enemy closeup.
 * Usage: node scripts/shots.mjs [seed]
 */
import { chromium } from 'playwright';
import { createServer } from 'vite';

const seed = process.argv[2] ?? 'gallery';
const server = await createServer({ server: { port: 0 } });
await server.listen();
const url = server.resolvedUrls.local[0];

const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on('pageerror', (err) => console.error('PAGE ERROR:', err));

await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
await page.fill('#seedIn', seed);
await page.click('#start');
await page.waitForTimeout(400);
await page.evaluate(() => {
  const canvas = document.querySelector('canvas');
  Object.defineProperty(document, 'pointerLockElement', { get: () => canvas, configurable: true });
  document.dispatchEvent(new Event('pointerlockchange'));
});
await page.waitForTimeout(800);
await page.screenshot({ path: 'scripts/shot-tech.png', timeout: 60000 });

// deep level: hell-heavy theming
await page.evaluate(() => globalThis.__fated.loadLevel(4));
await page.waitForTimeout(1200);
await page.screenshot({ path: 'scripts/shot-deep.png', timeout: 60000 });

// enemy closeup: teleport 5u in front of the first enemy, facing it (yaw: forward = (-sin, -cos))
await page.evaluate(() => {
  const f = globalThis.__fated;
  const e = f.levelInfo.enemies[0];
  const px = e.x;
  const pz = e.z + 5;
  f.teleport(px, pz, Math.atan2(-(e.x - px), -(e.z - pz)));
});
await page.waitForTimeout(350);
await page.screenshot({ path: 'scripts/shot-enemy.png', timeout: 60000 });

await browser.close();
await server.close();
console.log('shots saved: scripts/shot-tech.png shot-deep.png shot-enemy.png');
