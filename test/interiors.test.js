import test from 'node:test';
import assert from 'node:assert/strict';

import { TrainCar, CAR_LENGTH, createTrainMaterials } from '../src/vehicles/TrainCar.js';
import { InteriorCollider } from '../src/platform/InteriorCollider.js';
import { PLAYER } from '../src/core/Config.js';

/**
 * Interior layouts are authored by hand, and the failure mode is subtle: a
 * table 10 cm too wide leaves a gap the player cannot fit through, which in
 * play feels like the controls have stopped working rather than like an
 * obstruction. These tests walk each carriage end to end so a blocked aisle
 * is a build failure, not something a human has to happen to notice.
 */

const LAYOUTS = ['locomotive', 'seating', 'dining', 'bar', 'sleeper', 'suite', 'observation', 'service'];

const materials = createTrainMaterials();
const HALF = CAR_LENGTH / 2;

function makeCar(layout) {
  return new TrainCar({
    id: `test-${layout}`,
    name: layout,
    world: { field: { height: () => 0 } },
    materials,
    layout,
    index: 0,
  });
}

for (const layout of LAYOUTS) {
  test(`the ${layout} carriage has a straight aisle end to end`, () => {
    // The decisive property. A flood fill only proves *some* route exists;
    // the player walks in a straight line, so the aisle must be straight, and
    // must line up with the gangway aperture between carriages.
    const car = makeCar(layout);
    const aisle = car.interior.findStraightAisle(-HALF - 0.8, HALF + 0.8, {
      y: 1.2,
      radius: PLAYER.RADIUS,
      height: PLAYER.HEIGHT,
      stepHeight: PLAYER.STEP_HEIGHT,
      xMin: -0.8,
      xMax: 0.8,
    });
    assert.ok(aisle !== null, `the ${layout} carriage has no straight aisle a player can walk down`);
    assert.ok(
      Math.abs(aisle) < 0.7,
      `the ${layout} aisle at x=${aisle.toFixed(2)} does not line up with the gangway`
    );
  });

  test(`the ${layout} carriage can be walked end to end`, () => {
    const car = makeCar(layout);
    const result = car.interior.findWalkable(
      { x: 0, z: -HALF - 0.6 },
      { x: 0, z: HALF + 0.6 },
      { y: 1.2, radius: PLAYER.RADIUS, height: PLAYER.HEIGHT, stepHeight: PLAYER.STEP_HEIGHT }
    );
    assert.ok(
      result.reachable,
      `no walkable route through the ${layout} carriage (explored ${result.visited} of ${result.cells} cells)`
    );
  });
}

test('every carriage has a floor under the gangway at both ends', () => {
  for (const layout of LAYOUTS) {
    const car = makeCar(layout);
    for (const z of [-HALF - 1.0, HALF + 1.0]) {
      const floor = car.interior.floorUnder(0, z, 1.6, PLAYER.RADIUS);
      assert.ok(
        floor !== null,
        `${layout} carriage has no floor at the gangway (z = ${z.toFixed(1)}); the player would fall through`
      );
    }
  }
});

test('carriage interiors keep the player inside the shell', () => {
  const car = makeCar('lounge');
  assert.ok(car.interior.bounds.length > 0, 'a carriage must define a confinement volume');
  assert.ok(car.interior.isInsideBounds({ x: 0, y: 1.5, z: 0 }), 'the middle of the car should be inside');
  assert.ok(!car.interior.isInsideBounds({ x: 12, y: 1.5, z: 0 }), 'a point beside the track should be outside');
});

test('the walkability check rejects a genuinely blocked room', () => {
  // Guards the test itself: a checker that always returns true proves nothing.
  const blocked = new InteriorCollider();
  blocked.addFloor(0, 0, 4, 20, 0);
  blocked.addBounds({ x: 0, y: 1.5, z: 0, sx: 4, sy: 3, sz: 20 });
  blocked.addBox({ x: 0, y: 1.2, z: 0, sx: 4, sy: 2.4, sz: 0.4, kind: 'wall' });

  const result = blocked.findWalkable(
    { x: 0, z: -8 },
    { x: 0, z: 8 },
    { y: 0, radius: PLAYER.RADIUS, height: PLAYER.HEIGHT, stepHeight: PLAYER.STEP_HEIGHT }
  );
  assert.equal(result.reachable, false, 'a full-width bulkhead must block the route');

  // And opening a doorway in it must restore the route.
  const open = new InteriorCollider();
  open.addFloor(0, 0, 4, 20, 0);
  open.addBounds({ x: 0, y: 1.5, z: 0, sx: 4, sy: 3, sz: 20 });
  open.addBox({ x: -1.5, y: 1.2, z: 0, sx: 1.0, sy: 2.4, sz: 0.4, kind: 'wall' });
  open.addBox({ x: 1.5, y: 1.2, z: 0, sx: 1.0, sy: 2.4, sz: 0.4, kind: 'wall' });

  const opened = open.findWalkable(
    { x: 0, z: -8 },
    { x: 0, z: 8 },
    { y: 0, radius: PLAYER.RADIUS, height: PLAYER.HEIGHT, stepHeight: PLAYER.STEP_HEIGHT }
  );
  assert.equal(opened.reachable, true, 'a doorway must be passable');
});
