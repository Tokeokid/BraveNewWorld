import { PLACES } from '../core/Config.js';
import { planRoute, RouteGrid } from './RoutePlanner.js';

/**
 * The road and rail network.
 *
 * Only *anchors* are authored here — the places each route must connect. The
 * alignment between them is solved by `RoutePlanner`, which is why the highway
 * threads the valleys and the railway takes a longer, gentler line around the
 * same hills instead of both charging straight over them.
 *
 * Routes are registered with the terrain before it bakes, so the heightfield
 * itself ends up carrying the cuttings and embankments. A car on the coast
 * highway is driving on genuine terrain, not on a ribbon laid over it.
 */

/** The main circuit: bay -> airfield -> forest -> alpine pass -> desert. */
const ROAD_ANCHORS = [
  { x: PLACES.city.x, z: PLACES.city.z },
  { x: PLACES.plains.x, z: PLACES.plains.z },
  { x: PLACES.airport.x + 400, z: PLACES.airport.z + 1080 },
  { x: -2900, z: -900 },
  { x: PLACES.forest.x, z: PLACES.forest.z },
  { x: -1500, z: -3400 },
  { x: 900, z: -3200 },
  { x: PLACES.observatory.x, z: PLACES.observatory.z },
  { x: 3400, z: -900 },
  { x: PLACES.desert.x + 700, z: PLACES.desert.z - 200 },
  { x: 1900, z: 2300 },
  { x: -400, z: 2700 },
];

/**
 * The railway: a lowland circuit through the bay, the airfield, the desert
 * and the south coast.
 *
 * It deliberately stays out of the eastern highlands the road crosses. At a
 * 2.2% ruling grade a railway simply cannot follow that country — an earlier
 * alignment through the mountains needed a 130 m cutting, and where the
 * highway passed over it the two surfaces disagreed by 33 m, which a
 * heightfield can only render as a collapsed mess rather than a bridge.
 * Keeping the line low means road and rail meet at grade wherever they cross.
 */
const RAIL_ANCHORS = [
  { x: PLACES.station.x, z: PLACES.station.z },
  { x: -3500, z: 1250 },
  { x: -3350, z: -350 },
  { x: -2300, z: -900 },
  { x: PLACES.airportStation.x, z: PLACES.airportStation.z },
  { x: PLACES.desertStation.x, z: PLACES.desertStation.z },
  { x: 3050, z: 1350 },
  { x: 2300, z: 2450 },
  { x: PLACES.capeStation.x, z: PLACES.capeStation.z },
  { x: -900, z: 2850 },
];

/** Short spurs, each planned the same way. */
const SPUR_ANCHORS = {
  marinaRoad: [
    { x: PLACES.city.x - 60, z: PLACES.city.z + 380 },
    { x: PLACES.marina.x + 60, z: PLACES.marina.z - 430 },
  ],
  airportRoad: [
    { x: PLACES.airport.x + 400, z: PLACES.airport.z + 1080 },
    { x: PLACES.airport.x + 900, z: PLACES.airport.z + 260 },
  ],
  observatoryRoad: [
    { x: PLACES.observatory.x - 500, z: PLACES.observatory.z + 700 },
    { x: PLACES.observatory.x, z: PLACES.observatory.z },
  ],
  lighthouseRoad: [
    { x: 1400, z: 3600 },
    { x: PLACES.lighthouse.x, z: PLACES.lighthouse.z - 120 },
  ],
};

export const STATIONS = [
  { key: 'station', place: PLACES.station },
  { key: 'airportStation', place: PLACES.airportStation },
  { key: 'desertStation', place: PLACES.desertStation },
  { key: 'capeStation', place: PLACES.capeStation },
];

/** Registers every levelled region and planned path with the terrain field. */
export function registerRoutes(field) {
  // Levelled ground first, so route planning and baking both see flat sites
  // under the runway, the city and the harbour.
  field.addFlatZone({
    id: 'city',
    shape: 'rect',
    x: PLACES.city.x,
    z: PLACES.city.z,
    halfX: 600,
    halfZ: 500,
    falloff: 300,
    height: 'auto',
    minHeight: 12,
  });

  field.addFlatZone({
    id: 'airport',
    shape: 'rect',
    x: PLACES.airport.x,
    z: PLACES.airport.z,
    halfX: 1450,
    halfZ: 330,
    falloff: 300,
    height: 'auto',
    minHeight: 11,
    hard: true,
  });

  // The harbour basin is cut below sea level so it fills with water and the
  // yacht has somewhere sheltered to sit.
  field.addFlatZone({
    id: 'marinaBasin',
    shape: 'circle',
    x: PLACES.marina.x,
    z: PLACES.marina.z,
    radius: 250,
    falloff: 200,
    height: -7.5,
    hard: true,
  });

  field.addFlatZone({
    id: 'observatoryPad',
    shape: 'circle',
    x: PLACES.observatory.x,
    z: PLACES.observatory.z,
    radius: 90,
    falloff: 130,
    height: 'auto',
  });

  field.addFlatZone({
    id: 'lighthousePad',
    shape: 'circle',
    x: PLACES.lighthouse.x,
    z: PLACES.lighthouse.z,
    radius: 55,
    falloff: 90,
    height: 'auto',
    minHeight: 6,
  });

  // Solve alignments against the natural landscape.
  const grid = new RouteGrid(field);
  const railPoints = planRoute(grid, RAIL_ANCHORS, 'rail', true);
  const roadPoints = planRoute(grid, ROAD_ANCHORS, 'road', true);
  // Any leg the search could not solve falls back to a straight line, which
  // bypasses every constraint. Surfaced here so tests can assert it is zero.
  let planningFailures = (railPoints.planningFailures || 0) + (roadPoints.planningFailures || 0);

  // Registration order is bake order, and later routes conform to earlier ones
  // at junctions. Rail is registered first because it tolerates the least
  // grade: roads then meet it at level crossings rather than fighting it.
  const rail = field.paths.add({
    id: 'mainLine',
    type: 'rail',
    points: railPoints,
    closed: true,
    halfWidth: 5.0,
    shoulder: 24,
    maxGrade: 0.022,
    smoothing: 55,
    minElevation: 3.0,
    spacing: 16,
  });

  const roads = [];
  roads.push(
    field.paths.add({
      id: 'coastLoop',
      type: 'road',
      points: roadPoints,
      closed: true,
      halfWidth: 8.5,
      shoulder: 26,
      maxGrade: 0.075,
      smoothing: 22,
      minElevation: 2.2,
    })
  );

  const spurConfig = {
    marinaRoad: { halfWidth: 6.5, shoulder: 20, maxGrade: 0.08, minElevation: 2.6 },
    airportRoad: { halfWidth: 6.5, shoulder: 20, maxGrade: 0.06, minElevation: 2.2 },
    observatoryRoad: { halfWidth: 5.5, shoulder: 18, maxGrade: 0.095, minElevation: 2.2 },
    lighthouseRoad: { halfWidth: 5.5, shoulder: 18, maxGrade: 0.075, minElevation: 2.4 },
  };

  /** Nearest point on an already-built path, used to tie spurs into it. */
  const nearestOn = (path, target) => {
    let best = path.nodes[0];
    let bestD = Infinity;
    for (const node of path.nodes) {
      const d = (node.x - target.x) ** 2 + (node.z - target.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = node;
      }
    }
    return { x: best.x, z: best.z };
  };

  for (const [id, anchors] of Object.entries(SPUR_ANCHORS)) {
    // Start every spur exactly on the highway. Left to their own anchors the
    // spurs merely *crossed* the loop somewhere in the middle, and since each
    // route is grade-limited independently the two surfaces disagreed by a
    // couple of metres right where they met. Beginning on the loop turns the
    // crossing into a proper T-junction that inherits its elevation.
    const tied = [nearestOn(roads[0], anchors[0]), ...anchors.slice(1)];
    // Spurs are the exception to the keep-out: reaching the apron and the
    // harbour is precisely their purpose.
    const points = planRoute(grid, tied, 'road', false, { blockReserved: false });
    planningFailures += points.planningFailures || 0;
    roads.push(
      field.paths.add({
        id,
        type: 'road',
        points,
        closed: false,
        smoothing: 18,
        ...spurConfig[id],
      })
    );
  }

  return { roads, rail, grid, planningFailures };
}
