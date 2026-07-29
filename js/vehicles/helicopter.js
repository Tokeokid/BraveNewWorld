/* ============================================================================
 *  Brave New World — "Zephyr", executive twin helicopter
 *  Walkable (crouch-height) cabin with four club seats, a full cockpit and a
 *  hover-stabilised flight model.
 * ==========================================================================*/
(function (global) {
  'use strict';

  var BNW = global.BNW = global.BNW || {};
  var W = BNW.World, F = BNW.Furn, MAT = BNW.MAT;

  var SKID = 1.35;      // cabin floor height above ground when parked

  function buildExterior(root, heli) {
    var g = new THREE.Group();
    root.add(g);
    var body = F.M(0x1e2a3a);
    var trim = F.M(0xd8b45a);
    var glass = F.M(0x0d1620, { opacity: 0.72 });
    var metal = F.M(0xaeb6bf);

    // fuselage pod
    var pod = new THREE.Mesh(new THREE.SphereGeometry(1.6, 24, 16), body);
    pod.scale.set(1.0, 1.0, 2.0);
    pod.position.set(0, 1.05, 0.6);
    pod.castShadow = true;
    g.add(pod);

    // nose glass
    var nose = new THREE.Mesh(new THREE.SphereGeometry(1.52, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), glass);
    nose.scale.set(1.0, 0.95, 1.5);
    nose.rotation.x = Math.PI / 2.1;
    nose.position.set(0, 1.25, 2.7);
    g.add(nose);

    // tail boom
    var boom = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.2, 5.6, 14), body);
    boom.rotation.x = Math.PI / 2;
    boom.position.set(0, 1.5, -4.0);
    boom.castShadow = true;
    g.add(boom);

    // vertical fin + horizontal stab
    var fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.7, 1.1), body);
    fin.position.set(0, 2.2, -6.4);
    g.add(fin);
    var finLow = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.9, 0.8), body);
    finLow.position.set(0, 1.0, -6.5);
    g.add(finLow);
    var stab = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.1, 0.7), body);
    stab.position.set(0, 1.75, -5.6);
    g.add(stab);

    // side stripe
    var stripe = new THREE.Mesh(new THREE.BoxGeometry(3.25, 0.16, 3.2), trim);
    stripe.position.set(0, 0.85, 0.8);
    g.add(stripe);

    // cabin windows
    for (var s = -1; s <= 1; s += 2) {
      var win = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.9), glass);
      win.position.set(s * 1.585, 1.35, 0.4);
      win.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
      g.add(win);
      var win2 = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.8), glass);
      win2.position.set(s * 1.55, 1.4, 2.1);
      win2.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
      g.add(win2);
    }

    // engine deck
    var deck = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.7, 2.6), F.M(0x2b3746));
    deck.position.set(0, 2.5, 0.2);
    g.add(deck);
    var intakeL = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.5, 12), F.M(0x11161c));
    intakeL.rotation.z = Math.PI / 2;
    intakeL.position.set(0.8, 2.6, 1.2); g.add(intakeL);
    var intakeR = intakeL.clone(); intakeR.position.x = -0.8; g.add(intakeR);

    // rotor mast + head
    var mast = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.9, 10), metal);
    mast.position.set(0, 3.1, 0.2);
    g.add(mast);
    var rotor = new THREE.Group();
    rotor.position.set(0, 3.55, 0.2);
    g.add(rotor);
    var hub = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.3, 0.28, 12), F.M(0x6a727b));
    rotor.add(hub);
    for (var b = 0; b < 5; b++) {
      var blade = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.07, 7.6), F.M(0x23282e));
      blade.position.set(0, 0, 3.9);
      var arm = new THREE.Group();
      arm.rotation.y = b / 5 * Math.PI * 2;
      arm.add(blade);
      var link = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.5), metal);
      link.position.set(0, 0.15, 0.4);
      arm.add(link);
      rotor.add(arm);
    }
    // blur disc appears at speed
    var disc = new THREE.Mesh(new THREE.CircleGeometry(7.9, 40),
      new THREE.MeshBasicMaterial({ color: 0x9aa3ad, transparent: true, opacity: 0.16, side: THREE.DoubleSide }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(0, 3.6, 0.2);
    disc.visible = false;
    g.add(disc);

    // tail rotor
    var tailRotor = new THREE.Group();
    tailRotor.position.set(0.35, 2.2, -6.4);
    g.add(tailRotor);
    for (var t = 0; t < 4; t++) {
      var tb = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.5, 0.14), F.M(0x23282e));
      tb.position.y = 0.75;
      var ta = new THREE.Group();
      ta.rotation.z = t / 4 * Math.PI * 2;
      ta.add(tb);
      tailRotor.add(ta);
    }
    tailRotor.rotation.y = Math.PI / 2;

    // skids
    for (var sk = -1; sk <= 1; sk += 2) {
      var skid = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 5.0, 8), metal);
      skid.rotation.x = Math.PI / 2;
      skid.position.set(sk * 1.25, -0.25, 0.4);
      g.add(skid);
      for (var l = -1; l <= 1; l += 2) {
        var strut = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.3, 8), metal);
        strut.position.set(sk * 0.95, 0.35, 0.4 + l * 1.5);
        strut.rotation.z = sk * 0.35;
        g.add(strut);
      }
    }

    // lights
    var land = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff4d0 }));
    land.position.set(0, 0.35, 2.6); g.add(land);
    var beacon = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3333 }));
    beacon.position.set(0, 2.95, -0.4); g.add(beacon);

    heli.rotor = rotor;
    heli.tailRotor = tailRotor;
    heli.disc = disc;
    heli.beacon = beacon;
    return g;
  }

  function buildCabin(root, heli) {
    var g = new THREE.Group();
    root.add(g);
    var I = new BNW.Interior(root, 'Zephyr cabin');
    I.eyeCap = 1.28;              // you stoop in a helicopter cabin
    heli.interior = I;

    // floor + liner
    F.box(g, 2.7, 0.08, 5.2, F.M(0x3b4149), 0, -0.04, 0.6);
    F.rug(g, 0, 0.015, 0.6, 2.5, 4.8, F.M(0x2c3846));
    // ceiling
    F.box(g, 2.5, 0.06, 5.0, F.M(0xd8d2c6), 0, 1.52, 0.6);
    F.stripLight(g, 0.9, 1.45, 0.6, 4.4, 0, 0xffe3b8);
    F.stripLight(g, -0.9, 1.45, 0.6, 4.4, 0, 0xffe3b8);

    // side liner panels with window gaps
    for (var s = -1; s <= 1; s += 2) {
      F.box(g, 0.06, 1.6, 0.8, F.M(0xd8d2c6), s * 1.32, 0.8, -1.4);
      F.box(g, 0.06, 0.5, 3.4, F.M(0xd8d2c6), s * 1.32, 0.25, 0.5);
      F.box(g, 0.06, 0.3, 3.4, F.M(0xd8d2c6), s * 1.32, 1.4, 0.5);
    }

    // cockpit — panel tops out below the pilot's eye line (1.10) so the
    // view forward through the nose glass is clear
    F.box(g, 2.2, 0.16, 0.42, MAT.black, 0, 0.98, 3.05);
    F.instrumentPanel(g, 0, 0.72, 3.02, 2.0, 0.5, 0).rotation.x = -0.28;
    F.box(g, 0.5, 0.28, 0.45, MAT.black, 0, 0.36, 2.6);
    F.instrumentPanel(g, 0, 0.51, 2.6, 0.44, 0.4, 0).rotation.x = -Math.PI / 2.4;
    for (var c = -1; c <= 1; c += 2) {
      // cyclic + collective
      var cyc = F.cyl(g, 0.03, 0.035, 0.5, 8, MAT.black, c * 0.42, 0.35, 2.15);
      cyc.rotation.x = -0.18;
      F.box(g, 0.09, 0.13, 0.09, MAT.black, c * 0.42, 0.62, 2.1);
      var coll = F.cyl(g, 0.03, 0.035, 0.62, 8, MAT.black, c * 0.78, 0.32, 1.55);
      coll.rotation.set(0.1, 0, c * 0.35);
      F.chair(g, c * 0.44, 0, 2.2, 0, { width: 0.6, depth: 0.56, material: F.M(0x2f3b4a) });
      F.box(g, 0.2, 0.06, 0.3, MAT.metalDark, c * 0.42, 0.05, 2.75);
    }
    I.addSeat('pilot', 0.44, 0, 2.05, 0, 'Take the pilot\'s seat', { pilot: true, eye: 1.10 });
    I.addSeat('copilot', -0.44, 0, 2.05, 0, 'Sit up front', { pilot: true, eye: 1.10 });

    // club four in the back
    F.chair(g, 0.5, 0, 1.0, Math.PI, { width: 0.6, depth: 0.55, material: MAT.leather });
    F.chair(g, -0.5, 0, 1.0, Math.PI, { width: 0.6, depth: 0.55, material: MAT.leather });
    F.chair(g, 0.5, 0, -0.7, 0, { width: 0.6, depth: 0.55, material: MAT.leather });
    F.chair(g, -0.5, 0, -0.7, 0, { width: 0.6, depth: 0.55, material: MAT.leather });
    I.addSeat('pax1', 0.5, 0, 1.0, Math.PI, 'Take a seat');
    I.addSeat('pax2', -0.5, 0, 1.0, Math.PI, 'Take a seat');
    I.addSeat('pax3', 0.5, 0, -0.7, 0, 'Take a seat');
    I.addSeat('pax4', -0.5, 0, -0.7, 0, 'Take a seat');
    F.table(g, 0, 0, 0.15, 0.5, 0.6, 0.5, MAT.walnut);
    F.cabinet(g, 0, 0, -1.9, 1.0, 0.4, 0.6, MAT.walnut);

    // collision
    I.addFloor(-1.2, -2.0, 1.2, 3.4, 0);
    I.addWall(1.2, -2.1, 1.7, 3.4, 0, 1.6);
    I.addWall(-1.7, -2.1, -1.2, 3.4, 0, 1.6);
    I.addWall(-1.7, 3.35, 1.7, 3.8, 0, 1.6);
    I.addWall(-1.7, -2.3, 1.7, -2.0, 0, 1.6);
    I.addWallBox(0, 3.0, 2.2, 0.5, 0, 1.35);
    I.addTrigger('door', 0.7, -0.4, 1.25, 1.6, 0, 1.6, 'the cabin door',
      function () { return false; });

    return I;
  }

  function create(scene, x, z, headingY) {
    var heli = {
      type: 'heli',
      name: 'Zephyr',
      subtitle: 'Executive twin helicopter',
      root: new THREE.Group(),
      velocity: new THREE.Vector3(),
      collective: 0,
      rpm: 0,
      running: false,
      autopilot: false,
      onGround: true,
      boardRadius: 12,
      lights: false
    };
    heli.root.position.set(x, W.heightAt(x, z) + SKID, z);
    heli.root.rotation.y = headingY || 0;
    scene.add(heli.root);

    buildExterior(heli.root, heli);
    buildCabin(heli.root, heli);

    heli.boardPoint = new THREE.Vector3(2.6, -SKID, 0.6);
    heli.enterLocal = new THREE.Vector3(0.6, 0, 0.2);

    heli.speed = function () { return heli.velocity.length(); };
    heli.altitude = function () { return heli.root.position.y - W.heightAt(heli.root.position.x, heli.root.position.z); };

    var fwd = new THREE.Vector3(), up = new THREE.Vector3(), right = new THREE.Vector3();
    var tmpQ = new THREE.Quaternion(), euler = new THREE.Euler();

    heli.update = function (dt, input, hasPilot) {
      var p = heli.root.position;
      var groundH = Math.max(W.heightAt(p.x, p.z), W.SEA_LEVEL - 0.3);
      var alt = p.y - groundH;
      heli.onGround = alt <= SKID + 0.15;

      fwd.set(0, 0, 1).applyQuaternion(heli.root.quaternion);
      up.set(0, 1, 0).applyQuaternion(heli.root.quaternion);
      right.set(-1, 0, 0).applyQuaternion(heli.root.quaternion);

      var pitchCmd = 0, rollCmd = 0, yawCmd = 0;
      if (hasPilot && input) {
        heli.running = true;
        if (input.key('KeyW')) heli.collective = Math.min(1, heli.collective + dt * 0.6);
        if (input.key('KeyS')) heli.collective = Math.max(0, heli.collective - dt * 0.7);
        yawCmd = (input.key('KeyA') ? 1 : 0) - (input.key('KeyD') ? 1 : 0);
        pitchCmd = -input.mouseDY * 1.6;
        rollCmd = input.mouseDX * 1.6;
        if (input.pressed('KeyP')) {
          heli.autopilot = !heli.autopilot;
          BNW.Game.toast(heli.autopilot ? 'Hover hold engaged' : 'Hover hold off');
        }
        if (input.pressed('KeyL')) heli.lights = !heli.lights;
      }

      heli.rpm += ((heli.running ? 1 : 0) - heli.rpm) * Math.min(1, dt * 0.35);

      if (heli.autopilot) {
        // hold height and level off
        var vsErr = -heli.velocity.y;
        heli.collective = THREE.MathUtils.clamp(0.5 + vsErr * 0.06, 0, 1);
        pitchCmd = 0; rollCmd = 0;
      }

      // attitude
      var auth = 0.9;
      if (Math.abs(pitchCmd) > 0.0001) {
        tmpQ.setFromAxisAngle(right, -pitchCmd * auth); heli.root.quaternion.premultiply(tmpQ);
      }
      if (Math.abs(rollCmd) > 0.0001) {
        tmpQ.setFromAxisAngle(fwd, rollCmd * auth); heli.root.quaternion.premultiply(tmpQ);
      }
      if (Math.abs(yawCmd) > 0.0001) {
        tmpQ.setFromAxisAngle(up, yawCmd * dt * 0.9); heli.root.quaternion.premultiply(tmpQ);
      }
      // attitude limits + self-levelling
      euler.setFromQuaternion(heli.root.quaternion, 'YZX');
      euler.x = THREE.MathUtils.clamp(euler.x, -0.5, 0.5);
      euler.z = THREE.MathUtils.clamp(euler.z, -0.5, 0.5);
      var lvl = (heli.autopilot || !hasPilot) ? 2.4 : 0.7;
      euler.x *= Math.max(0, 1 - dt * lvl);
      euler.z *= Math.max(0, 1 - dt * lvl);
      heli.root.quaternion.setFromEuler(euler);

      // forces
      up.set(0, 1, 0).applyQuaternion(heli.root.quaternion);
      var maxLift = 15.6 * heli.rpm;
      heli.velocity.addScaledVector(up, heli.collective * maxLift * dt);
      heli.velocity.y -= 9.81 * dt;
      var sp = heli.velocity.length();
      var drag = 0.55 + sp * 0.02;
      if (sp > 0.0001) heli.velocity.addScaledVector(heli.velocity, -drag / sp * dt * 1.2);

      if (p.y - groundH <= SKID) {
        p.y = groundH + SKID;
        if (heli.velocity.y < 0) heli.velocity.y = 0;
        heli.velocity.x *= Math.max(0, 1 - dt * 4);
        heli.velocity.z *= Math.max(0, 1 - dt * 4);
        euler.setFromQuaternion(heli.root.quaternion, 'YZX');
        euler.x *= Math.max(0, 1 - dt * 4); euler.z *= Math.max(0, 1 - dt * 4);
        heli.root.quaternion.setFromEuler(euler);
        heli.autopilot = false;
      }
      p.addScaledVector(heli.velocity, dt);
      if (p.y > 3600) { p.y = 3600; if (heli.velocity.y > 0) heli.velocity.y = 0; }
      var lim = W.HALF - 120;
      if (Math.abs(p.x) > lim) { p.x = THREE.MathUtils.clamp(p.x, -lim, lim); if (p.x * heli.velocity.x > 0) heli.velocity.x = 0; }
      if (Math.abs(p.z) > lim) { p.z = THREE.MathUtils.clamp(p.z, -lim, lim); if (p.z * heli.velocity.z > 0) heli.velocity.z = 0; }

      // animation
      var spin = dt * heli.rpm * 34;
      heli.rotor.rotation.y += spin;
      heli.tailRotor.rotation.x += spin * 3;
      heli.disc.visible = heli.rpm > 0.55;
      heli.beacon.visible = Math.sin(performance.now() * 0.005) > 0.4;
    };

    heli.hudRows = function () {
      return [
        ['GROUND SPD', Math.round(heli.velocity.length() * 3.6) + ' km/h'],
        ['ALTITUDE', Math.round(heli.altitude()) + ' m AGL'],
        ['V/S', (heli.velocity.y >= 0 ? '+' : '') + heli.velocity.y.toFixed(1) + ' m/s'],
        ['COLLECTIVE', Math.round(heli.collective * 100) + '%'],
        ['ROTOR', Math.round(heli.rpm * 100) + '%'],
        ['HOVER HOLD', heli.autopilot ? 'ON' : 'OFF']
      ];
    };

    heli.controlsHelp = [
      '<b>W/S</b> collective (up/down)',
      '<b>mouse</b> cyclic &nbsp; <b>A/D</b> pedals',
      '<b>P</b> hover hold &nbsp; <b>E</b> leave the seat'
    ];

    return heli;
  }

  BNW.Helicopter = { create: create, SKID: SKID };
})(window);
