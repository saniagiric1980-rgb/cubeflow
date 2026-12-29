// Проверки целостности статики. Раньше «расходящиеся» версии уже ломали
// предпросмотр: старый app.js подгружался вместе с новым logic.mjs, а
// cube-viewer.js тянул logic.mjs вообще с третьим номером версии и создавал
// вторую копию модуля. Теперь такие расхождения ловит тест, а не пользователь.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = name => readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), 'utf8');
const exists = name => existsSync(fileURLToPath(new URL(`../${name}`, import.meta.url)));

function versionsIn(source) {
  return [...source.matchAll(/\?v=([0-9a-zA-Z._-]+)/g)].map(match => match[1]);
}

test('все ссылки на статику используют одну версию ?v=', () => {
  const files = ['index.html', 'app.js', 'cube-viewer.js', '404.html', 'guides.html', 'about.html', 'privacy.html'];
  const found = new Map();
  for (const file of files) {
    for (const version of versionsIn(read(file))) found.set(`${file}:${version}`, version);
  }
  const unique = new Set(found.values());
  assert.ok(unique.size >= 1, 'в проекте должна быть хотя бы одна версия статики');
  assert.equal(unique.size, 1, `версии расходятся: ${[...unique].join(', ')}`);
});

test('cube-viewer.js импортирует logic.mjs с той же версией, что app.js', () => {
  const viewerVersion = versionsIn(read('cube-viewer.js').match(/from '\.\/logic\.mjs\?v=[^']+'/)?.[0] ?? '');
  const appVersion = versionsIn(read('app.js').match(/from '\.\/logic\.mjs\?v=[^']+'/)?.[0] ?? '');
  assert.deepEqual(viewerVersion, appVersion);
});

test('файлы для поисковиков и установки на устройство существуют и валидны', () => {
  assert.ok(exists('robots.txt'), 'нет robots.txt');
  assert.ok(exists('sitemap.xml'), 'нет sitemap.xml');
  assert.ok(exists('manifest.webmanifest'), 'нет manifest.webmanifest');

  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.lang, 'ru');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.length >= 2, 'в манифесте должно быть не меньше двух иконок');
  for (const icon of manifest.icons) {
    const path = icon.src.replace(/^\.\//, '');
    assert.ok(exists(path), `манифест ссылается на отсутствующий файл ${icon.src}`);
  }
});

test('meta-теги обложки указывают на существующий файл', () => {
  const html = read('index.html');
  for (const property of ['og:image', 'twitter:image']) {
    const match = html.match(new RegExp(`(?:property|name)="${property}" content="([^"]+)"`));
    assert.ok(match, `нет тега ${property}`);
    const path = match[1].replace('https://cubeflow-lake.vercel.app/', '');
    assert.ok(exists(path), `тег ${property} указывает на отсутствующий файл ${match[1]}`);
  }
  assert.ok(html.includes('rel="canonical"'), 'нет canonical-ссылки');
});
