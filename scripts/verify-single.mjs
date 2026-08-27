/**
 * Verifies the single-file bundle in the environment it will actually be
 * hosted in: an iframe with no `allow="pointer-lock"` permission.
 *
 *   node scripts/verify-single.mjs
 *
 * That framing is the whole point of the test. Loading the page top-level would
 * pass trivially — pointer lock works there — and would tell us nothing about
 * whether free look survives the sandbox. So the harness embeds the game in a
 * deliberately unprivileged frame, then checks that the drag fallback engages
 * and that dragging genuinely turns the camera.
 */

import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FILE = join(ROOT, 'dist-single', 'brave-new-world.html');

const game = await readFile(FILE, 'utf8');

const HOST = `<!doctype html><html><head><style>
  html,body{margin:0;height:100%;background:#000}
  iframe{border:0;width:100vw;height:100vh;display:block}
</style></head><body>
  <iframe id="f" src="/game.html" sandbox="allow-scripts allow-same-origin"></iframe>
</body></html>`;

const server = createServer(async (req, res) => {
  if (req.url.startsWith('/game.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(game);
  } else {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(HOST);
  }
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;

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

const errors = [];
let lockRefusals = 0;
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  // Chrome logs an error every time the sandboxed frame is denied the pointer.
  // That refusal is the condition under test, so counting it as a defect would
  // mean this harness can never pass. Tally it instead.
  if (/pointer lock/i.test(m.text())) {
    lockRefusals++;
    return;
  }
  errors.push(m.text());
});
page.on('pageerror', (e) => errors.push(String(e)));

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
};

console.log('loading the bundle inside an unprivileged iframe…');
await page.goto(`http://localhost:${port}/`, { waitUntil: 'domcontentloaded' });

const frame = page.frame({ url: /game\.html/ }) || page.frames().find((f) => f !== page.mainFrame());
await frame.waitForFunction(() => window.__bnw && window.__bnw.state !== 'loading', null, { timeout: 300000 });

const frames = async (n, timeout = 180000) => {
  const start = await frame.evaluate(() => window.__bnw._frameId);
  await frame.waitForFunction(([f, c]) => window.__bnw._frameId - f >= c, [start, n], { timeout, polling: 60 });
};

// `renderer.info.render` is reset at the start of every render, so it only
// carries a meaningful count once some frames have actually gone through.
await frames(3);

const status = await frame.evaluate(() => ({
  state: window.__bnw.state,
  vehicles: window.__bnw.vehicles.vehicles.length,
  train: !!window.__bnw.train,
  draws: window.__bnw.engine.renderer.info.render.calls,
}));
check('world reaches playing state', status.state === 'playing', `state=${status.state}`);
check('vehicles built', status.vehicles >= 4, `${status.vehicles} vehicles`);
check('train running', status.train === true);
check('scene renders', status.draws > 0, `${status.draws} draw calls`);

// The click that would normally grab the pointer. In this frame the request is
// refused, which is what should arm the fallback.
await page.mouse.click(640, 360);
await frames(5);
const armed = await frame.evaluate(() => window.__bnw.input.dragLook);
check('drag-look fallback armed when pointer lock is refused', armed === true);

// Drag across the viewport and confirm the view actually turns.
const before = await frame.evaluate(() => window.__bnw.player.yaw);
await page.mouse.move(640, 360);
await page.mouse.down();
for (let i = 1; i <= 12; i++) await page.mouse.move(640 + i * 20, 360);
await page.mouse.up();
await frames(5);
const after = await frame.evaluate(() => window.__bnw.player.yaw);
check('dragging turns the camera', Math.abs(after - before) > 0.05, `yaw ${before.toFixed(3)} → ${after.toFixed(3)}`);

// Walking must still work — keyboard reaches the frame without pointer lock.
const from = await frame.evaluate(() => ({ ...window.__bnw.player.worldPosition }));
await page.keyboard.down('KeyW');
await frames(45);
await page.keyboard.up('KeyW');
const to = await frame.evaluate(() => ({ ...window.__bnw.player.worldPosition }));
const moved = Math.hypot(to.x - from.x, to.z - from.z);
check('W walks the player', moved > 1, `${moved.toFixed(2)} m`);

// The train is the headline feature; make sure teleporting aboard works here.
await frame.evaluate(() => window.__bnw.teleportToTrain());
await frames(20);
const aboard = await frame.evaluate(() => {
  const car = window.__bnw.train.carContaining(window.__bnw.player);
  return { car: car ? car.name : null, speed: window.__bnw.train.speed };
});
check('T boards the moving train', aboard.car !== null, `${aboard.car} at ${(aboard.speed * 3.6).toFixed(0)} km/h`);

await page.screenshot({ path: join(ROOT, 'screenshots', '30-embedded.png') });
check('no unexpected console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`  note  pointer lock refused ${lockRefusals}× by the sandbox, as expected`);

await browser.close();
server.close();

console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
