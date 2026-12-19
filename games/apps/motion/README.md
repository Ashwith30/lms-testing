# Motion Challenge

Run the arcade from the project root to serve Motion at /games/motion/. The static build includes its board, bundled font, and shared arcade assets. Keep the shared directory at the site root when deploying the built game.

- **One move** = picking up a piece and putting it down somewhere else, any distance. All blocks (yellow and blue) and the ball move in all four directions and can turn corners without rotating.
- **Target** = the fewest moves possible, found by exhaustive search.
- **Test points**: easy 10, medium 20, hard 30, expert 40, plus a speed bonus of up to the same again. The bonus runs down
  to nothing over 30, 60, 90 and 120 seconds. Skipping scores nothing and gives another puzzle of the same difficulty.
  Change the numbers in `SCORING` at the top of `game.js`.
- **No repeats**: each difficulty deals its 150 original boards first, then generates new layouts in a worker. The existing solver checks the move target before a generated board is shown. Dealt boards are remembered in the browser.
- **Set a specific puzzle** by adding it to the link, e.g. `index.html#hard-34`.

## Levels

`levels.js` is generated. To make a new set, then check it:

    node tools/generate.js 150 12345    # puzzles per difficulty, any seed number
    node tools/verify.js

`verify.js` re-solves every puzzle with a second solver that shares no code with the game. Don't publish a set it rejects.
Changing the set changes which puzzle each link number points to.

The typeface is Anek Latin (SIL Open Font License).
