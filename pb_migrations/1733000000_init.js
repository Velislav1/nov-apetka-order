/// <reference path="../pb_data/types.d.ts" />
// Базата: аптеки, потребители, заявки, екстемпорални рецепти и историята им.
// Всяка таблица има поле `pharmacy` – всеки вижда САМО данните на своята аптека.
// Никой не пише директно в таблиците (create/update/delete = null).
// Всички промени минават през /api/apteka/* (pb_hooks/apteka.js), които проверяват ролята.

migrate((app) => {
  // ---------- Аптеки ----------
  const pharmacies = new Collection({
    type: "base",
    name: "pharmacies",
    // Четат се само през /api/apteka/status и /api/apteka/me – кодът за настройка не излиза навън.
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "name", type: "text", required: true, max: 120 },
      { name: "slug", type: "text", required: true, min: 3, max: 40, pattern: "^[a-z0-9-]+$" },
      { name: "setup_code", type: "text", hidden: true, max: 60 },
      { name: "active", type: "bool" },
      { name: "next_req", type: "number", onlyInt: true, min: 0 },
      { name: "next_ex", type: "number", onlyInt: true, min: 0 },
      { name: "note", type: "text", hidden: true, max: 2000 },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_pharmacies_slug ON pharmacies (slug)"],
  });
  app.save(pharmacies);

  // ---------- Потребители ----------
  const users = app.findCollectionByNameOrId("users");
  users.fields.add(new RelationField({ name: "pharmacy", collectionId: pharmacies.id, maxSelect: 1, cascadeDelete: true }));
  users.fields.add(new SelectField({ name: "role", values: ["glaven", "pomoshtnik", "sluzhitel"], maxSelect: 1 }));
  const pass = users.fields.getByName("password");
  pass.min = 6;
  const nameField = users.fields.getByName("name");
  if (nameField) nameField.max = 40;
  // Потребителите ги създава само Главният (през /api/apteka/users/*).
  users.listRule = '@request.auth.id != "" && (id = @request.auth.id || (@request.auth.role = "glaven" && pharmacy = @request.auth.pharmacy))';
  users.viewRule = users.listRule;
  users.createRule = null;
  users.updateRule = null;
  users.deleteRule = null;
  app.save(users);

  // Правило за четене: одобрен потребител (с роля) от същата аптека, аптеката е активна.
  const READ = '@request.auth.id != "" && @request.auth.collectionName = "users" && @request.auth.role != "" ' +
    '&& @request.auth.pharmacy = pharmacy && pharmacy.active = true';

  const base = (name, fields, indexes) => {
    const c = new Collection({
      type: "base", name,
      listRule: READ, viewRule: READ, createRule: null, updateRule: null, deleteRule: null,
      fields: [{ name: "pharmacy", type: "relation", collectionId: pharmacies.id, maxSelect: 1, required: true, cascadeDelete: true }, ...fields],
      indexes,
    });
    app.save(c);
    return c;
  };
  const t = (name, max) => ({ name, type: "text", max });

  // ---------- Заявки ----------
  const requests = base("requests", [
    { name: "num", type: "number", onlyInt: true, min: 1, required: true },
    t("date", 10), t("patient", 120), t("phone", 40), t("medicine", 300), t("qty", 40), t("note", 500),
    { name: "status", type: "select", values: ["new", "ordered", "arrived", "done", "unavailable"], maxSelect: 1, required: true },
    t("expected", 10), t("nzok_code", 60), t("nzok_name", 200), t("nzok_qty", 40), t("nzok_note", 500),
    t("created_by", 40), t("updated_by", 40), t("last_comment", 1200),
    { name: "created_at", type: "date" }, { name: "updated_at", type: "date" },
  ], [
    "CREATE UNIQUE INDEX idx_requests_num ON requests (pharmacy, num)",
  ]);

  base("history", [
    { name: "request", type: "relation", collectionId: requests.id, maxSelect: 1, required: true, cascadeDelete: true },
    t("status", 20), t("comment", 1200), t("by", 40), { name: "at", type: "date" },
  ], ["CREATE INDEX idx_history_request ON history (request)"]);

  // ---------- Екстемпорални ----------
  const extempore = base("extempore", [
    { name: "num", type: "number", onlyInt: true, min: 1, required: true },
    { name: "kind", type: "select", values: ["magistral", "pharmacopoeial"], maxSelect: 1, required: true },
    t("date", 10), t("rx_number", 40), t("doctor", 120), t("doctor_uin", 20), t("patient", 120), t("phone", 40),
    t("form", 60), t("name", 200), { name: "ingredients", type: "json", maxSize: 20000 },
    t("total_qty", 40), t("signa", 300), t("due", 10), t("price", 20), t("note", 500),
    { name: "status", type: "select", values: ["new", "prepared", "dispensed", "cancelled"], maxSelect: 1, required: true },
    t("prepared_by", 60), t("checked_by", 60), t("batch", 40), t("expiry", 10),
    { name: "prepared_at", type: "date" }, t("dispensed_by", 40), { name: "dispensed_at", type: "date" },
    t("created_by", 40), t("updated_by", 40),
    { name: "created_at", type: "date" }, { name: "updated_at", type: "date" },
  ], [
    "CREATE UNIQUE INDEX idx_extempore_num ON extempore (pharmacy, num)",
  ]);

  base("extempore_history", [
    { name: "extempore", type: "relation", collectionId: extempore.id, maxSelect: 1, required: true, cascadeDelete: true },
    t("status", 20), t("comment", 1200), t("by", 40), { name: "at", type: "date" },
  ], ["CREATE INDEX idx_exh_extempore ON extempore_history (extempore)"]);

  // Защита от налучкване на пароли / кодове.
  const settings = app.settings();
  // Автоматичен архив на цялата база всяка нощ в 03:00 (пазят се последните 14).
  settings.backups.cron = "0 3 * * *";
  settings.backups.cronMaxKeep = 14;
  settings.meta.appName = "Заявки за аптеки";
  settings.rateLimits.enabled = true;
  // Кодът за настройка на нова аптека – най-много 5 опита за минута от един адрес.
  settings.rateLimits.rules = [{ label: "/api/apteka/setup", audience: "", duration: 60, maxRequests: 5 }, ...settings.rateLimits.rules];
  app.save(settings);
}, (app) => {
  for (const n of ["extempore_history", "extempore", "history", "requests"]) {
    try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {}
  }
  const users = app.findCollectionByNameOrId("users");
  users.fields.removeByName("pharmacy");
  users.fields.removeByName("role");
  app.save(users);
  try { app.delete(app.findCollectionByNameOrId("pharmacies")); } catch (_) {}
});
