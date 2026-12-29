// ==UserScript==
// @name         МЭШ · Учебные умения
// @namespace    auto-grade.mesh
// @version      1.4.0
// @description  Проверка и оценка учебных умений в открытом журнале.
// @match        https://school.mos.ru/teacher/*
// @run-at       document-idle
// @noframes
// @grant        GM_registerMenuCommand
// ==/UserScript==

(() => {
  'use strict';
  const route = /^\/teacher\/study-process\/journal\/my\/(\d+)\/?$/;
  const startText = 'Оценить учебные умения';
  const repeatText = 'Повторно оценить учебные умения';
  const title = 'Оценка учебных умений';
  const success = 'В личной карточке учащегося доступны результаты оценки учебных умений';
  const answer = 'Почти всегда';
  const all = (root, selector) => [...root.querySelectorAll(selector)];
  const text = el => el?.textContent.replace(/\s+/g, ' ').trim() || '';
  const shown = el => el?.isConnected && el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
  const enabled = el => shown(el) && !el.matches(':disabled,[aria-disabled=true],[aria-busy=true]');
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const fail = message => { throw new Error(message); };
  function unique(items, what) {
    if (items.length > 1) fail('Несколько совпадений для «' + what + '».');
    return items[0];
  }
  function button(root, ...names) {
    return unique(all(root, 'button,[role="button"]').filter(el => shown(el) && names.includes(text(el))), names.join(' / '));
  }
  const host = document.createElement('div');
  host.id = 'mesh-grade';
  // Keep the launcher in view even if the page blocks the shadow stylesheet.
  for (const [property, value] of Object.entries({
    position:'fixed', left:'16px', bottom:'16px', display:'block', visibility:'visible',
    'z-index':'2147483647', 'max-height':'92vh', overflow:'auto', background:'white'
  })) host.style.setProperty(property, value, 'important');
  const ui = host.attachShadow({mode:'open'});
  const style = document.createElement('style');
  style.nonce = document.querySelector('meta[property="csp-nonce"]')?.content || '';
  style.textContent = `
    :host {all:initial;position:fixed;left:16px;bottom:16px;z-index:2147483647;
      font:14px/1.45 system-ui;color:#162d44;background:white;border-radius:16px;
      box-shadow:0 6px 36px #0f304b38;max-height:92vh;overflow:auto}
    * {box-sizing:border-box} [hidden]{display:none!important}
    section {width:min(360px,92vw);padding:0 16px 16px}
    header,nav {display:flex;align-items:center;gap:8px} header{padding:10px 14px;justify-content:space-between}
    button {font:inherit;border:0;border-radius:9px;color:inherit;background:#edf3fa;padding:8px}
    button {cursor:pointer;font-weight:600} button:hover{filter:brightness(.94)}
    progress {width:100%;margin:5px 0 10px;accent-color:#036cbd}
    nav{flex-wrap:wrap} #start,#preview{width:100%} #start{background:#036cbd;color:white}
    #stop{color:#ac223b} #status{margin-top:12px;font-weight:600}
    small {display:block;color:#546678} #counts{font-size:13px} progress{height:7px}
  `;
  function add(parent, tag, content = '', attrs = {}) {
    const node = document.createElement(tag);
    node.textContent = content;
    Object.assign(node, attrs);
    parent.append(node);
    return node;
  }
  ui.append(style);
  const header = add(ui,'header');
  add(header,'strong','МЭШ · Учебные умения');
  add(header,'button','Свернуть',{id:'toggle'});
  const panel = add(ui,'section');
  add(panel,'small','Текущая таблица · версия 1.4.0');
  add(panel,'small','Ответ на все вопросы — «Почти всегда». Уже оценённые пропускаются.');
  const nav = add(panel,'nav');
  nav.style.marginTop = '12px';
  add(nav,'button','Запустить с сохранением',{id:'start'});
  add(nav,'button','Проверить без сохранения',{id:'preview'});
  add(nav,'button','Пауза',{id:'pause',hidden:true});
  add(nav,'button','Стоп',{id:'stop',hidden:true});
  add(panel,'div','Готово к запуску',{id:'status',role:'status'});
  add(panel,'progress','',{id:'progress',value:0,max:1});
  add(panel,'div','',{id:'counts'});
  add(panel,'small','Проверка заполнит одну анкету и остановится до нажатия «Сохранить».',{id:'detail'});
  document.body.append(host);
  const get = id => ui.getElementById(id);
  const current = () => route.test(location.pathname);
  panel.hidden = !current();
  function toggle() {
    get('toggle').textContent = panel.hidden ? 'Открыть' : 'Свернуть';
  }
  toggle();
  get('toggle').onclick = () => { panel.hidden = !panel.hidden; toggle(); };

  let running = false, paused = false, stopped = false, job;
  function showPanel() {
    if (!host.isConnected) document.body.append(host);
    panel.hidden = false;
    host.scrollTop = 0;
    toggle();
  }
  if (typeof GM_registerMenuCommand === 'function')
    GM_registerMenuCommand('Открыть панель МЭШ', showPanel);
  window.addEventListener('keydown', event => {
    if (event.altKey && event.shiftKey && event.code === 'KeyU') showPanel();
  }, true);

  // The teacher portal can switch journals without reloading the document.
  let previousURL = location.href;
  setInterval(() => {
    if (!host.isConnected && document.body) document.body.append(host);
    if (location.href === previousURL) return;
    if (!running && current()) {
      showPanel();
    }
    previousURL = location.href;
  }, 750);

  function controls(active) {
    running = active;
    paused = stopped = false;
    get('preview').hidden = get('start').hidden = active;
    get('pause').hidden = get('stop').hidden = !active;
    get('pause').textContent = 'Пауза';
  }
  get('pause').onclick = () => {
    paused = !paused;
    get('pause').textContent = paused ? 'Продолжить' : 'Пауза';
  };
  get('stop').onclick = () => { stopped = true; };
  window.addEventListener('pagehide', () => { stopped = true; });
  function check() {
    if (stopped) fail('Остановлено. Проверьте открытую анкету перед новым запуском.');
    if (location.pathname !== job.path)
      fail('Журнал изменился. Обработка остановлена.');
  }
  async function ready() {
    while (paused && !stopped) await sleep(100);
    check();
  }
  async function waitFor(read, error, timeout = 15000) {
    for (let elapsed = 0; elapsed < timeout; elapsed += 100) {
      await ready();
      const value = read();
      if (value) return value;
      await sleep(100);
    }
    fail(typeof error === 'function' ? error() : error);
  }
  function report(message, row = 0, total = 0) {
    const action = job.save ? 'С сохранением' : 'Без сохранения';
    get('status').textContent = action + (row ? ' · строка ' + row + ' из ' + total : '');
    get('detail').textContent = message;
    get('progress').max = total || 1;
    get('progress').value = row;
    get('counts').textContent = 'Сохранено ' + job.saved + ' · Уже оценено ' + job.skipped;
  }

  // У МЭШ классы CSS Modules. Резервный поиск опирается на номер рядом с ФИО.
  function rows() {
    const items = new Map();
    for (const el of all(document, '[title]')) {
      const prev = el.previousElementSibling;
      if (!prev || !/^\d+\.?$/.test(text(prev)) || !shown(el)) continue;
      const name = text(el);
      if (!name || name !== el.title.trim().replace(/\s+/g,' ')) continue;
      if (!el.matches('.amXOQVelOt15vDG9p9vZ,.JR_StudentCell-Name') &&
          !/^[А-ЯЁA-Z][а-яёa-z-]+\s+[А-ЯЁA-Z]/u.test(name)) continue;
      const number = parseInt(text(prev),10);
      if (items.has(number)) fail('Повторяются номера строк. Откройте один журнал.');
      items.set(number, {el, name});
    }
    return items;
  }
  function scrollArea(el) {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement)
      if (p.scrollHeight > p.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
    return document.scrollingElement;
  }
  async function roster() {
    const first = await waitFor(() => rows().values().next().value,
      'Не найдены строки учеников. Проверьте авторизацию, таблицу и фильтры.', 30000);
    const area = scrollArea(first.el);
    const names = new Map();
    area.scrollTop = 0;
    for (let step = 0; step < 200; step++) {
      await sleep(250);
      await ready();
      for (const [n, {name}] of rows()) {
        if (names.has(n) && names.get(n) !== name) fail('Список изменился во время чтения.');
        names.set(n,name);
      }
      if (area.scrollTop + area.clientHeight >= area.scrollHeight - 2) break;
      area.scrollTop += Math.max(1, Math.floor(area.clientHeight * .7));
      if (step === 199) fail('Не удалось дойти до конца таблицы.');
    }
    if (!names.size || !names.has(1) || Math.max(...names.keys()) !== names.size)
      fail('В нумерации учеников есть пропуски.');
    area.scrollTop = 0;
    await sleep(300);
    return {area,names};
  }
  async function findRow({area,names}, n) {
    return waitFor(() => {
      const visible = rows();
      const item = visible.get(n);
      if (item) {
        if (item.name !== names.get(n)) fail('Порядок учеников изменился.');
        return item.el;
      }
      if (visible.size && Math.max(...visible.keys()) < n) area.scrollTop += Math.floor(area.clientHeight / 2);
    }, 'Не удалось найти следующую строку.');
  }

  function profile() {
    const headers = all(document,'header').filter(h => shown(h) && text(h).includes('Информация об учащемся'));
    return unique(headers,'Информация об учащемся')?.parentElement;
  }
  function survey() {
    const known = all(document,'.EV0Rqri9tf0l6Sk5,.SoftSkillsSideBar-SidePage').filter(shown);
    if (known.length) return unique(known,title);
    const heading = unique(all(document,'h1,h2,h3,span,div,p').filter(e =>
      !e.childElementCount && shown(e) && [title,'Редактирование оценки учебных умений'].includes(text(e))), title);
    for (let p = heading?.parentElement; p && p !== document.body && p.id !== 'root'; p = p.parentElement)
      if (button(p,'Сохранить','Повторно оценить')) return p;
  }
  async function closeProfile() {
    await ready();
    const card = profile();
    if (!card) return;
    const cross = unique(all(card,'header [data-test-id$="iconButtonInPopover"],header button,header .paQYj7bStIHDLjdF').filter(shown),'крестик');
    if (!enabled(cross)) fail('Не найден крестик карточки.');
    cross.click();
    await waitFor(() => !profile(), 'Карточка не закрылась.');
  }
  function inspectForm(form) {
    if (!shown(form) || !text(form).includes(title) || /Редактирование оценки|Повторно оценить/i.test(text(form)))
      fail('Ожидалась новая анкета. Сохранение отменено.');
    const labels = all(form,'label,[data-test-id$="-switchTemplateContainer"]').filter(el =>
      shown(el) && text(el) === answer && el.querySelector('input[type=radio]'));
    const inputs = [...new Set(labels.map(el => el.querySelector('input[type=radio]')))];
    const cards = all(form,'.S61ibfzIeO8rp6R5,.QuestionCard').filter(shown);
    if (cards.length && (inputs.length !== cards.length ||
        cards.some(card => inputs.filter(input => card.contains(input)).length !== 1)))
      fail('Не для каждого вопроса найден один ответ «Почти всегда».');
    return inputs;
  }
  async function fill() {
    const form = await waitFor(() => {
      const el = survey();
      return el && text(el).includes('учебных умений') && el.querySelector('input[type=radio]') && el;
    }, 'Не найдена анкета с вопросами.');
    await sleep(250);
    await ready();
    const inputs = inspectForm(form);
    if (!inputs.length || form.querySelector('input:checked')) fail('Нет нужных ответов или анкета уже заполнена.');
    get('detail').textContent = 'Заполняю анкету. Вопросов: ' + inputs.length;
    for (const input of inputs) {
      await ready();
      if (!form.contains(input) || input.disabled || input.checked) fail('Вопросы изменились.');
      input.click();
      await sleep(25);
    }
    let problem = 'МЭШ обновляет кнопку «Сохранить».';
    let readySince = 0;
    const save = await waitFor(() => {
      const verified = inspectForm(form);
      const count = verified.filter(el => el.checked).length;
      const btn = button(form,'Сохранить');
      if (count !== inputs.length || verified.length !== inputs.length ||
          all(form,'input[type=radio]:checked').length !== inputs.length) {
        problem = 'Подтверждено ответов «Почти всегда» ' + count + ' из ' + inputs.length + '.';
      } else if (!btn) {
        problem = 'В анкете не найдена кнопка «Сохранить».';
      } else if (!enabled(btn)) {
        problem = 'Выбраны все ответы, но МЭШ не активировала кнопку «Сохранить».';
      } else {
        if (!readySince) readySince = performance.now();
        get('detail').textContent = 'Все ответы выбраны. Проверяю готовность кнопки…';
        return performance.now() - readySince >= 250 && btn;
      }
      readySince = 0;
      get('detail').textContent = problem + ' Жду обновления…';
    }, () => problem + ' Анкета не отправлена.');
    if (!job.save) return false;
    check();
    if (!enabled(save) || !form.contains(save)) fail('Кнопка сохранения изменилась.');
    save.click();
    get('detail').textContent = 'Нажал «Сохранить». Жду подтверждения от МЭШ…';
    await sleep(250);
    const close = await waitFor(() => {
      if (!shown(form) || !text(form).includes(success)) return;
      const btn = button(form,'Закрыть','Отмена');
      return enabled(btn) && btn;
    }, 'Нет подтверждения МЭШ. Проверьте результат вручную, повторной отправки не будет.', 20000);
    job.saved++;
    close.click();
    await waitFor(() => !survey(), 'Не удалось закрыть результаты.');
    await closeProfile();
    return true;
  }
  async function waitForAssessment() {
    // React may replace the button while the survey status is loading.
    // Wait for the action to settle, then use the current DOM element.
    let lastAction = '', stableSince = 0, reason = '';
    function pending(message) {
      lastAction = '';
      reason = message;
      get('detail').textContent = message + ' Жду обновления…';
    }
    return waitFor(() => {
      const card = profile();
      if (!card) return pending('Карточка ученика не найдена.');
      const btn = button(card, startText, repeatText);
      if (!btn) return pending('В карточке нет кнопки оценки.');
      const label = text(btn);
      if (btn.matches('[aria-busy=true]') || btn.querySelector('[role=progressbar],.D7mWLE2IzGAxkvgm'))
        return pending('МЭШ загружает статус оценки.');
      if (label === startText && !enabled(btn)) return pending('Кнопка оценки неактивна.');
      if (lastAction !== label) {
        lastAction = label;
        stableSince = performance.now();
        reason = 'МЭШ продолжает менять статус оценки.';
        get('detail').textContent = 'Проверяю действие «' + label + '»…';
      }
      if (performance.now() - stableSince >= 400) return btn;
    }, () => reason + ' Проверьте карточку.');
  }

  async function processRow(table, n) {
    if (profile() || survey()) fail('Закройте предыдущую карточку или анкету.');
    const el = await findRow(table,n);
    el.scrollIntoView({block:'nearest',behavior:'instant'});
    await sleep(100);
    await ready();
    if (!shown(el) || text(el) !== table.names.get(n)) fail('Строка изменилась.');
    el.click();
    const currentBtn = await waitForAssessment();
    check();
    if (text(currentBtn) === repeatText) {
      get('detail').textContent = 'Ученик уже оценён. Закрываю карточку…';
      await closeProfile();
      job.skipped++;
      return true;
    }
    if (text(currentBtn) !== startText || !enabled(currentBtn) || !profile()?.contains(currentBtn))
      fail('Карточка закрылась или кнопка стала недоступна.');
    get('detail').textContent = 'Нажимаю «Оценить учебные умения» и жду вопросы…';
    currentBtn.click();
    return fill();
  }

  async function run(save) {
    job = {path:location.pathname,save,saved:0,skipped:0};
    controls(true);
    panel.hidden = false;
    toggle();
    try {
      report('Читаю список учеников…');
      const table = await roster();
      for (let n = 1; n <= table.names.size; n++) {
        await ready();
        report('Открываю карточку…',n,table.names.size);
        if (!await processRow(table,n)) {
          report('Проверка завершена. Кнопка «Сохранить» не нажата. Закройте анкету без сохранения и выберите «Запустить с сохранением» для всей таблицы.',n,table.names.size);
          return;
        }
        report('Строка обработана.',n,table.names.size);
        await sleep(120);
      }
      await ready();
      report(job.save ? 'Таблица обработана.' : 'Все уже оценены. Ничего не сохранено.',table.names.size,table.names.size);
    } catch (error) {
      get('detail').textContent = error.message;
      get('status').textContent += ' · Стоп';
      get('counts').textContent = 'Сохранено ' + job.saved + ' · Уже оценено ' + job.skipped;
    } finally {
      controls(false);
    }
  }
  function start(save) {
    if (running) return;
    if (!current()) {
      get('detail').textContent = 'Откройте таблицу в разделе «Мои журналы».';
      return;
    }
    if (save && !confirm('Сохранить «Почти всегда» по каждому вопросу для всех ещё не оценённых учеников открытой таблицы? Оценка распространяется на все ваши предметы.')) return;
    run(save);
  }
  get('start').onclick = () => start(true);
  get('preview').onclick = () => start(false);
})();
