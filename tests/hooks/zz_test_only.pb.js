// САМО ЗА ТЕСТОВЕ – умишлена грешка на сървъра (за проверка на командния център). Не се качва на сървъра.
routerAdd("POST", "/api/apteka/_boom", (e) => { const x = null; return e.json(200, x.nothing); }, $apis.requireAuth("users"));
