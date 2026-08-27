import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PLACES, WORLD } from '../core/Config.js';
import { CAR_WIDTH } from '../vehicles/TrainCar.js';
import { clamp, hash2, makeRng } from '../core/MathUtils.js';
import { STATIONS } from './Routes.js';

/**
 * Everything built *on* the terrain: the city, the airfield, the harbour, the
 * railway track and the landmarks that let the player navigate.
 *
 * Two rules run through this file. First, every structure reads its ground
 * level from `field.height()`, so nothing floats or sinks regardless of how
 * the terrain was generated. Second, geometry is merged aggressively — the
 * whole city is a handful of draw calls rather than one per building — and
 * collision is registered as axis-aligned boxes that exactly match the merged
 * visual geometry, which is why buildings are kept on a grid alignment.
 */

/**
 * Station platform geometry, derived from the vehicle that has to stand at it.
 *
 * These were independent numbers, and they drifted: a 6.5 m deck centred 4.6 m
 * from the track put the platform edge 1.35 m from the centreline, while a
 * carriage is 3.05 m wide and so reaches 1.525 m. The platform overlapped the
 * train by 17.5 cm and the two visibly merged at every station. Deriving the
 * offset from `CAR_WIDTH` means the clearance cannot silently go negative
 * again if either dimension changes.
 */
export const PLATFORM_WIDTH = 6.5;
/** Gap between the platform edge and the side of a carriage, in metres. */
export const PLATFORM_CLEARANCE = 0.28;
export const PLATFORM_OFFSET = CAR_WIDTH / 2 + PLATFORM_CLEARANCE + PLATFORM_WIDTH / 2;

const MATERIALS = {
  concrete: { color: 0xa9a49b, roughness: 0.92, metalness: 0.0 },
  asphalt: { color: 0x4c4d52, roughness: 0.94, metalness: 0.0 },
  marking: { color: 0xe8e4d8, roughness: 0.7, metalness: 0.0 },
  glass: { color: 0x8fb8cf, roughness: 0.18, metalness: 0.55 },
  stone: { color: 0xcfc6b4, roughness: 0.88, metalness: 0.0 },
  wood: { color: 0x8a6b4a, roughness: 0.85, metalness: 0.0 },
  metal: { color: 0x9aa3ab, roughness: 0.42, metalness: 0.8 },
  darkMetal: { color: 0x3f464d, roughness: 0.55, metalness: 0.7 },
  accent: { color: 0xd4b483, roughness: 0.5, metalness: 0.35 },
  roof: { color: 0x5d5a56, roughness: 0.9, metalness: 0.05 },
  rust: { color: 0x8c5a3c, roughness: 0.9, metalness: 0.1 },
};

/** Builds the shared material set once. */
export function createMaterials() {
  const out = {};
  for (const [name, def] of Object.entries(MATERIALS)) {
    out[name] = new MeshStandardMaterial({
      color: new Color(def.color),
      roughness: def.roughness,
      metalness: def.metalness,
    });
  }
  return out;
}

/**
 * Collects geometry per material and emits one merged mesh for each.
 * Also accumulates collision boxes so visuals and collision cannot diverge.
 */
class StructureBuilder {
  constructor(materials, colliders) {
    this.materials = materials;
    this.colliders = colliders;
    /** @type {Map<string, import('three').BufferGeometry[]>} */
    this.batches = new Map();
    this.count = 0;
  }

  _push(material, geometry) {
    let list = this.batches.get(material);
    if (!list) {
      list = [];
      this.batches.set(material, list);
    }
    list.push(geometry);
    this.count++;
  }

  /**
   * Axis-aligned box. `solid` also registers world collision.
   * Position is the box centre.
   */
  box(material, x, y, z, sx, sy, sz, { solid = true, rotY = 0, kind = 'solid' } = {}) {
    const geo = new BoxGeometry(sx, sy, sz);
    if (rotY) geo.rotateY(rotY);
    geo.translate(x, y, z);
    this._push(material, geo);
    if (solid && this.colliders) {
      // A rotated box gets a conservative axis-aligned bound: interiors are
      // handled by InteriorCollider, so world collision only needs to stop
      // the player walking through a wall, not to be pixel-exact.
      const cos = Math.abs(Math.cos(rotY));
      const sin = Math.abs(Math.sin(rotY));
      this.colliders.add({
        x,
        y,
        z,
        sx: sx * cos + sz * sin,
        sy,
        sz: sz * cos + sx * sin,
        kind,
      });
    }
    return geo;
  }

  cylinder(material, x, y, z, radiusTop, radiusBottom, height, segments = 10, { solid = false } = {}) {
    const geo = new CylinderGeometry(radiusTop, radiusBottom, height, segments);
    geo.translate(x, y, z);
    this._push(material, geo);
    if (solid && this.colliders) {
      const r = Math.max(radiusTop, radiusBottom);
      this.colliders.add({ x, y, z, sx: r * 1.7, sy: height, sz: r * 1.7 });
    }
    return geo;
  }

  cone(material, x, y, z, radius, height, segments = 10) {
    const geo = new ConeGeometry(radius, height, segments);
    geo.translate(x, y, z);
    this._push(material, geo);
    return geo;
  }

  /** A flat horizontal quad, used for aprons, markings and platforms. */
  slab(material, x, y, z, sx, sz, rotY = 0) {
    const geo = new PlaneGeometry(sx, sz);
    geo.rotateX(-Math.PI / 2);
    if (rotY) geo.rotateY(rotY);
    geo.translate(x, y, z);
    this._push(material, geo);
    return geo;
  }

  raw(material, geometry) {
    this._push(material, geometry);
  }

  /** Merges every batch and adds the resulting meshes to `parent`. */
  finalize(parent, { castShadow = true, receiveShadow = true } = {}) {
    for (const [materialName, list] of this.batches) {
      if (!list.length) continue;
      const merged = mergeGeometries(list, false);
      if (!merged) {
        console.warn(`[Structures] failed to merge geometry for material "${materialName}"`);
        continue;
      }
      merged.computeBoundingSphere();
      const mesh = new Mesh(merged, this.materials[materialName]);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.name = `Structures:${materialName}`;
      parent.add(mesh);
      for (const geo of list) geo.dispose();
    }
    this.batches.clear();
  }
}

// ---------------------------------------------------------------------- city

/**
 * Azure Bay: a compact grid of towers and low blocks on the levelled plate,
 * with a waterfront promenade facing the sea.
 */
function buildCity(field, builder) {
  const place = PLACES.city;
  const rng = makeRng(4711);
  const ground = field.height(place.x, place.z);

  const blockSize = 118;
  const streetWidth = 26;
  const cols = 9;
  const rows = 7;
  const originX = place.x - (cols * blockSize) / 2;
  const originZ = place.z - (rows * blockSize) / 2;

  for (let cx = 0; cx < cols; cx++) {
    for (let cz = 0; cz < rows; cz++) {
      const bx = originX + cx * blockSize + blockSize / 2;
      const bz = originZ + cz * blockSize + blockSize / 2;

      // Leave the central block open as a plaza, and keep the seaward row
      // clear so the promenade has a view.
      const isPlaza = cx === Math.floor(cols / 2) && cz === Math.floor(rows / 2);
      if (isPlaza) {
        builder.slab('stone', bx, field.height(bx, bz) + 0.06, bz, blockSize - streetWidth, blockSize - streetWidth);
        builder.cylinder('accent', bx, field.height(bx, bz) + 5, bz, 0.5, 0.9, 10, 8, { solid: true });
        builder.cone('accent', bx, field.height(bx, bz) + 11.5, bz, 2.2, 3.4, 10);
        continue;
      }

      const usable = blockSize - streetWidth;
      const towers = 1 + Math.floor(rng() * 3);
      for (let t = 0; t < towers; t++) {
        const w = usable / towers - 6;
        const d = usable * (0.45 + rng() * 0.4);
        const offsetX = -usable / 2 + (t + 0.5) * (usable / towers);
        const offsetZ = (rng() - 0.5) * (usable - d) * 0.6;
        const x = bx + offsetX;
        const z = bz + offsetZ;

        // Height falls off toward the edge of town, so the skyline peaks in
        // the middle rather than presenting a wall of equal blocks.
        const distToCentre = Math.hypot(x - place.x, z - place.z);
        const centrality = clamp(1 - distToCentre / 620, 0, 1);
        const height = 14 + Math.pow(centrality, 1.6) * 74 * (0.45 + rng() * 0.9);

        const base = field.height(x, z);
        builder.box('concrete', x, base + height / 2, z, w, height, d);
        // A glazed band set just proud of the facade reads as windows.
        builder.box('glass', x, base + height / 2, z, w * 0.86, height * 0.82, d + 0.35, { solid: false });
        builder.box('glass', x, base + height / 2, z, w + 0.35, height * 0.82, d * 0.86, { solid: false });
        builder.box('roof', x, base + height + 0.5, z, w + 1.2, 1.0, d + 1.2, { solid: false });

        if (height > 55) {
          builder.cylinder('darkMetal', x, base + height + 6, z, 0.18, 0.28, 11, 6);
        }
      }
    }
  }

  // Waterfront promenade along the seaward edge of the plate.
  const promZ = place.z + 470;
  for (let i = -8; i <= 8; i++) {
    const x = place.x + i * 62;
    const y = field.height(x, promZ);
    builder.slab('stone', x, y + 0.08, promZ, 60, 26);
    if (i % 2 === 0) {
      builder.cylinder('darkMetal', x, y + 3.2, promZ - 9, 0.12, 0.16, 6.4, 6);
      builder.box('accent', x, y + 6.6, promZ - 9, 1.1, 0.35, 1.1, { solid: false });
    }
  }

  return { ground };
}

// ------------------------------------------------------------------- airport

/**
 * Meridian Field: a single 2.6 km runway with a parallel taxiway, an apron,
 * a terminal, a hangar and a control tower.
 */
function buildAirport(field, builder) {
  const p = PLACES.airport;
  const y = field.height(p.x, p.z);
  const runwayHalfLength = 1300;
  const runwayHalfWidth = 22;

  // Runway surface, sitting just above the levelled ground.
  builder.slab('asphalt', p.x, y + 0.07, p.z, runwayHalfLength * 2, runwayHalfWidth * 2);

  // Centreline dashes and threshold bars.
  for (let d = -runwayHalfLength + 40; d < runwayHalfLength - 40; d += 60) {
    builder.slab('marking', p.x + d, y + 0.1, p.z, 30, 1.0);
  }
  for (const end of [-1, 1]) {
    const bx = p.x + end * (runwayHalfLength - 26);
    for (let i = -3; i <= 3; i++) {
      builder.slab('marking', bx, y + 0.1, p.z + i * 5.5, 26, 1.8);
    }
  }
  // Edge lighting: small posts every 120 m.
  for (let d = -runwayHalfLength; d <= runwayHalfLength; d += 120) {
    for (const side of [-1, 1]) {
      builder.box('metal', p.x + d, y + 0.35, p.z + side * (runwayHalfWidth + 3), 0.3, 0.7, 0.3, { solid: false });
    }
  }

  // Parallel taxiway and the apron in front of the terminal.
  const taxiZ = p.z + 130;
  builder.slab('asphalt', p.x, y + 0.06, taxiZ, runwayHalfLength * 1.7, 24);
  for (const link of [-800, 0, 800]) {
    builder.slab('asphalt', p.x + link, y + 0.06, (p.z + taxiZ) / 2, 24, 130);
  }

  const apronX = p.x + 520;
  const apronZ = p.z + 235;
  builder.slab('asphalt', apronX, y + 0.06, apronZ, 460, 180);

  // Terminal: a long low block with a glazed frontage.
  const termZ = apronZ + 132;
  builder.box('concrete', apronX, y + 7, termZ, 210, 14, 46);
  builder.box('glass', apronX, y + 7.5, termZ - 23.4, 196, 11, 1.2, { solid: false });
  builder.box('roof', apronX, y + 14.6, termZ, 216, 1.6, 52, { solid: false });

  // Control tower.
  const towerX = apronX - 150;
  const towerZ = apronZ + 96;
  builder.cylinder('concrete', towerX, y + 16, towerZ, 5.2, 6.4, 32, 12, { solid: true });
  builder.cylinder('glass', towerX, y + 34.5, towerZ, 8.2, 7.4, 6.5, 12, { solid: false });
  builder.cylinder('darkMetal', towerX, y + 38.6, towerZ, 7.6, 8.4, 1.1, 12, { solid: false });
  builder.cylinder('metal', towerX, y + 44, towerZ, 0.14, 0.2, 9, 6, { solid: false });

  // Hangar: an open-fronted shed big enough for the jet.
  const hangarX = apronX + 190;
  const hangarZ = apronZ + 116;
  builder.box('metal', hangarX, y + 9, hangarZ + 20, 96, 18, 2, { solid: true });
  builder.box('metal', hangarX - 47, y + 9, hangarZ, 2, 18, 42, { solid: true });
  builder.box('metal', hangarX + 47, y + 9, hangarZ, 2, 18, 42, { solid: true });
  builder.box('roof', hangarX, y + 18.6, hangarZ, 100, 1.6, 46, { solid: false });

  // A windsock, because an airfield without one looks wrong.
  const sockX = p.x - 400;
  const sockZ = p.z + 70;
  builder.cylinder('metal', sockX, y + 4, sockZ, 0.1, 0.14, 8, 6);
  builder.cone('rust', sockX + 1.9, y + 7.6, sockZ, 0.75, 3.4, 8);

  return {
    runway: { x: p.x, y, z: p.z, halfLength: runwayHalfLength, halfWidth: runwayHalfWidth },
    apron: { x: apronX, y, z: apronZ },
    hangar: { x: hangarX, y, z: hangarZ },
  };
}

// -------------------------------------------------------------------- marina

/**
 * Azure Bay Marina: a breakwater sheltering the dredged basin, a quay linked
 * to the shore, and floating pontoons for the yacht to lie alongside.
 */
function buildMarina(field, builder) {
  const p = PLACES.marina;
  const deckY = WORLD.SEA_LEVEL + 2.2;

  // Breakwater: an arc of rock armour around the seaward side.
  //
  // Two things here were wrong and had to be fixed together.
  //
  // The blocks used to be spaced 34.6 m apart, so 26 m of armour left 8.6 m of
  // clear water between each pair — except that each block is rotated, and a
  // rotated square's axis-aligned collision bound grows to 36.8 m at 45°. The
  // collision sealed gaps the player could see straight through, which is
  // exactly the "invisible wall" you swim into. Overlapping the armour makes
  // the barrier as solid as it collides.
  //
  // And the arc ran from -63° to 207°, leaving its only opening on the *shore*
  // side behind the quay. There was no seaward entrance at all: nothing could
  // swim in and the yacht could never have put to sea.
  const arcFrom = -0.35 * Math.PI;
  const arcTo = 1.15 * Math.PI;
  const radius = 250;
  const blockSize = 26;
  // Spacing below the block size so neighbours overlap rather than leaving
  // slots. 20 m pitch gives 6 m of overlap the whole way round.
  const steps = Math.ceil(((arcTo - arcFrom) * radius) / 20);
  /** Harbour mouth, facing open water, and half its angular width. */
  const entranceAngle = Math.PI / 2;
  const entranceHalfWidth = 46 / radius;
  for (let i = 0; i <= steps; i++) {
    const a = arcFrom + ((arcTo - arcFrom) * i) / steps;
    if (Math.abs(a - entranceAngle) < entranceHalfWidth) continue;
    const x = p.x + Math.cos(a) * radius;
    const z = p.z + Math.sin(a) * radius;
    const seabed = field.height(x, z);
    const height = deckY + 1.6 - seabed;
    if (height <= 0.5) continue;
    builder.box('stone', x, seabed + height / 2, z, blockSize, height, blockSize, { rotY: a });
  }

  // Quay along the landward edge, reaching back to the shoreline.
  const quayZ = p.z - 236;
  builder.box('concrete', p.x, deckY - 1.4, quayZ, 260, 5.2, 34);

  // Approach causeway so the player can walk out from the marina road.
  for (let i = 0; i < 7; i++) {
    const z = quayZ - 18 - i * 24;
    const ground = field.height(p.x, z);
    const top = Math.max(deckY, ground + 0.4);
    builder.box('concrete', p.x, top - 2.2, z, 22, 4.6, 26);
  }

  // Floating pontoons: a spine with finger berths.
  const spineZ = p.z - 60;
  builder.box('wood', p.x, deckY - 0.4, spineZ, 190, 0.8, 6.5);
  for (let i = -3; i <= 3; i++) {
    const fx = p.x + i * 28;
    builder.box('wood', fx, deckY - 0.4, spineZ + 34, 4.5, 0.8, 62);
    // Mooring piles.
    builder.cylinder('wood', fx, deckY + 1.2, spineZ + 64, 0.28, 0.32, 5.4, 6);
  }

  // Harbour light on the breakwater head.
  const headA = arcTo;
  const hx = p.x + Math.cos(headA) * radius;
  const hz = p.z + Math.sin(headA) * radius;
  builder.cylinder('marking', hx, deckY + 4.4, hz, 1.0, 1.4, 8.4, 10, { solid: true });
  builder.cylinder('rust', hx, deckY + 9.2, hz, 0.9, 1.0, 1.6, 10, { solid: false });

  return {
    quay: { x: p.x, y: deckY, z: quayZ },
    berth: { x: p.x + 14, y: WORLD.SEA_LEVEL, z: spineZ + 34 },
    deckY,
  };
}

// ---------------------------------------------------------------- rail track

/**
 * Rails and sleepers along the whole main line, plus station platforms.
 *
 * The track is generated from the same node list the train drives along, so
 * the locomotive is guaranteed to sit exactly on the rails it is riding.
 */
function buildRailway(field, builder, rail) {
  const gauge = 1.52;
  const railHeight = 0.22;
  const sleeperEvery = 2; // nodes; the line is sampled every ~16 m

  const nodes = rail.nodes;
  const count = nodes.length;

  for (let i = 0; i < count; i++) {
    const a = nodes[i];
    const b = nodes[(i + 1) % count];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const heading = Math.atan2(dx, dz);
    const midX = (a.x + b.x) / 2;
    const midZ = (a.z + b.z) / 2;
    const midY = (a.y + b.y) / 2;

    // Two running rails, offset perpendicular to the direction of travel.
    const nx = Math.cos(heading);
    const nz = -Math.sin(heading);
    for (const side of [-1, 1]) {
      const rx = midX + nx * side * (gauge / 2);
      const rz = midZ + nz * side * (gauge / 2);
      const geo = new BoxGeometry(0.1, railHeight, len + 0.12);
      geo.rotateY(heading);
      geo.translate(rx, midY + 0.42, rz);
      builder.raw('metal', geo);
    }

    if (i % sleeperEvery === 0) {
      const geo = new BoxGeometry(2.5, 0.16, 0.34);
      geo.rotateY(heading);
      geo.translate(a.x, a.y + 0.26, a.z);
      builder.raw('wood', geo);
    }
  }

  // Station platforms, positioned at the nearest point on the line.
  const platforms = [];
  for (const station of STATIONS) {
    const place = station.place;
    let best = nodes[0];
    let bestIndex = 0;
    let bestD = Infinity;
    for (let i = 0; i < count; i++) {
      const d = (nodes[i].x - place.x) ** 2 + (nodes[i].z - place.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = nodes[i];
        bestIndex = i;
      }
    }
    const next = nodes[(bestIndex + 1) % count];
    const heading = Math.atan2(next.x - best.x, next.z - best.z);
    const nx = Math.cos(heading);
    const nz = -Math.sin(heading);

    // Platform on the left-hand side, clear of the loading gauge.
    const offset = PLATFORM_OFFSET;
    const px = best.x + nx * offset;
    const pz = best.z + nz * offset;
    const platformY = best.y + 0.95;

    const deck = new BoxGeometry(PLATFORM_WIDTH, 1.9, 88);
    deck.rotateY(heading);
    deck.translate(px, platformY - 0.95, pz);
    builder.raw('concrete', deck);
    builder.colliders.add({
      x: px,
      y: platformY - 0.95,
      z: pz,
      sx: Math.abs(PLATFORM_WIDTH * Math.cos(heading)) + Math.abs(88 * Math.sin(heading)),
      sy: 1.9,
      sz: Math.abs(88 * Math.cos(heading)) + Math.abs(PLATFORM_WIDTH * Math.sin(heading)),
      kind: 'platform',
    });

    // Canopy on slender columns.
    for (let i = -2; i <= 2; i++) {
      const cx = px + Math.sin(heading) * i * 16 + nx * 2.2;
      const cz = pz + Math.cos(heading) * i * 16 + nz * 2.2;
      builder.cylinder('darkMetal', cx, platformY + 1.8, cz, 0.1, 0.12, 3.6, 6);
    }
    const canopy = new BoxGeometry(7.2, 0.28, 74);
    canopy.rotateY(heading);
    canopy.translate(px + nx * 1.4, platformY + 3.7, pz + nz * 1.4);
    builder.raw('roof', canopy);

    // Station building at one end.
    const bx = px + Math.sin(heading) * 52 + nx * 4.5;
    const bz = pz + Math.cos(heading) * 52 + nz * 4.5;
    builder.box('stone', bx, platformY + 2.6, bz, 14, 5.6, 11, { rotY: heading });
    builder.box('roof', bx, platformY + 5.7, bz, 16, 0.6, 13, { rotY: heading, solid: false });

    platforms.push({
      key: station.key,
      name: place.name,
      x: px,
      y: platformY,
      z: pz,
      heading,
      distanceAlong: best.dist,
    });
  }

  return { platforms, gauge };
}

// ------------------------------------------------------------------ road trim

/** Dashed centre lines and guard posts along the main highway. */
function buildRoadTrim(field, builder, roads) {
  for (const road of roads) {
    const nodes = road.nodes;
    const count = road.closed ? nodes.length : nodes.length - 1;
    const isMain = road.id === 'coastLoop';
    for (let i = 0; i < count; i += 2) {
      const a = nodes[i];
      const b = nodes[(i + 1) % nodes.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      const heading = Math.atan2(dx, dz);

      // A dash every other node reads as a broken centre line at speed.
      if (i % 4 === 0) {
        const geo = new PlaneGeometry(0.28, len * 0.75);
        geo.rotateX(-Math.PI / 2);
        geo.rotateY(heading);
        geo.translate(a.x + dx / 2, a.y + 0.055, a.z + dz / 2);
        builder.raw('marking', geo);
      }

      // Edge lines on the main loop only.
      if (isMain) {
        const nx = Math.cos(heading);
        const nz = -Math.sin(heading);
        for (const side of [-1, 1]) {
          const geo = new PlaneGeometry(0.18, len);
          geo.rotateX(-Math.PI / 2);
          geo.rotateY(heading);
          geo.translate(
            a.x + dx / 2 + nx * side * (road.halfWidth - 0.7),
            a.y + 0.05,
            a.z + dz / 2 + nz * side * (road.halfWidth - 0.7)
          );
          builder.raw('marking', geo);
        }
      }
    }
  }
}

// ----------------------------------------------------------------- landmarks

/** The lighthouse and the ridge observatory: the world's navigation beacons. */
function buildLandmarks(field, builder) {
  // Cape Vela Light.
  {
    const p = PLACES.lighthouse;
    const y = field.height(p.x, p.z);
    builder.cylinder('stone', p.x, y + 2.0, p.z, 8.5, 10.5, 4.0, 16, { solid: true });
    builder.cylinder('marking', p.x, y + 17, p.z, 3.6, 5.6, 26, 16, { solid: true });
    builder.cylinder('darkMetal', p.x, y + 30.6, p.z, 4.4, 4.4, 1.2, 16, { solid: false });
    builder.cylinder('glass', p.x, y + 33.4, p.z, 3.0, 3.2, 4.4, 12, { solid: false });
    builder.cone('rust', p.x, y + 37.5, p.z, 3.4, 3.8, 12);
    // Keeper's cottage.
    builder.box('stone', p.x + 17, y + 2.6, p.z + 9, 12, 5.2, 9);
    builder.box('roof', p.x + 17, y + 5.8, p.z + 9, 13.5, 0.6, 10.5, { solid: false });
  }

  // Highridge Observatory.
  {
    const p = PLACES.observatory;
    const y = field.height(p.x, p.z);
    builder.cylinder('concrete', p.x, y + 4.5, p.z, 11, 12.5, 9, 20, { solid: true });
    builder.cylinder('metal', p.x, y + 10.4, p.z, 9.6, 10.6, 3.2, 20, { solid: false });
    // Dome, approximated by a stack of shrinking cylinders.
    for (let i = 0; i < 5; i++) {
      const t = i / 5;
      const r = 9.4 * Math.cos((t * Math.PI) / 2.35);
      const rTop = 9.4 * Math.cos(((t + 0.2) * Math.PI) / 2.35);
      builder.cylinder('marking', p.x, y + 12.4 + i * 1.7, p.z, rTop, r, 1.8, 20, { solid: false });
    }
    builder.box('darkMetal', p.x, y + 17, p.z + 8.2, 2.6, 11, 1.4, { solid: false });
    // Viewing terrace.
    builder.slab('stone', p.x, y + 0.1, p.z, 46, 46);
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2;
      builder.cylinder('darkMetal', p.x + Math.cos(ang) * 22, y + 0.6, p.z + Math.sin(ang) * 22, 0.09, 0.11, 1.1, 6);
    }
  }
}

// --------------------------------------------------------------------- entry

/**
 * Builds all static world content.
 * @returns landmark anchor points used to place vehicles and spawn points.
 */
export function buildStructures(field, scene, colliders, routes) {
  const group = new Group();
  group.name = 'Structures';
  scene.add(group);

  const materials = createMaterials();
  const builder = new StructureBuilder(materials, colliders);

  const city = buildCity(field, builder);
  const airport = buildAirport(field, builder);
  const marina = buildMarina(field, builder);
  const railway = buildRailway(field, builder, routes.rail);
  buildRoadTrim(field, builder, routes.roads);
  buildLandmarks(field, builder);

  builder.finalize(group);

  return { group, materials, city, airport, marina, railway };
}
