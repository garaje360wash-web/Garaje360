import { store, onChange, isOwner, patchOrder, activeWashers } from "../store.js";
import { esc, money, dateKey, elapsed, timeStr, VEHICLES, confirmBox, sum } from "../utils.js";
import { openPayment } from "./payment.js";

const COLS = [
  { k: "cola", title: "En cola" },
  { k: "lavando", title: "Lavando" },
  { k: "listo", title: "Listo · por cobrar" },
  { k: "cobrado", title: "Cobrado hoy" },
];

export function orderTitle(o) {
  return `${VEHICLES[o.vehicleType]?.icon || ""} ${esc(o.plate || o.clientName || "Bicicleta")}`;
}

function courtesyTag(o) {
  if (o.courtesy === "pendiente")
    return `<div class="tag warn">🎁 Cortesía por aprobar${isOwner() ? ` <button class="btn xs" data-act="approve" data-id="${o.id}">Aprobar</button>
      <button class="btn xs ghost" data-act="reject" data-id="${o.id}">Rechazar</button>` : ""}</div>`;
  if (o.courtesy === "aprobada") return `<div class="tag ok">🎁 Cortesía aprobada</div>`;
  if (o.courtesy === "rechazada") return `<div class="tag muted">Cortesía rechazada</div>`;
  return "";
}

function card(o) {
  const washerSel =
    o.status === "cola" || o.status === "lavando"
      ? `<select class="xs-select" data-reassign="${o.id}">${activeWashers()
          .concat(store.washers.some((w) => w.id === o.washerId && w.active) ? [] : [{ id: o.washerId, name: o.washerName }])
          .map((w) => `<option value="${w.id}" ${w.id === o.washerId ? "selected" : ""}>${esc(w.name)}</option>`).join("")}</select>`
      : `<span>${esc(o.washerName || "—")}</span>`;
  const when =
    o.status === "cola" ? `espera ${elapsed(o.createdMs)}`
    : o.status === "lavando" ? `lavando ${elapsed(o.startedMs)}`
    : o.status === "listo" ? `listo hace ${elapsed(o.doneMs)}`
    : `cobrado ${timeStr(o.paidMs)}`;
  const old = o.dateKey !== dateKey() ? `<span class="tag muted">${esc(o.dateKey)}</span>` : "";
  const actions = {
    cola: `<button class="btn sm primary" data-act="start" data-id="${o.id}">▶ Iniciar</button>`,
    lavando: `<button class="btn sm primary" data-act="done" data-id="${o.id}">✔ Terminado</button>`,
    listo: `<button class="btn sm success" data-act="pay" data-id="${o.id}">💵 Cobrar</button>`,
    cobrado: `<span class="muted small">${esc((o.payments || []).map((p) => `${p.method} ${money(p.amount)}`).join(" · ") || "Sin cobro")}</span>`,
  }[o.status];
  const extra = o.status !== "cobrado" && isOwner() ? `<button class="btn xs ghost" data-act="cancel" data-id="${o.id}" title="Anular">✕</button>` : "";
  return `<div class="card order ${o.courtesy === "pendiente" ? "warn" : ""}">
    <div class="row between"><span class="plate">${orderTitle(o)}</span><b>${money(o.courtesy === "aprobada" ? 0 : o.price)}</b></div>
    <div class="small">${esc(o.serviceName)}${o.clientName && o.plate ? ` · <span class="muted">${esc(o.clientName)}</span>` : ""} ${old}</div>
    ${o.notes ? `<div class="small muted">📝 ${esc(o.notes)}</div>` : ""}
    <div class="row between small"><span>👤 ${washerSel}</span><span class="muted">${when}</span></div>
    ${courtesyTag(o)}
    <div class="row between actions">${actions}${extra}</div>
  </div>`;
}

export function renderBoard(el) {
  const draw = () => {
    const today = dateKey();
    const cols = { cola: [], lavando: [], listo: [], cobrado: [] };
    for (const o of store.orders.values()) {
      if (o.status === "cancelado" || !cols[o.status]) continue;
      if (o.status === "cobrado" && o.paidDateKey !== today) continue;
      cols[o.status].push(o);
    }
    cols.cola.sort((a, b) => a.createdMs - b.createdMs);
    cols.lavando.sort((a, b) => (a.startedMs || 0) - (b.startedMs || 0));
    cols.listo.sort((a, b) => (a.doneMs || 0) - (b.doneMs || 0));
    cols.cobrado.sort((a, b) => (b.paidMs || 0) - (a.paidMs || 0));
    const pend = cols.listo.filter((o) => o.courtesy !== "aprobada");
    el.innerHTML = `
      <div class="kpis">
        <div class="kpi"><span>En cola</span><b>${cols.cola.length}</b></div>
        <div class="kpi"><span>Lavando</span><b>${cols.lavando.length}</b></div>
        <div class="kpi"><span>Por cobrar</span><b>${money(sum(pend, (o) => o.price))}</b><small>${cols.listo.length} vehículos</small></div>
        <div class="kpi good"><span>Cobrado hoy</span><b>${money(sum(cols.cobrado, (o) => o.total))}</b><small>${cols.cobrado.length} servicios</small></div>
      </div>
      <div class="board">${COLS.map((c) => `
        <section class="col col-${c.k}"><h3>${c.title} <span class="count">${cols[c.k].length}</span></h3>
          ${cols[c.k].map(card).join("") || `<p class="empty">—</p>`}
          ${c.k === "cola" ? `<a href="#/registrar" class="btn ghost block">➕ Registrar vehículo</a>` : ""}
        </section>`).join("")}
      </div>`;
  };

  el.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const o = store.orders.get(b.dataset.id);
    if (!o) return;
    switch (b.dataset.act) {
      case "start": patchOrder(o.id, { status: "lavando", startedMs: Date.now() }); break;
      case "done": patchOrder(o.id, { status: "listo", doneMs: Date.now() }); break;
      case "pay": openPayment(o); break;
      case "approve": patchOrder(o.id, { courtesy: "aprobada" }, "Cortesía aprobada"); break;
      case "reject": patchOrder(o.id, { courtesy: "rechazada" }, "Cortesía rechazada: se cobra normal"); break;
      case "cancel":
        if (await confirmBox(`¿Anular el servicio de ${o.plate || o.clientName || "este vehículo"}?`, "Anular"))
          patchOrder(o.id, { status: "cancelado", cancelledMs: Date.now(), cancelledBy: store.profile.name }, "Servicio anulado");
        break;
    }
  });
  el.addEventListener("change", (e) => {
    const s = e.target.closest("select[data-reassign]");
    if (!s) return;
    const w = store.washers.find((x) => x.id === s.value);
    if (w) patchOrder(s.dataset.reassign, { washerId: w.id, washerName: w.name }, `Asignado a ${w.name}`);
  });

  draw();
  const off = onChange(() => { if (!el.querySelector("select:focus")) draw(); });
  const t = setInterval(draw, 30000);
  return () => { off(); clearInterval(t); };
}
