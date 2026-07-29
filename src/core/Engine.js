import {
  ACESFilmicToneMapping,
  PerspectiveCamera,
  PCFSoftShadowMap,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import { CAMERA, GRAPHICS_PRESETS } from './Config.js';

/**
 * Owns the WebGL context, the scene graph root and the single active camera.
 * Quality presets are applied here so every other system can stay unaware of
 * renderer configuration.
 */
export class Engine {
  constructor(container, quality = 'high') {
    this.container = container;
    this.quality = GRAPHICS_PRESETS[quality] ? quality : 'high';
    const preset = GRAPHICS_PRESETS[this.quality];

    this.renderer = new WebGLRenderer({
      antialias: preset.antialias,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.renderer.setClearColor(0x8ec4de, 1);
    this.renderer.domElement.tabIndex = 0;
    this.renderer.domElement.style.display = 'block';
    container.appendChild(this.renderer.domElement);

    this.scene = new Scene();
    this.camera = new PerspectiveCamera(CAMERA.FOV, 1, CAMERA.NEAR, CAMERA.FAR);
    this.camera.rotation.order = 'YXZ';

    this.stats = { drawCalls: 0, triangles: 0, programs: 0 };

    this._onResize = this._onResize.bind(this);
    window.addEventListener('resize', this._onResize);
    this._onContextLost = (e) => {
      e.preventDefault();
      console.error('[Engine] WebGL context lost.');
    };
    this.renderer.domElement.addEventListener('webglcontextlost', this._onContextLost);

    this.applyQuality(this.quality);
    this._onResize();
  }

  get preset() {
    return GRAPHICS_PRESETS[this.quality];
  }

  applyQuality(quality) {
    if (!GRAPHICS_PRESETS[quality]) return;
    this.quality = quality;
    const p = GRAPHICS_PRESETS[quality];
    this.renderer.shadowMap.enabled = p.shadows;
    this.renderer.shadowMap.needsUpdate = true;
    this._onResize();
  }

  setFov(fov) {
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  _onResize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const cap = this.preset.pixelRatioCap;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  render() {
    this.renderer.render(this.scene, this.camera);
    const info = this.renderer.info;
    this.stats.drawCalls = info.render.calls;
    this.stats.triangles = info.render.triangles;
    this.stats.programs = info.programs ? info.programs.length : 0;
  }

  dispose() {
    window.removeEventListener('resize', this._onResize);
    this.renderer.domElement.removeEventListener('webglcontextlost', this._onContextLost);
    this.renderer.dispose();
  }
}
