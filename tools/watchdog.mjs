// Сторож сайта: держит предпросмотр живым и регулярно перепроверяет
// готовность к AdSense.
//
// Запуск: npm run guard            (цикл: проверка порта + аудит каждые 10 минут)
//         node tools/watchdog.mjs --once   (одна проверка и выход)
//
// Что делает:
//   * каждые 30 секунд проверяет, отвечает ли http://127.0.0.1:PORT/;
//     если сервер упал — поднимает `node serve.mjs` заново;
//   * каждые 10 минут прогоняет tools/adsense-audit.mjs и пишет в лог одну
//     строку с результатом, чтобы регрессия была видна без ручного запуска;
//   * ничего в репозитории не меняет: ни файлов сайта, ни коммитов.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3000;
const LOG_DIR = '/tmp/cubeflow-guard';
const LOG_FILE = join(LOG_DIR, 'guard.log');
const ONCE = process.argv.includes('--once');
const HEALTH_EVERY = 30_000;
const AUDIT_EVERY = 10 * 60_000;

mkdirSync(LOG_DIR, { recursive: true });

const log = message => {
  const line = `${new Date().toISOString().slice(0, 19).replace('T', ' ')} ${message}`;
  console.log(line);
  try {
    appendFileSync(LOG_FILE, line + '\n');
  } catch {
    /* лог — не причина падать */
  }
};

async function serverAlive() {
  try {
    const response = await fetch(`http://127.0.0.1:${PORT}/`, {
      method: 'HEAD',
      signal: AbortSignal.timeout(4000)
    });
    return response.ok;
  } catch {
    return false;
  }
}

function startServer() {
  log(`сервер на :${PORT} не отвечает — поднимаю заново`);
  const child = spawn(process.execPath, ['serve.mjs'], {
    cwd: ROOT,
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, PORT: String(PORT) }
  });
  child.unref();
  return child;
}

function runAudit() {
  const result = spawnSync(process.execPath, ['tools/adsense-audit.mjs'], { cwd: ROOT, encoding: 'utf8' });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  const summary = output.match(/Итого: (\d+)\/(\d+) проверок пройдено\./);
  if (!summary) {
    log('аудит AdSense: не удалось разобрать отчёт');
    return;
  }
  const [, passed, total] = summary;
  if (passed === total) {
    log(`аудит AdSense: ${passed}/${total} — всё в порядке`);
  } else {
    const failures = output.split('\n').filter(line => line.trim().startsWith('•'));
    log(`аудит AdSense: ${passed}/${total} — есть замечания: ${failures.map(line => line.trim().slice(2)).join('; ') || 'см. npm run adsense:audit'}`);
  }
}

async function tick() {
  if (!(await serverAlive())) {
    startServer();
    await new Promise(resolve => setTimeout(resolve, 2500));
    if (await serverAlive()) log(`сервер снова отвечает на :${PORT}`);
    else log('сервер не поднялся — нужна ручная проверка');
  }
}

log(`сторож запущен: порт ${PORT}, проверка каждые ${HEALTH_EVERY / 1000} с, аудит каждые ${AUDIT_EVERY / 60000} мин`);

if (ONCE) {
  await tick();
  runAudit();
  process.exit(0);
}

await tick();
runAudit();
setInterval(tick, HEALTH_EVERY);
setInterval(runAudit, AUDIT_EVERY);
