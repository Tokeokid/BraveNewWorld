/* ============================================================================
 *  Brave New World — the player
 *
 *  Five states, one body:
 *    foot       walking / running / swimming the open world
 *    interior   walking inside a vehicle, simulated in that vehicle's LOCAL
 *               space so a moving train or a cruising jet feels solid
 *    seated     sitting in a seat, optionally with hands on the controls
 *    skydive    free fall
 *    parachute  under canopy
 * ==========================================================================*/
(function (global) {
  'use strict';

  var BNW = global.BNW = global.BNW || {};
  var W = BNW.World;

  var EYE = 1.63, HEIGHT = 1.78, RADIUS = 0.36;
  var CROUCH_EYE = 1.02, CROUCH_HEIGHT = 1.2;
  var WALK = 4.2, RUN = 8.6, SWIM = 3.4, AIR_CTRL = 0.28;
  var GRAV = 22.0;              // snappy, game-feel gravity on foot
  var JUMP = 8.2;

  /* ================= input ============================================== */
  var Input = {
    keys: {}, justPressed: {}, mouseDX: 0, mouseDY: 0, locked: false,
    key: function (c) { return !!this.keys[c]; },
    pressed: function (c) { return !!this.justPressed[c]; },
    endFrame: function () { this.justPressed = {}; this.mouseDX = 0; this.mouseDY = 0; }
  };

  function bindInput(dom) {
    global.addEventListener('keydown', function (e) {
      if (!Input.keys[e.code]) Input.justPressed[e.code] = true;
      Input.keys[e.code] = true;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].indexOf(e.code) >= 0) e.preventDefault();
    });
    global.addEventListener('keyup', function (e) { Input.keys[e.code] = false; });
    global.addEventListener('blur', function () { Input.keys = {}; });
    document.addEventListener('pointerlockchange', function () {
      Input.locked = (document.pointerLockElement === dom);
    });
    document.addEventListener('mousemove', function (e) {
      if (!Input.locked) return;
      Input.mouseDX += e.movementX * 0.0022;
      Input.mouseDY += e.movementY * 0.0022;
    });
  }

  /* ================= avatar (third person only) ========================= */
  function buildAvatar() {
    var g = new THREE.Group();
    var skin = new THREE.MeshLambertMaterial({ color: 0xd9a878 });
    var cloth = new THREE.MeshLambertMaterial({ color: 0x2c3a4e });
    var cloth2 = new THREE.MeshLambertMaterial({ color: 0xb8bcc4 });
    function b(w, h, d, m, x, y, z) {
      var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z); mesh.castShadow = true; g.add(mesh);
      return mesh;
    }
    b(0.42, 0.6, 0.24, cloth2, 0, 1.32, 0);          // torso
    b(0.3, 0.28, 0.26, skin, 0, 1.76, 0);            // head
    var armL = b(0.13, 0.56, 0.14, cloth2, 0.28, 1.32, 0);
    var armR = b(0.13, 0.56, 0.14, cloth2, -0.28, 1.32, 0);
    var legL = b(0.16, 0.62, 0.18, cloth, 0.11, 0.68, 0);
    var legR = b(0.16, 0.62, 0.18, cloth, -0.11, 0.68, 0);
    b(0.2, 0.1, 0.28, new THREE.MeshLambertMaterial({ color: 0x24262a }), 0.11, 0.32, 0.03);
    b(0.2, 0.1, 0.28, new THREE.MeshLambertMaterial({ color: 0x24262a }), -0.11, 0.32, 0.03);
    g.userData.limbs = { armL: armL, armR: armR, legL: legL, legR: legR };
    return g;
  }

  function buildParachute() {
    var g = new THREE.Group();
    var canopy = new THREE.Group();
    canopy.position.y = 7.0;
    g.add(canopy);
    // ram-air canopy: seven cells
    for (var c = 0; c < 7; c++) {
      var cell = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.55, 3.1),
        new THREE.MeshLambertMaterial({ color: c % 2 ? 0xe8483c : 0xf2f2ee }));
      var t = (c - 3) / 3;
      cell.position.set(t * 3.6, -Math.abs(t) * 0.75, 0);
      cell.rotation.z = t * 0.34;
      canopy.add(cell);
    }
    // lines
    var lineMat = new THREE.LineBasicMaterial({ color: 0xdedede });
    var pts = [];
    for (var l = -3; l <= 3; l++) {
      pts.push(new THREE.Vector3(l * 1.1, 6.4 - Math.abs(l) * 0.7, -1.2), new THREE.Vector3(0, 1.3, 0));
      pts.push(new THREE.Vector3(l * 1.1, 6.4 - Math.abs(l) * 0.7, 1.2), new THREE.Vector3(0, 1.3, 0));
    }
    var lg = new THREE.BufferGeometry().setFromPoints(pts);
    g.add(new THREE.LineSegments(lg, lineMat));
    g.visible = false;
    return g;
  }

  /* ================= player ============================================= */
  function create(scene, camera) {
    var P = {
      state: 'foot',
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      yaw: 0, pitch: 0,
      grounded: false,
      crouch: false,
      host: null,          // vehicle or train car when inside
      vehicle: null,       // owning vehicle (for a train car this is the train)
      seat: null,
      controlling: false,
      thirdPerson: false,
      chuteOpen: false,
      freefallTime: 0,
      bob: 0,
      lastGroundPos: new THREE.Vector3(),
      swimming: false
    };

    P.avatar = buildAvatar();
    P.avatar.visible = false;
    scene.add(P.avatar);
    P.chute = buildParachute();
    scene.add(P.chute);

    // one warm lamp travels with the player so interiors read well
    P.lamp = new THREE.PointLight(0xffe3bb, 0.0, 11, 1.8);
    scene.add(P.lamp);

    var localPos = new THREE.Vector3();
    var localVel = new THREE.Vector3();
    P.localPos = localPos;
    P.localVel = localVel;

    var camQuat = new THREE.Quaternion();
    var yawQuat = new THREE.Quaternion();
    var tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
    var euler = new THREE.Euler(0, 0, 0, 'YXZ');

    /* ---------- helpers ---------- */
    function height() { return P.crouch ? CROUCH_HEIGHT : HEIGHT; }
    function eye() { return P.crouch ? CROUCH_EYE : EYE; }

    function applyLook(dt, sens) {
      P.yaw -= Input.mouseDX * (sens || 1);
      P.pitch -= Input.mouseDY * (sens || 1);
      P.pitch = THREE.MathUtils.clamp(P.pitch, -1.45, 1.45);
    }

    function moveInput() {
      var f = (Input.key('KeyW') ? 1 : 0) - (Input.key('KeyS') ? 1 : 0);
      var s = (Input.key('KeyD') ? 1 : 0) - (Input.key('KeyA') ? 1 : 0);
      return { f: f, s: s, any: (f !== 0 || s !== 0) };
    }

    function hostVelocity(out) {
      out.set(0, 0, 0);
      var v = P.vehicle;
      if (!v) return out;
      if (v.type === 'train') {
        tmp2.set(0, 0, 1).applyQuaternion(P.host.root.quaternion);
        out.copy(tmp2).multiplyScalar(v.speed);
      } else if (v.velocity) {
        out.copy(v.velocity);
      } else if (v.type === 'yacht') {
        out.set(Math.sin(v.heading) * v.speed, 0, Math.cos(v.heading) * v.speed);
      } else if (v.type === 'car') {
        out.set(Math.sin(v.heading) * v.speed, 0, Math.cos(v.heading) * v.speed);
      }
      return out;
    }

    /* ---------- state transitions ---------- */
    P.enterHost = function (vehicle, host, local, yaw) {
      P.vehicle = vehicle;
      P.host = host || vehicle;
      P.state = 'interior';
      localPos.copy(local || vehicle.enterLocal || new THREE.Vector3());
      localVel.set(0, 0, 0);
      P.seat = null; P.controlling = false;
      P.yaw = yaw === undefined ? Math.PI : yaw;   // face the nose / bow
      P.pitch = 0;
      P.avatar.visible = P.thirdPerson;
      P.chuteOpen = false;                          // cut away any canopy
      P.chute.visible = false;
    };

    P.leaveToWorld = function (worldPos, inheritVel) {
      P.state = 'foot';
      P.pos.copy(worldPos);
      if (inheritVel) P.vel.copy(inheritVel); else P.vel.set(0, 0, 0);
      P.host = null; P.vehicle = null; P.seat = null; P.controlling = false;
      P.avatar.visible = false;
    };

    P.sit = function (seat) {
      P.seat = seat;
      P.state = 'seated';
      P.controlling = false;
      P.yaw = 0; P.pitch = 0;
    };

    P.stand = function () {
      if (!P.seat) return;
      // step out behind the seat, then turn round to face it
      var s = P.seat;
      localPos.set(s.pos.x - Math.sin(s.yaw) * 0.85, s.pos.y, s.pos.z - Math.cos(s.yaw) * 0.85);
      var f = P.host.interior.floorAt(localPos.x, localPos.y + 1.2, localPos.z, 2.0);
      localPos.y = (f === null ? s.pos.y : f);
      localVel.set(0, 0, 0);
      P.yaw = s.yaw + Math.PI;
      P.pitch = 0;
      P.seat = null;
      P.controlling = false;
      P.state = 'interior';
    };

    P.bailOut = function () {
      // jump clear of whatever we are in
      var world = new THREE.Vector3();
      if (P.state === 'seated' && P.seat) {
        world.copy(P.seat.pos);
      } else {
        world.copy(localPos);
      }
      P.host.root.localToWorld(world);
      var v = new THREE.Vector3();
      hostVelocity(v);
      // push out to the side so we clear the fuselage
      tmp2.set(1, 0, 0).applyQuaternion(P.host.root.quaternion).multiplyScalar(4.5);
      world.add(tmp2);
      world.y -= 1.5;

      P.state = 'skydive';
      P.pos.copy(world);
      P.vel.copy(v).multiplyScalar(0.85);
      P.vel.y -= 2;
      P.freefallTime = 0;
      P.chuteOpen = false;
      P.chute.visible = false;
      P.host = null; P.vehicle = null; P.seat = null; P.controlling = false;
      P.thirdPerson = true;
      P.avatar.visible = true;
      BNW.Game.toast('Free fall — press SPACE to open the parachute');
    };

    P.deployChute = function () {
      if (P.state !== 'skydive' || P.freefallTime < 0.6) return;
      P.state = 'parachute';
      P.chuteOpen = true;
      P.chute.visible = true;
      P.vel.multiplyScalar(0.28);
      BNW.Game.toast('Canopy open — W/S glide, A/D steer, aim for a flat landing');
    };

    /* ---------- per-state updates ---------- */
    function updateFoot(dt) {
      applyLook(dt);
      var m = moveInput();

      var ground = W.heightAt(P.pos.x, P.pos.z);
      var inWater = P.pos.y < W.SEA_LEVEL - 0.2 && ground < W.SEA_LEVEL;
      P.swimming = inWater;

      euler.set(0, P.yaw, 0);
      yawQuat.setFromEuler(euler);
      tmp.set(0, 0, -1).applyQuaternion(yawQuat);
      tmp2.set(1, 0, 0).applyQuaternion(yawQuat);

      var speed = inWater ? SWIM : (Input.key('ShiftLeft') || Input.key('ShiftRight') ? RUN : WALK);
      if (P.crouch && !inWater) speed *= 0.45;
      var slope = W.slopeAt(P.pos.x, P.pos.z);
      if (slope > 1.1 && !inWater) speed *= Math.max(0.25, 1 - (slope - 1.1) * 0.8);

      var wish = tmp.clone().multiplyScalar(m.f).addScaledVector(tmp2, m.s);
      if (wish.lengthSq() > 0.0001) wish.normalize();

      if (inWater) {
        // swimming: buoyancy plus free movement, dive with C, surface with space
        var target = wish.multiplyScalar(speed);
        if (Input.key('Space')) target.y += 3.0;
        if (Input.key('KeyC')) target.y -= 3.0;
        P.vel.lerp(target, Math.min(1, dt * 3.2));
        var surf = W.SEA_LEVEL + W.waveHeight(P.pos.x, P.pos.z, BNW.Game.elapsed) - 1.25;
        if (P.pos.y < surf && !Input.key('KeyC')) P.vel.y += Math.min(6, (surf - P.pos.y) * 4) * dt;
        P.vel.y -= 2.0 * dt;
        P.grounded = false;
      } else {
        var accel = P.grounded ? 14 : 14 * AIR_CTRL;
        var desired = wish.multiplyScalar(speed);
        P.vel.x += (desired.x - P.vel.x) * Math.min(1, accel * dt);
        P.vel.z += (desired.z - P.vel.z) * Math.min(1, accel * dt);
        P.vel.y -= GRAV * dt;
        if (P.grounded && Input.pressed('Space')) {
          P.vel.y = JUMP;
          P.grounded = false;
        }
      }

      P.pos.addScaledVector(P.vel, dt);

      // world bounds
      var lim = W.HALF - 12;
      P.pos.x = THREE.MathUtils.clamp(P.pos.x, -lim, lim);
      P.pos.z = THREE.MathUtils.clamp(P.pos.z, -lim, lim);

      // building collision
      var cols = BNW.Props.colliders;
      for (var i = 0; i < cols.length; i++) {
        var c = cols[i];
        if (P.pos.x < c.min.x - RADIUS || P.pos.x > c.max.x + RADIUS) continue;
        if (P.pos.z < c.min.z - RADIUS || P.pos.z > c.max.z + RADIUS) continue;
        if (P.pos.y > c.max.y || P.pos.y + height() < c.min.y) continue;
        var dxl = P.pos.x - (c.min.x - RADIUS), dxr = (c.max.x + RADIUS) - P.pos.x;
        var dzl = P.pos.z - (c.min.z - RADIUS), dzr = (c.max.z + RADIUS) - P.pos.z;
        var mn = Math.min(dxl, dxr, dzl, dzr);
        if (mn === dxl) P.pos.x = c.min.x - RADIUS;
        else if (mn === dxr) P.pos.x = c.max.x + RADIUS;
        else if (mn === dzl) P.pos.z = c.min.z - RADIUS;
        else P.pos.z = c.max.z + RADIUS;
      }

      ground = W.heightAt(P.pos.x, P.pos.z);
      if (P.pos.y <= ground) {
        var fell = -P.vel.y;
        P.pos.y = ground;
        P.vel.y = 0;
        if (!P.grounded && fell > 16) BNW.Game.flash();
        P.grounded = true;
        P.lastGroundPos.copy(P.pos);
      } else if (P.pos.y > ground + 0.05) {
        P.grounded = false;
      }

      P.crouch = Input.key('KeyC') && !inWater;

      // head bob
      var hs = Math.sqrt(P.vel.x * P.vel.x + P.vel.z * P.vel.z);
      P.bob += dt * hs * 1.9;
      var bobY = P.grounded ? Math.sin(P.bob) * Math.min(0.055, hs * 0.007) : 0;

      euler.set(P.pitch, P.yaw, 0);
      camQuat.setFromEuler(euler);
      placeCamera(P.pos.x, P.pos.y + eye() + bobY, P.pos.z, camQuat);
      P.avatar.position.set(P.pos.x, P.pos.y, P.pos.z);
      P.avatar.rotation.set(0, P.yaw, 0);
      P.avatar.visible = P.thirdPerson;
      P.lamp.intensity = 0;
    }

    function updateInterior(dt) {
      applyLook(dt);
      var I = P.host.interior;
      var m = moveInput();

      euler.set(0, P.yaw, 0);
      yawQuat.setFromEuler(euler);
      tmp.set(0, 0, -1).applyQuaternion(yawQuat);
      tmp2.set(1, 0, 0).applyQuaternion(yawQuat);

      var speed = (Input.key('ShiftLeft') ? 3.4 : 2.1) * (P.crouch ? 0.5 : 1);
      var wish = tmp.clone().multiplyScalar(m.f).addScaledVector(tmp2, m.s);
      if (wish.lengthSq() > 0.0001) wish.normalize();
      var desired = wish.multiplyScalar(speed);

      var onFloor = false;
      var floorY = I.floorAt(localPos.x, localPos.y + 0.5, localPos.z, 0.55);

      localVel.x += (desired.x - localVel.x) * Math.min(1, dt * 16);
      localVel.z += (desired.z - localVel.z) * Math.min(1, dt * 16);
      localVel.y -= GRAV * dt;

      if (floorY !== null && localPos.y <= floorY + 0.06 && localVel.y <= 0.01) {
        onFloor = true;
        localPos.y = floorY;
        localVel.y = 0;
        if (Input.pressed('Space')) { localVel.y = 5.4; onFloor = false; }
      }

      var prevX = localPos.x, prevZ = localPos.z;
      localPos.addScaledVector(localVel, dt);

      // step up small ledges (stairs)
      var stepY = I.floorAt(localPos.x, localPos.y + 0.55, localPos.z, 0.6);
      if (onFloor && stepY !== null && stepY > localPos.y && stepY - localPos.y < 0.42) {
        localPos.y = stepY;
      }

      I.resolve(localPos, RADIUS * 0.8, height());

      // landed after the move?
      var f2 = I.floorAt(localPos.x, localPos.y + 0.3, localPos.z, 0.45);
      if (f2 !== null && localPos.y < f2) { localPos.y = f2; localVel.y = 0; onFloor = true; }

      P.crouch = Input.key('KeyC');

      // gangway between train cars
      var portal = I.portalAt(localPos.x, localPos.y, localPos.z, localVel.z);
      if (portal) {
        var next = portal.target();
        if (next && next !== P.host) {
          var wp = localPos.clone();
          P.host.root.localToWorld(wp);
          next.root.worldToLocal(wp);
          P.host = next;
          localPos.copy(wp);
          var nf = next.interior.floorAt(localPos.x, localPos.y + 0.8, localPos.z, 1.4);
          if (nf !== null) localPos.y = Math.max(localPos.y, nf);
        }
      }

      // walked off the edge — hand back to the world
      if (localPos.y < -6 || (!I.onFloorPlan(localPos.x, localPos.z) && localPos.y < -2.5)) {
        var wpos = localPos.clone();
        P.host.root.localToWorld(wpos);
        var hv = hostVelocity(new THREE.Vector3());
        hv.addScaledVector(localVel, 1);
        P.leaveToWorld(wpos, hv);
        BNW.Game.toast('You stepped off ' + (P.vehicle ? P.vehicle.name : 'the vehicle'));
        return;
      }

      // camera: host orientation composed with the player's own look
      euler.set(P.pitch, P.yaw, 0);
      camQuat.setFromEuler(euler);
      camQuat.premultiply(P.host.root.quaternion);
      var eyeH = Math.min(eye(), I.eyeCap === undefined ? 99 : I.eyeCap);
      var wp2 = tmp.set(localPos.x, localPos.y + eyeH, localPos.z);
      P.host.root.localToWorld(wp2);
      placeCamera(wp2.x, wp2.y, wp2.z, camQuat);

      P.lamp.position.copy(wp2);
      P.lamp.intensity = 0.5;
      P.avatar.visible = false;
    }

    function updateSeated(dt) {
      var s = P.seat;
      var I = P.host.interior;
      var v = P.vehicle;

      if (P.controlling && v && v.type !== 'train') {
        // mouse flies / drives the vehicle: the look is locked forward
        P.yaw += (0 - P.yaw) * Math.min(1, dt * 6);
        P.pitch += (0 - P.pitch) * Math.min(1, dt * 6);
      } else {
        applyLook(dt);
        var lim = 2.5;
        P.yaw = THREE.MathUtils.clamp(P.yaw, -lim, lim);
      }

      // seat.yaw is the direction the seat faces (0 = towards the vehicle's
      // nose), while a camera looks down its own -Z, hence the half turn.
      euler.set(P.pitch, s.yaw + P.yaw + Math.PI, 0);
      camQuat.setFromEuler(euler);
      camQuat.premultiply(P.host.root.quaternion);

      var eyeH = s.lie ? 0.32 : (s.eye || 1.16);
      var wp = tmp.set(s.pos.x, s.pos.y + eyeH, s.pos.z);
      // sit slightly back into the seat
      tmp2.set(0, 0, -0.1).applyAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw);
      wp.add(tmp2);
      P.host.root.localToWorld(wp);

      if (P.thirdPerson && v && v.type !== 'train') {
        chaseCamera(v, dt);
      } else {
        placeCamera(wp.x, wp.y, wp.z, camQuat);
      }
      P.lamp.position.copy(wp);
      P.lamp.intensity = 0.42;
      P.avatar.visible = false;
    }

    var chasePos = new THREE.Vector3(), chaseLook = new THREE.Vector3();
    function chaseCamera(v, dt) {
      var back = { jet: 46, heli: 22, yacht: 78, car: 9.5, train: 40 }[v.type] || 20;
      var up = { jet: 12, heli: 7, yacht: 26, car: 3.4, train: 12 }[v.type] || 8;
      var off = tmp.set(0, up, -back).applyQuaternion(v.root.quaternion).add(v.root.position);
      chasePos.lerp(off, Math.min(1, dt * 4.5));
      if (chasePos.lengthSq() < 1) chasePos.copy(off);
      var gh = W.heightAt(chasePos.x, chasePos.z) + 2.5;
      if (chasePos.y < gh) chasePos.y = gh;
      chaseLook.copy(v.root.position);
      camera.position.copy(chasePos);
      camera.lookAt(chaseLook);
    }

    function updateFall(dt) {
      applyLook(dt);
      var ground = W.heightAt(P.pos.x, P.pos.z);
      var m = moveInput();
      euler.set(0, P.yaw, 0);
      yawQuat.setFromEuler(euler);
      tmp.set(0, 0, -1).applyQuaternion(yawQuat);
      tmp2.set(1, 0, 0).applyQuaternion(yawQuat);

      if (P.state === 'skydive') {
        P.freefallTime += dt;
        // body drag: terminal velocity around 55 m/s belly-to-earth
        var v = P.vel.length();
        P.vel.y -= 9.81 * dt;
        var drag = v * v * 0.00042;
        if (v > 0.001) P.vel.addScaledVector(P.vel, -drag / v * dt * 9);
        // tracking
        P.vel.addScaledVector(tmp, m.f * 26 * dt);
        P.vel.addScaledVector(tmp2, m.s * 20 * dt);
        if (Input.pressed('Space')) P.deployChute();
        P.avatar.rotation.set(-1.15, P.yaw, 0);
      } else {
        // under canopy
        var fwdSpeed = 6.5 + (m.f > 0 ? 5.5 : 0) - (m.f < 0 ? 3.5 : 0);
        P.yaw -= m.s * dt * 0.9;
        euler.set(0, P.yaw, 0); yawQuat.setFromEuler(euler);
        tmp.set(0, 0, -1).applyQuaternion(yawQuat);
        var target = tmp.clone().multiplyScalar(fwdSpeed);
        target.y = -(m.f < 0 ? 2.4 : 5.0);
        P.vel.lerp(target, Math.min(1, dt * 1.7));
        P.chute.position.set(P.pos.x, P.pos.y, P.pos.z);
        P.chute.rotation.set(0, P.yaw, -m.s * 0.22);
        P.avatar.rotation.set(0.12, P.yaw, 0);
      }

      P.pos.addScaledVector(P.vel, dt);
      P.pos.x = THREE.MathUtils.clamp(P.pos.x, -W.HALF + 12, W.HALF - 12);
      P.pos.z = THREE.MathUtils.clamp(P.pos.z, -W.HALF + 12, W.HALF - 12);

      ground = W.heightAt(P.pos.x, P.pos.z);
      var water = ground < W.SEA_LEVEL;
      var landY = water ? W.SEA_LEVEL - 1.2 : ground;
      if (P.pos.y <= landY) {
        P.pos.y = landY;
        var hard = !P.chuteOpen;
        P.chute.visible = false;
        P.chuteOpen = false;
        P.state = 'foot';
        P.vel.set(0, 0, 0);
        P.thirdPerson = false;
        P.avatar.visible = false;
        if (hard) { BNW.Game.flash(); BNW.Game.toast('That was a hard landing. Try the parachute next time.'); }
        else BNW.Game.toast(water ? 'Splashdown — you are in the water' : 'Clean landing.');
        return;
      }

      P.avatar.position.set(P.pos.x, P.pos.y, P.pos.z);
      P.avatar.visible = true;

      if (P.thirdPerson) {
        var off = tmp.set(Math.sin(P.yaw) * 9, 4.2, Math.cos(P.yaw) * 9).add(P.pos);
        chasePos.lerp(off, Math.min(1, dt * 3.4));
        camera.position.copy(chasePos);
        camera.lookAt(P.pos.x, P.pos.y + 1.2, P.pos.z);
      } else {
        euler.set(P.pitch, P.yaw, 0);
        camQuat.setFromEuler(euler);
        placeCamera(P.pos.x, P.pos.y + EYE, P.pos.z, camQuat);
      }
      P.lamp.intensity = 0;
    }

    function placeCamera(x, y, z, q) {
      camera.position.set(x, y, z);
      camera.quaternion.copy(q);
    }

    /* ---------- public update ---------- */
    P.update = function (dt) {
      if (P.state === 'foot') updateFoot(dt);
      else if (P.state === 'interior') updateInterior(dt);
      else if (P.state === 'seated') updateSeated(dt);
      else updateFall(dt);

      // walk cycle for the avatar
      var limbs = P.avatar.userData.limbs;
      if (P.avatar.visible && limbs) {
        var sp = Math.sqrt(P.vel.x * P.vel.x + P.vel.z * P.vel.z);
        var t = BNW.Game.elapsed * 6;
        var a = Math.sin(t) * Math.min(0.9, sp * 0.12);
        limbs.legL.rotation.x = a; limbs.legR.rotation.x = -a;
        limbs.armL.rotation.x = -a; limbs.armR.rotation.x = a;
        if (P.state === 'skydive' || P.state === 'parachute') {
          limbs.armL.rotation.z = 0.9; limbs.armR.rotation.z = -0.9;
          limbs.legL.rotation.x = 0.4; limbs.legR.rotation.x = 0.4;
        } else {
          limbs.armL.rotation.z = 0; limbs.armR.rotation.z = 0;
        }
      }
    };

    P.worldPosition = function (out) {
      out = out || new THREE.Vector3();
      if (P.state === 'interior') {
        out.copy(localPos); P.host.root.localToWorld(out);
      } else if (P.state === 'seated') {
        out.copy(P.seat.pos); P.host.root.localToWorld(out);
      } else out.copy(P.pos);
      return out;
    };

    P.speedKmh = function () {
      if (P.state === 'seated' || P.state === 'interior') {
        var v = P.vehicle;
        if (!v) return 0;
        if (v.type === 'train') return v.speed * 3.6;
        if (v.velocity) return v.velocity.length() * 3.6;
        return Math.abs(v.speed || 0) * 3.6;
      }
      return P.vel.length() * 3.6;
    };

    P.setLocal = function (v) { localPos.copy(v); localVel.set(0, 0, 0); };

    return P;
  }

  BNW.Player = { create: create, Input: Input, bindInput: bindInput, EYE: EYE, HEIGHT: HEIGHT };
  BNW.Input = Input;
})(window);
