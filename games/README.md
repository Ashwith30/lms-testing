# Cognitive Arcade

Six cognitive puzzle games with a shared launcher, individual game URLs, and a static build. See [DESIGN.md](DESIGN.md) for the visual system and gameplay presentation.

## Included Games

1. **Axiom Grid — Inductive Challenge** (`apps/inductive`) — 6-minute adaptive inductive reasoning assessment across 3 levels.
2. **Deductive Grid** (`apps/deductive`) — Constraint-verified deductive symbol grids with practice and 6-minute test modes.
3. **Switch Challenge** (`apps/switch`) — 6-minute symbol permutation challenge across three levels and six puzzle formats.
4. **Motion Challenge** (`apps/motion`) — 600 original sliding-block puzzles plus solver-checked procedural boards, with four practice difficulties and a three-level timed challenge.
5. **Grid Challenge** (`apps/grid-digit`) — Working memory and symmetry assessment with 1-minute practice and 6-minute test modes.
6. **Digit Challenge** (`apps/grid-digit`) — Left-to-right arithmetic equation puzzles using unique digits 1–9.

## Game flow

Each game opens with a short How to play section and separate Practice and Start challenge buttons. Every timed challenge starts at Level 1 and advances after at least three successful attempts out of four at the current level. A missed block starts a fresh block at the same level. Level 3 is the highest level.

Questions advance without a fixed quota. Games skip previously shown questions across practice and timed play in the current tab, including on reload when session storage is available. Motion remembers dealt boards locally and generates new ones after the original set runs out.

## Folder Structure

```text
cognitive-games-hub/
├── apps/                  # Source code for each game
│   ├── inductive/
│   ├── deductive/
│   ├── switch/
│   ├── motion/
│   └── grid-digit/        # Hosts both Grid Challenge & Digit Challenge
├── hub/                   # Unified launcher UI (HTML/CSS/JS)
├── shared/                # Arcade tokens and original preview art
├── scripts/
│   ├── build-all.mjs      # Builds all Vite apps and assembles dist/
│   └── serve.mjs          # Zero-dependency local static server for dist/
├── dist/                  # Production-ready unified static site
└── package.json
```

## Commands

Run from `cognitive-games-hub/`:

- **Start the unified hub server** (serves `dist/`):
  ```sh
  npm start
  ```
  Then open the printed URL (default `http://127.0.0.1:4173`). You can specify a custom port with `PORT=8080 npm start` or `node scripts/serve.mjs --port 8080`.

- **Rebuild all games and the hub into `dist/`**:
  ```sh
  npm run build
  ```

- **Install dependencies** (only needed if `node_modules` inside `apps/*` were removed):
  ```sh
  npm run install-all
  ```

## Deployment

The generated `dist/` folder is a completely self-contained static site using relative paths and can be served by any static web host.
