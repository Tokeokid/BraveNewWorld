/* ============================================================================
 *  Brave New World — bootstrap, world assembly and the game loop
 * ==========================================================================*/
(function (global) {
  'use strict';

  var BNW = global.BNW = global.BNW || {};
  var W = BNW.World;

  var renderer, scene, camera, clock;
  var player, train, vehicles = [], jet, heli, yacht, gt, suv;
  var running = false, elapsed = 0;
  var trainReturn = null;
  var playerWorldPos = new THREE.Vector3();
  var tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();

  var Game = BNW.Game = {
    elapsed: 0,
    playerWorldPos: playerWorldPos,
    playerHeading: 0,
    toast: function (t, s) { BNW.HUD.toast(t, s); },
    flash: function () { BNW.HUD.flash(); },
    bailOut: function () { if (player) player.bailOut(); },
    mapMarkers: mapMarkers
  };

  /* ------------------------------------------------------------------ *
   *  Loading
   * ------------------------------------------------------------------ */
  var loadBar = document.querySelector('#loadBar i');
  var loadTxt = document.getElementById('loadTxt');
  var stageBase = 0, stageSpan = 1;

  function setStage(label, base, span) {
    stageBase = base; stageSpan = span;
    loadTxt.textContent = label;
    loadBar.style.width = (base * 100).toFixed(0) + '%';
  }
  function progress(t) {
    loadBar.style.width = ((stageBase + t * stageSpan) * 100).toFixed(1) + '%';
  }

  function boot() {
    renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 1.6));
    renderer.setSize(global.innerWidth, global.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    document.getElementById('app').appendChild(renderer.domElement);

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9dc4ea);
    scene.fog = new THREE.Fog(0x9dc4ea, 900, 5200);

    camera = new THREE.PerspectiveCamera(72, global.innerWidth / global.innerHeight, 0.08, 20000);
    scene.add(camera);

    clock = new THREE.Clock();
    BNW.HUD.init();
    BNW.Player.bindInput(renderer.domElement);

    global.addEventListener('resize', function () {
      camera.aspect = global.innerWidth / global.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(global.innerWidth, global.innerHeight);
    });

    setStage('Raising the sky…', 0, 0.02);
    W.buildSky(scene);
    W.buildOcean(scene);
    W.buildLights(scene);
    W.setTimeOfDay(0.36, scene);

    setStage('Surveying the railway…', 0.02, 0.04);
    BNW.Railway.prepare();

    setStage('Sculpting the continent…', 0.06, 0.38);
    W.buildTerrain(scene, progress, function () {
      setStage('Planting forests and building cities…', 0.44, 0.22);
      setTimeout(function () {
        BNW.Props.build(scene);
        progress(1);

        setStage('Laying the transcontinental railway…', 0.66, 0.12);
        setTimeout(function () {
          BNW.Railway.build(scene);
          progress(1);

          setStage('Rolling out the fleet…', 0.78, 0.1);
          setTimeout(function () {
            buildFleet();
            progress(1);

            setStage('Surveying the map…', 0.88, 0.12);
            BNW.HUD.buildMapImage(progress, function () {
              loadTxt.textContent = 'Ready.';
              loadBar.style.width = '100%';
              document.getElementById('loading').classList.add('hidden');
              document.getElementById('menu').classList.remove('hidden');
              animate();
            });
          }, 30);
        }, 30);
      }, 30);
    });
  }

  /* ------------------------------------------------------------------ *
   *  Fleet + player
   * ------------------------------------------------------------------ */
  function buildFleet() {
    var air = W.PLACES.airfield, city = W.PLACES.city;

    jet = BNW.Jet.create(scene, air.x - 620, air.z, Math.PI / 2);
    heli = BNW.Helicopter.create(scene, air.x - 60, air.z + 120, 0.6);
    suv = BNW.Car.create(scene, 'suv', air.x - 40, air.z + 180, Math.PI);
    gt = BNW.Car.create(scene, 'gt', city.x + 40, city.z + 60, 0);
    yacht = BNW.Yacht.create(scene, city.x - 780, city.z - 40, Math.PI / 2);
    train = BNW.Train.create(scene);

    vehicles = [jet, heli, yacht, gt, suv];

    player = BNW.Player.create(scene, camera);
    // start on the runway a few paces from the jet's airstair
    var sx = air.x - 609, sz = air.z - 3;
    player.pos.set(sx, W.heightAt(sx, sz), sz);
    player.yaw = Math.PI / 2;

    freezeStatics(train.root);
    freezeStatics(BNW.Railway.getGroup());
    freezeStatics(BNW.Props.getGroup());
  }

  /** static child transforms never change — stop three re-composing them */
  function freezeStatics(root) {
    if (!root) return;
    root.traverse(function (o) {
      if (o !== root && o.children.length === 0) {
        o.updateMatrix();
        o.matrixAutoUpdate = false;
      }
    });
  }

  function mapMarkers() {
    var m = [];
    if (!train) return m;
    m.push({ x: train.cars[0].root.position.x, z: train.cars[0].root.position.z, color: '#ffd479', r: 3.5 });
    var cols = { jet: '#ffffff', heli: '#8fd8ff', yacht: '#7fe3b0', car: '#ff9b6b' };
    vehicles.forEach(function (v) {
      m.push({ x: v.root.position.x, z: v.root.position.z, color: cols[v.type] || '#fff', r: 2.6 });
    });
    return m;
  }

  /* ------------------------------------------------------------------ *
   *  Interaction
   * ------------------------------------------------------------------ */
  function nearestBoardable() {
    var best = null, bd = Infinity;
    for (var i = 0; i < vehicles.length; i++) {
      var v = vehicles[i];
      tmpV.copy(v.boardPoint).applyMatrix4(v.root.matrixWorld);
      var d = tmpV.distanceTo(player.pos);
      var limit = v.type === 'yacht' ? 9 : (v.type === 'car' ? 4.5 : 7);
      if (d < limit && d < bd) { bd = d; best = v; }
    }
    return best;
  }

  function nearestTrainCar() {
    if (train.speed > 2.2) return null;
    var best = null, bd = 9;
    for (var i = 0; i < train.cars.length; i++) {
      var c = train.cars[i];
      var d = c.root.position.distanceTo(player.pos);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  function boardLocalFor(car) {
    if (car.key === 'loco') return new THREE.Vector3(0, 0, 4.5);
    if (car.key === 'obs') return new THREE.Vector3(0, 0, 4.0);
    return new THREE.Vector3(0, 0, 0);
  }

  function exitVehicleToGround() {
    var v = player.vehicle;
    var host = player.host;
    if (!v) return;
    var moving = false;
    if (v.type === 'train') moving = v.speed > 2.2;
    else if (v.type === 'jet' || v.type === 'heli') moving = !v.onGround || v.speed() > 3;
    else if (v.type === 'yacht') moving = false;
    else if (v.type === 'car') moving = Math.abs(v.speed) > 3;

    if (moving) {
      if (v.type === 'jet' || v.type === 'heli') {
        BNW.HUD.toast('You are airborne — press <b>J</b> to jump with a parachute');
      } else {
        BNW.HUD.toast('Slow down first');
      }
      return;
    }

    // step out beside the vehicle
    var out = new THREE.Vector3();
    if (v.type === 'train') {
      out.set(2.6, 0, 0).applyQuaternion(host.root.quaternion).add(host.root.position);
    } else if (v.boardPoint) {
      out.copy(v.boardPoint).applyMatrix4(v.root.matrixWorld);
      tmpV2.copy(out).sub(v.root.position).setY(0);
      if (tmpV2.lengthSq() > 0.001) out.addScaledVector(tmpV2.normalize(), 1.6);
    } else {
      out.copy(v.root.position);
    }
    var g = W.heightAt(out.x, out.z);
    if (v.type === 'yacht' && g < W.SEA_LEVEL) {
      // stepping off the yacht means stepping into the sea
      out.y = W.SEA_LEVEL - 1.0;
    } else {
      out.y = Math.max(g, W.SEA_LEVEL - 1.0);
    }
    player.leaveToWorld(out, null);
    BNW.HUD.setInstruments(null);
  }

  function teleportToTrain() {
    if (player.vehicle === train) {
      // ...and back again
      var back = trainReturn || W.PLACES.city;
      var y = W.heightAt(back.x, back.z);
      player.leaveToWorld(new THREE.Vector3(back.x, Math.max(y, W.SEA_LEVEL + 0.2), back.z), null);
      BNW.HUD.toast('Returned to ' + (trainReturn ? 'where you left off' : 'Port Aurelia'));
      BNW.HUD.setInstruments(null);
      return;
    }
    if (player.state === 'foot') trainReturn = player.pos.clone();
    var car = train.cars[1];
    player.enterHost(train, car, new THREE.Vector3(0, 0, 0));
    player.yaw = 0; player.pitch = 0;
    BNW.HUD.toast('Aboard the <b>Aurelian Continental</b> — walk the cars, press <b>T</b> to return');
  }

  function handleInteraction(dt) {
    var I = BNW.Input;
    var prompt = null;

    if (I.pressed('KeyH')) BNW.HUD.toggleHelp();
    if (I.pressed('KeyM')) BNW.HUD.cycleZoom();
    if (I.pressed('KeyN')) {
      W.setTimeOfDay(W.getTimeOfDay() + 0.125, scene);
      BNW.HUD.toast('Time of day advanced');
    }
    if (I.pressed('KeyT')) teleportToTrain();
    if (I.pressed('KeyV')) {
      player.thirdPerson = !player.thirdPerson;
      BNW.HUD.toast(player.thirdPerson ? 'Third-person view' : 'First-person view');
    }

    /* ---- on foot ---- */
    if (player.state === 'foot') {
      var v = nearestBoardable();
      var tc = !v ? nearestTrainCar() : null;
      if (v) {
        prompt = '<kbd>E</kbd> board the <b>' + v.name + '</b><span style="color:#9fb0c3"> — ' + v.subtitle + '</span>';
        if (I.pressed('KeyE')) {
          if (v.type === 'car') {
            player.enterHost(v, v, v.interior.seats[0].pos.clone());
            player.sit(v.interior.seats[0]);
            player.controlling = true;
            BNW.HUD.toast('<b>W/S</b> drive, <b>A/D</b> steer, <b>Q</b> get out');
          } else {
            player.enterHost(v, v, v.enterLocal.clone());
            BNW.HUD.toast('Aboard the ' + v.name + ' — walk to a seat and press <b>E</b>');
          }
        }
      } else if (tc) {
        prompt = '<kbd>E</kbd> board the <b>Aurelian Continental</b><span style="color:#9fb0c3"> — ' + tc.title + '</span>';
        if (I.pressed('KeyE')) {
          player.enterHost(train, tc, boardLocalFor(tc));
          BNW.HUD.toast('Aboard the ' + tc.title);
        }
      } else if (player.swimming) {
        prompt = null;
      }
      BNW.HUD.setInstruments(null);
    }

    /* ---- walking inside a vehicle ---- */
    else if (player.state === 'interior') {
      var In = player.host.interior;
      var lp = player.localPos;
      var seat = In.nearestSeat(lp.x, lp.y, lp.z, 1.25);
      var trig = In.triggerAt(lp.x, lp.y, lp.z);

      if (trig) {
        prompt = '<kbd>E</kbd> ' + trig.label +
          (player.vehicle.type === 'jet' && !player.vehicle.onGround ?
            ' <span style="color:#ffd479">— you are airborne, this is a jump</span>' : '');
        if (I.pressed('KeyE')) trig.action(player);
      } else if (seat) {
        prompt = '<kbd>E</kbd> ' + seat.label + (seat.pilot ? ' <span style="color:#9fb0c3">— then <kbd>F</kbd> for the controls</span>' : '');
        if (I.pressed('KeyE')) {
          player.sit(seat);
          if (seat.pilot) BNW.HUD.toast('<b>F</b> to take the controls · <b>E</b> to get up');
        }
      }

      if (I.pressed('KeyQ')) exitVehicleToGround();
      if (I.pressed('KeyJ')) tryBail();

      // bailing out mid-frame clears the vehicle, so re-check before reading it
      if (player.vehicle) {
        BNW.HUD.setInstruments(player.vehicle.name.toUpperCase(),
          player.vehicle.hudRows ? player.vehicle.hudRows() : null);
      }
    }

    /* ---- seated ---- */
    else if (player.state === 'seated') {
      var s = player.seat;
      if (s.pilot && player.vehicle.type !== 'train') {
        prompt = player.controlling
          ? '<kbd>F</kbd> release the controls &nbsp; <kbd>E</kbd> get up'
          : '<kbd>F</kbd> take the controls &nbsp; <kbd>E</kbd> get up';
        if (I.pressed('KeyF')) {
          player.controlling = !player.controlling;
          if (!player.controlling && player.vehicle.type === 'jet' && !player.vehicle.onGround) {
            player.vehicle.autopilot = true;
            BNW.HUD.toast('Controls released — autopilot engaged');
          }
        }
      } else if (player.vehicle.type === 'car') {
        prompt = '<kbd>Q</kbd> get out of the ' + player.vehicle.name;
      } else {
        prompt = '<kbd>E</kbd> get up';
      }
      if (I.pressed('KeyE')) {
        // a car has no cabin to stand up in — E gets you out
        if (player.vehicle.type === 'car') exitVehicleToGround();
        else player.stand();
      }
      if (I.pressed('KeyQ')) exitVehicleToGround();
      if (I.pressed('KeyJ')) tryBail();
      // bailing out mid-frame clears the vehicle, so re-check before reading it
      if (player.vehicle) {
        BNW.HUD.setInstruments(player.vehicle.name.toUpperCase(),
          player.vehicle.hudRows ? player.vehicle.hudRows() : null);
      }
    }

    /* ---- in the air ---- */
    else {
      BNW.HUD.setInstruments('SKYDIVE', [
        ['ALTITUDE', Math.round(player.pos.y - W.heightAt(player.pos.x, player.pos.z)) + ' m AGL'],
        ['VERTICAL', player.vel.y.toFixed(1) + ' m/s'],
        ['CANOPY', player.chuteOpen ? 'OPEN' : 'STOWED'],
        ['GROUND SPD', Math.round(Math.sqrt(player.vel.x * player.vel.x + player.vel.z * player.vel.z) * 3.6) + ' km/h']
      ]);
      prompt = player.chuteOpen
        ? '<kbd>W/S</kbd> glide &nbsp; <kbd>A/D</kbd> steer'
        : '<kbd>space</kbd> open the parachute';
    }

    BNW.HUD.setPrompt(prompt);
    updateHelp();
  }

  function tryBail() {
    var v = player.vehicle;
    if (!v) return;
    if (v.type === 'jet' || v.type === 'heli') {
      if (v.onGround) { BNW.HUD.toast('You are on the ground — press <b>Q</b> to step out'); return; }
      if (v.type === 'jet') v.doorOpen = true;
      player.bailOut();
    } else {
      BNW.HUD.toast('Nothing to jump from here');
    }
  }

  var lastHelpKey = '';
  function updateHelp() {
    var key, lines;
    if (player.state === 'seated' && player.controlling && player.vehicle.controlsHelp) {
      key = 'ctl-' + player.vehicle.type;
      lines = player.vehicle.controlsHelp;
    } else if (player.state === 'seated') {
      key = 'seat';
      lines = ['<b>E</b> get up &nbsp; <b>F</b> take the controls',
        '<b>Q</b> leave the vehicle &nbsp; <b>V</b> camera',
        '<b>J</b> jump with a parachute (airborne)'];
    } else if (player.state === 'interior') {
      key = 'inside';
      lines = ['<b>W A S D</b> walk &nbsp; <b>⇧</b> hurry &nbsp; <b>space</b> hop',
        '<b>E</b> sit / use &nbsp; <b>Q</b> step outside',
        '<b>J</b> jump with a parachute (airborne)',
        '<b>T</b> teleport to the train / back'];
    } else if (player.state === 'skydive' || player.state === 'parachute') {
      key = 'sky';
      lines = ['<b>space</b> open the canopy',
        '<b>W/S</b> glide &nbsp; <b>A/D</b> steer',
        '<b>V</b> camera'];
    } else {
      key = 'foot';
      lines = ['<b>W A S D</b> move &nbsp; <b>⇧</b> sprint &nbsp; <b>C</b> crouch',
        '<b>space</b> jump / swim up',
        '<b>E</b> board a vehicle &nbsp; <b>T</b> teleport to the train',
        '<b>M</b> map zoom &nbsp; <b>N</b> time &nbsp; <b>V</b> camera'];
    }
    if (key !== lastHelpKey) { lastHelpKey = key; BNW.HUD.setHelp(lines); }
  }

  /* ------------------------------------------------------------------ *
   *  Small dev API — handy from the console: BNW.goto('oasis'), BNW.give('jet')
   * ------------------------------------------------------------------ */
  BNW.goto = function (place) {
    var p = W.PLACES[place];
    if (!p) { console.log('places:', Object.keys(W.PLACES).join(', ')); return; }
    player.leaveToWorld(new THREE.Vector3(p.x, W.heightAt(p.x, p.z) + 1, p.z), null);
  };
  BNW.give = function (type) {
    var v = { jet: jet, heli: heli, yacht: yacht, gt: gt, suv: suv }[type];
    if (!v) return;
    tmpV.copy(v.boardPoint).applyMatrix4(v.root.matrixWorld);
    player.leaveToWorld(tmpV.clone(), null);
  };
  BNW.sitIn = function (id) {
    if (!player.host) return;
    var seats = player.host.interior.seats;
    for (var i = 0; i < seats.length; i++) if (seats[i].id === id) { player.sit(seats[i]); return; }
  };
  BNW.__debugTeleport = BNW.give;
  BNW.__debugSit = BNW.sitIn;
  Object.defineProperty(BNW, '__p', { get: function () { return player; } });
  Object.defineProperty(BNW, '__train', { get: function () { return train; } });
  Object.defineProperty(BNW, '__jet', { get: function () { return jet; } });
  Object.defineProperty(BNW, '__yacht', { get: function () { return yacht; } });
  Object.defineProperty(BNW, '__heli', { get: function () { return heli; } });
  Object.defineProperty(BNW, '__gt', { get: function () { return gt; } });
  Object.defineProperty(BNW, '__renderer', { get: function () { return renderer; } });
  Object.defineProperty(BNW, '__fps', { get: function () { return Math.round(fps); } });

  /* ------------------------------------------------------------------ *
   *  Loop
   * ------------------------------------------------------------------ */
  var fps = 0;
  function animate() {
    requestAnimationFrame(animate);
    var dt = Math.min(clock.getDelta(), 0.05);
    if (!running) { renderer.render(scene, camera); BNW.Input.endFrame(); return; }
    simulate(dt);
    renderer.render(scene, camera);
  }

  /** one step of the world, independent of rendering (also used by tests) */
  function simulate(dt) {
    elapsed += dt;
    Game.elapsed = elapsed;
    fps = fps * 0.92 + (1 / Math.max(dt, 0.0001)) * 0.08;

    // the world keeps turning
    train.update(dt);

    var controllingVehicle = (player.state === 'seated' && player.controlling) ? player.vehicle : null;
    for (var i = 0; i < vehicles.length; i++) {
      var v = vehicles[i];
      v.update(dt, BNW.Input, v === controllingVehicle, elapsed);
    }

    player.update(dt);
    player.worldPosition(playerWorldPos);
    Game.playerWorldPos = playerWorldPos;

    // heading for the compass / map
    tmpV.set(0, 0, -1).applyQuaternion(camera.quaternion);
    Game.playerHeading = Math.atan2(tmpV.x, tmpV.z) + Math.PI;

    handleInteraction(dt);

    W.update(dt, elapsed, camera.position);
    BNW.Props.update(dt, W.isNight);
    BNW.HUD.update(Game, player, dt);
    BNW.HUD.tickToast(dt);

    BNW.Input.endFrame();
  }
  BNW.__sim = simulate;

  /* ------------------------------------------------------------------ *
   *  Start
   * ------------------------------------------------------------------ */
  document.getElementById('startBtn').addEventListener('click', function () {
    document.getElementById('menu').classList.add('hidden');
    running = true;
    clock.getDelta();
    try { renderer.domElement.requestPointerLock(); } catch (e) { /* headless / unsupported */ }
    BNW.HUD.toast('Welcome to Meridian Airfield. The jet is on the runway.', 6);
  });

  document.addEventListener('pointerlockchange', function () {
    if (!running) return;
    if (document.pointerLockElement !== renderer.domElement) {
      document.getElementById('menu').classList.remove('hidden');
      running = false;
    }
  });

  document.getElementById('menu').addEventListener('click', function (e) {
    if (e.target.id === 'startBtn') return;
  });

  boot();
})(window);
