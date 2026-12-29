// Аудит готовности сайта к Google AdSense и к модерации в целом.
//
// Запуск: npm run adsense:audit
// Скрипт ничего не меняет — только читает файлы и печатает отчёт с подсказками,
// поэтому его можно гонять после каждой правки и видеть, что осталось.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve, extname } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUB = 'ca-pub-5483611333393248';
const ADS_TXT_LINE = 'google.com, pub-5483611333393248, DIRECT, f08c47fec0942fa0';

// Страницы, на которых может стоять реклама. Политика и 404 — без рекламы:
// на страницах без содержательного текста показывать объявления нельзя.
const PAGES = ['index.html', 'guides.html', 'about.html', 'privacy.html'];
const NO_ADS_PAGES = ['privacy.html', '404.html'];
const ALL_PAGES = [...PAGES, '404.html'];

const read = name => readFileSync(join(ROOT, name), 'utf8');
const exists = name => existsSync(join(ROOT, name));

const results = [];
function check(group, name, ok, hint = '') {
  results.push({ group, name, ok: Boolean(ok), hint });
}

// --- разбор HTML -----------------------------------------------------------

const stripNoise = html => html
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<!--[\s\S]*?-->/g, ' ');

const textOf = html => stripNoise(html)
  .replace(/<[^>]+>/g, ' ')
  .replace(/&[a-z#0-9]+;/gi, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const words = html => (textOf(html).match(/[А-Яа-яЁёA-Za-z]{2,}/g) ?? []).length;

const headOf = html => (html.match(/<head[\s\S]*?<\/head>/i) ?? [''])[0];
const tagContent = (html, name) => {
  const match = html.match(new RegExp(`<meta[^>]+name="${name}"[^>]+content="([^"]*)"`, 'i'));
  return match ? match[1] : '';
};

const localLinks = html => {
  const links = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map(match => match[1]);
  return links.filter(link => {
    if (!link || link.startsWith('#')) return false;
    if (/^(https?:)?\/\//i.test(link)) return false;
    if (/^(mailto:|tel:|data:|javascript:)/i.test(link)) return false;
    return true;
  });
};

// --- 1. файлы и поисковые роботы ------------------------------------------

check('Файлы и роботы', 'ads.txt существует', exists('ads.txt'), 'создайте ads.txt в корне сайта');
check('Файлы и роботы', 'ads.txt содержит строку Google',
  exists('ads.txt') && read('ads.txt').includes(ADS_TXT_LINE),
  `в ads.txt должна быть строка «${ADS_TXT_LINE}»`);

const robots = exists('robots.txt') ? read('robots.txt') : '';
check('Файлы и роботы', 'robots.txt разрешает Mediapartners-Google',
  /User-agent:\s*Mediapartners-Google\s*\n\s*Allow:\s*\//i.test(robots),
  'робот AdSense должен видеть страницы, иначе объявления не покажутся');
check('Файлы и роботы', 'robots.txt не закрывает весь сайт', !/User-agent:\s*\*\s*\n\s*Disallow:\s*\/\s*$/im.test(robots),
  'Disallow: / в общем правиле закрывает сайт от поиска и рекламы');
check('Файлы и роботы', 'robots.txt ссылается на sitemap', /Sitemap:\s*https?:\/\//i.test(robots), 'добавьте строку Sitemap:');

const sitemap = exists('sitemap.xml') ? read('sitemap.xml') : '';
const sitemapLocs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
const sitemapPaths = sitemapLocs.map(loc => {
  const path = loc.replace(/^https?:\/\/[^/]+\//, '');
  return path === '' ? 'index.html' : path;
});
check('Файлы и роботы', 'sitemap.xml перечисляет все страницы',
  PAGES.every(page => sitemapPaths.includes(page)),
  `в sitemap не хватает: ${PAGES.filter(page => !sitemapPaths.includes(page)).join(', ')}`);
check('Файлы и роботы', 'все адреса из sitemap существуют',
  sitemapPaths.every(path => exists(path)),
  `в sitemap есть несуществующие адреса: ${sitemapPaths.filter(path => !exists(path)).join(', ')}`);

// --- 2. AdSense ------------------------------------------------------------

const indexHtml = read('index.html');
const adsScript = headOf(indexHtml).match(/<script[^>]+adsbygoogle\.js[^>]*>/i)?.[0] ?? '';
check('AdSense', 'скрипт AdSense стоит в <head>', Boolean(adsScript), 'скрипт должен быть в head, иначе он не успевает до разметки');
check('AdSense', 'скрипт AdSense содержит client=' + PUB, adsScript.includes(`client=${PUB}`), 'проверьте идентификатор издателя');
check('AdSense', 'скрипт AdSense асинхронный и с crossorigin',
  /\basync\b/i.test(adsScript) && /\bcrossorigin\b/i.test(adsScript),
  'нужны атрибуты async и crossorigin="anonymous"');

for (const page of ALL_PAGES) {
  const html = read(page);
  check('AdSense', `на ${page} есть meta google-adsense-account`,
    tagContent(html, 'google-adsense-account') === PUB,
    `добавьте <meta name="google-adsense-account" content="${PUB}"> в head`);
}

for (const page of NO_ADS_PAGES) {
  check('AdSense', `на ${page} нет рекламного скрипта`,
    !/adsbygoogle/i.test(read(page)),
    'на страницах без содержания и на ошибках рекламу не размещают');
}

check('AdSense', 'в styles.css есть правило для рекламных контейнеров',
  /ins\.adsbygoogle/i.test(read('styles.css')),
  'контейнерам нужен display:block, иначе вёрстка прыгает от CLS');

// --- 3. Разметка страниц ---------------------------------------------------

for (const page of ALL_PAGES) {
  const html = read(page);
  const titles = [...html.matchAll(/<title>([^<]*)<\/title>/g)];
  check('Разметка', `${page}: один <title> и он не пустой`,
    titles.length === 1 && titles[0][1].trim().length >= 15,
    'title — главный текст в выдаче, он должен быть один и осмысленный');
  check('Разметка', `${page}: указан язык ru`, /<html[^>]+lang="ru"/i.test(html), 'lang нужен для поиска и скринридеров');
  check('Разметка', `${page}: ровно один <h1>`,
    (html.match(/<h1[\s>]/gi) ?? []).length === 1,
    'несколько h1 путают и поиск, и читалку экрана');
  check('Разметка', `${page}: есть viewport`, /name="viewport"/i.test(html), 'без viewport мобильная версия ломается');

  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  check('Разметка', `${page}: нет повторяющихся id`,
    duplicates.length === 0,
    `повторяются: ${[...new Set(duplicates)].join(', ')}`);

  if (page !== '404.html') {
    check('Разметка', `${page}: есть meta description`,
      tagContent(html, 'description').length >= 60,
      'описание должно быть содержательным (60–170 символов)');
    check('Разметка', `${page}: есть canonical`, /rel="canonical"/i.test(html), 'canonical защищает от дублей');
  }
}

const titlesAll = PAGES.map(page => (read(page).match(/<title>([^<]*)<\/title>/) ?? [])[1] ?? '');
check('Разметка', 'заголовки страниц не повторяются',
  new Set(titlesAll.map(title => title.trim())).size === titlesAll.length,
  'каждая страница должна отвечать на свой запрос');

// --- 4. Ссылки и навигация -------------------------------------------------

const brokenLinks = [];
for (const page of ALL_PAGES) {
  for (const link of localLinks(read(page))) {
    const clean = link.split('#')[0].split('?')[0];
    if (!clean || clean === './') continue;
    const target = clean.replace(/^\.\//, '');
    if (!exists(target)) brokenLinks.push(`${page} → ${link}`);
  }
}
check('Ссылки', 'все внутренние ссылки ведут на существующие файлы',
  brokenLinks.length === 0,
  `битые ссылки: ${brokenLinks.slice(0, 6).join(', ')}`);

const blankNoRel = [];
for (const page of ALL_PAGES) {
  for (const match of read(page).matchAll(/<a\b[^>]*target="_blank"[^>]*>/gi)) {
    if (!/rel="[^"]*no(opener|referrer)/i.test(match[0])) blankNoRel.push(`${page}: ${match[0].slice(0, 60)}`);
  }
}
check('Ссылки', 'у внешних ссылок target="_blank" есть rel',
  blankNoRel.length === 0,
  `без rel="noopener": ${blankNoRel.slice(0, 3).join(' | ')}`);

for (const page of PAGES) {
  check('Ссылки', `${page}: есть ссылка на политику конфиденциальности`,
    /href="[^"]*privacy\.html"/.test(read(page)),
    'AdSense требует, чтобы политика была доступна с каждой страницы');
}
check('Ссылки', 'с главной можно попасть на гайды и «о проекте»',
  /href="\.\/guides\.html"/.test(indexHtml) && /href="\.\/about\.html"/.test(indexHtml),
  'статические страницы должны быть связаны с главной, а не висеть отдельно');

// --- 5. Содержание ---------------------------------------------------------

const wordCounts = PAGES.map(page => [page, words(read(page))]);
const thin = wordCounts.filter(([, count]) => count < 300);
check('Содержание', 'на каждой странице достаточно текста',
  thin.length === 0,
  `мало текста (меньше 300 слов): ${thin.map(([page, count]) => `${page} — ${count}`).join(', ')}`);

const placeholder = [];
for (const page of ALL_PAGES) {
  const text = textOf(read(page)).toLowerCase();
  for (const marker of ['lorem', 'ipsum', 'todo', 'заглушка', 'текст-рыба']) {
    if (text.includes(marker)) placeholder.push(`${page}: ${marker}`);
  }
}
check('Содержание', 'нет текстов-заглушек', placeholder.length === 0, placeholder.join(', '));

const privacyHtml = read('privacy.html');
for (const [label, pattern, hint] of [
  ['политика упоминает cookie', /cookie/i, 'объясните, что такое cookie и зачем они нужны'],
  ['политика упоминает Google', /Google/i, 'укажите рекламного партнёра'],
  ['политика объясняет отказ от персонализации', /adssettings\.google\.com/i, 'дайте ссылку на настройки рекламы Google'],
  ['политика датирована', /\d{4}/, 'укажите дату обновления']
]) {
  check('Содержание', label, pattern.test(privacyHtml), hint);
}

// --- 6. Согласие -----------------------------------------------------------

check('Согласие', 'есть скрипт согласия', exists('consent.js'), 'без него плашка не закроется и не запомнит выбор');
for (const page of PAGES) {
  const html = read(page);
  check('Согласие', `${page}: плашка о cookie подключена`,
    /class="consent"/.test(html) && /consent\.js/.test(html),
    'плашка должна быть на всех страницах с рекламой');
}
check('Согласие', 'плашка не показывается в печати',
  /@media print\{[^}]*\.consent/i.test(read('styles.css').replace(/\n/g, '')),
  'в печатной версии реклама и плашки не нужны');

// --- отчёт ----------------------------------------------------------------

const groups = [...new Set(results.map(result => result.group))];
let passed = 0;
for (const group of groups) {
  console.log(`\n${group}`);
  for (const result of results.filter(item => item.group === group)) {
    console.log(`  ${result.ok ? '✓' : '✗'} ${result.name}`);
    if (result.ok) passed += 1;
    else if (result.hint) console.log(`      → ${result.hint}`);
  }
}

const total = results.length;
const failed = results.filter(result => !result.ok);
console.log(`\nИтого: ${passed}/${total} проверок пройдено.`);
if (failed.length) {
  console.log('\nЧто делать дальше:');
  for (const result of failed) console.log(`  • ${result.group}: ${result.name}${result.hint ? ` — ${result.hint}` : ''}`);
  process.exitCode = 1;
} else {
  console.log('Готово: инфраструктура AdSense, разметка, ссылки и содержание в порядке.');
}
