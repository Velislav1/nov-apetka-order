/// <reference path="../pb_data/types.d.ts" />
// Пътищата на програмата. Самата логика е в apteka.js
// (в PocketBase всеки обработчик работи отделно, затова require е вътре).


// Без вход: коя е аптеката по линка и първоначалната настройка.
routerAdd("GET", "/api/apteka/status", (e) => require(`${__hooks}/apteka.js`).status(e));
routerAdd("POST", "/api/apteka/setup", (e) => require(`${__hooks}/apteka.js`).setup(e));

// С вход.
routerAdd("GET", "/api/apteka/me", (e) => require(`${__hooks}/apteka.js`).me(e), $apis.requireAuth("users"));

routerAdd("GET", "/api/apteka/users", (e) => require(`${__hooks}/apteka.js`).usersList(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/apteka/users/create", (e) => require(`${__hooks}/apteka.js`).usersCreate(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/apteka/users/role", (e) => require(`${__hooks}/apteka.js`).usersRole(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/apteka/users/remove", (e) => require(`${__hooks}/apteka.js`).usersRemove(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/apteka/users/password", (e) => require(`${__hooks}/apteka.js`).usersPassword(e), $apis.requireAuth("users"));

routerAdd("POST", "/api/apteka/create_request", (e) => require(`${__hooks}/apteka.js`).createRequest(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/apteka/set_status", (e) => require(`${__hooks}/apteka.js`).setStatus(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/apteka/edit_request", (e) => require(`${__hooks}/apteka.js`).editRequest(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/apteka/import_legacy", (e) => require(`${__hooks}/apteka.js`).importLegacy(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/apteka/save_extempore", (e) => require(`${__hooks}/apteka.js`).saveExtempore(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/apteka/set_extempore_status", (e) => require(`${__hooks}/apteka.js`).setExtemporeStatus(e), $apis.requireAuth("users"));
