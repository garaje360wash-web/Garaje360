import { rows } from "../supabase.js";
import { store, methods } from "../store.js";
import { $, esc, money, dateKey, dateStr, monthStart, bars, sum, toast, errMsg, VEHICLES, EXPENSE_CATS } from "../utils.js";

const addDays = (k, n) => { const [y, m, d] = k.split("-").map(Number); return dateKey(new Date(y, m - 1, d + n)); };
const daysBetween = (a, b) => Math.round((new Date(b + "T12:00") - new Date(a + "T12:00")) / 864e5);
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);
const delta = (now, before) => {
  const p = pct(now, before);
  return p === null ? `<small>periodo anterior: ${money(before)}</small>` : `<small class="${p >= 0 ? "up" : "down"}">${p >= 0 ? "▲" : "▼"} ${Math.abs(p)}% vs periodo anterior</small>`;
};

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
      const len = daysBetween(from, to) + 1;
      const pFrom = addDays(from, -len), pTo = addDays(from, -1);
      const prevRange = (q) => q.eq("lavadero_id", store.lid).gte("date_key", pFrom).lte("date_key", pTo);
      const [os, es, pos, pes] = await Promise.all([rows("orders", range), rows("expenses", range), rows("orders", prevRange), rows("expenses", prevRange)]);
      const pPaid = pos.filter((o) => o.status === "cobrado");
      const pRevenue = sum(pPaid, (o) => o.total);
      const pExp = sum(pes, (x) => x.amount);
      const pCom = sum(pos.filter((o) => o.status === "listo" || o.status === "cobrado"), (o) => o.commission);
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

      const profit = revenue - commissions - exp;
      const catTotal = (c) => sum(es.filter((x) => (x.category || "otros") === c), (x) => x.amount);
      const washed = all.filter((o) => o.status === "listo" || o.status === "cobrado").length;
      const byCat = Object.entries(EXPENSE_CATS).map(([k, c]) => ({ label: `${c.icon} ${c.label}`, value: catTotal(k) })).filter((r) => r.value).sort((a, b) => b.value - a.value);
      const itemMap = new Map();
      for (const x of es.filter((x) => x.category === "insumos")) {
        const k = x.concept.trim().toLowerCase();
        const g = itemMap.get(k) || { label: x.concept.trim(), value: 0, n: 0 };
        g.value += x.amount; g.n++; itemMap.set(k, g);
      }
      const topItems = [...itemMap.values()].sort((a, b) => b.value - a.value).slice(0, 8);
      // Ingresos vs gastos por día
      const days = new Map();
      for (let k = from; k <= to; k = addDays(k, 1)) days.set(k, { inc: 0, exp: 0, com: 0 });
      for (const o of paid) if (days.has(o.dateKey)) days.get(o.dateKey).inc += o.total || 0;
      for (const o of all) if ((o.status === "listo" || o.status === "cobrado") && days.has(o.dateKey)) days.get(o.dateKey).com += o.commission || 0;
      for (const x of es) if (days.has(x.dateKey)) days.get(x.dateKey).exp += x.amount;
      const dayRows = [...days].filter(([, d]) => d.inc || d.exp || d.com);
      const margin = revenue ? Math.round((profit / revenue) * 100) : 0;

      out.innerHTML = `
        <div class="kpis">
          <div class="kpi good"><span>Ingresos cobrados</span><b>${money(revenue)}</b>${delta(revenue, pRevenue)}</div>
          <div class="kpi"><span>Ticket promedio</span><b>${money(paid.length ? revenue / paid.length : 0)}</b></div>
          <div class="kpi"><span>Comisiones lavadores</span><b>${money(commissions)}</b></div>
          <div class="kpi"><span>Gastos</span><b>${money(exp)}</b>${delta(exp, pExp)}</div>
          <div class="kpi good"><span>Utilidad aprox.</span><b>${money(profit)}</b>${delta(profit, pRevenue - pCom - pExp)}</div>
          <div class="kpi"><span>Margen</span><b>${margin}%</b><small>de cada $100 cobrados quedan $${margin}</small></div>
          <div class="kpi"><span>Insumos por lavado</span><b>${money(washed ? catTotal("insumos") / washed : 0)}</b><small>${money(catTotal("insumos"))} ÷ ${washed} lavados</small></div>
          <div class="kpi"><span>Agua por lavado</span><b>${money(washed ? catTotal("agua") / washed : 0)}</b><small>${money(catTotal("agua"))} en agua</small></div>
          <div class="kpi"><span>Cortesías</span><b>${courtesies.length}</b><small>${money(sum(courtesies, (o) => o.price))} regalados</small></div>
        </div>
        ${pendingCharge.length ? `<p class="tag warn">⚠ ${pendingCharge.length} servicio(s) del periodo aún sin cobrar (${money(sum(pendingCharge, (o) => o.price))}).</p>` : ""}
        ${cancelled ? `<p class="small muted">${cancelled} servicio(s) anulados no se cuentan.</p>` : ""}
        <section class="panel"><h3>📈 Ingresos vs gastos</h3>
          <table class="tbl">
            <tr><td>Ingresos cobrados</td><td class="r">${money(revenue)}</td></tr>
            <tr><td>− Comisiones de lavadores</td><td class="r">${money(commissions)}</td></tr>
            ${byCat.map((c) => `<tr><td>− ${esc(c.label)}</td><td class="r">${money(c.value)}</td></tr>`).join("")}
            <tr class="total"><td>= Utilidad</td><td class="r">${money(profit)}</td></tr>
          </table>
          ${dayRows.length ? `<details><summary>Ver día por día</summary><div class="scroll"><table class="tbl small">
            <tr><th>Día</th><th class="r">Ingresos</th><th class="r">Comisiones</th><th class="r">Gastos</th><th class="r">Utilidad</th></tr>
            ${dayRows.map(([k, d]) => `<tr><td>${esc(dateStr(k))}</td><td class="r">${money(d.inc)}</td><td class="r">${money(d.com)}</td><td class="r">${money(d.exp)}</td>
              <td class="r ${d.inc - d.com - d.exp < 0 ? "neg" : ""}"><b>${money(d.inc - d.com - d.exp)}</b></td></tr>`).join("")}
          </table></div></details>` : ""}
          <p class="small muted">Comparado con ${esc(dateStr(pFrom))} – ${esc(dateStr(pTo))} (mismo número de días antes).</p>
        </section>
        <div class="grid2 top">
          <section class="panel"><h3>Gastos por categoría</h3>${bars(byCat)}</section>
          <section class="panel"><h3>Insumos en los que más se gasta</h3>${bars(topItems.map((g) => ({ ...g, extra: `${g.n} compra(s)` })))}</section>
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
