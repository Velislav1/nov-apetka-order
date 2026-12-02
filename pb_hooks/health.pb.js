/// <reference path="../pb_data/types.d.ts" />
// Здраве и грешки – за командния център (логиката е в health.js).

onBootstrap((e) => {
  e.next();
  $app.store().set("aptekaStarted", new Date().toISOString());
  // Зад прокси (Railway и др.): истинският адрес на клиента е в заглавие – важно за защитата от налучкване на пароли.
  const hdr = ($os.getenv("PB_TRUSTED_PROXY_HEADERS") || "").split(",").map(s => s.trim()).filter(Boolean);
  if (hdr.length) {
    const st = $app.settings();
    if (JSON.stringify(st.trustedProxy.headers) !== JSON.stringify(hdr)) {
      st.trustedProxy.headers = hdr;
      st.trustedProxy.useLeftmostIP = false;
      $app.save(st);
    }
  }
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
