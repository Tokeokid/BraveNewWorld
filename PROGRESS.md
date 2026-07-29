# Progress

Status of every requested feature, updated as milestones complete.
Legend: **Done** · **Partial** · **Not started**

---

## Milestone 1 — Playable World Foundation

| Feature | Status | Notes |
| --- | --- | --- |
| Project setup (Vite, npm scripts) | Done | `npm install`, `npm run dev`, `npm run build`, `npm test` all work. |
| Rendering pipeline | Done | Three.js, ACES tone mapping, sRGB output, quality presets. |
| Terrain | Done | Analytic heightfield; one `height(x,z)` shared by rendering, collision, vehicles and the map. |
| Biomes | Done | Ocean, beach, grassland, forest, desert, rock, snow — continuous weight blend, never tiled. |
| Terrain LOD / streaming | Done | Clipmap rings: ~120 cells cover a 10 km radius at 4 m near spacing. |
| Ocean | Done | Shader waves, depth-aware shallows and a foam line from the baked world atlas. |
| Sky, sun, fog | Done | Analytic sky dome, time-of-day palette, shadow volume follows the viewer. |
| Roads and railway | Done | A*-planned alignments carved into the heightfield with real grade limits. |
| Player movement | Done | Walk, run, jump, swim, slope sliding, coyote time, step-up. |
| Camera | Done | First and third person, frame-aware smoothing, boom collision. |
| Collision | Done | Analytic terrain + spatially hashed world boxes. |
| Stuck recovery | Done | Automatic detection plus a manual `R` / menu action. |
| Basic UI | Done | Location, status chips, contextual controls, toasts, prompts. |
| World map | Done | Rendered from the baked atlas, live markers, click to travel. |
| Pause / settings | Done | Quality, FOV, volume, sensitivity, invert-Y, reset world state. |
| Performance display | Done | FPS, draw calls, triangles, chunk and object counts. |
| Debug overlay | Done | Position, state, biome, slope, frame, altitude, collider count. |
| Vegetation scatter | Done | Five instanced species, stateless hash placement, cached per cell. |
| Headless test suite | Done | 19 tests covering terrain, routes, biomes and earthworks. |

## Milestone 2 — Moving-Platform Architecture

| Feature | Status | Notes |
| --- | --- | --- |
| `MovingFrame` local coordinate space | Done | Written; velocity and angular velocity derived by differencing. |
| `InteriorCollider` | Done | Shared box-resolution core with world collision. |
| Player attach / detach | Done | Momentum carried across the boundary in both directions. |
| Frame-aware camera | Done | Smoothing happens in local space so cabins cannot jitter. |
| Walkable moving test platform | Not started | Needed to *prove* the architecture before the train and jet. |
| Vehicle entry/exit framework | Not started | |

## Milestone 3 — Train
Not started.

## Milestone 4 — Ground Vehicle
Not started.

## Milestone 5 — Yacht and Helicopter
Not started.

## Milestone 6 — Private Jet
Not started.

## Milestone 7 — Skydiving
Not started.

## Milestone 8 — Polish
Not started.

---

## Known limitations

- **Grade-separated crossings.** Where the highway crosses the railway, the two
  surfaces are averaged and settle about 6 m apart. A pure heightfield cannot
  express one route bridging over another. Next step: bridge geometry with a
  local terrain exclusion around the deck.
- **No tree collision.** Vegetation is instanced and has no colliders; the
  player and vehicles pass through trunks. Adding per-trunk boxes to the world
  collider is straightforward but was not worth the budget at this stage.

## Deliberate decisions

- **No third-party physics engine.** A general rigid-body engine actively
  fights the core requirement of walking inside a moving vehicle: re-parenting
  bodies between simulation frames is unsupported or jittery in Rapier, Cannon
  and Ammo alike. Terrain collision is analytic instead, and vehicle interiors
  run in local space via `MovingFrame`.
- **Route alignments are searched, not authored.** Hand-placed waypoints did
  not survive procedural terrain — see the git history for a highway that ran
  up a 1000 m massif.
