/**
 * Collapses the single-file build into one self-contained HTML document.
 *
 *   npx vite build --config vite.config.single.js && node scripts/bundle-single.mjs
 *
 * The output is a page fragment — no <!doctype>, <html>, <head> or <body> — so
 * it can be dropped straight into a host that supplies its own skeleton, and it
 * is equally valid pasted into a bare .html file since browsers imply those
 * elements anyway. Everything the game needs is inlined: no network request is
 * made after the document loads, which is what lets it run from a file:// URL
 * or inside a strict content-security policy that forbids external hosts.
 *
 * Written to `dist-single/brave-new-world.html`.
 */

import { readFile, writeFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'dist-single');

const assets = await readdir(join(DIST, 'assets'));
const jsName = assets.find((f) => f.endsWith('.js'));
const cssName = assets.find((f) => f.endsWith('.css'));
if (!jsName || !cssName) {
  throw new Error(`expected one .js and one .css in dist-single/assets, found: ${assets.join(', ')}`);
}

const js = await readFile(join(DIST, 'assets', jsName), 'utf8');
const css = await readFile(join(DIST, 'assets', cssName), 'utf8');
const html = await readFile(join(DIST, 'index.html'), 'utf8');

// Lift the body of the built page: the app root, the loading screen and the
// <noscript> notice, minus the module <script> tag we are about to inline.
const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
if (!bodyMatch) throw new Error('could not find <body> in the built index.html');
const markup = bodyMatch[1].replace(/<script\b[\s\S]*?<\/script>/gi, '').trim();

/**
 * A bare `</script>` anywhere in the bundle would close the inline tag early
 * and dump the rest of the game into the document as text. Escaping the slash
 * is inert inside a JS string literal and impossible elsewhere in valid JS, so
 * this is safe as well as necessary.
 */
const inlineSafe = (code) => code.replace(/<\/script/gi, '<\\/script');

const page = `<title>Brave New World</title>
<meta name="description" content="A 3D open-world luxury travel sandbox that runs entirely in the browser." />
<style>
/* The shell. The game ships its own UI styling below this block; all this does
   is give the canvas the whole viewport and paint a ground so the page never
   borrows a host theme's background. Single-theme on purpose — the world has
   its own time of day and does not follow the reader's colour scheme. */
html, body {
  height: 100%;
  margin: 0;
  padding: 0;
  overflow: hidden;
  background: #0d1b2a;
  color: #e6edf5;
  overscroll-behavior: none;
}
#app { position: fixed; inset: 0; }
#app canvas { display: block; width: 100%; height: 100%; touch-action: none; }
.unsupported {
  position: fixed;
  inset: 0;
  display: grid;
  place-content: center;
  gap: 0.75rem;
  padding: 2rem;
  text-align: center;
  background: #0d1b2a;
  font: 400 1rem/1.6 ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif;
  color: #8fa3b8;
}
.unsupported h2 {
  margin: 0;
  font-size: 1.375rem;
  font-weight: 600;
  letter-spacing: 0.01em;
  color: #e8c07d;
  text-wrap: balance;
}
.unsupported p { margin: 0; max-width: 34rem; }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.001ms !important; transition-duration: 0.001ms !important; }
}
${css}
</style>

${markup}

<script type="module">
${inlineSafe(js)}
</script>

<script>
// WebGL2 is the one hard requirement, and a silent black rectangle is a bad way
// to communicate that. If the game has not replaced the loading screen shortly
// after boot and the browser cannot give us a context, say so plainly.
(function () {
  var ok = false;
  try {
    ok = !!document.createElement('canvas').getContext('webgl2');
  } catch (e) {
    ok = false;
  }
  if (ok) return;
  var el = document.createElement('div');
  el.className = 'unsupported';
  el.innerHTML =
    '<h2>This browser cannot run the world</h2>' +
    '<p>Brave New World needs WebGL2, which this browser has either disabled or does not support. ' +
    'Enabling hardware acceleration in your browser settings usually restores it.</p>';
  document.body.appendChild(el);
})();
</script>
`;

const out = join(DIST, 'brave-new-world.html');
await writeFile(out, page, 'utf8');
console.log(`wrote ${out} — ${(Buffer.byteLength(page) / 1024).toFixed(0)} kB`);
