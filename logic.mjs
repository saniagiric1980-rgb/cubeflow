// CubeFlow — unified simulation, F2L/OLL/PLL analysis, SVG diagrams, and helpers.

// Shared cube simulation core, color standards, F2L pair masking, and OLL/PLL analyzers.

export const CUBE_COLORS = Object.freeze({
  U: '#ffd500',
  D: '#ffffff',
  F: '#1d6ce0',
  R: '#d92626',
  L: '#ff7b00',
  B: '#16a34a',
  dark: '#302940',
  outline: '#211a31'
});

export const F2L_LIGHT_PALETTE = Object.freeze({
  U: '#ffd500',
  D: '#ffffff',
  F: '#2094f3',
  R: '#ef4444',
  // Неактивные наклейки: серый намеренно темнее белого, иначе белые углы
  // (грань D) сливались с фоном схемы — их было не отличить от серых клеток.
  mutedTop: '#b8c1d1',
  mutedSide: '#96a1b5',
  outline: '#16141f'
});

export const PLL_SIDE_COLORS = Object.freeze({
  U: '#ffd500',
  D: '#e2e5ea',
  F: '#1d6ce0',
  R: '#d92626',
  L: '#ff7b00',
  B: '#16a34a'
});

export const faceDefinitions = [
  { face: 'U', normal: [0, 1, 0], at: (row, col) => [col - 1, 1, row - 1] },
  { face: 'D', normal: [0, -1, 0], at: (row, col) => [col - 1, -1, 1 - row] },
  { face: 'F', normal: [0, 0, 1], at: (row, col) => [col - 1, 1 - row, 1] },
  { face: 'B', normal: [0, 0, -1], at: (row, col) => [1 - col, 1 - row, -1] },
  { face: 'R', normal: [1, 0, 0], at: (row, col) => [1, 1 - row, 1 - col] },
  { face: 'L', normal: [-1, 0, 0], at: (row, col) => [-1, 1 - row, col - 1] }
];

const facelets = [];
export const faceletIds = Object.fromEntries(faceDefinitions.map(({ face }) => [face, []]));
const faceletByPosition = new Map();
const positionKey = (position, normal) => `${position.join(',')}/${normal.join(',')}`;

for (const definition of faceDefinitions) {
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const sticker = {
        face: definition.face,
        position: definition.at(row, col),
        normal: [...definition.normal]
      };
      const index = facelets.push(sticker) - 1;
      faceletIds[sticker.face].push(index);
      faceletByPosition.set(positionKey(sticker.position, sticker.normal), index);
    }
  }
}

export function parseAlgorithm(algorithm) {
  const text = String(algorithm ?? '').replace(/[()]/g, ' ').replace(/[′’]/g, "'").trim();
  if (!text) return [];
  const tokens = text.split(/\s+/);
  for (const token of tokens) {
    if (!/^[URFDLBMESxyzurfdlb](?:2|')?$/.test(token)) {
      throw new TypeError(`Недопустимый ход в алгоритме: ${token}`);
    }
  }
  return tokens;
}

export function invertAlgorithm(algorithm) {
  return parseAlgorithm(algorithm).reverse().map(token => {
    if (token.endsWith('2')) return token;
    return token.endsWith("'") ? token.slice(0, -1) : `${token}'`;
  }).join(' ');
}

export function solvedCubeState() {
  return facelets.map(sticker => sticker.face);
}

function rotateVector(vector, axis, direction) {
  const [x, y, z] = vector;
  if (axis === 'x') return direction > 0 ? [x, -z, y] : [x, z, -y];
  if (axis === 'y') return direction > 0 ? [z, y, -x] : [-z, y, x];
  return direction > 0 ? [-y, x, z] : [y, -x, z];
}

export function moveParameters(token) {
  const match = token.match(/^([URFDLBMESxyzurfdlb])(2)?(')?$/);
  const [, move, halfTurn = '', prime = ''] = match;
  const faceAxis = { U: ['y', 1], D: ['y', -1], R: ['x', 1], L: ['x', -1], F: ['z', 1], B: ['z', -1] };
  let axis;
  let layer;
  let baseDirection;
  if (faceAxis[move]) {
    [axis, layer] = faceAxis[move];
    baseDirection = -layer;
  } else if ('urfdlb'.includes(move)) {
    const face = move.toUpperCase();
    [axis, layer] = faceAxis[face];
    baseDirection = -layer;
    const coordinate = { x: 0, y: 1, z: 2 }[axis];
    const sign = layer;
    const include = position => sign > 0 ? position[coordinate] >= 0 : position[coordinate] <= 0;
    return { axis, baseDirection: prime ? -baseDirection : baseDirection, turns: halfTurn ? 2 : 1, include, rotateCenters: true };
  } else if (move === 'M' || move === 'E' || move === 'S') {
    axis = { M: 'x', E: 'y', S: 'z' }[move];
    baseDirection = move === 'S' ? -1 : 1;
    const coordinate = { x: 0, y: 1, z: 2 }[axis];
    return { axis, baseDirection: prime ? -baseDirection : baseDirection, turns: halfTurn ? 2 : 1, include: position => position[coordinate] === 0, rotateCenters: true };
  } else {
    axis = { x: 'x', y: 'y', z: 'z' }[move];
    baseDirection = -1;
    return { axis, baseDirection: prime ? -baseDirection : baseDirection, turns: halfTurn ? 2 : 1, include: () => true, rotateCenters: true };
  }
  const coordinate = { x: 0, y: 1, z: 2 }[axis];
  return {
    axis,
    baseDirection: prime ? -baseDirection : baseDirection,
    turns: halfTurn ? 2 : 1,
    include: position => position[coordinate] === layer,
    rotateCenters: false
  };
}

export function shouldAnimateCubelet(position, transform) {
  if (!transform.include(position)) return false;
  const isCenter = position.filter(value => value !== 0).length === 1;
  if (!isCenter || transform.rotateCenters) return true;
  const axisIndex = { x: 0, y: 1, z: 2 }[transform.axis];
  return position[axisIndex] !== 0;
}

function applyMove(state, token) {
  const { axis, baseDirection, turns, include, rotateCenters } = moveParameters(token);
  let current = state;
  for (let turn = 0; turn < turns; turn++) {
    const next = new Array(current.length);
    for (let sourceIndex = 0; sourceIndex < facelets.length; sourceIndex++) {
      const sticker = facelets[sourceIndex];
      let targetIndex = sourceIndex;
      const isCenterSticker = sticker.position.filter(value => value !== 0).length === 1;
      if (include(sticker.position) && (rotateCenters || !isCenterSticker)) {
        const position = rotateVector(sticker.position, axis, baseDirection);
        const normal = rotateVector(sticker.normal, axis, baseDirection);
        const found = faceletByPosition.get(positionKey(position, normal));
        if (found === undefined) throw new Error(`Не найдена позиция наклейки для хода ${token}`);
        targetIndex = found;
      }
      next[targetIndex] = current[sourceIndex];
    }
    current = next;
  }
  return current;
}

export function applyAlgorithm(state, algorithm) {
  return parseAlgorithm(algorithm).reduce(applyMove, [...state]);
}

export function stateToFaces(state) {
  return Object.fromEntries(Object.entries(faceletIds).map(([face, ids]) => [face, ids.map(index => state[index])]));
}

let orientationCorrections;
function getOrientationCorrections() {
  if (orientationCorrections) return orientationCorrections;
  const signature = state => faceDefinitions.map(({ face }) => state[faceletIds[face][4]]).join('');
  const queue = [{ state: solvedCubeState(), path: [] }];
  const seen = new Set();
  orientationCorrections = new Map();
  const rotations = ['x', "x'", 'y', "y'", 'z', "z'"];
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const current = queue[cursor];
    const key = signature(current.state);
    if (seen.has(key)) continue;
    seen.add(key);
    orientationCorrections.set(key, invertAlgorithm(current.path.join(' ')));
    for (const rotation of rotations) queue.push({ state: applyMove(current.state, rotation), path: [...current.path, rotation] });
    if (orientationCorrections.size === 24) break;
  }
  return orientationCorrections;
}

function normalizeCubeOrientation(state) {
  const signature = faceDefinitions.map(({ face }) => state[faceletIds[face][4]]).join('');
  const correction = getOrientationCorrections().get(signature);
  if (correction === undefined) throw new Error('Не удалось определить ориентацию центров кубика');
  return correction ? applyAlgorithm(state, correction) : state;
}

export function cubeFacesForAlgorithm(algorithm, { inverse = true, normalize = true } = {}) {
  const sequence = inverse ? invertAlgorithm(algorithm) : parseAlgorithm(algorithm).join(' ');
  const result = applyAlgorithm(solvedCubeState(), sequence);
  return stateToFaces(normalize ? normalizeCubeOrientation(result) : result);
}

// Single source of truth for highlighting the front-right F2L corner + edge + cross anchors.
const F2L_CORNER_SLOTS = [
  [['U', 0], ['L', 0], ['B', 2]], [['U', 2], ['B', 0], ['R', 2]],
  [['U', 6], ['F', 0], ['L', 2]], [['U', 8], ['R', 0], ['F', 2]],
  [['D', 0], ['F', 6], ['L', 8]], [['D', 2], ['R', 6], ['F', 8]],
  [['D', 6], ['L', 6], ['B', 8]], [['D', 8], ['B', 6], ['R', 8]]
];
const F2L_EDGE_SLOTS = [
  [['U', 1], ['B', 1]], [['U', 3], ['L', 1]], [['U', 5], ['R', 1]], [['U', 7], ['F', 1]],
  [['F', 3], ['L', 5]], [['F', 5], ['R', 3]], [['B', 3], ['R', 5]], [['B', 5], ['L', 3]],
  [['D', 1], ['F', 7]], [['D', 3], ['L', 7]], [['D', 5], ['R', 7]], [['D', 7], ['B', 7]]
];

export function getF2LContext(faces) {
  const fCol = faces.F[4];
  const rCol = faces.R[4];
  const dCol = faces.D[4];
  const uCol = faces.U[4];
  const cornerTarget = [dCol, fCol, rCol].sort().join('');
  const edgeTarget = [fCol, rCol].sort().join('');
  const active = new Set(['U:4', 'F:4', 'F:7', 'R:4', 'R:7']);
  for (const slot of F2L_CORNER_SLOTS) {
    if (slot.map(([f, i]) => faces[f][i]).sort().join('') === cornerTarget) {
      slot.forEach(([f, i]) => active.add(`${f}:${i}`));
    }
  }
  for (const slot of F2L_EDGE_SLOTS) {
    if (slot.map(([f, i]) => faces[f][i]).sort().join('') === edgeTarget) {
      slot.forEach(([f, i]) => active.add(`${f}:${i}`));
    }
  }
  return {
    active,
    colorMap: {
      [uCol]: F2L_LIGHT_PALETTE.U,
      [dCol]: F2L_LIGHT_PALETTE.D,
      [fCol]: F2L_LIGHT_PALETTE.F,
      [rCol]: F2L_LIGHT_PALETTE.R
    }
  };
}

// PLL cycle & rotation-closure helpers (single source of truth for 2D PLL arrows).
const PLL_CORNER_DEFS = [
  { id: 0, sides: [['U', 0], ['L', 0], ['B', 2]] },
  { id: 2, sides: [['U', 2], ['B', 0], ['R', 2]] },
  { id: 6, sides: [['U', 6], ['F', 0], ['L', 2]] },
  { id: 8, sides: [['U', 8], ['R', 0], ['F', 2]] }
];
const PLL_EDGE_DEFS = [
  { id: 1, sides: [['U', 1], ['B', 1]] },
  { id: 3, sides: [['U', 3], ['L', 1]] },
  { id: 5, sides: [['U', 5], ['R', 1]] },
  { id: 7, sides: [['U', 7], ['F', 1]] }
];

function findCyclesWithShift(faces, defs, shift) {
  const sideOrder = ['B', 'R', 'F', 'L'];
  const mapFace = f => {
    const idx = sideOrder.indexOf(f);
    return idx === -1 ? f : sideOrder[(idx + shift) % 4];
  };
  const solvedKey = def => def.sides.slice(1).map(([f]) => mapFace(f)).sort().join('');
  const keyToId = new Map(defs.map(d => [solvedKey(d), d.id]));
  const destOf = new Map();
  for (const d of defs) {
    const k = d.sides.slice(1).map(([f, i]) => faces[f][i]).sort().join('');
    const dest = keyToId.get(k);
    if (dest !== undefined) destOf.set(d.id, dest);
  }
  const visited = new Set();
  const cycles = [];
  for (const d of defs) {
    if (visited.has(d.id) || !destOf.has(d.id)) continue;
    const cycle = [];
    let cur = d.id;
    while (!visited.has(cur) && destOf.has(cur)) {
      visited.add(cur);
      cycle.push(cur);
      cur = destOf.get(cur);
    }
    if (cycle.length > 1) cycles.push(cycle);
  }
  return cycles;
}

export function getBestPllCycles(faces) {
  let best = { shift: 0, corners: [], edges: [], moved: Infinity };
  for (let shift = 0; shift < 4; shift++) {
    const corners = findCyclesWithShift(faces, PLL_CORNER_DEFS, shift);
    const edges = findCyclesWithShift(faces, PLL_EDGE_DEFS, shift);
    const moved = [...corners, ...edges].reduce((sum, c) => sum + c.length, 0);
    if (moved < best.moved) best = { shift, corners, edges, moved };
  }
  return best;
}

export function getBestPllFaces(algorithm) {
  const base = cubeFacesForAlgorithm(algorithm, { inverse: true, normalize: true });
  if (base.U.every(c => c === 'U')) return base;
  const rotTokens = parseAlgorithm(algorithm).filter(t => /^[xyz]/.test(t));
  if (rotTokens.length) {
    const netRotState = applyAlgorithm(solvedCubeState(), rotTokens.join(' '));
    const sig = faceDefinitions.map(({ face }) => netRotState[faceletIds[face][4]]).join('');
    const closing = getOrientationCorrections().get(sig);
    if (closing) {
      const closedFaces = cubeFacesForAlgorithm(`${algorithm} ${closing}`, { inverse: true, normalize: true });
      if (closedFaces.U.every(c => c === 'U')) return closedFaces;
    }
  }
  return base;
}

export function ollCanonicalMaskKey(algorithm) {
  const faces = cubeFacesForAlgorithm(algorithm);
  const idx = [6, 3, 0, 7, 4, 1, 8, 5, 2];
  let u = faces.U.map(c => c === 'U' ? '1' : '0');
  let sides = [
    [2, 1, 0].map(i => faces.B[i] === 'U' ? '1' : '0'),
    [2, 1, 0].map(i => faces.R[i] === 'U' ? '1' : '0'),
    [2, 1, 0].map(i => faces.F[i] === 'U' ? '1' : '0'),
    [2, 1, 0].map(i => faces.L[i] === 'U' ? '1' : '0')
  ];
  let best = '';
  for (let r = 0; r < 4; r++) {
    const key = u.join('') + '|' + sides.map(s => s.join('')).join('');
    if (!best || key < best) best = key;
    u = idx.map(i => u[i]);
    sides = [sides[3], sides[0], sides[1], sides[2]];
  }
  return best;
}

// --- SVG diagram generators ---

function escapeAttr(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function interpolateFace(quad, u, v) {
  const [p0, p1, p2, p3] = quad;
  return {
    x: (1 - u) * (1 - v) * p0[0] + u * (1 - v) * p1[0] + u * v * p2[0] + (1 - u) * v * p3[0],
    y: (1 - u) * (1 - v) * p0[1] + u * (1 - v) * p1[1] + u * v * p2[1] + (1 - u) * v * p3[1]
  };
}

function drawStandardFace(quad, swatches) {
  return swatches.map((face, index) => {
    const row = Math.floor(index / 3);
    const col = index % 3;
    const gap = 0.055;
    const corners = [
      interpolateFace(quad, col / 3 + gap, row / 3 + gap),
      interpolateFace(quad, (col + 1) / 3 - gap, row / 3 + gap),
      interpolateFace(quad, (col + 1) / 3 - gap, (row + 1) / 3 - gap),
      interpolateFace(quad, col / 3 + gap, (row + 1) / 3 - gap)
    ];
    const points = corners.map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
    const fill = CUBE_COLORS[face] ?? CUBE_COLORS.dark;
    return `<polygon points="${points}" fill="${fill}" stroke="${CUBE_COLORS.outline}" stroke-width="1.1" stroke-linejoin="round"/>`;
  }).join('');
}

function drawF2LFace(quad, swatches, faceName, ctx) {
  const muted = faceName === 'U' ? F2L_LIGHT_PALETTE.mutedTop : F2L_LIGHT_PALETTE.mutedSide;
  return swatches.map((colorCode, index) => {
    const row = Math.floor(index / 3);
    const col = index % 3;
    const corners = [
      interpolateFace(quad, col / 3, row / 3),
      interpolateFace(quad, (col + 1) / 3, row / 3),
      interpolateFace(quad, (col + 1) / 3, (row + 1) / 3),
      interpolateFace(quad, col / 3, (row + 1) / 3)
    ];
    const points = corners.map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
    const fill = ctx.active.has(`${faceName}:${index}`) ? (ctx.colorMap[colorCode] ?? muted) : muted;
    return `<polygon points="${points}" fill="${fill}" stroke="${F2L_LIGHT_PALETTE.outline}" stroke-width="1.9" stroke-linejoin="round"/>`;
  }).join('');
}

function drawSideBars(faces, { ox, oy, cell, bar, colorFor, stroke = '' }) {
  const parts = [];
  const strokeAttr = stroke ? ` stroke="${stroke}" stroke-width="0.6"` : '';
  [2, 1, 0].forEach((bIdx, col) => {
    const fill = colorFor(faces.B[bIdx]);
    if (fill) parts.push(`<rect x="${ox + col * cell + 2}" y="${oy - bar - 2.5}" width="${cell - 4}" height="${bar}" rx="1.2" fill="${fill}"${strokeAttr}/>`);
  });
  [0, 1, 2].forEach((fIdx, col) => {
    const fill = colorFor(faces.F[fIdx]);
    if (fill) parts.push(`<rect x="${ox + col * cell + 2}" y="${oy + cell * 3 + 2.5}" width="${cell - 4}" height="${bar}" rx="1.2" fill="${fill}"${strokeAttr}/>`);
  });
  [0, 1, 2].forEach((lIdx, row) => {
    const fill = colorFor(faces.L[lIdx]);
    if (fill) parts.push(`<rect x="${ox - bar - 2.5}" y="${oy + row * cell + 2}" width="${bar}" height="${cell - 4}" rx="1.2" fill="${fill}"${strokeAttr}/>`);
  });
  [2, 1, 0].forEach((rIdx, row) => {
    const fill = colorFor(faces.R[rIdx]);
    if (fill) parts.push(`<rect x="${ox + cell * 3 + 2.5}" y="${oy + row * cell + 2}" width="${bar}" height="${cell - 4}" rx="1.2" fill="${fill}"${strokeAttr}/>`);
  });
  return parts;
}

function createArrowLine(x1, y1, x2, y2, color, doubleHeaded, markerEndId, markerStartId) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const padStart = doubleHeaded ? 7.5 : 5;
  const padEnd = 7.5;
  const sx = x1 + (dx / len) * padStart;
  const sy = y1 + (dy / len) * padStart;
  const ex = x2 - (dx / len) * padEnd;
  const ey = y2 - (dy / len) * padEnd;
  const startAttr = doubleHeaded ? ` marker-start="url(#${markerStartId})"` : '';
  return `<line x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" stroke="${color}" stroke-width="2.6" stroke-linecap="round"${startAttr} marker-end="url(#${markerEndId})"/>`;
}

// Узор из книги-источника для случаев, где формула с широкими ходами переносит
// центры: симулятор нормализует куб к жёлтому верху и получает другую картинку.
// 1 — жёлтая наклейка, 0 — любая другая.
function facesFromSourcePattern(diagram) {
  const mark = value => (value ? 'U' : 'other');
  const { top = [], sides = {} } = diagram;
  const reverse = list => [...list].reverse().map(mark);
  return {
    U: top.map(mark),
    B: reverse(sides.top || [0, 0, 0]),
    F: (sides.bottom || [0, 0, 0]).map(mark),
    L: (sides.left || [0, 0, 0]).map(mark),
    R: reverse(sides.right || [0, 0, 0])
  };
}

function createTopDown2DDiagram(item, faces) {
  const isOLL = item.stage === 'OLL';
  const safeId = String(item.id || 'case').replace(/[^a-zA-Z0-9_-]/g, '');
  const title = escapeAttr(item.title || item.stage || 'CFOP case');
  const stage = escapeAttr(item.stage || 'CFOP');
  const cell = 26;
  const ox = 13;
  const oy = 13;
  const bar = 5.5;
  const red = '#d92626';
  const yellow = '#ffd500';
  const blue = '#1e7fd4';
  const border = '#221d2d';
  const parts = [`<rect x="1" y="1" width="102" height="102" rx="7" fill="#ffffff" stroke="#d9d5e2" stroke-width="1"/>`];

  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const idx = row * 3 + col;
      const fill = isOLL && faces.U[idx] === 'U' ? yellow : '#ffffff';
      parts.push(`<rect x="${ox + col * cell}" y="${oy + row * cell}" width="${cell}" height="${cell}" fill="${fill}" stroke="${border}" stroke-width="1.3"/>`);
    }
  }

  if (isOLL) {
    parts.push(...drawSideBars(faces, { ox, oy, cell, bar, colorFor: f => (f === 'U' ? yellow : null), stroke: border }));
  } else {
    parts.push(...drawSideBars(faces, { ox, oy, cell, bar, colorFor: f => PLL_SIDE_COLORS[f] ?? red }));
    const { corners, edges } = getBestPllCycles(faces);
    const isDoubleCycle = corners.length === 1 && edges.length === 1 && corners[0].length === 3 && edges[0].length === 3;
    const redEnd = `arr-re-${safeId}`;
    const redStart = `arr-rs-${safeId}`;
    const blueEnd = `arr-be-${safeId}`;
    const blueStart = `arr-bs-${safeId}`;
    parts.unshift(
      `<defs>` +
      `<marker id="${redEnd}" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4.6" markerHeight="4.6" orient="auto"><path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="${red}"/></marker>` +
      `<marker id="${redStart}" viewBox="0 0 10 10" refX="3" refY="5" markerWidth="4.6" markerHeight="4.6" orient="auto"><path d="M 10 1.2 L 1 5 L 10 8.8 z" fill="${red}"/></marker>` +
      `<marker id="${blueEnd}" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4.6" markerHeight="4.6" orient="auto"><path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="${blue}"/></marker>` +
      `<marker id="${blueStart}" viewBox="0 0 10 10" refX="3" refY="5" markerWidth="4.6" markerHeight="4.6" orient="auto"><path d="M 10 1.2 L 1 5 L 10 8.8 z" fill="${blue}"/></marker>` +
      `</defs>`
    );
    const centerOf = idx => ({ x: ox + (idx % 3) * cell + cell / 2, y: oy + Math.floor(idx / 3) * cell + cell / 2 });
    const drawCycle = (cycle, color, mEnd, mStart) => {
      if (cycle.length === 2) {
        const a = centerOf(cycle[0]);
        const b = centerOf(cycle[1]);
        parts.push(createArrowLine(a.x, a.y, b.x, b.y, color, true, mEnd, mStart));
      } else {
        for (let i = 0; i < cycle.length; i++) {
          const a = centerOf(cycle[i]);
          const b = centerOf(cycle[(i + 1) % cycle.length]);
          parts.push(createArrowLine(a.x, a.y, b.x, b.y, color, false, mEnd, mStart));
        }
      }
    };
    for (const c of corners) drawCycle(c, red, redEnd, redStart);
    for (const e of edges) drawCycle(e, isDoubleCycle ? blue : red, isDoubleCycle ? blueEnd : redEnd, isDoubleCycle ? blueStart : redStart);
  }

  return `<svg class="cube-diagram cube-diagram--2d cube-diagram--qiyi cube-diagram--${item.stage.toLowerCase()}" viewBox="0 0 104 104" role="img" aria-label="2D-схема исходного состояния перед алгоритмом ${stage} ${title}; вид сверху, построено обратным применением алгоритма к собранному кубу" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
}

function createF2LDiagram(item, faces) {
  const ctx = getF2LContext(faces);
  const topFace = [[55, 6], [100, 26], [55, 48], [10, 26]];
  const frontFace = [[10, 26], [55, 48], [55, 100], [10, 78]];
  const rightFace = [[55, 48], [100, 26], [100, 78], [55, 100]];
  const title = escapeAttr(item.title || item.stage || 'F2L');
  const stage = escapeAttr(item.stage || 'F2L');
  return `<svg class="cube-diagram cube-diagram--f2l" viewBox="0 0 110 108" role="img" aria-label="3D-схема исходного состояния перед алгоритмом ${stage} ${title}; состояние построено обратным применением алгоритма к собранному кубу" xmlns="http://www.w3.org/2000/svg">${drawF2LFace(rightFace, faces.R, 'R', ctx)}${drawF2LFace(frontFace, faces.F, 'F', ctx)}${drawF2LFace(topFace, faces.U, 'U', ctx)}</svg>`;
}

// --- Схема креста ---
// Крест читается сверху, как кубик в руках: белые рёбра обычно держат в верхнем
// слое, поэтому поворачивать куб не нужно. Кроме ряда, примыкающего к верхней
// грани, схема показывает и средний ряд боковых граней — иначе застрявшее между
// слоями ребро на ней просто не видно.
function crossStartFaces(item) {
  return stateToFaces(applyAlgorithm(solvedCubeState(), invertAlgorithm(item.algorithm)));
}

// Пары наклеек, образующие рёбра куба: нужны, чтобы находить на схеме именно
// крестовые рёбра и подсвечивать только их.
const EDGE_FACELET_PAIRS = [
  [['D', 1], ['F', 7]], [['D', 3], ['L', 7]], [['D', 5], ['R', 7]], [['D', 7], ['B', 7]],
  [['U', 7], ['F', 1]], [['U', 3], ['L', 1]], [['U', 5], ['R', 1]], [['U', 1], ['B', 1]],
  [['F', 5], ['R', 3]], [['F', 3], ['L', 5]], [['B', 3], ['R', 5]], [['B', 5], ['L', 3]]
];
const CROSS_COLOR_PAIRS = [['D', 'F'], ['D', 'L'], ['D', 'R'], ['D', 'B']];

// Ключи наклеек, которые принадлежат четырём белым рёбрам креста.
function crossStickerKeys(faces) {
  const keys = new Set();
  for (const pair of CROSS_COLOR_PAIRS) {
    const wanted = [...pair].sort().join('');
    for (const [[f1, i1], [f2, i2]] of EDGE_FACELET_PAIRS) {
      if ([faces[f1][i1], faces[f2][i2]].sort().join('') === wanted) {
        keys.add(`${f1}:${i1}`);
        keys.add(`${f2}:${i2}`);
        break;
      }
    }
  }
  return keys;
}

function drawCrossSideRows(faces, { ox, oy, cell, bar, colorFor, muted, keys }) {
  const parts = [];
  // Как и в схемах OLL/PLL: у граней B и R порядок колонок обратный, потому что
  // мы смотрим на куб сверху, а фронт находится внизу картинки.
  const columnOrder = { B: [2, 1, 0], F: [0, 1, 2], L: [0, 1, 2], R: [2, 1, 0] };
  // Три ряда боковых граней: верхний (рёбра верхнего слоя), средний (застрявшие
  // между слоями) и нижний (уже стоящие в нижнем слое). Цветными остаются только
  // наклейки крестовых рёбер, остальное приглушено.
  for (const row of [0, 1, 2]) {
    const offset = 2.5 + row * (bar + 1.2);
    for (const face of ['B', 'F']) {
      const y = face === 'B' ? oy - bar - offset : oy + cell * 3 + offset;
      columnOrder[face].forEach((col, position) => {
        const index = row * 3 + col;
        const isCross = keys.has(`${face}:${index}`);
        const fill = isCross ? colorFor(faces[face][index]) : muted;
        if (fill) parts.push(`<rect x="${ox + position * cell + 2}" y="${y}" width="${cell - 4}" height="${bar}" rx="1.2" fill="${fill}"/>`);
      });
    }
    for (const face of ['L', 'R']) {
      const x = face === 'L' ? ox - bar - offset : ox + cell * 3 + offset;
      columnOrder[face].forEach((col, position) => {
        const index = row * 3 + col;
        const isCross = keys.has(`${face}:${index}`);
        const fill = isCross ? colorFor(faces[face][index]) : muted;
        if (fill) parts.push(`<rect x="${x}" y="${oy + position * cell + 2}" width="${bar}" height="${cell - 4}" rx="1.2" fill="${fill}"/>`);
      });
    }
  }
  return parts;
}

export function createCrossDiagram(item) {
  const faces = crossStartFaces(item);
  const title = escapeAttr(item.title || 'Крест');
  const cell = 26;
  const ox = 13;
  const oy = 13;
  const bar = 5.5;
  const pad = 2.5 + 2 * (bar + 1.2) + bar + 2;
  const background = '#191327';
  const border = '#4b3f66';
  const empty = '#241d3a';
  const parts = [`<rect x="${1 - pad}" y="${1 - pad}" width="${102 + pad * 2}" height="${102 + pad * 2}" rx="7" fill="${background}" stroke="${border}" stroke-width="1"/>`];
  // На схеме светятся только центр и наклейки четырёх белых рёбер: остальное
  // приглушено, иначе верхняя грань читается как «здесь всё уже собрано».
  const keys = crossStickerKeys(faces);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const index = row * 3 + col;
      const visible = index === 4 || keys.has(`U:${index}`);
      const fill = visible ? (CUBE_COLORS[faces.U[index]] ?? empty) : empty;
      parts.push(`<rect x="${ox + col * cell}" y="${oy + row * cell}" width="${cell}" height="${cell}" fill="${fill}" stroke="${border}" stroke-width="1.2"/>`);
    }
  }
  parts.push(...drawCrossSideRows(faces, { ox, oy, cell, bar, muted: empty, keys, colorFor: color => CUBE_COLORS[color] ?? null }));
  const box = 104 + pad * 2;
  return `<svg class="cube-diagram cube-diagram--2d cube-diagram--cross" viewBox="${-pad} ${-pad} ${box} ${box}" role="img" aria-label="Схема креста ${title}: вид сверху; белые клетки — рёбра, которые уже на месте, цветные показывают, куда нужно поставить ребро" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
}

export function createCubeDiagram(item) {
  if (item.stage === 'CROSS') {
    return createCrossDiagram(item);
  }
  if (item.stage === 'PLL') {
    return createTopDown2DDiagram(item, getBestPllFaces(item.algorithm));
  }
  if (item.stage === 'OLL') {
    if (item.diagram) return createTopDown2DDiagram(item, facesFromSourcePattern(item.diagram));
    return createTopDown2DDiagram(item, cubeFacesForAlgorithm(item.algorithm));
  }
  if (item.stage === 'F2L') {
    return createF2LDiagram(item, cubeFacesForAlgorithm(item.algorithm, { inverse: true, normalize: false }));
  }
  const faces = cubeFacesForAlgorithm(item.algorithm);
  const topFace = [[55, 4], [104, 29], [55, 54], [6, 29]];
  const frontFace = [[6, 29], [55, 54], [55, 101], [6, 76]];
  const rightFace = [[55, 54], [104, 29], [104, 76], [55, 101]];
  const title = escapeAttr(item.title || item.stage || 'CFOP case');
  const stage = escapeAttr(item.stage || 'CFOP');
  return `<svg class="cube-diagram" viewBox="0 0 110 108" role="img" aria-label="3D-схема исходного состояния перед алгоритмом ${stage} ${title}; состояние построено обратным применением алгоритма к собранному кубу" xmlns="http://www.w3.org/2000/svg"><ellipse cx="55" cy="99" rx="36" ry="5" fill="#0e0a16" opacity=".65"/>${drawStandardFace(rightFace, faces.R)}${drawStandardFace(frontFace, faces.F)}${drawStandardFace(topFace, faces.U)}</svg>`;
}

// --- Timer, scramble, and display helpers ---

export function formatTime(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const centiseconds = Math.floor(ms / 10);
  const cs = String(centiseconds % 100).padStart(2, '0');
  const totalSeconds = Math.floor(centiseconds / 100);
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  const minutes = Math.floor(totalSeconds / 60);
  return minutes > 0 ? `${minutes}:${seconds}.${cs}` : `${totalSeconds}.${cs}`;
}

export const AO5_SIZE = 5;

// Ao5 — строго среднее пяти последних сборок без лучшей и худшей.
// Пока сборок меньше пяти, значения нет: подменять Ao5 средним одной-четырёх
// попыток нельзя, иначе показатель выдаёт себя за то, чем не является.
export function averageOfFive(values) {
  const times = Array.isArray(values)
    ? values.filter(value => Number.isFinite(value) && value > 0)
    : [];
  if (times.length < AO5_SIZE) return null;
  const counted = [...times.slice(0, AO5_SIZE)].sort((a, b) => a - b).slice(1, -1);
  return counted.reduce((sum, value) => sum + value, 0) / counted.length;
}

// Лучшее Ao5 за всю историю: минимальное «усечённое» среднее по скользящему
// окну из пяти подряд идущих сборок (values[0] — самая свежая). Нужно, чтобы
// в статистике был показатель, не зависящий от того, сколько сборок сделано
// после рекорда.
export function bestAverageOf(values, size = AO5_SIZE) {
  const times = Array.isArray(values)
    ? values.filter(value => Number.isFinite(value) && value > 0)
    : [];
  if (size < 3 || times.length < size) return null;
  let best = Infinity;
  for (let start = 0; start + size <= times.length; start++) {
    const group = times.slice(start, start + size).sort((a, b) => a - b);
    const trimmed = group.slice(1, -1);
    const mean = trimmed.reduce((sum, value) => sum + value, 0) / trimmed.length;
    if (mean < best) best = mean;
  }
  return Number.isFinite(best) ? best : null;
}

export function randomScramble(random = Math.random) {
  const faces = ['R', 'L', 'U', 'D', 'F', 'B'];
  const suffixes = ['', "'", '2'];
  // Берём элемент по индексу из диапазона [0, list.length - 1]. Если источник
  // случайности «залип» (постоянное значение), мы всё равно получаем валидный
  // элемент и никогда не уходим в бесконечный цикл подбора.
  const pick = list => {
    const value = random();
    const index = Number.isFinite(value) ? Math.floor(value * list.length) : 0;
    return list[Math.min(Math.max(index, 0), list.length - 1)];
  };
  const moves = [];
  let previousFace = '';
  for (let index = 0; index < 20; index++) {
    const face = pick(faces.filter(faceName => faceName !== previousFace));
    moves.push(face + pick(suffixes));
    previousFace = face;
  }
  return moves.join(' ');
}

const caseGroupLabels = {
  'Dot Case': 'Точка',
  'Square Shapes': 'Квадрат',
  'Lightning Shapes': 'Молния',
  'Fish Shapes': 'Рыбка',
  'Knight Move Shapes': 'Ход конём',
  OCLL: 'Крест (углы)',
  'All Corners Oriented': 'Углы на месте',
  'Awkward Shapes': 'Неудобная форма',
  'P Shapes': 'Буква P',
  'T Shapes': 'Буква T',
  'C Shapes': 'Буква C',
  'W Shapes': 'Буква W',
  'L Shapes': 'Буква L',
  'Line Shapes': 'Линия',
  'Edges only': 'Только рёбра',
  'Corners only': 'Только углы',
  'Adjacent corner swap': 'Соседние углы',
  'Diagonal corner swap': 'Диагональные углы',
  'Double cycle': 'Двойной цикл'
};

const ollNameByMask = {"000010000|010111010111":"Точка (Пуля / Взлётная полоса)","000010000|010110111011":"Точка (Замбони)","000010001|110110010110":"Точка (Против часовой)","000010001|011010011011":"Точка (По часовой)","000011011|110100000110":"Квадрат (Правый)","000011011|011000001011":"Квадрат (Левый)","000110011|110110000100":"Молния (Широкая рыбка правая)","000011110|011001000011":"Молния (Широкая рыбка левая)","001110010|010011001001":"Рыбка (Правая)","001110010|110010100100":"Рыбка (Левая)","000011110|110100100010":"Молния (Большая правая)","000110011|011010001001":"Молния (Большая левая)","000111100|110100110000":"Ход конём (Пистолет правый)","000111001|011000011001":"Ход конём (Пистолет левый)","000111001|110100010100":"Ход конём (Стрингер левый)","000111100|011001010001":"Ход конём (Стрингер правый)","001010100|010010110011":"Точка (Диагональ)","000010101|111010010010":"Точка (Корона)","000010101|010110010011":"Точка (Зайчик)","101010101|010010010010":"Точка (Снежинка / Крестик)","010111010|000101000101":"Двойные глазки (H)","010111010|000100101001":"Вертолёт (Pi)","010111111|101000000000":"Глазки (Headlights)","010111111|000100000001":"Ушки (Chameleon)","011111110|000000100001":"Восьмёрка (Bowtie)","010111011|001000001001":"Анти-Рыбка (Antisune)","010111011|100100000100":"Рыбка (Sune)","101011111|010000000010":"Углы на месте (Стрела)","010011101|000100010011":"Неудобная форма (Правая)","001110011|110010001000":"Неудобная форма (Левая)","000011111|010100000011":"Буква P (Диван левый)","000110111|010110000001":"Буква P (Диван правый)","001111001|110000011000":"Буква T (Ключ / Галстук)","000111101|010100010001":"Буква C (Город)","001110110|010010100001":"Рыбка (Галстук / Флаг)","001011110|110001000010":"Буква W (Левая)","001110110|110011000000":"Рыбка (Брошь)","001011110|010000100011":"Буква W (Правая)","001111100|010000110001":"Молния (Правая)","011010110|000010100011":"Молния (Левая)","001110011|010010000101":"Неудобная форма (Длинная правая)","010011101|101000010010":"Неудобная форма (Длинная левая)","000011111|111000000010":"Буква P (Анти-диван левый)","000110111|111010000000":"Буква P (Анти-диван правый)","001111001|010000010101":"Буква T (Палка + глазки)","000111101|111000010000":"Буква C (Скоба)","000011010|010100101011":"Буква L (Левая)","000011010|110101001010":"Буква L (Правая)","000011010|111001000110":"Буква L (Толстая правая)","000011010|011000100111":"Буква L (Толстая левая)","000111000|011000110101":"Линия (Двойной пиф-паф)","000111000|010100111001":"Линия (Широкая)","000011010|010101000111":"Буква L (Двойная левая)","000011010|111000101010":"Буква L (Двойная правая)","000111000|111000111000":"Линия (Шоссе)","000111000|010101010101":"Линия (Рельсы)","101111101|010000010000":"Углы на месте (Бабочка / H-ребро)"};

export function caseDisplayName(item) {
  if (item.stage === 'F2L') return `F2L ${item.caseId}`;
  if (item.stage === 'OLL') {
    // Собственное название из источника (например, «Буква W» у OLL 57) главнее
    // вычисленного по форме: так карточка совпадает с книгой, а разные случаи
    // с одинаковой формой не получают одинаковый заголовок.
    const hasCustomTitle = item.title && !/^OLL\s+\d+$/i.test(item.title.trim());
    let label = hasCustomTitle ? item.title : null;
    if (!label && item.algorithm) {
      try { label = ollNameByMask[ollCanonicalMaskKey(item.algorithm)] || null; } catch {}
    }
    if (!label) label = caseGroupLabels[item.group] ?? item.group;
    return `OLL ${item.caseId} · ${label}`;
  }
  if (item.stage === 'PLL') {
    if (item.title && item.title.includes('(')) return item.title;
    return `${item.title} · ${caseGroupLabels[item.group] ?? item.group}`;
  }
  return item.title || `${item.stage} ${item.caseId}`;
}