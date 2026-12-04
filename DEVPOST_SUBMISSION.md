# Devpost Submission — GearTrain Daily

## Project Name
**GearTrain Daily**

## Tagline (<= 60 chars)
Daily Swiss horology gear-mesh & torque-ratio puzzle on Reddit

## Links
- **GitHub Repository:** `https://github.com/cocvn157/geartrain-devvit`
- **Live Playable Demo (GitHub Pages):** `https://cocvn157.github.io/geartrain-devvit/`
- **Demo Video (1280x720 H.264 MP4):** `https://cdn.jsdelivr.net/gh/cocvn157/geartrain-devvit@media/geartrain-demo.mp4`
- **Hero Screenshot:** `https://raw.githubusercontent.com/cocvn157/geartrain-devvit/main/demo/screenshot.png`

---

## Inspiration

Most daily web puzzles test vocabulary or color matching, while mechanical spatial puzzles rarely fit into a crisp 60-second daily Reddit feed ritual. **GearTrain Daily** draws inspiration from Swiss Geneva watchmaking drafting sheets: every UTC day presents a precision `12x8` milled brass movement plate with ruby jewel bearings, a live rotating mainspring drive, and two escapement wheels demanding exact rotational speeds (`30`, `40`, `60`, `90`, `120`, or `180 RPM`) and spin directions (`CW` or `CCW`).

When prototyping pure single-plane gears, we immediately encountered a real physics constraint: in a single planar chain, intermediate idler tooth counts cancel out (`rpm_out = (-1)^k * rpm_in * (N_in / N_out)`). Incorporating authentic **2-tier horology**—Lower Brass plate, Upper Heat-Blued Steel bridge, and rigid **24/12 Coaxial Step** gears—turned that physics law into the core daily puzzle mechanic.

## What It Does

- **Daily Horology Caliber (UTC Seeded):** Every player on Reddit solves the exact same verified daily movement plate (`10–12` ruby jewel bearings, `6–8` gears in the watchmaker tray, certified optimal `par` between `4` and `6`).
- **Real Euclidean Meshing & 2-Tier Clearance:** Gears mesh at exact integer distances `r1 + r2` (`12T` `r=1`, `24T` `r=2`, `36T` `r=3`), including Pythagorean `(3, 4, 5)` diagonals for `36T–24T` trains. Upper blued-steel wheels pass cleanly over lower brass rims while respecting vertical spindle arbor clearance.
- **Coaxial Ratio Stepping:** Crossing Brass (`24T`) → Steel (`12T`) on a `24/12 Coaxial` spindle halves speed (`÷2`); crossing Steel → Brass doubles speed (`×2`).
- **Exact Rational Velocity Engine & Mechanical Jam Detection:** All gear speeds propagate via GCD-reduced rational arithmetic (`num / den`) with zero floating-point drift. Conflicting velocity paths or odd-length loops trigger an instant **Mechanical Jam** that freezes the train and highlights the exact clashing pair.
- **Smooth Interlocked SVG Gear Animation:** Procedural involute-style toothed SVG gears rotate via `requestAnimationFrame` at speeds proportional to their exact rational RPM, with BFS phase-locking so meshed teeth visually interlock tooth-into-valley at every frame.
- **Exact Par Solver & Live Hints (`H`):** A complete frontier-BFS solver certifies every daily caliber's global minimum gear count and drives live hints from any board state—detecting jams, pruning off-track decoys, or pointing to the next optimal ruby jewel.
- **Full Reddit Devvit Community Loop:** Built on `@devvit/web@0.15.6` with Redis-backed daily streaks, guild standings, medal distributions (`Gold` / `Silver` / `Bronze`), user streak flair updates, moderator post-creation menu action, and spoiler-free emoji-free comment scorecards (`GearTrain Daily 2026-12-04 | 4/4 GOLD | 0 jams | 28s`). Includes a 7-day archive and unlimited Practice calibers.

## How We Built It

1. **Shared Horological Engine (`src/shared/`):**
   - `rational.ts`: Exact GCD-reduced rational arithmetic (`Rational = { num, den }`), exact velocity transfer (`-rpm * srcTeeth / dstTeeth`), and tabular formatting.
   - `engine.ts`: Squared Euclidean clearance checks (`lower-tooth`, `upper-tooth`, `arbor`), exact BFS velocity propagation, mechanical jam detection, tray budget enforcement, and spoiler-free scorecard generation.
   - `solver.ts`: Complete frontier-growing BFS minimum-gear solver (`solveMovement`) plus live recovery hints (`computeLiveHint`).
   - `generator.ts`: Deterministic Mulberry32 watchplate synthesizer that builds branching 2-tier movements, adds plausible decoy jewels, and certifies every generated plate through `solveMovement` (`par in [4, 6]`, coaxial step required, non-trivial target speeds).
2. **Reddit Devvit Server (`src/server/`):**
   - Express server (`@devvit/web/server`) with `/api/init`, `/api/puzzle/:date`, `/api/leaderboard/:date`, `/api/hint`, `/api/submit` (re-validates every submitted placement server-side against physics and tray stock to prevent spoofed clears), `/api/share-comment`, `/internal/on-app-install`, and `/internal/menu/post-create`.
3. **Geneva Horology UI (`src/client/`):**
   - React 19 + Vite + `IBM Plex Sans` / `IBM Plex Mono` (`tabular-nums`) + `lucide-react` on a disciplined 4px grid. Designed around a single-frame `1280x720` drafting layout that adapts cleanly to Reddit `tall` feed embeds.
   - `WatchPlate.tsx` drives smooth SVG `<g transform="rotate(...)">` updates directly via refs so gears spin smoothly at 60 FPS with minimal CPU overhead.

## Challenges We Ran Into

- **Planar Idler Cancellation:** Realizing early that single-plane gears cannot multiply or divide torque mid-train led directly to the 2-tier Brass / Blued-Steel Coaxial architecture, which proved both physically accurate and deeply strategic.
- **Hidden Decoy Shortcuts:** Placing decoy ruby bearings occasionally introduced unintended shorter paths around the intended backbone. Running the exact complete BFS solver on the final plate during generation guarantees that the stamped `par` is always the true global minimum—and runs across 60 consecutive UTC days in under 0.7 seconds.
- **Visual Tooth Interlocking at Arbitrary Angles:** Ensuring teeth mesh valley-to-peak across both orthogonal axes and `(3, 4, 5)` diagonals required deriving the exact angular phase lock relation `(alpha - phi_u)*N_u + (alpha + 180 - phi_v)*N_v = 180 (mod 360)`.

## Verification & Test Coverage

- **TypeScript:** `npx.cmd tsc --noEmit` — `0` errors (`strict: true`, `noUnusedLocals`, `noUnusedParameters`).
- **Vitest:** `73/73` passing tests across 5 suites (`rational-engine`, `solver`, `generator` including a **60-day consecutive UTC stress sweep**, `server` Express + Redis routes & anti-cheat, and `ui` jsdom gameplay).
- **Production Builds:** Both `npm.cmd run build` (Devvit client `dist/` + server `dist-server/index.cjs`) and `npm.cmd run build:pages` succeed with `0` errors.
- **Headless Chrome Verification:** Verified at `1280x720` via Playwright (`scrollWidth: 1280`, `scrollHeight: 720`, `0` console errors, `0` page errors).

---

## Copy-Ready Reddit Devvit Publish & Playtest Steps

Run these commands inside `C:\Users\NITRO\.gemini\antigravity\scratch\reddit-geartrain-devvit`:

```powershell
# 1. Authenticate with your Reddit developer account (one-time)
npx.cmd devvit login

# 2. Build both the client webview (dist/) and Devvit Express server (dist-server/index.cjs)
npm.cmd run build

# 3. Upload the GearTrain Daily app bundle to Reddit Devvit
npx.cmd devvit upload

# 4. Launch live playtest inside your test subreddit (replace with your subreddit name)
npx.cmd devvit playtest r/YOUR_TEST_SUBREDDIT
```

Inside your test subreddit, use the moderator menu action **"Create GearTrain Daily Post"** (or let `onAppInstall` create the initial post automatically) to launch the interactive daily watch movement directly inside a Reddit post.
