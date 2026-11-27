import { rows } from "../supabase.js";
import { store, methods } from "../store.js";
import { $, esc, money, dateKey, dateStr, monthStart, bars, sum, toast, errMsg, VEHICLES } from "../utils.js";

const group = (arr, key, val) => {
  const m = new Map();
  for (const x of arr) {
    const k = key(x);
    const g = m.get(k) || { label: k, value: 0, n: 0 };
    g.value += val(x);
    g.n++;
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.value - a.value);
};

export function renderReports(el) {
  el.innerHTML = `<div class="row between wrap"><h2>Reportes</h2>
    <div class="row wrap">
      <button class="btn sm ghost" data-range="today">Hoy</button>
      <button class="btn sm ghost" data-range="7">7 días</button>
      <button class="btn sm ghost" data-range="month">Este mes</button>
      <input type="date" id="r-from" value="${monthStart()}"><input type="date" id="r-to" value="${dateKey()}">
      <button class="btn primary sm" id="r-go">Ver</button></div></div>
    <div id="r-body"></div>`;
  const out = $("#r-body", el);

  async function load() {
    const from = $("#r-from", el).value, to = $("#r-to", el).value;
    if (!from || !to || from > to) return toast("Rango de fechas inválido", "err");
    out.innerHTML = `<div class="spinner"></div>`;
    try {
      const range = (q) => q.eq("lavadero_id", store.lid).gte("date_key", from).lte("date_key", to);
      const [os, es] = await Promise.all([rows("orders", range), rows("expenses", range)]);
      const all = os.filter((o) => o.status !== "cancelado");
      const cancelled = os.length - all.length;
      const paid = all.filter((o) => o.status === "cobrado");
      const exp = sum(es, (x) => x.amount);
      const revenue = sum(paid, (o) => o.total);
      const commissions = sum(all.filter((o) => o.status === "listo" || o.status === "cobrado"), (o) => o.commission);
      const courtesies = all.filter((o) => o.courtesy === "aprobada");
      const pendingCharge = all.filter((o) => o.status !== "cobrado" && o.courtesy !== "aprobada");

      const byDay = group(all, (o) => o.dateKey, (o) => (o.status === "cobrado" ? o.total : 0)).sort((a, b) => a.label.localeCompare(b.label))
        .map((g) => ({ ...g, label: dateStr(g.label), extra: `${g.n} serv.` }));
      const byMethod = methods().map((m) => ({ label: m, value: sum(paid, (o) => sum((o.payments || []).filter((p) => p.method === m), (p) => p.amount)) }))
        .filter((r) => r.value).sort((a, b) => b.value - a.value);
      const byType = group(all, (o) => `${VEHICLES[o.vehicleType]?.icon || ""} ${VEHICLES[o.vehicleType]?.label || o.vehicleType}`, () => 1);
      const bySvc = group(paid, (o) => `${o.serviceName} (${VEHICLES[o.vehicleType]?.label || ""})`, (o) => o.total).map((g) => ({ ...g, extra: `${g.n}` }));
      const byWasher = group(all.filter((o) => o.status === "listo" || o.status === "cobrado"), (o) => o.washerName, (o) => o.commission)
        .map((g) => ({ ...g, extra: `${g.n} serv.` }));
      const byHour = group(all, (o) => String(new Date(o.createdMs).getHours()).padStart(2, "0") + ":00", () => 1).sort((a, b) => a.label.localeCompare(b.label));
      const topClients = group(all.filter((o) => o.clientKey), (o) => `${o.plate || ""} ${o.clientName || ""}`.trim(), () => 1).slice(0, 10);

      out.innerHTML = `
        <div class="kpis">
          <div class="kpi good"><span>Ingresos cobrados</span><b>${money(revenue)}</b><small>${paid.length} servicios</small></div>
          <div class="kpi"><span>Ticket promedio</span><b>${money(paid.length ? revenue / paid.length : 0)}</b></div>
          <div class="kpi"><span>Comisiones lavadores</span><b>${money(commissions)}</b></div>
          <div class="kpi"><span>Egresos</span><b>${money(exp)}</b></div>
          <div class="kpi good"><span>Utilidad aprox.</span><b>${money(revenue - commissions - exp)}</b><small>ingresos − comisiones − egresos</small></div>
          <div class="kpi"><span>Cortesías</span><b>${courtesies.length}</b><small>${money(sum(courtesies, (o) => o.price))} regalados</small></div>
        </div>
        ${pendingCharge.length ? `<p class="tag warn">⚠ ${pendingCharge.length} servicio(s) del periodo aún sin cobrar (${money(sum(pendingCharge, (o) => o.price))}).</p>` : ""}
        ${cancelled ? `<p class="small muted">${cancelled} servicio(s) anulados no se cuentan.</p>` : ""}
        <div class="grid2 top">
          <section class="panel"><h3>Ingresos por día</h3>${bars(byDay)}</section>
          <section class="panel"><h3>Por medio de pago</h3>${bars(byMethod)}</section>
          <section class="panel"><h3>Servicios más vendidos</h3>${bars(bySvc)}</section>
          <section class="panel"><h3>Comisiones por lavador</h3>${bars(byWasher)}</section>
          <section class="panel"><h3>Tipo de vehículo</h3>${bars(byType, { fmtVal: (v) => v })}</section>
          <section class="panel"><h3>Hora de llegada</h3>${bars(byHour, { fmtVal: (v) => v })}</section>
          <section class="panel"><h3>Clientes más frecuentes</h3>${bars(topClients, { fmtVal: (v) => `${v} visitas` })}</section>
        </div>`;
    } catch (e) {
      out.innerHTML = "";
      toast(errMsg(e), "err");
    }
  }

  el.addEventListener("click", (e) => {
    const r = e.target.dataset.range;
    if (r) {
      const to = new Date();
      const from = r === "today" ? to : r === "7" ? new Date(Date.now() - 6 * 864e5) : new Date(to.getFullYear(), to.getMonth(), 1);
      $("#r-from", el).value = dateKey(from);
      $("#r-to", el).value = dateKey(to);
      load();
    }
    if (e.target.id === "r-go") load();
  });
  load();
}
