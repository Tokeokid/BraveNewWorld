import { Vector3 } from 'three';
import { Scatter } from './Scatter.js';
import { buildStructures } from './Structures.js';
import { Car } from '../vehicles/Car.js';
import { Helicopter } from '../vehicles/Helicopter.js';
import { Yacht } from '../vehicles/Yacht.js';
import { Jet } from '../vehicles/Jet.js';
import { Train } from '../vehicles/Train.js';
import { GRAPHICS_PRESETS, PLACES } from '../core/Config.js';

/**
 * Assembles everything that lives *on* the terrain and registers the
 * per-frame systems the game loop drives.
 *
 * Kept separate from `Game` so the engine core has no knowledge of specific
 * content, and so milestones can add systems here without touching the loop.
 */
export async function attachContent(game, report, yieldFrame) {
  const preset = GRAPHICS_PRESETS[game.save.settings.quality];

  report(0.74, 'Building Azure Bay…');
  game.structures = buildStructures(game.field, game.engine.scene, game.colliders, game.routes);
  game.landmarks = {
    airport: game.structures.airport,
    marina: game.structures.marina,
    railway: game.structures.railway,
  };
  await yieldFrame();

  report(0.78, 'Delivering vehicles…');
  spawnVehicles(game);
  await yieldFrame();

  report(0.80, 'Coupling the Continental Express…');
  attachTrain(game);
  await yieldFrame();

  report(0.82, 'Planting forests…');
  const scatter = new Scatter(game.field, game.engine.scene, { density: preset.scatterDensity });
  game.scatter = scatter;
  game.systems.push({
    name: 'scatter',
    update: (dt, g) => scatter.update(g.engine.camera.position.x, g.engine.camera.position.z),
    setQuality: (p) => scatter.setQuality(p),
  });
  await yieldFrame();
}

/**
 * Places the player's vehicles.
 *
 * Each is parked on ground chosen from the *generated* world rather than at a
 * hard-coded coordinate — the car goes on the road nearest the city, the jet
 * on the apron — so nothing ends up embedded in a hillside if the terrain
 * changes.
 */
function spawnVehicles(game) {
  const { field } = game;

  // The car waits on the highway just outside Azure Bay.
  const road = field.paths.get('coastLoop');
  const cityAnchor = PLACES.city;
  let bestNode = road.nodes[0];
  let bestDistance = Infinity;
  for (const node of road.nodes) {
    const d = (node.x - cityAnchor.x) ** 2 + (node.z - cityAnchor.z) ** 2;
    if (d < bestDistance) {
      bestDistance = d;
      bestNode = node;
    }
  }
  const index = road.nodes.indexOf(bestNode);
  const ahead = road.nodes[(index + 1) % road.nodes.length];
  const heading = Math.atan2(ahead.x - bestNode.x, ahead.z - bestNode.z) + Math.PI;

  // Park on the verge rather than the centreline.
  const offsetX = Math.cos(heading) * 3.2;
  const offsetZ = -Math.sin(heading) * 3.2;
  const carX = bestNode.x + offsetX;
  const carZ = bestNode.z + offsetZ;

  const car = new Car({ id: 'continental', world: game.world });
  car.setPose(new Vector3(carX, field.height(carX, carZ), carZ), heading);
  game.vehicles.add(car);

  // The jet waits on the apron, lined up with the runway.
  const airport = game.landmarks.airport;
  const jet = new Jet({ id: 'aurora', world: game.world });
  const jetX = airport.apron.x - 120;
  const jetZ = airport.apron.z + 20;
  jet.setPose(new Vector3(jetX, field.height(jetX, jetZ) + 1.9, jetZ), Math.PI / 2);
  game.vehicles.add(jet);
  game.jet = jet;

  // The helicopter sits on the apron beside it.
  const heli = new Helicopter({ id: 'zephyr', world: game.world });
  const heliX = airport.apron.x + 140;
  const heliZ = airport.apron.z - 40;
  heli.setPose(new Vector3(heliX, field.height(heliX, heliZ) + 0.24, heliZ), 0);
  heli.yaw = 0;
  game.vehicles.add(heli);
  game.helicopter = heli;

  // The yacht lies alongside the marina pontoons.
  const berth = game.landmarks.marina.berth;
  const yacht = new Yacht({ id: 'halcyon', world: game.world });
  yacht.setPose(new Vector3(berth.x + 26, 0, berth.z), 0);
  yacht.heading = 0;
  game.vehicles.add(yacht);
  game.yacht = yacht;
}


/**
 * Builds the train and hooks it into the loop.
 *
 * The consist is registered with the vehicle manager car by car, so each
 * carriage participates in the ordinary interaction and instrument systems,
 * while the `Train` itself is a separate system that owns their motion.
 */
function attachTrain(game) {
  const rail = game.field.paths.get('mainLine');
  const platforms = game.structures.railway.platforms;

  const train = new Train({
    world: game.world,
    path: rail,
    stations: platforms.map((p) => ({
      name: p.name,
      x: p.x,
      z: p.z,
      distanceAlong: p.distanceAlong,
    })),
  });

  game.train = train;
  for (const car of train.cars) game.vehicles.add(car);

  // Registered after the vehicle system so carriages are positioned by the
  // train *before* anything reads their transforms this frame.
  game.systems.push({
    name: 'train',
    update: (dt, g) => train.update(dt, g),
    collectMarkers: () => [train.mapMarker()],
  });
}
