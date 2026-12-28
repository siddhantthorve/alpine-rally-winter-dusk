# Alpine Rally: Winter Dusk

Alpine Rally: Winter Dusk is a snowy car racing game with 6 cars, including the player's. Players must drift and turn according to conditions like ice and thick snow. Built using Antigravity, this project taught me prompt engineering, testing and how to critically evaluate AI-generated output.

---

## How to Run (Zero Errors on Any Laptop!)

Because the game uses modern ES modules and locally bundled Three.js (no internet or `npm install` required), **open it via a tiny local web server** rather than double-clicking `index.html` directly (browsers block ES modules over `file://`).

### Option 1 — One-Click Launcher (Recommended for Presentation)
- **Windows:** Double-click **`PLAY.bat`** — it starts a local server and opens the game in your browser automatically.
- **macOS / Linux:** Run `./PLAY.sh` in Terminal.

### Option 2 — Terminal (Python 3)
```bash
python -m http.server 8123
```
*(On Windows, if `python` is not recognized, use `py -m http.server 8123`.)*

Then open: **http://localhost:8123/**

### Option 3 — VS Code Live Server
Open this folder in VS Code, right-click `index.html`, and select **Open with Live Server**.

---

## Controls
| Key | Action |
|-----|--------|
| `W` / `A` / `S` / `D` or Arrow Keys | Drive & Steer |
| `Space` | Handbrake / Drift (charges Turbo!) |
| `Shift` | Turbo Boost |
| `C` | Cycle Camera (`CHASE` / `CLOSE` / `BUMPER`) |
| `R` | Reset car to track |
| `M` | Toggle Audio (`SFX: ON / OFF`) |

---

## Features & Visual Effects
- **6-Car Alpine Rally Race** — Compete against 5 AI rivals to cross the checkered finish arch, with a live top-right **Standings / Ranking Board** and post-race final position summary.
- **Procedural Noise Snow & Trees** — FBM/ridged noise transforms flat terrain into wind-sculpted snow drifts, alpine ridges, rocky outcrops, and detailed multi-tiered snow-laden spruce trees.
- **Normal & Roughness Maps** — Tactile snow-bank and deep tire-rut normal relief paired with high-contrast roughness maps so powdery snow stays matte while glossy ice ruts gleam in the low sun.
- **Ambient Occlusion & Soft Shadows** — Per-vertex crown shading, grounded radial AO contact shadow discs under trees/boulders/cars, and dynamic `PCFSoftShadowMap` shadows.
- **HDRI-Style Evening Sky** — Custom GLSL golden-hour sky dome with clouds baked into a real-time `PMREMGenerator` environment map for realistic reflections.
- **Planar Reflections** — Three scenic glacial lake / meltwater spots rendered with real-time `Reflector` planar mirrors, animated ice ripples, and Fresnel blending.
- **Motion Blur & Film Color Grade** — Radial speed-weighted motion blur, dynamic FOV warp, subtle bloom, ACES filmic tone mapping, evening split toning, vignette, and fine film grain.
- **100% Self-Contained** — All Three.js v0.170.0 modules are vendored locally inside `vendor/three/`. No CDN requests or external asset links required.

---

## Project Structure
```text
├── index.html          # Main entry point, import map & HUD layout
├── styles.css          # Frosted-glass rally UI & finish overlay
├── PLAY.bat            # One-click Windows launcher
├── PLAY.sh             # One-click macOS/Linux launcher
├── src/
│   ├── main.js         # Game loop, rally physics, AI, camera & HUD logic
│   ├── noise.js        # Deterministic PRNG, value/tileable/FBM/ridged noise
│   ├── textures.js     # Procedural PBR canvas/data texture generators
│   ├── sky.js          # Evening sky shader & PMREM HDRI environment
│   ├── track.js        # Rally spline, snow road mesh, ruts, poles & finish arch
│   ├── world.js        # Terrain, distant peaks, instanced trees, AO & snowfall
│   ├── reflections.js  # Real-time planar reflection glacial lakes
│   ├── cars.js         # Rally car meshes, snow spray & tire-track decals
│   ├── postfx.js       # Bloom, radial motion blur & film color grading
│   └── audio.js        # Procedural Web Audio engine, snow/ice hiss & wind
└── vendor/three/       # Locally vendored Three.js v0.170.0 ES modules
```
