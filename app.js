const stages = {
  cross: { index: '01', label: 'CROSS', name: 'Крест', description: 'Собери четыре ребра вокруг выбранного центра. Цвет боковой наклейки каждого ребра должен совпасть с центром своей грани.', tip: 'Планируй крест заранее: найди все четыре ребра до старта и попробуй уложиться в 8 ходов.', moves: 'ЦЕЛЬ · 8 ХОДОВ ИЛИ МЕНЬШЕ', progress: 25, symbol: '✳' },
  f2l: { index: '02', label: 'F2L', name: 'Первые два слоя', description: 'Соедини угол нижнего слоя с ребром среднего слоя в пару и вставь её в соответствующий слот. Повтори для четырёх сторон.', tip: 'Смотри вперёд: пока вставляешь одну пару, ищи следующую. Старайся решать пару интуитивно, не разрывая её.', moves: 'ЦЕЛЬ · 4 ПАРЫ УГОЛ + РЕБРО', progress: 50, symbol: '◈' },
  oll: { index: '03', label: 'OLL', name: 'Ориентация верхнего слоя', description: 'Разверни все наклейки верхнего слоя вверх. В двухэтапном OLL сначала ориентируй рёбра, затем углы.', tip: 'Начни с двухэтапного OLL: выучи 2 алгоритма для рёбер и 7 для углов, а потом добавляй полный набор из 57 случаев.', moves: 'ЦЕЛЬ · ВЕСЬ ВЕРХ ОДНОГО ЦВЕТА', progress: 75, symbol: '✣' },
  pll: { index: '04', label: 'PLL', name: 'Перестановка последнего слоя', description: 'Когда верх уже собран по цвету, перемести углы и рёбра на нужные места. Это финальный этап CFOP — куб полностью решён.', tip: 'Двухэтапный PLL требует 2 алгоритма для углов и 4 для рёбер. Следи за блоками цветов по бокам.', moves: 'ЦЕЛЬ · ПОЛНОСТЬЮ СОБРАННЫЙ КУБ', progress: 100, symbol: '✦' }
};

import { algorithms } from './data/cfop-algorithms.mjs?v=20261221k';

import { crossCases } from './data/cross-cases.mjs?v=20261221k';

import { AO5_SIZE, averageOfFive, bestAverageOf, caseDisplayName, createCubeDiagram, formatTime, randomScramble } from './logic.mjs?v=20261221k';

// 3D-просмотрщик (three.js) подключается лениво: если его модуль не загрузился,
// каталог, поиск и таймер продолжают работать.
let viewerModule = null;
let viewerPromise = null;
function loadViewer() {
  if (!viewerPromise) {
    viewerPromise = import('./cube-viewer.js?v=20261221k')
      .then(module => { viewerModule = module; return module; })
      .catch(error => {
        console.error('CubeFlow — не удалось загрузить 3D-просмотрщик:', error);
        viewerPromise = null;
        return null;
      });
  }
  return viewerPromise;
}
function warmUpViewer() { loadViewer(); }
let hashBeforeViewer = '';
async function openCube(item) {
  const module = viewerModule || await loadViewer();
  if (!module?.openCubeViewer) { showToast('3D-просмотр сейчас недоступен'); return; }
  // Просмотрщик — самая хрупкая часть (WebGL, <dialog>, three.js), поэтому
  // сбой открытия должен показывать сообщение, а не оставлять пустой экран.
  try {
    module.openCubeViewer(item);
  } catch (error) {
    console.error('CubeFlow — ошибка 3D-просмотра:', error);
    showToast('3D-просмотр сейчас недоступен');
    return;
  }
  // Адрес показывает открытый случай: его можно скопировать из строки браузера
  // и переслать — ссылка откроет каталог на нужной карточке. replaceState, чтобы
  // «Назад» не возвращал к тому же экрану дважды.
  if (window.location.hash !== `#case-${item.id.toLowerCase()}`) {
    hashBeforeViewer = window.location.hash;
    try { history.replaceState(null, '', `#case-${item.id.toLowerCase()}`); } catch {}
  }
}

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const STORAGE_KEY = 'cubeflow-attempts-v1';
// Сборка короче 0.3 с — почти наверняка случайное второе нажатие, а не солв:
// такую попытку не пишем в историю, иначе она навсегда становится «лучшим временем».
const MIN_SOLVE_MS = 300;
// Схемы зависят только от самого случая, поэтому считаем их один раз:
// иначе каждый символ в поиске заново строил бы до 119 SVG и симуляций куба.
// Крест живёт отдельно от каталога CFOP, но просмотрщик и кэш схем у них общие.
const allCases = [...algorithms, ...crossCases];
const findCase = id => allCases.find(item => item.id === id);
const diagramCache = new Map();
function diagramFor(item) {
  let svg = diagramCache.get(item.id);
  if (svg === undefined) {
    try { svg = createCubeDiagram(item); } catch { svg = ''; }
    diagramCache.set(item.id, svg);
  }
  return svg;
}
let activeFilter = 'F2L';
let attempts = loadAttempts();
let timerState = 'idle';
let startedAt = 0;
let elapsed = 0;
let rafId = 0;
let holdTimeout = 0;
let armed = false;
let keyHeld = false;
let toastTimeout = 0;

function loadAttempts() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (!Array.isArray(saved)) return [];
    // У записей из ранних версий не было id — восстанавливаем его, иначе кнопка
    // удаления получала data-remove="undefined" и стирала все такие попытки.
    return saved
      .filter(item => Number.isFinite(item.time) && item.time > 0)
      .slice(0, 100)
      .map((item, index) => ({
        ...item,
        id: typeof item.id === 'string' && item.id ? item.id : `legacy-${index}-${Math.round(item.time)}`
      }));
  } catch { return []; }
}
function persistAttempts() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(attempts.slice(0, 100))); }
  catch { showToast('Не удалось сохранить историю в браузере'); }
}
function escapeHtml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}
function formatSequence(sequence, stage) {
  const palette = stage === 'F2L' ? 'f2l' : 'standard';
  return sequence.split(/\s+/).map(move => {
    const face = move[0].toUpperCase();
    const colorClass = 'URFDLB'.includes(face) ? ` move-token--${palette}-${face.toLowerCase()}` : '';
    return `<span class="move-token${colorClass}">${escapeHtml(move)}</span>`;
  }).join('');
}
function updateAlgorithmCounts() {
  $$('.filter-chip').forEach(chip => {
    const filter = chip.dataset.filter;
    const count = filter === 'all' ? algorithms.length : algorithms.filter(item => item.stage === filter).length;
    chip.querySelector('span').textContent = String(count);
  });
}
function renderAlgorithms() {
  const query = $('#algorithm-search').value.trim().toLocaleLowerCase('ru');
  const filtered = algorithms.filter(item => (activeFilter === 'all' || item.stage === activeFilter) && `${item.stage} ${item.caseId} ${item.title} ${item.group} ${item.algorithm} ${caseDisplayName(item)}`.toLocaleLowerCase('ru').includes(query));
  $('#algorithm-result-count').textContent = `${filtered.length} из ${algorithms.length} случаев`;
  $('#f2l-sheet-note').hidden = activeFilter !== 'F2L';
  const list = $('#algorithm-list');
  if (!filtered.length) {
    list.innerHTML = '<div class="algorithm-empty"><p>По этому запросу ничего не нашлось. Попробуй другой номер, название или фрагмент записи ходов.</p><button class="button-reset" type="button" data-reset-search>Сбросить поиск и фильтр</button></div>';
    return;
  }
  list.innerHTML = filtered.map(item => {
    const safeSequence = escapeHtml(item.algorithm);
    const safeTitle = escapeHtml(caseDisplayName(item));
    // Номер и этап уже показаны в плашке «№ 57 · W Shapes», поэтому в заголовке
    // оставляем только название случая — иначе длинные имена ломаются на три строки.
    const headingPrefix = `${item.stage} ${item.caseId} · `;
    const heading = safeTitle.startsWith(escapeHtml(headingPrefix)) ? safeTitle.slice(escapeHtml(headingPrefix).length) : safeTitle;
    const safeGroup = escapeHtml(item.group);
    const safeId = escapeHtml(item.caseId);
    const description = item.stage === 'F2L'
      ? 'Один из 41 базового набора F2L.'
      : item.stage === 'OLL'
        ? `${safeGroup} · один из 57 случаев OLL.`
        : `${safeGroup} · один из 21 случая PLL.`;
    const f2lClass = item.stage === 'F2L' ? ' algorithm-card--f2l' : '';
    const cubeControl = `<button class="cube-interact-button" type="button" data-open-cube="${escapeHtml(item.id)}" aria-label="Открыть 3D-куб и воспроизвести ${item.stage} ${safeTitle}" title="Вращать куб и воспроизвести алгоритм"><span aria-hidden="true">↻</span> 3D</button>`;
    // Подписи совпадают с палитрой схемы: фронт — синий, правая грань — красная.
    const orientationFaces = item.stage === 'F2L'
      ? [['F', 'СИНИЙ ФРОНТ'], ['R', 'КРАСНАЯ ПРАВАЯ']]
      : [['U', 'ЖЁЛТЫЙ ВЕРХ'], ['F', 'СИНИЙ ФРОНТ']];
    const orientationPalette = item.stage === 'F2L' ? 'f2l' : 'standard';
    const orientationMarkup = orientationFaces.map(([face, label]) => `<span class="cube-orientation-face cube-orientation-face--${orientationPalette}-${face.toLowerCase()}"><b>${face}</b><span>${label}</span></span>`).join('');
    const sequenceMarkup = `<div class="algo-sequence" aria-label="Алгоритм: ${safeSequence}">${formatSequence(item.algorithm, item.stage)}</div>`;
    return `<article class="algorithm-card${f2lClass}" id="case-${item.id}"><div class="algo-top"><span class="algo-tag tag-${item.stage}">${item.stage}</span><span class="algo-case">№ ${safeId} · ${safeGroup}</span><button class="algo-copy" type="button" data-copy="${safeSequence}" aria-label="Скопировать формулу ${safeTitle}" title="Скопировать формулу в буфер обмена"><span class="algo-copy-icon" data-copy-icon aria-hidden="true">⧉</span><span>Скопировать<span class="algo-copy-extra"> формулу</span></span></button></div><div class="algo-content"><h3>${heading}</h3>${sequenceMarkup}<p class="algo-description">${description}</p></div><div class="algo-cube-wrap">${diagramFor(item)}<span>ДО АЛГОРИТМА</span>${cubeControl}</div><div class="cube-orientation" aria-label="Ориентация кубика">${orientationMarkup}</div></article>`;
  }).join('');
}
function renderCrossCases() {
  const grid = $('#cross-grid');
  if (!grid) return;
  grid.innerHTML = crossCases.map(item => {
    const title = escapeHtml(item.title);
    return `<article class="cross-case" id="case-${item.id}"><div>${diagramFor(item)}</div><div><h4>${title}</h4><p>${escapeHtml(item.hint)}</p><div class="cross-case-foot"><div class="algo-sequence" aria-label="Решение: ${escapeHtml(item.algorithm)}">${formatSequence(item.algorithm, item.stage)}</div><button class="cube-interact-button" type="button" data-open-cube="${escapeHtml(item.id)}" aria-label="Открыть 3D-куб: ${title}" title="Вращать куб и проиграть решение"><span aria-hidden="true">↻</span> 3D</button></div></div></article>`;
  }).join('');
}
function selectStage(key) {
  const stage = stages[key];
  if (!stage) return;
  $$('.stage-tab').forEach(tab => {
    const selected = tab.dataset.stage === key;
    tab.classList.toggle('is-active', selected);
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  });
  $('#stage-label').textContent = `STAGE ${stage.index} / ${stage.label}`;
  $('#stage-name').textContent = stage.name;
  $('#stage-description').textContent = stage.description;
  $('#stage-tip').textContent = stage.tip;
  $('#stage-moves').textContent = stage.moves;
  $('#stage-symbol').textContent = stage.symbol;
  $('#stage-progress').style.width = `${stage.progress}%`;
  $('#stage-detail').dataset.watermark = stage.label;
  const activeTab = $(`.stage-tab[data-stage="${key}"]`);
  if (activeTab?.id) $('#stage-detail').setAttribute('aria-labelledby', activeTab.id);
  const crossBlock = $('#cross-block');
  if (crossBlock) crossBlock.hidden = key !== 'cross';
  // Раньше ссылка всегда вела в F2L: со вкладки OLL открывался чужой список.
  const algoLink = $('#stage-alg-link');
  if (algoLink) {
    const route = key === 'cross' ? 'all' : key;
    algoLink.setAttribute('href', `#${route}`);
    if (algoLink.firstChild) {
      algoLink.firstChild.textContent = route === 'all' ? 'Ко всем алгоритмам ' : `К алгоритмам ${stage.label} `;
    }
  }
}
function selectAlgorithmFilter(filter) {
  activeFilter = filter;
  $$('.filter-chip').forEach(chip => {
    const selected = chip.dataset.filter === filter;
    chip.classList.toggle('is-active', selected);
    chip.setAttribute('aria-pressed', String(selected));
  });
  renderAlgorithms();
}
// Ссылка на конкретный случай (#case-oll-57) открывает каталог с нужным
// фильтром, прокручивает к карточке и подсвечивает её — так случаем можно
// поделиться, не объясняя словами, где он лежит.
function caseFromHash(requested) {
  const match = /^case-([a-z]+)-(.+)$/.exec(requested);
  if (!match) return null;
  const wanted = `${match[1]}-${match[2]}`;
  return algorithms.find(item => item.id.toLowerCase() === wanted) ?? null;
}
let flashTimeout = 0;
function revealCase(item) {
  const card = document.getElementById(`case-${item.id}`);
  if (!card) return;
  card.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  card.classList.remove('is-flash');
  void card.offsetWidth;
  card.classList.add('is-flash');
  clearTimeout(flashTimeout);
  flashTimeout = window.setTimeout(() => card.classList.remove('is-flash'), 2100);
}
function navigatePage() {
  const requested = window.location.hash.slice(1).toLowerCase() || 'home';
  const aliases = { top: 'home', method: 'home', algorithms: 'f2l' };
  const caseItem = caseFromHash(requested);
  const candidate = caseItem ? caseItem.stage.toLowerCase() : aliases[requested] || requested;
  const page = ['home', 'f2l', 'oll', 'pll', 'all', 'timer'].includes(candidate) ? candidate : 'home';
  const view = page === 'home' || page === 'timer' ? page : 'algorithms';
  $$('[data-page-view]').forEach(panel => { panel.hidden = panel.dataset.pageView !== view; });
  document.body.dataset.page = page;

  const filter = page === 'all' ? 'all' : ['f2l', 'oll', 'pll'].includes(page) ? page.toUpperCase() : null;
  // Переход по прямой ссылке на случай должен показать именно его, поэтому
  // активный поисковый запрос сбрасываем — иначе карточка осталась бы скрытой.
  const searchField = $('#algorithm-search');
  if (caseItem && searchField?.value) {
    searchField.value = '';
    clearTimeout(searchTimeout);
  }
  if (filter) selectAlgorithmFilter(filter);
  $$('.main-nav a').forEach(link => {
    if (link.dataset.pageLink === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  const titles = { home: 'CubeFlow — CFOP и тренажёр спидкубера', f2l: 'F2L — 41 случай | CubeFlow', oll: 'OLL — 57 случаев | CubeFlow', pll: 'PLL — 21 случай | CubeFlow', all: 'Алгоритмы CFOP | CubeFlow', timer: 'Таймер спидкубера | CubeFlow' };
  document.title = caseItem ? `${caseDisplayName(caseItem)} | CubeFlow` : titles[page];
  if (requested === 'method') requestAnimationFrame(() => $('#method')?.scrollIntoView?.());
  else if (caseItem) requestAnimationFrame(() => revealCase(caseItem));
  else window.scrollTo(0, 0);
}
function resetTimer() {
  cancelAnimationFrame(rafId);
  clearTimeout(holdTimeout);
  armed = false;
  keyHeld = false;
  elapsed = 0;
  startedAt = 0;
  $('#clock').textContent = '0.00';
  setTimerState('idle');
}
function setScramble(value = randomScramble()) {
  $('#scramble-text').textContent = value;
  resetTimer();
}
function refreshScramble(value = randomScramble()) {
  // Меняет только текст скрамбла, не сбрасывая показания табло.
  $('#scramble-text').textContent = value;
}
function drawClock() {
  if (timerState !== 'running') return;
  elapsed = performance.now() - startedAt;
  $('#clock').textContent = formatTime(elapsed);
  rafId = requestAnimationFrame(drawClock);
}
function setTimerState(next) {
  timerState = next;
  const clock = $('#clock');
  const status = $('#timer-status');
  const button = $('#timer-button');
  clock.classList.toggle('is-ready', next === 'ready');
  clock.classList.toggle('is-running', next === 'running');
  status.classList.toggle('is-ready', next === 'ready');
  status.classList.toggle('is-running', next === 'running');
  button.classList.toggle('is-running', next === 'running');
  if (next === 'idle') {
    status.textContent = 'ГОТОВ К СТАРТУ';
    $('#timer-button-label').textContent = 'Нажми, чтобы начать';
    $('#start-icon').textContent = '▶';
  } else if (next === 'ready') {
    status.textContent = 'ОТПУСТИ ПРОБЕЛ ДЛЯ СТАРТА';
    $('#timer-button-label').textContent = 'Отпусти, чтобы начать';
    $('#start-icon').textContent = '↗';
  } else {
    status.textContent = 'СБОРКА ИДЁТ · НАЖМИ ДЛЯ СТОПА';
    $('#timer-button-label').textContent = 'Остановить и сохранить';
    $('#start-icon').textContent = '■';
  }
}
function startTimer() {
  if (timerState === 'running') return;
  clearTimeout(holdTimeout);
  armed = false;
  elapsed = 0;
  startedAt = performance.now();
  setTimerState('running');
  drawClock();
}
function stopTimer() {
  if (timerState !== 'running') return;
  cancelAnimationFrame(rafId);
  elapsed = performance.now() - startedAt;
  const solveTime = elapsed;
  if (solveTime < MIN_SOLVE_MS) {
    resetTimer();
    refreshScramble();
    showToast('Слишком быстро — попытка не записана');
    return;
  }
  $('#clock').textContent = formatTime(solveTime);
  const result = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, time: solveTime, scramble: $('#scramble-text').textContent, date: new Date().toISOString() };
  attempts.unshift(result);
  attempts = attempts.slice(0, 100);
  persistAttempts();
  renderStats();
  // Результат остаётся на табло до следующего старта: новый скрамбл готовим,
  // но показания таймера не сбрасываем.
  setTimerState('idle');
  refreshScramble();
  showToast(`Сборка записана · ${formatTime(solveTime)}`);
}
function cancelHold() {
  clearTimeout(holdTimeout);
  armed = false;
  if (timerState === 'ready') setTimerState('idle');
}
function beginSpaceHold() {
  if (keyHeld || timerState === 'running') return;
  keyHeld = true;
  holdTimeout = window.setTimeout(() => {
    armed = true;
    setTimerState('ready');
  }, 300);
}
function releaseSpace() {
  if (!keyHeld) return;
  keyHeld = false;
  clearTimeout(holdTimeout);
  if (armed) startTimer();
  else if (timerState === 'ready') setTimerState('idle');
  armed = false;
}
// Склонение слова «сборка» для подсказки «до Ao5 ещё N …».
function solveWord(count) {
  const lastTwo = count % 100;
  const last = count % 10;
  if (last === 1 && lastTwo !== 11) return 'сборка';
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return 'сборки';
  return 'сборок';
}
function renderStats() {
  $('#attempt-count').textContent = String(attempts.length);
  $('#best-time').textContent = attempts.length ? formatTime(Math.min(...attempts.map(item => item.time))) : '—';
  // Ao5 существует только начиная с пятой сборки; до этого показываем прочерк
  // и подсказку, сколько попыток не хватает.
  const ao5 = averageOfFive(attempts.slice(0, AO5_SIZE).map(item => item.time));
  $('#avg-time').textContent = ao5 === null ? '—' : formatTime(ao5);
  const bestAo5 = bestAverageOf(attempts.map(item => item.time));
  const bestAo5Node = $('#best-ao5');
  if (bestAo5Node) {
    bestAo5Node.textContent = bestAo5 === null ? '—' : formatTime(bestAo5);
    bestAo5Node.classList.toggle('is-record', bestAo5 !== null && ao5 !== null && Math.abs(ao5 - bestAo5) < 0.005);
  }
  const hint = $('#avg-hint');
  if (hint) {
    const missing = Math.max(0, AO5_SIZE - attempts.length);
    hint.textContent = missing ? `до Ao5 ещё ${missing} ${solveWord(missing)}` : '';
    hint.hidden = missing === 0;
  }
  renderHistory();
  renderChart();
}
// Сначала показываем 10 последних попыток, дальше — по кнопке: в хранилище
// лежит до 100 записей, и раньше остальные были недоступны вообще.
let historyLimit = 10;
const HISTORY_STEP = 20;
function renderHistory() {
  const list = $('#history-list');
  if (!attempts.length) {
    historyLimit = 10;
    list.innerHTML = '<div class="history-empty"><span class="empty-cube">▦</span><span>Твои солвы появятся здесь после первой сборки.</span><span class="empty-arrow">↑</span></div>';
    return;
  }
  if (historyLimit > attempts.length) historyLimit = attempts.length;
  const hidden = attempts.length - Math.min(historyLimit, attempts.length);
  list.innerHTML = attempts.slice(0, historyLimit).map((item, index) => {
    const safeScramble = item.scramble.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    const date = new Date(item.date);
    const dateLabel = Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('ru', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(date).replace(',', '');
    return `<div class="history-row"><span class="history-number">${String(attempts.length - index).padStart(2, '0')}</span><strong class="history-time">${formatTime(item.time)}</strong><span class="history-scramble" title="${safeScramble}">${safeScramble}</span><span class="history-date">${dateLabel}</span><button class="history-remove" type="button" data-remove="${item.id}" aria-label="Удалить попытку ${formatTime(item.time)}">×</button></div>`;
  }).join('') + (hidden > 0 ? `<button class="history-more" type="button" data-history-more>ПОКАЗАТЬ ЕЩЁ ${hidden}</button>` : '');
}
function renderChart() {
  const barBox = $('#chart-bars');
  const values = attempts.slice(0, 8).map(item => item.time);
  if (!values.length) {
    barBox.innerHTML = '<span class="chart-bar is-best" style="--bar-height:8%"></span>';
    $('#chart-range').textContent = '—';
    return;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, 1);
  barBox.innerHTML = [...values].reverse().map(value => {
    const height = 24 + ((max - value) / span) * 67;
    return `<span class="chart-bar${value === min ? ' is-best' : ''}" style="--bar-height:${height}%" title="${formatTime(value)}"></span>`;
  }).join('');
  $('#chart-range').textContent = `1—${values.length}`;
}
function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => toast.classList.remove('show'), 1900);
}
// Копирование без Clipboard API (http, старые браузеры, запрет политики).
function copyWithFallback(text) {
  try {
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.top = '-1000px';
    field.style.opacity = '0';
    document.body.append(field);
    field.select();
    const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
    field.remove();
    return ok !== false;
  } catch { return false; }
}
async function copyText(text, button, message = 'Формула скопирована') {
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    copied = copyWithFallback(text);
  }
  if (!copied) {
    showToast('Не удалось скопировать — выдели текст вручную');
    return;
  }
  showToast(message);
  if (!button) return;
  // У подписанной кнопки меняем только иконку: текст «Скопировать формулу»
  // остаётся на месте, иначе кнопка дёргается по ширине.
  const icon = button.querySelector('[data-copy-icon]');
  const previous = icon ? icon.textContent : button.textContent;
  button.classList.add('copied');
  if (icon) icon.textContent = '✓';
  else button.textContent = '✓';
  setTimeout(() => {
    button.classList.remove('copied');
    if (icon) icon.textContent = previous;
    else button.textContent = previous === '✓' ? '⧉' : previous;
  }, 1100);
}

let searchTimeout = 0;
$('#algorithm-search').addEventListener('input', () => {
  // 120 мс — короткая пауза, чтобы перерисовка 119 карточек не шла на каждый символ.
  clearTimeout(searchTimeout);
  searchTimeout = window.setTimeout(renderAlgorithms, 120);
});
$('#algorithm-search').addEventListener('keydown', event => { if (event.key === 'Escape') { event.currentTarget.value = ''; renderAlgorithms(); } });
window.addEventListener('hashchange', navigatePage);
const isAlgorithmsPage = () => ['f2l', 'oll', 'pll', 'all'].includes(document.body.dataset.page);
const viewerIsOpen = () => Boolean($('#cube-viewer')?.open);
const isTypingTarget = target => Boolean(target?.closest?.('input, textarea, select, [contenteditable="true"]'));
document.addEventListener('keydown', event => {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
  if (isTypingTarget(event.target) || !isAlgorithmsPage() || viewerIsOpen()) return;
  event.preventDefault();
  $('#algorithm-search').focus();
});
$('#algorithm-filters').addEventListener('click', event => {
  const button = event.target.closest('[data-filter]');
  if (!button) return;
  const route = button.dataset.filter === 'all' ? 'all' : button.dataset.filter.toLowerCase();
  if (window.location.hash !== `#${route}`) window.location.hash = route;
  else selectAlgorithmFilter(button.dataset.filter);
});
$('#algorithm-list').addEventListener('click', event => {
  if (event.target.closest('[data-reset-search]')) {
    const field = $('#algorithm-search');
    if (field) field.value = '';
    if (window.location.hash !== '#all') window.location.hash = 'all';
    else selectAlgorithmFilter('all');
    return;
  }
  const viewerButton = event.target.closest('[data-open-cube]');
  if (viewerButton) {
    const item = findCase(viewerButton.dataset.openCube);
    if (item) openCube(item);
    return;
  }
  const button = event.target.closest('[data-copy]');
  if (button) copyText(button.dataset.copy, button);
});
$('#cross-grid').addEventListener('click', event => {
  const button = event.target.closest('[data-open-cube]');
  if (!button) return;
  const item = findCase(button.dataset.openCube);
  if (item) openCube(item);
});
$$('.stage-tab').forEach((tab, index, tabs) => {
  tab.addEventListener('click', () => selectStage(tab.dataset.stage));
  tab.addEventListener('keydown', event => {
    if (!['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(event.key)) return;
    event.preventDefault();
    const direction = ['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : -1;
    const next = (index + direction + tabs.length) % tabs.length;
    tabs[next].focus();
    tabs[next].click();
  });
});
$('#copy-scramble').addEventListener('click', () => {
  copyText($('#scramble-text').textContent.trim(), $('#copy-scramble'), 'Скрамбл скопирован');
});
$('#new-scramble').addEventListener('click', () => {
  if (timerState === 'running') { showToast('Сначала останови таймер'); return; }
  setScramble();
  showToast('Новый скрамбл готов');
});
$('#timer-button').addEventListener('click', () => timerState === 'running' ? stopTimer() : startTimer());
// Пробел — горячая клавиша только страницы тренировки: на главной и в каталоге
// он не должен запускать невидимый таймер и не должен блокировать прокрутку.
const isTimerPage = () => document.body.dataset.page === 'timer';
// Пробел — горячая клавиша таймера, но у кнопок, ссылок и полей он остаётся
// родным: иначе элемент управления нельзя было бы активировать с клавиатуры.
const SPACE_PASSTHROUGH = 'input, textarea, select, button, a, summary, [role="button"], [contenteditable="true"]';
document.addEventListener('keydown', event => {
  if (event.code !== 'Space' || event.repeat || !isTimerPage()) return;
  if (event.target.closest?.(SPACE_PASSTHROUGH) || viewerIsOpen()) return;
  event.preventDefault();
  if (timerState === 'running') stopTimer();
  else beginSpaceHold();
});
document.addEventListener('keyup', event => {
  if (event.code !== 'Space' || !keyHeld) return;
  event.preventDefault();
  releaseSpace();
});
// Предзагрузка 3D-модуля при наведении или фокусе на кнопке «3D».
document.addEventListener('pointerover', event => {
  if (event.target.closest?.('[data-open-cube]')) warmUpViewer();
}, { passive: true });
document.addEventListener('focusin', event => {
  if (event.target.closest?.('[data-open-cube]')) warmUpViewer();
});
window.addEventListener('blur', cancelHold);
$('#history-list').addEventListener('click', event => {
  if (event.target.closest('[data-history-more]')) {
    historyLimit += HISTORY_STEP;
    renderHistory();
    return;
  }
  const button = event.target.closest('[data-remove]');
  if (!button) return;
  attempts = attempts.filter(item => item.id !== button.dataset.remove);
  persistAttempts();
  renderStats();
  showToast('Попытка удалена');
});
$('#clear-history').addEventListener('click', () => {
  if (!attempts.length) { showToast('История пока пуста'); return; }
  if (!window.confirm('Удалить всю историю попыток на этом устройстве?')) return;
  attempts = [];
  persistAttempts();
  renderStats();
  showToast('История очищена');
});

// Печать: если каталог ещё ни разу не открывали, карточки не построены и лист
// вышел бы пустым. Дорисовываем список перед печатью (в print-CSS он виден).
window.addEventListener('beforeprint', () => {
  if (!document.querySelector('#algorithm-list .algorithm-card')) renderAlgorithms();
});
$('#cube-viewer')?.addEventListener('close', () => {
  if (!hashBeforeViewer) return;
  try { history.replaceState(null, '', hashBeforeViewer); } catch {}
  hashBeforeViewer = '';
});

const date = new Intl.DateTimeFormat('ru', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date()).replace('.', '').toUpperCase();
$('#session-date').textContent = date;
updateAlgorithmCounts();
// Каталог рисуется только при первом переходе на свою страницу: на главной и в
// таймере 41 (а с фильтром «все» — 119) карточек со схемами не нужны, а именно
// они были самой дорогой частью первого рендера.
renderCrossCases();
renderStats();
setScramble();
selectStage('cross');
navigatePage();
