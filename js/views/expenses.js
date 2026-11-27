import { live } from "../supabase.js";
import { store, isOwner, save } from "../store.js";
import { $, esc, money, dateKey, dateStr, parseMoney, moneyInput, sum, toast, confirmBox, errMsg, bars,
  EXPENSE_CATS, catOf, INSUMOS_SUGERIDOS, monthEnd } from "../utils.js";

// Gastos: insumos, agua y demás, con resumen del mes.
export function renderExpenses(el) {
  let month = dateKey().slice(0, 7); // YYYY-MM
  let cat = "insumos";
  let list = [];
  let unsub = () => {};

  el.innerHTML = `
    <div class="row between wrap"><h2>🧾 Gastos</h2><input type="month" id="g-month" value="${month}" max="${month}"></div>
    <section class="panel">
      <h3>Registrar gasto</h3>
      <form id="gf" autocomplete="off">
        <div class="chips" id="g-cats">${Object.entries(EXPENSE_CATS).map(([k, c]) =>
          `<button type="button" class="chip ${k === cat ? "on" : ""}" data-cat="${k}">${c.icon} ${c.label}</button>`).join("")}</div>
        <div class="grid2">
          <label><span id="g-concept-l">Insumo</span><input name="concept" list="g-sug" maxlength="80" placeholder="Ej: Shampoo, desengrasante" required></label>
          <label>Valor<input name="amount" inputmode="numeric" placeholder="$ 0" required></label>
          <label>Fecha<input type="date" name="date" value="${dateKey()}" max="${dateKey()}"></label>
          <label class="check"><input type="checkbox" name="cash" checked> Se pagó con efectivo de la caja</label>
        </div>
        <datalist id="g-sug">${INSUMOS_SUGERIDOS.map((s) => `<option value="${esc(s)}">`).join("")}</datalist>
        <button class="btn primary block">Guardar gasto</button>
      </form>
    </section>
    <div id="g-body"></div>`;

  const f = $("#gf", el);
  moneyInput(f.amount);
  const body = $("#g-body", el);

  const setCat = (k) => {
    cat = k;
    el.querySelectorAll("#g-cats .chip").forEach((c) => c.classList.toggle("on", c.dataset.cat === k));
    $("#g-concept-l", el).textContent = k === "insumos" ? "Insumo" : "Concepto";
    f.concept.placeholder = { insumos: "Ej: Shampoo, desengrasante", agua: "Ej: Recibo de agua, carrotanque", energia: "Ej: Recibo de luz",
      arriendo: "Ej: Arriendo del local", nomina: "Ej: Pago a ayudante" }[k] || "¿En qué se gastó?";
  };

  const subscribe = () => {
    unsub();
    const from = `${month}-01`, to = monthEnd(from);
    body.innerHTML = `<div class="spinner"></div>`;
    unsub = live("expenses", { eq: { lavaderoId: store.lid }, gte: ["dateKey", from], channelFilter: `lavadero_id=eq.${store.lid}` },
      (l) => { list = l.filter((x) => x.dateKey <= to); draw(); }, (e) => toast(errMsg(e), "err"));
  };

  const draw = () => {
    const total = sum(list, (x) => x.amount);
    const byCat = Object.entries(EXPENSE_CATS)
      .map(([k, c]) => ({ label: `${c.icon} ${c.label}`, value: sum(list.filter((x) => (x.category || "otros") === k), (x) => x.amount) }))
      .filter((r) => r.value).sort((a, b) => b.value - a.value);
    const insumos = list.filter((x) => x.category === "insumos");
    const byItem = new Map();
    for (const x of insumos) {
      const k = x.concept.trim().toLowerCase();
      const g = byItem.get(k) || { label: x.concept.trim(), value: 0, n: 0 };
      g.value += x.amount; g.n++;
      byItem.set(k, g);
    }
    const items = [...byItem.values()].sort((a, b) => b.value - a.value).slice(0, 10).map((g) => ({ ...g, extra: `${g.n} compra(s)` }));
    const rows = [...list].sort((a, b) => b.dateKey.localeCompare(a.dateKey) || (b.createdMs || 0) - (a.createdMs || 0));
    const k = (c) => sum(list.filter((x) => x.category === c), (x) => x.amount);

    body.innerHTML = `
      <div class="kpis">
        <div class="kpi"><span>Total del mes</span><b>${money(total)}</b><small>${list.length} gasto(s)</small></div>
        <div class="kpi"><span>🧴 Insumos</span><b>${money(k("insumos"))}</b></div>
        <div class="kpi"><span>💧 Agua</span><b>${money(k("agua"))}</b></div>
        <div class="kpi"><span>Otros gastos</span><b>${money(total - k("insumos") - k("agua"))}</b></div>
      </div>
      <div class="grid2 top">
        <section class="panel"><h3>Por categoría</h3>${bars(byCat)}</section>
        <section class="panel"><h3>Insumos en los que más se gasta</h3>${bars(items)}</section>
      </div>
      <section class="panel"><h3>Detalle</h3>
        <div class="scroll"><table class="tbl">${rows.map((x) => `<tr>
          <td class="nowrap">${esc(dateStr(x.dateKey))}</td>
          <td>${catOf(x).icon} ${esc(x.concept)} <small class="muted">${esc(catOf(x).label)}${x.paidCash === false ? " · no salió de caja" : ""}${x.createdBy ? " · " + esc(x.createdBy) : ""}</small></td>
          <td class="r nowrap">${money(x.amount)} ${isOwner() ? `<button class="btn xs ghost" data-del="${x.id}" title="Eliminar">✕</button>` : ""}</td></tr>`).join("")
          || `<tr><td class="muted">Sin gastos este mes.</td></tr>`}</table></div>
        <p class="small muted">El análisis de ingresos contra gastos está en <a href="#/reportes">Reportes</a>.</p>
      </section>`;
  };

  el.addEventListener("click", async (e) => {
    const c = e.target.closest("[data-cat]");
    if (c) setCat(c.dataset.cat);
    const d = e.target.closest("[data-del]");
    if (d && (await confirmBox("¿Eliminar este gasto?", "Eliminar"))) {
      list = list.filter((x) => x.id !== d.dataset.del);
      draw();
      save({ kind: "delete", table: "expenses", match: { id: d.dataset.del } }, "Gasto eliminado");
    }
  });
  el.addEventListener("change", (e) => {
    if (e.target.id === "g-month" && e.target.value) { month = e.target.value; subscribe(); }
    if (e.target.name === "date") f.cash.checked = e.target.value === dateKey();
  });

  f.onsubmit = (e) => {
    e.preventDefault();
    const concept = f.concept.value.trim();
    const amount = parseMoney(f.amount.value);
    if (!concept) return toast(cat === "insumos" ? "Escribe el insumo" : "Escribe el concepto", "err");
    if (!amount) return toast("Escribe el valor", "err");
    const x = {
      id: crypto.randomUUID(), lavaderoId: store.lid, category: cat, concept, amount,
      dateKey: f.date.value || dateKey(), paidCash: f.cash.checked, createdMs: Date.now(), createdBy: store.profile.name,
    };
    if (x.dateKey.startsWith(month)) { list.push(x); draw(); }
    save({ kind: "insert", table: "expenses", values: x }, `${catOf(x).icon} ${concept}: ${money(amount)} guardado`);
    f.concept.value = "";
    f.amount.value = "";
    f.concept.focus();
  };

  setCat(cat);
  subscribe();
  return () => unsub();
}
