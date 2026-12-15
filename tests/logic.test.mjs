import test from 'node:test';
import assert from 'node:assert/strict';
import { algorithms } from '../data/cfop-algorithms.mjs';
import {
  applyAlgorithm,
  caseDisplayName,
  createCubeDiagram,
  cubeFacesForAlgorithm,
  formatTime,
  invertAlgorithm,
  moveParameters,
  parseAlgorithm,
  randomScramble,
  shouldAnimateCubelet,
  solvedCubeState,
  trimmedAverage
} from '../logic.mjs';

test('formatTime displays hundredths and switches to minute notation', () => {
  assert.equal(formatTime(0), '0.00');
  assert.equal(formatTime(12340), '12.34');
  assert.equal(formatTime(61230), '1:01.23');
  assert.equal(formatTime(-1), '—');
});

test('trimmedAverage uses arithmetic mean until five solves, then drops one high and low', () => {
  assert.equal(trimmedAverage([]), null);
  assert.equal(trimmedAverage([12000, 15000, 18000]), 15000);
  assert.equal(trimmedAverage([10000, 11000, 12000, 13000, 60000]), 12000);
});

test('randomScramble creates 20 legal-looking turns and never repeats a face consecutively', () => {
  const sequence = randomScramble();
  const moves = sequence.split(' ');
  assert.equal(moves.length, 20);
  for (let i = 0; i < moves.length; i++) {
    assert.match(moves[i], /^[RLUDFB](?:'|2)?$/);
    if (i > 0) assert.notEqual(moves[i][0], moves[i - 1][0]);
  }
});

test('randomScramble can use a deterministic random source', () => {
  let call = 0;
  const sequence = randomScramble(() => {
    const value = call % 2 === 0 ? (Math.floor(call / 2) % 6) / 6 : 0;
    call += 1;
    return value;
  });
  assert.equal(sequence.split(' ').length, 20);
  assert.ok(sequence.split(' ').every((move, index, moves) => index === 0 || move[0] !== moves[index - 1][0]));
});

test('catalog contains every standard CFOP case with unique identifiers', () => {
  const counts = Object.fromEntries(['F2L', 'OLL', 'PLL'].map(stage => [stage, algorithms.filter(item => item.stage === stage).length]));
  assert.deepEqual(counts, { F2L: 41, OLL: 57, PLL: 21 });
  assert.equal(algorithms.length, 119);
  assert.equal(new Set(algorithms.map(item => item.id)).size, 119);
  for (const stage of ['F2L', 'OLL']) {
    const expected = stage === 'F2L' ? 41 : 57;
    const ids = algorithms.filter(item => item.stage === stage).map(item => Number(item.caseId));
    assert.deepEqual(ids.sort((a, b) => a - b), Array.from({ length: expected }, (_, i) => i + 1));
  }
});

test('all catalog entries have a distinct human-readable case name', () => {
  const names = algorithms.map(caseDisplayName);
  assert.equal(names.length, 119);
  assert.equal(new Set(names).size, 119);
  assert.equal(caseDisplayName(algorithms.find(item => item.id === 'F2L-01')), 'F2L 01');
  assert.match(caseDisplayName(algorithms.find(item => item.id === 'OLL-01')), /OLL 01 · Точка/);
  assert.match(caseDisplayName(algorithms.find(item => item.id === 'PLL-H')), /H-perm · Только рёбра/);
});

test('all catalog sequences parse with the supported cube notation', () => {
  for (const item of algorithms) {
    assert.ok(parseAlgorithm(item.algorithm).length > 0, item.id);
    assert.ok(item.source.startsWith('https://'), item.id);
  }
  assert.deepEqual(parseAlgorithm("(R U′ R')"), ['R', 'U\'', "R'"]);
});

test('every algorithm and its inverse return the simulated cube to solved state', () => {
  const solved = solvedCubeState();
  for (const item of algorithms) {
    const caseState = applyAlgorithm(solved, item.algorithm);
    assert.deepEqual(applyAlgorithm(caseState, invertAlgorithm(item.algorithm)), solved, item.id);
  }
});

test('face centers rotate with outer turns and move through M/E/S slices', () => {
  assert.equal(shouldAnimateCubelet([1, 0, 0], moveParameters('R')), true);
  assert.equal(shouldAnimateCubelet([0, 1, 0], moveParameters('R')), false);
  assert.equal(shouldAnimateCubelet([1, 0, 0], moveParameters('r')), true);
  assert.equal(shouldAnimateCubelet([0, 1, 0], moveParameters('r')), true);
  assert.equal(shouldAnimateCubelet([0, 1, 0], moveParameters('M')), true);
  assert.equal(shouldAnimateCubelet([1, 0, 0], moveParameters('E')), true);
  assert.equal(shouldAnimateCubelet([0, 1, 0], moveParameters('S')), true);
  assert.equal(shouldAnimateCubelet([0, 1, 0], moveParameters('x')), true);
});

test('slice turns update center sticker positions in the simulator', () => {
  const solved = solvedCubeState();
  for (const move of ['M', 'E', 'S']) {
    const faces = cubeFacesForAlgorithm(move, { inverse: false, normalize: false });
    assert.ok(['U', 'D', 'F', 'B', 'L', 'R'].some(face => faces[face][4] !== face), move);
    assert.deepEqual(applyAlgorithm(applyAlgorithm(solved, move), invertAlgorithm(move)), solved, move);
  }
});

test('each case diagram is generated in a consistent yellow-top, green-front orientation', () => {
  for (const item of algorithms) {
    const faces = cubeFacesForAlgorithm(item.algorithm);
    assert.equal(faces.U.length, 9, item.id);
    assert.equal(faces.F.length, 9, item.id);
    assert.equal(faces.R.length, 9, item.id);
    assert.equal(faces.U[4], 'U', item.id);
    assert.equal(faces.F[4], 'F', item.id);
    assert.match(createCubeDiagram(item), new RegExp(`aria-label="3D-схема исходного состояния перед алгоритмом ${item.stage}`));
  }
  const f2lSvg = createCubeDiagram(algorithms.find(item => item.id === 'F2L-01'));
  assert.match(f2lSvg, /cube-diagram--f2l/);
  const f2lFaces = cubeFacesForAlgorithm(algorithms.find(item => item.id === 'F2L-01').algorithm);
  for (const [face, color] of [['U', '#7a7580'], ['F', '#f14a56'], ['R', '#35c875']]) {
    const visibleStickers = ['U', 'F', 'R'].flatMap(visibleFace => f2lFaces[visibleFace]).filter(sticker => sticker === face).length;
    const coloredStickers = f2lSvg.match(new RegExp(`fill="${color}"`, 'g'))?.length ?? 0;
    assert.equal(coloredStickers, visibleStickers, `${face} face retains its reference color`);
  }
  const oll27 = cubeFacesForAlgorithm(algorithms.find(item => item.id === 'OLL-27').algorithm);
  const oll26 = cubeFacesForAlgorithm(algorithms.find(item => item.id === 'OLL-26').algorithm);
  assert.notDeepEqual(oll27.U, oll26.U);
});
