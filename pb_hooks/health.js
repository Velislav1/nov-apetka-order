/// <reference path="../pb_data/types.d.ts" />
// За командния център: здраве на сървъра, аптеките и грешките.
// /api/apteka/health се чете САМО с тайния токен (APTEKA_HEALTH_TOKEN в услугата на сървъра).

const VERSION = "1.1.0";
const DAY = 24 * 3600 * 1000;
// Формат на датите в базата: "2026-12-01 17:00:00.000Z" – сравняват се като текст.
const dbTime = (ms) => new Date(ms).toISOString().replace("T", " ");
const clean = (v, max) => (v === null || v === undefined ? "" : String(v).trim().slice(0, max));

// ---------- Запис на грешки ----------
function saveError(pharmacyId, source, message, detail, where, user) {
  try {
    const r = new Record($app.findCollectionByNameOrId("errors"));
    if (pharmacyId) r.set("pharmacy", pharmacyId);
    r.set("source", source);
    r.set("message", clean(message, 500) || "(без текст)");
    r.set("detail", clean(detail, 3000));
    r.set("where", clean(where, 300));
    r.set("user", clean(user, 60));
    $app.save(r);
  } catch (_) { /* грешка при записа на грешка – не спираме нищо */ }
}

// Сървърна грешка: само неочакваните (5xx). „Попълнете пациент“ и подобни (4xx) не са проблем.
function captureServerError(e, err) {
  const status = err && (err.status || (err.value && err.value.status));
  if (status && status < 500) return;
  const path = e.request.url.path;
  if (!path.startsWith("/api/apteka/") || path === "/api/apteka/health") return;
  let ph = "", user = "";
  try { if (e.auth && e.auth.collection().name === "users") { ph = e.auth.getString("pharmacy"); user = e.auth.getString("name"); } } catch (_) {}
  const msg = (err && (err.message || (err.value && err.value.message))) || String(err);
  saveError(ph, "server", msg, (err && err.stack) || "", e.request.method + " " + path, user);
}

// Грешка в браузъра на служителя (app.js я праща сам).
function clientError(e) {
  const b = e.requestInfo().body || {};
  let ph = "", user = "";
  try {
    if (e.auth && e.auth.collection().name === "users") { ph = e.auth.getString("pharmacy"); user = e.auth.getString("name"); }
    else if (b.a) ph = $app.findFirstRecordByFilter("pharmacies", "slug = {:s}", { s: clean(b.a, 40).toLowerCase() }).id;
  } catch (_) {}
  saveError(ph, "client", b.message, b.detail, b.where, user);
  return e.noContent(204);
}

// ---------- Здраве ----------
function checkToken(e) {
  const want = $os.getenv("APTEKA_HEALTH_TOKEN");
  const got = e.request.header.get("X-Health-Token");
  if (!want || want.length < 20 || got !== want) throw new UnauthorizedError("Невалиден токен.");
}
function sql(query, params, shape) {
  const rows = arrayOf(new DynamicModel(shape));
  $app.db().newQuery(query).bind(params || {}).all(rows);
  return rows;
}

function health(e) {
  checkToken(e);
  const t0 = Date.now();
  const now = Date.now();
  const problems = []; // { level: "error" | "warn", where, text }

  // Базата: чете ли се?
  let phs = [];
  try { phs = $app.findAllRecords("pharmacies"); }
  catch (err) { problems.push({ level: "error", where: "База данни", text: "Базата не се чете: " + err }); }

  // Нощен архив
  let backups = [];
  try {
    const fsys = $app.newBackupsFilesystem();
    try {
      backups = fsys.list("").map(o => ({ name: o.key, size: o.size, time: new Date(o.modTime.unixMilli()).toISOString() }));
    } finally { fsys.close(); }
  } catch (err) { problems.push({ level: "warn", where: "Архив", text: "Архивите не се четат: " + err }); }
  backups.sort((a, b) => (a.time < b.time ? 1 : -1));
  const lastBackup = backups[0] || null;
  const started = $app.store().get("aptekaStarted") || "";
  const upMs = started ? now - Date.parse(started) : 0;
  if (lastBackup && now - Date.parse(lastBackup.time) > 26 * 3600 * 1000) {
    problems.push({ level: "warn", where: "Архив", text: "Няма нощен архив от " + Math.round((now - Date.parse(lastBackup.time)) / 3600000) + " часа." });
  } else if (!lastBackup && upMs > 26 * 3600 * 1000) {
    problems.push({ level: "warn", where: "Архив", text: "Няма нито един архив на сървъра." });
  }

  // Статистика по аптеки (с една заявка на таблица)
  const week = dbTime(now - 7 * DAY), day = dbTime(now - DAY);
  const req = {}, ex = {}, us = {}, er = {};
  for (const r of sql(`SELECT pharmacy, COUNT(*) AS total,
      SUM(CASE WHEN status IN ('new','ordered','arrived') THEN 1 ELSE 0 END) AS open,
      SUM(CASE WHEN created_at >= {:week} THEN 1 ELSE 0 END) AS week,
      SUM(CASE WHEN created_at >= {:day} THEN 1 ELSE 0 END) AS today,
      MAX(updated_at) AS last FROM requests GROUP BY pharmacy`, { week, day },
      { pharmacy: "", total: 0, open: 0, week: 0, today: 0, last: "" })) req[r.pharmacy] = r;
  for (const r of sql(`SELECT pharmacy, COUNT(*) AS total,
      SUM(CASE WHEN status IN ('new','prepared') THEN 1 ELSE 0 END) AS open,
      MAX(updated_at) AS last FROM extempore GROUP BY pharmacy`, {},
      { pharmacy: "", total: 0, open: 0, last: "" })) ex[r.pharmacy] = r;
  for (const r of sql(`SELECT pharmacy, COUNT(*) AS total, SUM(CASE WHEN role = '' THEN 1 ELSE 0 END) AS norole
      FROM users GROUP BY pharmacy`, {}, { pharmacy: "", total: 0, norole: 0 })) us[r.pharmacy] = r;
  for (const r of sql(`SELECT pharmacy, COUNT(*) AS n FROM errors WHERE created >= {:day} GROUP BY pharmacy`, { day },
      { pharmacy: "", n: 0 })) er[r.pharmacy] = r.n;

  const names = {};
  const pharmacies = phs.map(p => {
    const id = p.id, name = p.getString("name"), active = p.getBool("active");
    names[id] = name;
    const rq = req[id] || {}, x = ex[id] || {}, u = us[id] || {};
    const lastAct = [rq.last, x.last].filter(Boolean).sort().pop() || "";
    const item = {
      name, slug: p.getString("slug"), active,
      users: u.total || 0, usersWithoutRole: u.norole || 0, setUp: (u.total || 0) > 0,
      requests: { total: rq.total || 0, open: rq.open || 0, week: rq.week || 0, today: rq.today || 0 },
      extempore: { total: x.total || 0, open: x.open || 0 },
      lastActivity: lastAct ? lastAct.replace(" ", "T") : null,
      errors24h: er[id] || 0,
    };
    if (active && item.errors24h) problems.push({ level: "warn", where: name, text: (item.errors24h === 1 ? "1 грешка" : item.errors24h + " грешки") + " за последните 24 ч." });
    if (active && !item.setUp) problems.push({ level: "warn", where: name, text: "Собственикът още не е създал акаунта си (код за настройка)." });
    return item;
  });
  if (er[""]) problems.push({ level: "warn", where: "Без аптека", text: (er[""] === 1 ? "1 грешка" : er[""] + " грешки") + " за последните 24 ч." });

  // Последните грешки – какво и къде
  const lastErrors = $app.findRecordsByFilter("errors", "created >= {:day}", "-created", 15, 0, { day }).map(r => ({
    time: r.getString("created").replace(" ", "T"),
    pharmacy: names[r.getString("pharmacy")] || "",
    source: r.getString("source"),
    message: r.getString("message"),
    where: r.getString("where"),
    user: r.getString("user"),
  }));

  let dbSize = 0;
  try { dbSize = $os.stat($app.dataDir() + "/data.db").size(); } catch (_) {}

  return e.json(200, {
    app: "Заявки за аптеки", version: VERSION, time: new Date(now).toISOString(),
    ok: !problems.some(p => p.level === "error"),
    started: started || null, dbSize,
    backups: { count: backups.length, last: lastBackup },
    totals: {
      pharmacies: pharmacies.length, active: pharmacies.filter(p => p.active).length,
      requestsToday: pharmacies.reduce((s, p) => s + p.requests.today, 0),
      errors24h: Object.keys(er).reduce((s, k) => s + er[k], 0),
    },
    pharmacies, problems, lastErrors,
    responseMs: Date.now() - t0,
  });
}

module.exports = { captureServerError, clientError, health, saveError };
