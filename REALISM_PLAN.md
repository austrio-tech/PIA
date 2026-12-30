# Realism plan for the game

How the game in `/play/<slug>` got its look: what it was before, what the code does now, what was left out and why, and what it may cost.
Missions 01 (a vault building) and 02 (a launch complex) share one engine, `lib/game/engine.ts`.

Test PC: Intel UHD graphics (i7-10510U), window 1366x768.

## Now: the game before this work

- three.js 0.188, drawn straight to the screen, with no effects after the picture was drawn.
- Surfaces were painted in code only: no photographs, no bumps, no reflections.
- People were made of many small loose parts.

| Where | Frames per second | Draw calls |
|---|---|---|
| Mission 01, at the start | 49 | 550 |
| Mission 02, at the silo glass | 31.5 | 222 |

three is now 0.185.1, because the library `postprocessing` needs a version below 0.188.

## Do: what was built, in order

Tiers: **low**, **medium** (the default) and **high** are the player's Graphics setting. "All" means every tier.

| # | Step | Effect | Object and file | Tier |
|---|---|---|---|---|
| 1 | Fewer draw calls | Room for everything below. A person's parts are baked into one piece per joint, about 12 calls each instead of about 60. Fixed parts that share a material are merged. Walls, crates and silo sides are instanced | `bake()` in `people.ts`; `pack()`, `build()` and `silo()` in `engine.ts` | All |
| 2 | Film colours | ACES tone mapping, exposure 1.25. Bright things fade to white instead of clipping | `Finish` in `look.ts`; exposure in the `Game` constructor | All |
| 3 | Light from the surroundings | Steel, paint and glass reflect a soft room. The room is made in code (`RoomEnvironment`), so there is nothing to download | `Finish` constructor in `look.ts`, strength 0.32 | Medium, high. Low gets a little more plain light instead |
| 4 | Photographed surfaces | Colour, bumps and roughness from real plaster, concrete, steel and wood. Wall, floor, ceiling and door colours are still painted in code, with the photograph worked in. The crates use the wood photograph itself | `loadLook()`, `photo()`, `picture()` in `textures.ts`; `mats` in `build()`; vault door in `door()` | All |
| 5 | Crates with real shape | Planks set back in a frame of beams, instead of a plain box | `crateShape()` in `engine.ts` | All, if the photographs load |
| 6 | Real people | Three soldiers in helmet and vest, and a masked agent, with bones and motion-captured walking and talking, from Microsoft Rocketbox (MIT). Meta's human model (MHR) was checked: free to use, but a bare body without clothes, hair or movements. If the files don't load, the older figures made in code are used | `people.ts`, `public/game/people/`; made by `_instructor/game_lab/people/` | All |
| 6b | Faces | The guards blink, and jaw, lips and mouth corners follow the voice clip: how loud it is and which tones are in it, 60 times a second | `mouth()` in `sound.ts`, `mimic()` in `people.ts` | All |
| 7 | Soft-edged torch shadows | Walls, doors, crates and pillars stop the torchlight. Low: 1 torch, 512 px shadow map, guards cast no shadow. Medium: 1 torch, 1024 px, guards cast shadows. High: 2 torches | `torches` and `setQuality()` in `engine.ts` | All |
| 8 | Torch beams in the air | A see-through cone that ends where it meets a wall, floor or ceiling. High shows two beams, the others one | `beam()` and `shine()` in `engine.ts` | All |
| 8b | Night vision | The building's lights are off. The goggles add a soft light of their own and turn the picture into bright green, with some grain. Low does it in the last colour step, without an extra effect | `night.ts`; `light()` in `engine.ts` | All |
| 9 | Shadow in corners | Ambient occlusion with N8AO, radius 0.9 m, half size. Tried on Medium and taken out: it cost 9 of 31 frames a second | `set()` in `look.ts` | High |
| 10 | Glow | Bloom, only on things brighter than 1.25: lamps, lit windows, the sun, the scan line | `set()` in `look.ts`; bright colours in `engine.ts`, `sky.ts`, `films.ts` | Medium, high |
| 11 | Lens finish | Smooth edges (SMAA), a little film grain (0.05) and slightly dark picture corners. Low has no SMAA: it has the browser's own edge smoothing only if the game was opened on Low | `set()` in `look.ts` | Medium, high |
| 12 | Rocket paint | A clear coat over the white paint | `paint` in `rocket.ts` | All |
| 13 | Heat shimmer | The air shakes around the engines, only while they burn | `HeatHaze` in `haze.ts`; switched on by `fly()` in `films.ts` | Medium, high |
| 14 | Fire and smoke | Two soft flames drawn by a small shader (`plume()` and `burning()`: bright in the middle, streaming, fading at the end), a flickering light and 90 smoke pictures that spread out above the silo | `fly()` in `rocket.ts`; `smoke()` in `textures.ts` | All |
| 15 | The world outside | The launch site, clouds, the curved Earth with town lights, the band of air, sunrise and stars. All made in code, and shown only during the flight. Grey mist hides the swap from launch site to Earth | `Sky` in `sky.ts` | All |
| 15b | Satellite | The nose opens in two, a satellite in gold foil slides out and unfolds eight solar panels and a dish | `satellite.ts` | All |
| 16 | Gold vault picture | Gold blocks build the picture the student unsealed, line by line | `breakIn()` in `films.ts` | All |

## Skip: what is not used

| Effect | Why not |
|---|---|
| Displacement (real bumps in the surface) | Needs many more triangles. Indoor walls and floors are flat, and normal maps give enough relief |
| Parallax mapping | Costs several texture reads per pixel on walls that fill the screen: too much for this graphics chip |
| Foliage, grass and trees | Both missions are indoors, and the launch site is seen at night from high up |
| Leaf translucency | There are no leaves |
| Water flow | There is no water in either level |
| Water ripples | Same: no water |
| Cascaded shadows | They are for sunlight over long distances. The rooms are lit by lamps and torches, and the sun in the flight casts no shadow |
| Soft particles | The smoke pictures don't fade where they meet a wall. That needs an extra depth read, and the smoke is seen for only a few seconds |
| Height fog | Only plain distance fog is used. The floors are flat and all on one level, so fog by height would hide guards for little gain |
| Volumetric smoke | Stepping through real smoke volumes is too slow on built-in graphics. Smoke pictures do the job |
| God rays | Light shafts over the whole picture need another pass, and there is no sun indoors. The torches have their own beam shape |
| Live reflections | Mirrors or cube cameras draw the scene again. The one fixed room reflection from step 3 is enough |
| Motion blur | It smears the picture just when the player turns to look for a guard, and it costs another pass |
| A physics library | Walking only needs a circle that slides along squares: `move()` in `world.ts` |
| A pathfinding library | The map is a small grid: `route()` in `world.ts` finds the way |

## Speed: ten techniques, checked one by one

The game has 6 guards per mission, no bullets and no crowds, and it is limited by light per pixel, not by the number of things. So most of these have nothing to do here.

| Technique | Verdict | Why, or where |
|---|---|---|
| Prepare every shader first | **Done** | `warm()` in `engine.ts` builds and draws everything behind the loading screen. `warmFlight()` builds the flight's shaders in the background once the last station is open; the countdown board waits for them |
| Occlusion culling | **Done** | `inSight()` in `world.ts` finds the squares the camera can see; `cull()` leaves out desks, doors, lamps, cameras and guards that walls or closed doors hide |
| Frustum culling | Had it | three.js does it for every object |
| Object pooling | Had it | Guards are made once while loading and never die; the 90 puffs of smoke are reused |
| Lighter models far away | No | At most about 90,000 triangles a picture, shadows included. The longest view is 40 m and mostly fog |
| Voice limiting | No | Guards make no sound of their own while they walk. One voice plays at a time: a new one stops the last |
| Continuous collision for bullets | No | No bullets. Nobody walks further than 23 cm between two pictures, and walls are 2 m thick |
| One flow field for all enemies | No | Guards walk fixed rounds; a way is only looked up when one hears or sees something |
| Spatial grid | No | 6 guards never look at each other. Walls are already looked up by square |
| Animation textures for crowds | No | Never more than 6 people |

| Measured, Medium | Before | After |
|---|---|---|
| Mission 02, longest freeze in the ending, first visit | 9.2 s | 0.4 s, at the cut from the board |
| Mission 01, longest freeze in the ending, first visit | 0.6 s | 0.13 s |
| Mission 01, start: triangles / drawing calls | 189,767 / 265 | 42,831 / 75 |
| Mission 02, room 3: triangles / drawing calls | 63,225 / 205 | 38,137 / 142 |
| Mission 02, silo glass: triangles / drawing calls | 86,391 / 191 | 86,207 / 181 (nearly everything really is in sight) |

953 views were drawn with and without the hiding: not one dot differed. Frames per second hardly changed, since the hidden things were never what cost the time.

## Budget

- **Goal:** 40 or more frames per second on Medium, on the test PC, while walking.
- **Few real lights.** 3 moving lamp lights on Low and Medium, 6 (mission 02: 4) on High, always placed at the nearest lamps. The other lamps only look bright.
- **Sharpness:** at most 0.85 screen pixels per page pixel on Low and Medium, 1.75 on High.
- **What was cut to get there** (measured one by one): ambient occlusion, a sixth of the sharpness, half the lamps, the second torch, shiny window panes. All stay on High. Keep the photographs: they cost little once loaded.
- **Automatic step down.** While walking, each frame slower than 34 ms (about 29 a second) adds one to a counter, and each faster one takes two off. Above 90,
  High becomes Medium, or Medium becomes Low. It never goes up by itself. The player's saved choice is not changed, so the next visit starts there again.
  It doesn't run during films. A PC that stays between 29 and 40 frames keeps its setting: the player can lower it in the menu.
- **Guards must stay easy to see.** This is a stealth game, so looks never win over fairness. Check after every change to light, fog, grain or bloom:
  the pale strip on the back, the glow on the floor in front of guards and cameras, and the torch beam. The floor glow is the same on all three settings.
  It starts 1.7 m ahead of the guard, where a torch held out straight meets the floor. At night the faintest glow is made bright, so glows need a soft rim (`glow()` in `textures.ts`).

## Downloads

Everything is served from the site, except Python itself. Sizes are the files as stored.

| Asset | Files in `public/game/look/` | Size | Licence |
|---|---|---|---|
| Painted plaster wall | `wall-color`, `wall-normal`, `wall-rough` | 357 + 227 + 7 KB = 591 KB | CC0, Poly Haven |
| Worn concrete floor | `floor-color`, `floor-normal`, `floor-rough` | 69 + 54 + 50 KB = 173 KB | CC0, Poly Haven |
| Metal plate | `steel-color`, `steel-normal`, `steel-rough` | 30 + 11 + 20 KB = 61 KB | CC0, Poly Haven |
| Wood planks | `wood-color`, `wood-normal`, `wood-rough` | 88 + 80 + 16 KB = 184 KB | CC0, Poly Haven |
| Dry ground, metal sheets, asphalt (mission 02 only) | `ground-*`, `sheet-*`, `asphalt-color` | 92 KB | CC0, Poly Haven |
| **All surfaces** | 17 WebP files | **1.1 MB** | Links in `LICENSES.txt` |
| People: three guards and the agent | `public/game/people/*.glb` | 4.1 MB | Microsoft Rocketbox, MIT: keep `LICENSES.txt` with them |
| English voices | `public/game/voice/en/` | 1.7 MB | Kokoro, Apache-2.0 |
| Arabic voices | `public/game/voice/ar/` | 1.9 MB | OmniVoice, CC-BY-NC: replace before the site has ads or fees |

- All 12 surface files load on every setting, Low too. If one is missing, the game uses only the painted surfaces.
- No downloads for the reflections, sky, smoke, flames, the agent's arm, rocket, card or sound effects: they are made in code.
- Libraries: three 0.185.1 (MIT), postprocessing 6.39.6 (Zlib), n8ao 2.1.2 (CC0). Loaded only on the play page.
- Python (Pyodide, about 9 MB, from the jsdelivr CDN the first time) was there before this work.

## Results

Same PC, same window, same places as before. Draw calls now count every pass of a picture, shadows and effects too, so they
can't be compared one to one with the numbers from before.

| Where | Before | Low | Medium | High |
|---|---|---|---|---|
| Mission 01, start: frames per second | 49 | 60 | 50-58 | 21 |
| Mission 01, start: draw calls | 550 | 55 | 75 | not measured again |
| Mission 02, silo glass: frames per second | 31.5 | 60 | 32-47 | 18 |
| Mission 02, silo glass: draw calls | 222 | 161 | 181 | not measured again |

- With the real people, the arm screen and the radio (2026-12-29): Medium 50 (mission 01) and 54 (mission 02 at the glass), 75 and 168 draw calls. No measurable cost.
- With night vision, the soldiers and moving faces (2026-12-30): Low 60, Medium 49 (mission 01) and 52 (mission 02 at the glass), High 25 and 18. No measurable cost on Medium.
- Fixed then: after each catch a second drawing loop kept running, so the game got slower and slower (17 ms a picture, 175 after six catches). Now it stays the same.
- 60 is the screen's own limit. The PC had other programs open, so numbers move by some 10 frames from run to run.
- **High is for a PC with a real graphics card.** On the test PC it is too slow, and the game turns itself down.
- **Medium in mission 02 is below the goal at the glass** in some runs: it looks at the whole silo and the rocket at once. Low is there for that.
- Torchlight was checked at every step of every guard's round, on all three settings, with 0 to 7 doors open: no point of light lies behind a wall.

## Second round (2026-12-30): short films and the things that looked least real

The films follow the "now" list in `_instructor/briefings/002_game_script.md`. No download, no new library, no new text on the screen.

### Films

| # | What the player sees | Where |
|---|---|---|
| 1 | HQ's last line in mission 01 is finished: it used to stop after 4.9 of 9.9 seconds. Meanwhile the camera goes in on the name plate. It waits for the voice at most 18 seconds | `breakIn()`, `finale()` |
| 2 | After each lock: the rocket part goes in, or the wires connect, then the door opens (2.2 to 3.5 s, once). The door's sound comes with the picture | `reveal()`, `release()` |
| 3 | At a new mission the lights go out, then the goggles come on (3.4 s, once) | `lightsOut()` |
| 4 | Lantern raises its dish, swings it round, stops dead, and an amber lamp starts to knock. The orbit shot is 5 s longer | `satellite.ts`, `ORBIT` |
| 5 | The launch poll starts in the dark; the building's lights come on after the seventh GO | `liftOff()` |
| 6 | The guard lies still, and the agent breathes out | `putToSleep()` |
| 7 | The guard's lunch break is heard through the door | `quiet()`, `leaves()` in `sound.ts` |
| 8 | A hacked camera is seen from close by, nods once and beeps (2.6 s instead of 1.6) | `lowerArm()` |
| 9 | One guard shakes his head at the line about nobody telling him anything, the other tilts his | `askedByGuard()` |
| 10 | Replay camera 6 is longer: the guard stops level with the hidden agent, looks away, walks on | `breakIn()` |
| 11 | The picture shakes at lift-off, less and less with distance. Off when the computer asks for less motion | `fly()` |

Progress is saved before each film. None runs after a catch, a pause or a reload.

### What looked least real, and what was done

| Problem | Now | Where |
|---|---|---|
| Nothing touched the floor, everything seemed to float | Soft dark rims under crates, pillars, desks, walls and guards, worked out once and drawn in one call. Walls are darker near floor and ceiling | `contact.ts`, `corners()` in `textures.ts` |
| Pillars were plain grey tubes | Concrete with mould lines, stains, a stripe and a worn warning band | `pillar()` in `textures.ts` |
| The rocket's fire was three hard cones | Soft streaming flames | `rocket.ts` |
| The silo was flat and too bright | Riveted, streaked steel sheets at their real size, and less light during the launch | `sheets()`, `silo()`, `fly()` |
| The light over the next desk hid its screen in night vision | It fades upwards and is weaker with the goggles on | `marker()` in `engine.ts` |

Also: crates differ a little in colour, the air duct is made of sheets, and the launch board leaves room for the subtitle above it.

**Light through walls:** the moonlight in the silo reached rooms that can't see the silo, and lamps of a neighbouring room could light this one. Now the moonlight is off unless the silo is in
sight, and only lamps on a square in sight get a real light. One case is left: with a door open, a lamp seen through the doorway still has no shadow, so it can also light a little of the wall beside it.

### Tried or thought of, and left out

| Idea | Why not |
|---|---|
| Smoke trail behind the rocket | Big see-through pictures on top of each other are what this graphics chip is slowest at |
| Shadows for the silo's moonlight | A lamp that shines all round needs the scene drawn six more times |
| Ambient occlusion on Medium instead of the dark rims | Tried in the first round: 9 of 31 frames a second |
| Mission 02's own "caught" scene | Planned for later |

### Speed

Frames per second in the eight rooms, same PC, same window, guards walking.

| Where | Before | After |
|---|---|---|
| Mission 01 rooms, Medium | 36-56 | 60 (an earlier run: 34-55) |
| Mission 02 rooms, Medium | 38-60 | 42-60 (earlier runs: 23-60 and 43-60) |
| Mission 01 rooms, Low | 60 | 60 |
| Mission 02 rooms, Low | 42-60 | 60 |
| Mission 01 ending, Medium | 41-59 | 37-60 (two earlier runs: 26-53) |
| Mission 02 ending, Medium | 41-60, slowest at the launch pad | 32-54 up to the climb, then not measured again; earlier runs 36-60 for the whole flight |

- The PC had other programs open, and the same room differed by up to 30 frames between two runs. So this shows that nothing became clearly slower in the rooms, not that they became faster.
- The dark rims switched on and off in one session, in turn: no difference (three pairs, each within 3 frames).
- The launch pad gave 32-37 in the last run, 36-43 in the runs before it, and 41-43 before this work. It may be a little slower now; that is within what this PC does by itself.
