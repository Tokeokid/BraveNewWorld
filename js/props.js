/* ============================================================================
 *  Brave New World — scenery
 *  Vegetation, rocks, roads and the three built-up areas: Meridian Airfield,
 *  Port Aurelia and Wheatfield Ranch. Everything heavy is instanced.
 * ==========================================================================*/
(function (global) {
  'use strict';

  var BNW = global.BNW = global.BNW || {};
  var W = BNW.World, N = BNW.noise;
  var clamp = N.clamp;

  var rand = N.seedRand(20260728);
  var colliders = [];        // world-space AABBs the player is pushed out of
  var litMaterials = [];     // materials whose emissive follows the day/night cycle
  var group = null;

  function rnd(a, b) { return a + rand() * (b - a); }

  function addCollider(x, y, z, sx, sy, sz) {
    colliders.push({
      min: new THREE.Vector3(x - sx / 2, y, z - sz / 2),
      max: new THREE.Vector3(x + sx / 2, y + sy, z + sz / 2)
    });
  }

  function mat(color, opts) {
    opts = opts || {};
    var m = new THREE.MeshLambertMaterial({ color: color });
    if (opts.emissive !== undefined) m.emissive = new THREE.Color(opts.emissive);
    if (opts.transparent) { m.transparent = true; m.opacity = opts.opacity; }
    if (opts.side) m.side = opts.side;
    if (opts.flat) m.flatShading = true;
    return m;
  }

  function box(w, h, d, color, x, y, z, ry, parent) {
    var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), color.isMaterial ? color : mat(color));
    m.position.set(x, y, z);
    if (ry) m.rotation.y = ry;
    m.castShadow = true; m.receiveShadow = true;
    (parent || group).add(m);
    return m;
  }

  function instance(geo, material, transforms, castShadow) {
    if (!transforms.length) return null;
    var im = new THREE.InstancedMesh(geo, material, transforms.length);
    var d = new THREE.Object3D();
    for (var i = 0; i < transforms.length; i++) {
      var t = transforms[i];
      d.position.set(t.x, t.y, t.z);
      d.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0);
      d.scale.set(t.sx || t.s || 1, t.sy || t.s || 1, t.sz || t.s || 1);
      d.updateMatrix();
      im.setMatrixAt(i, d.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = castShadow !== false;
    im.receiveShadow = true;
    im.frustumCulled = false;
    group.add(im);
    return im;
  }

  /* ------------------------------------------------------------------ *
   *  Window texture used by every building
   * ------------------------------------------------------------------ */
  function windowTexture(cols, rows, base, lit) {
    var c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    var g = c.getContext('2d');
    g.fillStyle = base; g.fillRect(0, 0, 64, 64);
    var cw = 64 / cols, ch = 64 / rows;
    for (var y = 0; y < rows; y++) {
      for (var x = 0; x < cols; x++) {
        g.fillStyle = rand() > 0.35 ? lit : 'rgba(20,26,36,0.85)';
        g.fillRect(x * cw + cw * 0.18, y * ch + ch * 0.2, cw * 0.64, ch * 0.55);
      }
    }
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }

  /* ------------------------------------------------------------------ *
   *  Vegetation & rocks
   * ------------------------------------------------------------------ */
  /* Keep vegetation off the runway, out of the streets and clear of the
   * railway. A coarse spatial hash of the rail centreline keeps it cheap. */
  var railCells = null;
  var RAIL_CELL = 32;
  function buildRailHash() {
    railCells = {};
    var s = BNW.Railway && BNW.Railway.samples;
    if (!s) return;
    for (var i = 0; i < s.length; i++) {
      var p = s[i].p;
      var key = Math.floor(p.x / RAIL_CELL) + ',' + Math.floor(p.z / RAIL_CELL);
      (railCells[key] || (railCells[key] = [])).push(p);
    }
  }
  function nearRailway(x, z, dist) {
    if (!railCells) return false;
    var cx = Math.floor(x / RAIL_CELL), cz = Math.floor(z / RAIL_CELL);
    var d2 = dist * dist;
    for (var ox = -1; ox <= 1; ox++) {
      for (var oz = -1; oz <= 1; oz++) {
        var cell = railCells[(cx + ox) + ',' + (cz + oz)];
        if (!cell) continue;
        for (var i = 0; i < cell.length; i++) {
          var dx = cell[i].x - x, dz = cell[i].z - z;
          if (dx * dx + dz * dz < d2) return true;
        }
      }
    }
    return false;
  }

  var KEEP_CLEAR = [
    { x: 700, z: 400, r: 560 },     // Meridian Airfield
    { x: -1150, z: 1150, r: 520 },  // Port Aurelia
    { x: 250, z: 1250, r: 70 }      // the ranch yard itself
  ];
  function inKeepClear(x, z) {
    for (var i = 0; i < KEEP_CLEAR.length; i++) {
      var k = KEEP_CLEAR[i];
      var dx = x - k.x, dz = z - k.z;
      if (dx * dx + dz * dz < k.r * k.r) return true;
    }
    return false;
  }

  function scatterNature(budget) {
    buildRailHash();
    var pines = [], pineTrunks = [], broad = [], broadTrunks = [];
    var palms = [], palmTops = [], cacti = [], cactiArms = [];
    var rocks = [], boulders = [], bushes = [], grassT = [];

    var tries = budget || 46000;
    for (var i = 0; i < tries; i++) {
      var x = rnd(-W.HALF + 40, W.HALF - 40);
      var z = rnd(-W.HALF + 40, W.HALF - 40);
      var h = W.heightAt(x, z);
      if (h < 0.6) continue;
      if (inKeepClear(x, z) || nearRailway(x, z, 18)) continue;
      var slope = W.slopeAt(x, z);
      if (slope > 1.5) continue;
      var b = W.biomeAt(x, z);
      var fm = W.forestMask(x, z);
      var dm = W.desertMask(x, z);
      var r = rand();

      if (b === W.BIOME.BEACH) {
        if (r < 0.09) {
          palms.push({ x: x, y: h, z: z, ry: rnd(0, 6.3), s: rnd(0.85, 1.35), rz: rnd(-0.22, 0.22) });
        } else if (r < 0.14) {
          rocks.push({ x: x, y: h, z: z, ry: rnd(0, 6.3), s: rnd(0.5, 1.3) });
        }
        continue;
      }
      if (b === W.BIOME.DESERT || dm > 0.5) {
        if (r < 0.055) cacti.push({ x: x, y: h, z: z, ry: rnd(0, 6.3), s: rnd(0.8, 1.7) });
        else if (r < 0.10) bushes.push({ x: x, y: h, z: z, ry: rnd(0, 6.3), s: rnd(0.5, 1.1) });
        else if (r < 0.13) rocks.push({ x: x, y: h, z: z, ry: rnd(0, 6.3), s: rnd(0.6, 2.2) });
        continue;
      }
      if (b === W.BIOME.SNOW) {
        if (r < 0.12) rocks.push({ x: x, y: h, z: z, ry: rnd(0, 6.3), s: rnd(0.8, 2.6) });
        continue;
      }
      if (b === W.BIOME.ALPINE) {
        if (r < 0.10) boulders.push({ x: x, y: h, z: z, ry: rnd(0, 6.3), s: rnd(1.0, 3.0) });
        else if (r < 0.16 && h < 520) pines.push({ x: x, y: h, z: z, ry: rnd(0, 6.3), s: rnd(0.7, 1.1) });
        continue;
      }
      if (b === W.BIOME.FOOTHILL) {
        if (r < 0.30) pines.push({ x: x, y: h, z: z, ry: rnd(0, 6.3), s: rnd(0.85, 1.5) });
        else if (r < 0.36) rocks.push({ x: x, y: h, z: z, ry: rnd(0, 6.3), s: rnd(0.7, 2.0) });
        continue;
      }
      if (b === W.BIOME.FOREST || fm > 0.5) {
        if (r < 0.42) broad.push({ x: x, y: h, z: z, ry: rnd(0, 6.3), s: rnd(0.9, 1.6) });
        else if (r < 0.62) pines.push({ x: x, y: h, z: z, ry: rnd(0, 6.3), s: rnd(0.9, 1.5) });
        else if (r < 0.72) bushes.push({ x: x, y: h, z: z, ry: rnd(0, 6.3), s: rnd(0.6, 1.3) });
        continue;
      }
      // plains
      if (r < 0.020) broad.push({ x: x, y: h, z: z, ry: rnd(0, 6.3), s: rnd(1.0, 1.8) });
      else if (r < 0.05) bushes.push({ x: x, y: h, z: z, ry: rnd(0, 6.3), s: rnd(0.5, 1.1) });
      else if (r < 0.065) rocks.push({ x: x, y: h, z: z, ry: rnd(0, 6.3), s: rnd(0.4, 1.1) });
      else if (r < 0.28) grassT.push({ x: x, y: h, z: z, ry: rnd(0, 6.3), s: rnd(0.7, 1.5) });
    }

    // pine: trunk + two cones
    var pineFoliage = new THREE.ConeGeometry(2.6, 9.5, 7);
    pineFoliage.translate(0, 7.6, 0);
    var pineTrunk = new THREE.CylinderGeometry(0.42, 0.62, 4.2, 5);
    pineTrunk.translate(0, 2.1, 0);
    instance(pineFoliage, mat(0x2f5533, { flat: true }), pines);
    instance(pineTrunk, mat(0x4a3524), pines);

    // broadleaf: trunk + icosahedron canopy
    var leafGeo = new THREE.IcosahedronGeometry(3.6, 0);
    leafGeo.translate(0, 7.2, 0);
    var broadTrunk = new THREE.CylinderGeometry(0.5, 0.8, 5.4, 6);
    broadTrunk.translate(0, 2.7, 0);
    instance(leafGeo, mat(0x4d7a3a, { flat: true }), broad);
    instance(broadTrunk, mat(0x5a4029), broad);

    // palm: curved trunk + fronds
    var palmTrunk = new THREE.CylinderGeometry(0.28, 0.5, 8.5, 6);
    palmTrunk.translate(0, 4.25, 0);
    instance(palmTrunk, mat(0x7a5f3c), palms);
    var frond = new THREE.ConeGeometry(0.55, 4.6, 4);
    var fronds = new THREE.BufferGeometry();
    (function () {
      var gs = [];
      for (var f = 0; f < 7; f++) {
        var g = frond.clone();
        g.rotateX(Math.PI * 0.5 - 0.35);
        g.translate(0, 8.4, 2.2);
        g.rotateY(f * (6.283 / 7));
        gs.push(g);
      }
      fronds.copy(mergeGeometries(gs));
    })();
    instance(fronds, mat(0x4f7d3d, { flat: true }), palms);

    // cactus
    var cactusBody = new THREE.CylinderGeometry(0.55, 0.7, 5.2, 8);
    cactusBody.translate(0, 2.6, 0);
    var arm = new THREE.CylinderGeometry(0.3, 0.34, 2.2, 6);
    arm.translate(0, 1.1, 0);
    var armA = arm.clone(); armA.rotateZ(1.1); armA.translate(0.9, 3.0, 0);
    var armB = arm.clone(); armB.rotateZ(-1.0); armB.translate(-0.85, 2.4, 0);
    instance(mergeGeometries([cactusBody, armA, armB]), mat(0x4f7548, { flat: true }), cacti);

    // rocks / boulders
    var rockGeo = new THREE.DodecahedronGeometry(1.5, 0);
    jitter(rockGeo, 0.32);
    rockGeo.translate(0, 0.6, 0);
    instance(rockGeo, mat(0x6b675f, { flat: true }), rocks);
    var bGeo = new THREE.DodecahedronGeometry(2.8, 0);
    jitter(bGeo, 0.4);
    bGeo.translate(0, 1.1, 0);
    instance(bGeo, mat(0x5d5a53, { flat: true }), boulders);

    // bushes & grass tufts
    var bushGeo = new THREE.IcosahedronGeometry(1.15, 0);
    bushGeo.scale(1, 0.7, 1); bushGeo.translate(0, 0.7, 0);
    instance(bushGeo, mat(0x5c7040, { flat: true }), bushes);

    var tuft = new THREE.ConeGeometry(0.45, 1.5, 3);
    tuft.translate(0, 0.75, 0);
    instance(tuft, mat(0x84964c, { flat: true }), grassT, false);
  }

  function jitter(geo, amt) {
    var p = geo.attributes.position;
    for (var i = 0; i < p.count; i++) {
      p.setXYZ(i,
        p.getX(i) * (1 + (rand() - 0.5) * amt),
        p.getY(i) * (1 + (rand() - 0.5) * amt),
        p.getZ(i) * (1 + (rand() - 0.5) * amt));
    }
    geo.computeVertexNormals();
    return geo;
  }

  /** minimal BufferGeometry merge (position/normal/uv, non-indexed) */
  function mergeGeometries(list) {
    var geos = list.map(function (g) { return g.index ? g.toNonIndexed() : g; });
    var total = 0;
    geos.forEach(function (g) { total += g.attributes.position.count; });
    var pos = new Float32Array(total * 3), nrm = new Float32Array(total * 3), uv = new Float32Array(total * 2);
    var o = 0;
    geos.forEach(function (g) {
      var p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
      for (var i = 0; i < p.count; i++) {
        pos[(o + i) * 3] = p.getX(i); pos[(o + i) * 3 + 1] = p.getY(i); pos[(o + i) * 3 + 2] = p.getZ(i);
        if (n) { nrm[(o + i) * 3] = n.getX(i); nrm[(o + i) * 3 + 1] = n.getY(i); nrm[(o + i) * 3 + 2] = n.getZ(i); }
        if (u) { uv[(o + i) * 2] = u.getX(i); uv[(o + i) * 2 + 1] = u.getY(i); }
      }
      o += p.count;
    });
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return out;
  }

  /* ------------------------------------------------------------------ *
   *  Roads — ribbons that follow the terrain
   * ------------------------------------------------------------------ */
  function buildRoad(points, width, color, lift) {
    var curve = new THREE.CatmullRomCurve3(points.map(function (p) {
      return new THREE.Vector3(p[0], 0, p[1]);
    }), false, 'catmullrom', 0.4);
    var steps = Math.max(80, Math.floor(curve.getLength() / 9));
    var verts = [], idx = [];
    var tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
    for (var i = 0; i <= steps; i++) {
      var t = i / steps;
      var p = curve.getPoint(t);
      var tan = curve.getTangent(t);
      tmpA.set(-tan.z, 0, tan.x).normalize();
      for (var s = -1; s <= 1; s += 2) {
        tmpB.copy(p).addScaledVector(tmpA, s * width * 0.5);
        var y = W.heightAt(tmpB.x, tmpB.z) + (lift || 0.18);
        verts.push(tmpB.x, y, tmpB.z);
      }
      if (i > 0) {
        var a = (i - 1) * 2, b = a + 1, c = i * 2, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    var m = new THREE.Mesh(geo, mat(color));
    m.receiveShadow = true;
    group.add(m);
    return curve;
  }

  /* ------------------------------------------------------------------ *
   *  Meridian Airfield
   * ------------------------------------------------------------------ */
  function buildAirfield() {
    var P = W.PLACES.airfield, y = P.y;
    var g = new THREE.Group();
    group.add(g);

    // runway
    var rw = new THREE.Mesh(new THREE.PlaneGeometry(1500, 52), mat(0x33353a));
    rw.rotation.x = -Math.PI / 2;
    rw.position.set(P.x, y + 0.14, P.z);
    rw.receiveShadow = true;
    g.add(rw);

    // centre line + threshold bars
    var stripeMat = mat(0xe8e8e0);
    for (var i = -34; i <= 34; i++) {
      var s = new THREE.Mesh(new THREE.PlaneGeometry(20, 1.1), stripeMat);
      s.rotation.x = -Math.PI / 2;
      s.position.set(P.x + i * 42, y + 0.17, P.z);
      g.add(s);
    }
    for (var e = 0; e < 2; e++) {
      for (var b = 0; b < 8; b++) {
        var th = new THREE.Mesh(new THREE.PlaneGeometry(46, 2.6), stripeMat);
        th.rotation.x = -Math.PI / 2;
        th.position.set(P.x + (e ? 1 : -1) * 700, y + 0.17, P.z - 21 + b * 6);
        g.add(th);
      }
    }

    // apron + taxiway
    var apron = new THREE.Mesh(new THREE.PlaneGeometry(360, 190), mat(0x4a4c50));
    apron.rotation.x = -Math.PI / 2;
    apron.position.set(P.x - 150, y + 0.15, P.z + 150);
    apron.receiveShadow = true;
    g.add(apron);
    var taxi = new THREE.Mesh(new THREE.PlaneGeometry(60, 90), mat(0x3f4145));
    taxi.rotation.x = -Math.PI / 2;
    taxi.position.set(P.x - 150, y + 0.15, P.z + 62);
    g.add(taxi);

    // hangar
    var hangarMat = mat(0x9aa3ad);
    box(120, 26, 76, hangarMat, P.x - 250, y + 13, P.z + 200, 0, g);
    addCollider(P.x - 250, y, P.z + 200, 120, 26, 76);
    var roof = new THREE.Mesh(new THREE.CylinderGeometry(40, 40, 120, 20, 1, false, 0, Math.PI), mat(0x7f8992));
    roof.rotation.z = Math.PI / 2;
    roof.position.set(P.x - 250, y + 26, P.z + 200);
    roof.scale.set(1, 1, 0.95);
    roof.castShadow = true;
    g.add(roof);
    // hangar doors
    box(2, 22, 70, mat(0x5e666e), P.x - 190, y + 11, P.z + 200, 0, g);

    // terminal
    var termTex = windowTexture(8, 3, '#e6e9ee', 'rgba(255,226,160,0.95)');
    termTex.repeat.set(4, 1);
    var termMat = new THREE.MeshLambertMaterial({ map: termTex, emissive: 0x2a2418, emissiveMap: termTex });
    litMaterials.push(termMat);
    box(90, 14, 34, termMat, P.x - 40, y + 7, P.z + 210, 0, g);
    addCollider(P.x - 40, y, P.z + 210, 90, 14, 34);
    box(94, 1.4, 38, mat(0xd8dbe0), P.x - 40, y + 14.6, P.z + 210, 0, g);

    // control tower
    var towerMat = mat(0xbfc6cd);
    var shaft = new THREE.Mesh(new THREE.CylinderGeometry(5, 7, 40, 12), towerMat);
    shaft.position.set(P.x + 60, y + 20, P.z + 215);
    shaft.castShadow = true; g.add(shaft);
    addCollider(P.x + 60, y, P.z + 215, 14, 40, 14);
    var cabTex = windowTexture(10, 1, '#20303f', 'rgba(180,230,255,0.9)');
    var cabMat = new THREE.MeshLambertMaterial({ map: cabTex, emissive: 0x22303c, emissiveMap: cabTex });
    litMaterials.push(cabMat);
    var cab = new THREE.Mesh(new THREE.CylinderGeometry(10, 8.5, 8, 12), cabMat);
    cab.position.set(P.x + 60, y + 44, P.z + 215);
    cab.castShadow = true; g.add(cab);
    var capr = new THREE.Mesh(new THREE.ConeGeometry(11, 3.4, 12), mat(0x5c646c));
    capr.position.set(P.x + 60, y + 49.7, P.z + 215); g.add(capr);

    // helipad
    var pad = new THREE.Mesh(new THREE.CircleGeometry(16, 32), mat(0x3a3d42));
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(P.x - 60, y + 0.2, P.z + 120);
    g.add(pad);
    var hbar = new THREE.Mesh(new THREE.PlaneGeometry(3, 14), mat(0xf0f2f4));
    hbar.rotation.x = -Math.PI / 2; hbar.position.set(P.x - 66, y + 0.24, P.z + 120); g.add(hbar);
    var hbar2 = hbar.clone(); hbar2.position.x = P.x - 54; g.add(hbar2);
    var hcross = new THREE.Mesh(new THREE.PlaneGeometry(12, 3), mat(0xf0f2f4));
    hcross.rotation.x = -Math.PI / 2; hcross.position.set(P.x - 60, y + 0.24, P.z + 120); g.add(hcross);

    // approach & edge lights
    var lightGeo = new THREE.SphereGeometry(0.5, 6, 5);
    var lightMat = new THREE.MeshBasicMaterial({ color: 0xffe9a8 });
    var lt = [];
    for (var L = -18; L <= 18; L++) {
      lt.push({ x: P.x + L * 40, y: y + 0.6, z: P.z - 27 });
      lt.push({ x: P.x + L * 40, y: y + 0.6, z: P.z + 27 });
    }
    instance(lightGeo, lightMat, lt, false);

    // fuel truck, windsock, stairs
    box(9, 3.2, 3.2, mat(0xd9d3c4), P.x - 120, y + 1.9, P.z + 175, 0.4, g);
    var sockPole = box(0.4, 9, 0.4, mat(0xcccccc), P.x + 20, y + 4.5, P.z + 120, 0, g);
    var sock = new THREE.Mesh(new THREE.ConeGeometry(1.5, 5, 8, 1, true), mat(0xff7a2b, { side: THREE.DoubleSide }));
    sock.rotation.z = -Math.PI / 2; sock.position.set(P.x + 23, y + 8.5, P.z + 120); g.add(sock);
  }

  /* ------------------------------------------------------------------ *
   *  Port Aurelia — harbour city
   * ------------------------------------------------------------------ */
  function buildCity() {
    var P = W.PLACES.city, y = P.y;
    var g = new THREE.Group();
    group.add(g);

    // plaza
    var plaza = new THREE.Mesh(new THREE.CircleGeometry(520, 48), mat(0x8b8b85));
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.set(P.x, y + 0.1, P.z);
    plaza.receiveShadow = true;
    g.add(plaza);

    var facades = [
      windowTexture(6, 10, '#7d8794', 'rgba(255,228,170,0.95)'),
      windowTexture(5, 12, '#5f6b78', 'rgba(190,230,255,0.9)'),
      windowTexture(7, 9, '#8e8377', 'rgba(255,214,150,0.95)')
    ];
    var facadeMats = facades.map(function (t) {
      var m = new THREE.MeshLambertMaterial({ map: t, emissive: 0x1c1a16, emissiveMap: t });
      litMaterials.push(m);
      return m;
    });

    // street grid + towers
    var streetMat = mat(0x4c4c50);
    for (var i = -3; i <= 3; i++) {
      var sx = new THREE.Mesh(new THREE.PlaneGeometry(900, 16), streetMat);
      sx.rotation.x = -Math.PI / 2;
      sx.position.set(P.x, y + 0.16, P.z + i * 110);
      g.add(sx);
      var sz = new THREE.Mesh(new THREE.PlaneGeometry(16, 760), streetMat);
      sz.rotation.x = -Math.PI / 2;
      sz.position.set(P.x + i * 120, y + 0.16, P.z);
      g.add(sz);
    }

    for (var bx = -3; bx <= 3; bx++) {
      for (var bz = -3; bz <= 3; bz++) {
        if (bx === 0 && bz === 0) continue;         // central square
        var cx = P.x + bx * 120 + rnd(-14, 14);
        var cz = P.z + bz * 110 + rnd(-12, 12);
        var d = Math.sqrt(bx * bx + bz * bz);
        var hgt = clamp(rnd(16, 96) * (1.25 - d * 0.16), 12, 120);
        var w = rnd(28, 62), dp = rnd(26, 56);
        var fm = facadeMats[(rand() * facadeMats.length) | 0].clone();
        fm.map = fm.map.clone(); fm.map.needsUpdate = true;
        fm.map.repeat.set(Math.max(1, Math.round(w / 12)), Math.max(1, Math.round(hgt / 8)));
        fm.emissiveMap = fm.map;
        litMaterials.push(fm);
        box(w, hgt, dp, fm, cx, y + hgt / 2, cz, 0, g);
        addCollider(cx, y, cz, w, hgt, dp);
        // rooftop details
        box(w * 0.3, 3.4, dp * 0.3, mat(0x565b62), cx, y + hgt + 1.7, cz, 0, g);
        if (rand() > 0.6) {
          var ant = box(0.5, rnd(6, 18), 0.5, mat(0x9aa0a6), cx + w * 0.25, y + hgt + 8, cz, 0, g);
          ant.position.y = y + hgt + ant.geometry.parameters.height / 2;
        }
      }
    }

    // central square: fountain + plaza trees
    var fount = new THREE.Mesh(new THREE.CylinderGeometry(14, 15, 2.2, 24), mat(0xb9b2a4));
    fount.position.set(P.x, y + 1.1, P.z); fount.castShadow = true; g.add(fount);
    var wtr = new THREE.Mesh(new THREE.CircleGeometry(12.6, 24), mat(0x3f8fa8, { transparent: true, opacity: 0.85 }));
    wtr.rotation.x = -Math.PI / 2; wtr.position.set(P.x, y + 2.25, P.z); g.add(wtr);
    var spire = new THREE.Mesh(new THREE.ConeGeometry(2.2, 12, 8), mat(0xd8d2c2));
    spire.position.set(P.x, y + 8, P.z); spire.castShadow = true; g.add(spire);

    // harbour: quay, piers, cranes, lighthouse
    var quayX = P.x - 470;
    var quayH = 46;
    var quay = new THREE.Mesh(new THREE.BoxGeometry(70, quayH, 620), mat(0x8d8577));
    quay.position.set(quayX, y - quayH / 2, P.z);      // top flush with the plaza
    quay.castShadow = true; quay.receiveShadow = true;
    g.add(quay);

    for (var pI = 0; pI < 3; pI++) {
      var pz = P.z - 200 + pI * 200;
      var pier = box(150, 2.4, 16, mat(0x9c9384), quayX - 105, y - 1, pz, 0, g);
      pier.receiveShadow = true;
      for (var pl = 0; pl < 10; pl++) {
        box(1.4, 16, 1.4, mat(0x6d6152), quayX - 175 + pl * 15, y - 10, pz - 6, 0, g);
        box(1.4, 16, 1.4, mat(0x6d6152), quayX - 175 + pl * 15, y - 10, pz + 6, 0, g);
      }
      // bollards
      for (var bo = 0; bo < 6; bo++) {
        var bl = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 1.2, 8), mat(0x2f3338));
        bl.position.set(quayX - 165 + bo * 26, y + 0.8, pz + 8.5); g.add(bl);
      }
    }

    // container crane
    for (var cI = 0; cI < 2; cI++) {
      var ccz = P.z - 120 + cI * 240;
      var craneMat = mat(0xd7563f);
      box(4, 40, 4, craneMat, quayX - 20, y + 20, ccz - 12, 0, g);
      box(4, 40, 4, craneMat, quayX - 20, y + 20, ccz + 12, 0, g);
      box(4, 40, 4, craneMat, quayX + 18, y + 20, ccz - 12, 0, g);
      box(4, 40, 4, craneMat, quayX + 18, y + 20, ccz + 12, 0, g);
      box(150, 4, 6, craneMat, quayX - 60, y + 42, ccz, 0, g);
      box(16, 8, 14, mat(0x2f3338), quayX + 6, y + 36, ccz, 0, g);
    }
    // containers
    var contCols = [0xd15c4a, 0x3f7fb5, 0xd8a33b, 0x4d9a6a, 0x8b6bb1];
    for (var k = 0; k < 90; k++) {
      var cc = contCols[(rand() * contCols.length) | 0];
      var stack = (rand() * 3) | 0;
      var cxp = quayX + rnd(-25, 25), czp = P.z + rnd(-270, 270);
      for (var s2 = 0; s2 <= stack; s2++) {
        box(12, 2.9, 5, mat(cc), cxp, y + 1.5 + s2 * 3, czp, 0, g);
      }
    }

    // lighthouse on the headland
    var lhx = P.x - 620, lhz = P.z + 420;
    var lhy = Math.max(W.heightAt(lhx, lhz), 1);
    var lh = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 7, 34, 16), mat(0xf1efe8));
    lh.position.set(lhx, lhy + 17, lhz); lh.castShadow = true; g.add(lh);
    var lhBand = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6.2, 7, 16), mat(0xc94a3c));
    lhBand.position.set(lhx, lhy + 14, lhz); g.add(lhBand);
    var lamp = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 6, 12), new THREE.MeshBasicMaterial({ color: 0xffe9a0 }));
    lamp.position.set(lhx, lhy + 37, lhz); g.add(lamp);
    var lhLight = new THREE.PointLight(0xffdf9c, 2.2, 260, 1.6);
    lhLight.position.set(lhx, lhy + 37, lhz); g.add(lhLight);
    BNW.Props.lighthouse = lamp;

    // street lamps around the plaza
    var lampT = [];
    for (var a = 0; a < 26; a++) {
      var ang = a / 26 * Math.PI * 2;
      lampT.push({ x: P.x + Math.cos(ang) * 470, y: y, z: P.z + Math.sin(ang) * 470, ry: -ang });
    }
    var poleG = new THREE.CylinderGeometry(0.18, 0.24, 9, 6);
    poleG.translate(0, 4.5, 0);
    instance(poleG, mat(0x3b4046), lampT);
    var headG = new THREE.SphereGeometry(0.7, 8, 6);
    headG.translate(0, 9.2, 0);
    var headMat = new THREE.MeshBasicMaterial({ color: 0xffe6ae });
    instance(headG, headMat, lampT, false);
  }

  /* ------------------------------------------------------------------ *
   *  Wheatfield Ranch
   * ------------------------------------------------------------------ */
  function buildRanch() {
    var P = W.PLACES.ranch, y = P.y;
    var g = new THREE.Group(); group.add(g);

    // barn
    box(30, 12, 20, mat(0xa8402f), P.x, y + 6, P.z, 0, g);
    addCollider(P.x, y, P.z, 30, 12, 20);
    var barnRoof = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 30, 3, 1, false, 0, Math.PI), mat(0x7c2f22));
    barnRoof.rotation.z = Math.PI / 2; barnRoof.rotation.y = 0;
    barnRoof.position.set(P.x, y + 12, P.z); barnRoof.castShadow = true; g.add(barnRoof);
    box(6, 8, 0.4, mat(0x5e2419), P.x, y + 4, P.z + 10.2, 0, g);

    // silo
    var silo = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 22, 14), mat(0xc9ccd1));
    silo.position.set(P.x + 26, y + 11, P.z - 6); silo.castShadow = true; g.add(silo);
    var siloTop = new THREE.Mesh(new THREE.SphereGeometry(5, 14, 8, 0, 6.3, 0, 1.57), mat(0x9aa0a6));
    siloTop.position.set(P.x + 26, y + 22, P.z - 6); g.add(siloTop);
    addCollider(P.x + 26, y, P.z - 6, 10, 22, 10);

    // farmhouse
    box(18, 8, 14, mat(0xe6e0d0), P.x - 46, y + 4, P.z + 24, 0, g);
    var fr = new THREE.Mesh(new THREE.ConeGeometry(14, 6, 4), mat(0x6d5a4a));
    fr.rotation.y = Math.PI / 4; fr.position.set(P.x - 46, y + 11, P.z + 24); fr.castShadow = true; g.add(fr);
    addCollider(P.x - 46, y, P.z + 24, 18, 8, 14);

    // windmill
    var wmx = P.x - 20, wmz = P.z - 44;
    var wmy = W.heightAt(wmx, wmz);
    var tower = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 3, 24, 10), mat(0xdcd6c6));
    tower.position.set(wmx, wmy + 12, wmz); tower.castShadow = true; g.add(tower);
    var hub = new THREE.Group();
    hub.position.set(wmx, wmy + 24, wmz + 2.5);
    for (var bl2 = 0; bl2 < 4; bl2++) {
      var blade = box(1.8, 14, 0.4, mat(0xbfae8a), 0, 7, 0, 0, hub);
      blade.rotation.z = bl2 * Math.PI / 2;
      blade.position.set(Math.sin(bl2 * Math.PI / 2) * -7, Math.cos(bl2 * Math.PI / 2) * 7, 0);
    }
    g.add(hub);
    BNW.Props.windmill = hub;

    // fields of wheat + fences
    var wheat = [];
    for (var f = 0; f < 5200; f++) {
      var fx = P.x + rnd(-260, 260), fz = P.z + rnd(-240, 240);
      var d2 = Math.abs(fx - P.x) < 45 && Math.abs(fz - P.z) < 40;
      if (d2) continue;
      var fy = W.heightAt(fx, fz);
      if (fy < 2) continue;
      wheat.push({ x: fx, y: fy, z: fz, ry: rnd(0, 6.3), s: rnd(0.8, 1.4) });
    }
    var wg = new THREE.ConeGeometry(0.35, 1.9, 3);
    wg.translate(0, 0.95, 0);
    instance(wg, mat(0xcaa94e, { flat: true }), wheat, false);

    var posts = [];
    for (var side = 0; side < 4; side++) {
      for (var pp = 0; pp < 44; pp++) {
        var t2 = pp / 44 * 2 - 1;
        var px = side < 2 ? P.x + t2 * 260 : P.x + (side === 2 ? -260 : 260);
        var pz2 = side < 2 ? P.z + (side === 0 ? -240 : 240) : P.z + t2 * 240;
        posts.push({ x: px, y: W.heightAt(px, pz2), z: pz2, ry: 0 });
      }
    }
    var pg = new THREE.BoxGeometry(0.22, 1.6, 0.22);
    pg.translate(0, 0.8, 0);
    instance(pg, mat(0x6b5540), posts, false);

    // cattle (very simple, but they read at distance)
    var cows = [];
    for (var cw = 0; cw < 40; cw++) {
      var cxx = P.x + rnd(-200, 200), czz = P.z + rnd(-200, 200);
      cows.push({ x: cxx, y: W.heightAt(cxx, czz), z: czz, ry: rnd(0, 6.3) });
    }
    var body = new THREE.BoxGeometry(2.4, 1.3, 1.1);
    body.translate(0, 1.35, 0);
    var legs = new THREE.BoxGeometry(0.22, 1.0, 0.22);
    var lg = [];
    [[0.8, 0.4], [0.8, -0.4], [-0.8, 0.4], [-0.8, -0.4]].forEach(function (o) {
      var l = legs.clone(); l.translate(o[0], 0.5, o[1]); lg.push(l);
    });
    lg.push(body);
    instance(mergeGeometries(lg), mat(0x3a3733), cows);
  }

  /* ------------------------------------------------------------------ *
   *  Mirage Oasis (desert waypoint)
   * ------------------------------------------------------------------ */
  function buildOasis() {
    var P = W.PLACES.oasis, y = P.y;
    var g = new THREE.Group(); group.add(g);

    var pond = new THREE.Mesh(new THREE.CircleGeometry(38, 32), mat(0x2f7f95, { transparent: true, opacity: 0.9 }));
    pond.rotation.x = -Math.PI / 2;
    pond.position.set(P.x, y + 0.5, P.z);
    g.add(pond);
    var rim = new THREE.Mesh(new THREE.RingGeometry(38, 48, 32), mat(0x6f8a4a));
    rim.rotation.x = -Math.PI / 2; rim.position.set(P.x, y + 0.35, P.z); g.add(rim);

    var palms = [];
    for (var i = 0; i < 26; i++) {
      var a = rand() * 6.283, r = 42 + rand() * 40;
      var px = P.x + Math.cos(a) * r, pz = P.z + Math.sin(a) * r;
      palms.push({ x: px, y: W.heightAt(px, pz), z: pz, ry: rand() * 6.3, s: rnd(0.9, 1.5) });
    }
    var pt = new THREE.CylinderGeometry(0.28, 0.5, 8.5, 6); pt.translate(0, 4.25, 0);
    instance(pt, mat(0x7a5f3c), palms);
    var frond = new THREE.ConeGeometry(0.6, 5, 4);
    var fl = [];
    for (var f = 0; f < 7; f++) {
      var fg = frond.clone();
      fg.rotateX(Math.PI * 0.5 - 0.3); fg.translate(0, 8.4, 2.4); fg.rotateY(f * 0.897);
      fl.push(fg);
    }
    instance(mergeGeometries(fl), mat(0x557f42, { flat: true }), palms);

    // caravan tents
    for (var t = 0; t < 5; t++) {
      var ta = t / 5 * 6.283;
      var tx = P.x + Math.cos(ta) * 95, tz = P.z + Math.sin(ta) * 95;
      var ty = W.heightAt(tx, tz);
      var tent = new THREE.Mesh(new THREE.ConeGeometry(7, 7, 6), mat(t % 2 ? 0xd9c9a4 : 0xc2a882, { flat: true }));
      tent.position.set(tx, ty + 3.4, tz); tent.castShadow = true; g.add(tent);
    }
  }

  /* ------------------------------------------------------------------ *
   *  Public build entry
   * ------------------------------------------------------------------ */
  function build(scene) {
    group = new THREE.Group();
    group.name = 'props';
    scene.add(group);

    buildAirfield();
    buildCity();
    buildRanch();
    buildOasis();

    // highway: city → airfield → ranch, and a desert spur
    buildRoad([[-1150, 1150], [-700, 900], [-200, 760], [300, 620], [700, 470], [700, 400]], 14, 0x46484d);
    buildRoad([[700, 400], [560, 700], [400, 980], [250, 1250]], 12, 0x46484d);
    buildRoad([[700, 400], [1100, 200], [1450, -140], [1750, -560]], 12, 0x5b5347);

    scatterNature(46000);
    return group;
  }

  function update(dt, night) {
    if (BNW.Props.windmill) BNW.Props.windmill.rotation.z += dt * 0.5;
    var e = night ? 1.0 : 0.06;
    for (var i = 0; i < litMaterials.length; i++) {
      litMaterials[i].emissiveIntensity = e;
    }
  }

  BNW.Props = {
    build: build,
    getGroup: function () { return group; },
    update: update,
    colliders: colliders,
    mergeGeometries: mergeGeometries,
    windowTexture: windowTexture,
    instance: function () { return instance.apply(null, arguments); },
    jitter: jitter,
    mat: mat,
    windmill: null,
    lighthouse: null
  };
})(window);
