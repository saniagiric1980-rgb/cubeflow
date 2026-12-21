// ============================================================
// CubeFlow — 3D Cube Viewer
// Интерактивный просмотр алгоритмов F2L / OLL / PLL
// Совместим с исходным logic.mjs
// ============================================================

// three.js лежит в репозитории (vendor/three), внешний CDN не требуется.
import * as THREE from
  './vendor/three/three.module.js';

import {
  CUBE_COLORS,
  F2L_LIGHT_PALETTE,
  applyAlgorithm,
  caseDisplayName,
  getF2LContext,
  invertAlgorithm,
  moveParameters,
  parseAlgorithm,
  shouldAnimateCubelet,
  solvedCubeState,
  stateToFaces
} from './logic.mjs?v=20261221j';


// ============================================================
// HTML-ЭЛЕМЕНТЫ
// ============================================================

const dialog = document.querySelector('#cube-viewer');

const canvasHost = document.querySelector(
  '#cube-viewer-canvas'
);

const title = document.querySelector(
  '#cube-viewer-title'
);

const subtitle = document.querySelector(
  '#cube-viewer-subtitle'
);

const eyebrow = document.querySelector(
  '#cube-viewer-eyebrow'
);

const status = document.querySelector(
  '#cube-viewer-status'
);

const playButton = document.querySelector(
  '#cube-viewer-play'
);

const resetButton = document.querySelector(
  '#cube-viewer-reset'
);

const speedInput = document.querySelector(
  '#cube-viewer-speed'
);

const speedLabel = document.querySelector(
  '#cube-viewer-speed-label'
);

const moveList = document.querySelector(
  '#cube-viewer-moves'
);

const controlsBar = dialog?.querySelector(
  '.cube-viewer-controls'
);


// ============================================================
// НАСТРОЙКИ
// ============================================================

const SETTINGS = {

  cubeletSize: 0.94,

  innerColor: '#17131d',

  edgeColor: '#100d15',

  cameraFov: 34,

  defaultZoom: 9.3,

  minZoom: 5.2,

  maxZoom: 18,

  turnDuration: 680,

  rotationSensitivity: 0.0085,

  rotationDamping: 0.9,

  cameraSmoothing: 0.22,

  zoomSmoothing: 0.16,

  showCenterMarks: true,

  debug: false

};


// ============================================================
// РУЧНЫЕ НАСТРОЙКИ OLL
// ============================================================

const MANUAL_OLL_CASES = {

  'OLL-57': {

    name: 'Буква W',

    // Оригинальная последовательность из книги.
    algorithm: "R' U' R U' R' U R U l U' R' U",

    // Ориентация собранного куба после алгоритма.
    finalOrientation: "x'",

    // Схема для проверки.
    expectedTop: [
      1, 0, 0,
      1, 1, 0,
      0, 1, 1
    ],

    expectedSides: {
      top: [0, 1, 0],
      right: [1, 1, 0],
      bottom: [1, 0, 0],
      left: [0, 0, 0]
    }

  }

};


// ============================================================
// THREE.JS
// ============================================================

let renderer = null;

let scene = null;

let camera = null;

let orbitRoot = null;

let cubeBody = null;

let geometry = null;

let edgeGeometry = null;

let edgeMaterial = null;

let centerMarkGeometry = null;

let centerMarkMaterial = null;

let resizeObserver = null;

let cubies = [];

const materialByColor = new Map();

const axisVectors = {

  x: new THREE.Vector3(1, 0, 0),

  y: new THREE.Vector3(0, 1, 0),

  z: new THREE.Vector3(0, 0, 1)

};

const defaultCameraDir = new THREE.Vector3(
  4.5,
  4.2,
  5.2
).normalize();


// ============================================================
// СОСТОЯНИЕ ПРОСМОТРА
// ============================================================

let item = null;

let tokens = [];

let initialState = [];

let currentState = [];

let moveIndex = 0;

let playbackId = 0;

let playbackTask = null;

let playing = false;

let stepping = false;

let renderLoopActive = false;

let dragging = false;

let previousPointer = null;

let targetRotX = 0;

let targetRotY = 0;

let velRotX = 0;

let velRotY = 0;

let targetZoom = SETTINGS.defaultZoom;

let fitZoom = SETTINGS.defaultZoom;


// ============================================================
// ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
// ============================================================

function getItemId(algorithmCase) {

  if (algorithmCase.id) {

    return algorithmCase.id;

  }

  return (
    algorithmCase.stage +
    '-' +
    String(algorithmCase.caseId).padStart(2, '0')
  );

}


function isManualOLL57(algorithmCase) {

  return (

    algorithmCase.stage === 'OLL' &&

    (
      getItemId(algorithmCase) === 'OLL-57' ||
      String(algorithmCase.caseId) === '57'
    )

  );

}


// Склонение слова «ход» для подзаголовка: «1 ход», «3 хода», «5 ходов».
function movesWord(count) {
  const lastTwo = count % 100;

  const last = count % 10;

  if (last === 1 && lastTwo !== 11) return 'ход';

  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return 'хода';

  return 'ходов';

}

function getViewerAlgorithm(algorithmCase) {

  if (isManualOLL57(algorithmCase)) {

    return MANUAL_OLL_CASES['OLL-57'].algorithm;

  }

  return String(
    algorithmCase.algorithm ?? ''
  ).trim();

}


// Проверяет собранность кубика независимо
// от того, какой цвет находится сверху.

function isCubeSolved(state) {

  const faces = stateToFaces(state);

  return Object.values(faces).every(

    face => face.every(

      color => color === face[4]

    )

  );

}


// ============================================================
// СОЗДАНИЕ НАЧАЛЬНОГО СОСТОЯНИЯ
// ============================================================

function createInitialState(algorithmCase) {

  const algorithm = getViewerAlgorithm(
    algorithmCase
  );

  const inverse = invertAlgorithm(algorithm);


  // ----------------------------------------------------------
  // OLL-57
  // ----------------------------------------------------------

  if (isManualOLL57(algorithmCase)) {

    const manual = MANUAL_OLL_CASES['OLL-57'];

    // Сначала ориентируем собранный куб так,
    // как он будет ориентирован после алгоритма.

    const finalState = applyAlgorithm(

      solvedCubeState(),

      manual.finalOrientation

    );

    // Затем выполняем обратный алгоритм.

    const state = applyAlgorithm(

      finalState,

      inverse

    );

    if (SETTINGS.debug) {

      validateOLL57(state, algorithm);

    }

    return state;

  }


  // ----------------------------------------------------------
  // ОСТАЛЬНЫЕ OLL
  // ----------------------------------------------------------

  if (algorithmCase.stage === 'OLL') {

    const forwardState = applyAlgorithm(

      solvedCubeState(),

      algorithm

    );

    const forwardFaces = stateToFaces(
      forwardState
    );

    // Создаём собранный куб с такой же ориентацией
    // центров, как после выполнения алгоритма.

    const finalState = solvedCubeState().map(

      face => forwardFaces[face][4]

    );

    return applyAlgorithm(

      finalState,

      inverse

    );

  }


  // ----------------------------------------------------------
  // F2L И PLL
  // ----------------------------------------------------------

  return applyAlgorithm(

    solvedCubeState(),

    inverse

  );

}


// ============================================================
// ДИАГНОСТИКА OLL-57
// ============================================================

function validateOLL57(state, algorithm) {

  const expected = MANUAL_OLL_CASES['OLL-57'];

  const faces = stateToFaces(state);

  const check = color => color === 'U' ? 1 : 0;

  const top = faces.U.map(check);

  const sides = {

    top: [2, 1, 0].map(

      index => check(faces.B[index])

    ),

    right: [2, 1, 0].map(

      index => check(faces.R[index])

    ),

    bottom: [0, 1, 2].map(

      index => check(faces.F[index])

    ),

    left: [0, 1, 2].map(

      index => check(faces.L[index])

    )

  };

  const topCorrect = top.every(

    (value, index) =>

      value === expected.expectedTop[index]

  );

  const sidesCorrect = Object.keys(sides).every(

    side => sides[side].every(

      (value, index) =>

        value === expected.expectedSides[side][index]

    )

  );

  const lowerLayersCorrect =

    faces.D.every(color => color === 'D') &&

    ['F', 'R', 'B', 'L'].every(

      face => faces[face]
        .slice(3)
        .every(color => color === face)

    );

  const result = applyAlgorithm(

    state,

    algorithm

  );

  const solvesCube = isCubeSolved(result);

  console.group('CubeFlow — проверка OLL-57');

  console.log('Алгоритм:', algorithm);

  console.log('Исходные грани:', faces);

  console.log('Верхняя грань:');

  console.table([

    top.slice(0, 3),

    top.slice(3, 6),

    top.slice(6, 9)

  ]);

  console.log('Боковые наклейки:', sides);

  console.table({

    'Жёлтый центр сверху': faces.U[4] === 'U',

    'Верхняя грань совпадает': topCorrect,

    'Боковые полоски совпадают': sidesCorrect,

    'Нижние два слоя собраны': lowerLayersCorrect,

    'Алгоритм собирает куб': solvesCube

  });

  if (

    !topCorrect ||

    !sidesCorrect ||

    !lowerLayersCorrect ||

    !solvesCube

  ) {

    console.warn(

      'OLL-57: обнаружено несовпадение со схемой книги.'

    );

  }

  console.groupEnd();

  return {

    topCorrect,

    sidesCorrect,

    lowerLayersCorrect,

    solvesCube

  };

}


// ============================================================
// ПАНЕЛЬ ПРОГРЕССА
// ============================================================

function ensureEnhancedControls() {

  if (!dialog) return;

  dialog.querySelector(
    '#cube-viewer-prev'
  )?.remove();

  dialog.querySelector(
    '#cube-viewer-next'
  )?.remove();

  dialog.querySelector(
    '#cube-viewer-camera'
  )?.remove();

  let slider = dialog.querySelector(
    '#cube-viewer-progress'
  );

  if (!slider) {

    const wrap = document.createElement('div');

    wrap.className = 'viewer-progress-wrap';

    wrap.innerHTML = `

      <input
        id="cube-viewer-progress"
        class="viewer-progress"
        type="range"
        min="0"
        max="1"
        step="1"
        value="0"
        aria-label="Прогресс алгоритма"
      >

    `;

    if (moveList?.parentNode) {

      moveList.parentNode.insertBefore(

        wrap,

        moveList

      );

    } else if (controlsBar?.parentNode) {

      controlsBar.parentNode.append(wrap);

    } else {

      dialog.append(wrap);

    }

    slider = wrap.querySelector(
      '#cube-viewer-progress'
    );

  }

  if (slider && !slider.dataset.bound) {

    slider.dataset.bound = 'true';

    slider.addEventListener('input', event => {

      jumpToMove(Number(event.target.value));

    });

  }

}


// ============================================================
// МАТЕРИАЛЫ КУБИКА
// ============================================================

function getMaterial(color) {

  if (materialByColor.has(color)) {

    return materialByColor.get(color);

  }

  const lower = color.toLowerCase();

  const isWhite = lower === '#ffffff';

  const isMuted = [

    '#7c8596',

    '#6b7485',

    '#d5dce6',

    '#c9d1dd'

  ].includes(lower);

  const isInner =

    lower === SETTINGS.innerColor.toLowerCase();

  const material = new THREE.MeshStandardMaterial({

    color,

    roughness:

      isWhite ? 0.52 :

      isMuted ? 0.82 :

      isInner ? 0.9 :

      0.45,

    metalness: 0.03,

    emissive:

      (isWhite || isMuted || isInner) ? '#000000' : color,

    emissiveIntensity:

      (isWhite || isMuted || isInner) ? 0 : 0.04

  });

  materialByColor.set(color, material);

  return material;

}


// ============================================================
// ИНДЕКСЫ НАКЛЕЕК
// ============================================================

function stickerIndexForPosition(face, x, y, z) {

  const rowAndColumn = {

    R: [1 - y, 1 - z],

    L: [1 - y, z + 1],

    U: [z + 1, x + 1],

    D: [1 - z, x + 1],

    F: [1 - y, x + 1],

    B: [1 - y, 1 - x]

  }[face];

  return rowAndColumn[0] * 3 + rowAndColumn[1];

}


// ============================================================
// ЦВЕТА КАЖДОГО МАЛЕНЬКОГО КУБИКА
// ============================================================

function colorsForCubie(faces, x, y, z, f2lCtx) {

  const order = [

    'R',

    'L',

    'U',

    'D',

    'F',

    'B'

  ];

  return order.map(face => {

    const onFace =

      face === 'R' ? x === 1 :

      face === 'L' ? x === -1 :

      face === 'U' ? y === 1 :

      face === 'D' ? y === -1 :

      face === 'F' ? z === 1 :

      z === -1;

    if (!onFace) {

      return SETTINGS.innerColor;

    }

    const idx = stickerIndexForPosition(

      face,

      x,

      y,

      z

    );

    const sticker = faces[face][idx];


    // --------------------------------------------------------
    // F2L
    // --------------------------------------------------------

    if (f2lCtx) {

      const fCol = faces.F[4];

      const rCol = faces.R[4];

      const dCol = faces.D[4];

      const muted = face === 'U'

        ? '#7c8596'

        : '#6b7485';

      if (f2lCtx.active.has(`${face}:${idx}`)) {

        if (sticker === fCol) {

          return F2L_LIGHT_PALETTE.F;

        }

        if (sticker === rCol) {

          return F2L_LIGHT_PALETTE.R;

        }

        if (sticker === dCol) {

          return F2L_LIGHT_PALETTE.D;

        }

        if (face === 'U' && idx === 4) {

          return F2L_LIGHT_PALETTE.U;

        }

        return muted;

      }

      if (face === 'D' && sticker === dCol) {

        return CUBE_COLORS.D;

      }

      return muted;

    }


    // --------------------------------------------------------
    // OLL И PLL
    // --------------------------------------------------------

    return CUBE_COLORS[sticker]
      ?? SETTINGS.innerColor;

  });

}


// ============================================================
// ЦЕНТРАЛЬНЫЕ МЕТКИ
// ============================================================

function isCenterCubie(position) {

  return position.filter(

    value => value !== 0

  ).length === 1;

}


function addCenterRotationMark(cubie, x, y, z) {

  if (!SETTINGS.showCenterMarks) return;

  centerMarkGeometry ??= new THREE.BoxGeometry(

    0.15,

    0.035,

    0.012

  );

  centerMarkMaterial ??= getMaterial('#17131d');

  const normal = new THREE.Vector3(x, y, z);

  const top =

    y === 1

      ? new THREE.Vector3(0, 0, -1)

      : y === -1

        ? new THREE.Vector3(0, 0, 1)

        : new THREE.Vector3(0, 1, 0);

  const marker = new THREE.Mesh(

    centerMarkGeometry,

    centerMarkMaterial

  );

  marker.position

    .copy(normal)

    .multiplyScalar(0.478)

    .add(top.multiplyScalar(0.22));

  marker.quaternion.setFromUnitVectors(

    new THREE.Vector3(0, 0, 1),

    normal

  );

  cubie.add(marker);

}


// ============================================================
// ОЧИСТКА КУБИКА
// ============================================================

function clearCube() {

  if (!cubeBody) return;

  for (const cubie of cubies) {

    cubeBody.remove(cubie);

  }

  cubies = [];

}


// ============================================================
// СОЗДАНИЕ 3D-КУБИКА
// ============================================================

function buildCubeFromState(state) {

  if (!cubeBody || !item) return;

  if (!Array.isArray(state) || state.length !== 54) {

    throw new Error(

      'Некорректное состояние кубика: требуется 54 наклейки'

    );

  }

  clearCube();

  const faces = stateToFaces(state);

  const f2lCtx = item.stage === 'F2L'

    ? getF2LContext(faces)

    : null;

  geometry ??= new THREE.BoxGeometry(

    SETTINGS.cubeletSize,

    SETTINGS.cubeletSize,

    SETTINGS.cubeletSize

  );

  edgeGeometry ??= new THREE.EdgesGeometry(

    geometry

  );

  edgeMaterial ??= new THREE.LineBasicMaterial({

    color: SETTINGS.edgeColor,

    transparent: true,

    opacity: 0.9

  });


  for (let x = -1; x <= 1; x++) {

    for (let y = -1; y <= 1; y++) {

      for (let z = -1; z <= 1; z++) {

        const colors = colorsForCubie(

          faces,

          x,

          y,

          z,

          f2lCtx

        );

        const materials = colors.map(getMaterial);

        const cubie = new THREE.Mesh(

          geometry,

          materials

        );

        cubie.position.set(x, y, z);

        cubie.userData.gridPosition = [

          x,

          y,

          z

        ];

        const edges = new THREE.LineSegments(

          edgeGeometry,

          edgeMaterial

        );

        cubie.add(edges);

        if (isCenterCubie([x, y, z])) {

          addCenterRotationMark(

            cubie,

            x,

            y,

            z

          );

        }

        cubeBody.add(cubie);

        cubies.push(cubie);

      }

    }

  }

  currentState = state.slice();

}


// ============================================================
// ПОВОРОТ КООРДИНАТ
// ============================================================

function rotateGridPosition(position, axis, direction) {

  const [x, y, z] = position;

  if (axis === 'x') {

    return direction > 0

      ? [x, -z, y]

      : [x, z, -y];

  }

  if (axis === 'y') {

    return direction > 0

      ? [z, y, -x]

      : [-z, y, x];

  }

  return direction > 0

    ? [-y, x, z]

    : [y, -x, z];

}


// ============================================================
// КАМЕРА
// ============================================================

function resetCamera() {

  targetRotX = 0;

  targetRotY = 0;

  velRotX = 0;

  velRotY = 0;

  targetZoom = Math.max(

    SETTINGS.defaultZoom,

    fitZoom

  );

  if (orbitRoot) {

    orbitRoot.rotation.set(0, 0, 0);

  }

  if (camera) {

    camera.position

      .copy(defaultCameraDir)

      .multiplyScalar(targetZoom);

    camera.lookAt(0, 0, 0);

  }

}


// ============================================================
// АНИМАЦИЯ ЧЕТВЕРТИ ПОВОРОТА
// ============================================================

function animateQuarterTurn(transform, session) {

  const {

    axis,

    baseDirection

  } = transform;

  const selected = cubies.filter(cubie =>

    shouldAnimateCubelet(

      cubie.userData.gridPosition,

      transform

    )

  );

  const axisVector = axisVectors[axis];

  const starts = selected.map(cubie => ({

    cubie,

    position: cubie.position.clone(),

    quaternion: cubie.quaternion.clone(),

    gridPosition: [

      ...cubie.userData.gridPosition

    ]

  }));

  const speed = Math.max(

    0.25,

    Number(speedInput?.value) || 1

  );

  const duration = SETTINGS.turnDuration / speed;

  const targetAngle =

    baseDirection * Math.PI / 2;

  return new Promise(resolve => {

    let elapsed = 0;

    let previousTime = null;

    function frame(now) {

      if (

        session !== playbackId ||

        !dialog.open

      ) {

        resolve(false);

        return;

      }

      if (playing || stepping) {

        if (previousTime !== null) {

          elapsed += now - previousTime;

        }

        previousTime = now;

      } else {

        previousTime = null;

      }

      const rawProgress = Math.min(

        elapsed / duration,

        1

      );

      const progress = rawProgress < 0.5

        ? 4 * rawProgress ** 3

        : 1 - Math.pow(-2 * rawProgress + 2, 3) / 2;

      const angle = targetAngle * progress;

      const turnQuaternion = new THREE.Quaternion()

        .setFromAxisAngle(axisVector, angle);

      for (const start of starts) {

        start.cubie.position

          .copy(start.position)

          .applyAxisAngle(axisVector, angle);

        start.cubie.quaternion

          .copy(turnQuaternion)

          .multiply(start.quaternion);

      }

      if (rawProgress < 1) {

        requestAnimationFrame(frame);

        return;

      }

      for (const start of starts) {

        const newPosition = rotateGridPosition(

          start.gridPosition,

          axis,

          baseDirection

        );

        start.cubie.userData.gridPosition =

          newPosition;

        start.cubie.position.set(

          ...newPosition

        );

        start.cubie.quaternion.normalize();

      }

      resolve(true);

    }

    requestAnimationFrame(frame);

  });

}


// ============================================================
// КНОПКА ВОСПРОИЗВЕДЕНИЯ
// ============================================================

function updatePlayButton() {

  if (!playButton) return;

  if (playing) {

    playButton.innerHTML =

      '<span aria-hidden="true">Ⅱ</span> Пауза';

    return;

  }

  if (moveIndex >= tokens.length) {

    playButton.innerHTML =

      '<span aria-hidden="true">↻</span> Повторить';

    return;

  }

  if (moveIndex > 0 || playbackTask) {

    playButton.innerHTML =

      '<span aria-hidden="true">▶</span> Продолжить';

    return;

  }

  playButton.innerHTML =

    '<span aria-hidden="true">▶</span> Воспроизвести';

}


// ============================================================
// ИНДИКАТОР ПРОГРЕССА
// ============================================================

function renderMoveProgress() {

  if (moveList) {

    const moveNodes = [...moveList.children];

    moveNodes.forEach((node, index) => {

      node.classList.toggle(

        'is-current',

        index === moveIndex && (playing || stepping)

      );

      node.classList.toggle(

        'is-done',

        index < moveIndex

      );

    });

  }

  const slider = dialog.querySelector(

    '#cube-viewer-progress'

  );

  if (slider) {

    slider.max = String(tokens.length);

    slider.value = String(moveIndex);

  }

  if (!status) return;

  const solved =

    currentState.length === 54 &&

    isCubeSolved(currentState);

  if (

    moveIndex >= tokens.length &&

    solved

  ) {

    status.textContent = 'КУБ СОБРАН';

  } else if (

    moveIndex >= tokens.length &&

    !solved

  ) {

    status.textContent = 'АЛГОРИТМ ЗАВЕРШЁН';

  } else if (

    !playing &&

    !stepping &&

    playbackTask

  ) {

    status.textContent = 'ПАУЗА';

  } else if (

    moveIndex === 0 &&

    !playing &&

    !stepping

  ) {

    status.textContent =

      'ГОТОВ К ВОСПРОИЗВЕДЕНИЮ';

  } else {

    const displayedMove = playing || stepping

      ? Math.min(moveIndex + 1, tokens.length)

      : moveIndex;

    status.textContent =

      `ХОД ${displayedMove} / ${tokens.length}`;

  }

}


// ============================================================
// СПИСОК ХОДОВ
// ============================================================

function renderMoveList() {

  if (!moveList) return;

  const elements = tokens.map((token, index) => {

    const move = document.createElement('button');

    const palette = item.stage === 'F2L'

      ? 'f2l'

      : 'standard';

    const face = token[0].toUpperCase();

    const colorClass = 'URFDLB'.includes(face)

      ? ` move-token--${palette}-${face.toLowerCase()}`

      : '';

    move.type = 'button';

    move.className =

      `viewer-move move-token${colorClass}`;

    move.dataset.index = String(index);

    move.textContent = token;

    move.title = `Перейти к ходу ${index + 1}`;

    move.addEventListener('click', () => {

      jumpToMove(index + 1);

    });

    return move;

  });

  moveList.replaceChildren(...elements);

}


// ============================================================
// ОСТАНОВКА ТЕКУЩЕЙ АНИМАЦИИ
// ============================================================

function cancelPlayback() {

  playbackId += 1;

  playbackTask = null;

  playing = false;

  stepping = false;

}


// ============================================================
// ПЕРЕХОД К ОПРЕДЕЛЁННОМУ ХОДУ
// ============================================================

function jumpToMove(targetIndex) {

  if (!item || !initialState.length) return;

  const clamped = Math.max(

    0,

    Math.min(

      tokens.length,

      Math.trunc(targetIndex)

    )

  );

  cancelPlayback();

  moveIndex = clamped;

  const sequence = tokens

    .slice(0, clamped)

    .join(' ');

  const targetState = sequence

    ? applyAlgorithm(initialState, sequence)

    : initialState.slice();

  buildCubeFromState(targetState);

  updatePlayButton();

  renderMoveProgress();

}


// ============================================================
// СБРОС АНИМАЦИИ
// ============================================================

function resetPlayback() {

  if (!item || !initialState.length) return;

  cancelPlayback();

  moveIndex = 0;

  resetCamera();

  buildCubeFromState(initialState);

  updatePlayButton();

  renderMoveProgress();

}


// ============================================================
// ОДИН ХОД ВПЕРЁД
// ============================================================

async function stepForward() {

  if (

    stepping ||

    playing ||

    moveIndex >= tokens.length

  ) {

    return;

  }

  // Если анимация была поставлена на паузу
  // посередине хода, возвращаем точное состояние.

  if (playbackTask) {

    jumpToMove(moveIndex);

  }

  cancelPlayback();

  stepping = true;

  const session = playbackId;

  const token = tokens[moveIndex];

  const transform = moveParameters(token);

  renderMoveProgress();

  try {

    for (

      let turn = 0;

      turn < transform.turns;

      turn++

    ) {

      const done = await animateQuarterTurn(

        transform,

        session

      );

      if (!done) return;

    }

    if (session !== playbackId) return;

    currentState = applyAlgorithm(

      currentState,

      token

    );

    moveIndex += 1;

  } finally {

    if (session === playbackId) {

      stepping = false;

      updatePlayButton();

      renderMoveProgress();

    }

  }

}


// ============================================================
// ОДИН ХОД НАЗАД
// ============================================================

function stepBackward() {

  if (moveIndex <= 0) {

    jumpToMove(0);

    return;

  }

  jumpToMove(moveIndex - 1);

}


// ============================================================
// ВОСПРОИЗВЕДЕНИЕ АЛГОРИТМА
// ============================================================

async function runSequence(session) {

  while (

    moveIndex < tokens.length &&

    session === playbackId

  ) {

    const token = tokens[moveIndex];

    const transform = moveParameters(token);

    renderMoveProgress();

    for (

      let turn = 0;

      turn < transform.turns;

      turn++

    ) {

      const completed = await animateQuarterTurn(

        transform,

        session

      );

      if (!completed) {

        return;

      }

    }

    if (session !== playbackId) {

      return;

    }

    currentState = applyAlgorithm(

      currentState,

      token

    );

    moveIndex += 1;

    renderMoveProgress();

  }

  if (session === playbackId) {

    playing = false;

    updatePlayButton();

    renderMoveProgress();

    if (SETTINGS.debug) {

      console.log(

        'CubeFlow — алгоритм завершён:',

        item.id,

        'Куб собран:',

        isCubeSolved(currentState)

      );

    }

  }

}


// ============================================================
// ПУСК / ПАУЗА
// ============================================================

function togglePlayback() {

  if (!item || stepping) return;

  if (playing) {

    playing = false;

    updatePlayButton();

    renderMoveProgress();

    return;

  }

  if (playbackTask) {

    playing = true;

    updatePlayButton();

    renderMoveProgress();

    return;

  }

  if (moveIndex >= tokens.length) {

    resetPlayback();

  }

  playing = true;

  updatePlayButton();

  renderMoveProgress();

  const session = playbackId;

  playbackTask = runSequence(session)

    .catch(error => {

      console.error(

        'CubeFlow — ошибка анимации:',

        error

      );

      if (session === playbackId) {

        playing = false;

        if (status) {

          status.textContent = 'ОШИБКА АНИМАЦИИ';

        }

      }

    })

    .finally(() => {

      if (session === playbackId) {

        playbackTask = null;

        updatePlayButton();

      }

    });

}


// ============================================================
// АДАПТИВНЫЙ РАЗМЕР КУБИКА
// ============================================================

function resizeRenderer() {

  if (

    !renderer ||

    !camera ||

    !canvasHost

  ) {

    return;

  }

  const width = Math.max(

    canvasHost.clientWidth,

    1

  );

  const height = Math.max(

    canvasHost.clientHeight,

    1

  );

  if (width <= 1 || height <= 1) {

    return;

  }

  renderer.setSize(

    width,

    height,

    false

  );

  camera.aspect = width / height;

  camera.updateProjectionMatrix();

  const verticalFov = THREE.MathUtils.degToRad(

    camera.fov

  );

  const horizontalFov =

    2 * Math.atan(

      Math.tan(verticalFov / 2) * camera.aspect

    );

  const limitingFov = Math.min(

    verticalFov,

    horizontalFov

  );

  // Радиус сферы, содержащей весь кубик.
  // Дополнительный запас предотвращает обрезание.

  const radius =

    Math.sqrt(3) *

    (1 + SETTINGS.cubeletSize / 2);

  fitZoom =

    radius /

    Math.sin(limitingFov / 2) *

    1.08;

  targetZoom = Math.max(

    targetZoom,

    fitZoom

  );

  if (camera.position.length() < fitZoom) {

    camera.position

      .copy(defaultCameraDir)

      .multiplyScalar(fitZoom);

    camera.lookAt(0, 0, 0);

  }

}


// ============================================================
// ЦИКЛ ОТРИСОВКИ
// ============================================================

function renderFrame() {

  if (

    !dialog?.open ||

    !renderer ||

    !scene ||

    !camera

  ) {

    renderLoopActive = false;

    return;

  }

  if (orbitRoot) {

    if (!dragging) {

      targetRotY += velRotY;

      targetRotX = Math.max(

        -1.55,

        Math.min(

          1.55,

          targetRotX + velRotX

        )

      );

      velRotX *= SETTINGS.rotationDamping;

      velRotY *= SETTINGS.rotationDamping;

      if (Math.abs(velRotX) < 0.0001) {

        velRotX = 0;

      }

      if (Math.abs(velRotY) < 0.0001) {

        velRotY = 0;

      }

    }

    orbitRoot.rotation.x +=

      (targetRotX - orbitRoot.rotation.x) *

      SETTINGS.cameraSmoothing;

    orbitRoot.rotation.y +=

      (targetRotY - orbitRoot.rotation.y) *

      SETTINGS.cameraSmoothing;

  }

  const currentDistance = camera.position.length();

  const nextDistance =

    currentDistance +

    (targetZoom - currentDistance) *

    SETTINGS.zoomSmoothing;

  if (

    Math.abs(nextDistance - currentDistance) >

    0.001

  ) {

    camera.position

      .copy(defaultCameraDir)

      .multiplyScalar(nextDistance);

    camera.lookAt(0, 0, 0);

  }

  renderer.render(scene, camera);

  requestAnimationFrame(renderFrame);

}


function startRenderLoop() {

  if (renderLoopActive) return;

  renderLoopActive = true;

  requestAnimationFrame(renderFrame);

}


// ============================================================
// ОСВЕЩЕНИЕ
// ============================================================

function createLights() {

  const hemisphere = new THREE.HemisphereLight(

    '#ffffff',

    '#e7edf6',

    1.3

  );

  scene.add(hemisphere);

  const keyLight = new THREE.DirectionalLight(

    '#ffffff',

    1.7

  );

  keyLight.position.set(4, 7, 6);

  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(

    '#d8e6ff',

    0.65

  );

  fillLight.position.set(-5, 2, -4);

  scene.add(fillLight);

  const bottomLight = new THREE.DirectionalLight(

    '#ffffff',

    0.55

  );

  bottomLight.position.set(0, -6, 3);

  scene.add(bottomLight);

}


// ============================================================
// УПРАВЛЕНИЕ МЫШЬЮ И ПАЛЬЦЕМ
// ============================================================

function initializePointerControls() {

  const canvas = renderer.domElement;

  canvas.style.touchAction = 'none';

  canvas.style.cursor = 'grab';

  canvas.style.display = 'block';

  canvas.style.width = '100%';

  canvas.style.height = '100%';


  canvas.addEventListener('pointerdown', event => {

    dragging = true;

    velRotX = 0;

    velRotY = 0;

    previousPointer = {

      x: event.clientX,

      y: event.clientY

    };

    canvas.style.cursor = 'grabbing';

    canvas.setPointerCapture(event.pointerId);

  });


  canvas.addEventListener('pointermove', event => {

    if (!dragging || !previousPointer) return;

    const deltaX =

      event.clientX - previousPointer.x;

    const deltaY =

      event.clientY - previousPointer.y;

    const dx =

      deltaX * SETTINGS.rotationSensitivity;

    const dy =

      deltaY * SETTINGS.rotationSensitivity;

    targetRotY += dx;

    targetRotX = Math.max(

      -1.55,

      Math.min(

        1.55,

        targetRotX + dy

      )

    );

    velRotY = dx * 0.85;

    velRotX = dy * 0.85;

    previousPointer = {

      x: event.clientX,

      y: event.clientY

    };

  });


  function endDrag() {

    dragging = false;

    previousPointer = null;

    canvas.style.cursor = 'grab';

  }


  canvas.addEventListener(

    'pointerup',

    endDrag

  );

  canvas.addEventListener(

    'pointercancel',

    endDrag

  );

  canvas.addEventListener(

    'lostpointercapture',

    endDrag

  );


  canvas.addEventListener(

    'wheel',

    event => {

      event.preventDefault();

      targetZoom = Math.max(

        SETTINGS.minZoom,

        Math.min(

          Math.max(SETTINGS.maxZoom, fitZoom + 5),

          targetZoom + event.deltaY * 0.006

        )

      );

    },

    {
      passive: false
    }

  );


  canvas.addEventListener(

    'dblclick',

    resetCamera

  );

}


// ============================================================
// ИНИЦИАЛИЗАЦИЯ THREE.JS
// ============================================================

function initializeViewer() {

  if (!dialog) {

    throw new Error(

      'Не найден HTML-элемент #cube-viewer'

    );

  }

  if (!canvasHost) {

    throw new Error(

      'Не найден HTML-элемент #cube-viewer-canvas'

    );

  }

  ensureEnhancedControls();

  if (renderer) return;


  scene = new THREE.Scene();


  camera = new THREE.PerspectiveCamera(

    SETTINGS.cameraFov,

    1,

    0.1,

    100

  );

  camera.position

    .copy(defaultCameraDir)

    .multiplyScalar(SETTINGS.defaultZoom);

  camera.lookAt(0, 0, 0);


  renderer = new THREE.WebGLRenderer({

    antialias: true,

    alpha: true,

    powerPreference: 'high-performance'

  });

  renderer.setPixelRatio(

    Math.min(

      window.devicePixelRatio || 1,

      2

    )

  );

  renderer.outputColorSpace = THREE.SRGBColorSpace;

  // Без тонмаппинга яркие грани «выжигались» в белый; ACES мягко сжимает
  // светлые участки, поэтому жёлтая и белая грани читаются как цвет, а не как засвет.
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  renderer.toneMappingExposure = 1.05;

  renderer.setClearColor(0x000000, 0);


  renderer.domElement.setAttribute(

    'aria-label',

    'Интерактивный куб Рубика'

  );

  renderer.domElement.setAttribute(

    'role',

    'img'

  );


  canvasHost.replaceChildren(

    renderer.domElement

  );


  // Если CSS не задал высоту области.

  if (canvasHost.clientHeight < 50) {

    canvasHost.style.minHeight = '280px';

  }


  createLights();


  orbitRoot = new THREE.Group();

  cubeBody = new THREE.Group();

  orbitRoot.add(cubeBody);

  scene.add(orbitRoot);


  initializePointerControls();


  if (typeof ResizeObserver !== 'undefined') {

    resizeObserver = new ResizeObserver(

      resizeRenderer

    );

    resizeObserver.observe(canvasHost);

  }

  window.addEventListener(

    'resize',

    resizeRenderer

  );

  resizeRenderer();

}


// ============================================================
// ОТКРЫТИЕ ТРЁХМЕРНОГО ПРОСМОТРА
// ============================================================

export function openCubeViewer(algorithmCase) {

  try {

    if (!algorithmCase) {

      throw new Error(

        'Не переданы данные алгоритма'

      );

    }

    if (!dialog) {

      throw new Error(

        'Не найден диалог #cube-viewer'

      );

    }

    cancelPlayback();


    // Сохраняем оригинальные данные карточки.

    item = {

      ...algorithmCase,

      algorithm: getViewerAlgorithm(algorithmCase)

    };


    tokens = parseAlgorithm(item.algorithm);


    if (!tokens.length) {

      throw new Error(

        'Алгоритм не содержит ходов'

      );

    }


    // Рассчитываем реальное состояние наклеек.

    initialState = createInitialState(item);

    currentState = initialState.slice();

    moveIndex = 0;


    // Сначала открываем диалог,
    // чтобы размеры области были определены.

    if (!dialog.open) {

      dialog.showModal();

    }


    initializeViewer();


    // Заголовок.

    if (eyebrow) {

      eyebrow.textContent =

        `${item.stage} · ИНТЕРАКТИВНАЯ СХЕМА`;

    }

    if (title) {

      title.textContent = isManualOLL57(item)

        ? 'OLL 57 · Буква W'

        : caseDisplayName(item);

    }

    if (subtitle) {

      subtitle.textContent =

        `№ ${item.caseId} · ${tokens.length} ${movesWord(tokens.length)}`;

    }


    renderMoveList();

    resizeRenderer();

    resetPlayback();

    startRenderLoop();


    // Повторная проверка размеров после открытия.

    requestAnimationFrame(() => {

      if (!dialog.open) return;

      resizeRenderer();

      resetCamera();

    });


    if (SETTINGS.debug) {

      console.log(

        'CubeFlow — 3D открыт:',

        item.id,

        item.algorithm

      );

    }

  } catch (error) {

    console.error(

      'CubeFlow — ошибка открытия 3D:',

      error

    );

    if (status) {

      status.textContent =

        `Ошибка: ${error.message}`;

    }

    // Браузер без <dialog> или сломанный WebGL: показывать модальное окно

    // нечем, поэтому просто выходим — падать внутри catch нельзя.
    try {

      if (dialog && !dialog.open && typeof dialog.showModal === 'function') {

        dialog.showModal();

      }

    } catch {}

  }

}


// ============================================================
// ЗАКРЫТИЕ ПРОСМОТРА
// ============================================================

function closeViewer() {

  if (dialog?.open) {

    dialog.close();

  }

}


function handleViewerClose() {

  cancelPlayback();

  dragging = false;

  previousPointer = null;

  velRotX = 0;

  velRotY = 0;

  moveIndex = 0;

}


// ============================================================
// КЛАВИАТУРА
// ============================================================

function handleKeyboard(event) {

  if (!dialog?.open) return;

  if (

    event.target.tagName === 'INPUT' ||

    event.target.tagName === 'TEXTAREA'

  ) {

    return;

  }

  if (event.code === 'Space') {

    event.preventDefault();

    togglePlayback();

  }

  else if (event.key === 'ArrowRight') {

    event.preventDefault();

    stepForward();

  }

  else if (event.key === 'ArrowLeft') {

    event.preventDefault();

    stepBackward();

  }

  else if (

    event.key === 'r' ||

    event.key === 'R'

  ) {

    event.preventDefault();

    resetPlayback();

  }

}


// ============================================================
// СКОРОСТЬ ВОСПРОИЗВЕДЕНИЯ
// ============================================================

function updateSpeedLabel() {

  if (!speedInput || !speedLabel) return;

  const value = Number(speedInput.value) || 1;

  speedLabel.textContent =

    `${value.toFixed(2).replace(/\.?0+$/, '')}×`;

}


// ============================================================
// ПОДКЛЮЧЕНИЕ СОБЫТИЙ
// ============================================================

if (dialog) {

  const closeButton = dialog.querySelector(

    '[data-viewer-close]'

  );

  closeButton?.addEventListener(

    'click',

    closeViewer

  );


  dialog.addEventListener('click', event => {

    if (event.target === dialog) {

      closeViewer();

    }

  });


  dialog.addEventListener(

    'close',

    handleViewerClose

  );


  dialog.addEventListener(

    'keydown',

    handleKeyboard

  );

}


playButton?.addEventListener(

  'click',

  togglePlayback

);


resetButton?.addEventListener(

  'click',

  resetPlayback

);


if (speedInput) {

  speedInput.min = '0.25';

  speedInput.max = '2';

  speedInput.step = '0.05';

  if (

    !Number(speedInput.value) ||

    Number(speedInput.value) < 0.25

  ) {

    speedInput.value = '1';

  }

  speedInput.addEventListener(

    'input',

    updateSpeedLabel

  );

  updateSpeedLabel();

}


// ============================================================
// ДИАГНОСТИКА ЗАГРУЗКИ МОДУЛЯ
// ============================================================

if (SETTINGS.debug) {

  console.log(

    'CubeFlow — модуль 3D успешно загружен'

  );

}


// ============================================================
// КОНЕЦ ФАЙЛА cube-viewer.mjs
// ============================================================