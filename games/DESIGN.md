# Cognitive Arcade

Cognitive Arcade is a collection of six puzzle worlds. The gallery leads with Motion and Axiom Grid, then puts four smaller cabinets within easy reach. Each cabinet shows an original illustration of its game mechanic. Launch targets cover the whole cabinet and expose an explicit Play name to assistive technology. The player bar brings the player back to the cabinet they opened and provides game switching, restart, and standalone playback.

## Foundation

| Element | Specification |
| --- | --- |
| Canvas and paper | Cool white `#f7f9ff` and white `#ffffff` |
| Ink | Navy `#101941` and secondary slate `#4c5d7e` |
| Primary control | Cobalt `#244fe8`; hover `#1939bb`; white label |
| Structural line | Cool blue `#dce4f7`; use a stronger boundary for controls |
| Typography | Segoe UI and system sans. Use compact, strongly weighted display text in discovery and instructions with a calmer scale in play |
| Numbers | Tabular digits for counters and timers. Use the system monospace stack for numeral tiles, operator codes, and compact readings. Motion uses its bundled Anek Latin for body text |
| Spacing | Use steps of 4, 8, 12, 16, 24, 32, and 48 px. Keep the board and its controls close |
| Depth | Raised pieces use a short contact edge. The board recess uses a restrained inset shadow. Keep shell shadows light |
| Geometry | Rounded corners on physical surfaces and controls. Keep symbol silhouettes, rotations, fills, and relative proportions defined by each game |
| Iconography | Use simple line glyphs for navigation and shape fills for puzzle pieces. Pair an ambiguous icon with a visible or accessible label |

Shared tokens and preview artwork live in `shared/`. Vite bundles the assets used by React games. The static build copies the same directory for the launcher and Motion. Paths stay relative so the output works under a deployment subpath.

## Game worlds

| Game | Palette and materials | Gameplay presentation |
| --- | --- | --- |
| Axiom Grid · Pattern Laboratory | Cobalt, lilac `#f2f0fc`, white | Separate reference trays and answer tiles. Preserve the original stimulus colors and fills. The interactive warm-up can show its existing clue |
| Deductive Grid · Logic Chamber | Mint `#e3f1eb`, forest `#18685a`, cobalt | Recessed grid with ceramic cells and six distinct silhouettes. Pair the target border with a question mark. Show the reasoning steps after a practice answer |
| Switch · Transformation Machine | Apricot `#ffeadb`, terracotta `#943e28`, cobalt | Separate input and target trays connected to labeled operator controls. The untimed switch example can be run and reset |
| Motion · Kinetic Playground | Cobalt frame, white-blue board, yellow and blue blocks, red ball, steel obstacles | Keep fixed tiles screwed down and the target recessed. A dashed outline identifies a blocked drag without changing movement |
| Grid · Memory Constellation | Periwinkle `#dde7ff`, indigo `#3146a9`, white stimulus field | Keep positions, static marker contrast, and exposures consistent. Put constellation lines and decorative dots on the intro art only |
| Digit · Number Atelier | Amber paper `#fff1ce`, teal `#196b61`, navy | Use raised numbers on the keypad, inset equation blanks, and a teal target. Preserve the left-to-right example and used-digit strike-through |

## Game setup and progression

Each game opens with its title, a compact How to play section, and the same Practice and Start challenge buttons. A single illustration depicts the actual mechanic and carries the world palette. The illustration sits alongside the controls when there is room and above them on phones. Timed stimuli stay static. Practice is separate and timed play starts at Level 1.

Timed play advances at three successful attempts out of four at the current level (75%). An unsuccessful block resets its attempt count at the same level. Level 3 is the cap. Grid counts complete sequences in exact order, Motion counts solved puzzles, and the other games count correct answers. Skips count as misses for Switch and Motion. Motion retains all four practice difficulties and uses hard and expert puzzles in its third timed level.

Questions have no fixed count. Each game records what it shows during the visit, across practice and timed play. Motion keeps its original board links and deals solver-checked new layouts after the offline library is used. Procedural question history survives restarts and reloads in the same browser tab when session storage is available.

## Controls and feedback

Primary actions use a filled surface. Keep Reset, Skip, and other secondary actions quieter. Selected controls use a visible border, fill, and an appropriate checked or pressed state. Preserve the meaning of correct and incorrect feedback through existing text, icons, labels, and borders. Focus is always visible for keyboard controls. Aim for a 44 px control target wherever the input sits outside the puzzle board.

Show the information needed for the current phase. Practice and timed play use explicit text labels. Keep timers stable with tabular numerals and reserve warnings for the existing time thresholds. Retain reported totals, level breakdowns, puzzle reviews, and explanations. Put a session result or score before detail, then offer replay or return.

## Motion and sound

Pointer feedback is immediate. Use brief press motion on controls and transform-only motion for the untimed Switch demonstration. Honor reduced-motion preferences. Clues, memory markers, and new questions appear without entry or exit animations. Keep the existing Motion movement, snapping, and completion sequence tied to the game engine. Respect the Axiom Grid sound preference and leave the other games silent. Instructions, status, and results are understandable with sound muted.

## Responsive layout and accessibility

The gallery becomes two small cabinets per row with a full-width featured cabinet on narrow screens. Lesson columns stack, controls wrap, and viewports can scroll when content is taller than the available space. Preserve each game's keyboard pathway, accessible board or tile labels, and visible feedback. Keep art out of the reading order when neighboring text conveys the same information. Test game and launcher layouts in the iframe and at standalone URLs.

