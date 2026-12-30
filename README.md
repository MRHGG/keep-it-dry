# KEEP IT DRY

A tiny 3D browser game about a plant, a suit, and a rain cloud that will not leave you alone.
Inspired by a reel from [@elevate.gamedev](https://www.instagram.com/elevate.gamedev/).

## Run it

Just open `index.html` in a modern browser (double-click it). No build step, no server, no network needed —
three.js, the font, the music-free synthesised sound effects and every model are local or generated in code.

## How to play

Carry the potted plant across the mesa tops to the golden sun pad before the cloud soaks it.

| Input | Action |
| --- | --- |
| `W A S D` / arrows | Move (camera-relative) |
| `Space` | Jump |
| `Shift` (hold) | Hunch over the plant — most drops bounce off, but you move slower |
| Drag mouse / `Q` `E` | Orbit the camera |
| `R` | Restart level |
| `M` | Mute |
| `Esc` / `P` | Pause |

- Rain only hurts when a drop actually lands on the plant. Standing under a striped canopy or on the other side of a post keeps the plant dry.
- Falling off a mesa drops you back on the last mesa you landed on and costs 11% dryness.
- Finish with 75%+ dryness for 3 stars, 50%+ for 2, anything above 0 for 1. Stars and unlocked levels are saved in `localStorage` (`keep-it-dry-save-v1`).
- 16 levels — the four originals (FIRST DRIZZLE, GAP YEAR, TIGHT SQUEEZE, CLOUDBURST) plus twelve new ones: SUNSCREEN, ZIGZAG, DOUBLE DIP, POTHOLE, TRIPLE PLAY, SCORCHED, STONE STEPS, CATWALK, LONG HAUL, SQUALL LINE, HAIL MARY and MONSOON. Every level has its own hand-tuned mesa layout, canopy placement and cloud temperament.
- Touch devices get an on-screen joystick plus JUMP / HUNCH buttons.

## Files

- `index.html` — markup, HUD, overlays, touch controls
- `style.css` — all UI styling
- `game.js` — renderer, procedural mesas / shelters / character / plant / cloud, physics, rain, audio, game loop
- `three.min.js` — three.js r158 (UMD build, vendored)
- `fonts/fredoka-400.woff2` — display font (variable weight)
