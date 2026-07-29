/* ============================================================================
 *  Brave New World — the Transcontinental Railway
 *  A single closed loop that runs Port Aurelia → the plains → Meridian
 *  Airfield → Mirage Oasis → over the Aurelian Range → back down the coast.
 *  The profile is a "taut string" above the terrain: it follows the ground
 *  where it can and bridges the valleys where it can't.
 * ==========================================================================*/
(function (global) {
  'use strict';

  var BNW = global.BNW = global.BNW || {};
  var W = BNW.World;

  var GAUGE = 1.5;          // half-distance between rails * 2
  var RAILHEAD = 1.35;      // rail top above the sampled path point
  var CLEAR = 1.6;          // minimum clearance of the formation above ground

  // Route control points (x, z). Closed loop.
  var ROUTE = [
    [-1150, 1420],   // Port Aurelia Terminus
    [-620, 1520],
    [40, 1430],
    [430, 1180],     // Wheatfield Halt
    [760, 860],
    [820, 470],      // Meridian Airfield
    [1180, 180],
    [1520, -230],
    [1790, -560],    // Mirage Oasis
    [1980, -800],
    [1600, -880],
    [1150, -860],
    [700, -830],
    [250, -820],
    [-250, -830],
    [-700, -810],    // Cloudbreak Halt, under the Aurelian Range
    [-1100, -800],
    [-1450, -720],
    [-1620, -300],
    [-1660, 200],
    [-1560, 700],
    [-1400, 1080]
  ];

  var samples = [];      // {p:Vector3, t:Vector3, d:number}
  var totalLength = 0;
  var STATIONS = [];
  var group = null;

  function buildProfile() {
    // 1. dense XZ polyline from a closed Catmull-Rom through the route
    var pts = ROUTE.map(function (r) { return new THREE.Vector3(r[0], 0, r[1]); });
    var curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);
    var approxLen = curve.getLength();
    var count = Math.max(600, Math.round(approxLen / 6));
    var raw = [];
    for (var i = 0; i < count; i++) {
      var p = curve.getPoint(i / count);
      raw.push(p);
    }

    // 2. constrained smoothing of the vertical profile
    var y = new Float64Array(count), ground = new Float64Array(count);
    for (var g = 0; g < count; g++) {
      ground[g] = W.heightAt(raw[g].x, raw[g].z);
      // over water the formation sits on a viaduct just above the waves
      y[g] = Math.max(ground[g] + CLEAR, W.SEA_LEVEL + 7);
    }
    for (var it = 0; it < 420; it++) {
      for (var k = 0; k < count; k++) {
        var a = y[(k - 1 + count) % count], b = y[(k + 1) % count];
        var avg = (a + b) * 0.5;
        var floorY = Math.max(ground[k] + CLEAR, W.SEA_LEVEL + 7);
        y[k] = Math.max(floorY, avg);
      }
    }

    // 3. bake samples with tangents and arc length
    var acc = 0;
    for (var s = 0; s < count; s++) {
      var pt = new THREE.Vector3(raw[s].x, y[s], raw[s].z);
      samples.push({ p: pt, t: new THREE.Vector3(), d: 0, ground: ground[s] });
    }
    for (var s2 = 0; s2 < count; s2++) {
      var cur = samples[s2].p, nxt = samples[(s2 + 1) % count].p;
      samples[s2].t.copy(nxt).sub(cur).normalize();
      samples[s2].d = acc;
      acc += cur.distanceTo(nxt);
    }
    totalLength = acc;
  }

  /** position + orientation at a distance along the loop */
  var _m = new THREE.Matrix4();
  var _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
  var _up = new THREE.Vector3(0, 1, 0);

  function indexAt(dist) {
    var n = samples.length;
    var d = ((dist % totalLength) + totalLength) % totalLength;
    // samples are near-uniform, so start from a proportional guess
    var i = Math.min(n - 1, Math.max(0, Math.floor(d / totalLength * n)));
    while (samples[i].d > d) i = (i - 1 + n) % n;
    while (true) {
      var nx = (i + 1) % n;
      var dn = nx === 0 ? totalLength : samples[nx].d;
      if (d < dn) break;
      i = nx;
    }
    return i;
  }

  function sample(dist, outPos, outQuat, bankScale) {
    var n = samples.length;
    var d = ((dist % totalLength) + totalLength) % totalLength;
    var i = indexAt(d);
    var a = samples[i], b = samples[(i + 1) % n];
    var segEnd = ((i + 1) % n === 0) ? totalLength : b.d;
    var segLen = Math.max(0.0001, segEnd - a.d);
    var t = (d - a.d) / segLen;

    outPos.lerpVectors(a.p, b.p, t);

    _z.copy(a.t).lerp(b.t, t).normalize();
    // banking into curves for a bit of life
    var c = samples[(i + 6) % n].t;
    var turn = _z.x * c.z - _z.z * c.x;
    var bank = THREE.MathUtils.clamp(-turn * 2.4, -0.14, 0.14) * (bankScale === undefined ? 1 : bankScale);
    _up.set(Math.sin(bank) * _z.z, Math.cos(bank), -Math.sin(bank) * _z.x).normalize();

    _x.crossVectors(_up, _z).normalize();
    _y.crossVectors(_z, _x).normalize();
    _m.makeBasis(_x, _y, _z);
    outQuat.setFromRotationMatrix(_m);
    return outPos;
  }

  function nearestDistanceTo(x, z) {
    var best = 0, bd = Infinity;
    for (var i = 0; i < samples.length; i++) {
      var dx = samples[i].p.x - x, dz = samples[i].p.z - z;
      var d2 = dx * dx + dz * dz;
      if (d2 < bd) { bd = d2; best = i; }
    }
    return { dist: samples[best].d, index: best, sq: bd };
  }

  /* ------------------------------------------------------------------ *
   *  Track geometry
   * ------------------------------------------------------------------ */
  function ribbon(halfWidth, yOff, color, everyN) {
    var verts = [], idx = [], n = samples.length, row = 0;
    var side = new THREE.Vector3(), p = new THREE.Vector3();
    for (var i = 0; i <= n; i += (everyN || 1)) {
      var s = samples[i % n];
      side.set(-s.t.z, 0, s.t.x).normalize();
      for (var k = -1; k <= 1; k += 2) {
        p.copy(s.p).addScaledVector(side, k * halfWidth);
        verts.push(p.x, s.p.y + yOff, p.z);
      }
      if (row > 0) {
        var a = (row - 1) * 2, b = a + 1, c = row * 2, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
      row++;
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    var m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: color }));
    m.receiveShadow = true;
    m.frustumCulled = false;
    group.add(m);
    return m;
  }

  function buildTrack(scene) {
    group = new THREE.Group();
    group.name = 'railway';
    scene.add(group);

    // ballast shoulder + formation
    ribbon(4.4, -0.55, 0x584f45, 2);
    ribbon(3.1, 0.0, 0x6b6259, 1);

    // sleepers, rails, catenary and piers as instanced sets
    var ties = [], rails = [], piers = [], poles = [], girders = [];
    var side = new THREE.Vector3();
    var stepM = 2.6;
    var d = 0;
    var pos = new THREE.Vector3(), quat = new THREE.Quaternion();
    var e = new THREE.Euler();
    while (d < totalLength) {
      sample(d, pos, quat, 0);
      e.setFromQuaternion(quat, 'YXZ');
      ties.push({ x: pos.x, y: pos.y + 0.18, z: pos.z, ry: e.y, rx: e.x });
      d += stepM;
    }

    var tieGeo = new THREE.BoxGeometry(4.2, 0.24, 1.0);
    BNW.Props.instance(tieGeo, new THREE.MeshLambertMaterial({ color: 0x4a3d30 }), ties, false);

    // continuous rails via ribbons (cheap and perfectly aligned)
    railRibbon(GAUGE / 2, 0x9aa1a8);
    railRibbon(-GAUGE / 2, 0x9aa1a8);

    // piers where the formation is high above the ground, plus catenary masts
    var i;
    for (i = 0; i < samples.length; i += 6) {
      var s = samples[i];
      var clearance = s.p.y - Math.max(s.ground, W.SEA_LEVEL);
      if (clearance > 5.0) {
        piers.push({
          x: s.p.x, z: s.p.z,
          y: Math.max(s.ground, W.SEA_LEVEL - 2),
          sy: clearance / 10, ry: Math.atan2(s.t.x, s.t.z)
        });
      }
    }
    var pierGeo = new THREE.BoxGeometry(3.4, 10, 3.4);
    pierGeo.translate(0, 5, 0);
    BNW.Props.instance(pierGeo, new THREE.MeshLambertMaterial({ color: 0x8c8478 }),
      piers.map(function (p2) { return { x: p2.x, y: p2.y, z: p2.z, ry: p2.ry, sx: 1, sy: p2.sy, sz: 1 }; }));

    for (i = 0; i < samples.length; i += 15) {
      var sp = samples[i];
      side.set(-sp.t.z, 0, sp.t.x).normalize();
      poles.push({
        x: sp.p.x + side.x * 3.6, y: sp.p.y, z: sp.p.z + side.z * 3.6,
        ry: Math.atan2(sp.t.x, sp.t.z)
      });
    }
    var poleGeo = new THREE.BoxGeometry(0.28, 8.2, 0.28);
    poleGeo.translate(0, 4.1, 0);
    var armGeo = new THREE.BoxGeometry(0.18, 0.18, 4.0);
    armGeo.rotateY(Math.PI / 2);
    armGeo.translate(-1.9, 7.8, 0);
    BNW.Props.instance(BNW.Props.mergeGeometries([poleGeo, armGeo]),
      new THREE.MeshLambertMaterial({ color: 0x5a6068 }), poles);

    buildStations();
  }

  function railRibbon(offset, color) {
    var verts = [], idx = [], n = samples.length, row = 0;
    var side = new THREE.Vector3(), p = new THREE.Vector3();
    var HW = 0.09, HT = 0.24;
    for (var i = 0; i <= n; i++) {
      var s = samples[i % n];
      side.set(-s.t.z, 0, s.t.x).normalize();
      p.copy(s.p).addScaledVector(side, offset);
      var y0 = s.p.y + 0.3, y1 = y0 + HT;
      // 4 verts: outer-bottom, outer-top, inner-top, inner-bottom
      verts.push(p.x + side.x * HW, y0, p.z + side.z * HW);
      verts.push(p.x + side.x * HW, y1, p.z + side.z * HW);
      verts.push(p.x - side.x * HW, y1, p.z - side.z * HW);
      verts.push(p.x - side.x * HW, y0, p.z - side.z * HW);
      if (row > 0) {
        var a = (row - 1) * 4, b = row * 4;
        // outer face, top face, inner face
        idx.push(a + 0, b + 0, a + 1, a + 1, b + 0, b + 1);
        idx.push(a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
        idx.push(a + 2, b + 2, a + 3, a + 3, b + 2, b + 3);
      }
      row++;
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    var m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: color }));
    m.frustumCulled = false;
    m.castShadow = false; m.receiveShadow = true;
    group.add(m);
  }

  /* ------------------------------------------------------------------ *
   *  Stations
   * ------------------------------------------------------------------ */
  var STATION_DEFS = [
    { name: 'Port Aurelia Terminus', x: -1150, z: 1420 },
    { name: 'Wheatfield Halt', x: 430, z: 1180 },
    { name: 'Meridian Airfield', x: 820, z: 470 },
    { name: 'Mirage Oasis', x: 1790, z: -560 },
    { name: 'Cloudbreak Halt', x: -700, z: -810 }
  ];

  function buildStations() {
    var pos = new THREE.Vector3(), quat = new THREE.Quaternion(), e = new THREE.Euler();
    STATION_DEFS.forEach(function (def) {
      var nd = nearestDistanceTo(def.x, def.z);
      sample(nd.dist, pos, quat, 0);
      e.setFromQuaternion(quat, 'YXZ');
      var st = { name: def.name, dist: nd.dist, pos: pos.clone() };
      STATIONS.push(st);

      var g = new THREE.Group();
      g.position.copy(pos);
      g.rotation.y = e.y;
      group.add(g);

      // platform on both sides
      for (var s = -1; s <= 1; s += 2) {
        var plat = new THREE.Mesh(new THREE.BoxGeometry(5.5, 1.1, 92),
          new THREE.MeshLambertMaterial({ color: 0xb3ab9c }));
        plat.position.set(s * 5.6, 0.55, 0);
        plat.receiveShadow = true; plat.castShadow = true;
        g.add(plat);
      }
      // canopy
      var canopy = new THREE.Mesh(new THREE.BoxGeometry(20, 0.5, 46),
        new THREE.MeshLambertMaterial({ color: 0x3f4750 }));
      canopy.position.set(0, 7.2, 0);
      canopy.castShadow = true;
      g.add(canopy);
      for (var c = -2; c <= 2; c++) {
        for (var sd = -1; sd <= 1; sd += 2) {
          var col = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 6, 8),
            new THREE.MeshLambertMaterial({ color: 0x59616a }));
          col.position.set(sd * 8, 4.1, c * 20);
          g.add(col);
        }
      }
      // station house + sign
      var house = new THREE.Mesh(new THREE.BoxGeometry(16, 6.5, 12),
        new THREE.MeshLambertMaterial({ color: 0xd9cdb6, emissive: 0x241f16 }));
      house.position.set(13.5, 3.9, -26);
      house.castShadow = true; house.receiveShadow = true;
      g.add(house);
      var sign = makeSign(def.name);
      sign.position.set(6.6, 3.4, 8);
      sign.rotation.y = -Math.PI / 2;
      g.add(sign);
      var sign2 = sign.clone();
      sign2.position.set(-6.6, 3.4, -8);
      sign2.rotation.y = Math.PI / 2;
      g.add(sign2);
    });
    STATIONS.sort(function (a, b) { return a.dist - b.dist; });
  }

  function makeSign(text) {
    var c = document.createElement('canvas');
    c.width = 512; c.height = 96;
    var g = c.getContext('2d');
    g.fillStyle = '#1d2c46'; g.fillRect(0, 0, 512, 96);
    g.strokeStyle = '#e8c983'; g.lineWidth = 5; g.strokeRect(6, 6, 500, 84);
    g.fillStyle = '#f4f0e6';
    g.font = 'bold 42px Helvetica, Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 256, 52, 470);
    var tex = new THREE.CanvasTexture(c);
    var m = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.7),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    return m;
  }

  /**
   * Phase 1 — work out where the line runs and hand the formation to the
   * world as an earthworks corridor, so the terrain mesh is generated with
   * the cuttings and embankments already in it.
   */
  function prepare() {
    buildProfile();
    W.addCorridor(samples.map(function (s) { return s.p; }), 7.5, 26, 0.6);
  }

  /** Phase 2 — lay the physical track (after the terrain exists). */
  function build(scene) {
    buildTrack(scene);
    return group;
  }

  BNW.Railway = {
    prepare: prepare,
    build: build,
    getGroup: function () { return group; },
    sample: sample,
    nearestDistanceTo: nearestDistanceTo,
    get length() { return totalLength; },
    stations: STATIONS,
    samples: samples,
    RAILHEAD: RAILHEAD
  };
})(window);
