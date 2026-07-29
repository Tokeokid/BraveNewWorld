/* ============================================================================
 *  Brave New World — "Meridian One", ultra-long-range private jet
 *
 *  Local axes: +Z nose, +Y up, +X port (left).
 *  The cabin is a full walkable interior: cockpit, galley, forward club,
 *  conference lounge, master suite and lavatory. Engage the autopilot, get
 *  out of the seat, walk aft, open the door and step into the sky.
 * ==========================================================================*/
(function (global) {
  'use strict';

  var BNW = global.BNW = global.BNW || {};
  var W = BNW.World, F = BNW.Furn, MAT = BNW.MAT;

  var R = 1.6;               // fuselage radius
  var CY = 1.0;              // fuselage centre height above cabin floor
  var GEAR = 2.55;           // wheels-down height of the cabin floor above ground
  var WIN_HALF = 0.30;       // window band half angle
  var WIN_Z = [-9.2, -7.4, -5.6, -3.0, -1.2, 0.6, 2.4, 4.2, 6.0];
  var WIN_W = 0.62;

  /* --------------------------------------------------------------- *
   *  Fuselage liner: a tube with real holes at the windows so you can
   *  see out of the cabin (the outer shell is back-face culled from
   *  the inside, so the holes look straight through to the world).
   * --------------------------------------------------------------- */
  function linerGeometry(z0, z1) {
    var pieces = [];
    var SEG = 26;

    function arc(zA, zB, thetaStart, thetaLength) {
      var len = zB - zA;
      if (len <= 0.001) return;
      var g = new THREE.CylinderGeometry(R - 0.12, R - 0.12, len, SEG, 1, true, thetaStart, thetaLength);
      g.rotateX(Math.PI / 2);
      g.translate(0, CY, (zA + zB) / 2);
      pieces.push(g);
    }

    // top and bottom run the full length
    arc(z0, z1, Math.PI / 2 + WIN_HALF, Math.PI - WIN_HALF * 2);          // top
    arc(z0, z1, 3 * Math.PI / 2 + WIN_HALF, Math.PI - WIN_HALF * 2);      // bottom

    // side bands are interrupted by the window openings
    var stations = WIN_Z.filter(function (z) { return z > z0 && z < z1; });
    var edges = [z0];
    stations.forEach(function (z) { edges.push(z - WIN_W / 2, z + WIN_W / 2); });
    edges.push(z1);
    for (var i = 0; i < edges.length; i += 2) {
      arc(edges[i], edges[i + 1], Math.PI / 2 - WIN_HALF, WIN_HALF * 2);       // port band
      arc(edges[i], edges[i + 1], 3 * Math.PI / 2 - WIN_HALF, WIN_HALF * 2);   // starboard band
    }
    return BNW.Props.mergeGeometries(pieces);
  }

  function buildExterior(root) {
    var g = new THREE.Group();
    root.add(g);
    var paint = F.M(0xf2f4f7);
    var trim = F.M(0x1d2c46);
    var accent = F.M(0xc9a227);
    var dark = F.M(0x2a2f36);

    // fuselage
    var fus = new THREE.CylinderGeometry(R, R, 22, 30, 1, true);
    fus.rotateX(Math.PI / 2);
    fus.translate(0, CY, -1.5);
    var fusMesh = new THREE.Mesh(fus, paint);
    fusMesh.castShadow = true;
    g.add(fusMesh);

    // nose
    var nose = new THREE.SphereGeometry(R, 26, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    nose.scale(1, 1, 1);
    nose.rotateX(Math.PI / 2);
    var noseMesh = new THREE.Mesh(nose, paint);
    noseMesh.scale.z = 2.4;
    noseMesh.position.set(0, CY, 9.5);
    noseMesh.castShadow = true;
    g.add(noseMesh);

    // tail cone
    var tail = new THREE.CylinderGeometry(R, 0.22, 8.5, 26, 1, true);
    tail.rotateX(-Math.PI / 2);
    tail.translate(0, CY, -16.7);
    var tailMesh = new THREE.Mesh(tail, paint);
    tailMesh.castShadow = true;
    // lift the tail cone slightly for the classic upswept look
    tailMesh.geometry.translate(0, 0, 0);
    g.add(tailMesh);
    var upsweep = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.4, 12), paint);
    upsweep.position.set(0, CY + 0.9, -20.9);
    g.add(upsweep);

    // cheat-line
    // (theta 0 points straight down once the tube is laid along Z, so the band
    //  sits 0.34 rad below the widest point of the fuselage)
    var stripeGeo = new THREE.CylinderGeometry(R + 0.012, R + 0.012, 22, 30, 1, true,
      Math.PI / 2 - 0.34 - 0.10, 0.20);
    stripeGeo.rotateX(Math.PI / 2);
    stripeGeo.translate(0, CY, -1.5);
    g.add(new THREE.Mesh(stripeGeo, trim));
    var stripeGeo2 = stripeGeo.clone();
    stripeGeo2.rotateY(Math.PI);
    g.add(new THREE.Mesh(stripeGeo2, trim));

    // cabin windows (decorative from outside)
    var winMat = F.M(0x101820, { opacity: 0.85 });
    WIN_Z.forEach(function (z) {
      for (var s = -1; s <= 1; s += 2) {
        var wm = new THREE.Mesh(new THREE.PlaneGeometry(WIN_W, 0.42), winMat);
        wm.position.set(s * (R + 0.02), CY, z);
        wm.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
        g.add(wm);
      }
    });

    // cockpit glazing — visible from both sides, since the flight deck looks
    // straight out through it
    var wsMat = F.M(0x2a3a4a, { opacity: 0.28, side: THREE.DoubleSide });
    for (var w = -1; w <= 1; w++) {
      var ang = w * 0.62;
      var ws = new THREE.Mesh(new THREE.PlaneGeometry(w === 0 ? 1.2 : 0.85, 0.92), wsMat);
      ws.position.set(Math.sin(ang) * 1.02, CY + 0.24, 11.12 + Math.cos(ang) * 0.24 - 0.24);
      ws.rotation.set(-0.26, ang, 0);
      g.add(ws);
      if (w !== 0) {
        var post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.98, 0.06), F.M(0xd8dce1));
        post.position.set(w * 0.62, CY + 0.24, 11.10);
        post.rotation.set(-0.26, 0, 0);
        g.add(post);
      }
    }
    // the nose you look out over — it has to fall away from the flight deck
    var noseDeck = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 2.6), F.M(0xe6e9ee, { side: THREE.DoubleSide }));
    noseDeck.rotation.x = -Math.PI / 2 - 0.21;
    noseDeck.position.set(0, CY - 0.30, 12.2);
    g.add(noseDeck);

    var sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.42), wsMat);
    sideGlass.position.set(R - 0.09, CY + 0.42, 10.2);
    sideGlass.rotation.y = Math.PI / 2;
    g.add(sideGlass);
    var sideGlass2 = sideGlass.clone();
    sideGlass2.position.x = -R + 0.09; sideGlass2.rotation.y = -Math.PI / 2;
    g.add(sideGlass2);

    // wings — swept, with winglets
    function wing(sign) {
      var shape = new THREE.Shape();
      shape.moveTo(0, 3.2);
      shape.lineTo(0, -2.6);
      shape.lineTo(11.5, -3.4);
      shape.lineTo(11.5, -4.9);
      shape.lineTo(0.2, -3.0);
      shape.lineTo(0.2, 3.2);
      var geo = new THREE.ExtrudeGeometry(shape, { depth: 0.34, bevelEnabled: false });
      geo.rotateY(Math.PI / 2);
      geo.rotateZ(0);
      var m = new THREE.Mesh(geo, paint);
      m.position.set(0, CY - 0.55, -2.4);
      m.scale.x = sign;
      m.castShadow = true;
      g.add(m);

      var wl = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.2, 1.5), paint);
      wl.position.set(sign * 11.4, CY + 0.6, -6.1);
      wl.rotation.z = sign * -0.18;
      wl.castShadow = true;
      g.add(wl);
      var wlTip = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.45, 1.5), accent);
      wlTip.position.set(sign * 11.4 + Math.sin(sign * -0.18) * 1.0, CY + 1.55, -6.1);
      wlTip.rotation.z = sign * -0.18;
      g.add(wlTip);
    }
    wing(1); wing(-1);

    // engines
    function engine(sign) {
      var pylon = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.9, 2.6), paint);
      pylon.position.set(sign * 1.85, CY + 0.55, -8.2);
      pylon.rotation.z = sign * -0.25;
      g.add(pylon);
      var nac = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 0.86, 4.6, 20, 1, false), paint);
      nac.rotation.x = Math.PI / 2;
      nac.position.set(sign * 2.65, CY + 0.75, -8.6);
      nac.castShadow = true;
      g.add(nac);
      var inlet = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.09, 8, 22), F.M(0xd7dce2));
      inlet.position.set(sign * 2.65, CY + 0.75, -6.35);
      g.add(inlet);
      var fan = new THREE.Mesh(new THREE.CircleGeometry(0.92, 20), dark);
      fan.position.set(sign * 2.65, CY + 0.75, -6.3);
      g.add(fan);
      var spinner = new THREE.Group();
      spinner.position.set(sign * 2.65, CY + 0.75, -6.25);
      for (var b = 0; b < 12; b++) {
        var bl = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.86, 0.06), F.M(0x9aa3ac));
        bl.position.set(Math.sin(b / 12 * 6.283) * 0.46, Math.cos(b / 12 * 6.283) * 0.46, 0);
        bl.rotation.z = -b / 12 * 6.283;
        spinner.add(bl);
      }
      g.add(spinner);
      var exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.42, 1.1, 16), F.M(0x4a5058));
      exhaust.rotation.x = Math.PI / 2;
      exhaust.position.set(sign * 2.65, CY + 0.75, -11.1);
      g.add(exhaust);
      return spinner;
    }
    var fanL = engine(1), fanR = engine(-1);

    // T-tail
    var finShape = new THREE.Shape();
    finShape.moveTo(0, 0); finShape.lineTo(-3.6, 5.4); finShape.lineTo(-5.6, 5.4);
    finShape.lineTo(-4.4, 0);
    var finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.28, bevelEnabled: false });
    finGeo.translate(0, 0, -0.14);
    var fin = new THREE.Mesh(finGeo, paint);
    fin.rotation.y = Math.PI / 2;
    fin.position.set(0, CY + 0.6, -15.5);
    fin.castShadow = true;
    g.add(fin);
    var finTrim = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.6, 2.0), trim);
    finTrim.position.set(0, CY + 4.6, -19.0);
    g.add(finTrim);

    var hstabShape = new THREE.Shape();
    hstabShape.moveTo(0, 1.4); hstabShape.lineTo(0, -1.4);
    hstabShape.lineTo(4.6, -1.9); hstabShape.lineTo(4.6, 0.5);
    var hs = new THREE.ExtrudeGeometry(hstabShape, { depth: 0.22, bevelEnabled: false });
    hs.rotateY(Math.PI / 2);
    var hstab = new THREE.Mesh(hs, paint);
    hstab.position.set(0, CY + 6.0, -18.4);
    hstab.castShadow = true;
    g.add(hstab);
    var hstab2 = new THREE.Mesh(hs.clone(), paint);
    hstab2.scale.x = -1;
    hstab2.position.copy(hstab.position);
    g.add(hstab2);

    // landing gear
    var gearGroup = new THREE.Group();
    g.add(gearGroup);
    function leg(x, z, len, wheelR, pairs) {
      var lg = new THREE.Group();
      lg.position.set(x, CY - 1.35, z);
      var strut = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, len, 8), F.M(0xb5bcc4));
      strut.position.y = -len / 2;
      lg.add(strut);
      for (var p = 0; p < pairs; p++) {
        for (var s = -1; s <= 1; s += 2) {
          var wh = new THREE.Mesh(new THREE.CylinderGeometry(wheelR, wheelR, 0.26, 14), F.M(0x1e2126));
          wh.rotation.z = Math.PI / 2;
          wh.position.set(s * 0.22, -len, (p - (pairs - 1) / 2) * wheelR * 2.1);
          lg.add(wh);
        }
      }
      gearGroup.add(lg);
      return lg;
    }
    var noseLeg = leg(0, 8.4, 1.15, 0.34, 1);
    var mainL = leg(2.0, -2.9, 1.0, 0.46, 2);
    var mainR = leg(-2.0, -2.9, 1.0, 0.46, 2);

    // gear bay doors
    [[0, 8.4], [2.0, -2.9], [-2.0, -2.9]].forEach(function (p) {
      var d = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 1.6), paint);
      d.position.set(p[0], CY - 1.42, p[1]);
      gearGroup.add(d);
    });

    // beacon / nav lights
    var navL = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff4444 }));
    navL.position.set(11.7, CY + 0.1, -6.4); g.add(navL);
    var navR = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), new THREE.MeshBasicMaterial({ color: 0x44ff77 }));
    navR.position.set(-11.7, CY + 0.1, -6.4); g.add(navR);
    var beacon = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2222 }));
    beacon.position.set(0, CY + R, -3); g.add(beacon);

    // registration
    var c = document.createElement('canvas'); c.width = 256; c.height = 64;
    var cg = c.getContext('2d');
    cg.fillStyle = 'rgba(0,0,0,0)'; cg.fillRect(0, 0, 256, 64);
    cg.fillStyle = '#1d2c46'; cg.font = 'bold 46px Helvetica,Arial'; cg.textAlign = 'center';
    cg.fillText('N1-BNW', 128, 48);
    var regTex = new THREE.CanvasTexture(c);
    for (var s2 = -1; s2 <= 1; s2 += 2) {
      var reg = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65),
        new THREE.MeshBasicMaterial({ map: regTex, transparent: true }));
      reg.position.set(s2 * (R + 0.02), CY + 0.9, -13.5);
      reg.rotation.y = s2 > 0 ? Math.PI / 2 : -Math.PI / 2;
      g.add(reg);
    }

    return { group: g, fans: [fanL, fanR], gear: gearGroup, beacon: beacon, navL: navL, navR: navR };
  }

  /* --------------------------------------------------------------- *
   *  Cabin
   * --------------------------------------------------------------- */
  function buildCabin(root, jet) {
    var g = new THREE.Group();
    root.add(g);
    var I = new BNW.Interior(root, 'Meridian One cabin');
    jet.interior = I;

    var Z0 = -11.4, Z1 = 12.4;

    // liner with window cut-outs
    var liner = new THREE.Mesh(linerGeometry(-11.0, 10.9),
      new THREE.MeshLambertMaterial({ color: 0xe7e0d2, side: THREE.BackSide }));
    g.add(liner);

    // cabin floor + carpet
    F.box(g, 2.5, 0.08, 24, F.M(0x4c4238), 0, -0.04, 0.5);
    F.rug(g, 0, 0.015, 1.0, 2.4, 21, F.M(0x6a5b4d));
    F.rug(g, 0, 0.02, 3.4, 1.6, 8.5, F.M(0x2f4258));

    // ceiling valance + lighting cove
    F.box(g, 2.3, 0.06, 22, F.M(0xf0ebe0), 0, 1.98, 0);
    for (var s = -1; s <= 1; s += 2) {
      F.stripLight(g, s * 1.02, 1.9, 0, 20, 0, 0xffe9c6);
    }
    var lampZ = [7.0, 3.6, 0.2, -3.4, -6.8, -9.6];
    lampZ.forEach(function (z) { F.ceilingLight(g, 0, 1.93, z, 0xffe4bc, 0); });

    // sidewall panels + window reveals
    WIN_Z.forEach(function (z) {
      for (var sg = -1; sg <= 1; sg += 2) {
        F.window(g, sg * (R - 0.13), CY, z, WIN_W, 0.44, sg > 0 ? -Math.PI / 2 : Math.PI / 2,
          F.M(0x9fd0ea, { opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
        // window shade above
        F.box(g, 0.02, 0.12, WIN_W + 0.1, MAT.creamDark, sg * (R - 0.15), CY + 0.30, z);
      }
    });

    /* ---- flight deck (z 9.2 .. 11.0) ----
     * Sight line: eye height 1.16, so the glareshield tops out at 1.06 and you
     * look over it, through the windscreen and along the nose.
     */
    var ck = new THREE.Group(); g.add(ck);
    F.box(ck, 2.2, 0.1, 3.0, F.M(0x3a3630), 0, -0.05, 10.0);
    // glareshield + main panel
    F.box(ck, 1.95, 0.14, 0.42, MAT.black, 0, 0.99, 10.72);
    F.instrumentPanel(ck, 0, 0.72, 10.78, 1.85, 0.5, 0).rotation.x = -0.30;
    F.box(ck, 1.95, 0.5, 0.06, MAT.black, 0, 0.68, 10.95);
    F.box(ck, 0.9, 0.3, 0.7, MAT.black, 0, 0.4, 10.05);            // centre pedestal
    F.instrumentPanel(ck, 0, 0.56, 10.05, 0.66, 0.5, 0).rotation.x = -Math.PI / 2;
    // thrust levers
    for (var t = -1; t <= 1; t += 2) {
      var lever = F.box(ck, 0.06, 0.28, 0.06, MAT.metal, t * 0.13, 0.66, 10.28);
      lever.rotation.x = -0.35;
      F.cyl(ck, 0.045, 0.045, 0.07, 8, F.M(0x111111), t * 0.13, 0.79, 10.23);
    }
    // overhead panel
    F.box(ck, 1.5, 0.06, 1.1, MAT.black, 0, 1.88, 10.3);
    F.instrumentPanel(ck, 0, 1.84, 10.3, 1.4, 0.95, 0).rotation.x = Math.PI / 2;
    // control columns
    for (var y2 = -1; y2 <= 1; y2 += 2) {
      var col = F.cyl(ck, 0.045, 0.05, 0.52, 8, MAT.metalDark, y2 * 0.42, 0.5, 10.44);
      col.rotation.x = -0.22;
      F.box(ck, 0.4, 0.05, 0.15, MAT.black, y2 * 0.42, 0.76, 10.39);
      F.box(ck, 0.06, 0.13, 0.13, MAT.black, y2 * 0.42 + 0.19, 0.72, 10.39);
      F.box(ck, 0.06, 0.13, 0.13, MAT.black, y2 * 0.42 - 0.19, 0.72, 10.39);
      // rudder pedals
      F.box(ck, 0.13, 0.05, 0.2, MAT.metalDark, y2 * 0.42 + 0.1, 0.1, 10.7);
      F.box(ck, 0.13, 0.05, 0.2, MAT.metalDark, y2 * 0.42 - 0.1, 0.1, 10.7);
    }
    F.chair(ck, 0.44, 0, 9.95, 0, { width: 0.6, material: F.M(0x3b4a5c), depth: 0.58 });
    F.chair(ck, -0.44, 0, 9.95, 0, { width: 0.6, material: F.M(0x3b4a5c), depth: 0.58 });
    I.addSeat('capt', 0.44, 0, 9.95, 0, 'Take the captain\'s seat', { pilot: true });
    I.addSeat('fo', -0.44, 0, 9.95, 0, 'Sit in the first officer\'s seat', { pilot: true });

    /* ---- galley + entry vestibule (z 6.4 .. 9.6) ---- */
    F.galley(g, 0.90, 0, 8.4, -Math.PI / 2, 2.0);
    F.cabinet(g, -0.85, 0, 8.6, 0.5, 1.6, 1.9, MAT.walnut);
    F.door(g, -0.35, 0, 9.10, 0.8, 1.85, 0, MAT.walnutLight);   // cockpit door

    // main cabin door on the port side, hinged at the bottom (airstair)
    var doorG = new THREE.Group();
    doorG.position.set(R - 0.06, -0.02, 7.0);
    g.add(doorG);
    var doorPanel = F.box(doorG, 0.08, 1.85, 0.95, F.M(0xe9e2d4), 0, 0.92, 0);
    F.box(doorG, 0.05, 0.06, 0.9, MAT.gold, 0.05, 0.95, 0);
    for (var st = 0; st < 4; st++) {
      F.box(doorG, 0.3, 0.05, 0.85, MAT.metal, 0.16, 0.28 + st * 0.42, 0);
    }
    jet.doorGroup = doorG;

    /* ---- forward club: four chairs + tables (z 1.6 .. 6.2) ---- */
    var clubZ = [5.0, 2.6];
    clubZ.forEach(function (z, i) {
      F.chair(g, 0.62, 0, z, i === 0 ? Math.PI : 0, { material: MAT.leather });
      F.chair(g, -0.62, 0, z, i === 0 ? Math.PI : 0, { material: MAT.leather });
      I.addSeat('club' + i + 'L', 0.62, 0, z, i === 0 ? Math.PI : 0, 'Take a seat');
      I.addSeat('club' + i + 'R', -0.62, 0, z, i === 0 ? Math.PI : 0, 'Take a seat');
    });
    F.table(g, 0.66, 0, 3.8, 0.7, 0.9, 0.62, MAT.walnut);
    F.table(g, -0.66, 0, 3.8, 0.7, 0.9, 0.62, MAT.walnut);
    // side ledges & reading lights
    for (var sd = -1; sd <= 1; sd += 2) {
      F.box(g, 0.18, 0.05, 6.5, MAT.walnutLight, sd * 1.12, 0.66, 3.5);
    }

    /* ---- conference lounge: divan + club chairs (z -3.4 .. 1.4) ---- */
    F.sofa(g, 0.78, 0, -1.0, -Math.PI / 2, 2.6, MAT.leather);
    I.addSeat('divan1', 0.62, 0, -0.2, -Math.PI / 2, 'Sit on the divan');
    I.addSeat('divan2', 0.62, 0, -1.8, -Math.PI / 2, 'Sit on the divan');
    F.chair(g, -0.66, 0, -0.4, Math.PI / 2, { material: MAT.leatherDark });
    F.chair(g, -0.66, 0, -2.0, Math.PI / 2, { material: MAT.leatherDark });
    I.addSeat('conf1', -0.66, 0, -0.4, Math.PI / 2, 'Take a seat');
    I.addSeat('conf2', -0.66, 0, -2.0, Math.PI / 2, 'Take a seat');
    F.table(g, -0.72, 0, -1.2, 0.6, 1.5, 0.6, MAT.walnut);
    // bulkhead TV
    var mapTex = F.screenTexture(['MERIDIAN ONE', 'FL 410   M 0.90', 'ETA 02:14', '', 'CABIN 21C'], '#08121c', '#8fd8ff', 320, 200);
    F.screen(g, -0.9, 1.35, -3.3, 1.0, 0.6, Math.PI / 2, mapTex);

    /* ---- master suite (z -8.6 .. -3.6) ---- */
    // bulkhead with a doorway
    I.addWall(-1.25, -3.62, -0.45, -3.5, 0, 2.0);
    I.addWall(0.45, -3.62, 1.25, -3.5, 0, 2.0);
    F.box(g, 0.8, 2.0, 0.1, MAT.walnutLight, 0.85, 1.0, -3.56);
    F.box(g, 0.8, 2.0, 0.1, MAT.walnutLight, -0.85, 1.0, -3.56);
    F.box(g, 0.9, 0.28, 0.1, MAT.walnutLight, 0, 1.86, -3.56);
    F.door(g, 0.44, 0, -3.56, 0.86, 1.72, 0, MAT.walnut);

    F.bed(g, 0, 0, -6.4, 0, 1.55, 2.1);
    I.addSeat('bed', 0, 0.5, -6.4, Math.PI, 'Lie down', { lie: true });
    F.cabinet(g, 0.95, 0, -4.3, 0.35, 0.8, 0.7, MAT.walnut);
    F.cabinet(g, -0.95, 0, -4.3, 0.35, 0.8, 0.7, MAT.walnut);
    F.screen(g, 0, 1.25, -8.5, 1.1, 0.62, 0,
      F.screenTexture(['  ', '   MERIDIAN ONE', '   MASTER SUITE'], '#0a0f18', '#e8c983', 320, 180));
    F.plant(g, 0.9, 0, -3.0, 0.8);

    /* ---- lavatory (z -10.8 .. -8.8) ---- */
    I.addWall(-1.25, -8.86, -0.45, -8.74, 0, 2.0);
    I.addWall(0.45, -8.86, 1.25, -8.74, 0, 2.0);
    F.box(g, 0.8, 2.0, 0.1, MAT.cream, 0.85, 1.0, -8.8);
    F.box(g, 0.8, 2.0, 0.1, MAT.cream, -0.85, 1.0, -8.8);
    F.door(g, -0.44, 0, -8.8, 0.86, 1.72, 0, MAT.cream);
    F.lavatory(g, 0.4, 0, -9.9, -Math.PI / 2);
    F.ceilingLight(g, 0, 1.9, -9.9, 0xfff0d8, 0);

    /* ---- collision volumes ---- */
    I.addFloor(-1.05, -10.9, 1.05, 10.95, 0);
    // fuselage sides
    I.addWall(1.05, -11.0, 1.6, 11.0, 0, 2.0);
    I.addWall(-1.6, -11.0, -1.05, 11.0, 0, 2.0);
    I.addWall(-1.6, 10.95, 1.6, 11.5, 0, 2.0);     // flight-deck front frame
    I.addWall(-1.6, -11.2, 1.6, -10.8, 0, 2.0);    // aft bulkhead
    // furniture
    I.addWallBox(0.92, 8.4, 0.55, 2.0, 0, 1.7);    // galley
    I.addWallBox(-0.85, 8.6, 0.6, 1.6, 0, 1.9);    // closet
    I.addWallBox(0.78, -1.0, 0.8, 2.6, 0, 0.85);   // divan
    I.addWallBox(0, -6.4, 1.6, 2.2, 0, 0.8);       // bed
    I.addWallBox(0.4, -9.9, 1.2, 1.2, 0, 1.0);     // lavatory fittings
    // cockpit furniture
    I.addWallBox(0, 10.75, 2.2, 0.5, 0, 1.05);

    /* ---- interactive triggers ---- */
    I.addTrigger('door', 0.35, 6.35, 1.15, 7.65, 0, 2.0,
      'the cabin door', function (player) { return jet.useDoor(player); });

    jet.cabinGroup = g;
    return I;
  }

  /* --------------------------------------------------------------- *
   *  Flight model
   * --------------------------------------------------------------- */
  function create(scene, x, z, headingY) {
    var jet = {
      type: 'jet',
      name: 'Meridian One',
      subtitle: 'Ultra-long-range business jet',
      root: new THREE.Group(),
      velocity: new THREE.Vector3(),
      throttle: 0,
      gearDown: true,
      gearPos: 1,
      autopilot: false,
      apAlt: 900,
      apHeading: 0,
      doorOpen: false,
      doorAngle: 0,
      onGround: true,
      boardRadius: 16,
      seatedYawLimit: 2.6,
      lights: false,
      engineSpin: 0,
      apWaypoint: 0
    };

    var y = W.heightAt(x, z) + GEAR;
    jet.root.position.set(x, y, z);
    jet.root.rotation.y = headingY || 0;
    scene.add(jet.root);

    var ext = buildExterior(jet.root);
    jet.ext = ext;
    buildCabin(jet.root, jet);

    // boarding: stand on the ground beside the airstair door
    jet.boardPoint = new THREE.Vector3(3.2, -GEAR, 7.0);
    jet.enterLocal = new THREE.Vector3(0.4, 0, 7.0);

    jet.useDoor = function (player) {
      if (jet.onGround && jet.speed() < 2) {
        jet.doorOpen = !jet.doorOpen;
        if (jet.doorOpen) {
          BNW.Game.toast('Airstair down — press Q to step outside');
        }
        return true;
      }
      // airborne: open the door and jump
      jet.doorOpen = true;
      BNW.Game.bailOut(jet);
      return true;
    };

    jet.speed = function () { return jet.velocity.length(); };
    jet.altitude = function () { return jet.root.position.y - W.heightAt(jet.root.position.x, jet.root.position.z); };

    /* ---- waypoint circuit used by the autopilot ---- */
    var CIRCUIT = [
      new THREE.Vector3(1600, 1100, -900),
      new THREE.Vector3(2200, 1400, 900),
      new THREE.Vector3(200, 1500, 2100),
      new THREE.Vector3(-1900, 1200, 1400),
      new THREE.Vector3(-2200, 1300, -800),
      new THREE.Vector3(-300, 1800, -1900),
      new THREE.Vector3(900, 1600, -1600)
    ];

    var fwd = new THREE.Vector3(), up = new THREE.Vector3(), right = new THREE.Vector3();
    var tmp = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), euler = new THREE.Euler();
    var WORLD_UP = new THREE.Vector3(0, 1, 0);

    jet.update = function (dt, input, hasPilot) {
      var p = jet.root.position;
      // water counts as ground: she settles on the surface rather than sinking
      var groundH = Math.max(W.heightAt(p.x, p.z), W.SEA_LEVEL - 0.4);
      var alt = p.y - groundH;
      jet.onGround = alt <= GEAR + 0.25 && jet.gearPos > 0.5;

      fwd.set(0, 0, 1).applyQuaternion(jet.root.quaternion);
      up.set(0, 1, 0).applyQuaternion(jet.root.quaternion);
      right.set(-1, 0, 0).applyQuaternion(jet.root.quaternion);

      var speed = jet.velocity.length();
      var vFwd = jet.velocity.dot(fwd);

      // ---- pilot input -------------------------------------------------
      var pitchCmd = 0, rollCmd = 0, yawCmd = 0;
      if (hasPilot && input) {
        if (input.key('KeyW')) jet.throttle = Math.min(1, jet.throttle + dt * 0.45);
        if (input.key('KeyS')) jet.throttle = Math.max(0, jet.throttle - dt * 0.55);
        yawCmd = (input.key('KeyA') ? 1 : 0) - (input.key('KeyD') ? 1 : 0);
        pitchCmd = -input.mouseDY * 2.2 - (input.key('ArrowUp') ? 1 : 0) * dt * 30 + (input.key('ArrowDown') ? 1 : 0) * dt * 30;
        rollCmd = input.mouseDX * 2.2 - (input.key('ArrowLeft') ? 1 : 0) * dt * 30 + (input.key('ArrowRight') ? 1 : 0) * dt * 30;
        if (input.pressed('KeyG') && !jet.onGround) jet.gearDown = !jet.gearDown;
        if (input.pressed('KeyP')) {
          if (jet.onGround) {
            BNW.Game.toast('Autopilot needs some air under the wheels first');
          } else {
            jet.autopilot = !jet.autopilot;
            BNW.Game.toast(jet.autopilot ? 'Autopilot engaged — you can leave the seat (E)' : 'Autopilot off');
          }
        }
        if (input.pressed('KeyL')) jet.lights = !jet.lights;
      }

      // ---- autopilot ---------------------------------------------------
      if (jet.autopilot && !jet.onGround) {
        var wp = CIRCUIT[jet.apWaypoint];
        tmp.copy(wp).sub(p);
        if (tmp.length() < 420) {
          jet.apWaypoint = (jet.apWaypoint + 1) % CIRCUIT.length;
          wp = CIRCUIT[jet.apWaypoint];
          tmp.copy(wp).sub(p);
        }
        var desiredHeading = Math.atan2(tmp.x, tmp.z);
        var curHeading = Math.atan2(fwd.x, fwd.z);
        var dh = ((desiredHeading - curHeading + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        // heading grows anticlockwise (+Z towards +X = port), so a turn that
        // way needs left bank, i.e. negative roll
        var targetRoll = THREE.MathUtils.clamp(-dh * 1.1, -0.5, 0.5);

        euler.setFromQuaternion(jet.root.quaternion, 'YZX');
        var curRoll = euler.z;
        rollCmd = THREE.MathUtils.clamp((targetRoll - curRoll) * 1.4, -1, 1) * dt * 26;

        var altErr = (wp.y - p.y);
        var targetPitch = THREE.MathUtils.clamp(altErr * 0.0016, -0.14, 0.16);
        var curPitch = Math.asin(THREE.MathUtils.clamp(fwd.y, -1, 1));
        // a nose-up correction is a negative pitch command (same sense as
        // pulling back on the stick)
        pitchCmd = -THREE.MathUtils.clamp((targetPitch - curPitch) * 2.2, -1, 1) * dt * 22;

        // hold about 230 m/s
        jet.throttle += THREE.MathUtils.clamp((235 - speed) * 0.02, -1, 1) * dt * 0.6;
        jet.throttle = THREE.MathUtils.clamp(jet.throttle, 0.15, 1);
        yawCmd = 0;
        jet.gearDown = false;
      }

      // ---- rotational dynamics ----------------------------------------
      var authority = THREE.MathUtils.clamp(speed / 90, 0, 1.4);
      if (jet.onGround) authority *= 0.25;
      if (Math.abs(pitchCmd) > 0.0001) {
        tmpQ.setFromAxisAngle(right, -pitchCmd * 0.9 * authority);
        jet.root.quaternion.premultiply(tmpQ);
      }
      if (Math.abs(rollCmd) > 0.0001) {
        tmpQ.setFromAxisAngle(fwd, rollCmd * 1.1 * authority);
        jet.root.quaternion.premultiply(tmpQ);
      }
      if (Math.abs(yawCmd) > 0.0001) {
        tmpQ.setFromAxisAngle(up, yawCmd * dt * (jet.onGround ? 0.9 : 0.32) * (jet.onGround ? 1 : authority));
        jet.root.quaternion.premultiply(tmpQ);
      }

      // bank-to-turn: a banked wing pulls the nose round, which is what
      // actually steers an aeroplane
      if (!jet.onGround && speed > 25) {
        euler.setFromQuaternion(jet.root.quaternion, 'YZX');
        var turn = -Math.tan(THREE.MathUtils.clamp(euler.z, -1.2, 1.2)) * 9.81 / Math.max(speed, 55);
        tmpQ.setFromAxisAngle(WORLD_UP, turn * dt);
        jet.root.quaternion.premultiply(tmpQ);
      }

      // gentle auto-levelling so the cabin is walkable
      if (!jet.onGround) {
        euler.setFromQuaternion(jet.root.quaternion, 'YZX');
        var levelRate = (jet.autopilot || !hasPilot) ? 1.6 : 0.35;
        if (Math.abs(rollCmd) < 0.001) {
          tmpQ.setFromAxisAngle(fwd, -euler.z * dt * levelRate);
          jet.root.quaternion.premultiply(tmpQ);
        }
        if (Math.abs(pitchCmd) < 0.001 && (jet.autopilot || !hasPilot)) {
          var pit = Math.asin(THREE.MathUtils.clamp(fwd.y, -1, 1));
          tmpQ.setFromAxisAngle(right, pit * dt * levelRate);
          jet.root.quaternion.premultiply(tmpQ);
        }
      }
      jet.root.quaternion.normalize();

      // ---- forces ------------------------------------------------------
      fwd.set(0, 0, 1).applyQuaternion(jet.root.quaternion);
      up.set(0, 1, 0).applyQuaternion(jet.root.quaternion);

      /* Arcade aerodynamics that stay pleasant to fly: lift cancels gravity
       * once past rotation speed, the velocity vector is pulled towards the
       * nose (that IS what a wing does), and climbing trades speed for height. */
      var thrust = jet.throttle * 165000;           // N-ish, arcade units
      var massInv = 1 / 22000;
      jet.velocity.addScaledVector(fwd, thrust * massInv * dt);

      speed = jet.velocity.length();
      var vRatio = speed / 78;                       // 78 m/s ≈ rotation speed
      var liftF = THREE.MathUtils.clamp(vRatio * vRatio, 0, 1.06);
      jet.velocity.y -= 9.81 * dt * (1 - Math.min(liftF, 1));

      if (!jet.onGround && speed > 1) {
        // The wing swings the flight path round towards the nose. Rotate the
        // velocity rather than lerping it, so turning costs no energy.
        tmp.copy(jet.velocity).divideScalar(speed);
        tmp.lerp(fwd, Math.min(1, dt * 1.15 * Math.min(liftF, 1))).normalize();
        jet.velocity.copy(tmp).multiplyScalar(speed);
        // ...and a climb is paid for out of airspeed
        jet.velocity.addScaledVector(fwd, -9.81 * fwd.y * dt * Math.min(liftF, 1));
      } else if (liftF > 1) {
        // past rotation speed she flies herself off the runway
        jet.velocity.y += (liftF - 1) * 9.81 * dt * 6;
      }

      // drag
      var drag = speed * speed * 0.000023 + speed * 0.02;
      if (jet.gearPos > 0.1) drag += speed * speed * 0.000009 * jet.gearPos;
      if (speed > 0.001) jet.velocity.addScaledVector(jet.velocity, -drag / speed * dt);

      // ground handling
      if (p.y - groundH <= GEAR + 0.02) {
        p.y = groundH + GEAR;
        if (jet.velocity.y < 0) jet.velocity.y *= -0.15;
        // wheels: kill lateral velocity, apply rolling resistance
        var lateral = jet.velocity.dot(right);
        jet.velocity.addScaledVector(right, -lateral * Math.min(1, dt * 6));
        var brake = (input && hasPilot && input.key('Space')) ? 1.4 : 0.03;
        jet.velocity.multiplyScalar(1 - Math.min(0.85, brake * dt));
        // on the roll she sits level, then rotates once past Vr
        euler.setFromQuaternion(jet.root.quaternion, 'YZX');
        var vr = (speed > 82 && Math.abs(pitchCmd) < 0.001) ? -0.16 : 0;
        euler.x += (vr - euler.x) * Math.min(1, dt * (vr ? 1.1 : 3));
        euler.z *= Math.max(0, 1 - dt * 4);
        jet.root.quaternion.setFromEuler(euler);
        jet.autopilot = false;
        jet.gearDown = true;
      }

      p.addScaledVector(jet.velocity, dt);
      if (p.y > 4200) { p.y = 4200; if (jet.velocity.y > 0) jet.velocity.y = 0; }

      // keep her over the map: a gentle nudge back long before the edge,
      // then a soft stop that never traps her in a corner
      var soft = W.HALF - 420;
      if (Math.abs(p.x) > soft || Math.abs(p.z) > soft) {
        var toCentre = Math.atan2(-p.x, -p.z);
        var hdgNow = Math.atan2(fwd.x, fwd.z);
        var dh2 = ((toCentre - hdgNow + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        tmpQ.setFromAxisAngle(WORLD_UP, THREE.MathUtils.clamp(dh2, -1, 1) * dt * 0.5);
        jet.root.quaternion.premultiply(tmpQ);
      }
      var lim = W.HALF - 120;
      if (Math.abs(p.x) > lim) {
        p.x = THREE.MathUtils.clamp(p.x, -lim, lim);
        if (p.x * jet.velocity.x > 0) jet.velocity.x = 0;
      }
      if (Math.abs(p.z) > lim) {
        p.z = THREE.MathUtils.clamp(p.z, -lim, lim);
        if (p.z * jet.velocity.z > 0) jet.velocity.z = 0;
      }

      // ---- animation ----------------------------------------------------
      jet.gearPos += ((jet.gearDown ? 1 : 0) - jet.gearPos) * Math.min(1, dt * 1.2);
      ext.gear.visible = jet.gearPos > 0.02;
      ext.gear.position.y = -(1 - jet.gearPos) * 1.1;
      ext.gear.scale.y = 0.15 + 0.85 * jet.gearPos;

      jet.engineSpin += dt * (6 + jet.throttle * 70);
      ext.fans[0].rotation.z = jet.engineSpin;
      ext.fans[1].rotation.z = -jet.engineSpin;

      var targetDoor = jet.doorOpen ? 1 : 0;
      jet.doorAngle += (targetDoor - jet.doorAngle) * Math.min(1, dt * 2.2);
      if (jet.doorGroup) jet.doorGroup.rotation.z = -jet.doorAngle * 1.5;

      var t = performance.now() * 0.004;
      ext.beacon.visible = (Math.sin(t) > 0.6);
      ext.navL.material.opacity = 1;

      jet.speedVal = jet.velocity.length();
    };

    jet.hudRows = function () {
      var kt = jet.velocity.length() * 1.94384;
      return [
        ['AIRSPEED', Math.round(kt) + ' kt'],
        ['ALTITUDE', Math.round(jet.root.position.y) + ' m'],
        ['V/S', (jet.velocity.y >= 0 ? '+' : '') + Math.round(jet.velocity.y * 196.85) + ' fpm'],
        ['THROTTLE', Math.round(jet.throttle * 100) + '%'],
        ['GEAR', jet.gearPos > 0.9 ? 'DOWN' : (jet.gearPos < 0.1 ? 'UP' : 'IN TRANSIT')],
        ['AUTOPILOT', jet.autopilot ? 'ENGAGED' : 'OFF']
      ];
    };

    jet.controlsHelp = [
      '<b>W/S</b> throttle &nbsp; <b>A/D</b> rudder',
      '<b>mouse</b> pitch &amp; roll &nbsp; <b>G</b> gear',
      '<b>P</b> autopilot &nbsp; <b>space</b> wheel brakes',
      '<b>E</b> leave the seat and walk the cabin'
    ];

    return jet;
  }

  BNW.Jet = { create: create, GEAR: GEAR };
})(window);
