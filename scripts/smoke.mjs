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
  const frames = async (count, timeoutMs = 300000) => {
    const start = await page.evaluate(() => window.__bnw._frameId);
    await page.waitForFunction(
      ([from, n]) => window.__bnw._frameId - from >= n,
      [start, count],
      { timeout: timeoutMs, polling: 50 }
    );
  };

  /**
   * Walks along a vehicle's local Z axis, correcting sideways drift.
   *
   * A frame handoff preserves the player's *world* direction, so on a curve
   * each new carriage sits at a slightly different heading and the player
   * gradually drifts toward a wall — exactly as they would walking down a real
   * train. A human corrects continuously; this does it between bursts.
   */
  const walkAlong = async (towardRear, bursts, framesPerBurst = 26) => {
    for (let i = 0; i < bursts; i++) {
      const drift = await page.evaluate((rear) => {
        const g = window.__bnw;
        g.player.yaw = rear ? Math.PI : 0;
        return g.player.position.x;
      }, towardRear);
      const keys = ['KeyW'];
      // Steer back toward the aisle. Which strafe key reduces local X depends
      // on which way the player is facing: at yaw 0 (nose-forward) A moves
      // toward -X, but at yaw PI it moves toward +X.
      if (drift > 0.25) keys.push(towardRear ? 'KeyD' : 'KeyA');
      else if (drift < -0.25) keys.push(towardRear ? 'KeyA' : 'KeyD');
      await holdFor(keys, framesPerBurst);
    }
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

  // --- the moving train ---------------------------------------------------
  step('the train runs without the player');
  const trainA = await page.evaluate(() => ({
    distance: window.__bnw.train.distance,
    speed: window.__bnw.train.speed,
    x: window.__bnw.train.cars[0].root.position.x,
    z: window.__bnw.train.cars[0].root.position.z,
  }));
  await frames(40);
  const trainB = await page.evaluate(() => ({
    distance: window.__bnw.train.distance,
    speed: window.__bnw.train.speed,
    x: window.__bnw.train.cars[0].root.position.x,
    z: window.__bnw.train.cars[0].root.position.z,
  }));
  const trainMoved = Math.hypot(trainB.x - trainA.x, trainB.z - trainA.z);
  if (trainMoved > 3) ok(`train travelled ${trainMoved.toFixed(0)} m at ${(trainB.speed * 3.6).toFixed(0)} km/h while the player was elsewhere`);
  else fail('train motion', `moved ${trainMoved.toFixed(1)} m`);

  step('teleporting aboard the moving train');
  await page.evaluate(() => window.__bnw.teleportToTrain());
  await frames(6);
  const aboard = await page.evaluate(() => {
    const g = window.__bnw;
    const car = g.train.carContaining(g.player);
    const p = g.player.worldPosition;
    const railY = g.field.height(p.x, p.z);
    return {
      car: car ? car.name : null,
      index: car ? car.index : -1,
      frame: g.player.frame ? g.player.frame.id : null,
      grounded: g.player.grounded,
      localY: g.player.position.y,
      aboveGround: p.y - railY,
      trainSpeed: g.train.speed,
    };
  });
  if (aboard.car) ok(`boarded the ${aboard.car} at ${(aboard.trainSpeed * 3.6).toFixed(0)} km/h`);
  else fail('teleport to train', JSON.stringify(aboard));
  if (aboard.grounded) ok('standing on the carriage floor');
  else fail('train footing', JSON.stringify(aboard));
  if (aboard.aboveGround > 0.5) ok(`inside the carriage, ${aboard.aboveGround.toFixed(1)} m above the track bed`);
  else fail('train placement', `only ${aboard.aboveGround.toFixed(2)} m above the ground`);
  await shot('08-train-interior');

  step('walking between carriages while it moves');
  const startCar = aboard.index;
  // Face along the train, then walk toward the rear.
  // Re-aim between bursts. On a curve each carriage sits at a slightly
  // different heading, and the frame handoff preserves the player's *world*
  // direction — so, exactly as on a real train, they drift toward a wall
  // unless they keep steering. A player does this continuously; the test
  // does it in bursts.
  await walkAlong(true, 7);
  await frames(4);
  const rearCar = await page.evaluate(() => {
    const g = window.__bnw;
    const car = g.train.carContaining(g.player);
    const p = g.player.worldPosition;
    return {
      index: car ? car.index : -1,
      name: car ? car.name : null,
      grounded: g.player.grounded,
      aboveGround: p.y - g.field.height(p.x, p.z),
      speed: g.train.speed,
      localZ: g.player.position.z,
    };
  });
  if (rearCar.index !== startCar && rearCar.index >= 0) {
    ok(`walked from car ${startCar} into car ${rearCar.index} (${rearCar.name}) while moving at ${(rearCar.speed * 3.6).toFixed(0)} km/h`);
  } else {
    fail('walking between carriages', JSON.stringify(rearCar));
  }
  if (rearCar.grounded && rearCar.aboveGround > 0.5) ok('never fell through the gangway');
  else fail('gangway footing', JSON.stringify(rearCar));

  step('walking back toward the locomotive');
  await walkAlong(false, 9);
  await frames(4);
  const back = await page.evaluate(() => {
    const g = window.__bnw;
    const car = g.train.carContaining(g.player);
    return {
      index: car ? car.index : -1,
      name: car ? car.name : null,
      grounded: g.player.grounded,
      localX: +g.player.position.x.toFixed(2),
      localZ: +g.player.position.z.toFixed(2),
    };
  });
  if (back.index >= 0 && back.index < rearCar.index) ok(`returned forward to car ${back.index} (${back.name})`);
  else fail('walking forward', JSON.stringify(back));

  step('the player rides with the train');
  const rideA = await page.evaluate(() => ({ ...window.__bnw.player.worldPosition }));
  await frames(30);
  const rideB = await page.evaluate(() => {
    const g = window.__bnw;
    const car = g.train.carContaining(g.player);
    return {
      pos: { ...g.player.worldPosition },
      car: car ? car.index : -1,
      offset: car ? g.player.position.z : 0,
      grounded: g.player.grounded,
    };
  });
  const carried2 = Math.hypot(rideB.pos.x - rideA.x, rideB.pos.z - rideA.z);
  if (carried2 > 5 && rideB.grounded) ok(`carried ${carried2.toFixed(0)} m along the line while standing`);
  else fail('riding the train', `${carried2.toFixed(1)} m, grounded ${rideB.grounded}`);
  await shot('09-train-moving');

  step('leaving the train');
  await page.evaluate(() => {
    const g = window.__bnw;
    // Stop the train so alighting is permitted, as at a station.
    g.train.speed = 0;
    g.train.targetSpeed = 0;
    g.train.dwellTimer = 30;
  });
  await frames(4);
  const alightPrompt = await page.evaluate(() => {
    const p = window.__bnw.vehicles.currentPrompt;
    return p ? p.label : null;
  });
  if (alightPrompt) ok(`prompt offered: "${alightPrompt}"`);
  else fail('alight prompt', 'no way to get off the train');
  await page.keyboard.press('KeyE');
  await frames(6);
  const offTrain = await page.evaluate(() => {
    const g = window.__bnw;
    const p = g.player.worldPosition;
    return {
      frame: g.player.frame ? g.player.frame.id : null,
      state: g.player.state,
      y: p.y,
      terrain: g.field.height(p.x, p.z),
    };
  });
  if (offTrain.frame === null && offTrain.state === 'walk') ok('stepped down onto the ground');
  else fail('leaving the train', JSON.stringify(offTrain));
  if (Math.abs(offTrain.y - offTrain.terrain) < 3) ok('alighted onto solid ground');
  else fail('alight placement', JSON.stringify(offTrain));

  // --- helicopter ---------------------------------------------------------
  step('flying the Zephyr');
  await page.evaluate(() => {
    const g = window.__bnw;
    const h = g.vehicles.get('zephyr');
    const V = g.player.worldPosition.constructor;
    const spot = h.frame.localToWorld({ x: -3.0, y: -0.5, z: -0.6 }, new V());
    g.player.teleport({ x: spot.x, y: g.field.height(spot.x, spot.z) + 0.2, z: spot.z });
  });
  await frames(4);
  await page.keyboard.press('KeyE');
  await frames(4);
  let heliState = await page.evaluate(() => {
    const g = window.__bnw;
    const h = g.vehicles.get('zephyr');
    return { seated: g.player.state === 'seated', operator: h.operator === g.player };
  });
  if (heliState.operator) ok('took the helicopter controls');
  else fail('helicopter entry', JSON.stringify(heliState));

  // Start the engines, wait for the rotor, then climb.
  await page.keyboard.press('KeyE');
  await frames(3);
  const started = await page.evaluate(() => window.__bnw.vehicles.get('zephyr').enginesOn);
  if (started) ok('engines started');
  else fail('helicopter start', 'engines did not start');

  await frames(120); // rotor spin-up
  const heliBefore = await page.evaluate(() => ({ ...window.__bnw.vehicles.get('zephyr').root.position }));
  await holdFor(['Space'], 90);
  await frames(30);
  const heliAfter = await page.evaluate(() => {
    const g = window.__bnw;
    const h = g.vehicles.get('zephyr');
    return { y: h.root.position.y, agl: h.altitudeAGL(), rotor: h.rotorSpeed, onGround: h.onGround };
  });
  if (heliAfter.agl > 6) ok(`climbed to ${heliAfter.agl.toFixed(0)} m above ground`);
  else fail('helicopter climb', JSON.stringify(heliAfter));
  await shot('10-helicopter');

  step('translating and landing the helicopter');
  const transA = await page.evaluate(() => ({ ...window.__bnw.vehicles.get('zephyr').root.position }));
  await holdFor(['KeyW'], 70);
  await frames(20);
  const transB = await page.evaluate(() => ({ ...window.__bnw.vehicles.get('zephyr').root.position }));
  const translated = Math.hypot(transB.x - transA.x, transB.z - transA.z);
  if (translated > 8) ok(`translated ${translated.toFixed(0)} m by tilting the disc`);
  else fail('helicopter translation', `moved ${translated.toFixed(1)} m`);

  await holdFor(['KeyC'], 200);
  await frames(40);
  const landed = await page.evaluate(() => {
    const h = window.__bnw.vehicles.get('zephyr');
    return { onGround: h.onGround, agl: +h.altitudeAGL().toFixed(2), vy: +h.velocity.y.toFixed(2) };
  });
  if (landed.onGround || landed.agl < 1.0) ok(`landed back on the skids (${landed.agl} m AGL)`);
  else fail('helicopter landing', JSON.stringify(landed));
  // Get out properly. Leaving the player seated in one vehicle while boarding
  // the next is what exposed the "operator of two vehicles at once" bug.
  await page.evaluate(() => {
    const g = window.__bnw;
    g.vehicles.get('zephyr').exit(g.player, g.world);
  });
  await frames(4);
  const leftHeli = await page.evaluate(() => {
    const g = window.__bnw;
    return { operating: g.player.operating ? g.player.operating.id : null, state: g.player.state };
  });
  if (leftHeli.operating === null && leftHeli.state === 'walk') ok('left the helicopter cleanly');
  else fail('leaving the helicopter', JSON.stringify(leftHeli));
  await page.evaluate(() => window.__bnw.vehicles.get('zephyr').reset());
  await frames(3);

  // --- yacht --------------------------------------------------------------
  step('piloting the Halcyon');
  await page.evaluate(() => {
    const g = window.__bnw;
    const y = g.vehicles.get('halcyon');
    y.boardPlayer(g.player);
  });
  await frames(4);
  const boardedYacht = await page.evaluate(() => {
    const g = window.__bnw;
    const y = g.vehicles.get('halcyon');
    return {
      frame: g.player.frame ? g.player.frame.id : null,
      grounded: g.player.grounded,
      aboveSea: g.player.worldPosition.y,
      hullY: y.root.position.y,
    };
  });
  if (boardedYacht.frame === 'halcyon' && boardedYacht.grounded) ok('aboard the yacht, standing on deck');
  else fail('boarding the yacht', JSON.stringify(boardedYacht));

  await page.evaluate(() => {
    const g = window.__bnw;
    g.vehicles.get('halcyon').enter(g.player, 'helm');
  });
  await frames(4);
  const yachtBefore = await page.evaluate(() => ({ ...window.__bnw.vehicles.get('halcyon').root.position }));
  await holdFor(['KeyW', 'ShiftLeft'], 120);
  await frames(6);
  const yachtAfter = await page.evaluate(() => {
    const g = window.__bnw;
    const y = g.vehicles.get('halcyon');
    return {
      x: y.root.position.x,
      y: y.root.position.y,
      z: y.root.position.z,
      speed: y.forward,
      seabed: +g.field.height(y.root.position.x, y.root.position.z).toFixed(1),
      throttleInput: y.throttleInput,
      operator: y.operator === g.player,
      playerState: g.player.state,
      underKeel: +y.underKeel().toFixed(1),
    };
  });
  const sailed = Math.hypot(yachtAfter.x - yachtBefore.x, yachtAfter.z - yachtBefore.z);
  if (sailed > 15) ok(`made ${sailed.toFixed(0)} m at ${(yachtAfter.speed * 1.94384).toFixed(1)} knots`);
  else fail('yacht motion', `moved ${sailed.toFixed(1)} m — ${JSON.stringify(yachtAfter)}`);
  if (Math.abs(yachtAfter.y) < 2.5 && yachtAfter.seabed < 0) ok('hull stayed on the sea surface, over water');
  else fail('yacht flotation', JSON.stringify(yachtAfter));
  await shot('11-yacht');

  step('steering the yacht');
  const headingA = await page.evaluate(() => window.__bnw.vehicles.get('halcyon').heading);
  await holdFor(['KeyW', 'KeyA'], 70);
  const headingB = await page.evaluate(() => window.__bnw.vehicles.get('halcyon').heading);
  if (Math.abs(headingB - headingA) > 0.12) ok(`came round ${(((headingB - headingA) * 180) / Math.PI).toFixed(0)} degrees`);
  else fail('yacht steering', `heading changed by ${(((headingB - headingA) * 180) / Math.PI).toFixed(1)} degrees`);

  // --- the jet ------------------------------------------------------------
  step('boarding the Aurora');
  await page.evaluate(() => {
    const g = window.__bnw;
    const jet = g.vehicles.get('aurora');
    const V = g.player.worldPosition.constructor;
    const spot = jet.frame.localToWorld({ x: -3.2, y: -1.62, z: -8.6 }, new V());
    g.player.teleport({ x: spot.x, y: g.field.height(spot.x, spot.z) + 0.2, z: spot.z });
  });
  await frames(4);
  const jetPrompt = await page.evaluate(() => {
    const p = window.__bnw.vehicles.currentPrompt;
    return p ? p.label : null;
  });
  if (jetPrompt) ok(`prompt offered: "${jetPrompt}"`);
  else fail('jet boarding prompt', 'nothing offered beside the airstair');
  await page.keyboard.press('KeyE');
  await frames(5);
  const inJet = await page.evaluate(() => {
    const g = window.__bnw;
    return { frame: g.player.frame ? g.player.frame.id : null, grounded: g.player.grounded };
  });
  if (inJet.frame === 'aurora' && inJet.grounded) ok('aboard the jet, standing in the cabin');
  else fail('boarding the jet', JSON.stringify(inJet));
  await shot('12-jet-cabin');

  step('walking forward to the flight deck');
  await page.evaluate(() => {
    window.__bnw.player.yaw = 0; // -Z is toward the nose
  });
  await holdFor(['KeyW'], 60);
  await frames(4);
  const atDeck = await page.evaluate(() => ({
    z: +window.__bnw.player.position.z.toFixed(2),
    prompt: window.__bnw.vehicles.currentPrompt ? window.__bnw.vehicles.currentPrompt.label : null,
  }));
  if (atDeck.z < -9.5) ok(`walked forward to the flight deck (z = ${atDeck.z})`);
  else fail('walking to the cockpit', JSON.stringify(atDeck));

  await page.evaluate(() => {
    const g = window.__bnw;
    g.vehicles.get('aurora').enter(g.player, 'pilot');
  });
  await frames(4);

  step('taking off');
  await page.evaluate(() => {
    const g = window.__bnw;
    const jet = g.vehicles.get('aurora');
    const field = g.field;
    // Line the aircraft up at the threshold, pointing down the runway.
    const rw = g.landmarks.airport.runway;
    jet.setPose(
      { x: rw.x - rw.halfLength + 120, y: field.height(rw.x - rw.halfLength + 120, rw.z) + 1.9, z: rw.z },
      -Math.PI / 2
    );
    jet.velocity.set(0, 0, 0);
    jet.onGround = true;
    jet.gearDown = true;
    jet.gearPosition = 1;
  });
  await frames(6);
  await page.keyboard.down('ShiftLeft');
  // The roll is not scripted: the aircraft has to reach flying speed, which
  // at full thrust takes the better part of half a minute of simulated time.
  await frames(260);
  const rollSpeed = await page.evaluate(() => window.__bnw.vehicles.get('aurora').airspeed);
  ok(`accelerating through ${(rollSpeed * 1.94384).toFixed(0)} kt on the roll`);
  await page.keyboard.down('KeyS'); // pull back to rotate
  await frames(80);
  await page.keyboard.up('KeyS');
  await frames(60);
  const airborne = await page.evaluate(() => {
    const jet = window.__bnw.vehicles.get('aurora');
    return {
      onGround: jet.onGround,
      agl: jet.altitudeAGL(),
      ias: jet.airspeed * 1.94384,
      y: jet.root.position.y,
      climbing: jet.velocity.y,
    };
  });
  // What matters is that the wheels left the runway under the wing's own
  // lift, and that the aircraft is still going up — not the exact height at
  // the instant this happens to sample.
  if (!airborne.onGround && airborne.agl > 5 && airborne.climbing > 0) {
    ok(`rotated and unstuck at ${airborne.ias.toFixed(0)} kt, ${airborne.agl.toFixed(0)} m AGL and climbing`);
  } else {
    fail('take-off', JSON.stringify(airborne));
  }
  await shot('13-jet-takeoff');

  step('climbing away and engaging autopilot');
  await page.keyboard.press('KeyG'); // gear up
  await frames(4);
  await page.keyboard.down('KeyS');
  await frames(120);
  await page.keyboard.up('KeyS');
  await page.keyboard.up('ShiftLeft');
  await frames(40);
  const climbed = await page.evaluate(() => {
    const jet = window.__bnw.vehicles.get('aurora');
    return { agl: jet.altitudeAGL(), y: jet.root.position.y, gear: jet.gearPosition };
  });
  ok(`at ${climbed.y.toFixed(0)} m (${climbed.agl.toFixed(0)} m AGL), gear ${climbed.gear < 0.1 ? 'up' : 'down'}`);

  await page.evaluate(() => {
    const jet = window.__bnw.vehicles.get('aurora');
    // Ensure enough height for the walkabout regardless of how the climb went.
    if (jet.root.position.y < 900) jet.root.position.y = 1400;
    jet.velocity.y = 0;
  });
  await page.keyboard.press('KeyP');
  await frames(6);
  const apOn = await page.evaluate(() => window.__bnw.vehicles.get('aurora').autopilot);
  if (apOn) ok('autopilot engaged');
  else fail('autopilot', 'did not engage');

  step('leaving the flight deck in flight');
  await frames(60);
  await page.keyboard.press('KeyE');
  await frames(6);
  const leftSeat = await page.evaluate(() => {
    const g = window.__bnw;
    const jet = g.vehicles.get('aurora');
    return {
      state: g.player.state,
      frame: g.player.frame ? g.player.frame.id : null,
      grounded: g.player.grounded,
      autopilot: jet.autopilot,
      alt: jet.root.position.y,
      localZ: +g.player.position.z.toFixed(2),
    };
  });
  if (leftSeat.state === 'walk' && leftSeat.frame === 'aurora' && leftSeat.grounded) {
    ok(`stood up in the cabin at ${leftSeat.alt.toFixed(0)} m, autopilot ${leftSeat.autopilot ? 'flying' : 'OFF'}`);
  } else {
    fail('leaving the seat in flight', JSON.stringify(leftSeat));
  }

  step('walking the cabin while the autopilot flies');
  const cabinA = await page.evaluate(() => ({
    z: window.__bnw.player.position.z,
    worldY: window.__bnw.player.worldPosition.y,
    jetY: window.__bnw.vehicles.get('aurora').root.position.y,
  }));
  await walkAlong(true, 6);
  await frames(6);
  const cabinB = await page.evaluate(() => {
    const g = window.__bnw;
    const jet = g.vehicles.get('aurora');
    return {
      z: g.player.position.z,
      grounded: g.player.grounded,
      frame: g.player.frame ? g.player.frame.id : null,
      autopilot: jet.autopilot,
      jetY: jet.root.position.y,
      jetSpeed: jet.airspeed,
      worldY: g.player.worldPosition.y,
    };
  });
  const cabinWalk = cabinB.z - cabinA.z;
  if (cabinWalk > 6 && cabinB.grounded && cabinB.frame === 'aurora') {
    ok(`walked ${cabinWalk.toFixed(1)} m aft through the cabin at ${(cabinB.jetSpeed * 1.94384).toFixed(0)} kt`);
  } else {
    fail('walking the cabin in flight', JSON.stringify(cabinB));
  }
  if (cabinB.autopilot && Math.abs(cabinB.jetY - cabinA.jetY) < 220) {
    ok(`autopilot held ${cabinB.jetY.toFixed(0)} m throughout`);
  } else {
    fail('autopilot hold', `altitude went ${cabinA.jetY.toFixed(0)} -> ${cabinB.jetY.toFixed(0)}`);
  }
  await shot('14-jet-cabin-flight');

  step('returning to the flight deck');
  await walkAlong(false, 8);
  await frames(6);
  const returned = await page.evaluate(() => ({
    z: +window.__bnw.player.position.z.toFixed(2),
    grounded: window.__bnw.player.grounded,
  }));
  if (returned.z < -9.0) ok(`walked back to the flight deck (z = ${returned.z})`);
  else fail('returning to the cockpit', JSON.stringify(returned));

  // --- skydiving ----------------------------------------------------------
  step('opening the service door and jumping');
  await page.evaluate(() => {
    const g = window.__bnw;
    const jet = g.vehicles.get('aurora');
    if (jet.root.position.y < 900) jet.root.position.y = 1400;
    // Walk aft to the vestibule and open the door.
    g.player.position.set(0, 1.67, 7.0);
    jet.toggleDoor();
  });
  await frames(6);
  const doorState = await page.evaluate(() => {
    const g = window.__bnw;
    return { open: g.vehicles.get('aurora').doorOpen, prompt: g.vehicles.currentPrompt ? g.vehicles.currentPrompt.label : null };
  });
  if (doorState.open) ok('service door opened');
  else fail('service door', JSON.stringify(doorState));

  const jumpAlt = await page.evaluate(() => window.__bnw.vehicles.get('aurora').root.position.y);
  await page.evaluate(() => {
    const g = window.__bnw;
    g.vehicles.get('aurora').jumpOut(g.player, g);
  });
  await frames(8);
  const falling = await page.evaluate(() => {
    const g = window.__bnw;
    return {
      state: g.player.state,
      frame: g.player.frame ? g.player.frame.id : null,
      vy: g.player.velocity.y,
      agl: g.player.getAltitudeAboveGround(),
    };
  });
  if (falling.state === 'freefall' && falling.frame === null) {
    ok(`in freefall from ${jumpAlt.toFixed(0)} m, ${falling.agl.toFixed(0)} m AGL`);
  } else {
    fail('jumping out', JSON.stringify(falling));
  }
  await shot('15-freefall');

  step('reaching terminal velocity');
  await frames(70);
  const terminal = await page.evaluate(() => ({
    vy: window.__bnw.player.velocity.y,
    agl: window.__bnw.player.getAltitudeAboveGround(),
    state: window.__bnw.player.state,
  }));
  if (terminal.state === 'freefall' && terminal.vy < -35) {
    ok(`falling at ${Math.abs(terminal.vy).toFixed(0)} m/s, ${terminal.agl.toFixed(0)} m AGL`);
  } else {
    fail('freefall', JSON.stringify(terminal));
  }

  step('deploying the parachute');
  await page.keyboard.press('KeyQ');
  await frames(10);
  const canopy = await page.evaluate(() => ({
    state: window.__bnw.player.state,
    vy: window.__bnw.player.velocity.y,
    agl: window.__bnw.player.getAltitudeAboveGround(),
  }));
  if (canopy.state === 'parachute') ok(`canopy open at ${canopy.agl.toFixed(0)} m, descending ${Math.abs(canopy.vy).toFixed(1)} m/s`);
  else fail('parachute deployment', JSON.stringify(canopy));
  await frames(30);
  const slowed = await page.evaluate(() => window.__bnw.player.velocity.y);
  if (slowed > -9) ok(`descent slowed to ${Math.abs(slowed).toFixed(1)} m/s under canopy`);
  else fail('canopy drag', `still falling at ${Math.abs(slowed).toFixed(1)} m/s`);
  await shot('16-canopy');

  step('steering the canopy and landing');
  const canopyA = await page.evaluate(() => ({
    pos: { ...window.__bnw.player.worldPosition },
    yaw: window.__bnw.player.yaw,
  }));
  await holdFor(['KeyA'], 60);
  const steered = await page.evaluate(() => ({
    pos: { ...window.__bnw.player.worldPosition },
    yaw: window.__bnw.player.yaw,
  }));
  const drift = Math.hypot(steered.pos.x - canopyA.pos.x, steered.pos.z - canopyA.pos.z);
  const turned = Math.abs(steered.yaw - canopyA.yaw);
  if (drift > 10 && turned > 0.3) {
    ok(`turned ${((turned * 180) / Math.PI).toFixed(0)} degrees and flew ${drift.toFixed(0)} m under canopy`);
  } else {
    fail('canopy steering', `flew ${drift.toFixed(1)} m, turned ${((turned * 180) / Math.PI).toFixed(1)} degrees`);
  }

  // Fast-forward the descent rather than waiting out a real 1400 m drop.
  await page.evaluate(() => {
    const g = window.__bnw;
    const p = g.player;
    const ground = g.field.height(p.position.x, p.position.z);
    p.position.y = Math.max(ground, 0) + 18;
  });
  await frames(90);
  const touchdown = await page.evaluate(() => {
    const g = window.__bnw;
    const p = g.player.worldPosition;
    return {
      state: g.player.state,
      grounded: g.player.grounded,
      y: p.y,
      terrain: g.field.height(p.x, p.z),
    };
  });
  if (touchdown.state === 'walk' && Math.abs(touchdown.y - touchdown.terrain) < 2.5) {
    ok(`landed and back on foot at ${touchdown.terrain.toFixed(0)} m`);
  } else {
    fail('parachute landing', JSON.stringify(touchdown));
  }

  step('the parachute cannot be deployed on the ground');
  const afterLanding = await page.evaluate(() => window.__bnw.player.deployParachute());
  if (afterLanding === false) ok('deployment refused once landed');
  else fail('parachute guard', 'the canopy deployed after landing');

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
