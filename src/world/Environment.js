import {
  AmbientLight,
  BackSide,
  Color,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  Mesh,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import { clamp, damp, lerp, smoothstep } from '../core/MathUtils.js';

/**
 * Sky dome, sun, ambient lighting, fog and time of day.
 *
 * The sky is a single inverted sphere with an analytic gradient rather than a
 * cubemap: it costs one draw call, needs no texture assets, and lets the fog
 * colour be derived from the exact horizon colour so distant terrain melts
 * into the sky instead of ending at a visible seam.
 *
 * The sun's shadow camera is re-centred on the viewer each frame, which gives
 * crisp shadows near the player across a 16 km world without cascades.
 */

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(worldPos.xyz - cameraPosition);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
    gl_Position.z = gl_Position.w; // force to far plane
  }
`;

const SKY_FRAG = /* glsl */ `
  varying vec3 vWorldDir;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = dir.y;

    // Sky gradient: ground haze below, saturated zenith above.
    float upper = smoothstep(0.0, 0.55, h);
    float lower = smoothstep(0.0, -0.25, h);
    vec3 col = mix(uHorizon, uZenith, pow(upper, 0.65));
    col = mix(col, uGround, lower);

    // Sun disc plus a broad forward-scatter halo.
    float cosAngle = dot(dir, uSunDir);
    float disc = smoothstep(0.9986, 0.9993, cosAngle);
    float halo = pow(max(cosAngle, 0.0), 90.0) * 0.45 + pow(max(cosAngle, 0.0), 8.0) * 0.16;
    col += uSunColor * (disc * 12.0 + halo) * uSunIntensity;

    // Horizon brightening keeps the terrain silhouette readable at distance.
    col += uHorizon * 0.16 * (1.0 - abs(h)) * (1.0 - abs(h));

    gl_FragColor = vec4(col, 1.0);
  }
`;

/**
 * Colour stops the palette interpolates between, keyed by sun elevation.
 * `day` is the anchor; the golden/dusk targets are applied as lerp goals in
 * `_updatePalette` so a single elevation value drives sky, lights and fog
 * together and they can never disagree about the time of day.
 */
const PALETTE = {
  day: {
    zenith: new Color(0x2f6fb5),
    horizon: new Color(0xbdd8ea),
    ground: new Color(0x9fb0ba),
    sun: new Color(0xfff4e0),
  },
  golden: {
    zenith: new Color(0x2c5a92),
    horizon: new Color(0xf0b284),
    ground: new Color(0x8a7f78),
    sun: new Color(0xff9d63),
  },
  dusk: {
    zenith: new Color(0x16294d),
    horizon: new Color(0x6b4f6d),
    ground: new Color(0x363b48),
    sun: new Color(0xff8a55),
  },
};

export class Environment {
  constructor(scene, opts = {}) {
    this.scene = scene;
    /** Time of day in hours [0,24). Default is mid-afternoon. */
    this.timeOfDay = opts.timeOfDay ?? 15.4;
    /** Hours per real second. 0 freezes the sun. */
    this.timeScale = opts.timeScale ?? 0;

    this.sunDirection = new Vector3(0.4, 0.62, 0.68).normalize();

    this.skyMaterial = new ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      uniforms: {
        uZenith: { value: new Color(0x2f6fb5) },
        uHorizon: { value: new Color(0xbdd8ea) },
        uGround: { value: new Color(0x9fb0ba) },
        uSunDir: { value: this.sunDirection.clone() },
        uSunColor: { value: new Color(0xfff4e0) },
        uSunIntensity: { value: 1 },
      },
    });

    this.skyMesh = new Mesh(new SphereGeometry(1, 32, 16), this.skyMaterial);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -1000;
    this.skyMesh.scale.setScalar(9000);
    scene.add(this.skyMesh);

    this.sun = new DirectionalLight(0xfff2df, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 900;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.6;
    this.setShadowExtent(280);
    scene.add(this.sun);
    scene.add(this.sun.target);

    this.hemi = new HemisphereLight(0xbdd8ea, 0x5d5a44, 0.85);
    scene.add(this.hemi);

    this.ambient = new AmbientLight(0xffffff, 0.24);
    scene.add(this.ambient);

    this.fogColor = new Color(0xbdd8ea);
    this.scene.fog = new FogExp2(this.fogColor.getHex(), 0.00016);
    this.baseFogDensity = 0.00016;
    this._underwater = 0;

    this._tmp = new Vector3();
    this._envTarget = null;
    this.update(0, new Vector3());
  }

  /**
   * Prefilters the sky into an image-based lighting probe.
   *
   * Without this every metal in the game renders black. A physically-based
   * metal has almost no diffuse response — its colour is the environment it
   * reflects — so with `scene.environment` unset, the car's paint (metalness
   * 0.72), the helicopter's shell (0.62) and every piece of gold trim (0.86)
   * had nothing to reflect and came out as silhouettes.
   *
   * The probe is generated from the sky shader itself rather than a supplied
   * texture, so it costs no assets and always matches the sky actually being
   * drawn. It is rendered once: the sun is fixed, so there is nothing to keep
   * it in step with. Call `refreshEnvironment` if the time of day ever moves.
   *
   * @param {import('three').WebGLRenderer} renderer
   */
  buildEnvironment(renderer) {
    const pmrem = new PMREMGenerator(renderer);
    const skyScene = new Scene();
    // A second mesh sharing the same geometry and material: the real sky dome
    // is 9 km across and parented to the live scene, and reparenting it here
    // would take it out of the frame being rendered.
    const dome = new Mesh(this.skyMesh.geometry, this.skyMaterial);
    dome.scale.setScalar(100);
    skyScene.add(dome);

    const target = pmrem.fromScene(skyScene, 0, 0.1, 1000);
    if (this._envTarget) this._envTarget.dispose();
    this._envTarget = target;
    this.scene.environment = target.texture;
    // Below 1 the sky probe reads as reflection rather than as a second light
    // source; at 1 it visibly flattens the sun's own shading.
    this.scene.environmentIntensity = 0.55;

    pmrem.dispose();
    return target;
  }

  /** Re-renders the lighting probe, for when the sky has changed. */
  refreshEnvironment(renderer) {
    return this.buildEnvironment(renderer);
  }

  setShadowExtent(extent) {
    const cam = this.sun.shadow.camera;
    cam.left = -extent;
    cam.right = extent;
    cam.top = extent;
    cam.bottom = -extent;
    cam.updateProjectionMatrix();
  }

  setQuality(preset) {
    this.sun.castShadow = preset.shadows;
    if (preset.shadows && this.sun.shadow.mapSize.x !== preset.shadowMapSize) {
      this.sun.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
      if (this.sun.shadow.map) {
        this.sun.shadow.map.dispose();
        this.sun.shadow.map = null;
      }
    }
    this.setShadowExtent(preset.shadows ? 230 * (preset.viewDistance > 1 ? 1.4 : 1) : 200);
  }

  /** Interpolates the palette by sun elevation and updates every light. */
  _updatePalette() {
    const elevation = this.sunDirection.y;
    // 1 = high sun, 0 = horizon, negative = below horizon.
    const dayness = smoothstep(0.06, 0.36, elevation);
    const duskness = smoothstep(0.12, -0.08, elevation);

    const zenith = PALETTE.day.zenith.clone().lerp(PALETTE.golden.zenith, 1 - dayness);
    const horizon = PALETTE.day.horizon.clone().lerp(PALETTE.golden.horizon, 1 - dayness);
    const ground = PALETTE.day.ground.clone().lerp(PALETTE.golden.ground, 1 - dayness);
    const sunCol = PALETTE.day.sun.clone().lerp(PALETTE.golden.sun, 1 - dayness);

    if (duskness > 0) {
      zenith.lerp(PALETTE.dusk.zenith, duskness * 0.9);
      horizon.lerp(PALETTE.dusk.horizon, duskness * 0.85);
      ground.lerp(PALETTE.dusk.ground, duskness * 0.9);
    }

    this.skyMaterial.uniforms.uZenith.value.copy(zenith);
    this.skyMaterial.uniforms.uHorizon.value.copy(horizon);
    this.skyMaterial.uniforms.uGround.value.copy(ground);
    this.skyMaterial.uniforms.uSunColor.value.copy(sunCol);
    this.skyMaterial.uniforms.uSunIntensity.value = clamp(dayness * 0.85 + 0.2, 0, 1.2);
    this.skyMaterial.uniforms.uSunDir.value.copy(this.sunDirection);

    const intensity = lerp(0.05, 2.9, dayness);
    this.sun.intensity = intensity;
    this.sun.color.copy(sunCol);

    this.hemi.intensity = lerp(0.28, 0.9, dayness);
    this.hemi.color.copy(horizon);
    this.hemi.groundColor.set(0x5d5a44).lerp(new Color(0x24262e), 1 - dayness);
    this.ambient.intensity = lerp(0.1, 0.26, dayness);

    this.fogColor.copy(horizon);
    if (this._underwater > 0) {
      this.fogColor.lerp(new Color(0x14384a), this._underwater);
    }
    this.scene.fog.color.copy(this.fogColor);
    this.scene.fog.density = lerp(this.baseFogDensity, 0.055, this._underwater);
  }

  /** `viewer` is the world position the shadow volume and sky follow. */
  update(dt, viewer, underwater = false) {
    if (this.timeScale !== 0) {
      this.timeOfDay = (this.timeOfDay + dt * this.timeScale) % 24;
      if (this.timeOfDay < 0) this.timeOfDay += 24;
    }

    // Sun path: simple inclined circle so it rises ESE and sets WSW.
    const angle = ((this.timeOfDay - 6) / 24) * Math.PI * 2;
    const tilt = 0.42;
    this.sunDirection
      .set(Math.cos(angle), Math.sin(angle), Math.sin(angle) * tilt + Math.cos(angle) * 0.22)
      .normalize();

    this._underwater = damp(this._underwater, underwater ? 1 : 0, 6, dt);
    this._updatePalette();

    this.skyMesh.position.copy(viewer);

    // Keep the shadow volume centred slightly ahead of the viewer.
    const extent = Math.abs(this.sun.shadow.camera.right);
    this.sun.target.position.copy(viewer);
    this.sun.target.updateMatrixWorld();
    this._tmp.copy(this.sunDirection).multiplyScalar(extent * 1.6);
    this.sun.position.copy(viewer).add(this._tmp);
  }

  /** Adjusts distance fog for altitude — aerial perspective thins out high up. */
  setAltitudeFog(altitude) {
    const thin = smoothstep(200, 2600, altitude);
    this.baseFogDensity = lerp(0.00016, 0.00004, thin);
  }
}
