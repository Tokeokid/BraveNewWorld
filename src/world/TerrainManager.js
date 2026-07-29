import { Group, Mesh, MeshStandardMaterial } from 'three';
import { buildChunkGeometry } from './TerrainChunk.js';

/**
 * Clipmap-style terrain LOD.
 *
 * Rather than a uniform chunk grid (which needs hundreds of draw calls to
 * reach a useful view distance), the world is drawn as concentric rings of
 * *doubling* cell size. Every level renders a 5x5 block of cells centred on
 * the viewer and skips only its centre cell, which the finer level below
 * always covers completely.
 *
 * The result is ~120 cells covering a 10 km radius: 4 m vertex spacing under
 * the player's feet and 128 m at the horizon, for roughly the cost of a
 * single uniform ring.
 */

const RING_RADIUS = 2; // -> 5x5 cells per level
const BASE_CELL = 256;
const LEVELS = 5;
const RES_NEAR = 65;
const RES_FAR = 33;

export class TerrainManager {
  constructor(field, scene, opts = {}) {
    this.field = field;
    this.group = new Group();
    this.group.name = 'Terrain';
    scene.add(this.group);

    this.material = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0,
      dithering: true,
    });

    /** @type {Map<string, {mesh:Mesh, level:number, cx:number, cz:number}>} */
    this.cells = new Map();
    this.buildQueue = [];
    this.buildsPerFrame = opts.buildsPerFrame ?? 2;
    this.viewDistanceScale = 1;
    this.levels = LEVELS;
    this.stats = { cells: 0, queued: 0, built: 0 };
    this._lastKeys = new Set();
    this._center = { x: NaN, z: NaN };
  }

  setQuality(preset) {
    this.viewDistanceScale = preset.viewDistance;
    this.levels = preset.viewDistance < 0.7 ? 4 : LEVELS;
    for (const cell of this.cells.values()) cell.mesh.receiveShadow = preset.shadows;
    this._center.x = NaN; // force a refresh
  }

  cellSize(level) {
    return BASE_CELL * Math.pow(2, level);
  }

  /** Recomputes which cells should exist, queueing builds and freeing the rest. */
  update(viewerX, viewerZ) {
    // Only recompute when the viewer moves a meaningful fraction of a cell.
    if (
      Number.isFinite(this._center.x) &&
      Math.abs(viewerX - this._center.x) < BASE_CELL * 0.25 &&
      Math.abs(viewerZ - this._center.z) < BASE_CELL * 0.25
    ) {
      this._drainQueue();
      return;
    }
    this._center.x = viewerX;
    this._center.z = viewerZ;

    const wanted = new Set();
    const maxLevel = this.levels;

    for (let level = 0; level < maxLevel; level++) {
      const size = this.cellSize(level);
      const ccx = Math.floor(viewerX / size);
      const ccz = Math.floor(viewerZ / size);
      const radius = level === 0 ? RING_RADIUS : Math.max(1, Math.round(RING_RADIUS * this.viewDistanceScale));

      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          // The centre cell of every coarse level is fully covered by the
          // finer level beneath it, so it is never drawn twice.
          if (level > 0 && dx === 0 && dz === 0) continue;
          const cx = ccx + dx;
          const cz = ccz + dz;
          const key = `${level}:${cx}:${cz}`;
          wanted.add(key);
          if (!this.cells.has(key)) {
            const dist = Math.hypot((cx + 0.5) * size - viewerX, (cz + 0.5) * size - viewerZ);
            this.buildQueue.push({ key, level, cx, cz, size, dist });
          }
        }
      }
    }

    // Release cells that fell out of range.
    for (const [key, cell] of this.cells) {
      if (!wanted.has(key)) {
        this.group.remove(cell.mesh);
        cell.mesh.geometry.dispose();
        this.cells.delete(key);
      }
    }

    // Drop stale queue entries and build nearest-first.
    this.buildQueue = this.buildQueue.filter((j) => wanted.has(j.key) && !this.cells.has(j.key));
    this.buildQueue.sort((a, b) => a.level - b.level || a.dist - b.dist);
    this._drainQueue();
  }

  _drainQueue() {
    let budget = this.buildsPerFrame;
    while (budget > 0 && this.buildQueue.length) {
      const job = this.buildQueue.shift();
      if (this.cells.has(job.key)) continue;
      this._buildCell(job);
      budget--;
    }
    this.stats.cells = this.cells.size;
    this.stats.queued = this.buildQueue.length;
  }

  _buildCell(job) {
    const res = job.level === 0 ? RES_NEAR : RES_FAR;
    const originX = job.cx * job.size;
    const originZ = job.cz * job.size;
    const { geometry } = buildChunkGeometry(this.field, originX, originZ, job.size, res);
    const mesh = new Mesh(geometry, this.material);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.receiveShadow = job.level <= 1;
    mesh.castShadow = false;
    mesh.renderOrder = -10 + job.level;
    mesh.userData.level = job.level;
    this.group.add(mesh);
    this.cells.set(job.key, { mesh, level: job.level, cx: job.cx, cz: job.cz });
    this.stats.built++;
  }

  /** Builds everything currently queued — used for the initial load screen. */
  flushLevel0(viewerX, viewerZ) {
    this.update(viewerX, viewerZ);
    let guard = 0;
    while (this.buildQueue.length && this.buildQueue[0].level === 0 && guard++ < 200) {
      const job = this.buildQueue.shift();
      if (!this.cells.has(job.key)) this._buildCell(job);
    }
  }

  /** Fraction of the initial build that is complete, for the loading bar. */
  get loadProgress() {
    const total = this.stats.built + this.buildQueue.length;
    return total === 0 ? 1 : this.stats.built / total;
  }

  dispose() {
    for (const cell of this.cells.values()) {
      this.group.remove(cell.mesh);
      cell.mesh.geometry.dispose();
    }
    this.cells.clear();
    this.material.dispose();
  }
}
