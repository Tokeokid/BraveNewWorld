/**
 * Targeted screenshot capture (development tool).
 *
 * The full smoke test can take screenshots too, but it plays through the whole
 * game to reach each one, which under software rendering takes far longer than
 * it is worth. This jumps straight to each vantage point instead.
 *
 *   npm run build && node scripts/shots.mjs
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

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let path = normalize(decodeURIComponent(url.pathname));
    if (path === '/' || path.endsWith('/')) path += 'index.html';
    const body = await readFile(join(DIST, path));
    res.writeHead(200, { 'Content-Type': MIME[extname(path)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;

await mkdir(OUT, { recursive: true });

const candidates = [
  process.env.CHROMIUM_PATH,
  '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const executablePath = candidates.find((p) => existsSync(p));

const browser = await chromium.launch({
  headless: true,
  ...(executablePath ? { executablePath } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.addInitScript(() => {
  try {
    window.localStorage.setItem(
      'bnw.save.v1',
      JSON.stringify({ settings: { quality: 'medium', showFps: true, masterVolume: 0 } })
    );
  } catch {
    /* ignore */
  }
});
page.on('console', (m) => {
  if (m.type() === 'error') console.log('ERROR:', m.text());
});

console.log('loading…');
await page.goto(`http://localhost:${port}/`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__bnw && window.__bnw.state !== 'loading', null, { timeout: 240000 });

const frames = async (n, timeout = 180000) => {
  const start = await page.evaluate(() => window.__bnw._frameId);
  await page.waitForFunction(([f, c]) => window.__bnw._frameId - f >= c, [start, n], { timeout, polling: 60 });
};

/**
 * Yaw that looks from `from` toward `to`.
 *
 * The player's forward vector is (-sin(yaw), 0, -cos(yaw)), so pointing at a
 * target means yaw = atan2(dx, dz) of the vector *from* the target *to* the
 * camera. Getting this backwards simply aims every shot at empty sea.
 */
const lookAtYaw = (from, to) => Math.atan2(from.x - to.x, from.z - to.z);

const shot = async (name) => {
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  console.log(`  saved ${name}.png`);
};

/** Each entry positions the camera, waits, and captures. */
const scenes = [
  {
    name: '20-train-lounge',
    setup: () => {
      const g = window.__bnw;
      g.teleportToTrain();
      g.player.yaw = Math.PI;
      g.player.pitch = -0.05;
    },
    settle: 30,
  },
  {
    name: '21-train-exterior',
    setup: () => {
      const g = window.__bnw;
      const lead = g.train.cars[1].root.position;
      const from = { x: lead.x + 44, z: lead.z + 36 };
      g.player.teleport({ x: from.x, y: g.field.height(from.x, from.z) + 7, z: from.z });
      g.player.yaw = Math.atan2(from.x - lead.x, from.z - lead.z);
      g.player.pitch = -0.12;
      g.cameraRig.setMode('first');
    },
    settle: 20,
  },
  {
    name: '22-jet-cabin',
    setup: () => {
      const g = window.__bnw;
      const jet = g.vehicles.get('aurora');
      jet.boardPlayer(g.player);
      // Stand aft of the divan and look forward down the length of the cabin.
      // Facing the other way frames the galley bulkhead and the door — a blank
      // white end wall that says nothing about the interior.
      //
      // Keep the height that boarding chose rather than hard-coding one: the
      // cabin floor is a constant inside Jet.js, and a literal here silently
      // put the camera above the ceiling the moment that constant moved.
      g.player.position.x = 0;
      g.player.position.z = -1.5;
      g.player.yaw = 0;
      g.player.pitch = -0.03;
    },
    settle: 20,
  },
  {
    name: '23-jet-flight-deck',
    setup: () => {
      const g = window.__bnw;
      const jet = g.vehicles.get('aurora');
      jet.enter(g.player, 'pilot');
      g.vehicleCameraIndex = -1;
    },
    settle: 20,
  },
  {
    name: '24-jet-exterior',
    setup: () => {
      const g = window.__bnw;
      const jet = g.vehicles.get('aurora');
      jet.root.position.y = g.field.height(jet.root.position.x, jet.root.position.z) + 1.9;
      g.vehicleCameraIndex = 0;
      g.player.yaw = 2.4;
      g.player.pitch = -0.12;
    },
    settle: 25,
  },
  {
    name: '25-car',
    setup: () => {
      const g = window.__bnw;
      const car = g.vehicles.get('continental');
      car.enter(g.player, 'driver');
      g.vehicleCameraIndex = 0;
      g.player.yaw = 2.6;
      g.player.pitch = -0.1;
    },
    settle: 25,
  },
  {
    name: '26-yacht',
    setup: () => {
      const g = window.__bnw;
      const y = g.vehicles.get('halcyon');
      y.enter(g.player, 'helm');
      g.vehicleCameraIndex = 0;
      g.player.yaw = 2.9;
      g.player.pitch = -0.18;
    },
    settle: 25,
  },
  {
    name: '27-helicopter',
    setup: () => {
      const g = window.__bnw;
      const h = g.vehicles.get('zephyr');
      h.enter(g.player, 'pilot');
      g.vehicleCameraIndex = 0;
      g.player.yaw = 2.6;
      g.player.pitch = -0.14;
    },
    settle: 25,
  },
  {
    name: '27b-runway',
    setup: () => {
      const g = window.__bnw;
      // Standing on the centreline looking down the runway: the view that
      // shows whether scatter is respecting the levelled zone.
      const a = g.destinations.find((d) => d.id === 'airport');
      const from = { x: a.x - 900, z: a.z };
      g.player.teleport({ x: from.x, y: g.field.height(from.x, from.z) + 1.7, z: from.z });
      g.player.yaw = -Math.PI / 2;
      g.player.pitch = -0.02;
      g.cameraRig.setMode('first');
    },
    settle: 25,
  },
  {
    name: '27c-platform',
    setup: () => {
      const g = window.__bnw;
      // Put the train at a platform and stand back far enough to see whether
      // the deck and the carriage sides actually clear each other.
      const station = g.train.stations[0];
      g.train.distance = station.distanceAlong;
      g.train.speed = 0;
      g.train.dwellTimer = 14;
      g.train.updateCarPoses();
      for (const car of g.train.cars) {
        car.root.updateMatrixWorld(true);
        car.frame.resetHistory();
        car.setInteriorVisible(true);
      }
      const lead = g.train.cars[2].root.position;
      const from = { x: lead.x + 26, z: lead.z + 20 };
      g.player.teleport({ x: from.x, y: g.field.height(from.x, from.z) + 5.5, z: from.z });
      g.player.yaw = Math.atan2(from.x - lead.x, from.z - lead.z);
      g.player.pitch = -0.12;
      g.cameraRig.setMode('first');
    },
    settle: 30,
  },
  {
    name: '28-city',
    setup: () => {
      const g = window.__bnw;
      // Azure Bay from the air, over the water.
      //
      // A street-level vantage does not work here: 300 m from the centre is
      // still inside the built area, so the camera lands in the middle of a
      // block and fills the frame with one wall. Descending under canopy gives
      // a stable elevated platform — the parachute holds a steady 5 m/s rather
      // than accelerating out of shot the way a plain teleport into mid-air
      // would over the settle time.
      const p = g.destinations.find((d) => d.id === 'city');
      const from = { x: p.x + 620, z: p.z + 980 };
      g.player.teleport({ x: from.x, y: 300, z: from.z });
      g.player.state = 'parachute';
      g.player.velocity.set(0, -5, 0);
      g.player.yaw = Math.atan2(from.x - p.x, from.z - p.z);
      g.player.pitch = -0.13;
      g.cameraRig.setMode('first');
    },
    settle: 30,
  },
  {
    name: '29-mountains-air',
    setup: () => {
      const g = window.__bnw;
      const p = g.destinations.find((d) => d.id === 'mountains');
      const from = { x: p.x - 1900, z: p.z + 1700 };
      g.player.teleport({ x: from.x, y: 1850, z: from.z });
      g.player.state = 'parachute';
      g.player.velocity.set(0, -5, 0);
      g.player.yaw = Math.atan2(from.x - p.x, from.z - p.z);
      g.player.pitch = -0.16;
      g.cameraRig.setMode('third');
    },
    settle: 25,
  },
];

for (const scene of scenes) {
  console.log(`capturing ${scene.name}…`);
  try {
    await page.evaluate(scene.setup);
    await frames(scene.settle);
    await shot(scene.name);
  } catch (err) {
    console.log(`  FAILED ${scene.name}: ${err.message}`);
  }
}

await browser.close();
server.close();
console.log('done');
