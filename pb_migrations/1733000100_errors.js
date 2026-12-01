/// <reference path="../pb_data/types.d.ts" />
// Грешки – за командния център: какво се е счупило, в коя аптека, при кого и кога.
// source = server (грешка на сървъра) или client (грешка в браузъра на служителя).
// Никой потребител не ги вижда; чете ги само /api/apteka/health (с токена на командния център).

migrate((app) => {
  const pharmacies = app.findCollectionByNameOrId("pharmacies");
  const errors = new Collection({
    type: "base",
    name: "errors",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "pharmacy", type: "relation", collectionId: pharmacies.id, maxSelect: 1, cascadeDelete: true },
      { name: "source", type: "select", values: ["server", "client"], maxSelect: 1, required: true },
      { name: "message", type: "text", max: 500 },
      { name: "detail", type: "text", max: 3000 },
      { name: "where", type: "text", max: 300 },
      { name: "user", type: "text", max: 60 },
      { name: "created", type: "autodate", onCreate: true },
    ],
    indexes: ["CREATE INDEX idx_errors_created ON errors (created)"],
  });
  app.save(errors);

  const settings = app.settings();
  // Грешките от браузъра – най-много 10 за минута от един адрес (за да не ни задръстят).
  settings.rateLimits.rules = [{ label: "/api/apteka/client_error", audience: "", duration: 60, maxRequests: 10 }, ...settings.rateLimits.rules];
  app.save(settings);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("errors")); } catch (_) {}
});
