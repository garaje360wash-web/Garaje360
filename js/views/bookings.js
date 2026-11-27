import { store, onChange, save, isOwner } from "../store.js";
import { $, esc, money, VEHICLES, dateKey, dateStr, hourStr, waLink, BOOKING, publicUrl, toast, confirmBox } from "../utils.js";

// Reservas hechas por los clientes desde la página pública.
export function renderBookings(el) {
  let day = dateKey();
  const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return dateKey(d); };

  const link = () => (store.lav?.slug ? publicUrl(store.lav.slug) : "");
  const msg = (b, kind) => {
    const when = `${dateStr(b.dateKey)} a las ${hourStr(b.slot)}`;
    const track = `${location.origin}${location.pathname}#/reserva/${b.id}`;
    return kind === "confirm"
      ? `Hola ${b.clientName}, te confirmamos tu reserva en ${store.lav.name} para el ${when} (${b.serviceName}). Sigue tu reserva aquí: ${track}`
      : `Hola ${b.clientName}, te escribimos de ${store.lav.name} por tu reserva del ${when}.`;
  };

  const draw = () => {
    const all = store.bookings;
    const list = all.filter((b) => b.dateKey === day).sort((a, b) => a.slot.localeCompare(b.slot));
    const pend = all.filter((b) => b.status === "pendiente").sort((a, b) => (a.dateKey + a.slot).localeCompare(b.dateKey + b.slot));
    const byDay = new Map();
    for (const b of all) if (b.status === "pendiente" || b.status === "confirmada") byDay.set(b.dateKey, (byDay.get(b.dateKey) || 0) + 1);
    const enabled = store.lav?.bookingEnabled !== false;

    el.innerHTML = `
      <div class="row between wrap"><h2>📅 Reservas</h2>
        <div class="row wrap">
          <button class="btn sm ${day === dateKey() ? "primary" : "ghost"}" data-day="${dateKey()}">Hoy</button>
          <button class="btn sm ${day === tomorrow() ? "primary" : "ghost"}" data-day="${tomorrow()}">Mañana</button>
          <input type="date" id="bk-date" value="${day}">
        </div></div>
      ${link() ? `<div class="panel share">
        <div><b>Enlace para tus clientes</b> ${enabled ? "" : `<span class="tag warn">Reservas desactivadas</span>`}<br>
          <span class="small muted">Ahí ven los precios y reservan. Compártelo por WhatsApp, Instagram o en un código QR.</span><br>
          <a href="${esc(link())}" target="_blank" rel="noopener" class="small">${esc(link())}</a></div>
        <div class="row wrap"><button class="btn sm ghost" id="copy">📋 Copiar</button>
          <a class="btn sm success" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`Mira nuestros precios y reserva tu lavada aquí: ${link()}`)}">💬 Compartir</a>
          ${isOwner() ? `<a class="btn sm ghost" href="#/ajustes">⚙️ Horario</a>` : ""}</div>
      </div>` : ""}
      ${pend.length ? `<section class="panel warn-panel"><h3>🔔 Por confirmar (${pend.length})</h3>${pend.map((b) => row(b, true)).join("")}</section>` : ""}
      <section class="panel"><h3>${esc(day === dateKey() ? "Hoy" : dateStr(day))} · ${list.filter((b) => b.status !== "cancelada").length} reserva(s)</h3>
        ${list.map((b) => row(b, false)).join("") || `<p class="empty">No hay reservas para este día.</p>`}
      </section>
      ${byDay.size ? `<p class="small muted">Próximos días: ${[...byDay].sort().filter(([k]) => k !== day).map(([k, n]) => `<a href="#" data-day="${k}">${esc(dateStr(k))} (${n})</a>`).join(" · ") || "—"}</p>` : ""}`;
  };

  const row = (b, showDay) => {
    const st = BOOKING[b.status] || { label: b.status, cls: "" };
    const open = b.status === "pendiente" || b.status === "confirmada";
    return `<div class="card booking ${b.status === "cancelada" || b.status === "no_vino" ? "off" : ""}">
      <div class="row between"><span class="plate">${VEHICLES[b.vehicleType]?.icon || ""} ${esc(b.plate || "Bicicleta")}</span>
        <span><b>${showDay ? esc(dateStr(b.dateKey)) + " · " : ""}${hourStr(b.slot)}</b> <span class="tag ${st.cls}">${esc(st.label)}${b.cancelledByClient ? " por el cliente" : ""}</span></span></div>
      <div class="small">${esc(b.serviceName)} · ${money(b.price)} · 👤 ${esc(b.clientName)}
        <a href="${waLink(b.phone, msg(b, "hola"))}" target="_blank" rel="noopener">${esc(b.phone)}</a></div>
      ${b.notes ? `<div class="small muted">📝 ${esc(b.notes)}</div>` : ""}
      ${open ? `<div class="row wrap actions">
        ${b.status === "pendiente" ? `<button class="btn sm primary" data-act="confirm" data-id="${b.id}">✔ Confirmar</button>` : ""}
        <button class="btn sm success" data-act="arrived" data-id="${b.id}">🏁 Llegó</button>
        <button class="btn sm ghost" data-act="noshow" data-id="${b.id}">No vino</button>
        <button class="btn sm ghost" data-act="cancel" data-id="${b.id}">Cancelar</button>
      </div>` : ""}
    </div>`;
  };

  el.addEventListener("click", async (e) => {
    const d = e.target.closest("[data-day]");
    if (d) { e.preventDefault(); day = d.dataset.day; draw(); return; }
    if (e.target.id === "copy") {
      navigator.clipboard?.writeText(link()).then(() => toast("Enlace copiado"), () => toast(link()));
      return;
    }
    const a = e.target.closest("[data-act]");
    if (!a) return;
    const b = store.bookings.find((x) => x.id === a.dataset.id);
    if (!b) return;
    const set = (status, okMsg) => save({ kind: "update", table: "bookings", match: { id: b.id }, values: { status } }, okMsg);
    if (a.dataset.act === "confirm") {
      set("confirmada", "Reserva confirmada");
      window.open(waLink(b.phone, msg(b, "confirm")), "_blank", "noopener");
    }
    if (a.dataset.act === "arrived") {
      store.prefill = { bookingId: b.id, vehicleType: b.vehicleType, plate: b.plate || "", name: b.clientName, phone: b.phone, serviceId: b.serviceId, notes: b.notes || "" };
      location.hash = "#/registrar";
    }
    if (a.dataset.act === "noshow" && (await confirmBox(`¿Marcar que ${b.clientName} no vino?`, "No vino"))) set("no_vino");
    if (a.dataset.act === "cancel" && (await confirmBox(`¿Cancelar la reserva de ${b.clientName}?`, "Cancelar reserva"))) set("cancelada", "Reserva cancelada");
  });
  el.addEventListener("change", (e) => { if (e.target.id === "bk-date" && e.target.value) { day = e.target.value; draw(); } });

  draw();
  return onChange(() => { if (!el.contains(document.activeElement) || document.activeElement === document.body) draw(); });
}
