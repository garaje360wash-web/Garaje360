import { rows, rpc, live } from "../supabase.js";
import { store, onChange, isOwner, save, defaultPct, activeWashers } from "../store.js";
import {
  $, esc, money, dateKey, dateStr, timeStr, parseMoney, moneyInput, modal, confirmBox, toast, errMsg, redraw, sum, monthStart,
} from "../utils.js";

const validPin = (p) => /^\d{5}$/.test(p);

export function renderTeam(el) {
  const owner = isOwner();
  let vales = [], cashiers = [], invites = [], settlements = [];
  const unsubs = [];
  const onErr = (e) => toast(errMsg(e), "err");
  const chan = `lavadero_id=eq.${store.lid}`;

  el.innerHTML = `<div id="tbody"></div>
    ${owner ? `<section class="panel"><h3>💰 Liquidación de lavadores</h3>
      <div class="row wrap">
        <select id="liq-w"></select>
        <label class="inline">Desde <input type="date" id="liq-from" value="${monthStart()}"></label>
        <label class="inline">Hasta <input type="date" id="liq-to" value="${dateKey()}"></label>
        <button class="btn primary" id="liq-calc">Calcular</button>
      </div>
      <div id="liq-result"></div>
      <h4>Últimas liquidaciones</h4><div id="liq-hist"></div></section>` : ""}`;
  const body = $("#tbody", el);

  unsubs.push(live("vales", { eq: { lavaderoId: store.lid, settled: false }, channelFilter: chan }, (l) => { vales = l; draw(); }, onErr));
  if (owner) {
    unsubs.push(
      live("profiles", { eq: { lavaderoId: store.lid, role: "cashier" }, channelFilter: chan, key: (r) => r.userId }, (l) => { cashiers = l; draw(); }, onErr),
      live("invites", { eq: { lavaderoId: store.lid, used: false } }, (l) => { invites = l; draw(); }, onErr),
      live("settlements", { eq: { lavaderoId: store.lid }, channelFilter: chan }, (l) => {
        settlements = l.sort((a, b) => b.createdMs - a.createdMs).slice(0, 20);
        drawHist();
      }, onErr)
    );
  }

  function draw() {
    const today = dateKey();
    const orders = [...store.orders.values()].filter((o) => o.dateKey === today && o.status !== "cancelado");
    const washers = [...store.washers].sort((a, b) => (b.active - a.active) || a.name.localeCompare(b.name));
    redraw(body, `
      <section class="panel">
        <div class="row between"><h3>🧽 Lavadores</h3>${owner ? `<button class="btn primary sm" id="add-washer">+ Agregar lavador</button>` : ""}</div>
        ${owner ? `<p class="small muted">Los lavadores entran en la pestaña <b>Lavador</b> con el código <b class="code">${esc(store.lav?.code)}</b> y su PIN de 5 dígitos.</p>` : ""}
        <div class="scroll"><table class="tbl">
          <tr><th>Nombre</th><th class="r">Hoy</th><th class="r">Ganado hoy</th><th class="r">Vales pend.</th><th class="r">Comisión</th>${owner ? "<th></th>" : ""}</tr>
          ${washers.map((w) => {
            const mine = orders.filter((o) => o.washerId === w.id);
            const done = mine.filter((o) => o.status === "listo" || o.status === "cobrado");
            const pv = sum(vales.filter((v) => v.washerId === w.id), (v) => v.amount);
            return `<tr class="${w.active ? "" : "off"}"><td>${esc(w.name)} ${w.active ? "" : '<span class="tag muted">inactivo</span>'}</td>
              <td class="r">${done.length}/${mine.length}</td><td class="r">${money(sum(done, (o) => o.commission))}</td>
              <td class="r">${pv ? money(pv) : "—"}</td>
              <td class="r">${w.commissionPct ?? defaultPct()}%</td>
              ${owner ? `<td class="r nowrap">
                <button class="btn xs ghost" data-edit="${w.id}">Editar</button>
                <button class="btn xs ghost" data-pin="${w.id}">PIN</button>
                <button class="btn xs ghost" data-toggle="${w.id}">${w.active ? "Desactivar" : "Activar"}</button></td>` : ""}</tr>`;
          }).join("") || `<tr><td colspan="6" class="muted">Aún no hay lavadores.</td></tr>`}
        </table></div>
      </section>

      <section class="panel">
        <h3>🎟️ Vales (adelantos)</h3>
        <p class="small muted">Un vale es dinero que se le entrega al lavador del cajón; se descuenta en su liquidación.</p>
        <div class="row wrap">
          <select id="vale-w">${activeWashers().map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join("")}</select>
          <input id="vale-amount" inputmode="numeric" placeholder="Valor" class="w120">
          <input id="vale-note" placeholder="Nota (opcional)">
          <button class="btn" id="add-vale">Registrar vale</button>
        </div>
        <table class="tbl">${[...vales].sort((a, b) => b.createdMs - a.createdMs).map((v) => `<tr>
          <td>${esc(v.washerName)} <small class="muted">${dateStr(v.dateKey)} ${esc(v.note || "")}</small></td>
          <td class="r">${money(v.amount)} ${owner ? `<button class="btn xs ghost" data-del-vale="${v.id}">✕</button>` : ""}</td></tr>`).join("") || `<tr><td class="muted">No hay vales pendientes.</td></tr>`}</table>
      </section>

      ${owner ? `<section class="panel">
        <div class="row between"><h3>🧾 Cajeros</h3><button class="btn sm" id="add-cashier">+ Invitar cajero</button></div>
        <table class="tbl">${cashiers.map((u) => `<tr class="${u.active ? "" : "off"}"><td>${esc(u.name)} <small class="muted">${esc(u.email)}</small></td>
          <td class="r"><button class="btn xs ghost" data-cashier="${u.userId}" data-on="${u.active ? 1 : 0}">${u.active ? "Desactivar" : "Activar"}</button></td></tr>`).join("")}
          ${invites.map((i) => `<tr><td>${esc(i.name)} <small class="muted">${esc(i.email)} · invitación pendiente</small></td>
          <td class="r"><button class="btn xs ghost" data-del-inv="${i.id}">Cancelar</button></td></tr>`).join("")}
          ${!cashiers.length && !invites.length ? `<tr><td class="muted">Sin cajeros. El dueño puede hacer todo.</td></tr>` : ""}</table>
      </section>` : ""}`);
    const va = $("#vale-amount", body);
    if (va) moneyInput(va);
    const ls = $("#liq-w", el);
    if (ls && !ls.matches(":focus")) {
      const cur = ls.value;
      ls.innerHTML = store.washers.map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join("");
      if (cur) ls.value = cur;
    }
  }

  function drawHist() {
    const h = $("#liq-hist", el);
    if (!h) return;
    h.innerHTML = `<table class="tbl small">${settlements.map((s) => `<tr><td>${esc(s.washerName)}</td>
      <td>${dateStr(s.fromDate)} → ${dateStr(s.toDate)}</td><td class="r">${s.count} serv.</td>
      <td class="r">${money(s.commission)} − ${money(s.valesTotal)}</td><td class="r"><b>${money(s.net)}</b></td></tr>`).join("") || `<tr><td class="muted">Ninguna todavía.</td></tr>`}</table>`;
  }

  // ---------- Acciones ----------
  function addWasher() {
    const m = modal(`<h3>Nuevo lavador</h3>
      <label>Nombre<input id="nw-name" required></label>
      <label>PIN de 5 dígitos<input id="nw-pin" inputmode="numeric" maxlength="5" placeholder="Ej: 48213"></label>
      <label>Comisión % <small class="muted">(vacío = ${defaultPct()}% general)</small><input id="nw-pct" inputmode="numeric"></label>
      <div class="row end"><button class="btn ghost" data-close>Cancelar</button><button class="btn primary" id="nw-ok">Crear</button></div>`);
    $("#nw-ok", m.el).onclick = async (e) => {
      const name = $("#nw-name", m.el).value.trim();
      const pin = $("#nw-pin", m.el).value.trim();
      const pctRaw = $("#nw-pct", m.el).value.trim();
      if (!name) return toast("Escribe el nombre", "err");
      if (!validPin(pin)) return toast("El PIN debe tener 5 números", "err");
      e.target.disabled = true;
      try {
        await rpc("create_washer", { p_name: name, p_pin: pin, p_pct: pctRaw === "" ? null : Number(pctRaw) });
        toast(`${name} creado. PIN: ${pin}`);
        m.close();
      } catch (err) {
        toast(errMsg(err), "err");
        e.target.disabled = false;
      }
    };
  }

  function changePin(w) {
    const m = modal(`<h3>Nuevo PIN para ${esc(w.name)}</h3>
      <label>PIN de 5 dígitos<input id="cp-pin" inputmode="numeric" maxlength="5"></label>
      <p class="small muted">Se cerrará la sesión del lavador en todos sus dispositivos.</p>
      <div class="row end"><button class="btn ghost" data-close>Cancelar</button><button class="btn primary" id="cp-ok">Guardar</button></div>`);
    $("#cp-ok", m.el).onclick = async (e) => {
      const pin = $("#cp-pin", m.el).value.trim();
      if (!validPin(pin)) return toast("El PIN debe tener 5 números", "err");
      e.target.disabled = true;
      try {
        await rpc("set_washer_pin", { p_washer: w.id, p_pin: pin });
        toast(`PIN actualizado: ${pin}`);
        m.close();
      } catch (err) {
        toast(errMsg(err), "err");
        e.target.disabled = false;
      }
    };
  }

  function editWasher(w) {
    const m = modal(`<h3>Editar ${esc(w.name)}</h3>
      <label>Nombre<input id="ew-name" value="${esc(w.name)}"></label>
      <label>Comisión % <small class="muted">(vacío = ${defaultPct()}% general)</small><input id="ew-pct" inputmode="numeric" value="${w.commissionPct ?? ""}"></label>
      <div class="row end"><button class="btn ghost" data-close>Cancelar</button><button class="btn primary" id="ew-ok">Guardar</button></div>`);
    $("#ew-ok", m.el).onclick = () => {
      const pct = $("#ew-pct", m.el).value.trim();
      const name = $("#ew-name", m.el).value.trim() || w.name;
      save({ kind: "update", table: "washers", match: { id: w.id }, values: { name, commissionPct: pct === "" ? null : Number(pct) } }, "Guardado");
      m.close();
    };
  }

  function addCashier() {
    const m = modal(`<h3>Invitar cajero</h3>
      <label>Nombre<input id="nc-name"></label>
      <label>Correo<input id="nc-email" type="email"></label>
      <p class="small muted">El cajero entra a la página, toca <b>Crear cuenta</b> con este mismo correo y, al confirmarlo,
        queda unido a tu lavadero. Puede registrar, cobrar, manejar la caja y los vales; no ve reportes ni ajustes.</p>
      <div class="row end"><button class="btn ghost" data-close>Cancelar</button><button class="btn primary" id="nc-ok">Invitar</button></div>`);
    $("#nc-ok", m.el).onclick = async (e) => {
      const name = $("#nc-name", m.el).value.trim();
      const email = $("#nc-email", m.el).value.trim().toLowerCase();
      if (!name || !/^\S+@\S+\.\S+$/.test(email)) return toast("Escribe nombre y correo válido", "err");
      e.target.disabled = true;
      try {
        await save({ kind: "insert", table: "invites", values: { lavaderoId: store.lid, name, email } });
        invites = (await rows("invites", (q) => q.eq("lavadero_id", store.lid).eq("used", false)));
        draw();
        toast(`Invitación creada para ${email}`);
        m.close();
      } catch {
        e.target.disabled = false;
      }
    };
  }

  let liq = null;
  async function calcLiq() {
    const wid = $("#liq-w", el).value;
    const from = $("#liq-from", el).value;
    const to = $("#liq-to", el).value;
    const out = $("#liq-result", el);
    if (!wid || !from || !to) return;
    out.innerHTML = `<div class="spinner"></div>`;
    try {
      const orders = (await rows("orders", (q) => q.eq("lavadero_id", store.lid).eq("washer_id", wid)
        .gte("date_key", from).lte("date_key", to).in("status", ["listo", "cobrado"]).is("settlement_id", null)))
        .sort((a, b) => a.createdMs - b.createdMs);
      const wv = vales.filter((v) => v.washerId === wid);
      const w = store.washers.find((x) => x.id === wid);
      const commission = sum(orders, (o) => o.commission);
      const valesTotal = sum(wv, (v) => v.amount);
      liq = { w, from, to, net: commission - valesTotal };
      out.innerHTML = `
        <div class="kpis">
          <div class="kpi"><span>Servicios</span><b>${orders.length}</b></div>
          <div class="kpi"><span>Comisiones</span><b>${money(commission)}</b></div>
          <div class="kpi"><span>Vales a descontar</span><b>${money(valesTotal)}</b></div>
          <div class="kpi good"><span>Neto a pagar</span><b>${money(liq.net)}</b></div>
        </div>
        <details><summary>Ver detalle</summary><table class="tbl small">${orders.map((o) => `<tr><td>${dateStr(o.dateKey)} ${timeStr(o.createdMs)}</td>
          <td>${esc(o.plate || o.clientName)}</td><td>${esc(o.serviceName)}</td><td class="r">${money(o.price)} × ${o.commissionPct}%</td><td class="r">${money(o.commission)}</td></tr>`).join("")}
          ${wv.map((v) => `<tr><td>${dateStr(v.dateKey)}</td><td colspan="3">Vale ${esc(v.note || "")}</td><td class="r">−${money(v.amount)}</td></tr>`).join("")}</table></details>
        ${orders.length || wv.length ? `<button class="btn success" id="liq-save">Registrar liquidación (pagado ${money(liq.net)})</button>` : `<p class="muted">Nada pendiente por liquidar en ese periodo.</p>`}`;
    } catch (err) {
      out.innerHTML = "";
      toast(errMsg(err), "err");
    }
  }

  async function saveLiq() {
    if (!liq) return;
    if (!(await confirmBox(`¿Registrar el pago de ${money(liq.net)} a ${liq.w.name}? Los servicios y vales quedarán marcados como liquidados.`, "Registrar", false))) return;
    try {
      const r = await rpc("register_settlement", { p_washer: liq.w.id, p_from: liq.from, p_to: liq.to, p_by: store.profile.name });
      toast(`Liquidación registrada: ${money(r.net)}`);
      $("#liq-result", el).innerHTML = "";
      liq = null;
    } catch (err) {
      toast(errMsg(err), "err");
    }
  }

  el.addEventListener("click", async (e) => {
    const t = e.target;
    const w = (id) => store.washers.find((x) => x.id === id);
    if (t.id === "add-washer") addWasher();
    if (t.id === "add-cashier") addCashier();
    if (t.id === "liq-calc") calcLiq();
    if (t.id === "liq-save") saveLiq();
    if (t.dataset.edit) editWasher(w(t.dataset.edit));
    if (t.dataset.pin) changePin(w(t.dataset.pin));
    if (t.dataset.toggle) {
      const x = w(t.dataset.toggle);
      save({ kind: "update", table: "washers", match: { id: x.id }, values: { active: !x.active } }, x.active ? `${x.name} desactivado` : `${x.name} activado`);
    }
    if (t.dataset.cashier) {
      const active = t.dataset.on !== "1";
      cashiers = cashiers.map((c) => (c.userId === t.dataset.cashier ? { ...c, active } : c));
      draw();
      save({ kind: "update", table: "profiles", match: { userId: t.dataset.cashier }, values: { active } });
    }
    if (t.dataset.delInv) {
      invites = invites.filter((i) => i.id !== t.dataset.delInv);
      draw();
      save({ kind: "delete", table: "invites", match: { id: t.dataset.delInv } });
    }
    if (t.id === "add-vale") {
      const x = w($("#vale-w", body).value);
      const amount = parseMoney($("#vale-amount", body).value);
      if (!x || !amount) return toast("Elige lavador y valor", "err");
      const v = {
        id: crypto.randomUUID(), lavaderoId: store.lid, washerId: x.id, washerName: x.name, amount,
        note: $("#vale-note", body).value.trim(), dateKey: dateKey(), createdMs: Date.now(), createdBy: store.profile.name, settled: false,
      };
      vales = [...vales, v];
      $("#vale-amount", body).value = "";
      $("#vale-note", body).value = "";
      draw();
      save({ kind: "insert", table: "vales", values: v }, `Vale de ${money(amount)} para ${x.name}`);
    }
    if (t.dataset.delVale && (await confirmBox("¿Eliminar este vale?", "Eliminar"))) {
      vales = vales.filter((v) => v.id !== t.dataset.delVale);
      draw();
      save({ kind: "delete", table: "vales", match: { id: t.dataset.delVale } });
    }
  });

  draw();
  drawHist();
  const off = onChange(draw);
  return () => { off(); unsubs.forEach((u) => u()); };
}
