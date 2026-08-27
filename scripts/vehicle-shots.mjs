/**
 * Close-up exterior captures of every vehicle (development tool).
 *
 *   npm run build && node scripts/vehicle-shots.mjs
 *
 * Exists because vehicle rendering faults — interiors interpenetrating their
 * own shells, glazing sorting wrongly — are invisible from the vantage points
 * the main capture script uses, and invisible in the smoke test, which only
 * asserts behaviour. The only way to find them is to look at each vehicle from
 * outside, close enough to read the surfaces.
 */

import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'dist');
const OUT = join(ROOT, 'screenshots');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css' };

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let p = normalize(decodeURIComponent(url.pathname));
    if (p === '/' || p.endsWith('/')) p += 'index.html';
    const body = await readFile(join(DIST, p));
    res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;
await mkdir(OUT, { recursive: true });

const exe = ['/opt/pw-browsers/chromium-1194/chrome-linux/chrome', '/usr/bin/chromium'].find((p) => existsSync(p));
const browser = await chromium.launch({
  headless: true,
  executablePath: exe,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('PAGE ERROR:', String(e)));
await page.addInitScript(() => {
  try {
    window.localStorage.setItem('bnw.save.v1', JSON.stringify({ settings: { quality: 'high', showFps: false, masterVolume: 0 } }));
  } catch { /* ignore */ }
});
await page.goto(`http://localhost:${port}/`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__bnw && window.__bnw.state !== 'loading', null, { timeout: 300000 });

const frames = async (n) => {
  const s = await page.evaluate(() => window.__bnw._frameId);
  await page.waitForFunction(([f, c]) => window.__bnw._frameId - f >= c, [s, n], { timeout: 180000, polling: 60 });
};

// id, how far to stand back, and how high, tuned to each airframe/hull size.
const TARGETS = [
  { id: 'continental', dist: 8, height: 2.0, label: 'car' },
  { id: 'zephyr', dist: 14, height: 3.5, label: 'helicopter' },
  { id: 'aurora', dist: 26, height: 5.0, label: 'jet' },
  { id: 'halcyon', dist: 34, height: 8.0, label: 'yacht' },
];

for (const t of TARGETS) {
  const ok = await page.evaluate(
    ({ id, dist, height }) => {
      const g = window.__bnw;
      const v = g.vehicles.get(id);
      if (!v) return false;
      const p = v.root.position;
      // Stand off the vehicle's front quarter — the angle that shows the side
      // glazing and the roof line at the same time.
      const from = { x: p.x + dist * 0.78, z: p.z + dist * 0.62 };
      g.player.detach && g.player.detach();
      g.player.teleport({ x: from.x, y: p.y + height, z: from.z });
      g.player.state = 'parachute'; // holds altitude instead of falling
      g.player.velocity.set(0, 0, 0);
      g.player.yaw = Math.atan2(from.x - p.x, from.z - p.z);
      g.player.pitch = -0.16;
      g.cameraRig.setMode('first');
      return true;
    },
    t
  );
  if (!ok) {
    console.log(`  skipped ${t.label}: no vehicle "${t.id}"`);
    continue;
  }
  await frames(25);
  await page.screenshot({ path: join(OUT, `40-${t.label}-closeup.png`) });
  console.log(`  saved 40-${t.label}-closeup.png`);
}

// Measure interior-vs-exterior extents: an interior shell that reaches outside
// the hull is what produces z-fighting across the whole vehicle.
const extents = await page.evaluate(() => {
  const g = window.__bnw;
  const out = {};
  for (const v of g.vehicles.vehicles) {
    const bounds = v.interior && v.interior.bounds ? v.interior.bounds : [];
    if (!bounds.length) continue;
    let top = -Infinity;
    for (const b of bounds) top = Math.max(top, b.y + b.sy / 2);
    // Exterior extent from the vehicle's own meshes, excluding interior groups.
    let meshTop = -Infinity;
    v.root.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox;
      if (bb) meshTop = Math.max(meshTop, bb.max.y);
    });
    out[v.id] = { interiorTop: +top.toFixed(2), meshTop: +meshTop.toFixed(2) };
  }
  return out;
});
console.log('interior vs mesh extents:', JSON.stringify(extents, null, 2));

await browser.close();
server.close();
