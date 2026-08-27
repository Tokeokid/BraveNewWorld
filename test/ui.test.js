import test from 'node:test';
import assert from 'node:assert/strict';

import { headingToCssDegrees } from '../src/ui/WorldMap.js';

/**
 * The map's heading arrow.
 *
 * This shipped 180° out — the arrow pointed exactly away from the direction
 * the player was facing, which reads as the map being vaguely unreliable
 * rather than as a specific bug, and survives every screenshot review because
 * a backwards arrow looks just as plausible as a correct one.
 *
 * The convention being locked down here: the map draws +x to screen right and
 * +z to screen down, the player's forward vector is `(-sin yaw, -cos yaw)`,
 * and the arrow glyph points up at rest. Each case below states where the
 * player is looking in world terms and where the arrow must therefore point on
 * screen.
 */

/** Where a CSS `rotate(deg)` sends an up-pointing glyph, in screen axes. */
function arrowDirection(deg) {
  const t = (deg * Math.PI) / 180;
  // rotate() applied to (0, -1), in a y-down coordinate system.
  return { right: Math.sin(t), down: -Math.cos(t) };
}

/** Where the player is looking, in the same screen axes. */
function forwardDirection(yaw) {
  return { right: -Math.sin(yaw), down: -Math.cos(yaw) };
}

const CASES = [
  { yaw: 0, name: 'north (−z): arrow points up the screen' },
  { yaw: Math.PI / 2, name: 'west (−x): arrow points left' },
  { yaw: Math.PI, name: 'south (+z): arrow points down' },
  { yaw: -Math.PI / 2, name: 'east (+x): arrow points right' },
  { yaw: 0.7, name: 'an arbitrary bearing' },
  { yaw: -2.3, name: 'an arbitrary negative bearing' },
];

for (const c of CASES) {
  test(`map heading arrow — ${c.name}`, () => {
    const arrow = arrowDirection(headingToCssDegrees(c.yaw));
    const forward = forwardDirection(c.yaw);
    assert.ok(
      Math.abs(arrow.right - forward.right) < 1e-9 && Math.abs(arrow.down - forward.down) < 1e-9,
      `arrow (${arrow.right.toFixed(3)}, ${arrow.down.toFixed(3)}) ` +
        `must match forward (${forward.right.toFixed(3)}, ${forward.down.toFixed(3)})`
    );
  });
}

test('map heading arrow is never merely inverted', () => {
  // The specific failure that shipped: a constant 180° offset satisfies no
  // case, but it is the easiest thing to reintroduce, so name it explicitly.
  for (const c of CASES) {
    const wrong = arrowDirection(180 - (c.yaw * 180) / Math.PI);
    const forward = forwardDirection(c.yaw);
    const matches = Math.abs(wrong.right - forward.right) < 1e-9 && Math.abs(wrong.down - forward.down) < 1e-9;
    assert.equal(matches, false, 'the old 180-yaw formula must not be considered correct');
  }
});
