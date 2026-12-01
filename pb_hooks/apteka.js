/// <reference path="../pb_data/types.d.ts" />
// Цялата логика на програмата. Пренесено от supabase/schema.sql на старата версия,
// но за МНОГО аптеки: всичко се търси и записва само в аптеката на влезлия потребител.
// Зарежда се с require() от routes.pb.js.

const ROLES = ["glaven", "pomoshtnik", "sluzhitel"];
const REQ_STATUSES = ["new", "ordered", "arrived", "done", "unavailable"];
const EX_STATUSES = ["new", "prepared", "dispensed", "cancelled"];

// ---------- Помощни ----------
function clean(v, max) {
  if (v === null || v === undefined) return "";
  return String(v).trim().slice(0, max);
}
function isDate(v) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
}
function bgDate(v) {
  return isDate(v) ? v.slice(8, 10) + "." + v.slice(5, 7) + "." + v.slice(0, 4) : String(v || "");
}
// Днешната дата в България (лятното часово време: последната неделя на март – последната на октомври, 01:00 UTC).
function today() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const lastSunday = (m) => { const d = new Date(Date.UTC(y, m + 1, 0, 1)); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d; };
  const summer = now >= lastSunday(2) && now < lastSunday(9);
  const local = new Date(now.getTime() + (summer ? 3 : 2) * 3600000);
  return local.toISOString().slice(0, 10);
}
function bad(msg) { throw new BadRequestError(msg); }
function normName(name) { return clean(name, 60).replace(/\s+/g, " "); }
// Скрит „имейл“ за входа: аптека + име. Потребителят вижда само името.
// Същото се смята и в браузъра (app.js → loginEmail).
function loginEmail(slug, name) {
  return "u" + $security.sha256(slug + "|" + normName(name).toLowerCase()).slice(0, 32) + "@apteka-zayavki.app";
}
function body(e) {
  const b = e.requestInfo().body;
  return b && typeof b === "object" ? b : {};
}

// Кой е влязъл: потребител + аптека. needRole = трябва да има роля (одобрен).
function who(e, needRole) {
  const auth = e.auth;
  if (!auth || auth.collection().name !== "users") throw new UnauthorizedError("Влезте отново.");
  const ph = $app.findRecordById("pharmacies", auth.getString("pharmacy"));
  if (!ph.getBool("active")) throw new ForbiddenError("Достъпът на аптеката е спрян. Свържете се с доставчика на програмата.");
  const role = auth.getString("role");
  if (needRole && !role) throw new ForbiddenError("Нямате достъп.");
  return { auth, ph, role, name: auth.getString("name"), phId: ph.id };
}
function requireGlaven(w) {
  if (w.role !== "glaven") throw new ForbiddenError("Само главният управлява потребителите.");
}

function findByNum(app, coll, phId, num, notFound) {
  const n = parseInt(num, 10);
  if (!n) bad(notFound);
  try {
    return app.findFirstRecordByFilter(coll, "pharmacy = {:p} && num = {:n}", { p: phId, n });
  } catch (_) { bad(notFound); }
}
function nextNum(app, phId, field, coll) {
  const ph = app.findRecordById("pharmacies", phId);
  let n = ph.getInt(field);
  if (n < 1) n = 1;
  // ако е имало пренасяне със стари номера – продължаваме след най-големия
  const rows = app.findRecordsByFilter(coll, "pharmacy = {:p}", "-num", 1, 0, { p: phId });
  if (rows.length && rows[0].getInt("num") >= n) n = rows[0].getInt("num") + 1;
  ph.set(field, n + 1);
  app.save(ph);
  return n;
}
function addHistory(app, coll, relField, rec, status, comment, by, at) {
  const h = new Record(app.findCollectionByNameOrId(coll));
  h.set("pharmacy", rec.getString("pharmacy"));
  h.set(relField, rec.id);
  h.set("status", status);
  h.set("comment", clean(comment, 1200));
  h.set("by", by || "");
  h.set("at", at || new DateTime());
  app.save(h);
}

// ---------- Аптека и вход ----------
function status(e) {
  const slug = clean(e.request.url.query().get("a"), 40).toLowerCase();
  let ph;
  try { ph = $app.findFirstRecordByFilter("pharmacies", "slug = {:s}", { s: slug }); }
  catch (_) { throw new NotFoundError("Няма аптека с този код. Проверете линка."); }
  let hasGlaven = false;
  try { $app.findFirstRecordByFilter("users", 'pharmacy = {:p} && role = "glaven"', { p: ph.id }); hasGlaven = true; } catch (_) {}
  return e.json(200, { name: ph.getString("name"), slug: ph.getString("slug"), active: ph.getBool("active"), hasGlaven });
}

// Първо пускане в нова аптека: собственикът създава акаунта на Главния с кода за настройка.
function setup(e) {
  const b = body(e);
  const slug = clean(b.a, 40).toLowerCase();
  const name = normName(b.name);
  const password = String(b.password || "");
  let ph;
  try { ph = $app.findFirstRecordByFilter("pharmacies", "slug = {:s}", { s: slug }); } catch (_) { bad("Няма аптека с този код."); }
  if (!ph.getBool("active")) bad("Достъпът на аптеката е спрян.");
  const code = ph.getString("setup_code");
  if (code.length < 10 || clean(b.code, 60) !== code) bad("Грешен код за настройка.");
  let configured = false;
  try { $app.findFirstRecordByFilter("users", 'pharmacy = {:p} && role = "glaven"', { p: ph.id }); configured = true; } catch (_) {}
  if (configured) bad("Аптеката вече е настроена. Влезте с вашето име и парола.");
  createUserRecord($app, ph, name, password, "glaven");
  return e.json(200, { ok: true });
}

function createUserRecord(app, ph, name, password, role) {
  if (name.length < 2) bad("Въведете име.");
  if (password.length < 6) bad("Паролата трябва да е поне 6 знака.");
  if (role && ROLES.indexOf(role) < 0) bad("Невалидна роля.");
  const email = loginEmail(ph.getString("slug"), name);
  let taken = false;
  try { app.findAuthRecordByEmail("users", email); taken = true; } catch (_) {}
  if (taken) bad("Това име вече е заето – изберете друго.");
  const u = new Record(app.findCollectionByNameOrId("users"));
  u.setEmail(email);
  u.setPassword(password);
  u.set("verified", true);
  u.set("name", name);
  u.set("pharmacy", ph.id);
  u.set("role", role || "");
  app.save(u);
  return u;
}

function me(e) {
  const w = who(e, false);
  return e.json(200, {
    id: w.auth.id, name: w.name, role: w.role,
    pharmacy: { name: w.ph.getString("name"), slug: w.ph.getString("slug") },
  });
}

// ---------- Потребители (само Главният) ----------
function usersList(e) {
  const w = who(e, true); requireGlaven(w);
  const rows = $app.findRecordsByFilter("users", "pharmacy = {:p}", "created", 500, 0, { p: w.phId });
  return e.json(200, rows.map(u => ({ id: u.id, name: u.getString("name"), role: u.getString("role"), created: u.getString("created") })));
}
function sameUser(w, id) {
  let u;
  try { u = $app.findRecordById("users", clean(id, 30)); } catch (_) { bad("Няма такъв потребител."); }
  if (u.getString("pharmacy") !== w.phId) bad("Няма такъв потребител.");
  return u;
}
function glavenCount(phId) {
  return $app.findRecordsByFilter("users", 'pharmacy = {:p} && role = "glaven"', "", 100, 0, { p: phId }).length;
}
function usersCreate(e) {
  const w = who(e, true); requireGlaven(w);
  const b = body(e);
  const role = clean(b.role, 20) || "sluzhitel";
  const u = createUserRecord($app, w.ph, normName(b.name), String(b.password || ""), role);
  return e.json(200, { id: u.id, name: u.getString("name"), role: u.getString("role") });
}
function usersRole(e) {
  const w = who(e, true); requireGlaven(w);
  const b = body(e);
  const role = clean(b.role, 20);
  if (role && ROLES.indexOf(role) < 0) bad("Невалидна роля.");
  const u = sameUser(w, b.id);
  if (role !== "glaven" && u.getString("role") === "glaven" && glavenCount(w.phId) === 1) bad("Трябва да остане поне един Главен.");
  u.set("role", role);
  $app.save(u);
  return e.json(200, { ok: true });
}
function usersRemove(e) {
  const w = who(e, true); requireGlaven(w);
  const u = sameUser(w, body(e).id);
  if (u.id === w.auth.id) bad("Не можете да премахнете себе си.");
  if (u.getString("role") === "glaven" && glavenCount(w.phId) === 1) bad("Трябва да остане поне един Главен.");
  $app.delete(u);
  return e.json(200, { ok: true });
}
function usersPassword(e) {
  const w = who(e, true); requireGlaven(w);
  const b = body(e);
  const u = sameUser(w, b.id);
  const password = String(b.password || "");
  if (password.length < 6) bad("Паролата трябва да е поне 6 знака.");
  u.setPassword(password); // старите влизания на този потребител спират да важат
  $app.save(u);
  return e.json(200, { ok: true });
}

// ---------- Заявки ----------
function createRequest(e) {
  const w = who(e, true);
  const p = body(e).p || {};
  const patient = clean(p.patient, 120), medicine = clean(p.medicine, 300);
  if (!patient || !medicine) bad("Попълнете пациент и лекарство.");
  let rec;
  $app.runInTransaction((tx) => {
    rec = new Record(tx.findCollectionByNameOrId("requests"));
    rec.set("pharmacy", w.phId);
    rec.set("num", nextNum(tx, w.phId, "next_req", "requests"));
    rec.set("date", isDate(p.date) ? p.date : today());
    rec.set("patient", patient);
    rec.set("phone", clean(p.phone, 40));
    rec.set("medicine", medicine);
    rec.set("qty", clean(p.qty, 40));
    rec.set("note", clean(p.note, 500));
    rec.set("status", "new");
    rec.set("nzok_code", clean(p.nzok_code, 60));
    rec.set("nzok_name", clean(p.nzok_name, 200));
    rec.set("nzok_qty", clean(p.nzok_qty, 40));
    rec.set("nzok_note", clean(p.nzok_note, 500));
    rec.set("created_by", w.name);
    rec.set("updated_by", w.name);
    rec.set("created_at", new DateTime());
    rec.set("updated_at", new DateTime());
    tx.save(rec);
    addHistory(tx, "history", "request", rec, "new", "Заявката е създадена", "");
  });
  return e.json(200, rec);
}

// Статуса и датата на доставка ги сменя САМО главният. Коментар може всеки.
function setStatus(e) {
  const w = who(e, true);
  const b = body(e), p = b.p || {};
  let rec;
  $app.runInTransaction((tx) => {
    rec = findByNum(tx, "requests", w.phId, b.p_id, "Няма такава заявка.");
    const status = clean(p.status, 20) || rec.getString("status");
    if (REQ_STATUSES.indexOf(status) < 0) bad("Невалиден статус.");
    const oldExp = rec.getString("expected");
    const expected = !("expected" in p) ? oldExp : (isDate(p.expected) ? p.expected : "");
    let comment = clean(p.comment, 500);
    const changes = status !== rec.getString("status") || expected !== oldExp;
    if (!changes && !comment) bad("Няма промяна.");
    if (changes && w.role !== "glaven") bad("Статуса и датата ги сменя само поръчващият. Можете да добавите коментар.");
    if (expected !== oldExp) {
      const note = expected ? "Очаква се на " + bgDate(expected) : "Датата на доставка е премахната";
      comment = comment ? comment + " · " + note : note;
    }
    rec.set("status", status);
    rec.set("expected", expected);
    rec.set("updated_by", w.name);
    rec.set("updated_at", new DateTime());
    if (comment) rec.set("last_comment", comment);
    tx.save(rec);
    addHistory(tx, "history", "request", rec, status, comment, w.name);
  });
  return e.json(200, rec);
}

const EDIT_FIELDS = [
  ["patient", 120, "Пациент"], ["phone", 40, "Телефон"], ["medicine", 300, "Лекарство"], ["qty", 40, "Количество"],
  ["note", 500, "Бележка"], ["nzok_code", 60, "НЗОК код"], ["nzok_name", 200, "НЗОК МНН"],
  ["nzok_qty", 40, "НЗОК количество"], ["nzok_note", 500, "НЗОК бележка"],
];
function editRequest(e) {
  const w = who(e, true);
  const b = body(e), p = b.p || {};
  let rec;
  $app.runInTransaction((tx) => {
    rec = findByNum(tx, "requests", w.phId, b.p_id, "Няма такава заявка.");
    const ch = [];
    const newDate = isDate(p.date) ? p.date : rec.getString("date");
    if (newDate !== rec.getString("date")) ch.push("Дата: „" + bgDate(rec.getString("date")) + "“ → „" + bgDate(newDate) + "“");
    const vals = {};
    for (const [k, max, label] of EDIT_FIELDS) {
      vals[k] = clean(p[k], max);
      const old = rec.getString(k);
      if (old !== vals[k]) ch.push(label + ": „" + (old || "—") + "“ → „" + (vals[k] || "—") + "“");
    }
    if (!vals.patient || !vals.medicine) bad("Попълнете пациент и лекарство.");
    if (!ch.length) bad("Няма промяна.");
    rec.set("date", newDate);
    for (const k in vals) rec.set(k, vals[k]);
    rec.set("updated_by", w.name);
    rec.set("updated_at", new DateTime());
    tx.save(rec);
    addHistory(tx, "history", "request", rec, rec.getString("status"), "Редакция – " + ch.join("; "), w.name);
  });
  return e.json(200, rec);
}

// Пренасяне от архив (или от старата версия). Запазва номерата; вече съществуващите се пропускат.
function importLegacy(e) {
  const w = who(e, true);
  if (w.role !== "glaven") throw new ForbiddenError("Само главният може да пренася данни.");
  const list = body(e).p;
  if (!Array.isArray(list)) bad("Невалиден файл.");
  if (list.length > 500) bad("Твърде много наведнъж.");
  let added = 0;
  const dt = (v) => { try { return v ? new DateTime(String(v)) : new DateTime(); } catch (_) { return new DateTime(); } };
  $app.runInTransaction((tx) => {
    const coll = tx.findCollectionByNameOrId("requests");
    for (const x of list) {
      const num = parseInt(x && x.id, 10);
      if (!num || num < 1) continue;
      try { tx.findFirstRecordByFilter("requests", "pharmacy = {:p} && num = {:n}", { p: w.phId, n: num }); continue; } catch (_) {}
      const r = new Record(coll);
      r.set("pharmacy", w.phId);
      r.set("num", num);
      r.set("date", isDate(x.date) ? x.date : today());
      r.set("patient", clean(x.patient, 120) || "—");
      r.set("medicine", clean(x.medicine, 300) || "—");
      for (const k of ["phone", "qty", "note", "nzok_code", "nzok_name", "nzok_qty", "nzok_note", "created_by", "updated_by"]) {
        r.set(k, clean(x[k], k === "nzok_name" ? 200 : (k === "note" || k === "nzok_note") ? 500 : 40));
      }
      r.set("status", REQ_STATUSES.indexOf(x.status) >= 0 ? x.status : "new");
      r.set("expected", isDate(x.expected) ? x.expected : "");
      r.set("created_at", dt(x.created_at));
      r.set("updated_at", dt(x.updated_at));
      const hist = Array.isArray(x.history) ? x.history : [];
      let last = "";
      for (const h of hist) if (h && h.comment && h.by) last = clean(h.comment, 1200);
      r.set("last_comment", last);
      tx.save(r);
      for (const h of hist) {
        if (!h) continue;
        addHistory(tx, "history", "request", r, clean(h.status, 20) || "new", h.comment, clean(h.by, 40), dt(h.at));
      }
      added++;
    }
  });
  return e.json(200, added);
}

// ---------- Екстемпорални ----------
function ingredients(p) {
  if (!Array.isArray(p)) return [];
  const out = [];
  for (const x of p) {
    if (!x) continue;
    const s = clean(x.substance, 150);
    if (!s) continue;
    out.push({ substance: s, qty: clean(x.qty, 30), unit: clean(x.unit, 15) });
    if (out.length >= 40) break;
  }
  return out;
}
function saveExtempore(e) {
  const w = who(e, true);
  const b = body(e), p = b.p || {};
  const patient = clean(p.patient, 120), name = clean(p.name, 200);
  if (!patient || !name) bad("Попълнете пациент и наименование.");
  let rec;
  $app.runInTransaction((tx) => {
    const isNew = b.p_id === null || b.p_id === undefined || b.p_id === "";
    if (isNew) {
      rec = new Record(tx.findCollectionByNameOrId("extempore"));
      rec.set("pharmacy", w.phId);
      rec.set("num", nextNum(tx, w.phId, "next_ex", "extempore"));
      rec.set("status", "new");
      rec.set("created_by", w.name);
      rec.set("created_at", new DateTime());
    } else {
      rec = findByNum(tx, "extempore", w.phId, b.p_id, "Няма такава рецепта.");
    }
    rec.set("kind", p.kind === "pharmacopoeial" ? "pharmacopoeial" : "magistral");
    rec.set("date", isDate(p.date) ? p.date : today());
    rec.set("rx_number", clean(p.rx_number, 40));
    rec.set("doctor", clean(p.doctor, 120));
    rec.set("doctor_uin", clean(p.doctor_uin, 20));
    rec.set("patient", patient);
    rec.set("phone", clean(p.phone, 40));
    rec.set("form", clean(p.form, 60));
    rec.set("name", name);
    rec.set("ingredients", ingredients(p.ingredients));
    rec.set("total_qty", clean(p.total_qty, 40));
    rec.set("signa", clean(p.signa, 300));
    rec.set("due", isDate(p.due) ? p.due : "");
    rec.set("price", clean(p.price, 20));
    rec.set("note", clean(p.note, 500));
    rec.set("updated_by", w.name);
    rec.set("updated_at", new DateTime());
    tx.save(rec);
    addHistory(tx, "extempore_history", "extempore", rec, rec.getString("status"),
      isNew ? "Рецептата е приета" : "Редакция на рецептата", w.name);
  });
  return e.json(200, rec);
}

// prepared (приготвил, проверил, партида, срок), dispensed, cancelled, new.
function setExtemporeStatus(e) {
  const w = who(e, true);
  const b = body(e), p = b.p || {};
  const st = clean(p.status, 20);
  if (EX_STATUSES.indexOf(st) < 0) bad("Невалиден статус.");
  let rec;
  $app.runInTransaction((tx) => {
    rec = findByNum(tx, "extempore", w.phId, b.p_id, "Няма такава рецепта.");
    rec.set("status", st);
    if (st === "prepared") {
      rec.set("prepared_by", clean(p.prepared_by, 60) || w.name);
      rec.set("checked_by", clean(p.checked_by, 60));
      rec.set("batch", clean(p.batch, 40));
      rec.set("expiry", isDate(p.expiry) ? p.expiry : "");
      rec.set("prepared_at", new DateTime());
    } else if (st === "dispensed") {
      rec.set("dispensed_by", w.name);
      rec.set("dispensed_at", new DateTime());
    }
    rec.set("updated_by", w.name);
    rec.set("updated_at", new DateTime());
    tx.save(rec);
    addHistory(tx, "extempore_history", "extempore", rec, st, clean(p.comment, 500), w.name);
  });
  return e.json(200, rec);
}

module.exports = {
  status, setup, me, usersList, usersCreate, usersRole, usersRemove, usersPassword,
  createRequest, setStatus, editRequest, importLegacy, saveExtempore, setExtemporeStatus,
  _test: { clean, isDate, bgDate, today, loginEmail },
};
