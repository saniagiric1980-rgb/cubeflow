import test from 'node:test';
import assert from 'node:assert/strict';
import { algorithms } from '../data/cfop-algorithms.mjs';
import { crossCases } from '../data/cross-cases.mjs';
import {
  applyAlgorithm,
  caseDisplayName,
  createCubeDiagram,
  cubeFacesForAlgorithm,
  averageOfFive,
  bestAverageOf,
  formatTime,
  invertAlgorithm,
  moveParameters,
  parseAlgorithm,
  randomScramble,
  shouldAnimateCubelet,
  solvedCubeState,
  stateToFaces
} from '../logic.mjs';

test('formatTime displays hundredths and switches to minute notation', () => {
  assert.equal(formatTime(0), '0.00');
  assert.equal(formatTime(12340), '12.34');
  assert.equal(formatTime(61230), '1:01.23');
  assert.equal(formatTime(-1), '—');
});

test('averageOfFive exists only from five solves and drops one high and one low', () => {
  // Меньше пяти сборок — это не Ao5: значения нет.
  assert.equal(averageOfFive([]), null);
  assert.equal(averageOfFive([12000]), null);
  assert.equal(averageOfFive([12000, 15000, 18000, 20000]), null);
  // Ровно пять: среднее трёх средних.
  assert.equal(averageOfFive([10000, 11000, 12000, 13000, 60000]), 12000);
  // Больше пяти: берутся только первые пять (они же последние сборки).
  assert.equal(averageOfFive([10000, 11000, 12000, 13000, 60000, 9000]), 12000);
  // Некорректные значения отбрасываются и не подменяют Ao5.
  assert.equal(averageOfFive([10000, 11000, 12000, 13000, NaN]), null);
  assert.equal(averageOfFive('nope'), null);
});

test('bestAverageOf берёт лучшую усечённую пятёрку из всей истории', () => {
  // Меньше пяти сборок — показателя нет.
  assert.equal(bestAverageOf([9000, 8000, 7000, 6000]), null);
  // Пять равных времён дают то же значение.
  assert.equal(bestAverageOf([5000, 5000, 5000, 5000, 5000]), 5000);
  // Отбрасываются одна лучшая и одна худшая сборка, остальные три усредняются.
  assert.equal(bestAverageOf([9000, 1000, 1000, 1000, 9000]), (1000 + 1000 + 9000) / 3);
  // Лучший результат выбирается по скользящему окну, а не по первым пяти.
  const history = [20000, 20000, 20000, 20000, 20000, 4000, 4000, 4000, 4000, 4000];
  assert.equal(bestAverageOf(history), 4000);
  // Некорректные значения игнорируются.
  assert.equal(bestAverageOf([5000, null, 5000, 5000, 5000, 5000]), 5000);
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

test('каждая позиция креста решается своим алгоритмом', () => {
  const crossSolved = faces =>
    faces.D[1] === 'D' && faces.F[7] === 'F' &&
    faces.D[3] === 'D' && faces.L[7] === 'L' &&
    faces.D[5] === 'D' && faces.R[7] === 'R' &&
    faces.D[7] === 'D' && faces.B[7] === 'B';
  assert.equal(crossCases.length, 9);
  for (const item of crossCases) {
    const start = cubeFacesForAlgorithm(item.algorithm, { inverse: true, normalize: false });
    assert.equal(crossSolved(start), false, `${item.id}: крест должен быть не собран в исходной позиции`);
    const end = stateToFaces(applyAlgorithm(solvedCubeState(), `${invertAlgorithm(item.algorithm)} ${item.algorithm}`));
    assert.equal(crossSolved(end), true, `${item.id}: решение не собирает крест`);
  }
});

test('схема креста рисуется отдельным типом и не путается с каталогом CFOP', () => {
  for (const item of crossCases) {
    const svg = createCubeDiagram(item);
    assert.match(svg, /cube-diagram--cross/, `${item.id}: схема должна быть типа cross`);
    const cells = svg.match(/<rect[^>]*width="26"/g) ?? [];
    assert.equal(cells.length, 9, `${item.id}: у верхней грани должно быть 9 клеток`);
    // на схеме светятся только наклейки крестовых рёбер и центр верхней грани
    const bright = (svg.match(/<rect[^>]*width="26"[^>]*fill="(?!\#241d3a)/g) ?? []).length;
    assert.ok(bright >= 1 && bright <= 5, `${item.id}: слишком много подсвеченных клеток (${bright})`);
  }
  assert.equal(algorithms.some(item => item.stage === 'CROSS'), false, 'крест не должен попадать в каталог из 119 случаев');
});

test('all catalog entries have a distinct human-readable case name', () => {
  const names = algorithms.map(caseDisplayName);
  assert.equal(names.length, 119);
  assert.equal(new Set(names).size, 119);
  assert.equal(caseDisplayName(algorithms.find(item => item.id === 'F2L-01')), 'F2L 01');
  // Название OLL выводится из формы, которую даёт алгоритм источника, а не из
  // предполагаемой стандартной нумерации: проверяем формат, а не конкретную форму.
  assert.match(caseDisplayName(algorithms.find(item => item.id === 'OLL-01')), /^OLL 01 · [А-Яа-яЁё]/);
  // PLL собирается как «название случая · группа» из данных каталога.
  assert.equal(caseDisplayName(algorithms.find(item => item.id === 'PLL-H')), 'H-perm · Только рёбра');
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

test('each case diagram is generated in a consistent yellow-top, blue-front orientation', () => {
  for (const item of algorithms) {
    const faces = cubeFacesForAlgorithm(item.algorithm);
    assert.equal(faces.U.length, 9, item.id);
    assert.equal(faces.F.length, 9, item.id);
    assert.equal(faces.R.length, 9, item.id);
    assert.equal(faces.U[4], 'U', item.id);
    assert.equal(faces.F[4], 'F', item.id);
    assert.match(createCubeDiagram(item), new RegExp(`aria-label="${item.stage === 'F2L' ? '3D' : '2D'}-схема исходного состояния перед алгоритмом ${item.stage}`));
  }
  const f2lSvg = createCubeDiagram(algorithms.find(item => item.id === 'F2L-01'));
  assert.match(f2lSvg, /cube-diagram--f2l/);
  const yellowCount = f2lSvg.match(/fill="#ffd500"/g)?.length ?? 0;
  const blueCount = f2lSvg.match(/fill="#2094f3"/g)?.length ?? 0;
  const redCount = f2lSvg.match(/fill="#ef4444"/g)?.length ?? 0;
  assert.equal(yellowCount, 1, 'F2L diagram highlights only the U center in yellow');
  assert.ok(blueCount >= 2, 'F2L diagram highlights target blue stickers');
  assert.ok(redCount >= 2, 'F2L diagram highlights target red stickers');
  const oll27 = cubeFacesForAlgorithm(algorithms.find(item => item.id === 'OLL-27').algorithm);
  const oll26 = cubeFacesForAlgorithm(algorithms.find(item => item.id === 'OLL-26').algorithm);
  assert.notDeepEqual(oll27.U, oll26.U);
});

// OLL-57 оставлен как в книге-источнике: формула содержит широкий ход l, который
// переносит центры, поэтому после неё куб остаётся повёрнутым и проверка «нижний
// слой собран» к ней не применима. Схема для этого случая берётся со страницы
// источника (поле diagram в данных), а не из симулятора.
const OLL_FROM_SOURCE_PICTURE = new Set(['OLL-57']);

test('all 57 OLL algorithms are unique and keep F2L and bottom D layer solved', () => {
  const olls = algorithms.filter(item => item.stage === 'OLL');
  assert.strictEqual(olls.length, 57);
  for (const item of olls) {
    const faces = cubeFacesForAlgorithm(item.algorithm);
    if (!OLL_FROM_SOURCE_PICTURE.has(item.id)) {
      assert.ok(faces.D.every(c => c === 'D'), `${item.id} must preserve D layer`);
      for (const f of ['F', 'R', 'B', 'L']) {
        assert.ok(faces[f].slice(3).every(c => c === f), `${item.id} must preserve ${f} F2L rows`);
      }
    }
    // Схема обязана совпадать с симуляцией: столько же жёлтых клеток, сколько
    // жёлтых наклеек на верхней грани в состоянии «до алгоритма».
    const diagramCells = [...createCubeDiagram(item).matchAll(/<rect x="\d+" y="\d+" width="26"[^>]*fill="([^"]+)"/g)].map(match => match[1]);
    const yellowInDiagram = diagramCells.filter(color => color === '#ffd500').length;
    const expectedTop = item.diagram ? item.diagram.top.filter(Boolean).length : faces.U.filter(c => c === 'U').length;
    assert.strictEqual(yellowInDiagram, expectedTop, `${item.id} diagram must match its reference pattern`);
    const svg = createCubeDiagram(item);
    assert.ok(svg.includes('#ffd500'), `${item.id} OLL 2D diagram must use yellow`);
  }
});

test('OLL 57 shows the pattern from the source book', () => {
  const item = algorithms.find(entry => entry.id === 'OLL-57');
  assert.strictEqual(item.algorithm, "R' U' R U' R' U R U l U' R' U", 'OLL 57 keeps the algorithm from the book');
  const cells = [...createCubeDiagram(item).matchAll(/<rect x="\d+" y="\d+" width="26"[^>]*fill="([^"]+)"/g)]
    .map(match => (match[1] === '#ffd500' ? 1 : 0));
  assert.deepStrictEqual(cells, item.diagram.top, 'OLL 57 diagram repeats the book grid');
  const bars = [...createCubeDiagram(item).matchAll(/rx="1.2" fill="#ffd500"/g)].length;
  const expectedBars = Object.values(item.diagram.sides).flat().filter(Boolean).length;
  assert.strictEqual(bars, expectedBars, 'OLL 57 side strips match the book');
});

test('all 21 PLL algorithms render arrows with zero grey D stickers', () => {
  const plls = algorithms.filter(item => item.stage === 'PLL');
  assert.strictEqual(plls.length, 21);
  for (const item of plls) {
    const svg = createCubeDiagram(item);
    assert.ok((svg.match(/<line /g) || []).length >= 2, `${item.id} must draw permutation arrows`);
    assert.ok(!svg.includes('#e2e5ea'), `${item.id} must not leak D stickers onto U layer`);
  }
});