/* ============================================================================
 *  Brave New World — luxury ground vehicles
 *  A mid-engine grand tourer and a long-wheelbase luxury SUV. Four-wheel
 *  terrain sampling gives them body pitch and roll over the countryside.
 * ==========================================================================*/
(function (global) {
  'use strict';

  var BNW = global.BNW = global.BNW || {};
  var W = BNW.World, F = BNW.Furn, MAT = BNW.MAT;

  var STYLES = {
    gt: {
      name: 'Velar GT', subtitle: 'Mid-engine grand tourer',
      len: 4.7, wid: 2.02, ride: 0.34, wheelR: 0.36,
      bodyH: 0.62, roofH: 0.42, roofZ: -0.35, roofLen: 1.9,
      color: 0x8f1d24, accent: 0x1a1c20, maxSpeed: 88, accel: 13, grip: 1.0
    },
    suv: {
      name: 'Estate LWB', subtitle: 'Armoured luxury SUV',
      len: 5.35, wid: 2.16, ride: 0.55, wheelR: 0.46,
      bodyH: 0.95, roofH: 0.72, roofZ: -0.15, roofLen: 3.0,
      color: 0x1b2430, accent: 0x2a2f36, maxSpeed: 66, accel: 9, grip: 0.92
    }
  };

  function buildBody(root, S, car) {
    var g = new THREE.Group();
    root.add(g);
    var paint = F.M(S.color);
    var dark = F.M(S.accent);
    var glass = F.M(0x121a22, { opacity: 0.68 });
    var chrome = F.M(0xd2d8de);
    var L = S.len, Wd = S.wid;

    // lower body
    var lower = new THREE.Mesh(new THREE.BoxGeometry(Wd, S.bodyH, L), paint);
    lower.position.set(0, S.ride + S.bodyH / 2, 0);
    lower.castShadow = true;
    g.add(lower);

    // sculpted nose and tail
    var nose = new THREE.Mesh(new THREE.BoxGeometry(Wd * 0.94, S.bodyH * 0.7, L * 0.22), paint);
    nose.position.set(0, S.ride + S.bodyH * 0.42, L * 0.5);
    nose.rotation.x = -0.10;
    g.add(nose);
    var tail = new THREE.Mesh(new THREE.BoxGeometry(Wd * 0.96, S.bodyH * 0.8, L * 0.18), paint);
    tail.position.set(0, S.ride + S.bodyH * 0.5, -L * 0.5);
    g.add(tail);

    // greenhouse
    var roof = new THREE.Mesh(new THREE.BoxGeometry(Wd * 0.86, S.roofH, S.roofLen), paint);
    roof.position.set(0, S.ride + S.bodyH + S.roofH / 2, S.roofZ);
    roof.castShadow = true;
    g.add(roof);
    // windscreen / rear screen / side glass
    var wsH = S.roofH * 1.05;
    var ws = new THREE.Mesh(new THREE.PlaneGeometry(Wd * 0.8, wsH), glass);
    ws.position.set(0, S.ride + S.bodyH + S.roofH * 0.45, S.roofZ + S.roofLen / 2 + 0.02);
    ws.rotation.x = -0.55;
    g.add(ws);
    var rs = new THREE.Mesh(new THREE.PlaneGeometry(Wd * 0.78, wsH * 0.85), glass);
    rs.position.set(0, S.ride + S.bodyH + S.roofH * 0.5, S.roofZ - S.roofLen / 2 - 0.02);
    rs.rotation.x = 0.5;
    g.add(rs);
    for (var s = -1; s <= 1; s += 2) {
      var sg = new THREE.Mesh(new THREE.PlaneGeometry(S.roofLen * 0.94, S.roofH * 0.8), glass);
      sg.position.set(s * (Wd * 0.43 + 0.01), S.ride + S.bodyH + S.roofH * 0.5, S.roofZ);
      sg.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
      g.add(sg);
      // mirror
      var mir = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, 0.24), dark);
      mir.position.set(s * (Wd * 0.52), S.ride + S.bodyH + S.roofH * 0.3, S.roofZ + S.roofLen / 2 - 0.1);
      g.add(mir);
    }

    // trim
    var sill = new THREE.Mesh(new THREE.BoxGeometry(Wd + 0.04, 0.12, L * 0.7), dark);
    sill.position.set(0, S.ride + 0.06, 0);
    g.add(sill);
    var grille = new THREE.Mesh(new THREE.BoxGeometry(Wd * 0.6, 0.18, 0.06), dark);
    grille.position.set(0, S.ride + S.bodyH * 0.35, L * 0.5 + 0.03);
    g.add(grille);

    // lights
    var hlMat = new THREE.MeshBasicMaterial({ color: 0xfff6dc });
    var tlMat = new THREE.MeshBasicMaterial({ color: 0xd8342a });
    car.headlights = [];
    for (var hl = -1; hl <= 1; hl += 2) {
      var h = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.06), hlMat);
      h.position.set(hl * Wd * 0.32, S.ride + S.bodyH * 0.72, L * 0.5 + 0.02);
      g.add(h);
      car.headlights.push(h);
      var t = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.05), tlMat);
      t.position.set(hl * Wd * 0.3, S.ride + S.bodyH * 0.8, -L * 0.5 - 0.09);
      g.add(t);
    }

    if (S === STYLES.gt) {
      var spoiler = new THREE.Mesh(new THREE.BoxGeometry(Wd * 0.9, 0.05, 0.3), dark);
      spoiler.position.set(0, S.ride + S.bodyH + 0.28, -L * 0.46);
      g.add(spoiler);
      for (var sp = -1; sp <= 1; sp += 2) {
        var stalk = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.26, 0.1), dark);
        stalk.position.set(sp * Wd * 0.36, S.ride + S.bodyH + 0.14, -L * 0.46);
        g.add(stalk);
      }
      // side intakes
      for (var si = -1; si <= 1; si += 2) {
        var intake = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.7), dark);
        intake.position.set(si * (Wd / 2 + 0.005), S.ride + S.bodyH * 0.6, -0.5);
        g.add(intake);
      }
    } else {
      // roof rails + bull bar
      for (var rr = -1; rr <= 1; rr += 2) {
        var rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, S.roofLen * 0.9), chrome);
        rail.position.set(rr * Wd * 0.34, S.ride + S.bodyH + S.roofH + 0.05, S.roofZ);
        g.add(rail);
      }
    }

    // wheels
    car.wheels = [];
    var wz = L * 0.31, wx = Wd * 0.5 - 0.06;
    [[wx, wz], [-wx, wz], [wx, -wz], [-wx, -wz]].forEach(function (p) {
      var wg = new THREE.Group();
      wg.position.set(p[0], S.wheelR, p[1]);
      var tyre = new THREE.Mesh(new THREE.CylinderGeometry(S.wheelR, S.wheelR, 0.32, 18), F.M(0x15171a));
      tyre.rotation.z = Math.PI / 2;
      tyre.castShadow = true;
      wg.add(tyre);
      var rim = new THREE.Mesh(new THREE.CylinderGeometry(S.wheelR * 0.66, S.wheelR * 0.66, 0.34, 12), chrome);
      rim.rotation.z = Math.PI / 2;
      wg.add(rim);
      for (var sk = 0; sk < 5; sk++) {
        var spoke = new THREE.Mesh(new THREE.BoxGeometry(0.36, S.wheelR * 1.2, 0.05), F.M(0x9aa1a8));
        spoke.rotation.x = sk / 5 * Math.PI;
        wg.add(spoke);
      }
      g.add(wg);
      car.wheels.push({ mesh: wg, front: p[1] > 0 });
    });

    return g;
  }

  function buildInterior(root, S, car) {
    var g = new THREE.Group();
    root.add(g);
    var I = new BNW.Interior(root, S.name);
    car.interior = I;
    var seatMat = F.M(0x2e2622);
    var trimMat = F.M(0x6b5545);
    var floorY = S.ride + 0.12;
    var seatZ = S.roofZ + 0.1;

    // floor pan + dash
    F.box(g, S.wid * 0.86, 0.04, S.roofLen + 0.8, F.M(0x1c1e22), 0, floorY, S.roofZ);
    F.box(g, S.wid * 0.82, 0.3, 0.36, F.M(0x24272c), 0, floorY + 0.42, S.roofZ + S.roofLen / 2 + 0.12);
    F.instrumentPanel(g, 0.36, floorY + 0.46, S.roofZ + S.roofLen / 2 + 0.05, 0.42, 0.2, 0).rotation.x = -0.4;
    var nav = F.screen(g, -0.06, floorY + 0.5, S.roofZ + S.roofLen / 2 + 0.02, 0.34, 0.22, 0,
      F.screenTexture(['NAV', 'Port Aurelia 41 km'], '#08131e', '#8fd8ff', 220, 140));
    nav.rotation.x = -0.35; nav.scale.x = -1;

    // steering wheel + column
    var wheel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 8, 18), F.M(0x14161a));
    wheel.position.set(0.36, floorY + 0.56, S.roofZ + S.roofLen / 2 - 0.14);
    wheel.rotation.x = 1.15;
    g.add(wheel);
    car.wheelMesh = wheel;
    for (var sp = 0; sp < 3; sp++) {
      var spoke = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 0.03), F.M(0x2a2d32));
      spoke.rotation.z = sp / 3 * Math.PI * 2;
      wheel.add(spoke);
    }

    // centre console + shifter
    F.box(g, 0.22, 0.24, S.roofLen * 0.7, trimMat, 0, floorY + 0.14, S.roofZ);
    F.cyl(g, 0.03, 0.035, 0.16, 8, F.M(0xc9a227), 0, floorY + 0.32, S.roofZ + 0.3);

    // seats
    F.chair(g, 0.36, floorY, seatZ, 0, { width: 0.5, depth: 0.5, seatH: 0.28, pedestal: false, material: seatMat, baseMaterial: seatMat });
    F.chair(g, -0.36, floorY, seatZ, 0, { width: 0.5, depth: 0.5, seatH: 0.28, pedestal: false, material: seatMat, baseMaterial: seatMat });
    I.addSeat('driver', 0.36, floorY, seatZ - 0.12, 0, 'Get in the driver\'s seat', { pilot: true, eye: 0.80 });
    I.addSeat('pass', -0.36, floorY, seatZ - 0.12, 0, 'Ride shotgun', { eye: 0.80 });
    if (S.roofLen > 2.4) {
      F.box(g, S.wid * 0.78, 0.5, 0.5, seatMat, 0, floorY + 0.3, seatZ - 1.15);
      I.addSeat('rearL', 0.42, floorY, seatZ - 1.05, 0, 'Sit in the back', { eye: 0.72 });
      I.addSeat('rearR', -0.42, floorY, seatZ - 1.05, 0, 'Sit in the back', { eye: 0.72 });
    }
    // headliner
    F.box(g, S.wid * 0.8, 0.03, S.roofLen * 0.94, F.M(0x2b2b2e), 0, S.ride + S.bodyH + S.roofH - 0.05, S.roofZ);
    return I;
  }

  function create(scene, styleKey, x, z, headingY) {
    var S = STYLES[styleKey];
    var car = {
      type: 'car',
      style: styleKey,
      name: S.name,
      subtitle: S.subtitle,
      root: new THREE.Group(),
      speed: 0,
      steer: 0,
      heading: headingY || 0,
      boardRadius: 6,
      lights: false,
      vertical: 0,
      airborne: false
    };
    car.root.position.set(x, W.heightAt(x, z), z);
    car.root.rotation.y = car.heading;
    scene.add(car.root);

    buildBody(car.root, S, car);
    buildInterior(car.root, S, car);

    car.boardPoint = new THREE.Vector3(S.wid * 0.62 + 0.5, 0, 0);
    car.enterSeatId = 'driver';

    var upV = new THREE.Vector3(), fwdV = new THREE.Vector3(), rightV = new THREE.Vector3();
    var q = new THREE.Quaternion(), m = new THREE.Matrix4();

    car.update = function (dt, input, hasDriver) {
      var p = car.root.position;
      var throttle = 0, brake = 0, steerIn = 0;
      if (hasDriver && input) {
        throttle = (input.key('KeyW') ? 1 : 0) - (input.key('KeyS') ? 1 : 0);
        brake = input.key('Space') ? 1 : 0;
        steerIn = (input.key('KeyA') ? 1 : 0) - (input.key('KeyD') ? 1 : 0);
        if (input.pressed('KeyL')) car.lights = !car.lights;
      }

      var inWater = W.heightAt(p.x, p.z) < W.SEA_LEVEL + 0.2;
      var maxS = S.maxSpeed * (inWater ? 0.12 : 1);
      car.speed += throttle * S.accel * dt;
      if (throttle === 0) car.speed *= Math.max(0, 1 - dt * 0.75);
      if (brake) car.speed *= Math.max(0, 1 - dt * 3.4);
      car.speed = THREE.MathUtils.clamp(car.speed, -maxS * 0.35, maxS);
      if (inWater) car.speed *= Math.max(0, 1 - dt * 2.2);

      var steerRate = 1.7 / (1 + Math.abs(car.speed) * 0.045);
      car.steer += (steerIn - car.steer) * Math.min(1, dt * 7);
      car.heading += car.steer * steerRate * dt * THREE.MathUtils.clamp(Math.abs(car.speed) / 4, 0, 1) *
        (car.speed < 0 ? -1 : 1) * S.grip;

      // move
      var nx = p.x + Math.sin(car.heading) * car.speed * dt;
      var nz = p.z + Math.cos(car.heading) * car.speed * dt;
      nx = THREE.MathUtils.clamp(nx, -W.HALF + 20, W.HALF - 20);
      nz = THREE.MathUtils.clamp(nz, -W.HALF + 20, W.HALF - 20);

      // steep ground resists
      var slope = W.slopeAt(nx, nz);
      if (slope > 1.35) car.speed *= Math.max(0, 1 - dt * 2.6);

      p.x = nx; p.z = nz;

      // suspension: sample the ground under each axle
      var ah = W.heightAt(p.x + Math.sin(car.heading) * S.len * 0.31, p.z + Math.cos(car.heading) * S.len * 0.31);
      var bh = W.heightAt(p.x - Math.sin(car.heading) * S.len * 0.31, p.z - Math.cos(car.heading) * S.len * 0.31);
      var lh = W.heightAt(p.x + Math.cos(car.heading) * S.wid * 0.5, p.z - Math.sin(car.heading) * S.wid * 0.5);
      var rh = W.heightAt(p.x - Math.cos(car.heading) * S.wid * 0.5, p.z + Math.sin(car.heading) * S.wid * 0.5);
      var targetY = Math.max(W.SEA_LEVEL - 0.6, (ah + bh + lh + rh) / 4);

      // simple vertical spring so crests give a little air
      car.vertical += (targetY - p.y) * dt * 26 - 9.81 * dt * 0.6;
      car.vertical *= Math.max(0, 1 - dt * 5.5);
      p.y += car.vertical * dt;
      if (p.y < targetY) { p.y = targetY; if (car.vertical < 0) car.vertical *= -0.12; }

      var pitch = Math.atan2(ah - bh, S.len * 0.62);
      var roll = Math.atan2(lh - rh, S.wid);
      car.root.rotation.set(-pitch * 0.85, car.heading, -roll * 0.85, 'YXZ');

      // wheels
      var rot = car.speed * dt / S.wheelR;
      for (var i = 0; i < car.wheels.length; i++) {
        var wl = car.wheels[i];
        wl.mesh.rotation.x -= rot;
        if (wl.front) wl.mesh.rotation.y = car.steer * 0.45;
      }
      if (car.wheelMesh) car.wheelMesh.rotation.y = -car.steer * 1.6;
      if (car.headlights) {
        car.headlights.forEach(function (h) { h.material.color.setHex(car.lights ? 0xfff6dc : 0x6f6c62); });
      }
    };

    car.speedVal = function () { return Math.abs(car.speed); };
    car.altitude = function () { return car.root.position.y; };

    car.hudRows = function () {
      return [
        ['SPEED', Math.round(Math.abs(car.speed) * 3.6) + ' km/h'],
        ['GEAR', car.speed < -0.3 ? 'R' : (Math.abs(car.speed) < 0.4 ? 'N' :
          String(Math.min(7, 1 + Math.floor(Math.abs(car.speed) / 12))))],
        ['HEADING', Math.round((((car.heading * 180 / Math.PI) % 360) + 360) % 360) + '°'],
        ['LIGHTS', car.lights ? 'ON' : 'OFF']
      ];
    };

    car.controlsHelp = [
      '<b>W/S</b> accelerate / reverse',
      '<b>A/D</b> steer &nbsp; <b>space</b> brake',
      '<b>L</b> lights &nbsp; <b>Q</b> get out'
    ];

    return car;
  }

  BNW.Car = { create: create, STYLES: STYLES };
})(window);
