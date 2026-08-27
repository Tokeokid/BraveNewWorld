import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash2, clamp, smoothstep } from '../core/MathUtils.js';
import { WORLD } from '../core/Config.js';

/**
 * Instanced vegetation and rock scatter.
 *
 * Placement is *stateless*: the objects in a cell are derived purely from the
 * cell's integer coordinates via a hash, so the same tree is always in the
 * same place with no stored world state and nothing to save. Cells are cached
 * as flat transform arrays once generated, and the visible set is rebuilt only
 * when the player crosses a cell boundary — so the per-frame cost is zero and
 * the rebuild is a handful of typed-array copies.
 *
 * Everything is drawn with one `InstancedMesh` per species: five draw calls
 * for the entire visible landscape.
 */

const CELL = 128;
const MAX_INSTANCES = {
  pine: 9000,
  palm: 1400,
  shrub: 5200,
  cactus: 1200,
  rock: 3600,
};

const _obj = new Object3D();
const _mat = new Matrix4();
const _pos = new Vector3();
const _quat = new Quaternion();
const _scale = new Vector3();

/** Low-poly species geometry, merged so each is a single instanced draw. */
function buildGeometries() {
  const geoms = {};

  // Pine: tapered trunk with two stacked canopy cones.
  {
    const trunk = new CylinderGeometry(0.16, 0.26, 2.4, 5);
    trunk.translate(0, 1.2, 0);
    const lower = new ConeGeometry(1.65, 3.6, 7);
    lower.translate(0, 3.5, 0);
    const upper = new ConeGeometry(1.05, 3.0, 7);
    upper.translate(0, 5.6, 0);
    geoms.pine = mergeGeometries([trunk, lower, upper], false);
  }

  // Palm: leaning trunk with a crown of flattened fronds.
  {
    const parts = [];
    const segments = 5;
    for (let i = 0; i < segments; i++) {
      const t = i / segments;
      const seg = new CylinderGeometry(0.19 - t * 0.06, 0.23 - t * 0.06, 1.15, 5);
      seg.translate(Math.sin(t * 1.5) * 0.5, 0.55 + i * 1.05, 0);
      parts.push(seg);
    }
    const crownY = 0.55 + segments * 1.05;
    const crownX = Math.sin(1.5) * 0.5;
    for (let i = 0; i < 7; i++) {
      const frond = new BoxGeometry(2.9, 0.07, 0.52);
      frond.translate(1.45, 0, 0);
      const a = (i / 7) * Math.PI * 2;
      frond.rotateZ(-0.42);
      frond.rotateY(a);
      frond.translate(crownX, crownY, 0);
      parts.push(frond);
    }
    geoms.palm = mergeGeometries(parts, false);
  }

  // Shrub: two overlapping squashed spheres.
  {
    const a = new IcosahedronGeometry(0.62, 0);
    a.scale(1, 0.72, 1);
    a.translate(0, 0.44, 0);
    const b = new IcosahedronGeometry(0.42, 0);
    b.scale(1, 0.7, 1);
    b.translate(0.38, 0.32, 0.18);
    geoms.shrub = mergeGeometries([a, b], false);
  }

  // Cactus: a column with two raised arms.
  {
    const body = new CylinderGeometry(0.29, 0.34, 3.0, 7);
    body.translate(0, 1.5, 0);
    const armL = new CylinderGeometry(0.17, 0.19, 1.25, 6);
    armL.rotateZ(Math.PI / 2);
    armL.translate(-0.6, 1.75, 0);
    const armLUp = new CylinderGeometry(0.17, 0.17, 0.95, 6);
    armLUp.translate(-1.15, 2.25, 0);
    const armR = new CylinderGeometry(0.15, 0.17, 1.0, 6);
    armR.rotateZ(Math.PI / 2);
    armR.translate(0.52, 2.15, 0);
    const armRUp = new CylinderGeometry(0.15, 0.15, 0.8, 6);
    armRUp.translate(0.98, 2.55, 0);
    geoms.cactus = mergeGeometries([body, armL, armLUp, armR, armRUp], false);
  }

  // Rock: an irregular boulder.
  {
    const rock = new IcosahedronGeometry(1, 1);
    const pos = rock.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const n = 0.72 + hash2(Math.round(x * 97), Math.round(z * 89 + y * 31), 5) * 0.55;
      pos.setXYZ(i, x * n, y * n * 0.74, z * n);
    }
    rock.computeVertexNormals();
    geoms.rock = rock;
  }

  return geoms;
}

const MATERIALS = {
  pine: { color: 0x35502f, roughness: 0.94 },
  palm: { color: 0x4e6b3a, roughness: 0.9 },
  shrub: { color: 0x5f7c40, roughness: 0.95 },
  cactus: { color: 0x4e7048, roughness: 0.86 },
  rock: { color: 0x6e6862, roughness: 0.97 },
};

export class Scatter {
  constructor(field, scene, opts = {}) {
    this.field = field;
    this.scene = scene;
    this.densityScale = opts.density ?? 1;
    this.radiusCells = opts.radiusCells ?? 11;

    const geoms = buildGeometries();
    this.meshes = {};
    for (const type of Object.keys(MATERIALS)) {
      const mat = new MeshStandardMaterial({
        color: new Color(MATERIALS[type].color),
        roughness: MATERIALS[type].roughness,
        metalness: 0,
        flatShading: true,
        vertexColors: false,
      });
      const mesh = new InstancedMesh(geoms[type], mat, MAX_INSTANCES[type]);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.name = `Scatter:${type}`;
      scene.add(mesh);
      this.meshes[type] = mesh;
    }

    /** cellKey -> { pine: Float32Array, ... } of packed 4x4 matrices. */
    this.cache = new Map();
    this.cacheLimit = 900;
    this._center = { cx: NaN, cz: NaN };
    this.stats = { instances: 0, cells: 0 };
  }

  setQuality(preset) {
    this.densityScale = preset.scatterDensity;
    this.radiusCells = Math.max(5, Math.round(11 * preset.viewDistance));
    this.cache.clear();
    this._center.cx = NaN;
  }

  /** Deterministically generates every object in one cell. */
  _generateCell(cx, cz) {
    const buckets = { pine: [], palm: [], shrub: [], cactus: [], rock: [] };
    const baseX = cx * CELL;
    const baseZ = cz * CELL;

    // Sample the cell centre once to decide roughly how much lives here.
    const sample = this.field.surface(baseX + CELL / 2, baseZ + CELL / 2);
    if (sample.height < WORLD.SEA_LEVEL - 1) {
      return this._pack(buckets);
    }

    const w = sample.weights;
    const area = CELL * CELL;
    const counts = {
      pine: Math.round(w.forest * 0.021 * area * this.densityScale),
      palm: Math.round(w.beach * 0.0016 * area * this.densityScale),
      shrub: Math.round((w.grass * 0.006 + w.forest * 0.004) * area * this.densityScale),
      cactus: Math.round(w.desert * 0.0032 * area * this.densityScale),
      rock: Math.round((w.rock * 0.0045 + w.snow * 0.001 + w.desert * 0.0008) * area * this.densityScale),
    };

    let seedCounter = 0;
    for (const type of Object.keys(counts)) {
      const n = clamp(counts[type], 0, 90);
      for (let i = 0; i < n; i++) {
        const s = seedCounter++;
        const rx = hash2(cx * 31 + i, cz * 17 + s, 101 + s);
        const rz = hash2(cx * 13 + s, cz * 43 + i, 211 + s);
        const x = baseX + rx * CELL;
        const z = baseZ + rz * CELL;

        const h = this.field.height(x, z);
        if (h < WORLD.SEA_LEVEL + 0.6) continue;

        // Keep vegetation off the carriageway and out of levelled zones.
        //
        // Both checks are needed and they cover different things: roads and
        // rail are paths, while the runway, the apron and the city plate are
        // flat zones. Only the path check was here, which is why the airfield
        // grew shrubs straight down the middle of the runway.
        const path = this.field.samplePath(x, z);
        if (path.influence > 0.12) continue;
        if (this.field.zoneInfluence(x, z) > 0.12) continue;

        const slope = this.field.slope(x, z, 2.0);
        if (type !== 'rock' && slope > 0.62) continue;
        if (slope > 0.95) continue;

        // Re-check the biome at the actual position so edges stay honest.
        const local = this.field.surface(x, z);
        const lw = local.weights;
        const fit = {
          pine: lw.forest,
          palm: lw.beach,
          shrub: lw.grass + lw.forest * 0.5,
          cactus: lw.desert,
          rock: lw.rock + lw.snow * 0.4 + lw.desert * 0.2,
        }[type];
        if (fit < 0.22) continue;
        if (hash2(Math.round(x), Math.round(z), 907) > fit + 0.25) continue;

        const rot = hash2(Math.round(x * 3), Math.round(z * 3), 401) * Math.PI * 2;
        const sizeRnd = hash2(Math.round(x * 7), Math.round(z * 7), 503);
        let scale = 0.75 + sizeRnd * 0.6;
        if (type === 'pine') {
          // Treeline: pines get stunted and sparse as altitude rises.
          scale *= 1 - smoothstep(520, 830, h) * 0.55;
          if (h > 900) continue;
        }
        if (type === 'rock') scale *= 0.6 + sizeRnd * 1.5;

        // Rocks and shrubs tilt to the terrain; trunks stay upright.
        let tiltX = 0;
        let tiltZ = 0;
        if (type === 'rock' || type === 'shrub') {
          const n = this.field.normal(x, z, undefined, 2.0);
          tiltX = Math.atan2(n.z, n.y) * 0.85;
          tiltZ = -Math.atan2(n.x, n.y) * 0.85;
        }

        _pos.set(x, h - (type === 'rock' ? scale * 0.28 : 0.06), z);
        _obj.position.copy(_pos);
        _obj.rotation.set(tiltX, rot, tiltZ);
        _obj.scale.setScalar(scale);
        _obj.updateMatrix();
        buckets[type].push(..._obj.matrix.elements);
      }
    }

    return this._pack(buckets);
  }

  _pack(buckets) {
    const packed = {};
    for (const type of Object.keys(buckets)) {
      packed[type] = new Float32Array(buckets[type]);
    }
    return packed;
  }

  _getCell(cx, cz) {
    const key = `${cx}:${cz}`;
    let cell = this.cache.get(key);
    if (!cell) {
      cell = this._generateCell(cx, cz);
      // Simple FIFO eviction keeps memory bounded on long flights.
      if (this.cache.size >= this.cacheLimit) {
        const oldest = this.cache.keys().next().value;
        this.cache.delete(oldest);
      }
      this.cache.set(key, cell);
    }
    return cell;
  }

  update(viewerX, viewerZ) {
    const cx = Math.floor(viewerX / CELL);
    const cz = Math.floor(viewerZ / CELL);
    if (cx === this._center.cx && cz === this._center.cz) return;
    this._center.cx = cx;
    this._center.cz = cz;

    const r = this.radiusCells;
    const offsets = {};
    for (const type of Object.keys(this.meshes)) offsets[type] = 0;

    let cellCount = 0;
    // Nearest-first so that if a species hits its instance cap, the objects
    // that get dropped are the furthest away rather than an arbitrary set.
    const order = [];
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const d2 = dx * dx + dz * dz;
        if (d2 > r * r) continue;
        order.push({ dx, dz, d2 });
      }
    }
    order.sort((a, b) => a.d2 - b.d2);

    for (const o of order) {
      const cell = this._getCell(cx + o.dx, cz + o.dz);
      cellCount++;
      for (const type of Object.keys(this.meshes)) {
        const data = cell[type];
        if (!data || data.length === 0) continue;
        const mesh = this.meshes[type];
        const arr = mesh.instanceMatrix.array;
        const room = MAX_INSTANCES[type] * 16 - offsets[type];
        if (room <= 0) continue;
        const copy = Math.min(data.length, room);
        arr.set(copy === data.length ? data : data.subarray(0, copy), offsets[type]);
        offsets[type] += copy;
      }
    }

    let total = 0;
    for (const type of Object.keys(this.meshes)) {
      const mesh = this.meshes[type];
      mesh.count = Math.floor(offsets[type] / 16);
      mesh.instanceMatrix.needsUpdate = true;
      total += mesh.count;
    }
    this.stats.instances = total;
    this.stats.cells = cellCount;
  }

  dispose() {
    for (const mesh of Object.values(this.meshes)) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
    this.cache.clear();
  }
}
