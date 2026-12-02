// Пълни празна база с „Демо аптека“ – потребители, заявки и рецепти за показване на клиенти.
// node demo/seed-demo.mjs http://127.0.0.1:8090 <superuser-email> <superuser-парола>
import { createHash } from 'node:crypto';

const [BASE, SU_EMAIL, SU_PASS] = process.argv.slice(2);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function call(method, path, body, token) {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: token } : {}) }, body: body && JSON.stringify(body) });
  const d = await r.json().catch(() => null);
  if (r.status >= 400) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(d)}`);
  return d;
}
const email = (slug, name) => 'u' + createHash('sha256').update(slug + '|' + name.trim().toLowerCase()).digest('hex').slice(0, 32) + '@apteka-zayavki.app';
async function login(name, pass) { await sleep(3200); return (await call('POST', '/api/collections/users/auth-with-password', { identity: email('demo', name), password: pass })).token; }
const day = (d) => { const t = new Date(Date.now() + d * 864e5); return t.toISOString().slice(0, 10); };

const su = (await call('POST', '/api/collections/_superusers/auth-with-password', { identity: SU_EMAIL, password: SU_PASS })).token;
const ph = await call('POST', '/api/collections/pharmacies/records', { name: 'Демо аптека', slug: 'demo', setup_code: 'DEMO-NASTROIKA-2026', active: true, note: 'Само за показване' }, su);
await call('POST', '/api/apteka/setup', { a: 'demo', code: 'DEMO-NASTROIKA-2026', name: 'Иван', password: 'demo123' });
const glaven = await login('Иван', 'demo123');
await call('POST', '/api/apteka/users/create', { name: 'Елена', password: 'demo123', role: 'pomoshtnik' }, glaven);
await call('POST', '/api/apteka/users/create', { name: 'Мария', password: 'demo123', role: 'sluzhitel' }, glaven);
const maria = await login('Мария', 'demo123');

// [дни назад, пациент, телефон, лекарство, количество, бележка, статус, очаква се (дни напред), коментар, НЗОК]
const R = [
  [-9, 'Николай Георгиев', '0887 112 233', 'Омепразол 20 mg капс. x 28', '2 опак.', '', 'done', null, 'Взе ги'],
  [-8, 'Веселина Тодорова', '0898 445 566', 'Диклак гел 5% 100 g', '1', '', 'done', null, 'Взе го'],
  [-7, 'Петър Христов', '0878 223 344', 'Аторис 20 mg табл. x 30', '3 опак.', 'По рецепта', 'done', null, 'Взе ги', { nzok_code: 'MZ123', nzok_name: 'Atorvastatin', nzok_qty: '3' }],
  [-6, 'Радка Петкова', '0888 667 788', 'Беродуал Н инхалатор', '1', '', 'unavailable', null, 'Няма го при нито един дистрибутор – предложихме заместител'],
  [-5, 'Иванка Стоянова', '0897 556 677', 'Синтром 4 mg табл. x 20', '2 опак.', 'Да ѝ се звънне', 'arrived', null, 'Пристигна – звъннахме ѝ'],
  [-4, 'Христо Ангелов', '0889 990 011', 'Фрагмин 5000 IU инж. x 10', '1 опак.', '', 'arrived', null, 'Пристигна'],
  [-3, 'Мария Димитрова', '0886 334 455', 'Ксарелто 20 mg табл. x 28', '1 опак.', 'НЗОК', 'ordered', 1, 'От Софарма', { nzok_code: 'XR020', nzok_name: 'Rivaroxaban', nzok_qty: '28' }],
  [-2, 'Тодор Илиев', '0885 778 899', 'Еутирокс 50 mcg табл. x 100', '1 опак.', '', 'ordered', 2, 'От Фьоникс'],
  [-2, 'Елена Николова', '0899 101 202', 'Лирика 75 mg капс. x 56', '1 опак.', '', 'ordered', 3, ''],
  [-1, 'Стоян Иванов', '0876 303 404', 'Конкор 5 mg табл. x 30', '2 опак.', '', 'new', null, ''],
  [0, 'Анна Колева', '0884 505 606', 'Нурофен за деца сироп 100 ml', '1', 'Ягода', 'new', null, ''],
  [0, 'Георги Петров', '0888 123 456', 'Аугментин 875/125 mg табл. x 14', '1 опак.', 'Спешно – днес', 'new', null, ''],
];
for (const [ago, patient, phone, medicine, qty, note, status, exp, comment, nzok] of R) {
  const r = await call('POST', '/api/apteka/create_request', { p: { patient, phone, medicine, qty, note, date: day(ago), ...(nzok || {}) } }, maria);
  if (status !== 'new') {
    if (['ordered', 'arrived', 'done', 'unavailable'].includes(status) && status !== 'unavailable') {
      await call('POST', '/api/apteka/set_status', { p_id: r.num, p: { status: 'ordered', comment: status === 'ordered' ? comment : 'Поръчано', ...(status === 'ordered' && exp !== null ? { expected: day(exp) } : {}) } }, glaven);
    }
    if (status === 'arrived' || status === 'done') await call('POST', '/api/apteka/set_status', { p_id: r.num, p: { status: 'arrived', comment: status === 'arrived' ? comment : 'Пристигна' } }, glaven);
    if (status === 'done') await call('POST', '/api/apteka/set_status', { p_id: r.num, p: { status: 'done', comment } }, glaven);
    if (status === 'unavailable') await call('POST', '/api/apteka/set_status', { p_id: r.num, p: { status: 'unavailable', comment } }, glaven);
  }
  if (ago === 0 && patient === 'Анна Колева') await call('POST', '/api/apteka/set_status', { p_id: r.num, p: { comment: 'Майката ще мине след 17:00' } }, maria);
  // датите – назад във времето, за да изглежда като истинска аптека
  const iso = new Date(Date.now() + ago * 864e5 - 3 * 3600e3).toISOString().replace('T', ' ');
  await call('PATCH', `/api/collections/requests/records/${r.id}`, { created_at: iso }, su);
}

// Екстемпорални рецепти
const X = [
  { p: { kind: 'magistral', patient: 'Даниела Маринова', doctor: 'д-р Петров', doctor_uin: '1234567890', rx_number: '000145', name: 'Салицилов спирт 2%', form: 'Разтвор', total_qty: '100 ml', signa: 'Външно, 2 пъти дневно', price: '4.80',
    ingredients: [{ substance: 'Acidum salicylicum', qty: '2', unit: 'g' }, { substance: 'Spiritus aethylicus 70%', qty: 'ad 100', unit: 'ml' }] }, next: ['prepared'] },
  { p: { kind: 'magistral', patient: 'Калина Георгиева (дете, 4 г.)', doctor: 'д-р Иванова', doctor_uin: '0987654321', rx_number: '000146', name: 'Цинкова паста', form: 'Паста', total_qty: '50 g', signa: 'Тънко върху засегнатата кожа', price: '6.20',
    ingredients: [{ substance: 'Zinci oxidum', qty: '12.5', unit: 'g' }, { substance: 'Talcum', qty: '12.5', unit: 'g' }, { substance: 'Vaselinum album', qty: 'ad 50', unit: 'g' }] }, next: ['prepared', 'dispensed'] },
  { p: { kind: 'pharmacopoeial', patient: 'Пенка Ангелова', name: 'Борен спирт 3%', form: 'Разтвор', total_qty: '50 ml', signa: 'Капки за уши по 3 капки', price: '3.50',
    ingredients: [{ substance: 'Acidum boricum', qty: '1.5', unit: 'g' }, { substance: 'Spiritus aethylicus 70%', qty: 'ad 50', unit: 'ml' }] }, next: [] },
  { p: { kind: 'magistral', patient: 'Илия Костов', doctor: 'д-р Стоянова', doctor_uin: '1122334455', rx_number: '000147', name: 'Ментолов спирт 1%', form: 'Разтвор', total_qty: '100 ml', signa: 'Външно при сърбеж', price: '4.10',
    ingredients: [{ substance: 'Mentholum', qty: '1', unit: 'g' }, { substance: 'Spiritus aethylicus 70%', qty: 'ad 100', unit: 'ml' }] }, next: [] },
];
for (const x of X) {
  const r = await call('POST', '/api/apteka/save_extempore', { p_id: null, p: { ...x.p, date: day(0), due: day(1) } }, maria);
  for (const st of x.next) {
    await call('POST', '/api/apteka/set_extempore_status', { p_id: r.num, p: st === 'prepared' ? { status: 'prepared', checked_by: 'Иван', batch: 'М' + r.num, expiry: day(30) } : { status: st } }, maria);
  }
}
console.log('Демо аптеката е готова:', ph.id);
