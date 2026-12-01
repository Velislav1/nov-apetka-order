// Проверка на сървъра: две аптеки, роли, изолация на данните.
// Пуска се срещу работещ PocketBase:  node tests/backend.test.mjs http://127.0.0.1:8099 admin@test.local Admin123456
import { createHash } from 'node:crypto';

const [BASE = 'http://127.0.0.1:8099', SU_EMAIL, SU_PASS] = process.argv.slice(2);
let failed = 0, passed = 0;
const ok = (cond, label) => { if (cond) { passed++; console.log('  ✓', label); } else { failed++; console.log('  ✗', label); } };

async function call(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method, headers: { 'content-type': 'application/json', ...(token ? { authorization: token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null; try { data = await res.json(); } catch {}
  return { status: res.status, data };
}
const normName = n => String(n).trim().slice(0, 60).replace(/\s+/g, ' ');
const email = (slug, name) => 'u' + createHash('sha256').update(slug + '|' + normName(name).toLowerCase()).digest('hex').slice(0, 32) + '@apteka-zayavki.app';
// вградената защита пуска най-много 2 влизания за 3 секунди от един адрес
async function login(slug, name, password) {
  await new Promise(r => setTimeout(r, 3100));
  const r = await call('POST', '/api/collections/users/auth-with-password', { identity: email(slug, name), password });
  return r.data?.token;
}

const su = (await call('POST', '/api/collections/_superusers/auth-with-password', { identity: SU_EMAIL, password: SU_PASS })).data.token;
const mkPh = async (name, slug, code) => (await call('POST', '/api/collections/pharmacies/records', { name, slug, setup_code: code, active: true }, su)).data;
const phA = await mkPh('Аптека Здраве', 'zdrave', 'KOD-A-12345');
const phB = await mkPh('Аптека Липа', 'lipa', 'KOD-B-67890');
ok(phA?.id && phB?.id, 'доставчикът създава две аптеки');

console.log('Настройка и вход');
let r = await call('GET', '/api/apteka/status?a=zdrave');
ok(r.status === 200 && r.data.name === 'Аптека Здраве' && r.data.hasGlaven === false, 'статус: аптеката е нова');
ok(!('setup_code' in r.data), 'кодът за настройка не излиза навън');
r = await call('GET', '/api/collections/pharmacies/records');
ok(r.status !== 200 || (r.data.items || []).length === 0, 'списъкът с аптеки не се чете без вход');
r = await call('POST', '/api/apteka/setup', { a: 'zdrave', code: 'greshen', name: 'Иван', password: 'parola1' });
ok(r.status === 400 && /код/.test(r.data.message), 'грешен код за настройка се отказва');
r = await call('POST', '/api/apteka/setup', { a: 'zdrave', code: 'KOD-A-12345', name: 'Иван', password: 'parola1' });
ok(r.status === 200, 'собственикът на A създава Главен');
r = await call('POST', '/api/apteka/setup', { a: 'zdrave', code: 'KOD-A-12345', name: 'Хакер', password: 'parola1' });
ok(r.status === 400, 'втора настройка не е възможна');
await call('POST', '/api/apteka/setup', { a: 'lipa', code: 'KOD-B-67890', name: 'Мария', password: 'parola2' });

const gA = await login('zdrave', 'Иван', 'parola1');
const gB = await login('lipa', 'Мария', 'parola2');
ok(gA && gB, 'двамата главни влизат');
ok(!(await login('lipa', 'Иван', 'parola1')), 'Иван от A не може да влезе в B');
r = await call('GET', '/api/apteka/me', undefined, gA);
ok(r.data.role === 'glaven' && r.data.pharmacy.name === 'Аптека Здраве', '/me връща роля и аптека');

console.log('Потребители');
r = await call('POST', '/api/apteka/users/create', { name: 'Мария', password: 'slujitel1', role: 'sluzhitel' }, gA);
ok(r.status === 200, 'същото име „Мария“ може да съществува в друга аптека');
const sA = await login('zdrave', 'мария', 'slujitel1');
ok(!!sA, 'служителят влиза (името не зависи от главни/малки букви)');
r = await call('POST', '/api/apteka/users/create', { name: 'Мария', password: 'drugaparola' }, gA);
ok(r.status === 400 && /заето/.test(r.data.message), 'двойно име в една аптека се отказва');
r = await call('POST', '/api/apteka/users/create', { name: 'Петър', password: 'parola9' }, sA);
ok(r.status === 403, 'служител не може да създава потребители');
r = await call('GET', '/api/apteka/users', undefined, gB);
const usersB = r.data;
ok(Array.isArray(usersB) && usersB.length === 1 && usersB[0].name === 'Мария', 'Главният на B вижда само своите потребители');
r = await call('POST', '/api/apteka/users/role', { id: usersB[0].id, role: '' }, gA);
ok(r.status === 400, 'Главният на A не може да пипа потребител на B');
r = await call('POST', '/api/apteka/users/role', { id: usersB[0].id, role: 'sluzhitel' }, gB);
ok(r.status === 400 && /поне един Главен/.test(r.data.message), 'не може да остане без Главен');
r = await call('POST', '/api/collections/users/records', { email: 'x@x.bg', password: '12345678', passwordConfirm: '12345678', role: 'glaven', pharmacy: phB.id });
ok(r.status >= 400, 'регистрация отвън е забранена');

console.log('Заявки');
r = await call('POST', '/api/apteka/create_request', { p: { patient: 'Георги', medicine: 'Аспирин', phone: '0888', date: '2026-12-01' } }, sA);
ok(r.status === 200 && r.data.num === 1 && r.data.created_by === 'Мария', 'служител създава заявка №1');
await call('POST', '/api/apteka/create_request', { p: { patient: 'Елена', medicine: 'Парацетамол' } }, sA);
r = await call('POST', '/api/apteka/create_request', { p: { patient: 'Стоян', medicine: 'Ибупрофен' } }, gB);
ok(r.data.num === 1, 'аптека B има собствена номерация (№1)');
r = await call('POST', '/api/apteka/create_request', { p: { patient: '', medicine: 'X' } }, sA);
ok(r.status === 400 && /Попълнете/.test(r.data.message), 'празен пациент се отказва');
r = await call('POST', '/api/apteka/set_status', { p_id: 1, p: { status: 'ordered' } }, sA);
ok(r.status === 400 && /само поръчващият/.test(r.data.message), 'служител не сменя статус');
r = await call('POST', '/api/apteka/set_status', { p_id: 1, p: { comment: 'клиентът звъня' } }, sA);
ok(r.status === 200 && r.data.last_comment === 'клиентът звъня', 'служител добавя коментар');
r = await call('POST', '/api/apteka/set_status', { p_id: 1, p: { status: 'ordered', expected: '2026-12-03', comment: 'от Софарма' } }, gA);
ok(r.data.status === 'ordered' && r.data.expected === '2026-12-03' && r.data.last_comment === 'от Софарма · Очаква се на 03.12.2026', 'Главният поръчва с дата');
r = await call('POST', '/api/apteka/edit_request', { p_id: 1, p: { patient: 'Георги Петров', medicine: 'Аспирин', phone: '0888', date: '2026-12-01' } }, sA);
ok(r.status === 200 && r.data.patient === 'Георги Петров', 'редакция на заявка');
r = await call('POST', '/api/apteka/set_status', { p_id: 1, p: { comment: 'опит' } }, gB);
ok(r.status === 400 || r.data.patient !== 'Георги Петров', 'B не може да пипне заявка №1 на A (пипа своята №1)');

console.log('Изолация при четене');
r = await call('GET', '/api/collections/requests/records?perPage=200', undefined, sA);
ok(r.data.items.length === 2 && r.data.items.every(x => x.pharmacy === phA.id), 'A вижда само своите 2 заявки');
const recA = r.data.items.find(x => x.num === 1);
r = await call('GET', '/api/collections/requests/records?perPage=200', undefined, gB);
ok(r.data.items.length === 1 && r.data.items[0].patient === 'Стоян', 'B вижда само своята 1 заявка');
r = await call('GET', `/api/collections/requests/records/${recA.id}`, undefined, gB);
ok(r.status === 404, 'B не може да отвори заявка на A по id');
r = await call('GET', `/api/collections/history/records?filter=${encodeURIComponent(`request="${recA.id}"`)}`, undefined, gB);
ok(r.data.items.length === 0, 'B не вижда историята на A');
r = await call('GET', `/api/collections/history/records?filter=${encodeURIComponent(`request="${recA.id}"`)}&sort=at`, undefined, sA);
ok(r.data.items.length === 4, 'A вижда цялата история на заявка №1 (4 записа)');
r = await call('GET', '/api/collections/requests/records', undefined, undefined);
ok(r.data.items.length === 0, 'без вход – нищо');
r = await call('PATCH', `/api/collections/requests/records/${recA.id}`, { status: 'done' }, gA);
ok(r.status >= 400, 'директна промяна в таблицата е забранена дори за Главния');

console.log('Екстемпорални');
r = await call('POST', '/api/apteka/save_extempore', { p_id: null, p: { kind: 'magistral', patient: 'Анна', name: 'Салицилов спирт 2%', form: 'Разтвор', price: '4.50',
  ingredients: [{ substance: 'Acidum salicylicum', qty: '2', unit: 'g' }, { substance: '', qty: '1' }, { substance: 'Spiritus', qty: '100', unit: 'ad' }] } }, sA);
ok(r.status === 200 && r.data.num === 1 && r.data.ingredients.length === 2, 'нова рецепта №1, празните съставки отпадат');
r = await call('POST', '/api/apteka/set_extempore_status', { p_id: 1, p: { status: 'prepared', checked_by: 'Иван', batch: 'P1', expiry: '2026-12-15' } }, sA);
ok(r.data.status === 'prepared' && r.data.prepared_by === 'Мария' && r.data.prepared_at, 'приготвена');
r = await call('POST', '/api/apteka/set_extempore_status', { p_id: 1, p: { status: 'dispensed' } }, sA);
ok(r.data.status === 'dispensed' && r.data.dispensed_by === 'Мария', 'отпусната');
r = await call('GET', '/api/collections/extempore/records', undefined, gB);
ok(r.data.items.length === 0, 'B не вижда рецептите на A');

console.log('Пренасяне от архив');
const legacy = [{ id: 100, date: '2025-05-01', patient: 'Стар', medicine: 'Стар лек', status: 'done', created_at: '2025-05-01T08:00:00Z', updated_at: '2025-05-02T08:00:00Z',
  history: [{ status: 'new', comment: 'Заявката е създадена', by: '', at: '2025-05-01T08:00:00Z' }, { status: 'done', comment: 'взе я', by: 'Иван', at: '2025-05-02T08:00:00Z' }] }];
r = await call('POST', '/api/apteka/import_legacy', { p: legacy }, sA);
ok(r.status === 403, 'само Главният пренася');
r = await call('POST', '/api/apteka/import_legacy', { p: legacy }, gA);
ok(r.data === 1, 'пренесена 1 заявка');
r = await call('POST', '/api/apteka/import_legacy', { p: legacy }, gA);
ok(r.data === 0, 'повторно – пропуска вече пренесените');
r = await call('POST', '/api/apteka/create_request', { p: { patient: 'Нов', medicine: 'Нещо' } }, sA);
ok(r.data.num === 101, 'номерацията продължава след старите (№101)');

console.log('Роли и спиране на достъпа');
const usersA = (await call('GET', '/api/apteka/users', undefined, gA)).data;
const mariaA = usersA.find(u => u.name === 'Мария');
await call('POST', '/api/apteka/users/role', { id: mariaA.id, role: '' }, gA);
r = await call('GET', '/api/collections/requests/records', undefined, sA);
ok(r.data.items.length === 0, 'потребител без роля не вижда нищо');
r = await call('POST', '/api/apteka/create_request', { p: { patient: 'a', medicine: 'b' } }, sA);
ok(r.status === 403, 'потребител без роля не пише');
await call('POST', '/api/apteka/users/role', { id: mariaA.id, role: 'sluzhitel' }, gA);
r = await call('POST', '/api/apteka/users/password', { id: mariaA.id, password: 'novaparola' }, gA);
ok(r.status === 200 && !!(await login('zdrave', 'Мария', 'novaparola')), 'Главният сменя паролата на служител');
await call('PATCH', `/api/collections/pharmacies/records/${phA.id}`, { active: false }, su);
r = await call('GET', '/api/collections/requests/records', undefined, gA);
ok(r.data.items.length === 0, 'спряна аптека не вижда данните си');
r = await call('POST', '/api/apteka/create_request', { p: { patient: 'a', medicine: 'b' } }, gA);
ok(r.status === 403 && /спрян/.test(r.data.message), 'спряна аптека не пише');
r = await call('GET', '/api/collections/requests/records', undefined, gB);
ok(r.data.items.length === 1, 'другата аптека работи нормално');
await call('PATCH', `/api/collections/pharmacies/records/${phA.id}`, { active: true }, su);

console.log(`\n${passed} успешни, ${failed} неуспешни`);
process.exit(failed ? 1 : 0);
