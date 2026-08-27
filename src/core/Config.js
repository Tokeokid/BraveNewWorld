/**
 * Global tuning constants. Anything a designer would plausibly want to tweak
 * without reading code lives here.
 */

export const WORLD = {
  /** Full extent of the playable square, in metres. Coordinates run +/- HALF. */
  SIZE: 16384,
  HALF: 8192,
  SEED: 1337,
  /** Y=0 is sea level everywhere in the game. */
  SEA_LEVEL: 0,
  /** Radius of the main landmass before noisy edge distortion. */
  ISLAND_RADIUS: 6100,
  /** Terrain below this is considered "deep ocean" for fog/colour purposes. */
  DEEP_WATER: -55,
};

export const TERRAIN = {
  CHUNK_SIZE: 256,
  /** Vertices per chunk edge at LOD 0. Must be (2^n)+1 for clean stitching. */
  CHUNK_RES: 33,
  /** Rings of chunks around the viewer, per LOD level. */
  LOD_RINGS: [2, 3, 4, 5],
  /** Vertex resolution divisor per LOD level. */
  LOD_STEP: [1, 2, 4, 8],
  MAX_CHUNK_BUILDS_PER_FRAME: 2,
};

export const PLAYER = {
  EYE_HEIGHT: 1.62,
  HEIGHT: 1.8,
  RADIUS: 0.34,
  WALK_SPEED: 3.6,
  // A sprint is the only way to cover ground before you have found a vehicle,
  // and the world is 16 km across. At the old 7.4 m/s a corner-to-corner walk
  // was over half an hour of holding W.
  RUN_SPEED: 10.2,
  ACCEL_GROUND: 34,
  ACCEL_AIR: 7,
  FRICTION: 11,
  JUMP_VELOCITY: 5.6,
  GRAVITY: 22,
  /** Maximum height the player can step up without jumping. */
  STEP_HEIGHT: 0.55,
  /** Slopes steeper than this (radians) cannot be stood on. */
  MAX_SLOPE: 0.86,
  MOUSE_SENSITIVITY: 0.0022,
  TERMINAL_VELOCITY: 78,
};

export const CAMERA = {
  FOV: 62,
  NEAR: 0.15,
  FAR: 22000,
  THIRD_PERSON_DISTANCE: 6.2,
  THIRD_PERSON_HEIGHT: 2.1,
};

export const GRAPHICS_PRESETS = {
  low: {
    label: 'Low',
    shadows: false,
    shadowMapSize: 1024,
    pixelRatioCap: 1.0,
    viewDistance: 0.6,
    scatterDensity: 0.35,
    antialias: false,
    waterDetail: 0,
  },
  medium: {
    label: 'Medium',
    shadows: true,
    shadowMapSize: 1536,
    pixelRatioCap: 1.25,
    viewDistance: 0.85,
    scatterDensity: 0.7,
    antialias: true,
    waterDetail: 1,
  },
  high: {
    label: 'High',
    shadows: true,
    shadowMapSize: 2048,
    pixelRatioCap: 1.75,
    viewDistance: 1.0,
    scatterDensity: 1.0,
    antialias: true,
    waterDetail: 2,
  },
  ultra: {
    label: 'Ultra',
    shadows: true,
    shadowMapSize: 4096,
    pixelRatioCap: 2.0,
    viewDistance: 1.3,
    scatterDensity: 1.35,
    antialias: true,
    waterDetail: 2,
  },
};

/**
 * Named places used by the map, teleport menu and content generators.
 *
 * These are 2D positions only — elevations are always resolved from the
 * terrain at runtime, so layout and heightfield cannot disagree.
 *
 * The coordinates are not hand-picked: they were solved against the generated
 * heightfield by `scripts/plan-world.mjs`, which searches for sites that meet
 * each place's actual requirements (a long flat dry strip for the runway,
 * sheltered water beside the shore for the marina, a headland surrounded by
 * sea for the lighthouse). Re-run that script if the seed or terrain changes.
 */
export const PLACES = {
  city: { x: -2560, z: 2660, name: 'Azure Bay', kind: 'city' },
  marina: { x: -2560, z: 3720, name: 'Azure Bay Marina', kind: 'marina' },
  airport: { x: -1400, z: 100, name: 'Meridian Field', kind: 'airport' },
  mountains: { x: 4160, z: -2720, name: 'Cirrus Range', kind: 'peak' },
  forest: { x: -3540, z: -2750, name: 'Verdant Reach', kind: 'forest' },
  desert: { x: 1650, z: 610, name: 'Ochre Flats', kind: 'desert' },
  plains: { x: -1980, z: -1060, name: 'Central Meadows', kind: 'plains' },
  lighthouse: { x: 1600, z: 5120, name: 'Cape Vela Light', kind: 'landmark' },
  observatory: { x: 2920, z: -2290, name: 'Highridge Observatory', kind: 'landmark' },
  station: { x: -2300, z: 2200, name: 'Azure Bay Station', kind: 'station' },
  airportStation: { x: -1500, z: 980, name: 'Meridian Halt', kind: 'station' },
  desertStation: { x: 1900, z: 900, name: 'Ochre Halt', kind: 'station' },
  capeStation: { x: 600, z: 2900, name: 'Cape Halt', kind: 'station' },
};
