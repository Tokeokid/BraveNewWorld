import { WORLD } from '../core/Config.js';
import { formatDistance } from '../core/MathUtils.js';

/**
 * The world map overlay.
 *
 * The base image is the atlas baked at load time, so the map is a genuine
 * top-down rendering of the same heightfield the player walks on — coastlines,
 * mountains and the desert all appear exactly where they really are, and no
 * separate authored map art can fall out of sync with the world.
 *
 * Markers are live: the train's dot is its real position on the rail loop, and
 * every parked vehicle reports its own coordinates.
 */

/**
 * CSS rotation, in degrees, that points the map's heading arrow the way the
 * player is actually facing.
 *
 * Worth deriving rather than eyeballing, because "nearly right" and "exactly
 * backwards" look equally plausible on a static screenshot — this was 180° out
 * and read as the map simply being unreliable.
 *
 * The map places +x to screen right and +z to screen down. The player's
 * forward vector is `(-sin yaw, -cos yaw)`, so in screen axes it is
 * `(right, down) = (-sin yaw, -cos yaw)`. The arrow glyph points up at rest,
 * i.e. `(0, -1)`, and `rotate(θ)` turns it clockwise:
 *
 *   x' =  sin θ
 *   y' = -cos θ
 *
 * Matching those against the forward vector gives `sin θ = -sin yaw` and
 * `cos θ = cos yaw`, both satisfied only by `θ = -yaw`.
 *
 * @param {number} yaw player's world yaw in radians
 * @returns {number} degrees for a CSS `rotate()`
 */
export const headingToCssDegrees = (yaw) => (-yaw * 180) / Math.PI;

const el = (tag, className, parent) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (parent) parent.appendChild(node);
  return node;
};

export class WorldMap {
  /**
   * @param {HTMLElement} root
   * @param {object} hooks `{ onTeleport(place), onClose() }`
   */
  constructor(root, hooks = {}) {
    this.hooks = hooks;
    this.overlay = el('div', 'overlay', root);
    const panel = el('div', 'panel', this.overlay);

    const head = el('div', 'panel__head', panel);
    el('h2', 'panel__title', head).textContent = 'World Map';
    el('div', 'panel__hint', head).textContent = 'M or Esc to close · click a destination to travel';

    const layout = el('div', 'map', panel);
    this.viewport = el('div', 'map__viewport', layout);
    this.canvas = el('canvas', 'map__canvas', this.viewport);
    this.markerLayer = el('div', 'map__markers', this.viewport);

    const side = el('div', 'map__side', layout);
    el('h4', null, side).textContent = 'Destinations';
    this.destList = el('div', null, side);

    const legend = el('div', 'map__legend', side);
    legend.innerHTML = `
      <div><i style="background:#fff"></i>You</div>
      <div><i style="background:#7fd1a4"></i>Continental Express</div>
      <div><i style="background:#8fb8e8"></i>Your vehicles</div>
      <div><i style="background:transparent;border:1px solid #d4b483"></i>Landmarks</div>`;

    /** @type {Map<string, HTMLElement>} */
    this.markers = new Map();
    /** @type {Map<string, HTMLElement>} */
    this.destButtons = new Map();
    this.isOpen = false;
    this._destinations = [];

    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.close();
    });
  }

  /** Paints the baked atlas into the map canvas. Called once after loading. */
  setAtlas(atlas) {
    if (!atlas.canvas) return;
    this.canvas.width = atlas.res;
    this.canvas.height = atlas.res;
    const ctx = this.canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(atlas.canvas, 0, 0);
    this._overlayRoutes(ctx, atlas);
  }

  /** Draws road and rail lines on top of the terrain image. */
  drawRoutes(field) {
    this._field = field;
    if (this._atlasReady) this.setAtlas(this._atlas);
  }

  _overlayRoutes(ctx, atlas) {
    if (!this._field) return;
    const toPx = (x, z) => ({
      px: ((x + WORLD.HALF) / WORLD.SIZE) * atlas.res,
      py: ((z + WORLD.HALF) / WORLD.SIZE) * atlas.res,
    });

    for (const path of this._field.paths.paths) {
      ctx.beginPath();
      const n = path.nodes;
      for (let i = 0; i < n.length; i++) {
        const p = toPx(n[i].x, n[i].z);
        if (i === 0) ctx.moveTo(p.px, p.py);
        else ctx.lineTo(p.px, p.py);
      }
      if (path.closed) ctx.closePath();

      if (path.type === 'rail') {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 3]);
      } else {
        ctx.strokeStyle = 'rgba(240, 213, 168, 0.65)';
        ctx.lineWidth = 1.3;
        ctx.setLineDash([]);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  /** @param {{id,name,x,z,kind}[]} destinations */
  setDestinations(destinations) {
    this._destinations = destinations;
    this.destList.replaceChildren();
    this.destButtons.clear();
    for (const d of destinations) {
      const btn = el('button', 'dest', this.destList);
      const name = el('span', null, btn);
      name.textContent = d.name;
      const dist = el('span', 'dest__dist', btn);
      dist.dataset.role = 'dist';
      btn.addEventListener('click', () => {
        if (this.hooks.onTeleport) this.hooks.onTeleport(d);
      });
      this.destButtons.set(d.id, btn);
    }
  }

  /**
   * @param {{id,x,z,label?,kind,heading?}[]} markers
   * @param {{x,z}} playerPos
   */
  update(markers, playerPos) {
    if (!this.isOpen) return;
    const seen = new Set();

    for (const m of markers) {
      seen.add(m.id);
      let node = this.markers.get(m.id);
      if (!node) {
        node = el('div', `marker marker--${m.kind}`, this.markerLayer);
        el('div', 'marker__dot', node);
        if (m.kind === 'player') el('div', 'map__heading', node);
        if (m.label) {
          const label = el('div', 'marker__label', node);
          label.textContent = m.label;
        }
        if (m.teleport && this.hooks.onTeleport) {
          node.addEventListener('click', () => this.hooks.onTeleport(m));
        }
        this.markers.set(m.id, node);
      }
      const u = ((m.x + WORLD.HALF) / WORLD.SIZE) * 100;
      const v = ((m.z + WORLD.HALF) / WORLD.SIZE) * 100;
      node.style.left = `${u}%`;
      node.style.top = `${v}%`;
      if (m.heading !== undefined) {
        const arrow = node.querySelector('.map__heading');
        if (arrow) arrow.style.transform = `rotate(${headingToCssDegrees(m.heading)}deg)`;
      }
      const label = node.querySelector('.marker__label');
      if (label && m.label && label.textContent !== m.label) label.textContent = m.label;
    }

    for (const [id, node] of this.markers) {
      if (!seen.has(id)) {
        node.remove();
        this.markers.delete(id);
      }
    }

    for (const d of this._destinations) {
      const btn = this.destButtons.get(d.id);
      if (!btn) continue;
      const dist = Math.hypot(d.x - playerPos.x, d.z - playerPos.z);
      const node = btn.querySelector('[data-role="dist"]');
      const text = formatDistance(dist);
      if (node.textContent !== text) node.textContent = text;
    }
  }

  open() {
    this.isOpen = true;
    this.overlay.classList.add('is-open');
  }

  close() {
    this.isOpen = false;
    this.overlay.classList.remove('is-open');
    if (this.hooks.onClose) this.hooks.onClose();
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }
}
