/* ============================================================================
 *  Brave New World — walkable interiors
 *
 *  Every vehicle you can walk around inside owns an Interior: a set of floor
 *  slabs, wall boxes, seats, triggers and portals expressed in the vehicle's
 *  LOCAL space. The player simulates its own little physics in that local
 *  space, so a cabin behaves identically whether the aircraft is parked or
 *  cruising at 400 knots.
 *
 *  Local axis convention for every vehicle:
 *      +Z = forward (nose / bow / direction of travel)
 *      +Y = up
 *      +X = left (port)
 * ==========================================================================*/
(function (global) {
  'use strict';

  var BNW = global.BNW = global.BNW || {};

  /* ================= Interior ============================================ */
  function Interior(object3D, name) {
    this.object = object3D;
    this.name = name || 'interior';
    this.floors = [];
    this.walls = [];
    this.triggers = [];
    this.seats = [];
    this.portals = [];
    this.lights = [];
  }

  Interior.prototype.addFloor = function (x0, z0, x1, z1, y) {
    this.floors.push({
      x0: Math.min(x0, x1), x1: Math.max(x0, x1),
      z0: Math.min(z0, z1), z1: Math.max(z0, z1), y: y
    });
    return this;
  };

  /** wall as an axis-aligned box in local space */
  Interior.prototype.addWall = function (x0, z0, x1, z1, y0, y1) {
    this.walls.push({
      x0: Math.min(x0, x1), x1: Math.max(x0, x1),
      z0: Math.min(z0, z1), z1: Math.max(z0, z1),
      y0: y0, y1: y1
    });
    return this;
  };

  /** wall from centre + size (handy when mirroring a visual mesh) */
  Interior.prototype.addWallBox = function (cx, cz, w, d, y0, y1) {
    return this.addWall(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, y0, y1);
  };

  Interior.prototype.addSeat = function (id, x, y, z, yaw, label, opts) {
    var s = { id: id, pos: new THREE.Vector3(x, y, z), yaw: yaw || 0, label: label || 'Sit', pilot: false };
    if (opts) for (var k in opts) s[k] = opts[k];
    this.seats.push(s);
    return s;
  };

  Interior.prototype.addTrigger = function (id, x0, z0, x1, z1, y0, y1, label, action) {
    var t = {
      id: id, label: label, action: action,
      x0: Math.min(x0, x1), x1: Math.max(x0, x1),
      z0: Math.min(z0, z1), z1: Math.max(z0, z1),
      y0: y0, y1: y1
    };
    this.triggers.push(t);
    return t;
  };

  /**
   * Doorway between two interiors (used for the train gangways).
   * `dir` is the local +Z sign you must be travelling in for the hand-over to
   * fire, which stops you bouncing straight back through the portal you just
   * came out of.
   */
  Interior.prototype.addPortal = function (x0, z0, x1, z1, y0, y1, targetGetter, dir) {
    this.portals.push({
      x0: Math.min(x0, x1), x1: Math.max(x0, x1),
      z0: Math.min(z0, z1), z1: Math.max(z0, z1),
      y0: y0, y1: y1, target: targetGetter, dir: dir || 0
    });
  };

  /** highest walkable surface under a local point (null if off the floor plan) */
  Interior.prototype.floorAt = function (x, y, z, tolerance) {
    var best = null;
    var tol = tolerance === undefined ? 1.1 : tolerance;
    for (var i = 0; i < this.floors.length; i++) {
      var f = this.floors[i];
      if (x < f.x0 - 0.02 || x > f.x1 + 0.02 || z < f.z0 - 0.02 || z > f.z1 + 0.02) continue;
      if (f.y > y + tol) continue;                    // above the player's step height
      if (best === null || f.y > best) best = f.y;
    }
    return best;
  };

  Interior.prototype.onFloorPlan = function (x, z) {
    for (var i = 0; i < this.floors.length; i++) {
      var f = this.floors[i];
      if (x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1) return true;
    }
    return false;
  };

  /** ceiling directly above a point, or Infinity */
  Interior.prototype.ceilingAt = function (x, y, z) {
    var best = Infinity;
    for (var i = 0; i < this.walls.length; i++) {
      var w = this.walls[i];
      if (x < w.x0 || x > w.x1 || z < w.z0 || z > w.z1) continue;
      if (w.y0 >= y && w.y0 < best) best = w.y0;
    }
    return best;
  };

  /**
   * Push a capsule (centre at feet + height) out of the wall boxes.
   * Returns true if the position was modified.
   */
  Interior.prototype.resolve = function (p, radius, height) {
    var moved = false;
    for (var pass = 0; pass < 2; pass++) {
      for (var i = 0; i < this.walls.length; i++) {
        var w = this.walls[i];
        if (p.y + height <= w.y0 + 0.001 || p.y >= w.y1 - 0.001) continue;  // vertically clear
        var cx = Math.max(w.x0, Math.min(p.x, w.x1));
        var cz = Math.max(w.z0, Math.min(p.z, w.z1));
        var dx = p.x - cx, dz = p.z - cz;
        var d2 = dx * dx + dz * dz;
        if (d2 > radius * radius) continue;

        if (d2 > 1e-8) {
          var d = Math.sqrt(d2);
          p.x = cx + dx / d * radius;
          p.z = cz + dz / d * radius;
        } else {
          // centre is inside the box: escape along the shallowest axis
          var toL = Math.abs(p.x - w.x0), toR = Math.abs(w.x1 - p.x);
          var toB = Math.abs(p.z - w.z0), toF = Math.abs(w.z1 - p.z);
          var m = Math.min(toL, toR, toB, toF);
          if (m === toL) p.x = w.x0 - radius;
          else if (m === toR) p.x = w.x1 + radius;
          else if (m === toB) p.z = w.z0 - radius;
          else p.z = w.z1 + radius;
        }
        moved = true;
      }
    }
    return moved;
  };

  Interior.prototype.triggerAt = function (x, y, z) {
    for (var i = 0; i < this.triggers.length; i++) {
      var t = this.triggers[i];
      if (x >= t.x0 && x <= t.x1 && z >= t.z0 && z <= t.z1 && y >= t.y0 - 0.4 && y <= t.y1) return t;
    }
    return null;
  };

  Interior.prototype.portalAt = function (x, y, z, vz) {
    for (var i = 0; i < this.portals.length; i++) {
      var t = this.portals[i];
      if (x < t.x0 || x > t.x1 || z < t.z0 || z > t.z1) continue;
      if (y < t.y0 - 0.6 || y > t.y1) continue;
      if (t.dir && vz !== undefined && vz * t.dir <= 0.02) continue;
      return t;
    }
    return null;
  };

  Interior.prototype.nearestSeat = function (x, y, z, maxDist) {
    var best = null, bd = (maxDist || 1.4) * (maxDist || 1.4);
    for (var i = 0; i < this.seats.length; i++) {
      var s = this.seats[i];
      var dx = s.pos.x - x, dy = (s.pos.y - y) * 0.5, dz = s.pos.z - z;
      var d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bd) { bd = d2; best = s; }
    }
    return best;
  };

  /* ================= shared materials ==================================== */
  function M(color, opts) {
    opts = opts || {};
    var m = new THREE.MeshLambertMaterial({ color: color });
    if (opts.emissive !== undefined) m.emissive = new THREE.Color(opts.emissive);
    if (opts.opacity !== undefined) { m.transparent = true; m.opacity = opts.opacity; }
    if (opts.side) m.side = opts.side;
    if (opts.flat) m.flatShading = true;
    if (opts.depthWrite === false) m.depthWrite = false;
    return m;
  }

  var MAT = {
    cream: M(0xe9e2d4),
    creamDark: M(0xd6cdbb),
    leather: M(0xdcd2c0),
    leatherDark: M(0x8d7a63),
    walnut: M(0x5a3d28),
    walnutLight: M(0x7d5a3c),
    oak: M(0xa07c50),
    carpet: M(0x6d5c50),
    carpetBlue: M(0x2f4258),
    metal: M(0xb9c0c7),
    metalDark: M(0x545b63),
    steel: M(0x8f979f),
    black: M(0x22262b),
    glass: M(0x8fc9e8, { opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }),
    glassDark: M(0x2b3a48, { opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }),
    gold: M(0xc9a227),
    white: M(0xf5f5f2),
    green: M(0x3f6b45),
    red: M(0x9b3b3b),
    navy: M(0x27374d),
    screen: null
  };

  /* ================= furniture builders ================================== */
  var Furn = {};

  function mesh(geo, material, x, y, z, parent, ry) {
    var m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    if (ry) m.rotation.y = ry;
    m.castShadow = false; m.receiveShadow = false;
    if (parent) parent.add(m);
    return m;
  }

  Furn.mesh = mesh;
  Furn.MAT = MAT;
  Furn.M = M;

  Furn.box = function (parent, w, h, d, material, x, y, z, ry) {
    return mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z, parent, ry);
  };

  Furn.cyl = function (parent, rt, rb, h, seg, material, x, y, z) {
    return mesh(new THREE.CylinderGeometry(rt, rb, h, seg || 12), material, x, y, z, parent);
  };

  /** an executive club chair. Faces +Z by default; ry rotates it. */
  Furn.chair = function (parent, x, y, z, ry, opts) {
    opts = opts || {};
    var w = opts.width || 0.66, seatH = opts.seatH || 0.44, depth = opts.depth || 0.62;
    var col = opts.material || MAT.leather;
    var g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry || 0;
    parent.add(g);

    Furn.box(g, w, 0.16, depth, col, 0, seatH, 0);                       // cushion
    Furn.box(g, w, 0.72, 0.14, col, 0, seatH + 0.36, -depth / 2 + 0.05); // back
    Furn.box(g, w * 0.82, 0.2, 0.12, col, 0, seatH + 0.78, -depth / 2 + 0.08); // headrest
    if (opts.arms !== false) {
      Furn.box(g, 0.1, 0.1, depth * 0.8, MAT.leatherDark, w / 2 - 0.04, seatH + 0.2, 0.02);
      Furn.box(g, 0.1, 0.1, depth * 0.8, MAT.leatherDark, -w / 2 + 0.04, seatH + 0.2, 0.02);
    }
    if (opts.pedestal !== false) {
      Furn.cyl(g, 0.07, 0.07, seatH - 0.1, 8, MAT.metalDark, 0, seatH * 0.5 - 0.02, 0);
      Furn.cyl(g, 0.22, 0.24, 0.05, 12, MAT.metalDark, 0, 0.03, 0);
    } else {
      Furn.box(g, w * 0.9, seatH - 0.1, depth * 0.9, opts.baseMaterial || MAT.leatherDark, 0, (seatH - 0.1) / 2, 0);
    }
    return g;
  };

  Furn.sofa = function (parent, x, y, z, ry, len, material) {
    var g = new THREE.Group();
    g.position.set(x, y, z); g.rotation.y = ry || 0;
    parent.add(g);
    var m = material || MAT.leather;
    Furn.box(g, len, 0.18, 0.72, m, 0, 0.42, 0);
    Furn.box(g, len, 0.62, 0.16, m, 0, 0.72, -0.30);
    Furn.box(g, 0.16, 0.42, 0.72, m, len / 2 - 0.08, 0.6, 0);
    Furn.box(g, 0.16, 0.42, 0.72, m, -len / 2 + 0.08, 0.6, 0);
    Furn.box(g, len - 0.1, 0.32, 0.66, MAT.walnut, 0, 0.17, 0);
    return g;
  };

  Furn.table = function (parent, x, y, z, w, d, h, material) {
    var g = new THREE.Group();
    g.position.set(x, y, z); parent.add(g);
    Furn.box(g, w, 0.06, d, material || MAT.walnut, 0, h, 0);
    Furn.box(g, w * 0.94, 0.02, d * 0.94, MAT.walnutLight, 0, h + 0.032, 0);
    Furn.cyl(g, 0.06, 0.09, h, 10, MAT.metalDark, 0, h / 2, 0);
    Furn.cyl(g, 0.2, 0.22, 0.04, 12, MAT.metalDark, 0, 0.02, 0);
    return g;
  };

  Furn.bed = function (parent, x, y, z, ry, w, l) {
    var g = new THREE.Group();
    g.position.set(x, y, z); g.rotation.y = ry || 0;
    parent.add(g);
    Furn.box(g, w, 0.32, l, MAT.walnut, 0, 0.16, 0);
    Furn.box(g, w - 0.06, 0.24, l - 0.06, MAT.white, 0, 0.44, 0);
    Furn.box(g, w - 0.06, 0.06, l * 0.55, MAT.navy, 0, 0.58, -l * 0.18);   // throw
    Furn.box(g, w * 0.42, 0.12, 0.34, MAT.white, w * 0.22, 0.62, l / 2 - 0.28);
    Furn.box(g, w * 0.42, 0.12, 0.34, MAT.white, -w * 0.22, 0.62, l / 2 - 0.28);
    Furn.box(g, w, 0.6, 0.08, MAT.walnutLight, 0, 0.5, l / 2 + 0.02);      // headboard
    return g;
  };

  Furn.window = function (parent, x, y, z, w, h, ry, material) {
    var g = new THREE.Group();
    g.position.set(x, y, z); g.rotation.y = ry || 0;
    parent.add(g);
    mesh(new THREE.PlaneGeometry(w, h), material || MAT.glass, 0, 0, 0, g);
    // frame
    Furn.box(g, w + 0.08, 0.05, 0.05, MAT.creamDark, 0, h / 2 + 0.02, 0);
    Furn.box(g, w + 0.08, 0.05, 0.05, MAT.creamDark, 0, -h / 2 - 0.02, 0);
    Furn.box(g, 0.05, h + 0.08, 0.05, MAT.creamDark, w / 2 + 0.02, 0, 0);
    Furn.box(g, 0.05, h + 0.08, 0.05, MAT.creamDark, -w / 2 - 0.02, 0, 0);
    return g;
  };

  /** oval cabin window, the private-jet look */
  Furn.ovalWindow = function (parent, x, y, z, w, h, ry) {
    var shape = new THREE.Shape();
    var rr = Math.min(w, h) * 0.42;
    shape.moveTo(-w / 2 + rr, -h / 2);
    shape.lineTo(w / 2 - rr, -h / 2);
    shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + rr);
    shape.lineTo(w / 2, h / 2 - rr);
    shape.quadraticCurveTo(w / 2, h / 2, w / 2 - rr, h / 2);
    shape.lineTo(-w / 2 + rr, h / 2);
    shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - rr);
    shape.lineTo(-w / 2, -h / 2 + rr);
    shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + rr, -h / 2);
    return mesh(new THREE.ShapeGeometry(shape), MAT.glass, x, y, z, parent, ry);
  };

  Furn.rug = function (parent, x, y, z, w, d, material) {
    var m = mesh(new THREE.PlaneGeometry(w, d), material || MAT.carpetBlue, x, y, z, parent);
    m.rotation.x = -Math.PI / 2;
    return m;
  };

  Furn.ceilingLight = function (parent, x, y, z, color, intensity, dist) {
    var g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    var disc = mesh(new THREE.CircleGeometry(0.16, 14),
      new THREE.MeshBasicMaterial({ color: color || 0xffe9c4 }), 0, 0, 0, g);
    disc.rotation.x = Math.PI / 2;
    if (intensity !== 0) {
      var pl = new THREE.PointLight(color || 0xffe0b0, intensity || 0.55, dist || 7, 1.8);
      pl.position.set(0, -0.1, 0);
      g.add(pl);
    }
    return g;
  };

  Furn.stripLight = function (parent, x, y, z, len, ry, color) {
    var g = new THREE.Group();
    g.position.set(x, y, z); g.rotation.y = ry || 0;
    parent.add(g);
    var m = mesh(new THREE.BoxGeometry(0.09, 0.03, len),
      new THREE.MeshBasicMaterial({ color: color || 0xffeccd }), 0, 0, 0, g);
    return g;
  };

  Furn.door = function (parent, x, y, z, w, h, ry, material) {
    var g = new THREE.Group();
    g.position.set(x, y, z); g.rotation.y = ry || 0;
    parent.add(g);
    Furn.box(g, w, h, 0.06, material || MAT.walnutLight, 0, h / 2, 0);
    Furn.cyl(g, 0.03, 0.03, 0.12, 8, MAT.gold, w / 2 - 0.1, h * 0.5, 0.06).rotation.x = Math.PI / 2;
    return g;
  };

  Furn.counter = function (parent, x, y, z, w, d, h, top, body) {
    var g = new THREE.Group();
    g.position.set(x, y, z); parent.add(g);
    Furn.box(g, w, h, d, body || MAT.walnut, 0, h / 2, 0);
    Furn.box(g, w + 0.04, 0.05, d + 0.04, top || MAT.metal, 0, h + 0.025, 0);
    return g;
  };

  Furn.cabinet = function (parent, x, y, z, w, d, h, material) {
    var g = new THREE.Group();
    g.position.set(x, y, z); parent.add(g);
    Furn.box(g, w, h, d, material || MAT.walnut, 0, h / 2, 0);
    var n = Math.max(1, Math.round(w / 0.45));
    for (var i = 0; i < n; i++) {
      var dx = -w / 2 + w / n * (i + 0.5);
      Furn.box(g, w / n - 0.03, h - 0.06, 0.02, MAT.walnutLight, dx, h / 2, d / 2 + 0.005);
      Furn.box(g, w / n * 0.4, 0.025, 0.03, MAT.gold, dx, h * 0.62, d / 2 + 0.02);
    }
    return g;
  };

  Furn.screenTexture = function (lines, bg, fg, w, h) {
    var c = document.createElement('canvas');
    c.width = w || 256; c.height = h || 160;
    var g = c.getContext('2d');
    g.fillStyle = bg || '#0a1420'; g.fillRect(0, 0, c.width, c.height);
    g.font = '15px ui-monospace, Menlo, monospace';
    g.fillStyle = fg || '#7fe3b0';
    for (var i = 0; i < lines.length; i++) g.fillText(lines[i], 12, 26 + i * 20);
    var t = new THREE.CanvasTexture(c);
    return t;
  };

  Furn.screen = function (parent, x, y, z, w, h, ry, texture) {
    var m = mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }), x, y, z, parent, ry);
    return m;
  };

  /** avionics / dashboard panel with dials */
  Furn.instrumentPanel = function (parent, x, y, z, w, h, ry) {
    var c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    var g = c.getContext('2d');
    // Panels face the nose (+Z) while the pilot sits behind looking forward,
    // so the crew always sees the back face — draw mirrored to compensate.
    g.translate(512, 0); g.scale(-1, 1);
    g.fillStyle = '#12161c'; g.fillRect(0, 0, 512, 256);
    function dial(cx, cy, r, col) {
      g.beginPath(); g.arc(cx, cy, r, 0, 6.283); g.fillStyle = '#05080c'; g.fill();
      g.strokeStyle = col; g.lineWidth = 2; g.stroke();
      g.beginPath(); g.moveTo(cx, cy);
      var a = Math.random() * 6.283;
      g.lineTo(cx + Math.cos(a) * r * 0.7, cy + Math.sin(a) * r * 0.7);
      g.strokeStyle = '#f2f2f2'; g.lineWidth = 2; g.stroke();
      for (var t = 0; t < 12; t++) {
        var aa = t / 12 * 6.283;
        g.beginPath();
        g.moveTo(cx + Math.cos(aa) * r * 0.86, cy + Math.sin(aa) * r * 0.86);
        g.lineTo(cx + Math.cos(aa) * r, cy + Math.sin(aa) * r);
        g.strokeStyle = 'rgba(200,220,255,0.6)'; g.lineWidth = 1; g.stroke();
      }
    }
    // two big EFIS screens
    g.fillStyle = '#062033'; g.fillRect(20, 24, 160, 120);
    g.fillStyle = '#06331f'; g.fillRect(196, 24, 160, 120);
    g.fillStyle = '#7fd4ff'; g.font = '13px monospace';
    g.fillText('PFD', 28, 42); g.fillStyle = '#7fe3b0'; g.fillText('ND', 204, 42);
    g.strokeStyle = '#7fd4ff'; g.beginPath(); g.moveTo(30, 100); g.lineTo(170, 82); g.stroke();
    g.strokeStyle = '#7fe3b0'; g.beginPath(); g.arc(276, 120, 60, Math.PI, 0); g.stroke();
    dial(400, 60, 32, '#ffd479'); dial(460, 130, 26, '#7fd4ff');
    dial(400, 190, 26, '#ff9b9b');
    for (var b = 0; b < 22; b++) {
      g.fillStyle = ['#2b3947', '#3c4b5a'][b % 2];
      g.fillRect(24 + (b % 11) * 30, 168 + Math.floor(b / 11) * 34, 24, 24);
      g.fillStyle = ['#ffd479', '#7fe3b0', '#ff8f6b'][b % 3];
      g.fillRect(28 + (b % 11) * 30, 172 + Math.floor(b / 11) * 34, 6, 6);
    }
    var tex = new THREE.CanvasTexture(c);
    return mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }), x, y, z, parent, ry);
  };

  Furn.plant = function (parent, x, y, z, scale) {
    var g = new THREE.Group();
    g.position.set(x, y, z);
    g.scale.setScalar(scale || 1);
    parent.add(g);
    Furn.cyl(g, 0.16, 0.12, 0.26, 10, MAT.creamDark, 0, 0.13, 0);
    for (var i = 0; i < 7; i++) {
      var a = i / 7 * 6.283;
      var leaf = mesh(new THREE.ConeGeometry(0.09, 0.62, 4), MAT.green,
        Math.cos(a) * 0.1, 0.55, Math.sin(a) * 0.1, g);
      leaf.rotation.set(Math.cos(a) * 0.4, a, Math.sin(a) * 0.4);
    }
    return g;
  };

  Furn.lavatory = function (parent, x, y, z, ry) {
    var g = new THREE.Group();
    g.position.set(x, y, z); g.rotation.y = ry || 0;
    parent.add(g);
    Furn.box(g, 0.5, 0.42, 0.42, MAT.white, 0, 0.21, -0.2);
    Furn.cyl(g, 0.2, 0.18, 0.12, 12, MAT.white, 0, 0.46, -0.2);
    Furn.counter(g, 0, 0, 0.35, 0.7, 0.4, 0.82, MAT.metal, MAT.walnut);
    Furn.cyl(g, 0.16, 0.16, 0.06, 12, MAT.white, 0, 0.84, 0.35);
    Furn.box(g, 0.55, 0.6, 0.03, MAT.glass, 0, 1.35, 0.53);
    return g;
  };

  Furn.galley = function (parent, x, y, z, ry, w) {
    var g = new THREE.Group();
    g.position.set(x, y, z); g.rotation.y = ry || 0;
    parent.add(g);
    w = w || 1.6;
    Furn.counter(g, 0, 0, 0, w, 0.55, 0.92, MAT.metal, MAT.walnut);
    Furn.box(g, w * 0.28, 0.03, 0.3, MAT.steel, -w * 0.3, 0.95, 0);   // sink
    Furn.cyl(g, 0.02, 0.02, 0.22, 8, MAT.metal, -w * 0.3, 1.06, -0.1);
    Furn.cabinet(g, 0, 1.35, -0.14, w, 0.34, 0.7, MAT.walnutLight);
    Furn.box(g, w * 0.4, 0.34, 0.4, MAT.black, w * 0.25, 1.5, 0.02);  // oven
    Furn.box(g, w * 0.34, 0.18, 0.02, MAT.glassDark, w * 0.25, 1.5, 0.23);
    return g;
  };

  /* ================= exported ============================================ */
  BNW.Interior = Interior;
  BNW.Furn = Furn;
  BNW.MAT = MAT;
})(window);
