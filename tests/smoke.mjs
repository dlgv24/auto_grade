// npm install --no-save playwright @sparticuz/chromium
// node tests/smoke.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';
import headless from '@sparticuz/chromium';

const code = readFileSync(new URL('../auto-grade.user.js', import.meta.url),'utf8');
const browser = await chromium.launch({executablePath: await headless.executablePath(),args: headless.args});
const base = 'https://school.mos.ru/teacher/study-process/journal/my/';
const html = `<!doctype html><meta charset="utf-8"><div id="root"></div><script>
const log = event => sessionStorage.events = (sessionStorage.events || '') + event;
for (let i=1;i<=2;i++) {
  const name = i === 1 ? 'Иванов И.' : 'Петров П.';
  const row = document.createElement('div');
  row.innerHTML = '<span>'+i+'</span><span title="'+name+'">'+name+'</span>';
  root.append(row);
  row.lastChild.onclick = () => {
    log('open'+i);
    const card = document.createElement('div');
    card.innerHTML = '<header>Информация об учащемся<button>×</button></header><main>Подробнее</main><button disabled>Оценить учебные умения</button>';
    document.body.append(card);
    card.querySelector('button').onclick = () => {log('cross');card.remove()};
    // Simulate stale survey status and a replaced button with identical text.
    const action = card.lastChild;
    const startText = 'Оценить учебные умения';
    const repeatText = 'Повторно оценить учебные умения';
    action.disabled = false;
    action.textContent = i === 1 ? startText : repeatText;
    action.onclick = () => log('stale');
    setTimeout(()=>{
      action.textContent = i === 1 ? repeatText : startText;
      action.disabled = i === 2;
    },220);
    setTimeout(()=>{
      const replacement = document.createElement('button');
      replacement.innerHTML = '<div>' + action.textContent + '</div>';
      replacement.onclick = openSurvey;
      action.replaceWith(replacement);
      setTimeout(()=>{
        const copy = replacement.cloneNode(true);
        copy.onclick = openSurvey;
        replacement.replaceWith(copy);
      },240);
    },350);
    function openSurvey() {
      log('form'+i);
      card.remove();
      const form = document.createElement('div');
      form.className = 'EV0Rqri9tf0l6Sk5';
      form.innerHTML = '<h2>Оценка учебных умений</h2>' +
        '<div class="S61ibfzIeO8rp6R5">Вопрос<label><input type="radio">Редко</label><label><input type="radio">Почти всегда</label></div>'.repeat(3) +
        '<button>Отмена</button><button disabled>Сохранить</button>';
      document.body.append(form);
      form.onchange = () => {
        if (form.querySelectorAll(':checked').length!==3) return;
        const old = form.lastChild;
        old.disabled = false;
        const send = old.onclick;
        old.onclick = () => log('premature');
        setTimeout(() => {
          const btn = old.cloneNode(true);
          btn.onclick = send;
          old.replaceWith(btn);
        },220);
      };
      form.lastChild.onclick = () => {
        log('save');
        const time = Date.now();
        form.innerHTML = '<button>Повторно оценить</button><button>'+ (location.pathname.endsWith('2')?'Отмена':'Закрыть')+'</button>';
        if(!location.search)form.prepend('В личной карточке учащегося доступны результаты оценки учебных умений');
        form.lastChild.onclick = () => {log(Date.now()-time>=250?'close':'early');form.remove()};
      };
    };
  };
}
</script>`;
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let approve = false;
  page.on('dialog', d=>approve ? d.accept() : d.dismiss());
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:html}));
  await page.addInitScript({content:`
    window.GM_registerMenuCommand = (name,fn) => window.showMesh = fn;
    window.addEventListener('DOMContentLoaded',()=>{ ${code} });
  `});
  const events = () => page.evaluate(()=>sessionStorage.events);
  const detail = page.locator('#mesh-grade #detail');
  const start = () => page.locator('#mesh-grade #start').click();
  const preview = page.locator('#mesh-grade #preview');
  await page.goto('https://school.mos.ru/teacher/home');
  await page.evaluate(url => history.pushState({},'',url),base+'1');
  const toggle = page.locator('#mesh-grade #toggle');
  await preview.waitFor({state:'visible', timeout:3000});
  assert.equal(await page.locator('#mesh-grade textarea').count(),0);
  await toggle.click();
  await page.evaluate(()=>window.showMesh());
  assert.ok(await preview.isVisible());
  await toggle.click();
  await page.keyboard.press('Alt+Shift+u');
  assert.ok(await preview.isVisible());
  await page.evaluate(()=>document.getElementById('mesh-grade').remove());
  await preview.waitFor({state:'visible',timeout:3000});
  console.log('panel OK');
  await page.goto(base+'1');
  await start();
  assert.equal(await events(),undefined);
  approve = true;
  await preview.click();
  await detail.getByText(/Проверка завершена/).waitFor({timeout:10000});
  assert.equal(await events(),'open1crossopen2form2');
  assert.equal(await page.locator('label:has-text("Почти всегда") input:checked').count(),3);
  console.log('preview OK');
  await page.goto(base+'1');
  await page.evaluate(()=>sessionStorage.events='');
  await start();
  await detail.getByText(/Таблица обработана/).waitFor({timeout:15000});
  assert.equal(page.url(),base+'1');
  assert.equal(await events(),'open1crossopen2form2saveclose');
  assert.match(await page.locator('#mesh-grade #counts').innerText(),/Сохранено 1 · Уже оценено 1/);
  console.log('current table and replaced button OK');
  await page.goto(base+'3');
  await page.evaluate(()=>sessionStorage.events='');
  await start();
  await page.locator('header:has-text("Информация об учащемся")').waitFor();
  await page.locator('#mesh-grade #pause').click();
  await page.waitForTimeout(800);
  assert.equal(await events(),'open1');
  await page.locator('#mesh-grade #pause').click();
  await page.locator('h2').waitFor();
  await page.locator('#mesh-grade #stop').click();
  await detail.getByText(/Остановлено/).waitFor();
  assert.equal(await events(),'open1crossopen2form2');
  console.log('pause, resume and stop OK');
  await page.goto(base+'2');
  await page.evaluate(()=>sessionStorage.events='');
  await start();
  await page.locator('header:has-text("Информация об учащемся")').waitFor();
  await page.evaluate(url => history.pushState({},'',url),base+'3');
  await detail.getByText(/Журнал изменился/).waitFor({timeout:3000});
  assert.equal(await events(),'open1');
  console.log('manual journal change OK');
  await page.goto(base+'3?timeout');
  await page.evaluate(()=>sessionStorage.events='');
  await start();
  await detail.getByText(/Нет подтверждения/).waitFor({timeout:30000});
  assert.equal(await events(),'open1crossopen2form2save');
  assert.deepEqual(errors,[]);
  console.log('unconfirmed save OK');
} finally { await browser.close(); }
