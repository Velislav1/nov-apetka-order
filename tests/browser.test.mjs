// Проверка в браузър: настройка на две аптеки, служител, заявка на живо, екстемпорална рецепта.
// node tests/browser.test.mjs http://127.0.0.1:8099 admin@test.local Admin123456 <папка-за-снимки>
import { chromium } from 'playwright';

const [BASE, SU_EMAIL, SU_PASS, SHOTS = '.'] = process.argv.slice(2);
let failed = 0, passed = 0;
const ok = (c, l) => { if (c) { passed++; console.log('  ✓', l); } else { failed++; console.log('  ✗', l); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function api(method, path, body, token) {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: token } : {}) }, body: body && JSON.stringify(body) });
  return r.json();
}
const su = (await api('POST', '/api/collections/_superusers/auth-with-password', { identity: SU_EMAIL, password: SU_PASS })).token;
await api('POST', '/api/collections/pharmacies/records', { name: 'Аптека Здраве', slug: 'zdrave', setup_code: 'ZDRAVE-2026-XK4', active: true }, su);
await api('POST', '/api/collections/pharmacies/records', { name: 'Аптека Липа', slug: 'lipa', setup_code: 'LIPA-2026-QW91', active: true }, su);

const browser = await chromium.launch();
const errors = [];
async function page(name) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(`${name}: ${e.message}`));
  p.on('dialog', d => d.accept(d.type() === 'prompt' ? 'novaparola' : undefined));
  return p;
}
async function setup(p, slug, name, pass, code) {
  await p.goto(`${BASE}/?a=${slug}`);
  await p.waitForSelector('#loginDlg[open]');
  await p.fill('#loginName', name); await p.fill('#loginPass', pass);
  await p.fill('#loginPass2', pass); await p.fill('#setupCode', code);
  await p.click('#loginBtn');
  await p.waitForSelector('#role:not(:empty)', { timeout: 10000 });
}
async function login(p, slug, name, pass) {
  await p.goto(`${BASE}/?a=${slug}`);
  await p.waitForSelector('#loginDlg[open]');
  await p.fill('#loginName', name); await p.fill('#loginPass', pass);
  await p.click('#loginBtn');
  await p.waitForSelector('#role:not(:empty)', { timeout: 10000 });
}

console.log('Аптека A – първо пускане');
const gA = await page('главен A');
await gA.goto(`${BASE}/?a=zdrave`);
await gA.waitForSelector('#loginDlg[open]');
ok((await gA.textContent('#loginTitle')).includes('Аптека Здраве'), 'входът показва името на аптеката');
ok(await gA.isVisible('#setupCode'), 'пита за код за настройка (няма Главен)');
await gA.screenshot({ path: `${SHOTS}/01-parvo-puskane.png` });
await gA.fill('#loginName', 'Иван'); await gA.fill('#loginPass', 'parola1'); await gA.fill('#loginPass2', 'parola1'); await gA.fill('#setupCode', 'greshen');
await gA.click('#loginBtn');
await gA.waitForFunction(() => /код/.test(document.querySelector('#loginMsg').textContent));
ok(true, 'грешен код → съобщение');
await gA.fill('#setupCode', 'ZDRAVE-2026-XK4');
await gA.click('#loginBtn');
await gA.waitForSelector('#role:not(:empty)', { timeout: 10000 });
ok((await gA.textContent('#role')).includes('Поръчващ') && (await gA.textContent('#phName')).includes('Здраве'), 'Главният е вътре, името на аптеката горе');

console.log('Служител');
await gA.click('#usersBtn');
await gA.waitForSelector('#nuName');
await gA.fill('#nuName', 'Мария'); await gA.fill('#nuPass', 'slujitel1');
await gA.click('#nuAdd');
await gA.waitForFunction(() => /създаден/.test(document.querySelector('#uMsg')?.textContent || ''));
ok((await gA.locator('#dlgBody tr[data-u]').count()) === 2, 'Мария е създадена (2 потребителя)');
await gA.screenshot({ path: `${SHOTS}/02-potrebiteli.png` });
await gA.click('#uClose');

await sleep(3200);
const sA = await page('служител A');
await login(sA, 'zdrave', 'Мария', 'slujitel1');
ok((await sA.textContent('#role')).includes('Служител'), 'служителят влиза');
ok(await sA.isHidden('#tabs [data-v="board"]'), 'служителят не вижда таблото');

console.log('Заявка на живо');
await gA.click('#tabs [data-v="board"]');
await sA.fill('#newForm [name=patient]', 'Георги Петров');
await sA.fill('#newForm [name=medicine]', 'Аугментин 875 mg табл.');
await sA.fill('#newForm [name=qty]', '2 опак.');
await sA.fill('#newForm [name=phone]', '0888 123 456');
await sA.click('#newForm [type=submit]');
await sA.waitForFunction(() => /№1/.test(document.querySelector('#formMsg').textContent));
ok(true, 'служителят изпраща заявка №1');
await gA.waitForSelector('#vBoard .card[data-id="1"]', { timeout: 8000 });
ok((await gA.textContent('#toast')).includes('Нова заявка'), 'Главният я получава веднага (на живо) с известие');
await gA.click('#vBoard .card[data-id="1"] [data-act="next"]');
await gA.waitForSelector('#oOk');
await gA.fill('#oComment', 'от Софарма');
await gA.click('#oOk');
await gA.waitForFunction(() => document.querySelectorAll('#vBoard .col')[1].querySelector('.card[data-id="1"]'));
ok(true, 'Главният: „Поръчах“ → колона Поръчани');
await sA.click('#tabs [data-v="all"]');
await sA.waitForFunction(() => /Поръчана/.test(document.querySelector('#rows')?.textContent || ''), null, { timeout: 8000 });
ok(true, 'служителят вижда новия статус на живо');
await sA.click('#rows tr[data-id="1"]');
await sA.waitForSelector('.hist li');
ok((await sA.textContent('.hist')).includes('от Софарма · Очаква се на'), 'историята на заявката се зарежда');
await sA.screenshot({ path: `${SHOTS}/03-detaili-sluzhitel.png` });
await sA.click('#dClose');
await gA.screenshot({ path: `${SHOTS}/04-tablo-glaven.png` });

console.log('Екстемпорални');
await sA.click('#tabs [data-v="ex"]');
await sA.click('[data-xnew]');
await sA.fill('#xPatient', 'Анна Иванова'); await sA.fill('#xName', 'Салицилов спирт 2%');
await sA.selectOption('#xForm', 'Разтвор'); await sA.fill('#xPrice', '4.50');
await sA.fill('#xIngs .ing:nth-child(1) [data-k=substance]', 'Acidum salicylicum'); await sA.fill('#xIngs .ing:nth-child(1) [data-k=qty]', '2');
await sA.fill('#xIngs .ing:nth-child(2) [data-k=substance]', 'Spiritus aethylicus 70%'); await sA.fill('#xIngs .ing:nth-child(2) [data-k=qty]', '100');
ok((await sA.textContent('#dlgBody')).includes('(€, незад.)'), 'цената е в евро');
await sA.click('#xSave');
await sA.waitForSelector('#xNext');
ok((await sA.textContent('#dlgBody')).includes('4.50 €'), 'рецепта №1 е приета, цена 4.50 €');
await sA.click('#xNext'); await sA.waitForSelector('#pOk'); await sA.click('#pOk');
await sA.waitForFunction(() => /Приготвена/.test(document.querySelector('#vEx').textContent));
ok(true, 'рецептата е приготвена');
await sA.screenshot({ path: `${SHOTS}/05-ekstemporalni.png` });

console.log('Аптека B – отделна');
await sleep(3200);
const gB = await page('главен B');
await setup(gB, 'lipa', 'Мария', 'parola2', 'LIPA-2026-QW91');
ok((await gB.textContent('#phName')).includes('Липа'), 'B е вътре със своето име');
await gB.click('#tabs [data-v="all"]');
await sleep(800);
ok((await gB.locator('#rows tr').count()) === 0, 'B не вижда заявките на A');
await gB.fill('#newForm [name=patient]', 'Стоян'); await gB.fill('#newForm [name=medicine]', 'Ибупрофен');
await gB.click('#newForm [type=submit]');
await gB.waitForFunction(() => /№1/.test(document.querySelector('#formMsg').textContent));
ok(true, 'B има собствена заявка №1');
await sleep(1500);
await gA.click('#tabs [data-v="all"]');
await sleep(500);
ok((await gA.locator('#rows tr').count()) === 1 && !(await gA.textContent('#rows')).includes('Стоян'), 'A не получава заявката на B');
await gB.screenshot({ path: `${SHOTS}/06-apteka-b.png` });

console.log('Вход без линк / спряна аптека');
const fresh = await page('нов компютър');
await fresh.goto(BASE + '/');
await fresh.waitForSelector('#loginDlg[open]');
ok(await fresh.isVisible('#slugBox'), 'без линк пита за код на аптеката');
await sleep(3200);
await fresh.fill('#loginSlug', 'lipa'); await fresh.dispatchEvent('#loginSlug', 'change');
await fresh.waitForFunction(() => /Липа/.test(document.querySelector('#loginTitle').textContent));
await fresh.fill('#loginName', 'мария'); await fresh.fill('#loginPass', 'parola2');
await fresh.click('#loginBtn');
await fresh.waitForSelector('#role:not(:empty)', { timeout: 10000 });
ok((await fresh.textContent('#phName')).includes('Липа'), 'влиза с код + име + парола');
const phA = (await api('GET', '/api/collections/pharmacies/records?filter=' + encodeURIComponent('slug="zdrave"'), null, su)).items[0];
await api('PATCH', `/api/collections/pharmacies/records/${phA.id}`, { active: false }, su);
await sA.reload();
await sA.waitForSelector('#stopDlg[open]', { timeout: 10000 });
ok((await sA.textContent('#stopText')).includes('спрян'), 'спряна аптека → „Няма достъп“');
await sA.screenshot({ path: `${SHOTS}/07-spriana.png` });
await api('PATCH', `/api/collections/pharmacies/records/${phA.id}`, { active: true }, su);
await sA.click('#stopAgain');
await sA.waitForSelector('#role:not(:empty)', { timeout: 10000 });
ok(true, 'след пускане отново – работи');

// Телефон
const mob = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const m = await mob.newPage();
m.on('pageerror', e => errors.push('телефон: ' + e.message));
await sleep(3200);
await login(m, 'zdrave', 'Иван', 'parola1');
await m.screenshot({ path: `${SHOTS}/08-telefon.png`, fullPage: false });
const overflow = await m.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
ok(!overflow, 'на телефон няма хоризонтално превъртане');

ok(errors.length === 0, 'няма JavaScript грешки' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(`\n${passed} успешни, ${failed} неуспешни`);
process.exit(failed ? 1 : 0);
