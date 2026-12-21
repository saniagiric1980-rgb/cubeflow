// CubeFlow — минимальный статический сервер для локальной разработки и предпросмотра.
// Отличия от `python3 -m http.server`, из-за которых и возникла поломка предпросмотра:
//  * отдаёт Cache-Control: no-store, поэтому браузер не смешивает старый app.js
//    с новым logic.mjs (иначе модульный граф падает и страница «не работает»);
//  * корректные MIME-типы для .mjs/.webp/.svg — браузер не блокирует ES-модули;
//  * аккуратный 404 и защита от выхода за пределы каталога.
import { createReadStream, existsSync, promises as fs } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

// Метка времени и клиент в каждой строке лога — без них невозможно понять,
// пришёл ли запрос от браузера пользователя или от прокси предпросмотра.
const stamp = () => new Date().toISOString().slice(11, 19);
const log = request => `${stamp()} ${request.headers['x-forwarded-for'] || request.socket.remoteAddress} ${(request.headers['user-agent'] || '-').slice(0, 40)}`;

const send = (response, status, body, headers = {}) => {
  response.writeHead(status, {
    'Cache-Control': 'no-store, must-revalidate',
    'X-Content-Type-Options': 'nosniff',
    ...headers
  });
  response.end(body);
};

// Разбор запроса не должен ронять сервер: прокси предпросмотра иногда присылает
// служебные адреса вроде `//`, а браузер — битые проценты в пути.
function parsePath(rawUrl) {
  const raw = rawUrl || '/';
  try {
    return decodeURIComponent(new URL(raw, 'http://localhost').pathname);
  } catch {
    try {
      return decodeURIComponent(raw.split('?')[0].split('#')[0]);
    } catch {
      return raw.split('?')[0].split('#')[0];
    }
  }
}

const server = createServer(async (request, response) => {
  try {
    await handleRequest(request, response);
  } catch (error) {
    console.error(`${log(request)} ошибка ${request.method} ${request.url}: ${error.message}`);
    if (!response.headersSent) send(response, 500, 'Internal Server Error');
    else response.destroy();
  }
});

async function handleRequest(request, response) {
  let pathname = parsePath(request.url);

  if (pathname.endsWith('/')) pathname += 'index.html';

  // Нормализуем путь и не выпускаем его за пределы каталога репозитория.
  const relative = normalize(pathname).replace(/^([/\\])+/, '');
  const filePath = join(ROOT, relative);
  if (!filePath.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) {
    send(response, 403, 'Forbidden');
    return;
  }

  let stats;
  try {
    stats = await fs.stat(filePath);
  } catch {
    // Отдаём оформленную 404-страницу, если она есть: локальный предпросмотр
    // должен вести себя как хостинг, а не показывать голый текст.
    const fallback = join(ROOT, '404.html');
    if (existsSync(fallback)) {
      response.writeHead(404, {
        'Content-Type': MIME['.html'],
        'Cache-Control': 'no-store, must-revalidate',
        'X-Content-Type-Options': 'nosniff'
      });
      createReadStream(fallback).pipe(response);
      console.log(`${log(request)} ${request.method} ${pathname} → 404 (404.html)`);
      return;
    }
    send(response, 404, `Не найдено: ${pathname}`);
    console.log(`${log(request)} ${request.method} ${pathname} → 404`);
    return;
  }
  if (stats.isDirectory()) {
    response.writeHead(301, { Location: `${pathname}/` });
    response.end();
    return;
  }

  const type = MIME[extname(filePath).toLowerCase()] || 'application/octet-stream';
  response.writeHead(200, {
    'Content-Type': type,
    'Content-Length': stats.size,
    'Cache-Control': 'no-store, must-revalidate',
    'X-Content-Type-Options': 'nosniff'
  });
  console.log(`${log(request)} ${request.method} ${pathname} → 200 ${type}`);
  createReadStream(filePath).pipe(response);
}

server.on('clientError', (error, socket) => {
  console.error('Некорректный запрос:', error.message);
  socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

server.listen(PORT, HOST, () => {
  console.log(`CubeFlow: http://localhost:${PORT} (bind ${HOST}, модули отдаются без кеширования)`);
});
