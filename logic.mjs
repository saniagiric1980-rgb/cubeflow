export function formatTime(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const centiseconds = Math.floor(ms / 10);
  const cs = String(centiseconds % 100).padStart(2, '0');
  const totalSeconds = Math.floor(centiseconds / 100);
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  const minutes = Math.floor(totalSeconds / 60);
  return minutes > 0 ? `${minutes}:${seconds}.${cs}` : `${totalSeconds}.${cs}`;
}

export function trimmedAverage(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const counted = sorted.length >= 5 ? sorted.slice(1, -1) : sorted;
  return counted.reduce((sum, value) => sum + value, 0) / counted.length;
}

const caseGroupLabels = {
  'Dot Case': 'Точка',
  'Square Shapes': 'Квадрат',
  'Lightning Shapes': 'Молния',
  'Fish Shapes': 'Рыбка',
  'Knight Move Shapes': 'Ход конём',
  OCLL: 'Ориентация углов',
  'All Corners Oriented': 'Углы ориентированы',
  'Awkward Shapes': 'Сложная форма',
  'P Shapes': 'Форма P',
  'T Shapes': 'Форма T',
  'C Shapes': 'Форма C',
  'W Shapes': 'Форма W',
  'L Shapes': 'Форма L',
  'Line Shapes': 'Линия',
  'Edges only': 'Только рёбра',
  'Corners only': 'Только углы',
  'Adjacent corner swap': 'Соседняя перестановка углов',
  'Diagonal corner swap': 'Диагональная перестановка углов',
  'Double cycle': 'Двойной цикл'
};

export function caseDisplayName(item) {
  if (item.stage === 'F2L') return `F2L ${item.caseId}`;
  if (item.stage === 'OLL') return `OLL ${item.caseId} · ${caseGroupLabels[item.group] ?? item.group}`;
  if (item.stage === 'PLL') return `${item.title} · ${caseGroupLabels[item.group] ?? item.group}`;
  return item.title || `${item.stage} ${item.caseId}`;
}

export function randomScramble(random = Math.random) {
  const faces = ['R', 'L', 'U', 'D', 'F', 'B'];
  const suffixes = ['', "'", '2'];
  const moves = [];
  while (moves.length < 20) {
    const face = faces[Math.floor(random() * faces.length)];
    if (moves.at(-1)?.[0] === face) continue;
    moves.push(face + suffixes[Math.floor(random() * suffixes.length)]);
  }
  return moves.join(' ');
}

const colors = {
  U: '#c5ff3d', D: '#f7f0df', R: '#ff5b72', L: '#ff984b',
  F: '#53ddb6', B: '#5a91ff', dark: '#302940', outline: '#211a31'
};
const f2lColors = {
  U: '#7a7580', D: '#f4efe4', R: '#35c875', L: '#66616d',
  F: '#f14a56', B: '#66616d', dark: '#34313b', outline: '#211a31'
};

const faceDefinitions = [
  { face: 'U', normal: [0, 1, 0], at: (row, col) => [col - 1, 1, row - 1] },
  { face: 'D', normal: [0, -1, 0], at: (row, col) => [col - 1, -1, 1 - row] },
  { face: 'F', normal: [0, 0, 1], at: (row, col) => [col - 1, 1 - row, 1] },
  { face: 'B', normal: [0, 0, -1], at: (row, col) => [1 - col, 1 - row, -1] },
  { face: 'R', normal: [1, 0, 0], at: (row, col) => [1, 1 - row, 1 - col] },
  { face: 'L', normal: [-1, 0, 0], at: (row, col) => [-1, 1 - row, col - 1] }
];

const facelets = [];
const faceletIds = Object.fromEntries(faceDefinitions.map(({ face }) => [face, []]));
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
    baseDirection = move === 'S' ? -1 : 1; // M turns like L; E like D; S like F.
    const coordinate = { x: 0, y: 1, z: 2 }[axis];
    return { axis, baseDirection: prime ? -baseDirection : baseDirection, turns: halfTurn ? 2 : 1, include: position => position[coordinate] === 0, rotateCenters: true };
  } else {
    axis = { x: 'x', y: 'y', z: 'z' }[move];
    baseDirection = -1; // Cube rotations x/y/z follow R/U/F respectively.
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
        let position = sticker.position;
        let normal = sticker.normal;
        position = rotateVector(position, axis, baseDirection);
        normal = rotateVector(normal, axis, baseDirection);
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
  const state = normalize ? normalizeCubeOrientation(result) : result;
  return Object.fromEntries(Object.entries(faceletIds).map(([face, ids]) => [face, ids.map(index => state[index])]));
}

function interpolateFace(quad, u, v) {
  const [p0, p1, p2, p3] = quad;
  return {
    x: (1 - u) * (1 - v) * p0[0] + u * (1 - v) * p1[0] + u * v * p2[0] + (1 - u) * v * p3[0],
    y: (1 - u) * (1 - v) * p0[1] + u * (1 - v) * p1[1] + u * v * p2[1] + (1 - u) * v * p3[1]
  };
}

function drawFace(quad, swatches, faceName, { mutedSolved = false, palette = colors } = {}) {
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
    const points = corners.map(point => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' ');
    const fill = mutedSolved && face === faceName ? palette.dark : palette[face] ?? palette.dark;
    return `<polygon points="${points}" fill="${fill}" stroke="${palette.outline}" stroke-width="1.1" stroke-linejoin="round"/>`;
  }).join('');
}

export function createCubeDiagram(item) {
  const faces = cubeFacesForAlgorithm(item.algorithm);
  const isF2L = item.stage === 'F2L';
  const style = isF2L ? { palette: f2lColors } : {};
  const topFace = [[55, 4], [104, 29], [55, 54], [6, 29]];
  const frontFace = [[6, 29], [55, 54], [55, 101], [6, 76]];
  const rightFace = [[55, 54], [104, 29], [104, 76], [55, 101]];
  const title = String(item.title || item.stage || 'CFOP case').replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const stage = String(item.stage || 'CFOP').replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return `<svg class="cube-diagram${isF2L ? ' cube-diagram--f2l' : ''}" viewBox="0 0 110 108" role="img" aria-label="3D-схема исходного состояния перед алгоритмом ${stage} ${title}; состояние построено обратным применением алгоритма к собранному кубу" xmlns="http://www.w3.org/2000/svg"><ellipse cx="55" cy="99" rx="36" ry="5" fill="#0e0a16" opacity=".65"/>${drawFace(rightFace, faces.R, 'R', style)}${drawFace(frontFace, faces.F, 'F', style)}${drawFace(topFace, faces.U, 'U', style)}</svg>`;
}
