/**
 * Headless browser smoke test (development tool).
 *
 * Boots the built game in Chromium with WebGL enabled, waits for the world to
 * finish loading, drives a scripted sequence of gameplay inputs, and fails on
 * any console error or uncaught exception.
 *
 * Unit tests can verify the world's geometry but not that the thing actually
 * runs — this covers the gap between "the terrain maths is right" and "the
 * game starts, renders and responds to the keyboard".
 *
 *   npm run build && node scripts/smoke.mjs [--headed] [--shots]
 */

import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'dist');
const SHOT_DIR = join(ROOT, 'screenshots');
const wantShots = process.argv.includes('--shots');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('dist/ not found — run `npm run build` first.');
  process.exit(1);
}

/** Minimal static server for dist/, so the test exercises the real build. */
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let path = normalize(decodeURIComponent(url.pathname));
    if (path === '/' || path.endsWith('/')) path += 'index.html';
    const file = join(DIST, path);
    if (!file.startsWith(DIST)) {
      res.writeHead(403).end();
      return;
    }
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});

await new Promise((resolve) => server.listen(0, resolve));
const port = server.address().port;
const url = `http://localhost:${port}/`;

const errors = [];
const warnings = [];
let browser;
let failed = false;

const step = (name) => console.log(`  → ${name}`);
const ok = (name) => console.log(`  ✓ ${name}`);
const fail = (name, detail) => {
  failed = true;
  console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
};

try {
  // Prefer a Chromium already present in the environment. The npm package's
  // pinned browser revision often differs from what is installed, and
  // downloading one is both slow and unnecessary.
  const candidates = [
    process.env.CHROMIUM_PATH,
    '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
    '/opt/pw-browsers/chromium/chrome-linux/chrome',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ].filter(Boolean);
  const executablePath = candidates.find((p) => existsSync(p));
  if (executablePath) console.log(`Using Chromium at ${executablePath}`);

  browser = await chromium.launch({
    headless: !process.argv.includes('--headed'),
    ...(executablePath ? { executablePath } : {}),
    args: [
      // SwiftShader gives a real WebGL2 context without a GPU present.
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--disable-dev-shm-usage',
    ],
  });

  const page = await browser.newPage({
    viewport: wantShots ? { width: 1440, height: 810 } : { width: 800, height: 500 },
  });

  // Software rendering (SwiftShader) manages roughly one frame per second at
  // full detail, so the run is forced to the low preset. Without this the
  // whole test races ahead of the simulation and every input appears ignored.
  const QUALITY = wantShots ? 'high' : 'low';
  await page.addInitScript((QUALITY) => {
    try {
      window.localStorage.setItem(
        'bnw.save.v1',
        JSON.stringify({ settings: { quality: QUALITY, showFps: true, masterVolume: 0 } })
      );
    } catch {
      /* storage unavailable; the default preset will be used */
    }
  }, QUALITY);

  page.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error') errors.push(text);
    else if (msg.type() === 'warning') warnings.push(text);
  });
  page.on('pageerror', (err) => errors.push(`uncaught: ${err.message}`));

  /**
   * Waits for `count` rendered frames rather than a wall-clock duration.
   *
   * Under software rendering a frame can take a second, and time-based waits
   * simply expire before the game has simulated anything — which reads as
   * "the controls do not work" when in fact nothing had ticked yet.
   */
  const frames = async (count, timeoutMs = 120000) => {
    const start = await page.evaluate(() => window.__bnw._frameId);
    await page.waitForFunction(
      ([from, n]) => window.__bnw._frameId - from >= n,
      [start, count],
      { timeout: timeoutMs, polling: 50 }
    );
  };

  /** Holds keys down for a number of frames, then releases them. */
  const holdFor = async (keys, count) => {
    for (const k of keys) await page.keyboard.down(k);
    try {
      await frames(count);
    } finally {
      for (const k of keys) await page.keyboard.up(k);
    }
  };

  console.log(`\nLoading ${url}`);
  await page.goto(url, { waitUntil: 'domcontentloaded' });

  // --- load ---------------------------------------------------------------
  step('waiting for the world to finish loading');
  await page.waitForFunction(() => window.__bnw && window.__bnw.state !== 'loading', null, { timeout: 180000 });
  ok('world loaded');

  const shot = async (name) => {
    if (!wantShots) return;
    await page.screenshot({ path: join(SHOT_DIR, `${name}.png`) });
  };
  if (wantShots) {
    const fs = await import('node:fs');
    fs.mkdirSync(SHOT_DIR, { recursive: true });
  }

  // --- rendering ----------------------------------------------------------
  await frames(6);
  const render = await page.evaluate(() => {
    const g = window.__bnw;
    return {
      drawCalls: g.engine.stats.drawCalls,
      triangles: g.engine.stats.triangles,
      chunks: g.terrain.stats.cells,
      scatter: g.scatter ? g.scatter.stats.instances : 0,
      fps: g.fps,
    };
  });
  if (render.drawCalls > 0 && render.triangles > 1000) {
    ok(`rendering — ${render.drawCalls} draws, ${(render.triangles / 1000).toFixed(0)}k tris, ${render.chunks} chunks, ${render.scatter} scatter`);
  } else {
    fail('rendering', JSON.stringify(render));
  }
  await shot('01-spawn');

  // --- the player is standing on the ground -------------------------------
  const spawn = await page.evaluate(() => {
    const g = window.__bnw;
    const p = g.player.worldPosition;
    return {
      x: p.x,
      y: p.y,
      z: p.z,
      terrain: g.field.height(p.x, p.z),
      grounded: g.player.grounded,
      state: g.player.state,
    };
  });
  if (Math.abs(spawn.y - spawn.terrain) < 2.5) {
    ok(`spawned on the ground at ${spawn.x.toFixed(0)}, ${spawn.z.toFixed(0)} (terrain ${spawn.terrain.toFixed(1)} m)`);
  } else {
    fail('spawn placement', `player y ${spawn.y.toFixed(2)} vs terrain ${spawn.terrain.toFixed(2)}`);
  }

  // --- walking ------------------------------------------------------------
  step('walking forward');
  const before = await page.evaluate(() => ({ ...window.__bnw.player.worldPosition }));
  await holdFor(['KeyW'], 40);
  await frames(2);
  const after = await page.evaluate(() => {
    const g = window.__bnw;
    return { ...g.player.worldPosition, terrain: g.field.height(g.player.worldPosition.x, g.player.worldPosition.z) };
  });
  const walked = Math.hypot(after.x - before.x, after.z - before.z);
  if (walked > 2) ok(`walked ${walked.toFixed(1)} m`);
  else fail('walking', `moved only ${walked.toFixed(2)} m`);
  if (Math.abs(after.y - after.terrain) < 2.5) ok('still on the ground after walking');
  else fail('ground tracking', `y ${after.y.toFixed(2)} vs terrain ${after.terrain.toFixed(2)}`);

  // --- sprinting and jumping ---------------------------------------------
  step('sprinting');
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  await frames(30);
  const sprintSpeed = await page.evaluate(() => window.__bnw.player.speed);
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ShiftLeft');
  await frames(2);
  if (sprintSpeed > 5) ok(`sprint reached ${sprintSpeed.toFixed(1)} m/s`);
  else fail('sprint', `only ${sprintSpeed.toFixed(2)} m/s`);

  step('jumping');
  const groundY = await page.evaluate(() => window.__bnw.player.worldPosition.y);
  await page.keyboard.press('Space');
  await frames(6);
  const peakY = await page.evaluate(() => window.__bnw.player.worldPosition.y);
  await frames(40);
  const landedY = await page.evaluate(() => window.__bnw.player.worldPosition.y);
  const grounded = await page.evaluate(() => window.__bnw.player.grounded);
  if (peakY - groundY > 0.5) ok(`jumped ${(peakY - groundY).toFixed(2)} m`);
  else fail('jump', `rose only ${(peakY - groundY).toFixed(2)} m`);
  if (grounded) ok('landed and regained ground contact');
  else fail('landing', `still airborne at y ${landedY.toFixed(2)}`);

  // --- camera -------------------------------------------------------------
  step('camera toggle');
  const firstMode = await page.evaluate(() => window.__bnw.cameraRig.mode);
  await page.keyboard.press('KeyF');
  await frames(3);
  const secondMode = await page.evaluate(() => window.__bnw.cameraRig.mode);
  if (firstMode !== secondMode) ok(`camera switched ${firstMode} -> ${secondMode}`);
  else fail('camera toggle', 'mode unchanged');
  await shot('02-third-person');
  await page.keyboard.press('KeyF');
  await frames(3);

  // --- map ----------------------------------------------------------------
  step('world map');
  await page.keyboard.press('KeyM');
  await frames(3);
  const mapOpen = await page.evaluate(() => window.__bnw.map.isOpen && window.__bnw.state === 'map');
  if (mapOpen) ok('map opened');
  else fail('map', 'did not open');
  await shot('03-map');

  // --- travel between biomes ---------------------------------------------
  step('travelling to distant regions');
  const regions = ['mountains', 'desert', 'forest', 'marina', 'airport', 'lighthouse'];
  for (const key of regions) {
    const result = await page.evaluate(async (k) => {
      const g = window.__bnw;
      const place = g.destinations.find((d) => d.id === k);
      g.teleportTo(place);
      return { name: place.name };
    }, key);
    await frames(8);
    const at = await page.evaluate(() => {
      const g = window.__bnw;
      const p = g.player.worldPosition;
      const s = g.field.surface(p.x, p.z);
      return {
        x: p.x,
        y: p.y,
        z: p.z,
        terrain: s.height,
        grounded: g.player.grounded,
        chunks: g.terrain.stats.cells,
        fps: g.fps,
      };
    });
    const settled = Math.abs(at.y - at.terrain) < 3.5;
    if (settled) ok(`${result.name}: standing at ${at.terrain.toFixed(0)} m, ${at.chunks} chunks, ${at.fps} fps`);
    else fail(`travel to ${result.name}`, `y ${at.y.toFixed(2)} vs terrain ${at.terrain.toFixed(2)}`);
    await shot(`04-${key}`);
  }

  // --- ground vehicle -----------------------------------------------------
  step('driving the Continental');
  await page.evaluate(() => {
    const g = window.__bnw;
    const car = g.vehicles.get('continental');
    const spot = car.frame.localToWorld({ x: -2.6, y: 0, z: 0 }, new (car.root.position.constructor)());
    g.player.teleport({ x: spot.x, y: g.field.height(spot.x, spot.z) + 0.2, z: spot.z });
  });
  await frames(4);

  const carPrompt = await page.evaluate(() => {
    const p = window.__bnw.vehicles.currentPrompt;
    return p ? p.label : null;
  });
  if (carPrompt) ok(`prompt offered: "${carPrompt}"`);
  else fail('car prompt', 'no interaction offered beside the car');

  await page.keyboard.press('KeyE');
  await frames(4);
  const seated = await page.evaluate(() => {
    const g = window.__bnw;
    return {
      state: g.player.state,
      driving: g.vehicles.get('continental').operator === g.player,
      frame: g.player.frame ? g.player.frame.id : null,
    };
  });
  if (seated.driving && seated.state === 'seated') ok('entered the car and took the wheel');
  else fail('entering the car', JSON.stringify(seated));

  const carBefore = await page.evaluate(() => ({ ...window.__bnw.vehicles.get('continental').root.position }));
  await holdFor(['KeyW'], 60);
  await frames(3);
  const carAfter = await page.evaluate(() => {
    const g = window.__bnw;
    const car = g.vehicles.get('continental');
    return {
      x: car.root.position.x,
      y: car.root.position.y,
      z: car.root.position.z,
      speed: Math.abs(car.forward) * 3.6,
      terrain: g.field.height(car.root.position.x, car.root.position.z),
      playerWorld: { ...g.player.worldPosition },
    };
  });
  const drove = Math.hypot(carAfter.x - carBefore.x, carAfter.z - carBefore.z);
  if (drove > 8) ok(`drove ${drove.toFixed(0)} m, reaching ${carAfter.speed.toFixed(0)} km/h`);
  else fail('driving', `moved only ${drove.toFixed(1)} m`);
  if (Math.abs(carAfter.y - carAfter.terrain) < 1.5) ok('car stayed on the road surface');
  else fail('car ground tracking', `car y ${carAfter.y.toFixed(2)} vs terrain ${carAfter.terrain.toFixed(2)}`);

  // The player must be carried along with the car, not left on the verge.
  const carried = Math.hypot(carAfter.playerWorld.x - carAfter.x, carAfter.playerWorld.z - carAfter.z);
  if (carried < 3) ok('player travelled with the car');
  else fail('player attachment', `player is ${carried.toFixed(1)} m from the car`);

  step('braking and reversing');
  await holdFor(['KeyS'], 45);
  const reversed = await page.evaluate(() => window.__bnw.vehicles.get('continental').forward);
  if (reversed < 0.5) ok(`slowed to ${(reversed * 3.6).toFixed(0)} km/h`);
  else fail('braking', `still doing ${(reversed * 3.6).toFixed(0)} km/h`);

  step('vehicle cameras');
  await page.keyboard.press('KeyF');
  await frames(3);
  const camIdx = await page.evaluate(() => window.__bnw.vehicleCameraIndex);
  if (camIdx >= 0) ok(`switched to exterior view ${camIdx}`);
  else fail('vehicle camera', `index still ${camIdx}`);
  await shot('07-car-exterior');
  await page.keyboard.press('KeyF');
  await page.keyboard.press('KeyF');
  await frames(3);

  step('leaving and re-entering the car');
  await page.keyboard.press('KeyE');
  await frames(5);
  const exited = await page.evaluate(() => {
    const g = window.__bnw;
    const p = g.player.worldPosition;
    return {
      state: g.player.state,
      frame: g.player.frame ? g.player.frame.id : null,
      y: p.y,
      terrain: g.field.height(p.x, p.z),
    };
  });
  if (exited.state === 'walk' && exited.frame === null) ok('got out of the car');
  else fail('exiting', JSON.stringify(exited));
  if (Math.abs(exited.y - exited.terrain) < 2.0) ok('exited onto solid ground');
  else fail('exit placement', `y ${exited.y.toFixed(2)} vs terrain ${exited.terrain.toFixed(2)}`);

  await frames(3);
  const canReenter = await page.evaluate(() => {
    const p = window.__bnw.vehicles.currentPrompt;
    return p ? p.label : null;
  });
  if (canReenter) {
    await page.keyboard.press('KeyE');
    await frames(4);
    const back = await page.evaluate(() => window.__bnw.player.state === 'seated');
    if (back) ok('re-entered the car');
    else fail('re-entry', 'did not sit back down');
    await page.keyboard.press('KeyE');
    await frames(4);
  } else {
    fail('re-entry', 'no prompt after getting out');
  }

  step('recovering the car');
  await page.evaluate(() => {
    const g = window.__bnw;
    const car = g.vehicles.get('continental');
    car.root.position.y -= 60;
  });
  await frames(2);
  await page.evaluate(() => window.__bnw.vehicles.get('continental').reset());
  await frames(3);
  const carReset = await page.evaluate(() => {
    const g = window.__bnw;
    const car = g.vehicles.get('continental');
    return { y: car.root.position.y, terrain: g.field.height(car.root.position.x, car.root.position.z) };
  });
  if (Math.abs(carReset.y - carReset.terrain) < 2) ok('car reset back onto the road');
  else fail('car reset', JSON.stringify(carReset));

  // --- swimming -----------------------------------------------------------
  step('entering the sea');
  await page.evaluate(() => {
    const g = window.__bnw;
    const m = g.destinations.find((d) => d.id === 'marina');
    // Find genuinely open water: the harbour itself now has quays and
    // pontoons to stand on, which is the point of building them.
    let target = { x: m.x, z: m.z + 900 };
    for (let r = 400; r <= 2400; r += 200) {
      const candidate = { x: m.x, z: m.z + r };
      if (g.field.height(candidate.x, candidate.z) < -8) {
        target = candidate;
        break;
      }
    }
    g.player.teleport({ x: target.x, y: 8, z: target.z });
  });
  await frames(50);
  const swim = await page.evaluate(() => ({
    swimming: window.__bnw.player.swimming,
    inWater: window.__bnw.player.inWater,
    y: window.__bnw.player.worldPosition.y,
  }));
  if (swim.swimming || swim.inWater) ok(`floating in the harbour at y ${swim.y.toFixed(2)}`);
  else fail('swimming', JSON.stringify(swim));
  await shot('05-water');

  // --- stuck recovery -----------------------------------------------------
  step('recovering from an invalid position');
  await page.evaluate(() => window.__bnw.player.teleport({ x: 0, y: -400, z: 0 }));
  await frames(2);
  await page.evaluate(() => window.__bnw.recoverPlayer());
  await frames(4);
  const recovered = await page.evaluate(() => {
    const g = window.__bnw;
    const p = g.player.worldPosition;
    return { y: p.y, terrain: g.field.height(p.x, p.z) };
  });
  if (recovered.y > recovered.terrain - 2) ok(`recovered to y ${recovered.y.toFixed(1)} (terrain ${recovered.terrain.toFixed(1)})`);
  else fail('recovery', JSON.stringify(recovered));

  // --- pause menu ---------------------------------------------------------
  step('pause menu');
  await page.keyboard.press('Escape');
  await frames(3);
  const paused = await page.evaluate(() => window.__bnw.state === 'paused');
  if (paused) ok('paused');
  else fail('pause', 'did not enter the paused state');
  await shot('06-pause');

  // --- sustained frame rate ----------------------------------------------
  await page.keyboard.press('Escape');
  await frames(30);
  const fps = await page.evaluate(() => window.__bnw.fps);
  console.log(`  · sustained ${fps} fps under software rendering (SwiftShader)`);

  await browser.close();
  browser = null;
} catch (err) {
  fail('smoke run', err.message);
  console.error(err);
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}

// Vite's build emits no console noise; anything here is from the game.
const ignorable = (text) =>
  text.includes('WebGL') && text.includes('performance caveat');
const realErrors = errors.filter((e) => !ignorable(e));

console.log('');
if (realErrors.length) {
  console.log(`${realErrors.length} console error(s):`);
  for (const e of realErrors.slice(0, 20)) console.log(`  ! ${e}`);
  failed = true;
} else {
  console.log('No console errors.');
}
if (warnings.length) {
  console.log(`${warnings.length} warning(s), first few:`);
  for (const w of warnings.slice(0, 5)) console.log(`  ~ ${w}`);
}

console.log(failed ? '\nSMOKE TEST FAILED\n' : '\nSMOKE TEST PASSED\n');
process.exit(failed ? 1 : 0);
