# Deductive Grid

Deductive Grid is the Logic Chamber in [Cognitive Arcade](../../DESIGN.md). Mint surrounds the tactile board, navy carries the text, and cobalt identifies the target and primary controls. The symbol metadata in `src/engine/types.ts` defines the individual fills and strokes. The six silhouettes, including the open cross and center-marked diamond, identify symbols independently of color.

The briefing illustrates a missing fourth symbol in an example row. The timed board displays persistent coordinates and the marked target. The practice board uses the same grid and reveals reasoning after an answer. The verified constraint solver supplies the explanation and existing review data.

Keep fixed geometry and instant question changes during timed play. Answer controls retain keyboard shortcuts and text labels. Decorative color and depth live on the tray and individual tiles so the target is the only cell with a distinct question treatment. The report keeps session totals, difficulty breakdowns, filters, and attempt details.

