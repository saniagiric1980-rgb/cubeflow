// Инварианты, без которых Google AdSense и модерация снова начнут «не одобрять»
// сайт. Полный отчёт с подсказками печатает `npm run adsense:audit`, а здесь
// зафиксирован минимум, который обязан проходить в `npm test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = name => readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), 'utf8');
const exists = name => existsSync(fileURLToPath(new URL(`../${name}`, import.meta.url)));

const PUB = 'ca-pub-5483611333393248';
const PAGES = ['index.html', 'guides.html', 'about.html', 'privacy.html'];
const ALL_PAGES = [...PAGES, '404.html'];

test('ads.txt отдаёт идентификатор издателя Google', () => {
  assert.ok(exists('ads.txt'), 'нет ads.txt — часть дохода теряется, а проверка владения сайтом усложняется');
  const lines = read('ads.txt').split('\n').map(line => line.trim()).filter(Boolean);
  assert.ok(lines.includes(`google.com, pub-5483611333393248, DIRECT, f08c47fec0942fa0`), `в ads.txt нет строки Google: ${lines.join(' | ')}`);
});

test('скрипт AdSense стоит в head главной, остальные страницы помечены meta-тегом', () => {
  const head = read('index.html').match(/<head[\s\S]*?<\/head>/i)?.[0] ?? '';
  const script = head.match(/<script[^>]+adsbygoogle\.js[^>]*>/i)?.[0] ?? '';
  assert.ok(script, 'скрипт AdSense должен грузиться из head');
  assert.match(script, /client=ca-pub-5483611333393248/);
  assert.match(script, /\basync\b/, 'без async скрипт тормозит отрисовку');
  assert.match(script, /\bcrossorigin\b/);

  for (const page of ALL_PAGES) {
    const meta = read(page).match(/<meta name="google-adsense-account" content="([^"]+)"/i);
    assert.ok(meta, `${page}: нет meta google-adsense-account`);
    assert.equal(meta[1], PUB, `${page}: неверный идентификатор издателя`);
  }
});

test('на страницах без содержательного текста рекламы нет', () => {
  for (const page of ['404.html', 'privacy.html']) {
    assert.ok(!/adsbygoogle\.js/i.test(read(page)), `${page}: рекламный скрипт на служебной странице нарушает правила AdSense`);
  }
});

test('политика конфиденциальности объясняет cookie, рекламу и отказ от персонализации', () => {
  const policy = read('privacy.html');
  assert.match(policy, /cookie/i);
  assert.match(policy, /Google AdSense/i);
  assert.match(policy, /adssettings\.google\.com/);
  assert.match(policy, /policies\.google\.com/);
  assert.match(policy, /localStorage/i, 'нужно честно описать, что хранится в браузере');
  assert.match(policy, /2026/, 'нужна дата обновления документа');
});

test('политика доступна с каждой страницы, а плашка о cookie подключена', () => {
  for (const page of PAGES) {
    const html = read(page);
    assert.match(html, /href="[^"]*privacy\.html"/, `${page}: нет ссылки на политику`);
    assert.match(html, /class="consent"/, `${page}: нет плашки о cookie`);
    assert.match(html, /src="\.\/consent\.js\?v=[^"]+"/, `${page}: плашка не подключит скрипт`);
  }
  assert.ok(exists('consent.js'));
});

test('страницы размечены для поиска: язык, title, один h1, описание, canonical', () => {
  const titles = [];
  for (const page of ALL_PAGES) {
    const html = read(page);
    assert.match(html, /<html[^>]+lang="ru"/i, `${page}: нет lang="ru"`);
    const title = html.match(/<title>([^<]*)<\/title>/);
    assert.ok(title && title[1].trim().length > 15, `${page}: пустой или короткий title`);
    titles.push(title[1].trim());
    assert.equal((html.match(/<h1[\s>]/gi) ?? []).length, 1, `${page}: должен быть ровно один h1`);
    if (page === '404.html') continue;
    assert.match(html, /<meta name="description" content="[^"]{60,}"/i, `${page}: нет содержательного description`);
    assert.match(html, /rel="canonical"/i, `${page}: нет canonical`);
  }
  assert.equal(new Set(titles).size, titles.length, 'заголовки страниц дублируются');
});

test('внутренние ссылки ведут на существующие файлы', () => {
  const broken = [];
  for (const page of ALL_PAGES) {
    const html = read(page);
    for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const link = match[1];
      if (!link || link.startsWith('#') || /^(https?:)?\/\//i.test(link) || /^(mailto:|tel:|data:)/i.test(link)) continue;
      const target = link.split('#')[0].split('?')[0].replace(/^\.\//, '');
      if (!target) continue;
      if (!exists(target)) broken.push(`${page} → ${link}`);
    }
  }
  assert.deepEqual(broken, [], `битые ссылки: ${broken.join(', ')}`);
});

test('поисковые роботы и карта сайта знают про все страницы', () => {
  const robots = read('robots.txt');
  assert.match(robots, /User-agent:\s*Mediapartners-Google/i, 'робот AdSense должен быть разрешён');
  assert.match(robots, /Sitemap:\s*https?:\/\//i);

  const sitemap = read('sitemap.xml');
  const paths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => {
    const path = match[1].replace(/^https?:\/\/[^/]+\//, '');
    return path === '' ? 'index.html' : path;
  });
  for (const page of PAGES) assert.ok(paths.includes(page), `в sitemap нет ${page}`);
  for (const path of paths) assert.ok(exists(path), `sitemap ссылается на отсутствующий ${path}`);
});

test('содержательные страницы не тонкие', () => {
  const countWords = html => (html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .match(/[А-Яа-яЁёA-Za-z]{2,}/g) ?? []).length;
  for (const page of PAGES) {
    const count = countWords(read(page));
    assert.ok(count >= 300, `${page}: всего ${count} слов — для модерации этого мало`);
  }
});
