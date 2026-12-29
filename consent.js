// Плашка о cookie и рекламе Google AdSense.
// Показывается один раз: выбор («Понятно») хранится в localStorage этого
// браузера. Скрипт намеренно крошечный и не зависит от app.js — он нужен и на
// статических страницах (о проекте, гайды, политика), где модульный граф сайта
// не загружается.
(function () {
  var KEY = 'cubeflow-consent-v1';
  var banner = document.getElementById('consent');
  if (!banner) return;

  var remember = function (value) {
    try {
      window.localStorage.setItem(KEY, value);
    } catch (error) {
      /* приватный режим — просто не запоминаем выбор */
    }
  };

  var read = function () {
    try {
      return window.localStorage.getItem(KEY);
    } catch (error) {
      return null;
    }
  };

  var hide = function () {
    banner.hidden = true;
    banner.removeAttribute('data-open');
  };

  if (!read()) {
    banner.hidden = false;
    banner.setAttribute('data-open', '');
  }

  banner.addEventListener('click', function (event) {
    var target = event.target instanceof Element ? event.target.closest('[data-consent-action]') : null;
    if (!target) return;
    var action = target.getAttribute('data-consent-action');
    if (action === 'accept' || action === 'close') {
      remember('accepted');
      hide();
    }
  });

  // Клавиатурный доступ: Esc закрывает плашку так же, как кнопка.
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !banner.hidden) {
      remember('dismissed');
      hide();
    }
  });
})();
