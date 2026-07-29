/* ============================================================================
 *  Brave New World — deterministic noise toolkit
 *  Value/simplex-ish noise + fbm + ridged noise, all seeded so the continent
 *  is identical on every load (props, terrain and rails must agree exactly).
 * ==========================================================================*/
(function (global) {
  'use strict';

  var BNW = global.BNW = global.BNW || {};

  /* ---- seeded PRNG (mulberry32) ---------------------------------------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /* ---- permutation table ----------------------------------------------- */
  var SEED = 1337;
  var rand = mulberry32(SEED);
  var perm = new Uint8Array(512);
  var p = new Uint8Array(256);
  for (var i = 0; i < 256; i++) p[i] = i;
  for (var i2 = 255; i2 > 0; i2--) {
    var j = (rand() * (i2 + 1)) | 0;
    var tmp = p[i2]; p[i2] = p[j]; p[j] = tmp;
  }
  for (var k = 0; k < 512; k++) perm[k] = p[k & 255];

  /* gradient vectors for 2D */
  var GRAD2 = [
    [1, 1], [-1, 1], [1, -1], [-1, -1],
    [1, 0], [-1, 0], [0, 1], [0, -1]
  ];

  function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  /** classic 2D perlin, range roughly [-1,1] */
  function perlin2(x, y) {
    var X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
    var xf = x - Math.floor(x), yf = y - Math.floor(y);
    var u = fade(xf), v = fade(yf);

    var aa = perm[X + perm[Y]] & 7;
    var ab = perm[X + perm[Y + 1]] & 7;
    var ba = perm[X + 1 + perm[Y]] & 7;
    var bb = perm[X + 1 + perm[Y + 1]] & 7;

    var g1 = GRAD2[aa], g2 = GRAD2[ba], g3 = GRAD2[ab], g4 = GRAD2[bb];
    var d1 = g1[0] * xf + g1[1] * yf;
    var d2 = g2[0] * (xf - 1) + g2[1] * yf;
    var d3 = g3[0] * xf + g3[1] * (yf - 1);
    var d4 = g4[0] * (xf - 1) + g4[1] * (yf - 1);

    return lerp(lerp(d1, d2, u), lerp(d3, d4, u), v);
  }

  /** fractal brownian motion, normalised to about [-1,1] */
  function fbm(x, y, octaves, lacunarity, gain) {
    octaves = octaves || 4;
    lacunarity = lacunarity || 2.03;
    gain = gain === undefined ? 0.5 : gain;
    var amp = 1, freq = 1, sum = 0, norm = 0;
    for (var o = 0; o < octaves; o++) {
      sum += amp * perlin2(x * freq, y * freq);
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  }

  /** ridged multifractal — sharp mountain crests, range [0,1] */
  function ridged(x, y, octaves, lacunarity, gain) {
    octaves = octaves || 5;
    lacunarity = lacunarity || 2.07;
    gain = gain === undefined ? 0.5 : gain;
    var amp = 1, freq = 1, sum = 0, norm = 0;
    for (var o = 0; o < octaves; o++) {
      var n = 1 - Math.abs(perlin2(x * freq, y * freq));
      n *= n;
      sum += amp * n;
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  }

  /* ---- small helpers used everywhere ------------------------------------ */
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function smoothstep(a, b, x) {
    var t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function mix(a, b, t) { return a + (b - a) * t; }

  BNW.noise = {
    seedRand: mulberry32,
    perlin2: perlin2,
    fbm: fbm,
    ridged: ridged,
    clamp: clamp,
    smoothstep: smoothstep,
    mix: mix,
    lerp: lerp
  };
})(window);
