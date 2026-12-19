import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js';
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
const controlsBar = dialog.querySelector('.cube-viewer-controls');

// Inject progress slider cleanly if not in HTML (keyboard shortcuts keep step/reset available)
function ensureEnhancedControls() {
  dialog.querySelector('#cube-viewer-prev')?.remove();
  dialog.querySelector('#cube-viewer-next')?.remove();
  dialog.querySelector('#cube-viewer-camera')?.remove();
  if (!dialog.querySelector('#cube-viewer-progress')) {
    const wrap = document.createElement('div');
    wrap.className = 'viewer-progress-wrap';
    wrap.innerHTML = `<input id="cube-viewer-progress" class="viewer-progress" type="range" min="0" max="1" step="1" value="0" aria-label="Прогресс алгоритма">`;
    controlsBar.parentNode.insertBefore(wrap, moveList);
    wrap.querySelector('input').addEventListener('input', event => {
      jumpToMove(Number(event.target.value));
    });
  }
}

const innerColor = '#17131d';
const solvedCache = solvedCubeState();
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
let stepping = false;
let dragging = false;
let previousPointer = null;
let targetRotX = 0;
let targetRotY = 0;
let velRotX = 0;
let velRotY = 0;
let targetZoom = 7.8;
const defaultCameraDir = new THREE.Vector3(4.5, 3.8, 5.2).normalize();

function getMaterial(color) {
  if (!materialByColor.has(color)) {
    const lower = color.toLowerCase();
    const isWhite = lower === '#ffffff';
    const isMuted = lower === '#7c8596' || lower === '#6b7485' || lower === '#d5dce6' || lower === '#c9d1dd';
    const isInner = lower === innerColor.toLowerCase();
    materialByColor.set(
      color,
      new THREE.MeshStandardMaterial({
        color,
        roughness: isWhite ? 0.22 : isMuted ? 0.78 : isInner ? 0.85 : 0.3,
        metalness: 0.03,
        emissive: isWhite ? '#ffffff' : (isMuted || isInner ? '#000000' : color),
        emissiveIntensity: isWhite ? 0.34 : (isMuted || isInner ? 0 : 0.08)
      })
    );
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

function colorsForCubie(faces, x, y, z, f2lCtx) {
  return ['R', 'L', 'U', 'D', 'F', 'B'].map(face => {
    const onFace = face === 'R' ? x === 1 : face === 'L' ? x === -1
      : face === 'U' ? y === 1 : face === 'D' ? y === -1
        : face === 'F' ? z === 1 : z === -1;
    if (!onFace) return innerColor;
    const idx = stickerIndexForPosition(face, x, y, z);
    const sticker = faces[face][idx];
    if (f2lCtx) {
      const fCol = faces.F[4];
      const rCol = faces.R[4];
      const dCol = faces.D[4];
      const muted = face === 'U' ? '#7c8596' : '#6b7485';
      // For the active target corner/edge, always keep its TRUE sticker color so no duplicate white appears at the end.
      if (f2lCtx.active.has(`${face}:${idx}`)) {
        if (sticker === fCol) return F2L_LIGHT_PALETTE.F;
        if (sticker === rCol) return F2L_LIGHT_PALETTE.R;
        if (sticker === dCol) return F2L_LIGHT_PALETTE.D;
        if (face === 'U' && idx === 4) return F2L_LIGHT_PALETTE.U;
        return muted;
      }
      // All other solved bottom D stickers stay crisp white.
      if (face === 'D' && sticker === dCol) return CUBE_COLORS.D;
      return muted;
    }
    return CUBE_COLORS[sticker] || innerColor;
  });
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
}

function isCenterCubie(position) {
  return position.filter(value => value !== 0).length === 1;
}

function clearCube() {
  for (const cubie of cubies) cubeBody.remove(cubie);
  cubies = [];
}

function buildCubeFromState(state) {
  clearCube();
  const faces = stateToFaces(state);
  const f2lCtx = item.stage === 'F2L' ? getF2LContext(faces) : null;
  geometry ??= new THREE.BoxGeometry(0.94, 0.94, 0.94);
  edgeGeometry ??= new THREE.EdgesGeometry(geometry);
  edgeMaterial ??= new THREE.LineBasicMaterial({ color: '#100d15', transparent: true, opacity: 0.9 });

  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        const materials = colorsForCubie(faces, x, y, z, f2lCtx).map(getMaterial);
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

function resetCamera() {
  targetRotX = 0;
  targetRotY = 0;
  velRotX = 0;
  velRotY = 0;
  targetZoom = 7.8;
  if (orbitRoot) orbitRoot.rotation.set(0, 0, 0);
  if (camera) {
    camera.position.copy(defaultCameraDir).multiplyScalar(targetZoom);
    camera.lookAt(0, 0, 0);
  }
}

function animateQuarterTurn(transform, session) {
  const { axis, baseDirection } = transform;
  const selected = cubies.filter(cubie => shouldAnimateCubelet(cubie.userData.gridPosition, transform));
  const axisVector = axisVectors[axis];
  const starts = selected.map(cubie => ({
    cubie,
    position: cubie.position.clone(),
    quaternion: cubie.quaternion.clone(),
    gridPosition: [...cubie.userData.gridPosition]
  }));
  const duration = 680 / Number(speedInput.value);
  const targetAngle = baseDirection * Math.PI / 2;

  return new Promise(resolve => {
    let elapsed = 0;
    let previousTime = null;
    const frame = now => {
      if (session !== playbackId) {
        resolve(false);
        return;
      }
      if (playing || stepping) {
        if (previousTime !== null) elapsed += now - previousTime;
        previousTime = now;
      } else {
        previousTime = null;
      }
      const rawProgress = Math.min(elapsed / duration, 1);
      const progress = rawProgress < 0.5
        ? 4 * rawProgress * rawProgress * rawProgress
        : 1 - Math.pow(-2 * rawProgress + 2, 3) / 2;
      const angle = targetAngle * progress;
      const turnQuaternion = new THREE.Quaternion().setFromAxisAngle(axisVector, angle);
      for (const start of starts) {
        start.cubie.position.copy(start.position).applyAxisAngle(axisVector, angle);
        start.cubie.quaternion.copy(turnQuaternion).multiply(start.quaternion);
      }
      if (rawProgress < 1) {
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
    node.classList.toggle('is-current', index === moveIndex && (playing || stepping));
    node.classList.toggle('is-done', index < moveIndex);
  });
  const slider = dialog.querySelector('#cube-viewer-progress');
  if (slider) {
    slider.max = String(tokens.length);
    slider.value = String(moveIndex);
  }

  const isSolved = currentState.every((sticker, index) => sticker === solvedCache[index]);
  if (moveIndex >= tokens.length && isSolved) {
    status.textContent = 'КУБ СОБРАН';
  } else if (!playing && !stepping && playbackTask) {
    status.textContent = 'ПАУЗА';
  } else if (moveIndex === 0) {
    status.textContent = 'ГОТОВ К ВОСПРОИЗВЕДЕНИЮ';
  } else {
    status.textContent = `ХОД ${Math.min(moveIndex, tokens.length)} / ${tokens.length}`;
  }
}

function renderMoveList() {
  moveList.replaceChildren(...tokens.map((token, index) => {
    const move = document.createElement('button');
    const palette = item.stage === 'F2L' ? 'f2l' : 'standard';
    const face = token[0].toUpperCase();
    const colorClass = 'URFDLB'.includes(face) ? ` move-token--${palette}-${face.toLowerCase()}` : '';
    move.type = 'button';
    move.className = `viewer-move move-token${colorClass}`;
    move.dataset.index = String(index);
    move.textContent = token;
    move.title = `Перейти к ходу ${index + 1}`;
    move.addEventListener('click', () => jumpToMove(index + 1));
    return move;
  }));
}

function jumpToMove(targetIndex) {
  const clamped = Math.max(0, Math.min(tokens.length, targetIndex));
  playbackId += 1;
  playbackTask = null;
  playing = false;
  stepping = false;
  moveIndex = clamped;
  const seq = tokens.slice(0, clamped).join(' ');
  const targetState = seq ? applyAlgorithm(initialState, seq) : initialState.slice();
  buildCubeFromState(targetState);
  playButton.innerHTML = clamped >= tokens.length
    ? '<span aria-hidden="true">↻</span> Повторить'
    : '<span aria-hidden="true">▶</span> Воспроизвести';
  renderMoveProgress();
}

function resetPlayback() {
  playbackId += 1;
  playbackTask = null;
  playing = false;
  stepping = false;
  moveIndex = 0;
  resetCamera();
  buildCubeFromState(initialState);
  playButton.innerHTML = '<span aria-hidden="true">▶</span> Воспроизвести';
  renderMoveProgress();
}

async function stepForward() {
  if (stepping || moveIndex >= tokens.length) return;
  playbackId += 1;
  playbackTask = null;
  playing = false;
  stepping = true;
  const session = playbackId;
  const token = tokens[moveIndex];
  const transform = moveParameters(token);
  renderMoveProgress();
  for (let turn = 0; turn < transform.turns; turn++) {
    const done = await animateQuarterTurn(transform, session);
    if (!done) return;
  }
  currentState = applyAlgorithm(currentState, token);
  moveIndex += 1;
  stepping = false;
  playButton.innerHTML = moveIndex >= tokens.length
    ? '<span aria-hidden="true">↻</span> Повторить'
    : '<span aria-hidden="true">▶</span> Продолжить';
  renderMoveProgress();
}

function stepBackward() {
  if (moveIndex <= 0) return;
  jumpToMove(moveIndex - 1);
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
  if (orbitRoot) {
    if (!dragging) {
      targetRotY += velRotY;
      targetRotX = Math.max(-1.55, Math.min(1.55, targetRotX + velRotX));
      velRotX *= 0.9;
      velRotY *= 0.9;
      if (Math.abs(velRotX) < 0.0001) velRotX = 0;
      if (Math.abs(velRotY) < 0.0001) velRotY = 0;
    }
    orbitRoot.rotation.x += (targetRotX - orbitRoot.rotation.x) * 0.22;
    orbitRoot.rotation.y += (targetRotY - orbitRoot.rotation.y) * 0.22;
  }
  if (camera) {
    const curDist = camera.position.length();
    const nextDist = curDist + (targetZoom - curDist) * 0.16;
    if (Math.abs(nextDist - curDist) > 0.001) {
      camera.position.copy(defaultCameraDir).multiplyScalar(nextDist);
      camera.lookAt(0, 0, 0);
    }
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
  ensureEnhancedControls();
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

  scene.add(new THREE.HemisphereLight('#ffffff', '#eef2f7', 2.4));
  const keyLight = new THREE.DirectionalLight('#ffffff', 2.8);
  keyLight.position.set(4, 7, 6);
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight('#d8e6ff', 1.2);
  fillLight.position.set(-5, 2, -4);
  scene.add(fillLight);
  const bottomLight = new THREE.DirectionalLight('#ffffff', 1.6);
  bottomLight.position.set(0, -6, 3);
  scene.add(bottomLight);

  orbitRoot = new THREE.Group();
  cubeBody = new THREE.Group();
  orbitRoot.add(cubeBody);
  scene.add(orbitRoot);

  renderer.domElement.style.touchAction = 'none';
  renderer.domElement.style.cursor = 'grab';
  renderer.domElement.addEventListener('pointerdown', event => {
    dragging = true;
    velRotX = 0;
    velRotY = 0;
    previousPointer = [event.clientX, event.clientY];
    renderer.domElement.style.cursor = 'grabbing';
    renderer.domElement.setPointerCapture(event.pointerId);
  });
  renderer.domElement.addEventListener('pointermove', event => {
    if (!dragging || !previousPointer) return;
    const deltaX = event.clientX - previousPointer[0];
    const deltaY = event.clientY - previousPointer[1];
    const dx = deltaX * 0.0085;
    const dy = deltaY * 0.0085;
    targetRotY += dx;
    targetRotX = Math.max(-1.55, Math.min(1.55, targetRotX + dy));
    velRotY = dx * 0.85;
    velRotX = dy * 0.85;
    previousPointer = [event.clientX, event.clientY];
  });
  const endDrag = () => {
    dragging = false;
    previousPointer = null;
    renderer.domElement.style.cursor = 'grab';
  };
  renderer.domElement.addEventListener('pointerup', endDrag);
  renderer.domElement.addEventListener('pointercancel', endDrag);
  renderer.domElement.addEventListener('wheel', event => {
    event.preventDefault();
    targetZoom = Math.max(5.2, Math.min(11.5, targetZoom + event.deltaY * 0.006));
  }, { passive: false });
  renderer.domElement.addEventListener('dblclick', resetCamera);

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
dialog.addEventListener('keydown', event => {
  if (!dialog.open || event.target.tagName === 'INPUT') return;
  if (event.code === 'Space') { event.preventDefault(); togglePlayback(); }
  else if (event.key === 'ArrowRight') { event.preventDefault(); stepForward(); }
  else if (event.key === 'ArrowLeft') { event.preventDefault(); stepBackward(); }
  else if (event.key === 'r' || event.key === 'R') { resetPlayback(); }
});
playButton.addEventListener('click', togglePlayback);
dialog.querySelector('#cube-viewer-reset').addEventListener('click', resetPlayback);
speedInput.min = '0.25';
speedInput.max = '2';
speedInput.step = '0.05';
speedInput.addEventListener('input', () => { speedLabel.textContent = `${Number(speedInput.value).toFixed(2).replace(/\.?0+$/, '')}×`; });