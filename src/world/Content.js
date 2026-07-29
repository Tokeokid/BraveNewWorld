import { Scatter } from './Scatter.js';
import { buildStructures } from './Structures.js';
import { GRAPHICS_PRESETS } from '../core/Config.js';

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

  report(0.79, 'Planting forests…');
  const scatter = new Scatter(game.field, game.engine.scene, { density: preset.scatterDensity });
  game.scatter = scatter;
  game.systems.push({
    name: 'scatter',
    update: (dt, g) => scatter.update(g.engine.camera.position.x, g.engine.camera.position.z),
    setQuality: (p) => scatter.setQuality(p),
  });
  await yieldFrame();
}
