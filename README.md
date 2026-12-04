# GearTrain Daily

**Tactile Swiss Horology Daily Gear-Mesh & Torque-Ratio Puzzle for Reddit Devvit**

- **Live Playable Demo:** https://cocvn157.github.io/geartrain-devvit/
- **Demo Video (1280x720 H.264):** https://cdn.jsdelivr.net/gh/cocvn157/geartrain-devvit@media/geartrain-demo.mp4
- **Repository:** https://github.com/cocvn157/geartrain-devvit

![GearTrain Daily active watch movement plate](demo/screenshot.png)

## How It Works

Each UTC day unlocks a verified Swiss watch movement caliber on a `12x8` integer baseplate with `10–12` ruby jewel bearings, `1` fixed Mainspring Drive pinion spinning at `+60 RPM CW`, and `2` fixed Target Escapement wheels stamped with exact target speeds (`30`, `40`, `60`, `90`, `120`, or `180 RPM`) and rotation directions (`CW` / `CCW`).

- **Exact Euclidean Meshing:** Gears on the same plane mesh when center-to-center distance equals `r1 + r2` (`12T` `r=1`, `24T` `r=2`, `36T` `r=3`), including Pythagorean `(3, 4, 5)` diagonals for `36T–24T` trains. Overlapping teeth or spindle arbor hits are blocked cleanly before placement.
- **2-Tier Watchplate & Coaxial Step Ratios:**
  - **Lower Plane (Brushed Brass):** `12T Brass Pinion` (`1`) and `24T Brass Wheel` (`2`).
  - **Upper Bridge (Heat-Blued Steel):** `24T Steel Bridge` (`3`) passes cleanly over lower brass wheel rims without colliding on the lower plane.
  - **Coaxial Compound (`24/12 Coaxial Step`, key `4`):** Rigidly pins a `24T` lower brass wheel to a `12T` upper steel pinion on the same jewel arbor. Stepping **Brass → Steel** divides speed by `2` (`÷2`); stepping **Steel → Brass** multiplies speed by `2` (`×2`).
- **Exact Rational Physics & Mechanical Jams:** Velocity propagation runs in exact GCD-reduced rational arithmetic (`num / den`, zero floating-point drift). If two gear paths drive the same jewel at conflicting speeds or directions (such as an odd-length loop), the train locks in a **Mechanical Jam** with crimson conflict markers until resolved.
- **Solver-Certified Daily Par & Live Hints:** Every daily movement is synthesized deterministically from its UTC date (`Mulberry32`) and certified by a complete frontier-BFS minimum-gear solver (`par` guaranteed in `[4, 6]`). Press `H` at any time for an exact live hint—including jam recovery or off-track pruning.

## Reddit Devvit Architecture (`@devvit/web@0.15.6`)

- **Shared Deterministic Core (`src/shared/`):** `rational.ts`, `types.ts`, `engine.ts`, `solver.ts`, `generator.ts` shared across client and server for authoritative verification.
- **Devvit Server (`src/server/`):** Express server wired to `@devvit/web/server` (`redis`, `reddit`, `context`) exposing `/api/init`, `/api/puzzle/:date`, `/api/leaderboard/:date`, `/api/hint`, `/api/submit` (server-side physics & tray budget verification), `/api/share-comment`, `/internal/on-app-install`, and `/internal/menu/post-create`.
- **Standalone Fallback (`src/client/api.ts`):** Gracefully falls back to local persistence (`localStorage` streaks, 7-day archive, Practice calibers, and benchmark guild standings) when opened outside Reddit on GitHub Pages.

## Local Development & Verification

```powershell
npm.cmd install
npx.cmd tsc --noEmit
npx.cmd vitest run
npm.cmd run build
npm.cmd run build:pages
```

## Deploy to Reddit Devvit

```powershell
npx.cmd devvit login
npm.cmd run build
npx.cmd devvit upload
npx.cmd devvit playtest r/YOUR_TEST_SUBREDDIT
```

## License

MIT — see [LICENSE](LICENSE).
