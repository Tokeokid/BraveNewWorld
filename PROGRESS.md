# Progress

Status of every requested feature. Nothing is marked **Done** unless it is
genuinely usable in the running game and covered by a test.

Legend: **Done** · **Partial** · **Not started**

---

## Milestone 1 — Playable World Foundation

| Feature | Status | Notes |
| --- | --- | --- |
| Project setup (Vite, npm scripts) | Done | `install`, `dev`, `build`, `preview`, `test` all work. |
| Rendering pipeline | Done | Three.js, ACES tone mapping, sRGB, four quality presets. |
| Terrain | Done | One analytic `height(x,z)` shared by rendering, collision, vehicles and map. |
| Biomes | Done | Ocean, beach, grassland, forest, desert, rock, snow as continuous weights. |
| Terrain LOD / streaming | Done | Clipmap rings: ~120 cells over a 10 km radius, 4 m near spacing. |
| Ocean | Done | Shader waves, depth-aware shallows, coastline foam, distance-faded normals. |
| Sky, sun, fog, shadows | Done | Analytic sky dome, time-of-day palette, viewer-following shadow volume. |
| Roads and railway | Done | A*-planned, grade-limited, carved into the heightfield. |
| Player movement | Done | Walk, run, jump, swim, slope sliding, coyote time, step-up. |
| Camera | Done | First/third person, frame-aware smoothing, boom collision. |
| Collision | Done | Analytic terrain + spatially hashed world boxes. |
| Stuck recovery | Done | Automatic detection plus `R` and a menu action. |
| HUD | Done | Location, chips, contextual controls, prompts, toasts, vignette. |
| World map | Done | Rendered from the baked atlas; live player, train and vehicle markers. |
| Pause / settings | Done | Quality, FOV, volume, mute, sensitivity, invert-Y, reset world state. |
| Performance display | Done | FPS, draw calls, triangles, chunk and object counts. |
| Debug overlay | Done | Position, state, biome, slope, frame, altitude, vehicle and train state, plus a wireframe of every collision volume (`` ` ``). |
| Vegetation scatter | Done | Five instanced species, stateless hash placement, cached per cell. |
| City, airfield, marina, landmarks | Done | Merged geometry with matching collision. |

## Milestone 2 — Moving-Platform Architecture

| Feature | Status | Notes |
| --- | --- | --- |
| `MovingFrame` local coordinate space | Done | Velocity and angular velocity derived by differencing the transform. |
| `InteriorCollider` | Done | Shares its box-resolution core with world collision. |
| Player attach / detach | Done | Momentum and view direction carried across the boundary both ways. |
| Frame-aware camera | Done | Smoothing happens in local space, so cabins cannot jitter. |
| Walkable moving platform, proven | Done | Proven by the train and jet; asserted in the browser smoke test. |
| Vehicle entry/exit framework | Done | Seats, stand points, cameras, doors, interactions, safe exit placement. |
| Interior collision framework | Done | Plus `findStandingSpot`, `findWalkable` and `findStraightAisle`. |

## Milestone 3 — Train

| Feature | Status | Notes |
| --- | --- | --- |
| Railroad route | Done | Lowland circuit, 2.2% ruling grade, four stations. |
| Continuously moving train | Done | Runs the loop whether or not the player is near it. |
| Persistent location | Done | Whole consist is defined by one distance-along-loop scalar. |
| Train map marker | Done | Live position and status shown on the map and HUD. |
| Teleport to train (`T`) | Done | Targets a searched standable point in a carriage's local space. |
| Multiple walkable cars | Done | Locomotive, seating, dining, bar, sleeper, suite, observation. |
| Stable movement between cars | Done | Frame handoff; verified walking 3 carriages at 97 km/h. |
| Interior doors, windows, furniture, lighting | Done | Real window openings in the bodyside showing the world go past; per-layout furnishing, ceiling lamps, gangway apertures. |
| Exterior boarding point | Done | Side doors, available when the train is stopped or slow. |

## Milestone 4 — Ground Vehicle

| Feature | Status | Notes |
| --- | --- | --- |
| Luxury car | Done | Meridian Continental. |
| Road movement | Done | Bicycle model, weight transfer, speed-sensitive steering, handbrake. |
| Entry and exit | Done | Both doors, driver and passenger seats. |
| Cameras | Done | Cockpit plus chase and wide exterior views. |
| Dashboard / instrumentation | Done | Speed, gear, grip, lights; working steering wheel. |
| Headlights and brake lights | Done | Emissive lamps plus a soft headlight. |
| Collision and reset | Done | Impact response, camera shake, `R` recovery. |

## Milestone 5 — Yacht and Helicopter

| Feature | Status | Notes |
| --- | --- | --- |
| Water movement | Done | Hull bound to the wave field; rudder authority scales with flow. |
| Yacht boarding and interior | Done | Deck, saloon and flybridge walkable; helm seat; shallow-water protection. |
| Helicopter flight | Done | Stabilised hover, attitude command, rate-based collective, ground effect. |
| Engine start sequence | Done | `E` in the pilot seat; rotors spool up before there is authority. |
| Vehicle-specific controls and UI | Done | Per-vehicle instruments, chips and contextual key hints. |

## Milestone 6 — Private Jet

| Feature | Status | Notes |
| --- | --- | --- |
| Taxi | Done | Nosewheel steering, wheel brakes, rolling resistance. |
| Take-off | Done | Emergent, not scripted: build speed, rotate as the wing starts flying. |
| Flight | Done | Lift from angle of attack, induced/parasitic drag, stall, bank-to-turn. |
| Landing | Done | Touchdown detection, impact feedback, autopilot disengage. |
| Throttle, pitch, roll, yaw | Done | Throttle is a held lever; control authority scales with airspeed. |
| Landing gear state | Done | `G`, animated retraction, drag penalty when extended. |
| Autopilot | Done | Cascaded altitude → vertical speed → pitch; holds heading and speed. |
| Cockpit, cabin, rear area | Done | Flight deck, forward lounge, mid cabin, galley and service vestibule. |
| Multiple walkable sections | Done | Straight aisle the full length, verified in flight. |
| Walk the cabin under autopilot | Done | Verified walking aft and returning at cruise in the smoke test. |
| Interior and exterior cameras | Done | Cockpit plus chase, wing and wide views. |
| Flight instruments | Done | IAS, altitude, radar altitude, throttle, vertical speed, gear. |

## Milestone 7 — Skydiving

| Feature | Status | Notes |
| --- | --- | --- |
| Aircraft exit | Done | Service door opens; its collision box is removed, which is what lets you out. |
| Freefall | Done | Quadratic drag toward terminal velocity, body steering. |
| Altitude awareness | Done | Altitude and descent-rate readout, red vignette below 350 m. |
| Parachute deployment | Done | `Q`; refused once landed, because the state no longer allows it. |
| Parachute steering | Done | Forward drive under the player's heading, flare on `S`. |
| Landing and recovery | Done | Returns to walking state on touchdown; safe reset available. |
| Detailed canopy model | Done | Ram-air canopy with elliptical planform, drooped tips and rigging lines. |

## Milestone 8 — Polish

| Feature | Status | Notes |
| --- | --- | --- |
| Lighting | Done | Time-of-day palette drives sky, sun, hemisphere and fog together. |
| Sound | Done | Fully synthesised: engines, rotor, jet, ocean, train, footsteps, wind. |
| Master volume and mute | Done | In the pause menu, applied live. |
| Improved environments | Done | City, airfield, marina, lighthouse, observatory, station platforms. |
| Vehicle and interior details | Done | Furnished carriages and jet cabin; car and yacht interiors modelled. |
| Optimisation | Done | Clipmap LOD, instancing, merged geometry, interior culling, adaptive quality. |
| Settings persistence | Done | Quality, FOV, audio, sensitivity, invert-Y, debug, saved to localStorage. |
| Documentation | Done | README covers setup, controls, architecture, assets, testing, limitations. |
| Regression testing | Done | 38 headless tests plus a full-fleet browser smoke test. |

---

## Known limitations

- **Grade-separated crossings.** Where the highway crosses the railway the two
  surfaces are averaged and settle about 6 m apart. A heightfield cannot express
  one route bridging over another. *Next step:* bridge geometry with a local
  terrain exclusion around the deck.
- **No tree collision.** Vegetation is instanced with no colliders. *Next step:*
  register trunk boxes for the nearest scatter cells only, so the collider count
  stays bounded.
- **Helicopter and yacht interiors are shallow** compared with the jet and the
  carriages — walkable, but lightly furnished.
- **Day/night is implemented but paused.** `Environment.timeScale` drives a full
  cycle; it is left at zero so the world sits in permanent mid-afternoon.
- **Single save slot**, and vehicle positions are not persisted between sessions
  — only the player's position, settings and last vehicle.
- **Lateral drift on curves.** Walking a carriage on a bend drifts you toward a
  wall, because the frame handoff preserves world heading. Arguably correct, but
  it means a long walk needs steering.
- **The jet cabin is taller than the fuselage that contains it.** The cabin needs
  2.0 m of standing headroom, so its ceiling sits at y=3.62 while the fuselage
  crown is at y=3.0 — the interior shell pokes about 0.6 m through the skin. It
  is invisible in play because the interior is culled whenever you are not
  aboard or alongside, but it is why the anti-collision beacon ended up inside
  the cabin. *Next step:* drop the cabin floor below the fuselage centreline
  rather than 0.12 m above it, which is where a real large-cabin jet puts it —
  this touches seats, doors, collision and gear, so it is not a small edit.
- **Drag look is a fallback, not an equal.** Where a browser or an embedding
  frame refuses pointer lock, free look needs the left button held. It works and
  it is tested, but it is meaningfully clumsier than mouse capture.

## Deliberate decisions

- **No third-party physics engine.** A general rigid-body engine fights the core
  requirement: re-parenting a body between simulation frames is unsupported or
  jittery in Rapier, Cannon and Ammo alike. Terrain collision is analytic and
  interiors run in local space instead. This is the reason the jet-cabin walk
  works at all.
- **Routes are searched, not authored.** Hand-placed waypoints did not survive
  procedural terrain; the first attempt ran the coast highway up a 1 000 m
  massif and needed a kilometre-long embankment to reconcile it.
- **A strict straight-aisle rule in interiors**, at some cost to realism — the
  sleeper has single berths rather than doubles — because the player walks in a
  straight line and anything in the way reads as broken controls.
- **All content is procedural.** No binary assets, nothing to license, works
  entirely offline.
