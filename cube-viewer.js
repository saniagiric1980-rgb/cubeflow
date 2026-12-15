import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js';
import {
  applyAlgorithm,
  caseDisplayName,
  cubeFacesForAlgorithm,
  invertAlgorithm,
  moveParameters,
  parseAlgorithm,
  shouldAnimateCubelet,
  solvedCubeState
} from './logic.mjs';

const dialog = document.querySelector('#cube-viewer');
const canvasHost = document.querySelector('#cube-viewer-canvas');
const title = document.querySelector('#cube-viewer-title');
const subtitle = document.querySelector('#cube-viewer-subtitle');
const eyebrow = document.querySelector('#cube-viewer-eyebrow');
const status = document.querySelector('#cube-viewer-status');
const playButton = document.querySelector('#cube-viewer-play');
const speedInput = document.querySelector('#cube-viewer-speed');
const speedLabel = document.querySelector('#cube-viewer-speed-label');
const moveList = document.querySelector('#cube-viewer-moves');

const f2lStickerColors = {
  U: '#77727d', D: '#f4efe4', R: '#35c875', L: '#66616d',
  F: '#f14a56', B: '#66616d'
};
const standardStickerColors = {
  U: '#c5ff3d', D: '#f7f0df', R: '#ff5b72', L: '#ff984b',
  F: '#53ddb6', B: '#5a91ff'
};
const innerColor = '#17131d';
const materialByColor = new Map();
const axisVectors = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, 1)
};

let renderer;
let scene;
let camera;
let orbitRoot;
let cubeBody;
let cubies = [];
let geometry;
let edgeGeometry;
let edgeMaterial;
let centerMarkGeometry;
let centerMarkMaterial;
let resizeObserver;
let renderLoopActive = false;
let item;
let tokens = [];
let initialState = [];
let currentState = [];
let moveIndex = 0;
let playbackId = 0;
let playbackTask = null;
let playing = false;
let dragging = false;
let previousPointer = null;

function getMaterial(color) {
  if (!materialByColor.has(color)) {
    materialByColor.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.02 }));
  }
  return materialByColor.get(color);
}

function stickerIndexForPosition(face, x, y, z) {
  const rowAndColumn = {
    R: [1 - y, 1 - z], L: [1 - y, z + 1],
    U: [z + 1, x + 1], D: [1 - z, x + 1],
    F: [1 - y, x + 1], B: [1 - y, 1 - x]
  }[face];
  return rowAndColumn[0] * 3 + rowAndColumn[1];
}

function colorsForCubie(faces, palette, x, y, z) {
  const get = face => {
    const onFace = face === 'R' ? x === 1 : face === 'L' ? x === -1
      : face === 'U' ? y === 1 : face === 'D' ? y === -1
        : face === 'F' ? z === 1 : z === -1;
    if (!onFace) return innerColor;
    const sticker = faces[face][stickerIndexForPosition(face, x, y, z)];
    return palette[sticker] || innerColor;
  };
  return ['R', 'L', 'U', 'D', 'F', 'B'].map(face => get(face));
}

function addCenterRotationMark(cubie, x, y, z) {
  centerMarkGeometry ??= new THREE.BoxGeometry(0.15, 0.035, 0.012);
  centerMarkMaterial ??= getMaterial('#17131d');
  const normal = new THREE.Vector3(x, y, z);
  const top = y === 1 ? new THREE.Vector3(0, 0, -1)
    : y === -1 ? new THREE.Vector3(0, 0, 1)
      : new THREE.Vector3(0, 1, 0);
  const marker = new THREE.Mesh(centerMarkGeometry, centerMarkMaterial);
  marker.position.copy(normal).multiplyScalar(0.478).add(top.multiplyScalar(0.22));
  marker.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
  cubie.add(marker);
  cubie.userData.centerMarker = marker;
}

function clearCube() {
  for (const cubie of cubies) cubeBody.remove(cubie);
  cubies = [];
}

function buildCube(state) {
  clearCube();
  const faces = cubeFacesForAlgorithm(item.algorithm, { normalize: false });
  const palette = item.stage === 'F2L' ? f2lStickerColors : standardStickerColors;
  geometry ??= new THREE.BoxGeometry(0.94, 0.94, 0.94);
  edgeGeometry ??= new THREE.EdgesGeometry(geometry);
  edgeMaterial ??= new THREE.LineBasicMaterial({ color: '#100d15', transparent: true, opacity: 0.9 });

  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        const materials = colorsForCubie(faces, palette, x, y, z).map(getMaterial);
        const cubie = new THREE.Mesh(geometry, materials);
        cubie.position.set(x, y, z);
        cubie.userData.gridPosition = [x, y, z];
        cubie.add(new THREE.LineSegments(edgeGeometry, edgeMaterial));
        if (isCenterCubie([x, y, z])) addCenterRotationMark(cubie, x, y, z);
        cubeBody.add(cubie);
        cubies.push(cubie);
      }
    }
  }
  currentState = state.slice();
}

function rotateGridPosition(position, axis, direction) {
  const [x, y, z] = position;
  if (axis === 'x') return direction > 0 ? [x, -z, y] : [x, z, -y];
  if (axis === 'y') return direction > 0 ? [z, y, -x] : [-z, y, x];
  return direction > 0 ? [-y, x, z] : [y, -x, z];
}

function isCenterCubie(position) {
  return position.filter(value => value !== 0).length === 1;
}

function animateQuarterTurn(transform, session) {
  const { axis, baseDirection, include, rotateCenters } = transform;
  const selected = cubies.filter(cubie => shouldAnimateCubelet(cubie.userData.gridPosition, transform));
  const axisVector = axisVectors[axis];
  const starts = selected.map(cubie => ({
    cubie,
    position: cubie.position.clone(),
    quaternion: cubie.quaternion.clone(),
    gridPosition: [...cubie.userData.gridPosition]
  }));
  const duration = 350 / Number(speedInput.value);
  const targetAngle = baseDirection * Math.PI / 2;

  return new Promise(resolve => {
    let elapsed = 0;
    let previousTime = null;
    const frame = now => {
      if (session !== playbackId) {
        resolve(false);
        return;
      }
      if (playing) {
        if (previousTime !== null) elapsed += now - previousTime;
        previousTime = now;
      } else {
        previousTime = null;
      }
      const progress = Math.min(elapsed / duration, 1);
      const angle = targetAngle * progress;
      const turnQuaternion = new THREE.Quaternion().setFromAxisAngle(axisVector, angle);
      for (const start of starts) {
        start.cubie.position.copy(start.position).applyAxisAngle(axisVector, angle);
        start.cubie.quaternion.copy(turnQuaternion).multiply(start.quaternion);
      }
      if (progress < 1) {
        requestAnimationFrame(frame);
        return;
      }
      for (const start of starts) {
        start.cubie.userData.gridPosition = rotateGridPosition(start.gridPosition, axis, baseDirection);
        start.cubie.position.set(...start.cubie.userData.gridPosition);
        start.cubie.quaternion.normalize();
      }
      resolve(true);
    };
    requestAnimationFrame(frame);
  });
}

function renderMoveProgress() {
  const moveNodes = [...moveList.children];
  moveNodes.forEach((node, index) => {
    node.classList.toggle('is-current', index === moveIndex && playing);
    node.classList.toggle('is-done', index < moveIndex);
  });
  if (moveIndex >= tokens.length && currentState.every((sticker, index) => sticker === solvedCubeState()[index])) {
    status.textContent = 'КУБ СОБРАН';
  } else if (!playing && playbackTask) {
    status.textContent = 'ПАУЗА';
  } else if (moveIndex === 0) {
    status.textContent = 'ГОТОВ К ВОСПРОИЗВЕДЕНИЮ';
  } else {
    status.textContent = `ХОД ${Math.min(moveIndex + 1, tokens.length)} / ${tokens.length}`;
  }
}

function renderMoveList() {
  moveList.replaceChildren(...tokens.map((token, index) => {
    const move = document.createElement('span');
    const palette = item.stage === 'F2L' ? 'f2l' : 'standard';
    const face = token[0].toUpperCase();
    const colorClass = 'URFDLB'.includes(face) ? ` move-token--${palette}-${face.toLowerCase()}` : '';
    move.className = `viewer-move move-token${colorClass}`;
    move.dataset.index = String(index);
    move.textContent = token;
    return move;
  }));
}

function resetPlayback() {
  playbackId += 1;
  playbackTask = null;
  playing = false;
  moveIndex = 0;
  currentState = initialState.slice();
  buildCube(initialState);
  playButton.innerHTML = '<span aria-hidden="true">▶</span> Воспроизвести';
  renderMoveProgress();
}

async function runSequence(session) {
  while (moveIndex < tokens.length && session === playbackId) {
    const token = tokens[moveIndex];
    const transform = moveParameters(token);
    for (let turn = 0; turn < transform.turns; turn++) {
      const completed = await animateQuarterTurn(transform, session);
      if (!completed) return;
    }
    currentState = applyAlgorithm(currentState, token);
    moveIndex += 1;
    renderMoveProgress();
  }
  if (session === playbackId) {
    playing = false;
    playButton.innerHTML = '<span aria-hidden="true">↻</span> Повторить';
    renderMoveProgress();
  }
}

function togglePlayback() {
  if (playing) {
    playing = false;
    playButton.innerHTML = '<span aria-hidden="true">▶</span> Продолжить';
    renderMoveProgress();
    return;
  }
  if (playbackTask) {
    playing = true;
    playButton.innerHTML = '<span aria-hidden="true">Ⅱ</span> Пауза';
    renderMoveProgress();
    return;
  }
  if (moveIndex >= tokens.length) resetPlayback();
  playing = true;
  playButton.innerHTML = '<span aria-hidden="true">Ⅱ</span> Пауза';
  const session = playbackId;
  playbackTask = runSequence(session).finally(() => {
    if (session === playbackId) playbackTask = null;
  });
  renderMoveProgress();
}

function resizeRenderer() {
  if (!renderer || !canvasHost) return;
  const width = Math.max(canvasHost.clientWidth, 1);
  const height = Math.max(canvasHost.clientHeight, 1);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

function renderFrame() {
  if (!dialog.open) {
    renderLoopActive = false;
    return;
  }
  renderer.render(scene, camera);
  requestAnimationFrame(renderFrame);
}

function startRenderLoop() {
  if (renderLoopActive) return;
  renderLoopActive = true;
  requestAnimationFrame(renderFrame);
}

function initializeViewer() {
  if (renderer) return;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  camera.position.set(4.5, 3.8, 5.2);
  camera.lookAt(0, 0, 0);
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.setAttribute('aria-label', 'Интерактивный куб Рубика: перетаскивай для вращения');
  renderer.domElement.setAttribute('role', 'img');
  canvasHost.append(renderer.domElement);

  scene.add(new THREE.HemisphereLight('#fff8eb', '#554b68', 2.4));
  const keyLight = new THREE.DirectionalLight('#ffffff', 3.1);
  keyLight.position.set(4, 7, 6);
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight('#b7d3ff', 1.1);
  fillLight.position.set(-5, 2, -4);
  scene.add(fillLight);

  orbitRoot = new THREE.Group();
  orbitRoot.rotation.set(0, 0, 0);
  cubeBody = new THREE.Group();
  orbitRoot.add(cubeBody);
  scene.add(orbitRoot);

  renderer.domElement.addEventListener('pointerdown', event => {
    dragging = true;
    previousPointer = [event.clientX, event.clientY];
    renderer.domElement.setPointerCapture(event.pointerId);
  });
  renderer.domElement.addEventListener('pointermove', event => {
    if (!dragging || !previousPointer) return;
    const deltaX = event.clientX - previousPointer[0];
    const deltaY = event.clientY - previousPointer[1];
    orbitRoot.rotation.y += deltaX * 0.009;
    orbitRoot.rotation.x = Math.max(-1.35, Math.min(1.35, orbitRoot.rotation.x + deltaY * 0.009));
    previousPointer = [event.clientX, event.clientY];
  });
  renderer.domElement.addEventListener('pointerup', () => { dragging = false; previousPointer = null; });
  renderer.domElement.addEventListener('pointercancel', () => { dragging = false; previousPointer = null; });

  resizeObserver = new ResizeObserver(resizeRenderer);
  resizeObserver.observe(canvasHost);
  resizeRenderer();
}

export function openCubeViewer(algorithmCase) {
  initializeViewer();
  item = algorithmCase;
  tokens = parseAlgorithm(item.algorithm);
  initialState = applyAlgorithm(solvedCubeState(), invertAlgorithm(item.algorithm));
  eyebrow.textContent = `${item.stage} · ИНТЕРАКТИВНАЯ СХЕМА`;
  title.textContent = caseDisplayName(item);
  subtitle.textContent = `№ ${item.caseId} · ${tokens.length} ходов`;
  renderMoveList();
  resetPlayback();
  if (!dialog.open) dialog.showModal();
  resizeRenderer();
  startRenderLoop();
}

dialog.querySelector('[data-viewer-close]').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
dialog.addEventListener('close', () => { dragging = false; resetPlayback(); });
playButton.addEventListener('click', togglePlayback);
dialog.querySelector('#cube-viewer-reset').addEventListener('click', resetPlayback);
speedInput.addEventListener('input', () => { speedLabel.textContent = `${Number(speedInput.value).toFixed(2).replace(/0$/, '')}×`; });
