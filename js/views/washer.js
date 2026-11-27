import { live, write } from "../supabase.js";
import { store } from "../store.js";
import { esc, money, dateKey, dateStr, elapsed, timeStr, VEHICLES, sum, toast, errMsg } from "../utils.js";

// Portal del lavador: ve sus vehículos, lo que lleva ganado hoy y sus vales.
export function renderWasher(el) {
  const wid = store.profile.washerId;
  let orders = [], vales = [], settlements = [];
  let day = dateKey();
  const onErr = (e) => toast(errMsg(e), "err");
  const chan = `washer_id=eq.${wid}`;
  const subOrders = () => live("orders", { eq: { washerId: wid, dateKey: day }, channelFilter: chan }, (l) => { orders = l; draw(); }, onErr);
  let unOrders = subOrders();
  const unsubs = [
    live("vales", { eq: { washerId: wid }, channelFilter: chan }, (l) => { vales = l; draw(); }, onErr),
    live("settlements", { eq: { washerId: wid }, channelFilter: chan }, (l) => { settlements = l; draw(); }, onErr),
  ];
  const setStatus = (id, values, msg) => {
    orders = orders.map((o) => (o.id === id ? { ...o, ...values } : o));
    draw();
    write({ kind: "update", table: "orders", match: { id }, values })
      .then((ok) => msg && toast(ok ? msg : "Guardado sin conexión; se enviará al volver el internet", ok ? "ok" : "warn"))
      .catch(onErr);
  };

  function draw() {
    const active = orders.filter((o) => o.status === "cola" || o.status === "lavando").sort((a, b) => a.createdMs - b.createdMs);
    const done = orders.filter((o) => o.status === "listo" || o.status === "cobrado").sort((a, b) => (b.doneMs || 0) - (a.doneMs || 0));
    const earned = sum(done, (o) => o.commission);
    const pv = vales.filter((v) => !v.settled);
    const last = settlements.sort((a, b) => b.createdMs - a.createdMs).slice(0, 5);
    el.innerHTML = `
      <h2>Hola, ${esc(store.profile.name)} 👋</h2>
      <div class="kpis">
        <div class="kpi good"><span>Ganado hoy</span><b>${money(earned)}</b><small>${done.length} lavados</small></div>
        <div class="kpi"><span>Por lavar</span><b>${active.length}</b></div>
        <div class="kpi"><span>Vales pendientes</span><b>${money(sum(pv, (v) => v.amount))}</b></div>
      </div>
      <section class="panel"><h3>Mis vehículos</h3>
        ${active.map((o) => `<div class="card order big-card">
          <div class="row between"><span class="plate">${VEHICLES[o.vehicleType]?.icon || ""} ${esc(o.plate || o.clientName || "Bicicleta")}</span>
            <span class="tag ${o.status === "lavando" ? "ok" : ""}">${o.status === "lavando" ? "Lavando " + elapsed(o.startedMs) : "En cola " + elapsed(o.createdMs)}</span></div>
          <div>${esc(o.serviceName)}</div>${o.notes ? `<div class="small muted">📝 ${esc(o.notes)}</div>` : ""}
          ${o.status === "cola"
            ? `<button class="btn primary block big" data-start="${o.id}">▶ Empezar a lavar</button>`
            : `<button class="btn success block big" data-done="${o.id}">✔ Terminé</button>`}
        </div>`).join("") || `<p class="empty">No tienes vehículos asignados ahora.</p>`}
      </section>
      <section class="panel"><h3>Lavados de hoy</h3>
        <table class="tbl">${done.map((o) => `<tr><td>${timeStr(o.doneMs)}</td><td>${esc(o.plate || o.clientName)}</td><td>${esc(o.serviceName)}</td><td class="r">${money(o.commission)}</td></tr>`).join("") || `<tr><td class="muted">Aún nada.</td></tr>`}</table>
      </section>
      <section class="panel"><h3>Mis vales</h3>
        <table class="tbl">${pv.map((v) => `<tr><td>${dateStr(v.dateKey)} <small class="muted">${esc(v.note || "")}</small></td><td class="r">${money(v.amount)}</td></tr>`).join("") || `<tr><td class="muted">No tienes vales pendientes.</td></tr>`}</table>
      </section>
      <section class="panel"><h3>Mis liquidaciones</h3>
        <table class="tbl small">${last.map((s) => `<tr><td>${dateStr(s.fromDate)} → ${dateStr(s.toDate)}</td><td class="r">${s.count} serv.</td><td class="r"><b>${money(s.net)}</b></td></tr>`).join("") || `<tr><td class="muted">Todavía ninguna.</td></tr>`}</table>
      </section>`;
  }

  el.addEventListener("click", (e) => {
    const s = e.target.closest("[data-start]"), d = e.target.closest("[data-done]");
    if (s) setStatus(s.dataset.start, { status: "lavando", startedMs: Date.now() });
    if (d) setStatus(d.dataset.done, { status: "listo", doneMs: Date.now() }, "¡Listo! Avisamos a caja.");
  });

  draw();
  const t = setInterval(() => {
    if (dateKey() !== day) { day = dateKey(); unOrders(); unOrders = subOrders(); }
    draw();
  }, 30000);
  return () => { clearInterval(t); unOrders(); unsubs.forEach((u) => u()); };
}
