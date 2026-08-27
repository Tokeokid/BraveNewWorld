/**
 * Verifies that the locomotive's cab can actually be driven.
 *
 *   npm run build && node scripts/verify-train-cab.mjs
 *
 * The cab and the driver's seat were modelled from the start, but nothing ever
 * offered the seat, so it could be looked at and never used — which reads as
 * "I couldn't get the train to start".
 *
 * Note how the throttle response is measured. Under software rendering, with a
 * lit carriage interior in view, this scene runs at well under one frame per
 * second, so waiting on rendered frames to accumulate six seconds of simulated
 * time takes minutes of wall clock and times out. The interaction itself is
 * exercised through real key presses, but the throttle behaviour is measured by
 * stepping the simulation directly — same code path, no renderer in the way.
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
    const u = new URL(req.url, 'http://localhost');
    let p = normalize(decodeURIComponent(u.pathname));
    if (p === '/' || p.endsWith('/')) p += 'index.html';
    res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream' }).end(await readFile(join(DIST, p)));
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
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
await page.goto(`http://localhost:${port}/`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__bnw && window.__bnw.state !== 'loading', null, { timeout: 300000 });

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
};

// Put the player in the cab, standing at the driving position.
const aboard = await page.evaluate(() => {
  const g = window.__bnw;
  const loco = g.train.cars[0];
  loco.setInteriorVisible(true);
  loco.boardPlayer(g.player, -6);
  g.player.position.set(-0.89, g.player.position.y, -7.3);
  const car = g.train.carContaining(g.player);
  return { car: car ? car.name : null };
});
check('aboard the locomotive', aboard.car === 'Locomotive', JSON.stringify(aboard));

// The prompt has to be offered before any of this is reachable in play.
const prompt = await page.evaluate(() => {
  const p = window.__bnw.vehicles.currentPrompt;
  return p ? { id: p.spec.id, label: p.spec.label } : null;
});
check('the cab offers its controls', !!prompt && prompt.id === 'drive', JSON.stringify(prompt));

/**
 * Presses a key and waits for the game to actually act on it.
 *
 * Input is consumed in the frame loop, and this scene runs at well under one
 * frame per second under software rendering — so reading state straight after
 * a key press reads it before the press has been seen, and a working control
 * looks broken.
 */
const pressAndSettle = async (key, condition) => {
  await page.keyboard.press(key);
  await page.waitForFunction(condition, null, { timeout: 120000, polling: 100 });
};

await pressAndSettle('KeyE', () => window.__bnw.train.manual === true);
const driving = await page.evaluate(() => ({
  manual: window.__bnw.train.manual,
  operator: window.__bnw.train.cars[0].operator === window.__bnw.player,
  seat: window.__bnw.player.seat ? window.__bnw.player.seat.id : null,
}));
check('E takes the controls', driving.manual && driving.operator && driving.seat === 'driver', JSON.stringify(driving));

/** Steps the train's own update loop with a stubbed input, and reports speed. */
const drive = (held, seconds) =>
  page.evaluate(
    ({ held, seconds }) => {
      const g = window.__bnw;
      const input = { isDown: (a) => held.includes(a) };
      const dt = 1 / 60;
      for (let i = 0; i < Math.round(seconds * 60); i++) {
        g.train.handleInput(input, dt);
        g.train.update(dt, g);
      }
      return { speed: +g.train.speed.toFixed(2), notch: +g.train.driverThrottle.toFixed(2) };
    },
    { held, seconds }
  );

const start = await page.evaluate(() => +window.__bnw.train.speed.toFixed(2));
const braked = await drive(['back'], 8);
check('closing the regulator slows the train', braked.speed < start - 1, `${start} → ${braked.speed} m/s, notch ${braked.notch}`);

const opened = await drive(['forward'], 12);
check('opening it accelerates again', opened.speed > braked.speed + 1, `${braked.speed} → ${opened.speed} m/s, notch ${opened.notch}`);

// A driven train must still obey its own acceleration limits, not teleport.
check('acceleration stays physical', opened.speed <= 27.5, `${opened.speed} m/s vs 27 m/s cruise`);

// Hand back and confirm the timetable takes over without stopping the train.
await pressAndSettle('KeyE', () => window.__bnw.train.manual === false);
const handed = await page.evaluate(() => ({
  manual: window.__bnw.train.manual,
  state: window.__bnw.player.state,
  operator: window.__bnw.train.cars[0].operator === window.__bnw.player,
}));
check(
  'E hands the controls back and stands the driver up',
  handed.manual === false && handed.state !== 'seated' && !handed.operator,
  JSON.stringify(handed)
);

const before = await page.evaluate(() => window.__bnw.train.distance);
const after = await page.evaluate(() => {
  const g = window.__bnw;
  for (let i = 0; i < 240; i++) g.train.update(1 / 60, g);
  return g.train.distance;
});
check('the train keeps running once the driver leaves', Math.abs(after - before) > 5, `advanced ${(after - before).toFixed(1)} m`);

// Leaving the cab by any route other than the interaction must also hand back.
// `Player.teleport` and `recover` release vehicle control without knowing the
// Train class exists, so a latched flag would strand the train in manual at a
// frozen throttle — running the loop for ever, ignoring stations, with nobody
// aboard. Take the controls again and walk out the other way.
const stranded = await page.evaluate(() => {
  const g = window.__bnw;
  const loco = g.train.cars[0];
  loco.boardPlayer(g.player, -6);
  g.player.position.set(-0.89, g.player.position.y, -7.3);
  loco.enter(g.player, 'driver');
  g.train.takeManualControl();
  const engaged = g.train.manual;

  // Open the map and teleport away, exactly as pressing M then a marker does.
  const dest = g.destinations.find((d) => d.id === 'desert');
  g.teleportTo(dest);
  for (let i = 0; i < 30; i++) g.train.update(1 / 60, g);

  return { engaged, manual: g.train.manual, operator: loco.operator !== null };
});
check(
  'teleporting away mid-drive hands the train back',
  stranded.engaged === true && stranded.manual === false && !stranded.operator,
  JSON.stringify(stranded)
);

// And it must be back on the timetable, not stuck at the driver's last notch.
const resumed = await page.evaluate(() => {
  const g = window.__bnw;
  const before = g.train.distance;
  for (let i = 0; i < 600; i++) g.train.update(1 / 60, g);
  return { advanced: +(g.train.distance - before).toFixed(1), next: g.train.nextStation?.name ?? null };
});
check('and resumes serving stations', resumed.next !== null && resumed.advanced !== 0, JSON.stringify(resumed));

check('no console errors', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close();
server.close();
console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
