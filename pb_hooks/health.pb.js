/// <reference path="../pb_data/types.d.ts" />
// Здраве и грешки – за командния център (логиката е в health.js).

onBootstrap((e) => {
  e.next();
  $app.store().set("aptekaStarted", new Date().toISOString());
});

// Всяка неочаквана грешка в /api/apteka/* се записва: в коя аптека, при кого, кой адрес.
routerUse((e) => {
  try {
    return e.next();
  } catch (err) {
    try { require(`${__hooks}/health.js`).captureServerError(e, err); } catch (_) {}
    throw err;
  }
});

routerAdd("GET", "/api/apteka/health", (e) => require(`${__hooks}/health.js`).health(e));
routerAdd("POST", "/api/apteka/client_error", (e) => require(`${__hooks}/health.js`).clientError(e));
