/* ============================================================================
 *  Brave New World — the "Aurelian Continental"
 *
 *  A six-car luxury express that runs its circuit in real time whether or not
 *  you are aboard. Every car has a walkable interior and you can pass between
 *  them through the gangways while it is moving.
 *
 *  Local axes per car: +Z forward, +Y up, +X left.
 * ==========================================================================*/
(function (global) {
  'use strict';

  var BNW = global.BNW = global.BNW || {};
  var W = BNW.World, F = BNW.Furn, MAT = BNW.MAT;

  var CAR_LEN = 24.0;        // centre-to-centre spacing
  var HALF = 11.4;           // body half length
  var HW = 1.55;             // interior half width
  var CEIL = 2.42;           // interior ceiling height
  var FLOOR_ABOVE_RAIL = 1.25;

  var LIVERY = 0x1d2b4a;
  var LIVERY_TRIM = 0xc9a227;
  var ROOF_COL = 0xd8d4c8;

  /* ------------------------------------------------------------------ *
   *  Shared car shell
   * ------------------------------------------------------------------ */
  function buildShell(g, opts) {
    opts = opts || {};
    var halfLen = opts.halfLen || HALF;
    var bodyMat = F.M(opts.color || LIVERY);
    var trimMat = F.M(LIVERY_TRIM);
    var roofMat = F.M(ROOF_COL);
    var glass = F.M(0x0e1820, { opacity: 0.55 });
    var metal = F.M(0x8f979f);

    // outer body (back-face culled, so it vanishes when you are inside)
    var body = new THREE.Mesh(new THREE.BoxGeometry(3.3, 3.05, halfLen * 2), bodyMat);
    body.position.set(0, 1.3, 0);
    body.castShadow = true;
    g.add(body);

    // roof
    var roof = new THREE.Mesh(new THREE.CylinderGeometry(1.66, 1.66, halfLen * 2, 18, 1, false, 0, Math.PI), roofMat);
    roof.rotation.z = Math.PI / 2;
    roof.rotation.y = Math.PI / 2;
    roof.scale.set(1, 1, 0.42);
    roof.position.set(0, 2.82, 0);
    roof.castShadow = true;
    g.add(roof);

    // gold cheat lines
    for (var s = -1; s <= 1; s += 2) {
      var l1 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.09, halfLen * 2), trimMat);
      l1.position.set(s * 1.66, 2.06, 0); g.add(l1);
      var l2 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.06, halfLen * 2), trimMat);
      l2.position.set(s * 1.66, 0.38, 0); g.add(l2);
    }

    // underframe + bogies
    var frame = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.4, halfLen * 2 - 0.6), F.M(0x2b2f36));
    frame.position.set(0, -0.32, 0);
    g.add(frame);
    var bogies = [];
    for (var b = -1; b <= 1; b += 2) {
      var bg = new THREE.Group();
      bg.position.set(0, -0.55, b * (halfLen - 3.6));
      g.add(bg);
      var frameB = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.42, 3.6), F.M(0x33383f));
      frameB.position.y = -0.05;
      bg.add(frameB);
      for (var a = -1; a <= 1; a += 2) {
        for (var w = -1; w <= 1; w += 2) {
          var wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.12, 16), F.M(0x4b5058));
          wheel.rotation.z = Math.PI / 2;
          wheel.position.set(w * 0.75, -0.42, a * 1.25);
          bg.add(wheel);
          var rim = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.04, 16), F.M(0x8b929a));
          rim.rotation.z = Math.PI / 2;
          rim.position.set(w * 0.82, -0.42, a * 1.25);
          bg.add(rim);
        }
        var axle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.6, 8), metal);
        axle.rotation.z = Math.PI / 2;
        axle.position.set(0, -0.42, a * 1.25);
        bg.add(axle);
      }
      bogies.push(bg);
    }

    // gangway bellows at each end
    if (opts.gangwayFront !== false) bellows(g, halfLen);
    if (opts.gangwayRear !== false) bellows(g, -halfLen);

    return { body: body, bogies: bogies };
  }

  function bellows(g, z) {
    var sign = z > 0 ? 1 : -1;
    for (var i = 0; i < 4; i++) {
      var ring = new THREE.Mesh(new THREE.BoxGeometry(2.1 - i * 0.05, 2.3 - i * 0.05, 0.1), F.M(0x1b1e22));
      ring.position.set(0, 1.2, z + sign * (0.14 + i * 0.16));
      g.add(ring);
    }
  }

  /**
   * Interior liner: floor, ceiling and side panels with gaps left for the
   * windows, so the world streams past as you walk about.
   */
  function buildLiner(g, opts) {
    opts = opts || {};
    var halfLen = opts.halfLen || HALF;
    var wallMat = F.M(opts.wall || 0xe8e1d2);
    var floorMat = F.M(opts.floor || 0x6a5647);
    var ceilMat = F.M(0xf1ece0);
    var winY = opts.winY || 1.35;
    var winH = opts.winH || 1.15;
    var winW = opts.winW || 2.0;
    var pitch = opts.winPitch || 3.4;

    F.box(g, HW * 2 + 0.1, 0.1, halfLen * 2, floorMat, 0, -0.05, 0);
    F.box(g, HW * 2 + 0.1, 0.08, halfLen * 2, ceilMat, 0, CEIL + 0.04, 0);

    // ceiling cove lighting
    F.stripLight(g, HW - 0.14, CEIL - 0.08, 0, halfLen * 2 - 1.2, 0, 0xffe9c6);
    F.stripLight(g, -(HW - 0.14), CEIL - 0.08, 0, halfLen * 2 - 1.2, 0, 0xffe9c6);

    var stations = [];
    var n = Math.floor((halfLen * 2 - 2.4) / pitch);
    var start = -(n - 1) * pitch / 2;
    for (var i = 0; i < n; i++) stations.push(start + i * pitch);
    if (opts.skipWindows) {
      stations = stations.filter(function (z) { return !opts.skipWindows(z); });
    }

    var winLow = winY - winH / 2, winHigh = winY + winH / 2;
    for (var s = -1; s <= 1; s += 2) {
      // sill band and header band run the whole length
      F.box(g, 0.1, winLow, halfLen * 2, wallMat, s * HW, winLow / 2, 0);
      F.box(g, 0.1, CEIL - winHigh, halfLen * 2, wallMat, s * HW, (CEIL + winHigh) / 2, 0);
      // pillars between the windows
      var edges = [-halfLen];
      stations.forEach(function (z) { edges.push(z - winW / 2, z + winW / 2); });
      edges.push(halfLen);
      for (var e = 0; e < edges.length; e += 2) {
        var a = edges[e], b2 = edges[e + 1];
        if (b2 - a < 0.02) continue;
        F.box(g, 0.1, winH, b2 - a, wallMat, s * HW, winY, (a + b2) / 2);
      }
      // glazing, inside and out (the outer pane is what reads as a window
      // when you are stood on the platform)
      stations.forEach(function (z) {
        F.window(g, s * (HW - 0.03), winY, z, winW, winH, s > 0 ? -Math.PI / 2 : Math.PI / 2,
          F.M(0x9fd0ea, { opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }));
        F.box(g, 0.04, winH + 0.16, winW + 0.16, F.M(0x101a24), s * 1.662, winY, z);
        F.box(g, 0.03, winH, winW, F.M(0x24404f, { opacity: 0.55 }), s * 1.675, winY, z);
      });
    }
    return stations;
  }

  /**
   * The gangway plate that bridges the 1.2 m gap between two cars. Both
   * neighbours put down a plate that overlaps in the middle, so the walking
   * surface is continuous while you cross.
   */
  /**
   * Bridge the gap to the next car. The rake is not uniform — the locomotive
   * is shorter than the coaches — so the plate is sized from the real gap and
   * runs all the way to the neighbour's end, giving the two plates an overlap
   * to hand over on.
   */
  function gangwayFloor(I, halfLen, sign, gap) {
    var z0 = sign * (halfLen - 0.2), z1 = sign * (halfLen + gap + 0.1);
    I.addFloor(-0.55, Math.min(z0, z1), 0.55, Math.max(z0, z1), 0);
    I.addWall(0.55, Math.min(z0, z1), 0.95, Math.max(z0, z1), 0, CEIL);
    I.addWall(-0.95, Math.min(z0, z1), -0.55, Math.max(z0, z1), 0, CEIL);
  }

  function stdCollision(I, halfLen, hasFrontDoor, hasRearDoor) {
    halfLen = halfLen || HALF;
    I.addFloor(-HW + 0.08, -halfLen + 0.15, HW - 0.08, halfLen - 0.15, 0);
    I.addWall(HW - 0.06, -halfLen, HW + 0.4, halfLen, 0, CEIL);
    I.addWall(-HW - 0.4, -halfLen, -HW + 0.06, halfLen, 0, CEIL);
    // end walls, with a gap in the middle where the gangway door is
    var doorHalf = 0.5;
    if (hasFrontDoor === false) {
      I.addWall(-HW, halfLen - 0.2, HW, halfLen, 0, CEIL);
    } else {
      I.addWall(doorHalf, halfLen - 0.2, HW, halfLen, 0, CEIL);
      I.addWall(-HW, halfLen - 0.2, -doorHalf, halfLen, 0, CEIL);
    }
    if (hasRearDoor === false) {
      I.addWall(-HW, -halfLen, HW, -halfLen + 0.2, 0, CEIL);
    } else {
      I.addWall(doorHalf, -halfLen, HW, -halfLen + 0.2, 0, CEIL);
      I.addWall(-HW, -halfLen, -doorHalf, -halfLen + 0.2, 0, CEIL);
    }
  }

  function endDoor(g, z, halfLen) {
    var sign = z > 0 ? 1 : -1;
    F.box(g, 1.1, 2.1, 0.06, F.M(0x8a6a45), 0, 1.05, sign * (halfLen - 0.12));
    F.box(g, 0.7, 0.9, 0.02, F.M(0xa9cfe0, { opacity: 0.35, depthWrite: false }), 0, 1.5, sign * (halfLen - 0.16));
    F.box(g, 1.3, 0.14, 0.1, F.M(0xc9a227), 0, 2.2, sign * (halfLen - 0.12));
  }

  /* ------------------------------------------------------------------ *
   *  Individual cars
   * ------------------------------------------------------------------ */
  var CARS = [];

  // 1 — Locomotive
  CARS.push({
    key: 'loco', title: 'Locomotive',
    build: function (root, car, train) {
      var g = new THREE.Group(); root.add(g);
      var halfLen = 10.5;
      buildShell(g, { halfLen: halfLen, gangwayFront: false, color: 0x16233d });

      // nose
      var nose = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.4, 2.2), F.M(0x16233d));
      nose.position.set(0, 1.4, halfLen + 1.0);
      nose.rotation.x = 0.0;
      g.add(nose);
      var raked = new THREE.Mesh(new THREE.BoxGeometry(3.24, 1.2, 1.4), F.M(0x0f1930));
      raked.position.set(0, 0.72, halfLen + 1.7);
      raked.rotation.x = 0.5;
      g.add(raked);
      // windscreen
      var ws = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.15), F.M(0x0c1620, { opacity: 0.5 }));
      ws.position.set(0, 2.1, halfLen + 2.06);
      ws.rotation.x = -0.22;
      g.add(ws);
      // headlights
      for (var s = -1; s <= 1; s += 2) {
        var hl = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff3d0 }));
        hl.position.set(s * 1.0, 1.0, halfLen + 2.05);
        g.add(hl);
      }
      var pilot = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.7, 0.4), F.M(0x2c3138));
      pilot.position.set(0, 0.1, halfLen + 2.0);
      g.add(pilot);
      // pantograph
      var pan = new THREE.Group();
      pan.position.set(0, 3.05, -3);
      g.add(pan);
      var armA = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.2, 0.08), F.M(0x9aa1a8));
      armA.position.set(0, 0.6, 0.4); armA.rotation.x = 0.5; pan.add(armA);
      var armB = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.2, 0.08), F.M(0x9aa1a8));
      armB.position.set(0, 0.6, -0.4); armB.rotation.x = -0.5; pan.add(armB);
      var shoe = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 0.24), F.M(0xb9c0c7));
      shoe.position.set(0, 1.2, 0); pan.add(shoe);

      // ---- cab interior ----
      buildLiner(g, {
        halfLen: halfLen, wall: 0xd9d4c8, floor: 0x3d4148,
        winY: 1.55, winH: 0.95, winW: 1.5, winPitch: 3.2
      });
      // driving desk
      F.box(g, 2.6, 0.75, 0.6, F.M(0x2b3038), 0, 0.85, halfLen - 0.9);
      F.instrumentPanel(g, 0, 1.28, halfLen - 1.2, 2.4, 0.5, 0).rotation.x = -0.4;
      var driverScreen = F.screen(g, -0.85, 1.05, halfLen - 1.22, 0.7, 0.4, 0,
        F.screenTexture(['LINE  AURELIAN LOOP', 'NEXT  ---', 'ATP   ACTIVE'], '#04121a', '#7fe3b0', 300, 180));
      driverScreen.rotation.x = -0.4; driverScreen.scale.x = -1;
      // throttle + brake handles
      var thr = F.cyl(g, 0.035, 0.04, 0.32, 8, F.M(0x1b1e22), 0.5, 1.0, halfLen - 1.5);
      thr.rotation.x = -0.35;
      var brk = F.cyl(g, 0.035, 0.04, 0.32, 8, F.M(0x8e2f2f), -0.5, 1.0, halfLen - 1.5);
      brk.rotation.x = 0.2;
      F.chair(g, 0, 0, halfLen - 2.3, 0, { width: 0.62, depth: 0.56, material: F.M(0x2f3b4a) });
      car.interior.addSeat('driver', 0, 0, halfLen - 2.3, 0, 'Sit at the driving desk', { pilot: true });
      F.chair(g, 1.0, 0, halfLen - 3.4, 0, { width: 0.5, depth: 0.5, material: F.M(0x2f3b4a) });
      car.interior.addSeat('secman', 1.0, 0, halfLen - 3.4, 0, 'Sit down');

      // machine room: humming cabinets down the port side, walkway to starboard
      for (var m = 0; m < 5; m++) {
        F.box(g, 1.0, 1.9, 1.4, F.M(0x4a515a), 0.95, 0.95, -1.0 - m * 1.7);
        F.box(g, 1.04, 0.12, 0.9, F.M(0x2b3038), 0.95, 1.5, -1.0 - m * 1.7);
        F.box(g, 0.06, 0.5, 0.5, F.M(0x1d2126), 0.44, 1.2, -1.0 - m * 1.7);
      }
      F.ceilingLight(g, 0, CEIL - 0.06, halfLen - 2.5, 0xfff0d0, 0);
      F.ceilingLight(g, 0, CEIL - 0.06, -4, 0xd8e4ff, 0);
      endDoor(g, -halfLen, halfLen);

      var I = car.interior;
      I.addFloor(-HW + 0.08, -halfLen + 0.15, HW - 0.08, halfLen - 0.15, 0);
      I.addWall(HW - 0.06, -halfLen, HW + 0.4, halfLen, 0, CEIL);
      I.addWall(-HW - 0.4, -halfLen, -HW + 0.06, halfLen, 0, CEIL);
      I.addWall(-HW, halfLen - 0.35, HW, halfLen, 0, CEIL);          // cab front
      I.addWall(0.5, -halfLen, HW, -halfLen + 0.2, 0, CEIL);
      I.addWall(-HW, -halfLen, -0.5, -halfLen + 0.2, 0, CEIL);
      I.addWallBox(0, halfLen - 0.9, 2.6, 0.7, 0, 1.2);
      for (var m2 = 0; m2 < 5; m2++) I.addWallBox(0.98, -1.0 - m2 * 1.7, 1.15, 1.5, 0, 1.9);
      car.halfLen = halfLen;
    }
  });

  // 2 — Observation lounge
  CARS.push({
    key: 'lounge', title: 'Observation Lounge',
    build: function (root, car) {
      var g = new THREE.Group(); root.add(g);
      buildShell(g, {});
      buildLiner(g, { winY: 1.4, winH: 1.3, winW: 2.4, winPitch: 3.6 });
      var I = car.interior;

      F.rug(g, 0, 0.02, 0, 2.6, 20, F.M(0x5c4033));
      // armchairs in facing pairs with occasional tables
      var zs = [7.6, 3.8, -3.8, -7.6];
      zs.forEach(function (z, i) {
        var facing = z > 0 ? Math.PI : 0;
        F.chair(g, 0.95, 0, z, facing, { material: MAT.leather, width: 0.68 });
        F.chair(g, -0.95, 0, z, facing, { material: MAT.leather, width: 0.68 });
        I.addSeat('lg' + i + 'a', 0.95, 0, z, facing, 'Settle into the armchair');
        I.addSeat('lg' + i + 'b', -0.95, 0, z, facing, 'Settle into the armchair');
      });
      F.table(g, 0.95, 0, 5.7, 0.7, 0.9, 0.6, MAT.walnut);
      F.table(g, -0.95, 0, 5.7, 0.7, 0.9, 0.6, MAT.walnut);
      F.table(g, 0.95, 0, -5.7, 0.7, 0.9, 0.6, MAT.walnut);
      F.table(g, -0.95, 0, -5.7, 0.7, 0.9, 0.6, MAT.walnut);
      // reading lamps & luggage racks
      for (var s = -1; s <= 1; s += 2) {
        F.box(g, 0.3, 0.05, 19, MAT.walnutLight, s * 1.34, 2.02, 0);
        for (var l = -3; l <= 3; l++) {
          F.cyl(g, 0.07, 0.07, 0.14, 8, F.M(0xffe9c0), s * 1.3, 1.98, l * 2.8);
        }
      }
      F.plant(g, 1.05, 0, 0, 1.0);
      F.plant(g, -1.05, 0, 0, 1.0);
      F.ceilingLight(g, 0, CEIL - 0.06, 6, 0xffe4bc, 0);
      F.ceilingLight(g, 0, CEIL - 0.06, -6, 0xffe4bc, 0);
      endDoor(g, HALF, HALF); endDoor(g, -HALF, HALF);
      stdCollision(I, HALF, true, true);
      I.addWallBox(0.95, 5.7, 0.8, 1.0, 0, 0.7);
      I.addWallBox(-0.95, 5.7, 0.8, 1.0, 0, 0.7);
      car.halfLen = HALF;
    }
  });

  // 3 — Dining car
  CARS.push({
    key: 'dining', title: 'Dining Car',
    build: function (root, car) {
      var g = new THREE.Group(); root.add(g);
      buildShell(g, {});
      buildLiner(g, { winY: 1.4, winH: 1.2, winW: 2.1, winPitch: 3.2, floor: 0x7a6248 });
      var I = car.interior;

      // four tables of four
      var tz = [7.4, 3.2, -1.0, -5.2];
      tz.forEach(function (z, i) {
        F.table(g, 0.86, 0, z, 0.9, 1.3, 0.74, MAT.walnut);
        F.table(g, -0.86, 0, z, 0.9, 1.3, 0.74, MAT.walnut);
        // place settings
        for (var q = -1; q <= 1; q += 2) {
          for (var sd = -1; sd <= 1; sd += 2) {
            F.cyl(g, 0.12, 0.12, 0.02, 12, F.M(0xf7f4ec), sd * 0.86 + q * 0.0, 0.78, z + q * 0.38);
          }
        }
        F.cyl(g, 0.035, 0.05, 0.22, 8, F.M(0xe8c983), 0.86, 0.86, z);
        F.cyl(g, 0.035, 0.05, 0.22, 8, F.M(0xe8c983), -0.86, 0.86, z);
        [-1, 1].forEach(function (q2, qi) {
          F.chair(g, 1.18, 0, z + q2 * 0.62, q2 > 0 ? Math.PI : 0,
            { width: 0.46, depth: 0.46, pedestal: false, material: F.M(0x7d2f36) });
          F.chair(g, 0.5, 0, z + q2 * 0.62, q2 > 0 ? Math.PI : 0,
            { width: 0.46, depth: 0.46, pedestal: false, material: F.M(0x7d2f36) });
          F.chair(g, -1.18, 0, z + q2 * 0.62, q2 > 0 ? Math.PI : 0,
            { width: 0.46, depth: 0.46, pedestal: false, material: F.M(0x7d2f36) });
          F.chair(g, -0.5, 0, z + q2 * 0.62, q2 > 0 ? Math.PI : 0,
            { width: 0.46, depth: 0.46, pedestal: false, material: F.M(0x7d2f36) });
          I.addSeat('dn' + i + qi + 'a', 1.18, 0, z + q2 * 0.62, q2 > 0 ? Math.PI : 0, 'Take a table');
          I.addSeat('dn' + i + qi + 'b', -1.18, 0, z + q2 * 0.62, q2 > 0 ? Math.PI : 0, 'Take a table');
        });
        I.addWallBox(0.86, z, 0.95, 1.35, 0, 0.78);
        I.addWallBox(-0.86, z, 0.95, 1.35, 0, 0.78);
      });

      // pantry at the rear
      F.box(g, HW * 2, CEIL, 0.1, F.M(0xd9d1bf), 0, CEIL / 2, -7.6);
      F.door(g, 0.9, 0, -7.6, 0.9, 2.0, 0, MAT.walnutLight);
      F.galley(g, 0.9, 0, -9.6, -Math.PI / 2, 2.6);
      F.counter(g, -0.9, 0, -9.0, 0.6, 3.0, 0.95, MAT.metal, MAT.walnut);
      F.ceilingLight(g, 0, CEIL - 0.06, -9.4, 0xfff2dc, 0);

      // chandeliers
      [6.0, 1.5, -3.5].forEach(function (z) {
        F.cyl(g, 0.02, 0.02, 0.28, 6, F.M(0x9aa1a8), 0, CEIL - 0.16, z);
        F.cyl(g, 0.22, 0.10, 0.2, 12, F.M(0xffe6b0), 0, CEIL - 0.36, z);
        F.ceilingLight(g, 0, CEIL - 0.36, z, 0xffe0a8, 0);
      });

      endDoor(g, HALF, HALF); endDoor(g, -HALF, HALF);
      stdCollision(I, HALF, true, true);
      I.addWall(-HW, -7.66, -0.45, -7.54, 0, CEIL);
      I.addWall(0.45, -7.66, HW, -7.54, 0, CEIL);
      I.addWallBox(0.9, -9.6, 0.8, 2.6, 0, 1.5);
      I.addWallBox(-0.9, -9.0, 0.8, 3.0, 0, 1.5);
      car.halfLen = HALF;
    }
  });

  // 4 — Bar & piano car
  CARS.push({
    key: 'bar', title: 'Bar Car',
    build: function (root, car) {
      var g = new THREE.Group(); root.add(g);
      buildShell(g, {});
      buildLiner(g, { winY: 1.42, winH: 1.25, winW: 2.2, winPitch: 3.5, wall: 0xdfd3bc, floor: 0x4b3628 });
      var I = car.interior;

      // bar counter along the port side
      var barZ = 4.0;
      F.counter(g, 0.9, 0, barZ, 1.1, 8.0, 1.08, F.M(0x2f2018), MAT.walnut);
      F.box(g, 1.15, 0.06, 8.2, MAT.walnutLight, 0.9, 1.13, barZ);
      // back bar with bottles
      F.cabinet(g, -1.25, 0, barZ, 0.5, 7.6, 1.9, F.M(0x3a2a1e));
      for (var b = 0; b < 26; b++) {
        var bz = barZ - 3.4 + (b % 13) * 0.55;
        var by = 1.2 + Math.floor(b / 13) * 0.55;
        F.cyl(g, 0.045, 0.055, 0.3, 7,
          F.M([0x5b7f3a, 0x8a4b2a, 0x2f4f6b, 0xa88b3a][b % 4]), -1.15, by, bz);
      }
      F.stripLight(g, -1.1, 1.15, barZ, 7.2, 0, 0xffd79a);
      // stools
      for (var st = 0; st < 5; st++) {
        var sz = barZ - 3.2 + st * 1.6;
        F.cyl(g, 0.22, 0.16, 0.12, 12, F.M(0x7d2f36), 0.1, 0.78, sz);
        F.cyl(g, 0.05, 0.06, 0.72, 8, MAT.metalDark, 0.1, 0.4, sz);
        F.cyl(g, 0.2, 0.2, 0.04, 12, MAT.metalDark, 0.1, 0.03, sz);
        I.addSeat('stool' + st, 0.1, 0, sz, Math.PI / 2, 'Take a stool at the bar', { seatH: 0.84 });
      }

      // lounge seating aft
      F.sofa(g, 1.0, 0, -5.0, -Math.PI / 2, 3.2, MAT.leatherDark);
      F.sofa(g, -1.0, 0, -5.0, Math.PI / 2, 3.2, MAT.leatherDark);
      I.addSeat('bl1', 0.85, 0, -4.2, -Math.PI / 2, 'Sit down');
      I.addSeat('bl2', 0.85, 0, -5.8, -Math.PI / 2, 'Sit down');
      I.addSeat('bl3', -0.85, 0, -4.2, Math.PI / 2, 'Sit down');
      I.addSeat('bl4', -0.85, 0, -5.8, Math.PI / 2, 'Sit down');
      F.table(g, 0, 0, -5.0, 0.7, 1.2, 0.5, MAT.walnut);

      // baby grand at the rear
      var piano = new THREE.Group();
      piano.position.set(0, 0, -9.0);
      g.add(piano);
      F.box(piano, 1.5, 0.24, 1.9, F.M(0x14100e), 0, 0.86, 0);
      F.box(piano, 1.52, 0.05, 1.92, F.M(0x2a211c), 0, 1.0, 0);
      // lid, hinged along the port edge and propped open
      var lidPivot = new THREE.Group();
      lidPivot.position.set(0.75, 1.02, 0);
      lidPivot.rotation.z = -0.62;
      piano.add(lidPivot);
      F.box(lidPivot, 1.5, 0.05, 1.9, F.M(0x14100e), -0.75, 0, 0);
      var prop = F.cyl(piano, 0.02, 0.02, 0.8, 6, F.M(0x9aa1a8), -0.3, 1.35, -0.6);
      prop.rotation.z = 0.35;
      F.box(piano, 1.2, 0.05, 0.22, F.M(0xf2efe6), 0, 0.76, 0.86);   // keys
      for (var k = 0; k < 14; k++) {
        F.box(piano, 0.05, 0.04, 0.14, F.M(0x14100e), -0.52 + k * 0.08, 0.79, 0.82);
      }
      for (var lgn = 0; lgn < 3; lgn++) {
        var la = lgn / 3 * 6.283;
        F.cyl(piano, 0.05, 0.06, 0.74, 8, F.M(0x14100e), Math.sin(la) * 0.55, 0.37, Math.cos(la) * 0.7);
      }
      F.cyl(piano, 0.28, 0.28, 0.1, 12, F.M(0x7d2f36), 0, 0.55, 1.35);
      F.cyl(piano, 0.04, 0.05, 0.5, 8, MAT.metalDark, 0, 0.28, 1.35);
      I.addSeat('piano', 0, 0, -7.65, Math.PI, 'Sit at the piano', { seatH: 0.6 });

      F.ceilingLight(g, 0, CEIL - 0.06, 4, 0xffdca8, 0);
      F.ceilingLight(g, 0, CEIL - 0.06, -5, 0xffdca8, 0);
      F.ceilingLight(g, 0, CEIL - 0.06, -9, 0xffdca8, 0);

      endDoor(g, HALF, HALF); endDoor(g, -HALF, HALF);
      stdCollision(I, HALF, true, true);
      I.addWallBox(0.9, barZ, 1.3, 8.0, 0, 1.15);
      I.addWallBox(-1.25, barZ, 0.7, 7.6, 0, 1.9);
      I.addWallBox(1.0, -5.0, 0.9, 3.2, 0, 0.85);
      I.addWallBox(-1.0, -5.0, 0.9, 3.2, 0, 0.85);
      I.addWallBox(0, -9.0, 1.6, 2.0, 0, 0.95);
      car.halfLen = HALF;
    }
  });

  // 5 — Sleeper car
  CARS.push({
    key: 'sleeper', title: 'Sleeping Car',
    build: function (root, car) {
      var g = new THREE.Group(); root.add(g);
      buildShell(g, {});
      // corridor windows on the starboard side only; compartments to port
      buildLiner(g, { winY: 1.4, winH: 1.15, winW: 1.5, winPitch: 2.6, wall: 0xe4dccb, floor: 0x5e4636 });
      var I = car.interior;

      // corridor runs along x = -0.95 .. -1.5 (starboard side)
      F.rug(g, -1.05, 0.02, 0, 0.9, 21, F.M(0x6b3f3a));

      var comps = [7.2, 3.6, 0.0, -3.6, -7.2];
      comps.forEach(function (z, i) {
        var cg = new THREE.Group();
        cg.position.set(0, 0, z);
        g.add(cg);
        // partition walls
        F.box(cg, 2.0, CEIL, 0.08, F.M(0xd9cfba), 0.5, CEIL / 2, 1.75);
        F.box(cg, 2.0, CEIL, 0.08, F.M(0xd9cfba), 0.5, CEIL / 2, -1.75);
        // corridor wall with a sliding door
        F.box(cg, 0.08, CEIL, 1.0, F.M(0xc7bda8), -0.5, CEIL / 2, -1.2);
        F.box(cg, 0.08, 0.5, 2.6, F.M(0xc7bda8), -0.5, CEIL - 0.25, 0.4);
        F.box(cg, 0.08, 2.05, 1.4, MAT.walnutLight, -0.5, 1.02, 0.85);   // door
        F.box(cg, 0.05, 0.05, 0.3, MAT.gold, -0.55, 1.0, 0.35);

        // berth
        F.box(cg, 1.5, 0.34, 2.0, MAT.walnut, 0.72, 0.32, 0);
        F.box(cg, 1.42, 0.18, 1.94, F.M(0xf2efe6), 0.72, 0.58, 0);
        F.box(cg, 1.42, 0.06, 0.9, F.M(0x27374d), 0.72, 0.68, -0.4);
        F.box(cg, 0.5, 0.12, 0.34, F.M(0xffffff), 0.72, 0.72, 0.75);
        // upper bunk folded away
        F.box(cg, 1.5, 0.12, 1.9, MAT.walnutLight, 0.75, 1.75, 0);
        // small table + lamp + window blind
        F.box(cg, 0.5, 0.05, 0.5, MAT.walnut, 0.9, 0.85, -0.9);
        F.cyl(cg, 0.09, 0.11, 0.2, 10, F.M(0xffe2ae), 0.9, 0.98, -0.9);
        I.addSeat('berth' + i, 0.72, 0.6, z, Math.PI, 'Lie down in berth ' + (i + 1), { lie: true });

        // collision: compartment walls with a doorway
        I.addWall(-0.5 - 0.06, z + 1.7, HW, z + 1.8, 0, CEIL);
        I.addWall(-0.5 - 0.06, z - 1.8, HW, z - 1.7, 0, CEIL);
        I.addWall(-0.56, z - 1.8, -0.44, z + 0.15, 0, CEIL);
        I.addWallBox(0.72, z, 1.6, 2.0, 0, 0.75);
      });

      // attendant's station at the end
      F.counter(g, 0.7, 0, -10.0, 1.4, 0.7, 0.95, MAT.metal, MAT.walnut);
      F.ceilingLight(g, -1.0, CEIL - 0.06, 6, 0xffe0b0, 0);
      F.ceilingLight(g, -1.0, CEIL - 0.06, 0, 0xffe0b0, 0);
      F.ceilingLight(g, -1.0, CEIL - 0.06, -6, 0xffe0b0, 0);

      endDoor(g, HALF, HALF); endDoor(g, -HALF, HALF);
      stdCollision(I, HALF, true, true);
      car.halfLen = HALF;
    }
  });

  // 6 — Rear observation car with an open platform
  CARS.push({
    key: 'obs', title: 'Rear Observation Car',
    build: function (root, car) {
      var g = new THREE.Group(); root.add(g);
      var halfLen = HALF;
      buildShell(g, { halfLen: halfLen, gangwayRear: false });
      buildLiner(g, {
        halfLen: halfLen, winY: 1.45, winH: 1.4, winW: 2.6, winPitch: 3.8,
        wall: 0xeee6d5, floor: 0x6d5240,
        skipWindows: function (z) { return z < -8.0; }
      });
      var I = car.interior;

      F.rug(g, 0, 0.02, 2, 2.6, 14, F.M(0x4d3b33));
      // club chairs around low tables
      [[0.95, 6.5], [-0.95, 6.5], [0.95, 2.6], [-0.95, 2.6]].forEach(function (p, i) {
        F.chair(g, p[0], 0, p[1], p[1] > 4 ? Math.PI : 0, { material: MAT.leather, width: 0.7 });
        I.addSeat('ob' + i, p[0], 0, p[1], p[1] > 4 ? Math.PI : 0, 'Settle in');
      });
      F.table(g, 0.95, 0, 4.5, 0.7, 0.9, 0.6, MAT.walnut);
      F.table(g, -0.95, 0, 4.5, 0.7, 0.9, 0.6, MAT.walnut);
      // writing desk & bookcase
      F.counter(g, 1.05, 0, -1.5, 0.8, 2.4, 0.76, MAT.walnutLight, MAT.walnut);
      F.chair(g, 0.35, 0, -1.5, -Math.PI / 2, { width: 0.5, depth: 0.5, pedestal: false, material: MAT.leatherDark });
      I.addSeat('desk', 0.35, 0, -1.5, -Math.PI / 2, 'Sit at the writing desk');
      F.cabinet(g, -1.15, 0, -1.5, 0.6, 3.0, 1.7, MAT.walnut);
      for (var bk = 0; bk < 30; bk++) {
        F.box(g, 0.16, 0.26, 0.05,
          F.M([0x7d2f36, 0x2f4f6b, 0x3f5f3a, 0x6b4b2a][bk % 4]),
          -1.05, 0.75 + Math.floor(bk / 15) * 0.5, -2.8 + (bk % 15) * 0.19);
      }

      // rear saloon doors onto the open platform
      F.box(g, HW * 2, CEIL, 0.1, F.M(0xe0d8c6), 0, CEIL / 2, -8.2);
      F.door(g, 0.5, 0, -8.2, 0.9, 2.0, 0, MAT.walnutLight);
      I.addWall(-HW, -8.26, -0.95, -8.14, 0, CEIL);
      I.addWall(0.95, -8.26, HW, -8.14, 0, CEIL);

      // glazed saloon door in the car's rear end, seen from the platform
      F.box(g, 1.25, 2.25, 0.06, F.M(0x8a6a45), 0, 1.12, -halfLen - 0.05);
      F.box(g, 0.95, 1.75, 0.03, F.M(0x9fd0ea, { opacity: 0.3, depthWrite: false }),
        0, 1.22, -halfLen - 0.09);
      F.box(g, 1.5, 0.16, 0.1, F.M(LIVERY_TRIM), 0, 2.34, -halfLen - 0.05);

      // ---- open observation platform ----
      var plat = new THREE.Group();
      plat.position.set(0, 0, -halfLen - 1.4);
      g.add(plat);
      F.box(plat, 3.1, 0.12, 3.0, F.M(0x8a6a45), 0, -0.06, 0);
      // ornate brass railing
      var railMat = F.M(0xc9a227);
      F.box(plat, 3.1, 0.09, 0.09, railMat, 0, 1.05, -1.45);
      F.box(plat, 0.09, 0.09, 3.0, railMat, 1.5, 1.05, 0);
      F.box(plat, 0.09, 0.09, 3.0, railMat, -1.5, 1.05, 0);
      for (var r = 0; r < 9; r++) {
        F.cyl(plat, 0.035, 0.035, 1.05, 6, railMat, -1.4 + r * 0.35, 0.52, -1.45);
      }
      for (var r2 = 0; r2 < 8; r2++) {
        F.cyl(plat, 0.035, 0.035, 1.05, 6, railMat, 1.5, 0.52, -1.3 + r2 * 0.36);
        F.cyl(plat, 0.035, 0.035, 1.05, 6, railMat, -1.5, 0.52, -1.3 + r2 * 0.36);
      }
      // canopy + tail lamp + drumhead sign
      F.box(plat, 3.3, 0.1, 3.2, F.M(0xd8d4c8), 0, 2.5, 0);
      F.cyl(plat, 0.05, 0.05, 1.4, 6, railMat, 1.4, 1.75, -1.35);
      F.cyl(plat, 0.05, 0.05, 1.4, 6, railMat, -1.4, 1.75, -1.35);
      var lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0xff5a4a }));
      lamp.position.set(0, 1.5, -1.5);
      plat.add(lamp);
      var sign = makeDrumhead();
      sign.position.set(0, 1.9, -1.52);
      sign.rotation.y = Math.PI;
      plat.add(sign);

      I.addFloor(-1.45, -halfLen - 2.85, 1.45, -halfLen + 0.05, 0);
      I.addWall(1.45, -halfLen - 3.0, 1.75, -halfLen + 0.1, 0, 1.15);
      I.addWall(-1.75, -halfLen - 3.0, -1.45, -halfLen + 0.1, 0, 1.15);
      I.addWall(-1.75, -halfLen - 3.0, 1.75, -halfLen - 2.8, 0, 1.15);

      F.ceilingLight(g, 0, CEIL - 0.06, 5, 0xffe4bc, 0);
      F.ceilingLight(g, 0, CEIL - 0.06, -2, 0xffe4bc, 0);
      endDoor(g, halfLen, halfLen);
      stdCollision(I, halfLen, true, false);
      I.addWallBox(1.05, -1.5, 0.9, 2.4, 0, 0.8);
      I.addWallBox(-1.15, -1.5, 0.7, 3.0, 0, 1.7);
      car.halfLen = halfLen;
    }
  });

  function makeDrumhead() {
    var c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    var g = c.getContext('2d');
    g.fillStyle = '#1d2b4a'; g.beginPath(); g.arc(128, 128, 124, 0, 6.283); g.fill();
    g.strokeStyle = '#c9a227'; g.lineWidth = 8; g.stroke();
    g.fillStyle = '#f2ecdc';
    g.textAlign = 'center';
    g.font = 'bold 30px Georgia, serif';
    g.fillText('AURELIAN', 128, 108);
    g.fillText('CONTINENTAL', 128, 146);
    g.font = '18px Georgia, serif';
    g.fillStyle = '#c9a227';
    g.fillText('— 1st CLASS —', 128, 182);
    var tex = new THREE.CanvasTexture(c);
    return new THREE.Mesh(new THREE.CircleGeometry(0.62, 32),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
  }

  /* ------------------------------------------------------------------ *
   *  Train assembly and motion
   * ------------------------------------------------------------------ */
  function create(scene) {
    var R = BNW.Railway;
    var train = {
      type: 'train',
      name: 'Aurelian Continental',
      subtitle: 'Transcontinental luxury express',
      distance: R.length * 0.5,
      speed: 0,
      maxSpeed: 30,
      cars: [],
      dwell: 0,
      nextStation: null,
      root: new THREE.Group()
    };
    scene.add(train.root);

    CARS.forEach(function (def, i) {
      var root = new THREE.Group();
      train.root.add(root);
      var car = {
        index: i, key: def.key, title: def.title,
        root: root, train: train, offset: i * CAR_LEN,
        halfLen: HALF
      };
      car.interior = new BNW.Interior(root, def.title);
      car.interior.car = car;
      def.build(root, car, train);
      train.cars.push(car);
    });

    /* Gangway portals. The hand-over boxes are deliberately offset from each
     * other: crossing forwards out of car i lands you clear of car i-1's own
     * rear portal, so you never ping-pong between the two. */
    train.cars.forEach(function (car, i) {
      var hl = car.halfLen;
      if (i > 0) {
        var gapF = CAR_LEN - hl - train.cars[i - 1].halfLen;
        gangwayFloor(car.interior, hl, 1, gapF);
        car.interior.addPortal(-0.55, hl + gapF * 0.5, 0.55, hl + gapF * 0.5 + 0.3, 0, CEIL,
          function () { return train.cars[i - 1]; }, 1);
      }
      if (i < train.cars.length - 1) {
        var gapR = CAR_LEN - hl - train.cars[i + 1].halfLen;
        gangwayFloor(car.interior, hl, -1, gapR);
        car.interior.addPortal(-0.55, -hl - gapR * 0.5 - 0.3, 0.55, -hl - gapR * 0.5, 0, CEIL,
          function () { return train.cars[i + 1]; }, -1);
      }
    });

    var pA = new THREE.Vector3(), pB = new THREE.Vector3();
    var qA = new THREE.Quaternion(), qB = new THREE.Quaternion();
    var upA = new THREE.Vector3(), upB = new THREE.Vector3();
    var fwd = new THREE.Vector3(), rgt = new THREE.Vector3(), upv = new THREE.Vector3();
    var mtx = new THREE.Matrix4();

    function placeCar(car, dist) {
      var bogieOffset = car.halfLen - 3.6;
      R.sample(dist + bogieOffset, pA, qA);
      R.sample(dist - bogieOffset, pB, qB);
      upA.set(0, 1, 0).applyQuaternion(qA);
      upB.set(0, 1, 0).applyQuaternion(qB);

      fwd.copy(pA).sub(pB).normalize();
      upv.copy(upA).add(upB).normalize();
      rgt.crossVectors(upv, fwd).normalize();
      upv.crossVectors(fwd, rgt).normalize();
      mtx.makeBasis(rgt, upv, fwd);
      car.root.quaternion.setFromRotationMatrix(mtx);
      car.root.position.copy(pA).add(pB).multiplyScalar(0.5).addScaledVector(upv, FLOOR_ABOVE_RAIL);
    }

    train.update = function (dt) {
      // station logic — always running, aboard or not
      var stations = R.stations;
      if (train.dwell > 0) {
        train.dwell -= dt;
        train.speed = Math.max(0, train.speed - dt * 12);
      } else {
        var ahead = null, aheadDist = Infinity;
        for (var i = 0; i < stations.length; i++) {
          var d = stations[i].dist - train.distance;
          if (d < -50) d += R.length;
          if (d >= -50 && d < aheadDist) { aheadDist = d; ahead = stations[i]; }
        }
        train.nextStation = ahead;
        train.nextStationDist = aheadDist;

        var target = train.maxSpeed;
        if (ahead && aheadDist < 420) {
          // brake to a stand at the platform
          target = Math.max(0, train.maxSpeed * Math.pow(Math.max(0, aheadDist - 6) / 420, 0.85));
        }
        if (train.speed < target) train.speed = Math.min(target, train.speed + dt * 1.4);
        else train.speed = Math.max(target, train.speed - dt * 2.2);

        if (ahead && aheadDist < 6 && train.speed < 2.5) {
          train.speed = 0;
          train.dwell = 14;
          train.stoppedAt = ahead.name;
        }
      }

      train.distance = (train.distance + train.speed * dt) % R.length;

      for (var c = 0; c < train.cars.length; c++) {
        var car = train.cars[c];
        placeCar(car, train.distance - car.offset);
      }
    };

    train.hudRows = function () {
      return [
        ['SPEED', Math.round(train.speed * 3.6) + ' km/h'],
        ['NEXT STOP', train.nextStation ? train.nextStation.name : '—'],
        ['DISTANCE', train.dwell > 0 ? 'AT PLATFORM' : Math.round(train.nextStationDist || 0) + ' m'],
        ['SERVICE', train.dwell > 0 ? 'DWELL ' + Math.ceil(train.dwell) + 's' : 'RUNNING']
      ];
    };

    // place the cars once so nothing is at the origin on the first frame
    train.update(0.0001);
    return train;
  }

  BNW.Train = { create: create, CAR_LEN: CAR_LEN, HALF: HALF, CEIL: CEIL };
})(window);
