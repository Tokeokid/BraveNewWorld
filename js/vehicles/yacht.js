/* ============================================================================
 *  Brave New World — "Aurelia", 55 m motor yacht
 *  Three walkable levels: lower deck cabins, main deck salon and galley,
 *  upper deck bridge and sky lounge, plus open aft deck, foredeck and a
 *  swim platform. She keeps her heading when you leave the helm.
 * ==========================================================================*/
(function (global) {
  'use strict';

  var BNW = global.BNW = global.BNW || {};
  var W = BNW.World, F = BNW.Furn, MAT = BNW.MAT;

  var DECK = 2.4;      // main deck height above the waterline
  var LOWER = -0.5;    // lower deck floor (relative to main deck = 0)
  var UPPER = 3.1;     // upper deck floor

  function hullShape() {
    var s = new THREE.Shape();
    s.moveTo(0, 27.5);           // bow
    s.quadraticCurveTo(4.2, 18, 4.9, 6);
    s.lineTo(4.9, -20);
    s.quadraticCurveTo(4.9, -24.5, 4.2, -25.5);
    s.lineTo(-4.2, -25.5);
    s.quadraticCurveTo(-4.9, -24.5, -4.9, -20);
    s.lineTo(-4.9, 6);
    s.quadraticCurveTo(-4.2, 18, 0, 27.5);
    return s;
  }

  function buildExterior(root, yacht) {
    var g = new THREE.Group();
    root.add(g);
    var white = F.M(0xf3f4f2);
    var navy = F.M(0x1b2c42);
    var teak = F.M(0xb98b52);
    var glass = F.M(0x16242e, { opacity: 0.62 });
    var metal = F.M(0xc6ccd2);

    // hull
    var hull = new THREE.ExtrudeGeometry(hullShape(), { depth: DECK + 1.6, bevelEnabled: false });
    hull.rotateX(-Math.PI / 2);
    hull.translate(0, -1.6, 0);
    var hullMesh = new THREE.Mesh(hull, white);
    hullMesh.castShadow = true; hullMesh.receiveShadow = true;
    g.add(hullMesh);

    // hull taper below the waterline
    var keel = new THREE.ExtrudeGeometry(hullShape(), { depth: 1.8, bevelEnabled: false });
    keel.rotateX(-Math.PI / 2);
    var keelMesh = new THREE.Mesh(keel, navy);
    keelMesh.scale.set(0.86, 1, 0.94);
    keelMesh.position.y = -3.4;
    g.add(keelMesh);

    // boot stripe
    var stripe = new THREE.ExtrudeGeometry(hullShape(), { depth: 0.25, bevelEnabled: false });
    stripe.rotateX(-Math.PI / 2);
    var stripeMesh = new THREE.Mesh(stripe, navy);
    stripeMesh.scale.set(1.005, 1, 1.005);
    stripeMesh.position.y = -1.5;
    g.add(stripeMesh);

    // teak decks
    function deckPlate(w, l, y, z) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, l), teak);
      m.position.set(0, y, z);
      m.receiveShadow = true;
      g.add(m);
      return m;
    }
    deckPlate(9.2, 12, DECK + 0.04, -19);      // aft deck
    deckPlate(8.4, 20, DECK + 0.04, 14);       // foredeck

    // swim platform
    var swim = new THREE.Mesh(new THREE.BoxGeometry(8, 0.25, 3.4), teak);
    swim.position.set(0, 0.35, -27);
    g.add(swim);

    // superstructure (main deck house)
    var house = new THREE.Mesh(new THREE.BoxGeometry(9.4, 3.0, 22), white);
    house.position.set(0, DECK + 1.5, -2);
    house.castShadow = true;
    g.add(house);
    // window band
    for (var s = -1; s <= 1; s += 2) {
      var band = new THREE.Mesh(new THREE.PlaneGeometry(20, 1.5), glass);
      band.position.set(s * 4.72, DECK + 1.7, -2);
      band.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
      g.add(band);
    }
    for (var ag = -1; ag <= 1; ag += 2) {
      var aftGlass = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 1.9), glass);
      aftGlass.position.set(ag * 2.7, DECK + 1.6, -13.05);
      g.add(aftGlass);
    }
    var aftHeader = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.7, 0.1), white);
    aftHeader.position.set(0, DECK + 2.65, -13.05);
    g.add(aftHeader);

    // upper deck house
    var upper = new THREE.Mesh(new THREE.BoxGeometry(8.2, 2.8, 14), white);
    upper.position.set(0, DECK + 4.5, 0.5);
    upper.castShadow = true;
    g.add(upper);
    for (var s2 = -1; s2 <= 1; s2 += 2) {
      var band2 = new THREE.Mesh(new THREE.PlaneGeometry(12.6, 1.4), glass);
      band2.position.set(s2 * 4.12, DECK + 4.9, 0.5);
      band2.rotation.y = s2 > 0 ? Math.PI / 2 : -Math.PI / 2;
      g.add(band2);
    }
    // raked bridge windscreen
    var wsGeo = new THREE.PlaneGeometry(7.6, 2.0);
    var ws = new THREE.Mesh(wsGeo, glass);
    ws.position.set(0, DECK + 5.0, 7.4);
    ws.rotation.x = 0.28;
    g.add(ws);

    // sun deck / mast / radar
    var sundeck = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.2, 14), white);
    sundeck.position.set(0, DECK + 6.0, 0.5);
    g.add(sundeck);
    var mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 4.4, 8), metal);
    mast.position.set(0, DECK + 8.2, -2.5);
    g.add(mast);
    var radar = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.16, 0.35), F.M(0xdfe4e8));
    radar.position.set(0, DECK + 10.2, -2.5);
    g.add(radar);
    yacht.radar = radar;
    var arch = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.14, 8, 18, Math.PI), metal);
    arch.position.set(0, DECK + 6.1, -2.5);
    arch.rotation.y = Math.PI / 2;
    g.add(arch);

    // railings
    function rail(zA, zB, xOff, y) {
      var len = Math.abs(zB - zA);
      var top = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, len, 6), metal);
      top.rotation.x = Math.PI / 2;
      top.position.set(xOff, y + 1.05, (zA + zB) / 2);
      g.add(top);
      var n = Math.max(2, Math.round(len / 1.6));
      for (var i = 0; i <= n; i++) {
        var st = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.05, 6), metal);
        st.position.set(xOff, y + 0.52, zA + (zB - zA) * (i / n));
        g.add(st);
      }
    }
    rail(-25, -13, 4.6, DECK); rail(-25, -13, -4.6, DECK);
    rail(4, 24, 4.3, DECK); rail(4, 24, -4.3, DECK);
    rail(-6, 7, 4.0, DECK + 3.1); rail(-6, 7, -4.0, DECK + 3.1);

    // tender + jet skis on the foredeck
    var tender = new THREE.Mesh(new THREE.SphereGeometry(1.4, 14, 10), F.M(0xe8e8e4));
    tender.scale.set(0.75, 0.45, 2.1);
    tender.position.set(0, DECK + 0.6, 17);
    g.add(tender);

    // anchor & bow detail
    var anchor = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.7, 0.15), F.M(0x555b61));
    anchor.position.set(1.9, DECK - 1.4, 24);
    g.add(anchor);

    // navigation lights
    var portL = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff4444 }));
    portL.position.set(4.3, DECK + 3.2, 6); g.add(portL);
    var stbdL = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0x44ff77 }));
    stbdL.position.set(-4.3, DECK + 3.2, 6); g.add(stbdL);

    // wake / prop wash placeholders
    yacht.wake = new THREE.Mesh(new THREE.PlaneGeometry(11, 40),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0, depthWrite: false }));
    yacht.wake.rotation.x = -Math.PI / 2;
    yacht.wake.position.set(0, -1.28, -45);
    g.add(yacht.wake);

    return g;
  }

  function buildInterior(root, yacht) {
    var g = new THREE.Group();
    g.position.y = DECK;                 // interiors are laid out from the main deck
    root.add(g);
    var I = new BNW.Interior(root, 'Aurelia');
    I.originY = DECK;
    yacht.interior = I;

    var wallMat = F.M(0xece6da);
    var glassIn = F.M(0x9fd0ea, { opacity: 0.1, side: THREE.DoubleSide, depthWrite: false });

    /* ---------------- main deck salon ---------------- */
    F.rug(g, 0, 0.02, -7, 8.4, 11.4, F.M(0x8d7f6d));
    F.box(g, 9.0, 0.06, 21.6, F.M(0xd9d3c6), 0, 2.95, -2);   // ceiling
    // side liner panels with gaps for the window band
    for (var s = -1; s <= 1; s += 2) {
      F.box(g, 0.08, 0.9, 21.4, wallMat, s * 4.5, 0.45, -2);
      F.box(g, 0.08, 0.7, 21.4, wallMat, s * 4.5, 2.6, -2);
    }
    // aft bulkhead with sliding doors (gap in the middle)
    F.box(g, 3.0, 3.0, 0.12, wallMat, 3.1, 1.5, -13.0);
    F.box(g, 3.0, 3.0, 0.12, wallMat, -3.1, 1.5, -13.0);
    F.box(g, 3.2, 0.5, 0.12, wallMat, 0, 2.75, -13.0);

    F.sofa(g, -3.2, 0, -8.4, Math.PI / 2, 4.2, MAT.leather);
    F.chair(g, 2.9, 0, -10.4, -Math.PI / 2, { material: MAT.leatherDark, width: 0.8 });
    F.chair(g, 2.9, 0, -11.8, -Math.PI / 2, { material: MAT.leatherDark, width: 0.8 });
    F.table(g, -1.4, 0, -8.4, 1.2, 2.4, 0.42, MAT.walnut);
    I.addSeat('salon1', -2.6, DECK, -7.4, Math.PI / 2, 'Sit down');
    I.addSeat('salon2', -2.6, DECK, -9.4, Math.PI / 2, 'Sit down');
    I.addSeat('salon3', 2.9, DECK, -10.4, -Math.PI / 2, 'Sit down');
    F.screen(g, 0, 1.5, -12.9, 2.4, 1.35, 0,
      F.screenTexture([' ', '   AURELIA', '   55 m  ·  Port Aurelia'], '#070d14', '#e8c983', 384, 220));
    F.plant(g, 3.9, 0, -11.6, 1.1);
    F.plant(g, -3.9, 0, -11.6, 1.1);
    F.ceilingLight(g, 2.4, 2.9, -6, 0xffe8c8, 0);
    F.ceilingLight(g, -2.4, 2.9, -6, 0xffe8c8, 0);
    F.ceilingLight(g, 0, 2.9, -10, 0xffe8c8, 0);

    /* ---------------- dining + galley ---------------- */
    F.box(g, 9.0, 3.0, 0.12, wallMat, 0, 1.5, -2.6);      // partition, doorway either side
    var dinDoorL = 2.2;
    // (partition is cut by leaving collision gaps below)
    F.table(g, 0, 0, 1.4, 2.0, 3.2, 0.74, MAT.walnut);
    for (var d = 0; d < 3; d++) {
      F.chair(g, 1.5, 0, 0.2 + d * 1.1, -Math.PI / 2, { width: 0.5, depth: 0.5, pedestal: false, material: MAT.leatherDark });
      F.chair(g, -1.5, 0, 0.2 + d * 1.1, Math.PI / 2, { width: 0.5, depth: 0.5, pedestal: false, material: MAT.leatherDark });
      I.addSeat('din' + d + 'a', 1.5, DECK, 0.2 + d * 1.1, -Math.PI / 2, 'Sit at the table');
      I.addSeat('din' + d + 'b', -1.5, DECK, 0.2 + d * 1.1, Math.PI / 2, 'Sit at the table');
    }
    F.ceilingLight(g, 0, 2.9, 1.4, 0xffedd2, 0);
    F.galley(g, 3.6, 0, 6.0, -Math.PI / 2, 4.0);
    F.cabinet(g, -3.7, 0, 6.0, 0.6, 4.0, 1.0, MAT.walnutLight);
    F.box(g, 9.0, 3.0, 0.12, wallMat, 0, 1.5, 8.6);        // forward bulkhead

    /* ---------------- companionway down to the lower deck ----------------
     * Starboard side of the salon, descending aft. The main deck floor has a
     * matching hole cut in it (see the collision plan) so you can walk down.
     */
    for (var st = 0; st < 10; st++) {
      var sy = -(st + 1) * 0.29;
      var sz = -3.6 - st * 0.44;
      F.box(g, 1.6, 0.09, 0.44, MAT.walnutLight, 3.4, sy, sz);
      I.addFloor(3.4 - 0.8, sz - 0.22, 3.4 + 0.8, sz + 0.22, DECK + sy);
    }
    // handrail down the open side of the stairwell
    F.box(g, 0.06, 0.06, 4.6, MAT.metal, 2.55, 0.95, -5.6);
    for (var hr = 0; hr < 5; hr++) {
      F.cyl(g, 0.03, 0.03, 1.0, 6, MAT.metal, 2.55, 0.45 - hr * 0.24, -3.8 - hr * 0.9);
    }

    /* ---------------- lower deck ---------------- */
    var L = new THREE.Group();
    L.position.set(0, -2.9, 0);
    g.add(L);
    F.box(L, 8.6, 0.1, 18, F.M(0x6a5c4c), 0, -0.05, -4);         // sole
    F.box(L, 8.6, 0.06, 18, F.M(0xd9d3c6), 0, 2.25, -4);         // deckhead
    for (var s3 = -1; s3 <= 1; s3 += 2) {
      F.box(L, 0.1, 2.3, 18, wallMat, s3 * 4.3, 1.15, -4);
    }
    // master stateroom forward
    F.bed(L, 0, 0, 1.4, Math.PI, 2.0, 2.4);
    I.addSeat('master', 0, DECK - 2.9 + 0.55, 1.4, 0, 'Lie down', { lie: true });
    F.cabinet(L, 3.4, 0, 3.4, 1.4, 0.6, 0.9, MAT.walnut);
    F.cabinet(L, -3.4, 0, 3.4, 1.4, 0.6, 0.9, MAT.walnut);
    F.screen(L, 0, 1.4, 5.2, 1.8, 1.0, 0,
      F.screenTexture([' ', '  MASTER STATEROOM'], '#0a0f18', '#e8c983', 320, 180)).scale.x = -1;
    F.box(L, 8.6, 2.3, 0.12, wallMat, 0, 1.15, -1.0);            // bulkhead (doorway at centre)
    F.plant(L, 3.6, 0, 0.2, 0.9);
    // twin guest cabins aft
    F.bed(L, 2.6, 0, -4.6, Math.PI / 2, 1.2, 2.0);
    F.bed(L, -2.6, 0, -4.6, -Math.PI / 2, 1.2, 2.0);
    I.addSeat('guest1', 2.6, DECK - 2.9 + 0.55, -4.6, -Math.PI / 2, 'Lie down', { lie: true });
    I.addSeat('guest2', -2.6, DECK - 2.9 + 0.55, -4.6, Math.PI / 2, 'Lie down', { lie: true });
    F.lavatory(L, 3.2, 0, -8.4, Math.PI);
    F.ceilingLight(L, 0, 2.2, 1.6, 0xffe4bc, 0);
    F.ceilingLight(L, 0, 2.2, -5.0, 0xffe4bc, 0);
    F.ceilingLight(L, 0, 2.2, -9.0, 0xffe4bc, 0);
    // portholes
    for (var ph = 0; ph < 5; ph++) {
      for (var sp = -1; sp <= 1; sp += 2) {
        var port = F.cyl(L, 0.34, 0.34, 0.08, 14, glassIn, sp * 4.25, 1.4, 2.5 - ph * 2.6);
        port.rotation.z = Math.PI / 2;
      }
    }

    /* ---------------- companionway up to the bridge deck ---------------- */
    for (var su = 0; su < 11; su++) {
      var uy = (su + 1) * 0.29;
      var uz = -6.4 + su * 0.44;
      F.box(g, 1.5, 0.09, 0.44, MAT.walnutLight, -3.3, uy, uz);
      I.addFloor(-3.3 - 0.75, uz - 0.22, -3.3 + 0.75, uz + 0.22, DECK + uy);
    }
    F.box(g, 0.06, 0.06, 4.8, MAT.metal, -2.45, DECK * 0 + 1.9, -4.2);
    for (var hr2 = 0; hr2 < 5; hr2++) {
      F.cyl(g, 0.03, 0.03, 1.0, 6, MAT.metal, -2.45, 0.9 + hr2 * 0.24, -6.0 + hr2 * 0.9);
    }

    /* ---------------- upper deck: bridge + sky lounge ---------------- */
    var U = new THREE.Group();
    U.position.set(0, UPPER, 0);
    g.add(U);
    F.box(U, 8.2, 0.12, 14.4, F.M(0xb98b52), 0, -0.06, 0.5);
    F.box(U, 8.0, 0.06, 14.4, F.M(0xd9d3c6), 0, 2.65, 0.5);
    for (var s4 = -1; s4 <= 1; s4 += 2) {
      F.box(U, 0.1, 0.8, 14.2, wallMat, s4 * 3.95, 0.4, 0.5);
      F.box(U, 0.1, 0.6, 14.2, wallMat, s4 * 3.95, 2.35, 0.5);
    }
    // helm console
    F.box(U, 4.6, 0.86, 0.8, F.M(0x2a3038), 0, 0.43, 6.4);
    F.instrumentPanel(U, 0, 0.80, 6.10, 4.2, 0.6, 0).rotation.x = -0.42;
    var chart = F.screen(U, -1.6, 1.02, 6.16, 1.4, 0.7, 0,
      F.screenTexture(['CHART  ·  N 24° 12.4', 'DEPTH  42 m', 'HDG    ---', 'SOG    ---'], '#04121a', '#7fe3b0', 320, 200));
    chart.rotation.x = -0.35; chart.scale.x = -1;      // read from the helm seat
    var wheel = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.035, 8, 20), MAT.walnut);
    wheel.position.set(0, 0.92, 5.75);
    wheel.rotation.x = 1.15;
    U.add(wheel);
    yacht.wheel = wheel;
    for (var sp2 = 0; sp2 < 6; sp2++) {
      var spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.6, 6), MAT.walnut);
      spoke.rotation.z = sp2 / 6 * Math.PI * 2;
      wheel.add(spoke);
    }
    // throttle levers
    F.box(U, 0.5, 0.12, 0.3, F.M(0x30363d), 1.35, 0.9, 5.75);
    for (var tl = -1; tl <= 1; tl += 2) {
      var lev = F.cyl(U, 0.025, 0.03, 0.28, 8, MAT.metal, 1.35 + tl * 0.1, 1.06, 5.75);
      lev.rotation.x = -0.4;
    }
    F.chair(U, 0, 0, 4.35, 0, { width: 0.6, depth: 0.55, material: F.M(0x30414f) });
    I.addSeat('helm', 0, DECK + UPPER, 4.35, 0, 'Take the helm', { pilot: true });
    F.chair(U, 1.6, 0, 4.35, 0, { width: 0.55, depth: 0.5, material: F.M(0x30414f) });
    I.addSeat('mate', 1.6, DECK + UPPER, 4.35, 0, 'Sit beside the helm');

    // sky lounge aft of the bridge
    F.sofa(U, 0, 0, -4.2, 0, 4.0, MAT.leather);
    I.addSeat('sky1', -1.0, DECK + UPPER, -3.8, 0, 'Sit down');
    I.addSeat('sky2', 1.0, DECK + UPPER, -3.8, 0, 'Sit down');
    F.table(U, 0, 0, -2.8, 1.6, 0.8, 0.44, MAT.walnut);
    F.cabinet(U, 3.3, 0, -1.0, 1.0, 2.4, 0.9, MAT.walnut);
    F.ceilingLight(U, 0, 2.6, -3.0, 0xffe8c8, 0);
    F.ceilingLight(U, 0, 2.6, 3.0, 0xffe8c8, 0);

    /* =================== collision plan ===================
     * Main deck: one continuous walking surface from the swim platform to the
     * bow, with a stairwell opening cut out of it on the starboard side.
     */
    I.addFloor(-4.4, -26.0, 2.5, 23.0, DECK);
    I.addFloor(2.5, -26.0, 4.4, -8.2, DECK);
    I.addFloor(2.5, -3.4, 4.4, 23.0, DECK);
    // hull sides
    I.addWall(4.4, -26.5, 5.4, 24.0, DECK, DECK + 3.2);
    I.addWall(-5.4, -26.5, -4.4, 24.0, DECK, DECK + 3.2);
    I.addWall(-5.4, 23.0, 5.4, 25.0, DECK, DECK + 3.2);
    I.addWall(-5.4, -27.0, 5.4, -26.0, DECK, DECK + 1.2);
    // salon aft bulkhead (doorway in the middle)
    I.addWall(1.6, -13.1, 4.6, -12.9, DECK, DECK + 3.0);
    I.addWall(-4.6, -13.1, -1.6, -12.9, DECK, DECK + 3.0);
    // dining partition (doorways at both sides)
    I.addWall(-1.1, -2.7, 1.1, -2.5, DECK, DECK + 3.0);
    // forward bulkhead of the deckhouse (door in the centre)
    I.addWall(1.2, 8.5, 4.6, 8.7, DECK, DECK + 3.0);
    I.addWall(-4.6, 8.5, -1.2, 8.7, DECK, DECK + 3.0);
    // galley + furniture
    I.addWallBox(3.6, 6.0, 1.2, 4.0, DECK, DECK + 1.6);
    I.addWallBox(-3.7, 6.0, 1.0, 4.0, DECK, DECK + 1.6);
    // starboard armchairs sit aft of the companionway, clear of the stairwell
    I.addWallBox(2.9, -11.1, 0.9, 2.6, DECK, DECK + 0.9);
    I.addWallBox(-3.2, -8.4, 1.0, 4.2, DECK, DECK + 0.9);
    I.addWallBox(0, 1.4, 2.0, 3.2, DECK, DECK + 0.8);

    // lower deck
    I.addFloor(-4.2, -13.0, 4.2, 5.6, DECK - 2.9);
    I.addWall(4.2, -13.2, 4.6, 5.8, DECK - 2.9, DECK - 0.7);
    I.addWall(-4.6, -13.2, -4.2, 5.8, DECK - 2.9, DECK - 0.7);
    I.addWall(-4.6, 5.6, 4.6, 6.0, DECK - 2.9, DECK - 0.7);
    I.addWall(-4.6, -13.4, 4.6, -13.0, DECK - 2.9, DECK - 0.7);
    I.addWall(1.0, -1.1, 4.6, -0.9, DECK - 2.9, DECK - 0.7);   // master bulkhead
    I.addWall(-4.6, -1.1, -1.0, -0.9, DECK - 2.9, DECK - 0.7);
    I.addWallBox(0, 1.4, 2.1, 2.5, DECK - 2.9, DECK - 2.2);
    I.addWallBox(2.6, -4.6, 2.1, 1.3, DECK - 2.9, DECK - 2.3);
    I.addWallBox(-2.6, -4.6, 2.1, 1.3, DECK - 2.9, DECK - 2.3);

    // upper deck, with the companionway opening left clear
    I.addFloor(-2.4, -6.4, 3.9, 7.4, DECK + UPPER);
    I.addFloor(-3.9, -2.2, -2.4, 7.4, DECK + UPPER);
    I.addWall(3.9, -6.6, 4.4, 7.6, DECK + UPPER, DECK + UPPER + 2.6);
    I.addWall(-4.4, -6.6, -3.9, 7.6, DECK + UPPER, DECK + UPPER + 2.6);
    I.addWall(-4.4, 7.4, 4.4, 7.8, DECK + UPPER, DECK + UPPER + 2.6);
    I.addWall(-4.4, -6.8, 4.4, -6.4, DECK + UPPER, DECK + UPPER + 1.1);
    I.addWallBox(0, 6.4, 4.6, 0.9, DECK + UPPER, DECK + UPPER + 0.9);

    // deck rails so you cannot walk off the side by accident
    I.addWall(4.4, -26.0, 4.8, 23.0, DECK, DECK + 1.1);
    I.addWall(-4.8, -26.0, -4.4, 23.0, DECK, DECK + 1.1);

    yacht.interiorGroup = g;
    return I;
  }

  function teakOr(m) { return m; }

  function create(scene, x, z, headingY) {
    var yacht = {
      type: 'yacht',
      name: 'Aurelia',
      subtitle: '55 m motor yacht',
      root: new THREE.Group(),
      throttle: 0,
      steer: 0,
      heading: headingY || 0,
      speed: 0,
      boardRadius: 30,
      lights: false,
      anchored: true
    };
    yacht.root.position.set(x, 0, z);
    yacht.root.rotation.y = yacht.heading;
    scene.add(yacht.root);

    buildExterior(yacht.root, yacht);
    buildInterior(yacht.root, yacht);

    // step aboard from the swim platform
    yacht.boardPoint = new THREE.Vector3(0, 0.4, -28.5);
    yacht.enterLocal = new THREE.Vector3(0, DECK, -19);

    yacht.speedVal = function () { return Math.abs(yacht.speed); };
    yacht.altitude = function () { return yacht.root.position.y; };

    var tmp = new THREE.Vector3();

    yacht.update = function (dt, input, hasPilot, elapsed) {
      if (hasPilot && input) {
        if (input.key('KeyW')) yacht.throttle = Math.min(1, yacht.throttle + dt * 0.5);
        if (input.key('KeyS')) yacht.throttle = Math.max(-0.35, yacht.throttle - dt * 0.6);
        var st = (input.key('KeyA') ? 1 : 0) - (input.key('KeyD') ? 1 : 0);
        yacht.steer += (st - yacht.steer) * Math.min(1, dt * 3);
        if (input.pressed('KeyL')) yacht.lights = !yacht.lights;
        if (input.pressed('Space')) { yacht.throttle = 0; }
      } else {
        yacht.steer *= Math.max(0, 1 - dt * 0.8);
      }

      var target = yacht.throttle * 15.5;              // ~30 kn flat out
      yacht.speed += (target - yacht.speed) * Math.min(1, dt * 0.28);

      // grounding: shallow water slows her right down
      var p = yacht.root.position;
      var ground = W.heightAt(p.x, p.z);
      if (ground > -3.2) {
        yacht.speed *= Math.max(0, 1 - dt * 2.4);
        if (ground > -1.6) {
          // nudge back towards deep water
          tmp.set(p.x, 0, p.z).normalize();
          var gx = W.heightAt(p.x + 12, p.z) - W.heightAt(p.x - 12, p.z);
          var gz = W.heightAt(p.x, p.z + 12) - W.heightAt(p.x, p.z - 12);
          p.x -= gx * dt * 3.5;
          p.z -= gz * dt * 3.5;
        }
      }

      yacht.heading += yacht.steer * dt * 0.22 * THREE.MathUtils.clamp(Math.abs(yacht.speed) / 4, 0, 1.6);
      p.x += Math.sin(yacht.heading) * yacht.speed * dt;
      p.z += Math.cos(yacht.heading) * yacht.speed * dt;

      // sit on the sea, riding the swell
      var t = elapsed || 0;
      var hC = W.waveHeight(p.x, p.z, t);
      var hF = W.waveHeight(p.x + Math.sin(yacht.heading) * 22, p.z + Math.cos(yacht.heading) * 22, t);
      var hS = W.waveHeight(p.x + Math.cos(yacht.heading) * 5, p.z - Math.sin(yacht.heading) * 5, t);
      p.y = hC * 0.55;
      var pitch = THREE.MathUtils.clamp((hF - hC) * 0.02, -0.05, 0.05);
      var roll = THREE.MathUtils.clamp((hS - hC) * 0.05, -0.05, 0.05) - yacht.steer * 0.02 *
        THREE.MathUtils.clamp(Math.abs(yacht.speed) / 8, 0, 1);
      yacht.root.rotation.set(pitch, yacht.heading, roll, 'YXZ');

      if (yacht.radar) yacht.radar.rotation.y += dt * 1.1;
      if (yacht.wheel) yacht.wheel.rotation.y = -yacht.steer * 0.8;
      if (yacht.wake) yacht.wake.material.opacity = THREE.MathUtils.clamp(Math.abs(yacht.speed) / 24, 0, 0.32);
    };

    yacht.hudRows = function () {
      return [
        ['SPEED', (Math.abs(yacht.speed) * 1.94384).toFixed(1) + ' kn'],
        ['HEADING', Math.round((((yacht.heading * 180 / Math.PI) % 360) + 360) % 360) + '°'],
        ['THROTTLE', Math.round(yacht.throttle * 100) + '%'],
        ['RUDDER', (yacht.steer > 0.05 ? 'PORT' : yacht.steer < -0.05 ? 'STBD' : 'MIDSHIPS')],
        ['DEPTH', Math.max(0, Math.round(-W.heightAt(yacht.root.position.x, yacht.root.position.z))) + ' m']
      ];
    };

    yacht.controlsHelp = [
      '<b>W/S</b> throttle ahead / astern',
      '<b>A/D</b> rudder &nbsp; <b>space</b> all stop',
      '<b>E</b> leave the helm and walk the decks'
    ];

    return yacht;
  }

  BNW.Yacht = { create: create, DECK: DECK };
})(window);
