import test from 'node:test';
import assert from 'node:assert/strict';

import { TerrainField } from '../src/world/TerrainField.js';
import { registerRoutes } from '../src/world/Routes.js';
import { PLACES, WORLD } from '../src/core/Config.js';
import { PLATFORM_OFFSET, PLATFORM_WIDTH } from '../src/world/Structures.js';
import { CAR_WIDTH } from '../src/vehicles/TrainCar.js';

/**
 * World generation is a pure function of the seed, so it can be verified
 * headlessly — no browser, no WebGL. These tests protect the properties the
 * gameplay actually depends on: that the airport is flat enough to take off
 * from, that the railway's grades are climbable, that the marina holds water,
 * and that every biome is genuinely present somewhere in the world.
 */

function buildField() {
  const field = new TerrainField(WORLD.SEED);
  registerRoutes(field);
  field.bake();
  return field;
}

const field = buildField();

test('terrain height is deterministic', () => {
  const a = field.height(123.5, -456.25);
  const b = field.height(123.5, -456.25);
  assert.equal(a, b);
  const fresh = buildField();
  assert.ok(Math.abs(fresh.height(123.5, -456.25) - a) < 1e-9, 'rebuild must reproduce the same world');
});

test('there is a landmass surrounded by ocean', () => {
  assert.ok(field.height(0, 0) > WORLD.SEA_LEVEL, 'island centre should be land');
  const corner = field.height(WORLD.HALF - 200, WORLD.HALF - 200);
  assert.ok(corner < WORLD.SEA_LEVEL, `far corner should be ocean, got ${corner.toFixed(1)}`);
  assert.ok(field.height(0, 7600) < WORLD.SEA_LEVEL, 'south edge should be open water');
});

test('named places sit on appropriate ground', () => {
  const landPlaces = ['city', 'airport', 'mountains', 'forest', 'desert', 'plains', 'observatory', 'lighthouse'];
  for (const key of landPlaces) {
    const p = PLACES[key];
    const h = field.height(p.x, p.z);
    assert.ok(h > WORLD.SEA_LEVEL, `${p.name} should be above sea level, got ${h.toFixed(1)}`);
  }
  const marina = PLACES.marina;
  assert.ok(field.height(marina.x, marina.z) < WORLD.SEA_LEVEL, 'the marina basin must hold water');
});

test('the airport runway is flat enough to operate from', () => {
  const p = PLACES.airport;
  let min = Infinity;
  let max = -Infinity;
  for (let i = -1300; i <= 1300; i += 25) {
    for (let j = -260; j <= 260; j += 65) {
      const h = field.height(p.x + i, p.z + j);
      min = Math.min(min, h);
      max = Math.max(max, h);
    }
  }
  assert.ok(max - min < 2.5, `runway relief should be under 2.5 m, got ${(max - min).toFixed(2)} m`);
  assert.ok(min > WORLD.SEA_LEVEL + 3, 'the airfield must be well clear of the sea');
});

test('the city plate is level', () => {
  const p = PLACES.city;
  let min = Infinity;
  let max = -Infinity;
  for (let i = -560; i <= 560; i += 40) {
    for (let j = -460; j <= 460; j += 40) {
      const h = field.height(p.x + i, p.z + j);
      min = Math.min(min, h);
      max = Math.max(max, h);
    }
  }
  assert.ok(max - min < 3.5, `city relief should be under 3.5 m, got ${(max - min).toFixed(2)} m`);
});

test('mountains reach a meaningful altitude', () => {
  let peak = -Infinity;
  for (let x = 500; x <= 4500; x += 60) {
    for (let z = -5000; z <= -1800; z += 60) {
      peak = Math.max(peak, field.height(x, z));
    }
  }
  assert.ok(peak > 620, `the range should exceed 620 m, got ${peak.toFixed(0)} m`);
});

test('roads stay above water and within their grade limit', () => {
  for (const path of field.paths.paths) {
    if (path.type !== 'road') continue;
    let worstGrade = 0;
    for (let i = 0; i < path.nodes.length - 1; i++) {
      const a = path.nodes[i];
      const b = path.nodes[i + 1];
      assert.ok(a.y >= path.minElevation - 0.01, `${path.id} node ${i} dipped to ${a.y.toFixed(2)}`);
      worstGrade = Math.max(worstGrade, Math.abs(b.y - a.y) / path.spacing);
    }
    assert.ok(
      worstGrade <= path.maxGrade * 1.2 + 1e-6,
      `${path.id} grade ${(worstGrade * 100).toFixed(1)}% exceeds limit ${(path.maxGrade * 100).toFixed(1)}%`
    );
  }
});

test('the railway holds a gentle, closed, continuous grade', () => {
  const rail = field.paths.get('mainLine');
  assert.ok(rail, 'the main line should exist');
  assert.ok(rail.closed, 'the main line must be a closed loop');
  assert.ok(rail.length > 18000, `rail loop should be a long circuit, got ${rail.length.toFixed(0)} m`);

  let worstGrade = 0;
  for (let i = 0; i < rail.nodes.length; i++) {
    const a = rail.nodes[i];
    const b = rail.nodes[(i + 1) % rail.nodes.length];
    assert.ok(a.y >= rail.minElevation - 0.01, `rail node ${i} dipped to ${a.y.toFixed(2)}`);
    worstGrade = Math.max(worstGrade, Math.abs(b.y - a.y) / rail.spacing);
  }
  assert.ok(worstGrade <= rail.maxGrade * 1.25 + 1e-6, `rail grade ${(worstGrade * 100).toFixed(2)}% too steep`);
});

test('the rail loop wraps without a seam', () => {
  const rail = field.paths.get('mainLine');
  const start = rail.pointAt(0);
  const wrapped = rail.pointAt(rail.length);
  assert.ok(Math.hypot(start.x - wrapped.x, start.z - wrapped.z) < 25, 'looping past the end must return to the start');
  // Sampling all the way round must never produce a discontinuity.
  let prev = rail.pointAt(0);
  for (let d = 8; d <= rail.length; d += 8) {
    const p = rail.pointAt(d);
    const step = Math.hypot(p.x - prev.x, p.z - prev.z);
    assert.ok(step < 30, `discontinuity of ${step.toFixed(1)} m at ${d.toFixed(0)} m along the line`);
    prev = p;
  }
});

test('the terrain carries the road surface', () => {
  // A point on the carriageway must match the baked road elevation, which is
  // what proves cars drive on real terrain rather than on a decal laid over it.
  //
  // The tolerance covers level crossings. Where road and rail meet, the two
  // surfaces are averaged, and each is independently grade-limited, so they
  // converge to a few metres apart rather than exactly. A heightfield has no
  // way to express one route bridging over another; see the known limitations
  // in the README.
  for (const id of ['coastLoop', 'mainLine']) {
    const path = field.paths.get(id);
    let worst = 0;
    let worstAt = 0;
    for (let d = 0; d < path.length; d += 17) {
      const p = path.pointAt(d);
      const error = Math.abs(field.height(p.x, p.z) - p.y);
      if (error > worst) {
        worst = error;
        worstAt = d;
      }
    }
    assert.ok(worst < 7, `${id} surface deviates by ${worst.toFixed(2)} m at ${worstAt.toFixed(0)} m along it`);
  }
});

test('routes away from crossings sit exactly on the terrain', () => {
  // Away from junctions there is no excuse for any deviation at all.
  const path = field.paths.get('mainLine');
  const others = field.paths.paths.filter((p) => p !== path);
  let checked = 0;
  for (let d = 0; d < path.length; d += 23) {
    const p = path.pointAt(d);
    const nearOther = others.some((o) =>
      o.nodes.some((n) => Math.hypot(n.x - p.x, n.z - p.z) < o.halfWidth + o.shoulder + 40)
    );
    if (nearOther) continue;
    checked++;
    const error = Math.abs(field.height(p.x, p.z) - p.y);
    assert.ok(error < 0.35, `railhead deviates ${error.toFixed(2)} m at ${d.toFixed(0)} m, clear of any crossing`);
  }
  assert.ok(checked > 100, 'expected most of the line to be clear of crossings');
});

test('earthworks stay within believable limits', () => {
  // Average cut and fill is the honest measure: a route that mostly hugs the
  // ground with a couple of deep passes is realistic, one that floats on a
  // continuous embankment is not.
  for (const path of field.paths.paths) {
    let total = 0;
    let worst = 0;
    for (const node of path.nodes) {
      const d = Math.abs(node.cut);
      total += d;
      if (d > worst) worst = d;
    }
    const avg = total / path.nodes.length;
    assert.ok(avg < 22, `${path.id} averages ${avg.toFixed(1)} m of cut/fill along its whole length`);
    assert.ok(worst < 160, `${path.id} has a ${worst.toFixed(0)} m cutting`);
  }
});

test('deep cuttings open out into passes rather than slots', () => {
  // A cutting's blend must widen with its depth, otherwise the terrain shows
  // a vertical-walled trench where the route crosses a ridge.
  const rail = field.paths.get('mainLine');
  let deepest = null;
  for (const node of rail.nodes) {
    if (!deepest || Math.abs(node.cut) > Math.abs(deepest.cut)) deepest = node;
  }
  assert.ok(deepest, 'the rail line should have nodes');
  if (Math.abs(deepest.cut) < 25) return; // nothing deep enough to matter

  // Walk out perpendicular to the track and check the wall is not a cliff.
  const idx = rail.nodes.indexOf(deepest);
  const next = rail.nodes[(idx + 1) % rail.nodes.length];
  const dx = -(next.z - deepest.z);
  const dz = next.x - deepest.x;
  const len = Math.hypot(dx, dz) || 1;
  const step = 25;
  let maxSlope = 0;
  let prev = field.height(deepest.x, deepest.z);
  for (let o = step; o <= 300; o += step) {
    const h = field.height(deepest.x + (dx / len) * o, deepest.z + (dz / len) * o);
    maxSlope = Math.max(maxSlope, Math.abs(h - prev) / step);
    prev = h;
  }
  assert.ok(maxSlope < 1.35, `cutting wall rises at ${(maxSlope * 100).toFixed(0)}%, which reads as a slot`);
});

test('through routes keep off reserved surfaces', () => {
  // The requirement is that the highway and railway never run *on* the runway
  // or across the harbour basin, and keep a real margin from them. The planner
  // treats ground within ~143 m of a reserved surface as impassable for
  // through routes; the bound here is looser only to absorb the 96 m route
  // grid's quantisation.
  for (const id of ['mainLine', 'coastLoop']) {
    const path = field.paths.get(id);
    for (const node of path.nodes) {
      for (const zone of field.hardZones) {
        const outside = field.zoneDistance(zone, node.x, node.z);
        assert.ok(
          outside > 100,
          `${id} runs on reserved surface "${zone.id}" at ${node.x.toFixed(0)}, ${node.z.toFixed(0)} ` +
            `(${outside.toFixed(0)} m from its edge)`
        );
      }
    }
  }
});

test('the runway is long enough and clear enough to fly from', () => {
  const p = PLACES.airport;
  // Walk the centreline and confirm a continuous flat strip.
  let usable = 0;
  const base = field.height(p.x, p.z);
  for (let i = -1400; i <= 1400; i += 20) {
    const h = field.height(p.x + i, p.z);
    if (Math.abs(h - base) < 1.5) usable += 20;
  }
  assert.ok(usable > 2400, `only ${usable} m of usable runway centreline`);
});

test('every biome exists somewhere in the world', () => {
  const totals = { ocean: 0, beach: 0, grass: 0, forest: 0, desert: 0, rock: 0, snow: 0 };
  let samples = 0;
  for (let x = -6500; x <= 6500; x += 130) {
    for (let z = -6500; z <= 6500; z += 130) {
      const s = field.surface(x, z);
      for (const k of Object.keys(totals)) totals[k] += s.weights[k];
      samples++;
    }
  }
  for (const k of Object.keys(totals)) {
    const share = totals[k] / samples;
    assert.ok(share > 0.004, `biome "${k}" is essentially absent (share ${(share * 100).toFixed(2)}%)`);
  }
});

test('biome transitions are continuous, never gridded', () => {
  // Walking a straight line, no single step may swap the dominant biome by a
  // large weight jump — that is what a hard tile boundary would look like.
  let worst = 0;
  let prev = null;
  for (let x = -4200; x <= 4200; x += 12) {
    const s = field.surface(x, 900);
    const w = { ...s.weights };
    if (prev) {
      for (const k of Object.keys(w)) worst = Math.max(worst, Math.abs(w[k] - prev[k]));
    }
    prev = w;
  }
  assert.ok(worst < 0.2, `biome weights jumped by ${worst.toFixed(3)} between adjacent samples`);
});

test('surface normals are unit length and sane', () => {
  for (let i = 0; i < 200; i++) {
    const x = (i * 137.5) % 8000 - 4000;
    const z = (i * 311.7) % 8000 - 4000;
    const n = field.normal(x, z);
    const len = Math.hypot(n.x, n.y, n.z);
    assert.ok(Math.abs(len - 1) < 1e-6, `normal not unit length at ${x},${z}`);
    assert.ok(n.y > 0, 'terrain normals must point upward');
  }
});

test('every route leg was solved by the planner', () => {
  // A failed leg silently degrades to a straight line, which is how the coast
  // highway once ended up laid across the runway. Zero is the only acceptable
  // value here.
  const fresh = new TerrainField(WORLD.SEED);
  const result = registerRoutes(fresh);
  assert.equal(result.planningFailures, 0, 'the route planner fell back to straight lines');
});

test('the runway is clear of levelled-zone scatter', () => {
  // Scatter rejects any point whose levelled-zone influence exceeds 0.12.
  // The runway is a hard flat zone 2900 x 660 m; sampling along its length and
  // across its width, every point must be firmly inside it. This is the check
  // that was missing entirely — vegetation was placed using only the road/rail
  // path test, so shrubs grew down the middle of the runway.
  const field = buildField();
  const a = PLACES.airport;
  let worst = 1;
  for (let i = -14; i <= 14; i++) {
    for (let j = -2; j <= 2; j++) {
      const x = a.x + i * 100;
      const z = a.z + j * 130;
      worst = Math.min(worst, field.zoneInfluence(x, z));
    }
  }
  assert.ok(worst > 0.12, `every runway sample must exclude scatter, weakest influence was ${worst.toFixed(3)}`);
});

test('open country is still allowed to grow things', () => {
  // The exclusion must not be so broad that it sterilises the countryside.
  const field = buildField();
  const p = PLACES.forest;
  assert.ok(
    field.zoneInfluence(p.x, p.z) <= 0.12,
    'the forest must not be inside a levelled zone'
  );
});

test('station platforms clear the carriage side', () => {
  const edge = PLATFORM_OFFSET - PLATFORM_WIDTH / 2;
  const carSide = CAR_WIDTH / 2;
  assert.ok(
    edge > carSide,
    `platform edge at ${edge.toFixed(3)} m must clear the carriage side at ${carSide.toFixed(3)} m`
  );
  // And it must not be so far back that the platform is useless to step from.
  assert.ok(edge - carSide < 0.5, 'the gap must stay stepping distance');
});
