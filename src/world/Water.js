import { Color, DoubleSide, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector3 } from 'three';
import { WORLD } from '../core/Config.js';

/**
 * The ocean.
 *
 * A single viewer-following plane at sea level. Wave shape lives entirely in
 * the fragment shader (three summed directional wavelets perturbing the
 * normal), which gives convincing motion and sun glitter without the tens of
 * thousands of vertices a displaced surface would need across 20 km.
 *
 * Depth comes from the world atlas: sampling the baked heightfield lets the
 * shader fade to translucent turquoise over sandbars and draw a foam line
 * exactly on the coastline, with no depth pre-pass and no render targets.
 *
 * `waveHeight()` mirrors the shader's vertical motion in JS so floating
 * vehicles ride the same swell the player can see.
 */

const VERT = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vWorld;

  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uShallow;
  uniform vec3 uDeep;
  uniform vec3 uSkyColor;
  uniform vec3 uHorizonColor;
  uniform sampler2D uHeightMap;
  uniform float uWorldSize;
  uniform float uWorldHalf;
  uniform float uDetail;
  uniform float uSeaLevel;
  uniform float uFogDensity;
  uniform vec3 uFogColor;

  // Sum of directional wavelets. Returns height and analytic XZ gradient.
  vec3 waves(vec2 p, float t) {
    vec3 acc = vec3(0.0);
    vec2 dirs[4];
    dirs[0] = normalize(vec2( 1.0,  0.35));
    dirs[1] = normalize(vec2(-0.6,  1.0));
    dirs[2] = normalize(vec2( 0.35, -1.0));
    dirs[3] = normalize(vec2(-1.0, -0.25));
    float amp = 0.34;
    float freq = 0.055;
    float speed = 1.35;
    for (int i = 0; i < 4; i++) {
      if (float(i) > uDetail + 1.0) break;
      vec2 d = dirs[i];
      float phase = dot(d, p) * freq + t * speed;
      float s = sin(phase);
      float c = cos(phase);
      acc.x += amp * s;
      acc.yz += amp * freq * c * d;
      amp *= 0.62;
      freq *= 1.87;
      speed *= 1.16;
    }
    return acc;
  }

  void main() {
    vec2 p = vWorld.xz;
    vec3 w = waves(p, uTime);

    // Wave detail has to fade with distance or it aliases badly.
    //
    // Seen from a mountaintop the swell is far below and near-grazing, so its
    // normals vary by more than a pixel's worth of surface and the specular
    // term turns the whole sea into a shimmering moire. Flattening the normal
    // with distance costs nothing up close and leaves the horizon as a calm
    // mirror of the sky, which is what it should look like anyway.
    float dist = length(vWorld - cameraPosition);
    float rippleFade = 1.0 - smoothstep(120.0, 900.0, dist);
    float swellFade = 1.0 - smoothstep(400.0, 4200.0, dist);
    vec3 w2 = waves(p * 6.3 + vec2(31.7, 12.3), uTime * 1.9) * (0.16 * rippleFade);

    float normalFade = max(swellFade, 0.06);
    vec3 normal = normalize(vec3(-(w.y + w2.y) * normalFade, 1.0, -(w.z + w2.z) * normalFade));

    // Terrain depth beneath this fragment, from the baked world atlas.
    vec2 uv = (p + vec2(uWorldHalf)) / uWorldSize;
    float bed = texture2D(uHeightMap, uv).r;
    float depth = max(uSeaLevel - bed, 0.0);
    float shallow = 1.0 - smoothstep(0.0, 26.0, depth);

    vec3 viewDir = normalize(cameraPosition - vWorld);
    float fres = pow(1.0 - clamp(dot(viewDir, normal), 0.0, 1.0), 4.2);
    fres = mix(0.03, 1.0, fres);

    vec3 bodyColor = mix(uDeep, uShallow, shallow);
    // Sky reflection: zenith straight up, horizon colour at grazing angles.
    vec3 reflected = mix(uHorizonColor, uSkyColor, clamp(viewDir.y * 1.4, 0.0, 1.0));
    vec3 color = mix(bodyColor, reflected, fres);

    // Sun specular — the wide lobe reads as glitter across the swell.
    // The highlight is broadened and dimmed with distance for the same
    // anti-aliasing reason: a tight lobe on sub-pixel waves sparkles randomly.
    vec3 h = normalize(uSunDir + viewDir);
    float ndoth = max(dot(normal, h), 0.0);
    float tightness = mix(24.0, 220.0, swellFade);
    float spec = pow(ndoth, tightness) * (0.5 + 2.1 * swellFade);
    float sheen = pow(ndoth, 18.0) * 0.14;
    color += uSunColor * (spec + sheen);

    // Foam: a band hugging the waterline, broken up by the wave field.
    float waveNoise = w.x + w2.x * 2.0;
    float foamEdge = smoothstep(1.9 + waveNoise * 1.1, 0.0, depth);
    float foam = foamEdge * (0.55 + 0.45 * sin(uTime * 2.1 + p.x * 0.4 + p.y * 0.31));
    color = mix(color, vec3(0.93, 0.96, 0.97), clamp(foam, 0.0, 0.85));

    // Very shallow water fades out so the beach reads as wet sand.
    float alpha = mix(0.62, 0.97, smoothstep(0.0, 7.0, depth));
    alpha = max(alpha, clamp(foam, 0.0, 0.9));
    alpha = mix(alpha, 1.0, fres * 0.65);

    // Match the scene's exponential-squared fog so the ocean meets the sky.
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
    color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(color, alpha);
  }
`;

export class Water {
  constructor(scene, atlas, opts = {}) {
    this.atlas = atlas;
    this.size = opts.size ?? 26000;

    this.material = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: true,
      side: DoubleSide,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: new Vector3(0.4, 0.7, 0.5) },
        uSunColor: { value: new Color(0xfff2d8) },
        uShallow: { value: new Color(0x2fa5a8) },
        uDeep: { value: new Color(0x0a2740) },
        uSkyColor: { value: new Color(0x2f6fb5) },
        uHorizonColor: { value: new Color(0xbdd8ea) },
        uHeightMap: { value: atlas.texture },
        uWorldSize: { value: WORLD.SIZE },
        uWorldHalf: { value: WORLD.HALF },
        uDetail: { value: opts.detail ?? 2 },
        uSeaLevel: { value: WORLD.SEA_LEVEL },
        uFogDensity: { value: 0.00016 },
        uFogColor: { value: new Color(0xbdd8ea) },
      },
    });

    const geo = new PlaneGeometry(this.size, this.size, 1, 1);
    geo.rotateX(-Math.PI / 2);
    this.mesh = new Mesh(geo, this.material);
    this.mesh.name = 'Ocean';
    this.mesh.position.y = WORLD.SEA_LEVEL;
    this.mesh.renderOrder = 5;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    scene.add(this.mesh);

    this.time = 0;
    this._uv = new Vector2();
  }

  setQuality(preset) {
    this.material.uniforms.uDetail.value = preset.waterDetail;
  }

  update(dt, viewer, environment) {
    this.time += dt;
    const u = this.material.uniforms;
    u.uTime.value = this.time;
    u.uSunDir.value.copy(environment.sunDirection);
    u.uSunColor.value.copy(environment.skyMaterial.uniforms.uSunColor.value);
    u.uSkyColor.value.copy(environment.skyMaterial.uniforms.uZenith.value);
    u.uHorizonColor.value.copy(environment.skyMaterial.uniforms.uHorizon.value);
    u.uFogColor.value.copy(environment.fogColor);
    u.uFogDensity.value = environment.scene.fog ? environment.scene.fog.density : 0.00016;

    // Follow the viewer in coarse steps so the plane never runs out from
    // under a fast aircraft, without updating the matrix every frame.
    const snap = 512;
    const tx = Math.round(viewer.x / snap) * snap;
    const tz = Math.round(viewer.z / snap) * snap;
    if (this.mesh.position.x !== tx || this.mesh.position.z !== tz) {
      this.mesh.position.x = tx;
      this.mesh.position.z = tz;
      this.mesh.updateMatrix();
    }
  }

  /**
   * JS mirror of the shader's vertical wave motion, so boats float on the
   * same swell that is rendered. Kept deliberately in sync with `waves()`.
   */
  waveHeight(x, z) {
    const t = this.time;
    const dirs = [
      [0.944, 0.33],
      [-0.514, 0.857],
      [0.33, -0.944],
      [-0.970, -0.243],
    ];
    let amp = 0.34;
    let freq = 0.055;
    let speed = 1.35;
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      const phase = (dirs[i][0] * x + dirs[i][1] * z) * freq + t * speed;
      sum += amp * Math.sin(phase);
      amp *= 0.62;
      freq *= 1.87;
      speed *= 1.16;
    }
    return WORLD.SEA_LEVEL + sum;
  }

  /** Approximate wave surface normal, for boat pitch and roll. */
  waveNormal(x, z, out = { x: 0, y: 1, z: 0 }) {
    const e = 2.5;
    const hL = this.waveHeight(x - e, z);
    const hR = this.waveHeight(x + e, z);
    const hD = this.waveHeight(x, z - e);
    const hU = this.waveHeight(x, z + e);
    const nx = (hL - hR) / (2 * e);
    const nz = (hD - hU) / (2 * e);
    const len = Math.hypot(nx, 1, nz);
    out.x = nx / len;
    out.y = 1 / len;
    out.z = nz / len;
    return out;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
