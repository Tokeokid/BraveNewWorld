# Brave New World

A single-page, dependency-free 3D open world you can explore on foot, by supercar,
helicopter, private jet and superyacht — with a six-car luxury express that runs its
transcontinental circuit in real time whether or not you are aboard.

Open `index.html` in any modern browser. Nothing to install, no build step, no network
access required (three.js is vendored in `vendor/`).

```
open index.html          # macOS
xdg-open index.html      # Linux
# or serve it:  python3 -m http.server 8000
```

---

## The world

A 6 × 6 km continent generated from a single analytic height field, so the terrain,
the player, every vehicle and the railway all agree about where the ground is.

| Region | Where | What's there |
|---|---|---|
| **Goldengrass Plains** | centre & south-east | rolling open fields, hedgerows, cattle |
| **The Ashen Dunes** | east | wind-blown dune ridges, mesas, cacti, an oasis |
| **The Aurelian Range** | north | ridged peaks to 900 m, alpine rock, permanent snow |
| **The Verdant Reach** | west | dense old forest |
| **The Long Shore** | all round | beaches, palms, headlands |
| **The Sapphire Expanse** | offshore | open ocean, a great western bay, five islands |

Built-up places: **Meridian Airfield** (1.5 km runway, hangar, control tower, helipad),
**Port Aurelia** (harbour city, container quay, cranes, lighthouse), **Wheatfield Ranch**
(barn, silo, windmill, wheat fields), **Mirage Oasis** (desert waypoint), plus roads
linking them.

Press **N** to advance the time of day — the sky, sun colour, sea, fog and the city
windows all follow it.

---

## The fleet

| Vehicle | Highlights |
|---|---|
| **Meridian One** — private jet | Full walkable cabin: cockpit, galley, forward club four, conference lounge with divan, master suite, lavatory. Real window cut-outs, airstair door, retractable gear, spinning fans. Autopilot flies a waypoint circuit while you walk about. |
| **Zephyr** — executive helicopter | Five-blade rotor, tail rotor, walkable (stooping) cabin with cockpit and club four, hover-hold. |
| **Aurelia** — 55 m motor yacht | Three walkable levels joined by companionways: lower-deck master and guest cabins, main-deck salon, dining and galley, upper-deck bridge and sky lounge, plus open aft deck, foredeck and swim platform. Rides the swell. |
| **Velar GT / Estate LWB** | Mid-engine grand tourer and long-wheelbase SUV, four-wheel terrain sampling for body pitch and roll, working steering wheel and dash. |
| **Aurelian Continental** — the train | Six walkable cars: locomotive cab and machine room, observation lounge, dining car, bar car with baby grand, sleeping car with five compartments, rear observation car with an open brass-railed platform. Walk between cars through the gangways while it runs. |

### The railway

A single 10 km closed loop: Port Aurelia → Wheatfield → Meridian Airfield → Mirage Oasis
→ along the foot of the Aurelian Range → back down the west coast. The line is surveyed
*before* the terrain mesh is generated and handed to the world as an earthworks corridor,
so the ground is genuinely cut and embanked around it, with piers where it crosses water.

The train runs its own schedule — accelerating, braking for platforms, dwelling 14 s at
each of five stations — every frame, aboard or not. Press **T** anywhere in the world to
teleport into the observation lounge, and **T** again to return to where you were.

---

## Controls

**On foot** — `W A S D` move · `⇧` sprint · `space` jump (or swim up) · `C` crouch (or dive)
· `E` board · `T` teleport to the train · `V` camera · `M` map zoom · `N` time · `H` hide help
· `esc` release the mouse

**Inside a vehicle** — walk as normal; `E` to sit in a seat or use a door; `Q` to step
outside; `J` to jump out with a parachute when airborne.

**At the controls** (`F` takes and releases them):

* Jet — `W`/`S` throttle, mouse pitch & roll, `A`/`D` rudder, `G` gear, `P` autopilot, `space` wheel brakes
* Helicopter — `W`/`S` collective, mouse cyclic, `A`/`D` pedals, `P` hover hold
* Yacht — `W`/`S` throttle ahead/astern, `A`/`D` rudder, `space` all stop
* Car — `W`/`S` accelerate/reverse, `A`/`D` steer, `space` brake, `L` lights

**Skydiving** — `space` opens the canopy, `W`/`S` glide, `A`/`D` steer.

### The set piece

Board the jet at Meridian Airfield (`E`), walk to the captain's seat (`E`), take the
controls (`F`), full throttle down the runway, and she flies herself off at about 150 kt.
Climb away, press `P` for the autopilot, `F` to release the controls and `E` to get out of
the seat — then walk the length of the cabin at 400 kt. Aft by the airstair door, `E`
opens it and steps into the sky; `space` opens the parachute.

---

## How it is put together

```
index.html          HUD, styling, script order
vendor/three.min.js three.js r150 (vendored — no CDN needed)
js/noise.js         seeded perlin / fbm / ridged noise
js/world.js         height field, biomes, earthworks corridors, sky, ocean, lighting
js/props.js         vegetation, roads, airfield, city, ranch, oasis
js/railway.js       route survey, taut-string profile, track, stations
js/interior.js      walkable-interior collision model + shared furniture builders
js/vehicles/*.js    jet, helicopter, yacht, car, train
js/player.js        five movement states, input, parachute
js/hud.js           region readout, compass, world map, instruments
js/main.js          world assembly, interaction, game loop
```

**Walkable moving vehicles.** Every interior is described in its vehicle's *local* space —
floor slabs, wall boxes, seats, triggers and gangway portals. When you are inside, your
whole physics simulation runs in that local space and the result is transformed by the
vehicle's world matrix, so a cabin behaves identically parked or cruising. Walking off the
end of a floor plan hands you back to the world with the vehicle's velocity, which is what
makes stepping off the train's rear platform work.

**Seeing out.** Interior liners are built with real holes at the windows. The outer shell
is back-face culled, so from inside it disappears and you look straight through to the
world; from outside the hull is solid.

Handy from the browser console: `BNW.goto('oasis')`, `BNW.give('yacht')`, `BNW.sitIn('helm')`.
