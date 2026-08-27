# Brave New World

A 3D open-world luxury-travel sandbox that runs in a modern desktop browser.
One seamless 16 km × 16 km island — grasslands, forest, desert, alpine range,
beaches and open ocean — connected by a highway and a railway, with a city, an
airfield and a marina, and a fleet you can actually operate.

The signature feature is **walkable moving interiors**: engage the jet's
autopilot at cruise, get out of the left-hand seat, and walk the length of the
cabin while the aircraft flies itself. The same machinery lets you walk between
the carriages of a train doing 97 km/h.

---

## Running it

```bash
npm install
npm run dev      # http://localhost:5173
```

```bash
npm run build    # production build into dist/
npm run preview  # serve the production build
npm test         # headless world + interior test suite (38 tests)
```

### One self-contained file

```bash
npx vite build --config vite.config.single.js
node scripts/bundle-single.mjs   # → dist-single/brave-new-world.html
node scripts/verify-single.mjs   # drives it inside a sandboxed iframe
```

This collapses the whole game — three.js included — into a single ~700 kB HTML
document with no external requests, for hosts that will only serve one file. It
opens from `file://` and survives a content-security policy that forbids other
origins. The normal build is still the right one for a real deployment: it keeps
three.js in its own chunk so the browser can cache it separately.

Requires **Node 18+** and a desktop browser with **WebGL2** (Chrome, Edge,
Firefox or Safari 15+). No API keys, no servers, no account, no network access
at runtime.

Click the canvas to capture the mouse and begin.

If the browser refuses pointer lock — which is what happens when the page is
embedded in a frame that lacks the permission — free look falls back to holding
the left mouse button and dragging, and the controls panel says so.

---

## Controls

| Key | On foot | In a vehicle |
| --- | --- | --- |
| `W A S D` | Move | Steer / pitch / throttle, per vehicle |
| Mouse | Look | Look |
| `Shift` | Sprint | Boost · sport mode · throttle up |
| `Space` | Jump | Brake · climb · handbrake |
| `E` | Interact, enter, exit | Context action shown on screen |
| `F` | Toggle first/third person | Cycle cockpit → exterior views |
| `M` | World map | World map |
| `T` | Teleport to the train | — |
| `B` | Bring the car to you | — |
| `R` | Recover position | Recover the vehicle |
| `P` | — | Autopilot (aircraft) |
| `G` | — | Landing gear |
| `L` | — | Lights |
| `Q` | Deploy parachute (in freefall) | Roll left (aircraft) |
| `C` / `Ctrl` | Crouch / swim down | Descend |
| `` ` `` | Debug overlay | Debug overlay |
| `Esc` | Pause and settings | Pause and settings |

The panel in the top-right always shows the controls that apply *right now*, so
nothing has to be memorised.

---

## What is in the world

| Place | What it is |
| --- | --- |
| **Azure Bay** | Coastal city: tower blocks, a plaza and a waterfront promenade |
| **Azure Bay Marina** | Breakwater, quay and pontoons — the yacht's berth |
| **Meridian Field** | 2.6 km runway, taxiway, apron, terminal, tower and hangar |
| **Cirrus Range** | The alpine massif, rising past 1 190 m with snowfields |
| **Verdant Reach** | Temperate forest in the wet north-west |
| **Ochre Flats** | The arid basin, with dunes and cacti |
| **Cape Vela Light** | Lighthouse on the southern headland |
| **Highridge Observatory** | Domed observatory on a ridge, reached by a scenic spur |
| **Continental Express** | Seven-carriage train circling the island continuously |

Four stations serve the line: Azure Bay, Meridian Halt, Ochre Halt and Cape
Halt. The train stops at each, waits, and moves on — whether or not anyone is
watching.

You can also drive it. Walk to the front of the locomotive and take the
controls: `W` opens the regulator, `S` closes it and brakes. Handing the
controls back returns the train to its timetable from whatever speed you left
it at — it never stops running, with or without a driver.

### The fleet

- **Meridian Continental** — grand tourer, parked on the highway by the city.
- **Zephyr Executive** — light twin helicopter, on the airfield apron.
- **Halcyon** — motor yacht, alongside the marina pontoons.
- **Aurora** — private jet, on the apron. Cockpit, lounge, galley, service door.
- **Continental Express** — locomotive, seating, dining, bar, sleeper, suite and
  observation car, all walkable, all connected.

---

## Architecture

```
src/
  core/       Engine, Game loop, Input, Config, SaveState, EventBus, MathUtils
  world/      TerrainField, BiomeWeights, TerrainManager/Chunk, WorldAtlas,
              Water, Environment, Scatter, Structures, Routes, RoutePlanner,
              PathNetwork, Content
  platform/   MovingFrame, InteriorCollider, WorldColliders, BoxCollision
  player/     Player (kinematic controller), CameraRig
  vehicles/   Vehicle (base), VehicleManager, Car, Helicopter, Yacht, Jet,
              Train, TrainCar
  systems/    Audio
  ui/         HUD, WorldMap, PauseMenu, styles.css
test/         Headless world and interior tests
scripts/      plan-world.mjs (layout solver), smoke.mjs (browser test)
```

### The four ideas the project rests on

**1. One analytic height function.**
`TerrainField.height(x, z)` is a pure function. The mesh builder, the player's
collision, every vehicle's suspension, the ocean shader's depth, the scatter
placement and the world map all call the same function. There is no collision
mesh anywhere in the project, so terrain and physics cannot drift apart, and any
level of detail can be swapped in without changing what the player stands on.

**2. No third-party physics engine.**
This is a deliberate deviation from the obvious choice, and it is the reason the
signature feature works. A general rigid-body engine actively fights walking
inside a moving vehicle: re-parenting a body between simulation frames is either
unsupported or visibly jittery in Rapier, Cannon and Ammo alike. Instead the
player is a kinematic capsule, terrain collision is analytic, and vehicle
interiors run in local space.

**3. `MovingFrame` — local coordinate spaces.**
While the player is inside a vehicle, their position, velocity, gravity,
collision *and camera* are all expressed in that vehicle's own space. The
vehicle's motion is applied once per frame by a single matrix multiply at the
very end. A cabin at 250 m/s and a cabin parked on the apron therefore run
identical code — there is no speed at which behaviour can change, and nothing to
tune. Stepping between spaces (out of a car, between two carriages) preserves
world position, velocity and view direction, so handoffs are seamless by
construction rather than by smoothing.

**4. Routes are searched, not authored.**
Hand-placed waypoints do not survive procedural terrain — the first attempt ran
the coast highway up a 1 000 m massif. `RoutePlanner` runs A* over a cost grid
that penalises gradient, altitude, water and reserved ground, so the road threads
the valleys and the railway takes its own gentler line. The resulting alignment
is then grade-limited and carved into the heightfield itself, which is why a car
on the coast road is driving on real terrain rather than on a ribbon laid over
it.

### Performance

- **Clipmap terrain LOD**: concentric rings of doubling cell size. ~120 cells
  cover a 10 km radius, at 4 m vertex spacing underfoot and 128 m at the horizon.
- **Instanced scatter**: five species, one `InstancedMesh` each, placed by a
  stateless hash so nothing needs storing. Cells are cached and the visible set
  is rebuilt only when the player crosses a cell boundary.
- **Merged structures**: the entire city is a handful of draw calls; collision
  boxes are emitted by the same code that emits the geometry.
- **Interior culling**: furnished carriage interiors are only drawn for
  carriages near the camera or occupied by the player.
- **Adaptive quality**: sustained low frame rates drop the preset a notch and
  say so.

Typical figures on a modern desktop GPU at High: ~50 draw calls, ~1 M triangles,
121 terrain cells, 9 000 scatter instances.

---

## Assets and licensing

**There are no external assets.** Every mesh is generated procedurally in code,
every material is a solid colour with PBR parameters, the sky and ocean are
analytic shaders, and all audio is synthesised at runtime with the Web Audio API
from oscillators and filtered noise. Nothing is downloaded, nothing needs
attribution, and the game works offline.

Runtime dependency: **three.js** (MIT). Build tooling: **Vite** (MIT).
Development-only: **Playwright** (Apache-2.0), used by `scripts/smoke.mjs`.

---

## Testing

**`npm test`** — 38 headless tests, no browser required, because world
generation is a pure function of the seed. They assert the properties gameplay
depends on rather than implementation details:

- the runway is flat, long enough and clear of routes;
- the railway's grades are climbable and its loop closes without a seam;
- roads stay above water and within their grade limits;
- cut and fill stay within believable limits, and deep cuttings open out into
  passes rather than vertical slots;
- every biome exists and transitions continuously;
- **every carriage has a straight aisle** a player can walk down end to end,
  and a floor under both gangways.

That last one exists because the failure it catches is invisible to inspection
and indistinguishable from broken controls in play: a table 10 cm too wide
leaves a gap the player cannot pass, and holding `W` simply does nothing.

**`node scripts/smoke.mjs`** — drives the real production build in headless
Chromium and fails on any console error. Seventy checks covering: walking,
sprinting, jumping; driving, braking, exiting and re-entering the car;
teleporting aboard the moving train, walking three carriages aft at 97 km/h and
back to the locomotive, then alighting; flying and landing the helicopter;
sailing and steering the yacht; boarding the jet, walking to the flight deck,
taking off, engaging the autopilot, walking the cabin at 206 kt and returning;
opening the service door, jumping, reaching terminal velocity, deploying and
steering the canopy, landing, and confirming it cannot be redeployed on the
ground; swimming; and recovering from an invalid position.

It waits on *rendered frames* rather than wall-clock time. Under software
rendering a frame can take a second, and time-based waits expire before the
game has simulated anything — which looks exactly like broken controls.

**`node scripts/shots.mjs`** — jumps straight to a set of vantage points and
writes screenshots to `screenshots/` (git-ignored).

**`node scripts/plan-world.mjs`** — re-solves landmark placements against the
generated terrain. Run it if you change the seed or the terrain functions, then
paste the results into `Config.PLACES`.

---

## Known limitations

- **Grade-separated crossings.** Where the highway crosses the railway the two
  surfaces are averaged and settle about 6 m apart. A pure heightfield cannot
  express one route bridging over another. The next step is bridge geometry with
  a local terrain exclusion around the deck.
- **No tree collision.** Vegetation is instanced with no colliders; the player
  and vehicles pass through trunks.
- **Helicopter and yacht interiors are shallow.** Both are walkable, but they
  have far less furnished detail than the jet or the carriages.
- **Lateral drift on curves.** Walking a carriage while the train is on a bend
  makes you drift toward a wall, because the frame handoff preserves your world
  heading. It is arguably correct — it happens on real trains — but it means
  long walks need steering.
- **Single time of day.** The day/night machinery is implemented and the sun can
  be driven, but the clock is stopped at mid-afternoon by default.
- **Software-rendered frame rates.** The smoke test runs under SwiftShader at
  around 20 fps; that reflects software rasterisation, not the game's cost on a
  real GPU.

See `PROGRESS.md` for the milestone-by-milestone status of every requested
feature.
