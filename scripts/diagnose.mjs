/**
 * Reproduction harness for playtest reports (development tool).
 *
 *   npm run build && node scripts/diagnose.mjs
 *
 * Each section reproduces one reported problem and prints the measurements
 * that either confirm or refute it, rather than asserting a pass/fail — the
 * point is to find out what is actually happening.
 */

import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'dist');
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

const exe = ['/opt/pw-browsers/chromium-1194/chrome-linux/chrome', '/usr/bin/chromium'].find((p) => existsSync(p));
const browser = await chromium.launch({
  headless: true,
  executablePath: exe,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('PAGE ERROR:', String(e)));
await page.goto(`http://localhost:${port}/`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__bnw && window.__bnw.state !== 'loading', null, { timeout: 300000 });

const frames = async (n) => {
  const s = await page.evaluate(() => window.__bnw._frameId);
  await page.waitForFunction(([f, c]) => window.__bnw._frameId - f >= c, [s, n], { timeout: 180000, polling: 60 });
};

const section = (t) => console.log(`\n=== ${t} ===`);

// ------------------------------------------------------------------ marina
section('marina: what blocks a swimmer, and is it visible?');

console.log(
  JSON.stringify(
    await page.evaluate(() => {
      const g = window.__bnw;
      const sea = g.world.SEA_LEVEL !== undefined ? g.world.SEA_LEVEL : g.water.level;
      const berth = g.landmarks.marina.berth;

      // Every world collider whose box reaches the swimming band around the
      // surface, within 400 m of the berth.
      const boxes = g.colliders.query(berth.x - 400, berth.z - 400, berth.x + 400, berth.z + 400);
      const swimTop = sea + 1.8;
      const inBand = boxes.filter((b) => b.y - b.sy / 2 < swimTop && b.y + b.sy / 2 > sea - 0.5);

      // How far does each box stick out above the water? A blocker that never
      // breaks the surface is one the player cannot see.
      const submerged = inBand
        .map((b) => ({
          kind: b.kind || 'solid',
          top: +(b.y + b.sy / 2 - sea).toFixed(2),
          sx: +b.sx.toFixed(1),
          sz: +b.sz.toFixed(1),
          dist: +Math.hypot(b.x - berth.x, b.z - berth.z).toFixed(0),
        }))
        .sort((a, b) => a.top - b.top);

      return {
        sea,
        berth,
        collidersInBand: inBand.length,
        neverBreakSurface: submerged.filter((b) => b.top < 0.3).length,
        lowest: submerged.slice(0, 8),
      };
    }),
    null,
    2
  )
);

// Try to actually swim in from open water.
const swim = await page.evaluate(async () => {
  const g = window.__bnw;
  const berth = g.landmarks.marina.berth;
  const sea = g.water.level;
  const results = [];
  for (const bearing of [0, 45, 90, 135, 180, 225, 270, 315]) {
    const a = (bearing * Math.PI) / 180;
    const start = { x: berth.x + Math.sin(a) * 340, z: berth.z + Math.cos(a) * 340 };
    g.player.teleport({ x: start.x, y: sea + 0.2, z: start.z });
    g.player.releaseVehicleControl && g.player.releaseVehicleControl();
    // March straight at the berth in small steps, resolving collision each step.
    let blockedAt = null;
    const steps = 170;
    for (let i = 0; i < steps; i++) {
      const before = { x: g.player.position.x, z: g.player.position.z };
      const dx = berth.x - g.player.position.x;
      const dz = berth.z - g.player.position.z;
      const len = Math.hypot(dx, dz) || 1;
      g.player.position.x += (dx / len) * 2;
      g.player.position.z += (dz / len) * 2;
      g.player.position.y = sea + 0.2;
      g.player.velocity.set(0, 0, 0);
      const res = g.colliders.resolve(g.player.position, g.player.velocity, g.player.radius, g.player.height, 0.45);
      const moved = Math.hypot(g.player.position.x - before.x, g.player.position.z - before.z);
      if (moved < 0.4 && len > 12) {
        blockedAt = { d: +len.toFixed(0), x: +g.player.position.x.toFixed(0), z: +g.player.position.z.toFixed(0) };
        break;
      }
      if (len < 12) break;
    }
    results.push({ bearing, blockedAt });
  }
  return results;
});
console.log('swim approaches:', JSON.stringify(swim));

// ------------------------------------------------------------------- train
section('train: does it move, and can the player start it?');
console.log(
  JSON.stringify(
    await page.evaluate(() => {
      const g = window.__bnw;
      const t = g.train;
      return {
        speed: +t.speed.toFixed(2),
        targetSpeed: t.targetSpeed,
        dwellTimer: +t.dwellTimer.toFixed(1),
        distance: +t.distance.toFixed(0),
        nextStation: t.nextStation ? t.nextStation.name : null,
        // Does any carriage expose a driving interaction at all?
        interactions: t.cars.flatMap((c) => (c.interactions || []).map((i) => i.label || i.id)),
        locomotiveSeats: (t.cars[0].seats || []).map((s) => `${s.id}:${s.role}`),
      };
    }),
    null,
    2
  )
);

const before = await page.evaluate(() => window.__bnw.train.distance);
await frames(60);
const after = await page.evaluate(() => ({ d: window.__bnw.train.distance, s: window.__bnw.train.speed }));
console.log(`train advanced ${(after.d - before).toFixed(1)} m over 60 frames, speed now ${after.s.toFixed(1)} m/s`);

// -------------------------------------------------------------- interiors
section('interiors: near/far plane and depth precision');
console.log(
  JSON.stringify(
    await page.evaluate(() => {
      const g = window.__bnw;
      const cam = g.engine.camera;
      const r = g.engine.renderer;
      return {
        near: cam.near,
        far: cam.far,
        ratio: Math.round(cam.far / cam.near),
        logarithmicDepthBuffer: !!r.capabilities.logarithmicDepthBuffer,
        depthBits: r.getContext().getParameter(r.getContext().DEPTH_BITS),
      };
    }),
    null,
    2
  )
);

// What the near plane becomes once the player is actually inside a cabin.
console.log(
  JSON.stringify(
    await page.evaluate(async () => {
      const g = window.__bnw;
      g.vehicles.get('aurora').boardPlayer(g.player);
      return { boarded: true };
    })
  )
);
await frames(20);
console.log(
  JSON.stringify(
    await page.evaluate(() => {
      const cam = window.__bnw.engine.camera;
      return { nearInsideCabin: cam.near, far: cam.far, ratio: Math.round(cam.far / cam.near) };
    }),
    null,
    2
  )
);

// ----------------------------------------------------------- helicopter
section('helicopter: top level speed');
console.log(
  JSON.stringify(
    await page.evaluate(() => {
      const g = window.__bnw;
      const h = g.vehicles.get('zephyr');
      const S = h.constructor;
      return {
        note: 'terminal speed = g*tan(maxTilt) / dragHorizontal',
      };
    })
  )
);
const heli = await page.evaluate(async () => {
  const g = window.__bnw;
  const h = g.vehicles.get('zephyr');
  h.enter(g.player, 'pilot');
  h.enginesOn = true;
  h.rotorSpeed = 1;
  h.onGround = false;
  h.root.position.y = 400;
  return { entered: true };
});
console.log(JSON.stringify(heli));
// Hold full forward for a while and see where the speed settles.
await page.keyboard.down('KeyW');
await frames(240);
const speed = await page.evaluate(() => {
  const h = window.__bnw.vehicles.get('zephyr');
  return {
    kmh: +(Math.hypot(h.velocity.x, h.velocity.z) * 3.6).toFixed(1),
    altitude: +h.root.position.y.toFixed(0),
    pitch: +h.pitch.toFixed(3),
  };
});
await page.keyboard.up('KeyW');
console.log('helicopter after 240 frames of full forward:', JSON.stringify(speed));

await browser.close();
server.close();
