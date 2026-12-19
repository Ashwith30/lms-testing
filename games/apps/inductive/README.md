# Inductive Challenge
React 19 + Vite, responsive white/blue interface. Node 18+ (Node 22 recommended).

## Run
```sh
npm install
npm run dev
```
Open the local URL printed by Vite. `npm test` runs the engine tests; `npm run build` creates the production bundle.

## Mechanics
Two reference grids follow hidden rules; pick the two of four grids that follow the same rules. The challenge is one continuous six-minute session. Difficulty rises silently through six internal levels (3×3 easy/medium/hard, then 4×4 easy/medium/hard): once at least 12 questions are answered in a level and 9 of the last 12 are correct, the next level starts with no break screen. 4×4 hard continues without end.

Puzzles are generated from a seed (`src/engine.js`) using 4 fixed symbols, each always in the same colour (yellow square, red square, green triangle, blue cross). Rules are region based: a row, column, pair of rows/columns, diagonal, the corners, the central cross, the outer ring or the 4×4 centre block is all one symbol; exactly 7 of 9 (12 of 16) cells share a symbol; or two symbols alternate along the ring, a spiral or a snake. Easy uses one line-based region with random wrong grids; medium uses corners, diagonals, cross, ring or count with one-cell near misses; hard combines two regions (4×4 hard adds layers, spiral and snake). Every puzzle is checked against the full rule catalogue so the two references share exactly the same patterns and those patterns pick out only the two correct grids; no puzzle repeats within a browser session.

## Scope
The standalone app saves statistics and preferences locally in the browser. The engine tests cover puzzle validity, block progression, and answer evaluation.
