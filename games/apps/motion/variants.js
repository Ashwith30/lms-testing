const LIMITS = { easy: [3, 4], medium: [5, 6], hard: [7, 8], expert: [9, 14] };
const pick = items => items[Math.floor(Math.random() * items.length)];

export function boardSignature(text) {
  const forms = [];
  for (let transform = 0; transform < 8; transform++) {
    const names = new Map();
    let form = '';
    for (let row = 0; row < 6; row++) {
      for (let col = 0; col < 6; col++) {
        let r = transform & 1 ? 5 - row : row;
        let c = transform & 2 ? 5 - col : col;
        if (transform & 4) [r, c] = [c, r];
        const tile = text[r * 6 + c];
        if (tile >= 'A' && tile <= 'Z') {
          if (!names.has(tile)) names.set(tile, String.fromCharCode(65 + names.size));
          form += names.get(tile);
        } else {
          form += tile;
        }
      }
    }
    forms.push(form);
  }
  return forms.sort()[0];
}

function perturb(text) {
  const tiles = [...text];
  const empty = tiles.flatMap((tile, index) => tile === '.' ? [index] : []);
  if (!empty.length) return text;
  const letters = [...new Set(tiles.filter(tile => tile >= 'A' && tile <= 'Z'))];
  const piece = pick(['o', 'x', '#', ...letters, ...letters]);
  const cells = tiles.flatMap((tile, index) => tile === piece ? [index] : []);

  if (piece === 'o' || piece === 'x' || piece === '#') {
    tiles[pick(cells)] = '.';
    tiles[pick(empty)] = piece;
  } else {
    const stride = cells[1] - cells[0];
    for (const cell of cells) tiles[cell] = '.';
    const options = tiles.flatMap((tile, start) => {
      const end = start + (cells.length - 1) * stride;
      if (start === cells[0] || tile !== '.' || end >= 36 ||
          (stride === 1 && Math.floor(start / 6) !== Math.floor(end / 6))) return [];
      return cells.every((_, index) => tiles[start + index * stride] === '.') ? [start] : [];
    });
    const start = options.length ? pick(options) : cells[0];
    cells.forEach((_, index) => { tiles[start + index * stride] = piece; });
  }
  return tiles.join('');
}

export function generateVariant(engine, library, tier, seen) {
  const [min, max] = LIMITS[tier];
  const tried = new Set();
  for (;;) {
    let text = pick(library[tier]).split(':')[1];
    const changes = 1 + Math.floor(Math.random() * 5);
    for (let i = 0; i < changes; i++) text = perturb(text);
    const signature = boardSignature(text);
    if (seen.has(signature) || tried.has(signature)) continue;
    tried.add(signature);

    const level = engine.parse(text);
    const solution = engine.solve(level, level.start, 10000);
    if (!solution || solution.length < min || solution.length > max) continue;
    const goalDistance = Math.abs(level.goal % 6 - level.start.ball % 6) +
      Math.abs(Math.floor(level.goal / 6) - Math.floor(level.start.ball / 6));
    if (goalDistance < 4) continue;
    const moved = new Set(solution.filter(move => move.piece !== 'ball').map(move => move.piece));
    if (moved.size < Math.min(4, Math.ceil(solution.length / 2))) continue;
    return { text, target: solution.length, signature };
  }
}
