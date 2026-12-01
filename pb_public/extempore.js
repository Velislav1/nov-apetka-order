// Екстемпорални – магистрални и фармакопейни рецепти (по модела на RxCode Extemporae).
// Приета → Приготвена → Отпусната (или Отказана). Рецептурна книга за печат и етикет.
// Ползва общите неща от app.js: pb, rpc, fetchAll, historyOf, $, esc, toast, myName, fmtDate, today, ...

window.EX = (() => {
  const ST = { new: 'Приета', prepared: 'Приготвена', dispensed: 'Отпусната', cancelled: 'Отказана' };
  const CL = { new: 'var(--new)', prepared: 'var(--arrived)', dispensed: 'var(--done)', cancelled: 'var(--unavailable)' };
  const FLOW = ['new', 'prepared', 'dispensed'];
  const KINDS = { magistral: 'Магистрална', pharmacopoeial: 'Фармакопейна' };
  const FORMS = ['Разтвор', 'Капки', 'Суспензия', 'Емулсия', 'Сироп', 'Мехлем', 'Крем', 'Гел', 'Паста', 'Линимент',
    'Супозитории', 'Капсули', 'Прахове', 'Разделени прахове', 'Друга'];
  const LIQUID = ['Разтвор', 'Капки', 'Суспензия', 'Емулсия', 'Сироп'];
  const UNITS = ['g', 'mg', 'ml', 'капки', 'бр.', 'q.s.', 'ad'];

  let list = [];
  let loaded = false;
  let filter = 'active';
  let openId = null;

  const badge = s => `<span class="badge" style="--c:${CL[s]}">${esc(ST[s] || s)}</span>`;
  const plusDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
  const isLateDue = r => r.due && r.due < today() && r.status === 'new';
  const isExpired = r => r.expiry && r.expiry < today() && r.status === 'prepared';
  const ingText = r => (r.ingredients || []).map(i => `${i.substance}${i.qty ? ' ' + i.qty : ''}${i.unit ? ' ' + i.unit : ''}`).join('; ');
  function upsert(r) { const i = list.findIndex(x => x.id === r.id); if (i < 0) list.unshift(r); else list[i] = r; }

  async function load() {
    try { list = await fetchAll('extempore', 'id', false, 3000); loaded = true; render(); }
    catch (err) { toast(err.message); }
  }

  // ---------- Списък ----------
  function render() {
    if (!loaded) { load(); return; }
    const term = $('#search').value.trim().toLowerCase();
    const found = list.filter(r => !term || [r.patient, r.name, r.phone, r.doctor, r.rx_number, r.form, ingText(r), String(r.id)]
      .some(v => String(v || '').toLowerCase().includes(term)));
    const counts = { active: 0 };
    for (const r of found) { counts[r.status] = (counts[r.status] || 0) + 1; if (r.status === 'new' || r.status === 'prepared') counts.active++; }
    const rows = found.filter(r => filter === 'all' || (filter === 'active' ? (r.status === 'new' || r.status === 'prepared') : r.status === filter));
    const open = list.filter(r => r.status === 'new').length;
    $('#cEx').textContent = open ? `(${open})` : '';

    $('#vEx').innerHTML = `
      <div class="chips">
        ${[['active', 'За изпълнение', counts.active], ['new', ST.new, counts.new || 0], ['prepared', ST.prepared, counts.prepared || 0],
          ['dispensed', ST.dispensed, counts.dispensed || 0], ['cancelled', ST.cancelled, counts.cancelled || 0], ['all', 'Всички', found.length]]
          .map(([k, l, n]) => `<button class="chip ${filter === k ? 'on' : ''}" data-xf="${k}">${esc(l)} <b>${n}</b></button>`).join('')}
        <span class="links">
          <button data-xbook>📖 Рецептурна книга</button>
          <button data-xcsv>⬇ Excel</button>
        </span>
      </div>
      <button class="btn primary" data-xnew style="margin-bottom:12px">➕ Нова рецепта</button>
      <div class="tablewrap">
        <table>
          <thead><tr><th>№</th><th>Дата</th><th>Пациент</th><th>Лекарствена форма</th><th>Статус</th><th>Готовност / срок</th></tr></thead>
          <tbody>${rows.map(r => `
            <tr data-xid="${r.id}">
              <td>${r.id}</td>
              <td>${fmtDate(r.date)}<div class="muted">${esc(KINDS[r.kind])}</div></td>
              <td>${esc(r.patient)}${r.phone ? `<div class="muted">${esc(r.phone)}</div>` : ''}</td>
              <td><b>${esc(r.name)}</b>${r.form ? ` <span class="muted">· ${esc(r.form)}</span>` : ''}${r.total_qty ? ` <span class="muted">· ${esc(r.total_qty)}</span>` : ''}
                <div class="muted">${esc(ingText(r)).slice(0, 120)}</div></td>
              <td>${badge(r.status)}</td>
              <td class="muted">${r.status === 'new' && r.due ? `${isLateDue(r) ? '<b style="color:var(--danger)">закъснява – </b>' : ''}за ${fmtDate(r.due)}` : ''}
                ${r.status === 'prepared' && r.expiry ? `${isExpired(r) ? '<b style="color:var(--danger)">изтекъл – </b>' : ''}годен до ${fmtDate(r.expiry)}` : ''}
                ${r.status === 'dispensed' && r.dispensed_at ? `отпусната ${fmtTime(r.dispensed_at)}` : ''}</td>
            </tr>`).join('')}</tbody>
        </table>
      </div>
      ${rows.length ? '' : '<div class="empty">Няма рецепти.</div>'}`;
  }

  document.addEventListener('click', e => {
    if (!e.target.closest('#vEx')) return;
    const f = e.target.closest('[data-xf]');
    if (f) { filter = f.dataset.xf; return render(); }
    if (e.target.closest('[data-xnew]')) return openForm(null);
    if (e.target.closest('[data-xbook]')) return openBook();
    if (e.target.closest('[data-xcsv]')) return exportCsv();
    const tr = e.target.closest('tr[data-xid]');
    if (tr) openDetail(Number(tr.dataset.xid));
  });

  // ---------- Нова / редакция ----------
  function ingRow(i = {}) {
    return `<div class="ing">
      <input data-k="substance" maxlength="150" placeholder="Съставка (напр. Acidum salicylicum)" value="${esc(i.substance)}" list="exSubstances">
      <input data-k="qty" maxlength="30" placeholder="Кол." value="${esc(i.qty)}">
      <select data-k="unit">${UNITS.map(u => `<option ${u === (i.unit || 'g') ? 'selected' : ''}>${u}</option>`).join('')}</select>
      <button type="button" class="btn" data-ingdel title="Махни реда">✕</button>
    </div>`;
  }
  function openForm(r) {
    const isNew = !r;
    r = r || { kind: 'magistral', date: today(), ingredients: [{}, {}, {}] };
    const subs = [...new Set(list.flatMap(x => (x.ingredients || []).map(i => i.substance)))].slice(0, 300);
    openId = null;
    $('#dlgBody').innerHTML = `
      <h3 tabindex="-1" autofocus>${isNew ? '➕ Нова рецепта' : `✏️ Рецепта №${r.id}`}</h3>
      <div class="quick">${Object.entries(KINDS).map(([k, v]) => `<button type="button" data-kind="${k}" class="${r.kind === k ? 'sel' : ''}">${v}</button>`).join('')}</div>
      <div class="two">
        <div><label class="f">Дата на приемане</label><input type="date" id="xDate" value="${esc(r.date)}"></div>
        <div><label class="f">№ на рецепта <span class="opt">(незад.)</span></label><input id="xRx" maxlength="40" value="${esc(r.rx_number)}"></div>
      </div>
      <div class="two">
        <div><label class="f">Лекар <span class="opt">(незад.)</span></label><input id="xDoctor" maxlength="120" value="${esc(r.doctor)}" list="exDoctors"></div>
        <div><label class="f">УИН на лекаря <span class="opt">(незад.)</span></label><input id="xUin" maxlength="20" inputmode="numeric" value="${esc(r.doctor_uin)}"></div>
      </div>
      <div class="two">
        <div><label class="f">Пациент</label><input id="xPatient" maxlength="120" value="${esc(r.patient)}" placeholder="Име и фамилия"></div>
        <div><label class="f">Телефон <span class="opt">(незад.)</span></label><input id="xPhone" maxlength="40" inputmode="tel" value="${esc(r.phone)}"></div>
      </div>
      <div class="two">
        <div><label class="f">Лекарствена форма</label><select id="xForm"><option value="">—</option>${FORMS.map(f => `<option ${r.form === f ? 'selected' : ''}>${f}</option>`).join('')}</select></div>
        <div><label class="f">Общо количество</label><input id="xTotal" maxlength="40" value="${esc(r.total_qty)}" placeholder="напр. 100 g"></div>
      </div>
      <label class="f">Наименование</label>
      <input id="xName" maxlength="200" value="${esc(r.name)}" placeholder="напр. Салицилов спирт 2%">
      <label class="f">Състав (Rp.)</label>
      <div id="xIngs">${(r.ingredients?.length ? r.ingredients : [{}]).map(ingRow).join('')}</div>
      <button type="button" class="btn" id="xIngAdd" style="margin-top:6px">+ Съставка</button>
      <datalist id="exSubstances">${subs.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
      <datalist id="exDoctors">${[...new Set(list.map(x => x.doctor).filter(Boolean))].slice(0, 200).map(s => `<option value="${esc(s)}">`).join('')}</datalist>
      <label class="f">Signa – начин на употреба</label>
      <textarea id="xSigna" maxlength="300" placeholder="напр. 2 пъти дневно върху засегнатата кожа">${esc(r.signa)}</textarea>
      <div class="two">
        <div><label class="f">Готова за <span class="opt">(дата)</span></label><input type="date" id="xDue" value="${esc(r.due)}"></div>
        <div><label class="f">Цена <span class="opt">(€, незад.)</span></label><input id="xPrice" maxlength="20" inputmode="decimal" value="${esc(r.price)}"></div>
      </div>
      <label class="f">Бележка <span class="opt">(незад.)</span></label>
      <textarea id="xNote" maxlength="500">${esc(r.note)}</textarea>
      <div id="xMsg" class="msg"></div>
      <footer>
        <button class="btn" type="button" id="xCancel">Отказ</button>
        <button class="btn primary" type="button" id="xSave">${isNew ? 'Приеми рецептата' : 'Запази'}</button>
      </footer>`;
    let kind = r.kind;
    $('#dlgBody .quick').onclick = e => {
      const b = e.target.closest('[data-kind]'); if (!b) return;
      kind = b.dataset.kind;
      $('#dlgBody .quick').querySelectorAll('button').forEach(x => x.classList.toggle('sel', x === b));
    };
    $('#xIngAdd').onclick = () => { $('#xIngs').insertAdjacentHTML('beforeend', ingRow()); $('#xIngs .ing:last-child input').focus(); };
    $('#xIngs').onclick = e => { if (e.target.closest('[data-ingdel]')) e.target.closest('.ing').remove(); };
    $('#xCancel').onclick = () => (isNew ? $('#dlg').close() : openDetail(r.id));
    $('#xSave').onclick = async () => {
      const p = {
        kind, date: $('#xDate').value, rx_number: $('#xRx').value, doctor: $('#xDoctor').value, doctor_uin: $('#xUin').value,
        patient: $('#xPatient').value, phone: $('#xPhone').value, form: $('#xForm').value, total_qty: $('#xTotal').value,
        name: $('#xName').value, signa: $('#xSigna').value, due: $('#xDue').value, price: $('#xPrice').value, note: $('#xNote').value,
        ingredients: [...$('#xIngs').querySelectorAll('.ing')].map(row => Object.fromEntries(
          [...row.querySelectorAll('[data-k]')].map(el => [el.dataset.k, el.value]))).filter(i => i.substance.trim()),
      };
      if (!p.patient.trim() || !p.name.trim()) { $('#xMsg').className = 'msg err'; $('#xMsg').textContent = 'Попълнете пациент и наименование.'; return; }
      $('#xSave').disabled = true;
      try {
        const row = await rpc('save_extempore', { p_id: isNew ? null : r.id, p });
        upsert(row); render();
        toast(isNew ? `✓ Рецепта №${row.id} е приета` : 'Записано');
        openDetail(row.id);
      } catch (err) { $('#xMsg').className = 'msg err'; $('#xMsg').textContent = err.message; $('#xSave').disabled = false; }
    };
    if (!$('#dlg').open) $('#dlg').showModal();
  }

  // ---------- Детайли ----------
  async function openDetail(id) {
    const r = list.find(x => x.id === id);
    if (!r) return;
    openId = id;
    const hist = await historyOf('extempore_history', 'extempore', r.pbid);
    const cur = FLOW.indexOf(r.status);
    const steps = FLOW.map((s, i) => `${i ? '<span class="arrow">›</span>' : ''}<span class="step ${i <= cur ? 'done' : ''} ${i === cur ? 'cur' : ''}" style="--c:${CL[s]}">${ST[s]}</span>`).join('')
      + (r.status === 'cancelled' ? ` <span class="arrow">✕</span> ${badge('cancelled')}` : '');
    const next = r.status === 'new' ? ['prepared', '✓ Приготвена'] : r.status === 'prepared' ? ['dispensed', '✓ Отпусната на клиента'] : null;
    $('#dlgBody').innerHTML = `
      <h3 tabindex="-1" autofocus>№${r.id} · ${esc(r.name)} ${badge(r.status)}</h3>
      <dl class="kv">
        <dt>Вид</dt><dd>${esc(KINDS[r.kind])}${r.form ? ` · ${esc(r.form)}` : ''}${r.total_qty ? ` · ${esc(r.total_qty)}` : ''}</dd>
        <dt>Пациент</dt><dd><b>${esc(r.patient)}</b>${r.phone ? ` · <a href="tel:${esc(r.phone)}">${esc(r.phone)}</a>` : ''}</dd>
        <dt>Рецепта</dt><dd>${r.rx_number ? `№ ${esc(r.rx_number)}` : '—'}${r.doctor ? ` · д-р ${esc(r.doctor)}` : ''}${r.doctor_uin ? ` (УИН ${esc(r.doctor_uin)})` : ''}</dd>
        <dt>Приета</dt><dd>${fmtDate(r.date)} от ${esc(r.created_by)}${r.due ? ` · готова за <b>${fmtDate(r.due)}</b>` : ''}</dd>
        <dt>Rp.</dt><dd>${(r.ingredients || []).map(i => `${esc(i.substance)} <b>${esc(i.qty)} ${esc(i.unit)}</b>`).join('<br>') || '—'}</dd>
        ${r.signa ? `<dt>S.</dt><dd>${esc(r.signa)}</dd>` : ''}
        ${r.prepared_at ? `<dt>Приготвена</dt><dd>${fmtTime(r.prepared_at)} от <b>${esc(r.prepared_by)}</b>${r.checked_by ? `, проверил ${esc(r.checked_by)}` : ''}
          ${r.batch ? `<br>партида ${esc(r.batch)}` : ''}${r.expiry ? `<br>годна до <b>${fmtDate(r.expiry)}</b>${isExpired(r) ? ' <b style="color:var(--danger)">(изтекла)</b>' : ''}` : ''}</dd>` : ''}
        ${r.dispensed_at ? `<dt>Отпусната</dt><dd>${fmtTime(r.dispensed_at)} от ${esc(r.dispensed_by)}</dd>` : ''}
        ${r.price ? `<dt>Цена</dt><dd>${esc(r.price)} €</dd>` : ''}
        ${r.note ? `<dt>Бележка</dt><dd>${esc(r.note)}</dd>` : ''}
      </dl>
      <h4>Статус</h4>
      <div class="steps">${steps}</div>
      ${next ? `<button type="button" class="go-big" id="xNext" style="--c:${CL[next[0]]}">${next[1]}</button>` : ''}
      <div class="row">
        ${r.status === 'new' || r.status === 'prepared' ? '<button type="button" class="btn" id="xNo">Отказана</button>' : ''}
        ${r.status !== 'new' ? '<button type="button" class="btn" id="xBack">↺ Върни като приета</button>' : ''}
        <button type="button" class="btn" id="xLabel">🏷️ Етикет</button>
      </div>
      <label class="f">Коментар</label>
      <textarea id="xComment" maxlength="500" placeholder="напр. клиентът ще дойде следобед"></textarea>
      <div id="xMsg" class="msg"></div>
      <h4>История</h4>
      <ul class="hist">${(hist || []).slice().reverse().map(h => `
        <li>${badge(h.status)} <span class="muted">${fmtTime(h.at)}${h.by ? ' · ' + esc(h.by) : ''}</span>${h.comment ? `<div>${esc(h.comment)}</div>` : ''}</li>`).join('')}</ul>
      <footer>
        <button class="btn" type="button" id="xEdit">✏️ Редактирай</button>
        <button class="btn" type="button" id="xClose">Затвори</button>
        <button class="btn primary" type="button" id="xSaveC">Запази коментара</button>
      </footer>`;
    const setStatus = async (status, extra = {}) => {
      try {
        const row = await rpc('set_extempore_status', { p_id: r.id, p: { status, comment: $('#xComment')?.value || '', ...extra } });
        upsert(row); render();
        toast(`№${r.id} ${r.name} → ${ST[status]}`);
        return row;
      } catch (err) { toast(err.message); return null; }
    };
    if ($('#xNext')) $('#xNext').onclick = () => (next[0] === 'prepared' ? askPrepared(r) : setStatus('dispensed').then(x => x && $('#dlg').close()));
    if ($('#xNo')) $('#xNo').onclick = () => confirm(`„${r.name}“ за ${r.patient}: отказана?`) && setStatus('cancelled').then(x => x && $('#dlg').close());
    if ($('#xBack')) $('#xBack').onclick = () => confirm('Връщане в „Приета“?') && setStatus('new').then(x => x && openDetail(r.id));
    $('#xLabel').onclick = () => printLabel(r);
    $('#xEdit').onclick = () => openForm(r);
    $('#xClose').onclick = () => $('#dlg').close();
    $('#xSaveC').onclick = async () => {
      if (!$('#xComment').value.trim()) return $('#dlg').close();
      if (await setStatus(r.status)) openDetail(r.id);
    };
    if (!$('#dlg').open) $('#dlg').showModal();
  }

  // „Приготвена“ – кой е приготвил, кой е проверил, партида, срок на годност.
  function askPrepared(r) {
    const def = LIQUID.includes(r.form) ? 14 : 30;
    openId = null;
    $('#dlgBody').innerHTML = `
      <h3 tabindex="-1" autofocus>Приготвена: ${esc(r.name)}</h3>
      <p class="muted" style="margin:-6px 0 10px">за ${esc(r.patient)}</p>
      <div class="two">
        <div><label class="f" style="margin-top:0">Приготвил</label><input id="pBy" maxlength="60" value="${esc(myName)}"></div>
        <div><label class="f" style="margin-top:0">Проверил <span class="opt">(незад.)</span></label><input id="pCheck" maxlength="60"></div>
      </div>
      <label class="f">Партида / аналитичен № <span class="opt">(незад.)</span></label>
      <input id="pBatch" maxlength="40">
      <label class="f">Срок на годност</label>
      <div class="quick">${[7, 14, 30, 90].map(n => `<button type="button" data-d="${plusDays(n)}" class="${n === def ? 'sel' : ''}">${n} дни</button>`).join('')}</div>
      <input type="date" id="pExp" value="${plusDays(def)}">
      <label class="f">Коментар <span class="opt">(незад.)</span></label>
      <input id="pComment" maxlength="500">
      <footer>
        <button class="btn" type="button" id="pCancel">Отказ</button>
        <button class="btn" type="button" id="pLabel">✓ Приготвена + 🏷️ етикет</button>
        <button class="btn primary" type="button" id="pOk">✓ Приготвена</button>
      </footer>`;
    const quick = $('#dlgBody .quick');
    const mark = () => quick.querySelectorAll('button').forEach(x => x.classList.toggle('sel', x.dataset.d === $('#pExp').value));
    quick.onclick = e => { const b = e.target.closest('[data-d]'); if (b) { $('#pExp').value = b.dataset.d; mark(); } };
    $('#pExp').oninput = mark;
    $('#pCancel').onclick = () => openDetail(r.id);
    const done = async withLabel => {
      try {
        const row = await rpc('set_extempore_status', { p_id: r.id, p: {
          status: 'prepared', prepared_by: $('#pBy').value, checked_by: $('#pCheck').value, batch: $('#pBatch').value,
          expiry: $('#pExp').value, comment: $('#pComment').value } });
        upsert(row); render();
        toast(`№${r.id} ${r.name} → Приготвена`);
        if (withLabel) printLabel(row);
        $('#dlg').close();
      } catch (err) { toast(err.message); }
    };
    $('#pOk').onclick = () => done(false);
    $('#pLabel').onclick = () => done(true);
  }

  // ---------- Печат: етикет и рецептурна книга ----------
  function printWindow(title, css, body) {
    const w = open('', '_blank', 'width=900,height=700');
    if (!w) return toast('Браузърът блокира прозореца за печат – разрешете изскачащи прозорци.');
    w.document.write(`<!doctype html><html lang="bg"><head><meta charset="utf-8"><title>${esc(title)}</title>
      <style>body{font:13px/1.35 "Segoe UI",Arial,sans-serif;color:#000;margin:16px}${css}</style></head>
      <body>${body}<script>onload=()=>{print()}<\/script></body></html>`);
    w.document.close();
  }
  const pharmacyName = () => PHARMACY_NAME; // идва от акаунта на аптеката
  function printLabel(r) {
    const ph = pharmacyName();
    printWindow(`Етикет №${r.id}`, `
      .lbl{width:90mm;border:1.5px solid #000;border-radius:3mm;padding:3mm 4mm}
      .ph{font-weight:700;text-align:center;border-bottom:1px solid #000;padding-bottom:1.5mm;margin-bottom:1.5mm}
      .nm{font-size:15px;font-weight:700;margin:1mm 0}
      .row{display:flex;justify-content:space-between;gap:4mm}
      .sg{border:1px dashed #000;padding:1.5mm;margin:1.5mm 0;font-weight:600}
      @page{margin:6mm}`, `
      <div class="lbl">
        ${ph ? `<div class="ph">${esc(ph)}</div>` : ''}
        <div class="row"><span>№ ${r.id}</span><span>${esc(KINDS[r.kind])}</span></div>
        <div class="nm">${esc(r.name)}${r.total_qty ? ` – ${esc(r.total_qty)}` : ''}</div>
        <div>${(r.ingredients || []).map(i => `${esc(i.substance)} ${esc(i.qty)} ${esc(i.unit)}`).join('<br>')}</div>
        ${r.signa ? `<div class="sg">S. ${esc(r.signa)}</div>` : ''}
        <div>Пациент: <b>${esc(r.patient)}</b></div>
        <div class="row"><span>Пригот.: ${fmtDate(r.prepared_at ? ymd(new Date(r.prepared_at)) : today())}</span>
          <span>Годна до: <b>${fmtDate(r.expiry) || '________'}</b></span></div>
        ${r.prepared_by ? `<div>Приготвил: ${esc(r.prepared_by)}${r.batch ? ` · партида ${esc(r.batch)}` : ''}</div>` : ''}
      </div>`);
  }

  function openBook() {
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    $('#dlgBody').innerHTML = `
      <h3 tabindex="-1" autofocus>📖 Рецептурна книга</h3>
      <p class="muted" style="margin-top:-6px">Дневник на приготвените лекарствени форми за печат.</p>
      <label class="f">Месец</label>
      <input type="month" id="bMonth" value="${month}">
      <label class="nzok-toggle"><input type="checkbox" id="bAll"> Включи и неприготвените (приети / отказани)</label>
      <footer>
        <button class="btn" type="button" id="bClose">Затвори</button>
        <button class="btn primary" type="button" id="bPrint">🖨️ Печат</button>
      </footer>`;
    $('#bClose').onclick = () => $('#dlg').close();
    $('#bPrint').onclick = async () => {
      const m = $('#bMonth').value;
      const all = await fetchAll('extempore', 'id', true).catch(err => { toast(err.message); return null; });
      if (!all) return;
      const rows = all.filter(r => (r.date || '').startsWith(m) && ($('#bAll').checked || r.status === 'prepared' || r.status === 'dispensed'));
      const [y, mm] = m.split('-');
      printWindow(`Рецептурна книга ${mm}.${y}`, `
        h1{font-size:17px;margin:0 0 8px} table{width:100%;border-collapse:collapse}
        th,td{border:1px solid #000;padding:3px 4px;vertical-align:top;font-size:11px} th{background:#eee}
        @page{size:A4 landscape;margin:10mm}`, `
        <h1>Рецептурна книга – магистрални и фармакопейни лекарствени форми · ${MONTHS[Number(mm) - 1]} ${y}</h1>
        <table><thead><tr><th>№</th><th>Дата</th><th>Вид</th><th>№ рецепта</th><th>Лекар / УИН</th><th>Пациент</th>
          <th>Наименование, форма</th><th>Състав</th><th>Кол.</th><th>Приготвил / проверил</th><th>Партида</th><th>Годна до</th><th>Отпусната</th><th>Цена, €</th></tr></thead>
        <tbody>${rows.map(r => `<tr><td>${r.id}</td><td>${fmtDate(r.date)}</td><td>${esc(KINDS[r.kind])}</td><td>${esc(r.rx_number)}</td>
          <td>${esc(r.doctor)}${r.doctor_uin ? `<br>${esc(r.doctor_uin)}` : ''}</td><td>${esc(r.patient)}</td>
          <td>${esc(r.name)}${r.form ? `<br>${esc(r.form)}` : ''}</td>
          <td>${(r.ingredients || []).map(i => `${esc(i.substance)} ${esc(i.qty)} ${esc(i.unit)}`).join('<br>')}</td>
          <td>${esc(r.total_qty)}</td><td>${esc(r.prepared_by)}${r.checked_by ? ` / ${esc(r.checked_by)}` : ''}</td><td>${esc(r.batch)}</td>
          <td>${fmtDate(r.expiry)}</td><td>${r.dispensed_at ? fmtDate(ymd(new Date(r.dispensed_at))) : (r.status === 'cancelled' ? 'отказана' : '')}</td>
          <td>${esc(r.price)}</td></tr>`).join('') || '<tr><td colspan="14">Няма записи за този месец.</td></tr>'}</tbody></table>`);
    };
    if (!$('#dlg').open) $('#dlg').showModal();
  }

  async function exportCsv() {
    try {
      const all = await fetchAll('extempore', 'id', true);
      const head = ['№', 'Дата', 'Вид', '№ рецепта', 'Лекар', 'УИН', 'Пациент', 'Телефон', 'Лекарствена форма', 'Наименование', 'Състав',
        'Общо количество', 'Signa', 'Статус', 'Готова за', 'Приготвил', 'Проверил', 'Партида', 'Годна до', 'Отпусната', 'Цена (€)', 'Бележка', 'Приел'];
      const lines = all.map(r => [r.id, fmtDate(r.date), KINDS[r.kind], r.rx_number, r.doctor, r.doctor_uin, r.patient, r.phone, r.form, r.name,
        ingText(r), r.total_qty, r.signa, ST[r.status], fmtDate(r.due), r.prepared_by, r.checked_by, r.batch, fmtDate(r.expiry),
        r.dispensed_at ? new Date(r.dispensed_at).toLocaleString('bg-BG') : '', r.price, r.note, r.created_by].map(csvCell).join(';'));
      download(`ekstemporalni-${today()}.csv`, '﻿' + [head.join(';'), ...lines].join('\r\n'), 'text/csv;charset=utf-8');
    } catch (err) { toast(err.message); }
  }

  // ---------- Живи промени от другите компютри ----------
  function onChanged(r) {
    if (!r) return;
    const old = list.find(x => x.id === r.id);
    if (old && old.updated_at === r.updated_at) return;
    upsert(r);
    if (view === 'ex') render();
    else { const open = list.filter(x => x.status === 'new').length; $('#cEx').textContent = open ? `(${open})` : ''; }
    if (r.updated_by !== myName) {
      if (!old) { beep(); toast(`🧪 Нова рецепта: ${r.name} (${r.patient})`); }
      else toast(`🧪 №${r.id} ${r.name} → ${ST[r.status]} (${r.updated_by})`);
      if (openId === r.id) openDetail(r.id);
    }
  }

  $('#dlg').addEventListener('close', () => { openId = null; });

  return { render, load, onChanged, isLoaded: () => loaded };
})();
