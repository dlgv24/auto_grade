// ==UserScript==
// @name         МЭШ · Учебные умения
// @namespace    auto-grade.mesh
// @version      1.5.0
// @description  Оценка учебных умений в открытом журнале.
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
    button,select {font:inherit;border:0;border-radius:9px;color:inherit;background:#edf3fa;padding:8px}
    button {cursor:pointer;font-weight:600} button:hover{filter:brightness(.94)}
    progress {width:100%;margin:5px 0 10px;accent-color:#036cbd}
    nav{flex-wrap:wrap} #start{width:100%} #start{background:#036cbd;color:white}
    label{display:block;margin:10px 0 4px;font-weight:600}
    select{width:100%;min-width:0} #refresh{font-size:13px}
    #timer{font-variant-numeric:tabular-nums}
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
  add(header,'strong','Учебные умения');
  add(header,'button','Свернуть',{id:'toggle'});
  const panel = add(ui,'section');
  add(panel,'small','Текущая таблица · версия 1.5.0');
  add(panel,'small','Ответ на все вопросы — «Почти всегда». Уже оценённые пропускаются.');
  add(panel,'label','Начать с ученика',{htmlFor:'student'});
  const picker = add(panel,'select','',{id:'student'});
  const refresh = add(panel,'button','Обновить список',{id:'refresh'});
  const nav = add(panel,'nav');
  nav.style.marginTop = '12px';
  add(nav,'button','Запустить с сохранением',{id:'start'});
  add(nav,'button','Пауза',{id:'pause',hidden:true});
  add(nav,'button','Стоп',{id:'stop',hidden:true});
  add(panel,'div','Готово к запуску',{id:'status',role:'status'});
  add(panel,'progress','',{id:'progress',value:0,max:1});
  add(panel,'div','',{id:'counts'});
  add(panel,'small','Будут обработаны строки от выбранного ученика до конца таблицы.',{id:'detail'});
  add(panel,'small','',{id:'timer'});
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
    GM_registerMenuCommand('Открыть панель «Учебные умения»', showPanel);
  window.addEventListener('keydown', event => {
    if (event.altKey && event.shiftKey && event.code === 'KeyU') showPanel();
  }, true);

  // The teacher portal can switch journals without reloading the document.
  let previousPath = location.pathname;
  function resetPicker() {
    picker.replaceChildren();
    add(picker,'option','С первого ученика',{value:'1'});
    get('status').textContent = 'Готово к запуску';
    get('progress').value = 0;
    get('counts').textContent = '';
    get('detail').textContent = 'Если ученика нет в списке, нажмите «Обновить список».';
  }
  function showNames(names, selected = 1) {
    picker.replaceChildren();
    for (const [n,name] of [...names].sort(([a],[b]) => a-b)) {
      const option = add(picker,'option',n + '. ' + name,{value:String(n)});
      option.dataset.name = name;
    }
    picker.value = String(selected);
  }
  function syncJournal() {
    if (!host.isConnected && document.body) document.body.append(host);
    if (running) return;
    if (location.pathname !== previousPath) {
      previousPath = location.pathname;
      resetPicker();
      if (current()) showPanel();
    }
    if (!current() || picker.options[0]?.dataset.name) return;
    // Do not move the teacher's scroll position just to populate the menu.
    try {
      const visible = rows();
      if (visible.has(1)) showNames([...visible].map(([n,item]) => [n,item.name]));
    } catch (error) {
      get('detail').textContent = error.message;
    }
  }
  resetPicker();
  setInterval(syncJournal, 750);

  function controls(active) {
    running = active;
    paused = stopped = false;
    get('start').hidden = refresh.hidden = picker.disabled = active;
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
    while (paused && !stopped) { check(); await sleep(100); }
    check();
  }
  async function waitFor(read, error, timeout = 15000) {
    let elapsed = 0;
    try {
      while (elapsed < timeout) {
        await ready();
        const tick = performance.now();
        const value = read();
        if (value) return value;
        if (elapsed >= 1000)
          get('timer').textContent = 'Ожидание ' + Math.floor(elapsed/1000) + ' из ' + Math.ceil(timeout/1000) + ' с';
        await sleep(100);
        elapsed += performance.now() - tick;
      }
      check();
      fail(typeof error === 'function' ? error() : error);
    } finally {
      get('timer').textContent = '';
    }
  }
  function report(message, row = 0, total = 0) {
    get('status').textContent = row ? 'Строка ' + row + ' из ' + total : 'Текущая таблица';
    get('detail').textContent = message;
    get('progress').max = total ? total - job.first + 1 : 1;
    get('progress').value = job.saved + job.skipped;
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
    const originalTop = area.scrollTop;
    const names = new Map(), offsets = new Map();
    area.scrollTop = 0;
    for (let step = 0; step < 200; step++) {
      await sleep(250);
      await ready();
      if (!area.isConnected) fail('Таблица обновилась. Нажмите «Обновить список».');
      for (const [n, {name}] of rows()) {
        if (!offsets.has(n)) offsets.set(n,area.scrollTop);
        if (names.has(n) && names.get(n) !== name) fail('Список изменился во время чтения.');
        names.set(n,name);
      }
      if (area.scrollTop + area.clientHeight >= area.scrollHeight - 2) break;
      area.scrollTop += Math.max(1, Math.floor(area.clientHeight * .7));
      if (step === 199) fail('Не удалось дойти до конца таблицы.');
    }
    if (!names.size || !names.has(1) || Math.max(...names.keys()) !== names.size)
      fail('В нумерации учеников есть пропуски.');
    area.scrollTop = originalTop;
    await sleep(200);
    return {names,offsets};
  }

  // Virtualized tables can replace both rows and their scrolling container.
  function rowAt(table,n) {
    const visible = rows();
    const item = visible.get(n);
    if (item) {
      if (item.name !== table.names.get(n)) fail('Порядок учеников изменился. Обновите список.');
      return item.el;
    }
    const first = visible.values().next().value;
    if (!first) return;
    const area = scrollArea(first.el);
    const target = table.offsets.get(n);
    if (Math.abs(area.scrollTop - target) > 2) area.scrollTop = target;
    else if (n < Math.min(...visible.keys())) area.scrollTop -= Math.floor(area.clientHeight / 2);
    else if (n > Math.max(...visible.keys())) area.scrollTop += Math.floor(area.clientHeight / 2);
  }

  async function openProfile(table,n) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      get('detail').textContent = 'Открываю карточку. Попытка ' + attempt + ' из 3.';
      const el = await waitFor(() => rowAt(table,n), 'Не найдена строка ' + n + '. Обновите список.',5000);
      el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
      await sleep(150);
      // Re-read the row after scrolling instead of clicking a detached element.
      const fresh = await waitFor(() => rowAt(table,n), 'После прокрутки пропала строка ' + n + '.',4000);
      if (survey()) fail('Закройте открытую анкету.');
      if (profile()) {
        if (attempt === 1) fail('Перед нажатием открылась другая карточка. Закройте её и повторите запуск.');
        return;
      }
      fresh.click();
      const until = performance.now() + 2500;
      do {
        await ready();
        if (profile()) return;
        await sleep(100);
      } while (performance.now() < until);
      if (profile()) return;
    }
    fail('Карточка не открылась за три попытки. Проверьте таблицу и продолжите с выбранного ученика.');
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
    let problem = 'Обновляется кнопка «Сохранить».';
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
        problem = 'Выбраны все ответы, но не активна кнопка «Сохранить».';
      } else {
        if (!readySince) readySince = performance.now();
        get('detail').textContent = 'Все ответы выбраны. Проверяю готовность кнопки…';
        return performance.now() - readySince >= 250 && btn;
      }
      readySince = 0;
      get('detail').textContent = problem + ' Жду обновления…';
    }, () => problem + ' Анкета не отправлена.');
    check();
    if (!enabled(save) || !form.contains(save)) fail('Кнопка сохранения изменилась.');
    save.click();
    get('detail').textContent = 'Нажал «Сохранить». Жду подтверждения…';
    await sleep(250);
    const close = await waitFor(() => {
      if (!shown(form) || !text(form).includes(success)) return;
      const btn = button(form,'Закрыть','Отмена');
      return enabled(btn) && btn;
    }, 'Нет подтверждения сохранения. Проверьте результат вручную, повторной отправки не будет.', 20000);
    job.saved++;
    close.click();
    await waitFor(() => !survey(), 'Не удалось закрыть результаты.');
    await closeProfile();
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
        return pending('Загружается статус оценки.');
      if (label === startText && !enabled(btn)) return pending('Кнопка оценки неактивна.');
      if (lastAction !== label) {
        lastAction = label;
        stableSince = performance.now();
        reason = 'Статус оценки продолжает меняться.';
        get('detail').textContent = 'Проверяю действие «' + label + '»…';
      }
      if (performance.now() - stableSince >= 400) return btn;
    }, () => reason + ' Проверьте карточку.');
  }

  async function processRow(table, n) {
    if (profile() || survey()) fail('Закройте предыдущую карточку или анкету.');
    await openProfile(table,n);
    const currentBtn = await waitForAssessment();
    check();
    if (text(currentBtn) === repeatText) {
      get('detail').textContent = 'Ученик уже оценён. Закрываю карточку…';
      await closeProfile();
      job.skipped++;
      return;
    }
    if (text(currentBtn) !== startText || !enabled(currentBtn) || !profile()?.contains(currentBtn))
      fail('Карточка закрылась или кнопка стала недоступна.');
    get('detail').textContent = 'Нажимаю «Оценить учебные умения» и жду вопросы…';
    currentBtn.click();
    return fill();
  }

  async function run(refreshOnly = false) {
    if (running) return;
    syncJournal();
    if (!current()) {
      get('detail').textContent = 'Откройте таблицу в разделе «Мои журналы».';
      return;
    }
    const first = Number(picker.value);
    const expected = picker.selectedOptions[0]?.dataset.name;
    job = {path:location.pathname,first,saved:0,skipped:0};
    controls(true);
    showPanel();
    try {
      report('Читаю список учеников…');
      if (profile() || survey()) fail('Закройте открытую карточку или анкету перед запуском.');
      const table = await roster();
      await ready();
      const names = table.names;
      const changed = !names.has(first) || (expected && names.get(first) !== expected);
      showNames(names,changed ? 1 : first);
      if (changed) fail('Список изменился. Выберите начального ученика заново.');
      if (refreshOnly) {
        report('Список обновлён. Учеников в таблице — ' + names.size + '.');
        return;
      }
      if (!confirm('Начать со строки ' + first + ' (' + names.get(first) + ') и обработать до строки ' + names.size +
          ' включительно? Сохранится ответ «Почти всегда» по каждому вопросу для всех ещё не оценённых учеников. Оценка распространяется на все ваши предметы.')) {
        report('Запуск отменён. Ничего не сохранено.');
        return;
      }
      for (let n = first; n <= names.size; n++) {
        picker.value = String(n);
        await ready();
        report('Открываю карточку…',n,names.size);
        await processRow(table,n);
        report('Строка обработана.',n,names.size);
        await sleep(120);
      }
      report('Таблица обработана.',names.size,names.size);
      picker.value = '1';
    } catch (error) {
      get('detail').textContent = error.message;
      get('status').textContent += ' · Стоп';
      get('counts').textContent = 'Сохранено ' + job.saved + ' · Уже оценено ' + job.skipped;
    } finally {
      controls(false);
      syncJournal();
      if (job.path !== location.pathname)
        get('detail').textContent = 'Журнал изменился. Обработка остановлена.';
    }
  }
  get('start').onclick = () => run();
  refresh.onclick = () => run(true);
  syncJournal();
})();
