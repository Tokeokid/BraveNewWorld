import { Vector3 } from 'three';
import { Scatter } from './Scatter.js';
import { buildStructures } from './Structures.js';
import { Car } from '../vehicles/Car.js';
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
}
