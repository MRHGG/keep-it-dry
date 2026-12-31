# KEEP IT DRY

A tiny 3D browser game about a plant, a suit, and a rain cloud that will not leave you alone.
Inspired by reels from [@elevate.gamedev](https://www.instagram.com/elevate.gamedev/) — first “my game is about keeping a plant dry, so i added a rain cloud”, then “so i added slow motion”, then “so everybody requested a cat.”

## Run it

Just open `index.html` in a modern browser (double-click it). No build step, no server, no network needed —
three.js, the font, the music-free synthesised sound effects and every model are local or generated in code.

## How to play

Carry the potted plant across the mesa tops to the golden sun pad before the cloud soaks it — 40 levels across five biomes.

| Input | Action |
| --- | --- |
| `W A S D` / arrows | Move (camera-relative) |
| `Space` | Jump (SLOW MOTION bonus: dive — CAT BURGLAR bonus: hold to hoist the pot overhead) |
| `Shift` | Hunch over the plant — most drops bounce off, but you move slower (SLOW MOTION: dive — CAT BURGLAR: hold to hoist the pot overhead) |
| Drag mouse / `Q` `E` | Orbit the camera |
| `R` | Restart level |
| `M` | Mute |
| `Esc` / `P` | Pause |

- Rain only hurts when a drop actually lands on the plant. Standing under a striped canopy or on the other side of a post keeps the plant dry.
- Falling off a mesa drops you back on the last mesa you landed on and costs 11% dryness.
- Finish with 75%+ dryness for 3 stars, 50%+ for 2, anything above 0 for 1. Stars and unlocked levels are saved in `localStorage` (`keep-it-dry-save-v1`).
- **40 levels, five biomes of 8 levels each.** Every level has its own mesa layout, canopy placement and cloud temperament; each biome gets its own sky, fog, lighting, mesa and shelter palette, distant scenery and drifting weather:

  | # | Biome | Levels | Look | Weather |
  | --- | --- | --- | --- | --- |
  | 1 | **SUNBAKED DUNES** | 1–8 | orange clay mesas, cream + orange canopies | clear |
  | 2 | **FROSTBITE RIDGE** | 9–16 | blue-grey ice mesas, white caps, blue canopies | snow |
  | 3 | **JADE JUNGLE** | 17–24 | moss-green steps, leafy towers, green canopies | fireflies |
  | 4 | **EMBER CALDERA** | 25–32 | dark basalt with glowing lava seams, red canopies | embers |
  | 5 | **STARFALL REACH** | 33–40 | violet stone, glowing teal seams, crystal spires, magenta canopies | star motes |

  The title screen shows one biome at a time: pick a biome tab (each shows how many of its 8 levels you have cleared) and jump straight to any unlocked level. Dunes keeps the eight original levels (FIRST DRIZZLE … POTHOLE); Frost re-skins the next eight (TRIPLE PLAY, COLD SNAP, ICE STEPS, RIDGELINE, LONG HAUL, SNOW SQUALL, HAIL MARY, WHITEOUT); the 24 levels after that (GREENHOUSE … STARFALL) are new, with cloud interval, burst size, spread and damage ramping up across the campaign. Saves from the 16-level version still load: early levels keep their numbers and stars.
- Two bonus challenges sit after the 40 campaign levels as slots 41 and 42 (`BONUS · SLOW MOTION` and `BONUS · CAT BURGLAR`); both are always open from the title screen. Old 16-level and 40-level saves keep their stars and progress.
- Touch devices get an on-screen joystick plus JUMP / HUNCH buttons (a single big DIVE or HOIST button in the bonus modes).

### Bonus mode — SLOW MOTION

The “slow motion” reel, playable from the blue **BONUS · SLOW MOTION** card on the title screen (always unlocked).

- The plant stays potted on a round arena instead of riding in your hand. The cloud telegraphs, then drops one big teardrop at a time straight at it — ten drops in total.
- As a drop gets close, time slows to a crawl: the drop hangs in mid-air, the camera pulls in, a **SLOW MOTION** badge lights up, and you get a few real-time seconds to react.
- `Space` or `Shift` (or the big **DIVE** touch button) launches a horizontal superman dive. Hold a direction to aim it; with no direction held you dive straight at the plant. The diving body blocks the drop — it splashes harmlessly on your back, counts as **SAVED**, and keeps the slow-mo lingering for a beat.
- A drop that gets through splashes the plant and costs 12% dryness (8 hits soak it). Block all ten and the guard earns **GUARD OF THE YEAR**; stars use the same dryness thresholds (lose at most 2 drops for 3 stars).

### Bonus mode — CAT BURGLAR

The “so everybody requested a cat” reel, playable from the orange **BONUS · CAT BURGLAR** card on the title screen (always unlocked).

- You carry the pot on a round desert arena while an orange tabby stalks you. It trots up, stops, crouches and wiggles its bottom with a **!** popping over its head, then springs at you with its paws up.
- **Hold `Shift` or `Space`** (or the big **HOIST** touch button) to lift the pot straight overhead. Hoisting slows you to about half speed, but the swipe only catches air: **TOO HIGH! / SWIPED AIR!**
- Or sprint away during the wind-up: if the cat lands out of reach you get **OUT OF REACH! / TOO SLOW!**
- If neither works, the cat chomps a leaf off the plant: **CHOMP!**, −12% plant health (the HUD meter switches to **PLANT HEALTH**) and one aloe leaf disappears. Nine bites and the plant is **EATEN!** (8 bites survived at 4% health).
- The cat gets faster, winds up for less time and rests for less time with every swipe. Survive all ten swipes and it flops down and gives up: **PLANT UNEATEN!** Stars use the same health thresholds (3★ needs 75%+ health, so at most 2 bites).
- The arena and the cat are fully procedural: a rigged low-poly tabby with jointed legs, lashing tail, flattening ears, blinking eyes and a jaw that opens for the pounce and the chomp; the character flinches, the plant dips, leaves pop off in a fixed order and green bits fly.

## Files

- `index.html` — markup, HUD, overlays, touch controls
- `style.css` — all UI styling
- `game.js` — renderer, procedural mesas / shelters / character / plant / cloud / cat, bonus modes, physics, rain, audio, game loop
- `three.min.js` — three.js r158 (UMD build, vendored)
- `fonts/fredoka-400.woff2` — display font (variable weight)
