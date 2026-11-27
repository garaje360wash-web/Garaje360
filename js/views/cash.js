import { live } from "../supabase.js";
import { store, isOwner, save, methods, CASH } from "../store.js";
import { $, esc, money, dateKey, dateStr, timeStr, parseMoney, fmtInput, moneyInput, redraw, sum, toast, confirmBox, errMsg, EXPENSE_CATS, catOf, INSUMOS_SUGERIDOS } from "../utils.js";

export function renderCash(el) {
  let date = dateKey();
  let unsubs = [];
  const data = { orders: [], expenses: [], vales: [], close: null };

  el.innerHTML = `<div class="row between wrap"><h2>Caja</h2>
    <input type="date" id="cdate" value="${date}" max="${date}"></div><div id="cbody"></div>`;
  const body = $("#cbody", el);
  const onErr = (e) => toast(errMsg(e), "err");
  const ccMatch = () => ({ lavaderoId: store.lid, dateKey: date });
  const setClose = (values) => save({ kind: "upsert", table: "cash_closes", onConflict: "lavadero_id,date_key", values: { ...ccMatch(), ...values } });

  function subscribe() {
    unsubs.forEach((u) => u());
    const chan = `lavadero_id=eq.${store.lid}`;
    unsubs = [
      live("orders", { eq: { lavaderoId: store.lid, paidDateKey: date }, channelFilter: chan }, (l) => { data.orders = l; draw(); }, onErr),
      live("expenses", { eq: { lavaderoId: store.lid, dateKey: date }, channelFilter: chan }, (l) => { data.expenses = l; draw(); }, onErr),
      live("vales", { eq: { lavaderoId: store.lid, dateKey: date }, channelFilter: chan }, (l) => { data.vales = l; draw(); }, onErr),
      live("cash_closes", { eq: ccMatch(), channelFilter: chan, key: (r) => r.dateKey }, ([c]) => { data.close = c || null; draw(); }, onErr),
    ];
  }

  function calc() {
    const paid = data.orders.filter((o) => o.status === "cobrado");
    const byMethod = Object.fromEntries(methods().map((m) => [m, 0]));
    for (const o of paid) for (const p of o.payments || []) byMethod[p.method] = (byMethod[p.method] || 0) + p.amount;
    const sales = sum(paid, (o) => o.total);
    const cashSales = byMethod[CASH] || 0;
    const exp = sum(data.expenses.filter((x) => x.paidCash !== false), (x) => x.amount); // solo lo que salió del cajón
    const vales = sum(data.vales, (x) => x.amount);
    const base = Number(data.close?.base) || 0;
    return { paid, byMethod, sales, cashSales, exp, vales, base, expected: base + cashSales - exp - vales };
  }

  function draw() {
    const c = calc();
    const closed = data.close?.closed;
    const courtesies = c.paid.filter((o) => o.courtesy === "aprobada").length;
    redraw(body, `
      <div class="kpis">
        <div class="kpi"><span>Ventas</span><b>${money(c.sales)}</b><small>${c.paid.length} servicios${courtesies ? ` · ${courtesies} cortesías` : ""}</small></div>
        <div class="kpi"><span>Gastos + vales</span><b>${money(c.exp + c.vales)}</b></div>
        <div class="kpi good"><span>Efectivo esperado en el cajón</span><b>${money(c.expected)}</b></div>
      </div>

      <div class="grid2 top">
        <section class="panel">
          <h3>Por medio de pago</h3>
          <table class="tbl">${Object.entries(c.byMethod).map(([m, v]) => `<tr><td>${esc(m)}</td><td class="r">${money(v)}</td></tr>`).join("")}
            <tr class="total"><td>Total</td><td class="r">${money(c.sales)}</td></tr></table>
          <h3>Cálculo del efectivo</h3>
          <table class="tbl">
            <tr><td>Base inicial</td><td class="r">
              <input id="base" data-fresh inputmode="numeric" class="inline-money" value="${fmtInput(c.base)}" ${closed ? "disabled" : ""}></td></tr>
            <tr><td>+ Ventas en efectivo</td><td class="r">${money(c.cashSales)}</td></tr>
            <tr><td>− Gastos de caja</td><td class="r">${money(c.exp)}</td></tr>
            <tr><td>− Vales a lavadores</td><td class="r">${money(c.vales)}</td></tr>
            <tr class="total"><td>= Efectivo esperado</td><td class="r">${money(c.expected)}</td></tr>
          </table>
          ${closed ? `
            <div class="closed-box ${data.close.diff === 0 ? "ok" : "bad"}">
              <b>Caja cerrada</b> por ${esc(data.close.closedBy)} a las ${timeStr(data.close.closedMs)}<br>
              Contado: ${money(data.close.counted)} · Diferencia: <b>${data.close.diff > 0 ? "+" : ""}${money(data.close.diff)}</b>
              ${isOwner() ? `<br><button class="btn sm ghost" id="reopen">Reabrir caja</button>` : ""}
            </div>` : `
            <div class="row"><input id="counted" inputmode="numeric" placeholder="Efectivo contado"><button class="btn primary" id="close-cash">Cerrar caja</button></div>`}
        </section>

        <section class="panel">
          <h3>Gastos pagados de la caja</h3>
          ${closed ? "" : `<div class="row wrap"><select id="exp-cat">${Object.entries(EXPENSE_CATS).map(([k, c]) => `<option value="${k}">${c.icon} ${c.label}</option>`).join("")}</select>
            <input id="exp-concept" placeholder="Insumo o concepto" list="exp-sug"><datalist id="exp-sug">${INSUMOS_SUGERIDOS.map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
            <input id="exp-amount" inputmode="numeric" placeholder="Valor" class="w120"><button class="btn" id="add-exp">Agregar</button></div>`}
          <table class="tbl">${data.expenses.sort((a, b) => a.createdMs - b.createdMs).map((x) => `<tr class="${x.paidCash === false ? "off" : ""}"><td>${catOf(x).icon} ${esc(x.concept)} <small class="muted">${timeStr(x.createdMs)}${x.paidCash === false ? " · no salió de caja" : ""}</small></td>
            <td class="r">${money(x.amount)} ${isOwner() && !closed ? `<button class="btn xs ghost" data-del-exp="${x.id}">✕</button>` : ""}</td></tr>`).join("") || `<tr><td class="muted">Sin gastos · <a href="#/gastos">ver todos los gastos</a></td></tr>`}</table>
          <h3>Vales entregados</h3>
          <table class="tbl">${data.vales.map((v) => `<tr><td>${esc(v.washerName)} <small class="muted">${esc(v.note || "")}</small></td><td class="r">${money(v.amount)}</td></tr>`).join("") || `<tr><td class="muted">Sin vales · <a href="#/equipo">registrar vale</a></td></tr>`}</table>
          <h3>Cobros (${c.paid.length})</h3>
          <div class="scroll"><table class="tbl small">${c.paid.sort((a, b) => b.paidMs - a.paidMs).map((o) => `<tr>
            <td>${timeStr(o.paidMs)}</td><td>${esc(o.plate || o.clientName)}</td><td>${esc(o.serviceName)}</td>
            <td class="r">${esc((o.payments || []).map((p) => p.method).join("+") || "Cortesía")}</td><td class="r">${money(o.total)}</td></tr>`).join("")}</table></div>
        </section>
      </div>`);
    ["#base", "#counted", "#exp-amount"].forEach((s) => { const i = $(s, body); if (i && !i.dataset.m) { i.dataset.m = 1; moneyInput(i); } });
  }

  el.addEventListener("change", (e) => {
    if (e.target.id === "cdate") {
      date = e.target.value || dateKey();
      body.innerHTML = "";
      subscribe();
    }
    if (e.target.id === "base") {
      data.close = { ...(data.close || {}), base: parseMoney(e.target.value) };
      setClose({ base: data.close.base });
      draw();
    }
  });

  el.addEventListener("click", async (e) => {
    const id = e.target.id;
    if (id === "add-exp") {
      const concept = $("#exp-concept", body).value.trim();
      const amount = parseMoney($("#exp-amount", body).value);
      if (!concept || !amount) return toast("Escribe concepto y valor", "err");
      const x = { id: crypto.randomUUID(), lavaderoId: store.lid, category: $("#exp-cat", body).value, concept, amount, dateKey: date, paidCash: true, createdMs: Date.now(), createdBy: store.profile.name };
      data.expenses.push(x);
      draw();
      save({ kind: "insert", table: "expenses", values: x });
      $("#exp-concept", body).value = "";
      $("#exp-amount", body).value = "";
    }
    if (id === "close-cash") {
      const c = calc();
      const raw = $("#counted", body).value;
      if (!raw.trim()) return toast("Escribe cuánto efectivo contaste", "err");
      const counted = parseMoney(raw);
      const diff = counted - c.expected;
      if (!(await confirmBox(`Esperado ${money(c.expected)}, contado ${money(counted)}. Diferencia ${money(diff)}. ¿Cerrar la caja del ${dateStr(date)}?`, "Cerrar caja", false))) return;
      data.close = { ...(data.close || {}), closed: true, counted, diff, closedBy: store.profile.name, closedMs: Date.now() };
      draw();
      setClose({
        closed: true, base: c.base, counted, expected: c.expected, diff,
        sales: c.sales, cashSales: c.cashSales, byMethod: c.byMethod, expenses: c.exp, vales: c.vales,
        services: c.paid.length, closedMs: Date.now(), closedBy: store.profile.name,
      });
      toast("Caja cerrada");
    }
    if (id === "reopen") { data.close = { ...data.close, closed: false }; draw(); setClose({ closed: false }); }
    const del = e.target.closest("[data-del-exp]");
    if (del && (await confirmBox("¿Eliminar este egreso?", "Eliminar"))) {
      data.expenses = data.expenses.filter((x) => x.id !== del.dataset.delExp);
      draw();
      save({ kind: "delete", table: "expenses", match: { id: del.dataset.delExp } });
    }
  });

  subscribe();
  return () => unsubs.forEach((u) => u());
}
