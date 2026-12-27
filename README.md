# Apex Horizon 3D — Infinite City & Mountain Racing (Poki-Ready WebGL2)

A pure WebGL2 (GLSL ES 3.00) + ES6 browser-native 3D racing game featuring an authentic physics core, a shared hero-grade 9-car grid (`Player + 8 Rivals`), seamless infinite **City ↔ Mountain ↔ Coastal Bridge ↔ Tunnel** highways, dynamic **Summer / Rain / Snow** weather, **17 procedural graphics & simulation systems**, and full **Poki for Developers** compliance.

> **Zero external CDNs · Zero Google Fonts · Zero external runtime requests · ~323 KB total bundle (far below Poki's 5 MB ideal budget).**

![Apex Horizon 3D — Title Screen on reflective rain-slicked city highway](docs/screenshots/title-screen.png)

---

## Screenshots

### Active Racing (9-Car Grid, Nitrous & Rain Reflections)
Full 9-car pack (`Player + 8 Rivals`), cyan nitrous shock flames, pooled rain roostertails, interior-mapped skyscrapers, and planar road reflections.

![Apex Horizon 3D — Active Racing with 9-car grid, nitrous boost, and wet asphalt reflections](docs/screenshots/active-racing.png)

### Garage & Showroom Preview
Live 3D showroom camera showcasing the shared sculpted supercar factory (`src/entities/car.js`), clearcoat PBR/IBL reflections, animated wipers, livery selector, weather selector, and driving realism toggle.

![Apex Horizon 3D — Garage and Setup Showroom](docs/screenshots/garage-showroom.png)

---

## Quick Start (Local Development)
Serve this folder over HTTP (ES6 modules require HTTP, not `file://`):
```bash
python -m http.server 8766 --bind 127.0.0.1
```
- **Player view:** `http://127.0.0.1:8766/`
- **Telemetry & Poki Inspector view:** `http://127.0.0.1:8766/?debug=1`

## Controls
| Action | Desktop | Mobile / Tablet |
|---|---|---|
| Accelerate | `W` / `↑` | Auto-Accelerate (toggleable) or `GAS` |
| Brake / Reverse | `S` / `↓` | `DRIFT` |
| Steer | `A` / `D` or `←` / `→` | `◀` / `▶` Touch Paddles |
| Handbrake / Drift | `Space` | `DRIFT` |
| Nitrous Boost | `Shift` | `N2O` |
| Manual Gears | `Q` (down) / `E` (up) | Settings → Transmission |
| Camera View | `C` (`Chase ↔ Bumper ↔ Hood ↔ Showroom`) | `CAM` HUD Button |
| High-Beams | `H` | Auto-lit in Rain/Snow |
| Reset to Road | `R` | `RST` Touch Button |
| Pause / Mute | `P` / `Esc` · `M` | Top-right HUD Buttons |

---

## Architecture & Module Map
```text
apex-horizon-3d/
  index.html                     # Responsive 16:9 / full-screen shell, modals, commented Poki SDK v2 slot
  style.css                      # Motorsport dark-slate glass UI, mobile safe-areas, reduced-motion
  src/
    main.js                      # Boot orchestrator, WebGL2 render loop, input, audio & Poki wiring
    game.js                      # RaceSessionController, Endless/Cup/Quick logic, guardrail solver
    ui.js                        # Loading, Title, Garage, Modes/Cup, Manual, Settings, Privacy & Credits
    core/
      math.js                    # System #12: Unit Quaternions, slerp, orthonormal basis & ChaseCameraRig
      carPhysics.js              # Pacejka tire model, traction circle, weight transfer, 6-speed + R, hydroplane
      audio.js                   # 5-bus Web Audio synth (RPM engine, turbo, backfire, weather tires, thunder)
      input.js                   # Unified desktop + touch input manager with preventDefault & blur safety
      storage.js                 # Versioned try/catch localStorage with Incognito in-memory fallback
      poki.js                    # Poki SDK v2 wrapper, duplicate guards, ad audio/input lock & ?debug=1 log
    net/
      racerSource.js             # Unified 9-car opponent interface (8 local bots; optional WS adapter stub)
    config/
      rivals.js                  # #02 Viper through #09 Nova builds, liveries, aero kits & AI personalities
      modes.js                   # Endless Horizon, 6-stage Grand Horizon Cup, Quick Race & 6 player liveries
    entities/
      car.js                     # Shared 5-buffer hero supercar factory (Player + ALL 8 Rivals share parity!)
      rivals.js                  # Creates 8 rival hero instances & syncs unified telemetry packets
    ai/
      racingAI.js                # Spline pursuit, overtaking, drafting, weather braking & micro-mistakes
    world/
      roadStream.js              # Deterministic infinite Catmull-Rom road corridor (5 cycling biomes)
      wfcCity.js                 # System #10: Wave Function Collapse city/village solver & instancing batches
      weather.js                 # Smooth Summer <-> Rain <-> Snow cross-fader & thunder scheduler
    terrain/
      erosion.js                 # System #1: Seeded fBM + droplet hydraulic erosion height/flow/deposition
      clipmap.js                 # System #2: Nested power-of-two geometry clipmap LOD rings + skirts
    rendering/
      shaderUtils.js             # WebGL2 GLSL ES 3.00 shader compiler & RGBA8 texture uploader
      pbrTextures.js             # System #14: Asphalt/puddles/skids, brick, carbon weave & car wear maps
      planarReflect.js           # System #15: Mirrored-camera offscreen reflection FBO + Fresnel fallback
      ibl.js                     # System #5: Procedural mipmapped cubemap IBL baker
      postfx.js                  # Systems #6/#9/#16/#17: Bright-pass bloom, blur & final composite
      worldRenderer.js           # Unified WebGL2 scene renderer
    shaders/
      atmosphere.glsl.js         # System #4: Rayleigh + Mie sky dome & storm clouds
      terrain.glsl.js            # System #3: Texture splatting (grass, mud, rock, weather snow, gully AO)
      road.glsl.js               # PBR road deck, curbs, organic rain puddles & planar mirror reflections
      water.glsl.js              # Coastal/alpine reflective water plane
      interiorMapping.glsl.js    # System #11: Tangent-space parallax 3D rooms behind city windows
      instancedProps.glsl.js     # System #13: Instanced streetlights, guardrails, gantries, pines & signs
      car.glsl.js                # Automotive PBR clearcoat, carbon, wear, IBL, LED bars & glowing rotors
      colorGrade.glsl.js         # ACES Filmic tone mapping, weather LUTs, sunbeams, speed warp & grain
      particles.glsl.js          # GPU point-sprite shader for plumes, sparks, flames & precipitation
    vfx/
      tireVfx.js                 # Systems #7/#8: Zero-GC pooled spray/smoke/powder/flames/rain/snow
  tests/                         # Automated Node verification suites (stage1..stage5c, 39 assertions)
```

---

## All 17 Graphics & Simulation Systems
1. **Hydraulic Erosion** — `src/terrain/erosion.js` (22,000 droplets carving ridges, valleys, gullies & cones)
2. **Geometry Clipmaps** — `src/terrain/clipmap.js` (5 nested LOD rings, 768 m horizon radius, seam skirts)
3. **Texture Splatting** — `src/shaders/terrain.glsl.js` (grass, alluvial mud, cliff rock, dynamic weather snow)
4. **Rayleigh Scattering** — `src/shaders/atmosphere.glsl.js` (Summer, Rain overcast, Snow icy haze + Mie sun)
5. **Image-Based Lighting (IBL)** — `src/rendering/ibl.js` (live mipmapped cubemap wrapped on all 9 cars)
6. **Volumetric Light / Sunbeams** — `src/shaders/colorGrade.glsl.js` (screen-space crepuscular rays)
7. **Weather Tire VFX** — `src/vfx/tireVfx.js` (drift smoke, rain roostertails, snow powder, sparks)
8. **Exhaust Backfire & Nitrous Flames** — `src/vfx/tireVfx.js` (cyan nitrous shock cones + shift-bang pops)
9. **Slipstream & Speed Warp** — `src/shaders/colorGrade.glsl.js` (velocity-gated radial warp + draft drag cut)
10. **Wave Function Collapse (WFC)** — `src/world/wfcCity.js` (`< 2 ms/chunk` connected city/village grids)
11. **Interior Mapping** — `src/shaders/interiorMapping.glsl.js` (anti-aliased 3D parallax rooms in skyscrapers)
12. **Quaternion Vehicle Orientation** — `src/core/math.js` (gimbal-lock-free chassis & damped chase camera)
13. **Procedural Instancing** — `src/world/wfcCity.js`, `src/shaders/instancedProps.glsl.js` (low draw calls)
14. **Procedural PBR Textures** — `src/rendering/pbrTextures.js` (asphalt, puddles, brick, carbon, car wear)
15. **Planar Reflections** — `src/rendering/planarReflect.js` (mirrored camera pass for wet roads & water)
16. **HDR Emissive Bloom** — `src/rendering/postfx.js` (half-res bright-pass + separable Gaussian blur)
17. **Cinematic Color Grading** — `src/shaders/colorGrade.glsl.js` (ACES Filmic + per-weather LUTs + grain)

---

## Optional Multiplayer Note (`src/net/racerSource.js`)
For strict Poki compliance (zero external requests), the game launches with **8 human-like local AI bots** filling the 9-car grid. To connect a custom server outside Poki's sandbox, implement the same `{ getRacers(), update(dt, ctx), setWeather(w) }` contract emitting `createRacerPacket()` objects—no rendering or physics changes required.

---

## Poki Inspector Upload Checklist
1. Uncomment the official Poki SDK v2 tag in `index.html`:
   ```html
   <script src="https://game-cdn.poki.com/scripts/v2/poki-sdk.js"></script>
   ```
2. Verify bundle size (**~323 KB**, excludes `tests/` when zipping for portal upload — omit `tests/` from the submission zip).
3. Test with `?debug=1` in **Poki Inspector**:
   - `gameLoadingFinished()` fires once when the Title screen is interactive.
   - `gameplayStart()` and `gameplayStop()` alternate strictly (duplicate calls blocked automatically).
   - `commercialBreak()` (Restart / Main Menu) and opt-in `rewardedBreak()` (Full Nitrous Tune / Endless `+28s` Continue) mute audio and lock input until `.finally()`.
   - Ad-blocker mode: blocked SDK resolves safely to mock fallback and remains 100% playable.
   - Incognito mode: blocked `localStorage` falls back cleanly to in-memory storage with zero crashes.
4. Verify responsive framing at `640×360`, `836×470`, `1031×580`, `1280×720`, `1920×1080`, and mobile portrait/landscape.
5. Confirm **zero external URLs**, zero competing ads, zero IAP, and zero outbound links.
