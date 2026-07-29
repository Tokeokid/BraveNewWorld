/* ============================================================================
 *  Brave New World — the world itself
 *  Terrain height field, biomes, regions, ocean, sky and lighting.
 *  Everything is analytic: heightAt(x,z) is the single source of truth used by
 *  the terrain mesh, the player, every vehicle and the railway.
 * ==========================================================================*/
(function (global) {
  'use strict';

  var BNW = global.BNW = global.BNW || {};
  var N = BNW.noise;
  var clamp = N.clamp, smoothstep = N.smoothstep, mix = N.mix;

  var SIZE = 6000;            // world is SIZE x SIZE metres
  var HALF = SIZE / 2;
  var SEG = 512;              // terrain grid resolution
  var SEA_LEVEL = 0;

  /* ---------------------------------------------------------------------
   *  Landmarks — flattened build pads. Terrain is levelled inside `r` and
   *  blends back to natural ground over `blend` metres.
   * ------------------------------------------------------------------ */
  var PADS = [
    { name: 'airfield', x: 700, z: 400, r: 800, blend: 460, h: 44 },
    { name: 'city', x: -1150, z: 1150, r: 500, blend: 440, h: 17 },
    { name: 'oasis', x: 1750, z: -560, r: 190, blend: 260, h: null },
    { name: 'cloudbreak', x: -700, z: -810, r: 150, blend: 280, h: null },
    { name: 'ranch', x: 250, z: 1250, r: 240, blend: 300, h: null }
  ];

  var PLACES = {
    airfield: { x: 700, z: 400, y: 44 },
    city: { x: -1150, z: 1150, y: 17 },
    oasis: { x: 1750, z: -560, y: 0 },
    cloudbreak: { x: -700, z: -810, y: 0 },
    ranch: { x: 250, z: 1250, y: 0 }
  };

  /* ---------------------------------------------------------------------
   *  Region masks
   * ------------------------------------------------------------------ */

  // continent falloff: 1 deep inland, 0 out at sea
  function continentMask(x, z) {
    var dx = x - 150, dz = z + 60;
    var d = Math.sqrt(dx * dx + dz * dz);
    var wobble = N.fbm(x * 0.00042, z * 0.00042, 4) * 620
      + N.fbm(x * 0.00115, z * 0.00115, 3) * 190;
    var edge = 2380 + wobble;
    var m = smoothstep(edge + 340, edge - 520, d);

    // the great western bay, carved back into the land
    var bx = x + 2020, bz = z - 1080;
    var bd = Math.sqrt(bx * bx + bz * bz);
    var bay = smoothstep(1180, 480, bd) * 0.95;
    m *= (1 - bay);

    // a second, smaller southern inlet
    var ix = x - 300, iz = z - 2250;
    var id = Math.sqrt(ix * ix * 1.6 + iz * iz);
    m *= (1 - smoothstep(760, 300, id) * 0.85);

    return clamp(m, 0, 1);
  }

  function mountainMask(x, z) {
    // an arc of high country across the north of the continent
    var band = smoothstep(-780, -1350, z) * smoothstep(-2760, -2280, z);
    var lat = smoothstep(2050, 1450, Math.abs(x - 60));
    var breakup = 0.72 + 0.28 * N.fbm(x * 0.0007, z * 0.0007, 3);
    return clamp(band * lat * breakup, 0, 1);
  }

  function desertMask(x, z) {
    // hot, dry east/south-east
    var m = smoothstep(620, 1500, x) * smoothstep(-1450, -700, z) * smoothstep(1900, 900, z);
    var breakup = 0.75 + 0.35 * N.fbm(x * 0.0009 + 40, z * 0.0009, 3);
    return clamp(m * breakup, 0, 1);
  }

  function forestMask(x, z) {
    var m = smoothstep(300, -700, x) * smoothstep(-500, 350, z) * smoothstep(2400, 1500, z);
    var moisture = 0.5 + 0.5 * N.fbm(x * 0.0012 - 90, z * 0.0012 + 30, 3);
    return clamp(m * (0.45 + 0.85 * moisture), 0, 1);
  }

  /* ---------------------------------------------------------------------
   *  Height field
   * ------------------------------------------------------------------ */
  function baseHeight(x, z) {
    var cm = continentMask(x, z);

    // shelf: deep water far out, shallow near the shore
    var oceanFloor = -30 - 150 * (1 - cm) - 40 * N.fbm(x * 0.0007, z * 0.0007, 3);

    // rolling land
    var roll = N.fbm(x * 0.00052, z * 0.00052, 5) * 0.5 + 0.5;   // 0..1
    var land = 14 + roll * 190;
    land += N.fbm(x * 0.0021, z * 0.0021, 4) * 26;
    land += N.fbm(x * 0.0072, z * 0.0072, 3) * 5.5;

    // mountains
    var mm = mountainMask(x, z);
    if (mm > 0.001) {
      var r = N.ridged(x * 0.00085, z * 0.00085, 6);
      var peaks = Math.pow(r, 1.55) * 1180;
      peaks += N.ridged(x * 0.0035, z * 0.0035, 4) * 95 * r;
      land += peaks * mm;
      land += 130 * mm;
    }

    // desert dunes: long wind-blown ridges plus mesas
    var dm = desertMask(x, z);
    if (dm > 0.001) {
      var ang = 0.55;
      var u = (x * Math.cos(ang) + z * Math.sin(ang));
      var dune = Math.sin(u * 0.0105 + N.fbm(x * 0.0013, z * 0.0013, 3) * 3.6);
      dune = (dune * 0.5 + 0.5);
      dune = Math.pow(dune, 1.6) * 42;
      var mesa = smoothstep(0.63, 0.72, N.fbm(x * 0.0009 + 200, z * 0.0009 - 130, 3) * 0.5 + 0.5) * 120;
      land = mix(land, 26 + dune + mesa, dm * 0.85);
    }

    // forest is gently hilly
    var fm = forestMask(x, z);
    if (fm > 0.001) land = mix(land, land * 0.82 + 30, fm * 0.5);

    // blend land into the sea using the continent mask
    var h = mix(oceanFloor, land, Math.pow(cm, 0.75));

    // beaches: soften the last few metres above water
    var beach = smoothstep(28, 0, h) * smoothstep(-14, 2, h);
    h = mix(h, h * 0.35 + 1.2, beach * 0.75);

    // offshore islands
    h += islandBump(x, z);

    return h;
  }

  var ISLANDS = [
    { x: -2280, z: -520, r: 300, h: 95 },
    { x: -2620, z: 620, r: 210, h: 62 },
    { x: -1720, z: 2150, r: 260, h: 78 },
    { x: -2850, z: -1500, r: 180, h: 120 },
    { x: 2500, z: 1900, r: 240, h: 70 }
  ];

  function islandBump(x, z) {
    var s = 0;
    for (var i = 0; i < ISLANDS.length; i++) {
      var is = ISLANDS[i];
      var dx = x - is.x, dz = z - is.z;
      var d = Math.sqrt(dx * dx + dz * dz);
      var w = is.r * (1 + 0.28 * N.fbm(x * 0.003 + i * 10, z * 0.003, 3));
      if (d < w * 1.35) {
        var t = smoothstep(w, w * 0.12, d);
        s += t * is.h * (0.75 + 0.5 * (N.fbm(x * 0.006, z * 0.006, 3) * 0.5 + 0.5));
      }
    }
    return s;
  }

  // pads are levelled once their reference height is known
  var padsResolved = false;
  function resolvePads() {
    if (padsResolved) return;
    padsResolved = true;
    for (var i = 0; i < PADS.length; i++) {
      var pd = PADS[i];
      if (pd.h === null) pd.h = Math.max(2.5, baseHeight(pd.x, pd.z));
      if (PLACES[pd.name]) PLACES[pd.name].y = pd.h;
    }
  }

  /* ---------------------------------------------------------------------
   *  Earthworks — a corridor of formation levels (the railway) that the
   *  terrain is cut down to or built up onto. Registered before the terrain
   *  mesh is generated so cuttings and embankments are baked into the ground.
   * ------------------------------------------------------------------ */
  var corridors = [];
  var CELL = 64;

  function addCorridor(points, halfWidth, blend, drop) {
    var grid = {};
    var step = 2;                      // index stride: points are ~6 m apart
    var pts = [];
    for (var i = 0; i < points.length; i += step) {
      var p = points[i];
      var e = { x: p.x, z: p.z, y: p.y - (drop || 0) };
      pts.push(e);
      var cx = Math.floor(e.x / CELL), cz = Math.floor(e.z / CELL);
      for (var ox = -1; ox <= 1; ox++) {
        for (var oz = -1; oz <= 1; oz++) {
          var key = (cx + ox) + ',' + (cz + oz);
          (grid[key] || (grid[key] = [])).push(e);
        }
      }
    }
    corridors.push({ grid: grid, hw: halfWidth, blend: blend, reach: halfWidth + blend });
  }

  function applyCorridors(x, z, h) {
    for (var c = 0; c < corridors.length; c++) {
      var co = corridors[c];
      var cell = co.grid[Math.floor(x / CELL) + ',' + Math.floor(z / CELL)];
      if (!cell) continue;
      var bd = Infinity, by = 0;
      for (var i = 0; i < cell.length; i++) {
        var e = cell[i];
        var dx = x - e.x, dz = z - e.z;
        var d2 = dx * dx + dz * dz;
        if (d2 < bd) { bd = d2; by = e.y; }
      }
      if (bd > co.reach * co.reach) continue;
      var d = Math.sqrt(bd);
      // leave the sea alone: viaducts cross open water on piers
      if (h < SEA_LEVEL - 2 && by > SEA_LEVEL + 2) continue;
      h = mix(h, by, smoothstep(co.reach, co.hw, d));
    }
    return h;
  }

  function heightAt(x, z) {
    resolvePads();
    var h = baseHeight(x, z);
    for (var i = 0; i < PADS.length; i++) {
      var pd = PADS[i];
      var dx = x - pd.x, dz = z - pd.z;
      var d = Math.sqrt(dx * dx + dz * dz);
      if (d < pd.r + pd.blend) {
        var t = smoothstep(pd.r + pd.blend, pd.r, d);
        h = mix(h, pd.h, t);
      }
    }
    if (corridors.length) h = applyCorridors(x, z, h);
    return h;
  }

  function groundY(x, z) { return Math.max(heightAt(x, z), SEA_LEVEL - 40); }

  function slopeAt(x, z) {
    var e = 6;
    var hL = heightAt(x - e, z), hR = heightAt(x + e, z);
    var hD = heightAt(x, z - e), hU = heightAt(x, z + e);
    var nx = (hL - hR) / (2 * e), nz = (hD - hU) / (2 * e);
    return Math.sqrt(nx * nx + nz * nz);
  }

  function normalAt(x, z, out) {
    var e = 4;
    var hL = heightAt(x - e, z), hR = heightAt(x + e, z);
    var hD = heightAt(x, z - e), hU = heightAt(x, z + e);
    out = out || new THREE.Vector3();
    out.set(hL - hR, 2 * e, hD - hU).normalize();
    return out;
  }

  /* ---------------------------------------------------------------------
   *  Biomes
   * ------------------------------------------------------------------ */
  var BIOME = {
    OCEAN: 0, BEACH: 1, PLAINS: 2, FOREST: 3, DESERT: 4,
    FOOTHILL: 5, ALPINE: 6, SNOW: 7
  };

  var REGION_NAMES = [
    { id: BIOME.OCEAN, name: 'The Sapphire Expanse', sub: 'Open Ocean' },
    { id: BIOME.BEACH, name: 'The Long Shore', sub: 'Coastline' },
    { id: BIOME.PLAINS, name: 'Goldengrass Plains', sub: 'Open Fields' },
    { id: BIOME.FOREST, name: 'The Verdant Reach', sub: 'Old Forest' },
    { id: BIOME.DESERT, name: 'The Ashen Dunes', sub: 'High Desert' },
    { id: BIOME.FOOTHILL, name: 'Aurelian Foothills', sub: 'Highlands' },
    { id: BIOME.ALPINE, name: 'The Aurelian Range', sub: 'Alpine' },
    { id: BIOME.SNOW, name: 'Cloudbreak Summits', sub: 'Permanent Snow' }
  ];

  function biomeAt(x, z) {
    var h = heightAt(x, z);
    if (h < SEA_LEVEL - 0.4) return BIOME.OCEAN;
    if (h < 5.5) return BIOME.BEACH;
    var mm = mountainMask(x, z);
    var dm = desertMask(x, z);
    var fm = forestMask(x, z);
    if (h > 620) return BIOME.SNOW;
    if (h > 380 && mm > 0.25) return BIOME.ALPINE;
    if (h > 210 && mm > 0.12) return BIOME.FOOTHILL;
    if (dm > 0.45) return BIOME.DESERT;
    if (fm > 0.42) return BIOME.FOREST;
    if (mm > 0.35) return BIOME.FOOTHILL;
    return BIOME.PLAINS;
  }

  function regionInfo(x, z) {
    var b = biomeAt(x, z);
    // named places override the biome label when you are standing in them
    for (var key in PLACES) {
      var pl = PLACES[key];
      var dx = x - pl.x, dz = z - pl.z;
      var d = Math.sqrt(dx * dx + dz * dz);
      if (key === 'airfield' && d < 900) return { name: 'Meridian Airfield', sub: 'Private Aviation Terminal' };
      if (key === 'city' && d < 780) return { name: 'Port Aurelia', sub: 'Harbour City' };
      if (key === 'oasis' && d < 300) return { name: 'Mirage Oasis', sub: 'Desert Waypoint' };
      if (key === 'cloudbreak' && d < 320) return { name: 'Cloudbreak Halt', sub: 'Foot of the Aurelian Range' };
      if (key === 'ranch' && d < 340) return { name: 'Wheatfield Ranch', sub: 'Open Fields' };
    }
    for (var i = 0; i < REGION_NAMES.length; i++) {
      if (REGION_NAMES[i].id === b) return REGION_NAMES[i];
    }
    return REGION_NAMES[2];
  }

  /* ---------------------------------------------------------------------
   *  Terrain colouring
   * ------------------------------------------------------------------ */
  var _c = new THREE.Color();
  var COL = {
    deep: new THREE.Color(0x0e2a3c),
    shallow: new THREE.Color(0x2f7f8c),
    sand: new THREE.Color(0xdcc79a),
    dune: new THREE.Color(0xd7ac6a),
    duneDark: new THREE.Color(0xa87a45),
    grass: new THREE.Color(0x6e9048),
    grassDry: new THREE.Color(0xa8a558),
    forest: new THREE.Color(0x3f6236),
    rock: new THREE.Color(0x6d6a63),
    rockDark: new THREE.Color(0x4b4841),
    snow: new THREE.Color(0xf2f6fb)
  };

  function colorAt(x, z, h, out) {
    out = out || new THREE.Color();
    var slope = slopeAt(x, z);
    var dm = desertMask(x, z);
    var fm = forestMask(x, z);
    var mm = mountainMask(x, z);
    var v = N.fbm(x * 0.02, z * 0.02, 2) * 0.5 + 0.5;   // fine tonal variation

    if (h < SEA_LEVEL) {
      var t = smoothstep(-90, -1, h);
      out.copy(COL.deep).lerp(COL.shallow, t);
      return out;
    }
    if (h < 4.2) {                                     // beach
      out.copy(COL.sand);
      out.offsetHSL(0, 0, (v - 0.5) * 0.06);
      return out;
    }

    // base ground by biome
    if (dm > 0.2) {
      out.copy(COL.duneDark).lerp(COL.dune, v * 0.7 + 0.3);
      out.lerp(COL.grassDry, (1 - dm) * 0.6);
    } else {
      out.copy(COL.grass).lerp(COL.grassDry, clamp(0.35 + (v - 0.5) * 0.9 - fm * 0.5, 0, 1));
      if (fm > 0.2) out.lerp(COL.forest, clamp((fm - 0.2) * 1.5, 0, 1));
    }

    // rock on steep ground and in the high country
    var rocky = clamp(smoothstep(0.42, 0.95, slope) + smoothstep(300, 520, h) * mm, 0, 1);
    if (rocky > 0) {
      _c.copy(COL.rockDark).lerp(COL.rock, v);
      out.lerp(_c, rocky * 0.92);
    }

    // snow line — higher on sunny slopes, lower in the deep range
    var snowLine = 560 - mm * 90;
    var snow = smoothstep(snowLine, snowLine + 130, h) * (1 - smoothstep(0.85, 1.25, slope) * 0.8);
    if (snow > 0) out.lerp(COL.snow, clamp(snow, 0, 1));

    out.offsetHSL(0, 0, (v - 0.5) * 0.05);
    return out;
  }

  /* ---------------------------------------------------------------------
   *  Ocean — Gerstner-ish waves shared by shader and physics
   * ------------------------------------------------------------------ */
  var WAVES = [
    { dx: 1.0, dz: 0.22, len: 61, amp: 0.62, spd: 0.85 },
    { dx: -0.42, dz: 0.88, len: 37, amp: 0.34, spd: 1.15 },
    { dx: 0.72, dz: -0.66, len: 19, amp: 0.17, spd: 1.7 }
  ];

  function waveHeight(x, z, t) {
    var y = 0;
    for (var i = 0; i < WAVES.length; i++) {
      var w = WAVES[i];
      var k = 6.28318 / w.len;
      y += w.amp * Math.sin((x * w.dx + z * w.dz) * k + t * w.spd * 1.6);
    }
    return y;
  }

  function waveNormal(x, z, t, out) {
    var e = 1.2;
    var hL = waveHeight(x - e, z, t), hR = waveHeight(x + e, z, t);
    var hD = waveHeight(x, z - e, t), hU = waveHeight(x, z + e, t);
    out = out || new THREE.Vector3();
    out.set(hL - hR, 2 * e, hD - hU).normalize();
    return out;
  }

  function isWater(x, z) { return heightAt(x, z) < SEA_LEVEL - 0.35; }
  function waterDepth(x, z) { return SEA_LEVEL - heightAt(x, z); }

  /* ---------------------------------------------------------------------
   *  Scene construction
   * ------------------------------------------------------------------ */
  var terrainMesh = null, oceanMesh = null, skyMesh = null;
  var sun, hemi, ambient;
  var oceanUniforms = null, skyUniforms = null;
  var timeOfDay = 0.36;   // 0..1, 0.36 ≈ late morning

  function buildSky(scene) {
    var geo = new THREE.SphereGeometry(9000, 32, 20);
    skyUniforms = {
      uSunDir: { value: new THREE.Vector3(0.4, 0.6, 0.2) },
      uTop: { value: new THREE.Color(0x2a6ec4) },
      uMid: { value: new THREE.Color(0x9dc4ea) },
      uBot: { value: new THREE.Color(0xdfeaf3) },
      uSunCol: { value: new THREE.Color(0xfff2cf) },
      uNight: { value: 0.0 }
    };
    var mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: skyUniforms,
      vertexShader: [
        'varying vec3 vDir;',
        'void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }'
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uSunDir,uTop,uMid,uBot,uSunCol; uniform float uNight; varying vec3 vDir;',
        'float hash(vec3 p){ return fract(sin(dot(p,vec3(12.9898,78.233,45.164)))*43758.5453); }',
        'void main(){',
        '  vec3 d = normalize(vDir);',
        '  float h = clamp(d.y*0.5+0.5,0.0,1.0);',
        '  vec3 col = mix(uBot,uMid,smoothstep(0.45,0.62,h));',
        '  col = mix(col,uTop,smoothstep(0.6,0.95,h));',
        '  float sd = max(dot(d,normalize(uSunDir)),0.0);',
        '  col += uSunCol*pow(sd,8.0)*0.35;',           // glow
        '  col += uSunCol*smoothstep(0.9993,0.9997,sd)*6.0;', // disc
        '  float horiz = pow(1.0-abs(d.y),6.0);',
        '  col = mix(col, mix(col,uSunCol,0.35), horiz*0.45);',
        '  if(uNight>0.01){',
        '    vec3 g = floor(d*260.0);',
        '    float s = step(0.9975, hash(g));',
        '    col += vec3(s)*uNight*smoothstep(0.02,0.3,d.y)*1.3;',
        '  }',
        '  gl_FragColor = vec4(col,1.0);',
        '}'
      ].join('\n')
    });
    skyMesh = new THREE.Mesh(geo, mat);
    skyMesh.frustumCulled = false;
    skyMesh.renderOrder = -1000;
    scene.add(skyMesh);
  }

  function buildOcean(scene) {
    var geo = new THREE.PlaneGeometry(14000, 14000, 220, 220);
    geo.rotateX(-Math.PI / 2);
    oceanUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.4, 0.6, 0.2) },
      uDeep: { value: new THREE.Color(0x0a2740) },
      uShallow: { value: new THREE.Color(0x2d8ba0) },
      uSky: { value: new THREE.Color(0x9dc4ea) },
      uSunCol: { value: new THREE.Color(0xfff2cf) },
      uCam: { value: new THREE.Vector3() }
    };
    var mat = new THREE.ShaderMaterial({
      uniforms: oceanUniforms,
      transparent: true,
      side: THREE.DoubleSide,
      vertexShader: [
        'uniform float uTime; varying vec3 vWorld; varying vec3 vNrm; varying float vFoam;',
        'float wv(vec2 p,vec2 d,float len,float amp,float spd){ float k=6.28318/len; return amp*sin(dot(p,d)*k+uTime*spd*1.6); }',
        'float waves(vec2 p){',
        '  return wv(p,vec2(1.0,0.22),61.0,0.62,0.85)+wv(p,vec2(-0.42,0.88),37.0,0.34,1.15)+wv(p,vec2(0.72,-0.66),19.0,0.17,1.7);',
        '}',
        'void main(){',
        '  vec4 wp = modelMatrix*vec4(position,1.0);',
        '  float h = waves(wp.xz);',
        '  wp.y += h;',
        '  float e=1.2;',
        '  float hL=waves(wp.xz-vec2(e,0.0)), hR=waves(wp.xz+vec2(e,0.0));',
        '  float hD=waves(wp.xz-vec2(0.0,e)), hU=waves(wp.xz+vec2(0.0,e));',
        '  vNrm = normalize(vec3(hL-hR,2.0*e,hD-hU));',
        '  vFoam = smoothstep(0.55,0.95,h);',
        '  vWorld = wp.xyz;',
        '  gl_Position = projectionMatrix*viewMatrix*wp;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uDeep,uShallow,uSky,uSunCol,uSunDir,uCam; varying vec3 vWorld; varying vec3 vNrm; varying float vFoam;',
        'void main(){',
        '  vec3 V = normalize(uCam-vWorld);',
        '  vec3 Nn = normalize(vNrm);',
        '  float fres = pow(1.0-max(dot(Nn,V),0.0),3.0);',
        '  vec3 base = mix(uDeep,uShallow,0.35+0.35*Nn.y);',
        '  vec3 col = mix(base,uSky,clamp(fres*0.9,0.0,0.85));',
        '  vec3 H = normalize(normalize(uSunDir)+V);',
        '  col += uSunCol*pow(max(dot(Nn,H),0.0),180.0)*1.6;',
        '  col += vec3(1.0)*vFoam*0.10;',
        '  float d = length(uCam.xz-vWorld.xz);',
        '  float a = mix(0.92,0.99,clamp(d/900.0,0.0,1.0));',
        '  gl_FragColor = vec4(col,a);',
        '}'
      ].join('\n')
    });
    oceanMesh = new THREE.Mesh(geo, mat);
    oceanMesh.position.y = SEA_LEVEL;
    oceanMesh.renderOrder = 5;
    oceanMesh.frustumCulled = false;
    scene.add(oceanMesh);
  }

  /** Build the terrain in slices so the loading bar can breathe. */
  function buildTerrain(scene, onProgress, onDone) {
    var geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
    geo.rotateX(-Math.PI / 2);
    var pos = geo.attributes.position;
    var count = pos.count;
    var colors = new Float32Array(count * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    var col = new THREE.Color();
    var i = 0;
    var SLICE = 14000;

    function step() {
      var end = Math.min(count, i + SLICE);
      for (; i < end; i++) {
        var x = pos.getX(i), z = pos.getZ(i);
        var h = heightAt(x, z);
        pos.setY(i, h);
        colorAt(x, z, h, col);
        colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
      }
      if (i < count) {
        onProgress(i / count);
        setTimeout(step, 0);
      } else {
        pos.needsUpdate = true;
        geo.attributes.color.needsUpdate = true;
        geo.computeVertexNormals();
        var mat = new THREE.MeshLambertMaterial({ vertexColors: true });
        terrainMesh = new THREE.Mesh(geo, mat);
        terrainMesh.receiveShadow = true;
        terrainMesh.name = 'terrain';
        scene.add(terrainMesh);
        onProgress(1);
        onDone();
      }
    }
    step();
  }

  function buildLights(scene) {
    hemi = new THREE.HemisphereLight(0xbdd7ff, 0x4c4535, 0.34);
    scene.add(hemi);
    ambient = new THREE.AmbientLight(0xffffff, 0.13);
    scene.add(ambient);

    sun = new THREE.DirectionalLight(0xfff3d8, 1.05);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    var d = 190;
    sun.shadow.camera.left = -d; sun.shadow.camera.right = d;
    sun.shadow.camera.top = d; sun.shadow.camera.bottom = -d;
    sun.shadow.camera.near = 1; sun.shadow.camera.far = 1600;
    sun.shadow.bias = -0.0012;
    // the terrain triangles are ~12 m across, so the normal offset has to be
    // generous or the whole near field self-shadows
    sun.shadow.normalBias = 3.2;
    scene.add(sun);
    scene.add(sun.target);
  }

  var sunDir = new THREE.Vector3();

  function setTimeOfDay(t, scene) {
    timeOfDay = ((t % 1) + 1) % 1;
    // sun arc: t=0 midnight, 0.25 sunrise, 0.5 noon, 0.75 sunset
    var a = (timeOfDay - 0.25) * Math.PI * 2;
    sunDir.set(Math.cos(a) * 0.55, Math.sin(a), Math.sin(a * 0.5) * 0.42 + 0.18).normalize();

    var up = clamp(sunDir.y, -1, 1);
    var day = smoothstep(-0.12, 0.22, up);
    var dusk = (1 - Math.abs(up)) * day;
    var night = 1 - day;

    sun.position.copy(sunDir).multiplyScalar(600);
    sun.intensity = 0.08 + 1.05 * day;
    sun.color.setHSL(mix(0.075, 0.13, day), mix(0.62, 0.28, day), mix(0.56, 0.92, day));

    hemi.intensity = 0.11 + 0.32 * day;
    ambient.intensity = 0.07 + 0.1 * day;

    var top = new THREE.Color().setHSL(0.6, mix(0.5, 0.72, day), mix(0.06, 0.42, day));
    var mid = new THREE.Color().setHSL(mix(0.62, 0.58, day), mix(0.35, 0.62, day), mix(0.09, 0.68, day));
    var bot = new THREE.Color().setHSL(mix(0.64, mix(0.07, 0.55, day), day * 0.8 + 0.2),
      mix(0.3, 0.5, day), mix(0.11, 0.85, day));
    if (dusk > 0.25) {
      bot.lerp(new THREE.Color(0xff9b52), clamp(dusk * 1.3, 0, 0.8));
      mid.lerp(new THREE.Color(0xff7f5a), clamp(dusk * 0.6, 0, 0.45));
    }
    skyUniforms.uTop.value.copy(top);
    skyUniforms.uMid.value.copy(mid);
    skyUniforms.uBot.value.copy(bot);
    skyUniforms.uSunDir.value.copy(sunDir);
    skyUniforms.uSunCol.value.copy(sun.color);
    skyUniforms.uNight.value = night;

    oceanUniforms.uSunDir.value.copy(sunDir);
    oceanUniforms.uSky.value.copy(mid);
    oceanUniforms.uSunCol.value.copy(sun.color);
    oceanUniforms.uDeep.value.setHSL(0.56, 0.6, mix(0.03, 0.14, day));
    oceanUniforms.uShallow.value.setHSL(0.51, 0.55, mix(0.07, 0.35, day));

    if (scene && scene.fog) {
      scene.fog.color.copy(mid).lerp(bot, 0.45);
      if (scene.background && scene.background.isColor) scene.background.copy(scene.fog.color);
    }
    BNW.World.isNight = night > 0.55;
  }

  function updateSunTarget(playerPos) {
    if (!sun) return;
    sun.target.position.set(playerPos.x, playerPos.y, playerPos.z);
    sun.position.copy(sunDir).multiplyScalar(700).add(playerPos);
    sun.target.updateMatrixWorld();
  }

  function update(dt, elapsed, camPos) {
    if (oceanUniforms) {
      oceanUniforms.uTime.value = elapsed;
      oceanUniforms.uCam.value.copy(camPos);
    }
    if (oceanMesh) { oceanMesh.position.x = camPos.x; oceanMesh.position.z = camPos.z; }
    if (skyMesh) skyMesh.position.copy(camPos);
    updateSunTarget(camPos);
  }

  BNW.World = {
    SIZE: SIZE, HALF: HALF, SEA_LEVEL: SEA_LEVEL, BIOME: BIOME,
    PLACES: PLACES, ISLANDS: ISLANDS,
    heightAt: heightAt, groundY: groundY, slopeAt: slopeAt, normalAt: normalAt,
    addCorridor: addCorridor,
    biomeAt: biomeAt, regionInfo: regionInfo, colorAt: colorAt,
    isWater: isWater, waterDepth: waterDepth,
    waveHeight: waveHeight, waveNormal: waveNormal,
    mountainMask: mountainMask, desertMask: desertMask, forestMask: forestMask,
    continentMask: continentMask,
    buildSky: buildSky, buildOcean: buildOcean, buildTerrain: buildTerrain,
    buildLights: buildLights, setTimeOfDay: setTimeOfDay, update: update,
    getTimeOfDay: function () { return timeOfDay; },
    getSunDir: function () { return sunDir; },
    isNight: false,
    getTerrainMesh: function () { return terrainMesh; }
  };
})(window);
