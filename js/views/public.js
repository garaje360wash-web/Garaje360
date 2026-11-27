import { rpc } from "../supabase.js";
import { $, $$, esc, money, VEHICLES, normPlate, digits, toast, errMsg, dateStr, hourStr, waLink, confirmBox } from "../utils.js";

// Página para clientes (sin cuenta): precios, reservas y seguimiento.
//   #/r/<slug>        → precios + reservar
//   #/reserva/<id>    → estado de una reserva
const MINE = "g360-reservas";
const mine = () => { try { return JSON.parse(localStorage.getItem(MINE)) || []; } catch { return []; } };
const remember = (id) => localStorage.setItem(MINE, JSON.stringify([id, ...mine().filter((x) => x !== id)].slice(0, 10)));

const shell = (inner) => `<div class="pub">
  <header class="pub-head"><img src="./icons/logo.webp" alt="Garaje360 Car & Moto Wash" width="150" height="150"></header>
  <main class="pub-main">${inner}</main>
  <footer class="pub-foot small">Garaje360 · Car &amp; Moto Wash</footer></div>`;

export function renderPublic(root, kind, id) {
  let timer = null;
  const stop = () => clearInterval(timer);
  window.onhashchange = () => {
    const m = location.hash.match(/^#\/(r|reserva)\/([\w-]+)/);
    if (!m) return location.reload(); // salió de la página pública
    stop();
    kind = m[1]; id = m[2];
    go();
  };
  const go = () => (kind === "r" ? lavaderoPage(root, id) : bookingPage(root, id, (t) => (timer = t)));
  go();
}

// ------------------------------------------------------------ precios + reserva
async function lavaderoPage(root, slug) {
  root.innerHTML = shell(`<div class="spinner"></div>`);
  let lav;
  try { lav = await rpc("public_lavadero", { p_slug: slug }); } catch (e) { root.innerHTML = shell(`<p class="center">${esc(errMsg(e))}</p>`); return; }
  if (!lav) { root.innerHTML = shell(`<div class="panel center"><h2>No encontramos este lavadero</h2><p class="muted">Revisa el enlace.</p></div>`); return; }
  document.title = `${lav.name} · Precios y reservas`;

  const services = lav.services || [];
  const types = Object.keys(VEHICLES).filter((t) => services.some((s) => s.vehicle_type === t));
  let type = types[0] || "moto", serviceId = null, date = null, time = null;

  const days = [];
  const [y, m, d] = lav.today.split("-").map(Number);
  for (let i = 0; days.length < 10 && i < 31; i++) {
    const dt = new Date(y, m - 1, d + i);
    if ((lav.closed_days || []).includes(dt.getDay())) continue;
    days.push(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`);
  }
  const mineHtml = mine().length ? `<section class="panel"><h3>Mis reservas</h3><div id="mine" class="small muted">Cargando…</div></section>` : "";

  root.innerHTML = shell(`
    <section class="panel pub-info">
      <h1>${esc(lav.name)}</h1>
      ${lav.address ? `<p>📍 ${esc(lav.address)}</p>` : ""}
      <p>🕗 Horario: ${hourStr(lav.open_time)} a ${hourStr(lav.close_time)}${lav.closed_days?.length ? ` · cerrado ${lav.closed_days.map((x) => ["domingos", "lunes", "martes", "miércoles", "jueves", "viernes", "sábados"][x]).join(", ")}` : ""}</p>
      ${lav.phone ? `<div class="row wrap"><a class="btn success" href="${waLink(lav.phone, "Hola, quiero información sobre el lavado")}" target="_blank" rel="noopener">💬 WhatsApp</a>
        <a class="btn ghost" href="tel:${esc(digits(lav.phone))}">📞 Llamar</a></div>` : ""}
    </section>
    ${mineHtml}
    <section class="panel">
      <h2>💲 Precios</h2>
      <div class="chips" id="p-types">${types.map((t) => `<button type="button" class="chip" data-ptype="${t}">${VEHICLES[t].icon} ${VEHICLES[t].label}</button>`).join("")}</div>
      <div id="price-list"></div>
    </section>
    ${lav.booking_enabled ? `<section class="panel" id="book">
      <h2>📅 Reserva tu lavada</h2>
      <form id="bf" autocomplete="on">
        <label>1. Tu vehículo</label>
        <div class="chips" id="b-types">${types.map((t) => `<button type="button" class="chip" data-btype="${t}">${VEHICLES[t].icon} ${VEHICLES[t].label}</button>`).join("")}</div>
        <label>2. Servicio</label><div class="chips" id="b-svcs"></div>
        <label>3. Día</label>
        <div class="chips scroll" id="b-days">${days.map((k) => `<button type="button" class="chip" data-day="${k}">${k === lav.today ? "Hoy" : esc(dateStr(k))}</button>`).join("")}</div>
        <label>4. Hora</label><div class="slots" id="b-slots"><p class="muted small">Elige un día.</p></div>
        <label>5. Tus datos</label>
        <div class="grid2">
          <label>Nombre<input name="name" autocomplete="name" required maxlength="60"></label>
          <label>Celular (WhatsApp)<input name="phone" inputmode="tel" autocomplete="tel" required maxlength="15"></label>
          <label id="b-plate-l">Placa<input name="plate" class="plate-input" maxlength="8" placeholder="ABC12D"></label>
          <label>Comentario<input name="notes" maxlength="200" placeholder="Opcional"></label>
        </div>
        <div id="b-sum" class="pub-sum"></div>
        <button class="btn primary block big" id="b-ok">Reservar</button>
      </form>
    </section>` : `<section class="panel center"><p>Por ahora este lavadero no recibe reservas en línea.${lav.phone ? " Escríbenos por WhatsApp." : ""}</p></section>`}`);

  const drawPrices = (t) => {
    $$("#p-types .chip", root).forEach((c) => c.classList.toggle("on", c.dataset.ptype === t));
    const list = services.filter((s) => s.vehicle_type === t);
    $("#price-list", root).innerHTML = list.length
      ? `<table class="tbl price-tbl">${list.map((s) => `<tr><td>${esc(s.name)}</td><td class="r"><b>${money(s.price)}</b></td></tr>`).join("")}</table>`
      : `<p class="muted">Sin servicios publicados.</p>`;
  };
  drawPrices(type);
  root.addEventListener("click", (e) => { const p = e.target.closest("[data-ptype]"); if (p) drawPrices(p.dataset.ptype); });
  loadMine(root);

  const f = $("#bf", root);
  if (!f) return;
  f.phone.value = localStorage.getItem("g360-phone") || "";
  f.name.value = localStorage.getItem("g360-name") || "";

  const summary = () => {
    const s = services.find((x) => x.id === serviceId);
    $("#b-sum", root).innerHTML = s && date && time
      ? `${VEHICLES[type].icon} <b>${esc(s.name)}</b> · ${money(s.price)}<br>📅 ${esc(date === lav.today ? "Hoy" : dateStr(date))} a las <b>${hourStr(time)}</b>`
      : "";
  };
  const drawSvcs = () => {
    const list = services.filter((s) => s.vehicle_type === type);
    if (!list.some((s) => s.id === serviceId)) serviceId = list[0]?.id || null;
    $("#b-svcs", root).innerHTML = list.map((s) => `<button type="button" class="chip ${s.id === serviceId ? "on" : ""}" data-bsvc="${s.id}">${esc(s.name)} · ${money(s.price)}</button>`).join("");
    summary();
  };
  const setType = (t) => {
    type = t;
    $$("#b-types .chip", root).forEach((c) => c.classList.toggle("on", c.dataset.btype === t));
    $("#b-plate-l", root).classList.toggle("hidden", t === "bicicleta");
    drawPrices(t);
    drawSvcs();
  };
  const loadSlots = async () => {
    const box = $("#b-slots", root);
    box.innerHTML = `<div class="spinner"></div>`;
    try {
      const slots = await rpc("public_slots", { p_slug: lav.slug, p_date: date });
      if (!slots.some((s) => s.time === time && s.free > 0)) time = null;
      box.innerHTML = slots.length
        ? slots.map((s) => `<button type="button" class="slot ${s.time === time ? "on" : ""}" data-slot="${s.time}" ${s.free > 0 ? "" : "disabled"}>${hourStr(s.time)}</button>`).join("")
        : `<p class="muted small">No hay horas disponibles este día.</p>`;
    } catch (e) { box.innerHTML = `<p class="small">${esc(errMsg(e))}</p>`; }
    summary();
  };

  f.addEventListener("click", (e) => {
    const t = e.target.closest("[data-btype]"); if (t) setType(t.dataset.btype);
    const s = e.target.closest("[data-bsvc]"); if (s) { serviceId = s.dataset.bsvc; drawSvcs(); }
    const d = e.target.closest("[data-day]");
    if (d) { date = d.dataset.day; $$("#b-days .chip", root).forEach((c) => c.classList.toggle("on", c === d)); loadSlots(); }
    const h = e.target.closest("[data-slot]");
    if (h && !h.disabled) { time = h.dataset.slot; $$("#b-slots .slot", root).forEach((c) => c.classList.toggle("on", c === h)); summary(); }
  });
  f.plate.addEventListener("input", () => (f.plate.value = normPlate(f.plate.value)));

  f.onsubmit = async (e) => {
    e.preventDefault();
    if (!serviceId) return toast("Elige un servicio", "err");
    if (!date) return toast("Elige el día", "err");
    if (!time) return toast("Elige la hora", "err");
    if (type !== "bicicleta" && normPlate(f.plate.value).length < 4) return toast("Escribe la placa", "err");
    const btn = $("#b-ok", root);
    btn.disabled = true;
    try {
      const r = await rpc("create_booking", {
        p_slug: lav.slug, p_date: date, p_time: time, p_type: type, p_plate: f.plate.value,
        p_name: f.name.value, p_phone: f.phone.value, p_service: serviceId, p_notes: f.notes.value,
      });
      localStorage.setItem("g360-phone", f.phone.value);
      localStorage.setItem("g360-name", f.name.value);
      remember(r.id);
      location.hash = `#/reserva/${r.id}`;
    } catch (err) {
      toast(errMsg(err), "err");
      btn.disabled = false;
      loadSlots();
    }
  };

  setType(type);
  const first = $("#b-days .chip", root);
  if (first) first.click();
}

async function loadMine(root) {
  const box = $("#mine", root);
  if (!box) return;
  const list = (await Promise.all(mine().map((id) => rpc("public_booking", { p_id: id }).catch(() => null)))).filter(Boolean);
  const active = list.filter((b) => b.status === "pendiente" || b.status === "confirmada" || (b.status === "llego" && b.order_status !== "cobrado"));
  box.classList.remove("muted");
  box.innerHTML = active.length
    ? active.map((b) => `<a class="mine-item" href="#/reserva/${b.id}">${VEHICLES[b.vehicle_type]?.icon || ""} ${esc(b.service_name)} · ${esc(dateStr(b.date_key))} ${hourStr(b.slot)} <span class="tag">${esc(label(b).title)}</span></a>`).join("")
    : `<span class="muted">No tienes reservas activas.</span>`;
}

// ------------------------------------------------------------ estado de reserva
function label(b) {
  if (b.status === "llego") {
    return {
      cola: { title: "En cola", icon: "⏳", text: "Ya estás en la fila. En un momento empezamos." },
      lavando: { title: "Lavando", icon: "🧽", text: "¡Estamos lavando tu vehículo!" },
      listo: { title: "¡Listo para recoger!", icon: "✨", text: "Tu vehículo quedó listo. Pasa por él." },
      cobrado: { title: "Entregado", icon: "✅", text: "¡Gracias por tu visita! Te esperamos pronto." },
      cancelado: { title: "Anulado", icon: "✕", text: "Este servicio fue anulado." },
    }[b.order_status] || { title: "Recibido", icon: "🏁", text: "Recibimos tu vehículo." };
  }
  return {
    pendiente: { title: "Reserva recibida", icon: "📨", text: "El lavadero la confirmará pronto." },
    confirmada: { title: "Reserva confirmada", icon: "✅", text: "¡Te esperamos!" },
    cancelada: { title: "Reserva cancelada", icon: "✕", text: "Esta reserva fue cancelada." },
    no_vino: { title: "No asististe", icon: "⌛", text: "La hora de la reserva ya pasó." },
  }[b.status] || { title: b.status, icon: "", text: "" };
}

async function bookingPage(root, id, setTimer) {
  root.innerHTML = shell(`<div class="spinner"></div>`);
  const steps = ["pendiente", "confirmada", "cola", "lavando", "listo", "cobrado"];
  const draw = async () => {
    let b;
    try { b = await rpc("public_booking", { p_id: id }); } catch (e) { return toast(errMsg(e), "err"); }
    if (!b) { root.innerHTML = shell(`<div class="panel center"><h2>No encontramos esta reserva</h2></div>`); return; }
    remember(b.id);
    const L = label(b);
    const cur = b.status === "llego" ? b.order_status : b.status;
    const idx = steps.indexOf(cur);
    const open = b.status === "pendiente" || b.status === "confirmada";
    const lav = b.lavadero;
    root.innerHTML = shell(`
      <section class="panel center track">
        <div class="track-icon">${L.icon}</div>
        <h2>${esc(L.title)}</h2><p>${esc(L.text)}</p>
        ${idx >= 0 ? `<ol class="steps">${["Recibida", "Confirmada", "En cola", "Lavando", "Lista", "Entregada"].map((s, i) => `<li class="${i <= idx ? "done" : ""}">${s}</li>`).join("")}</ol>` : ""}
      </section>
      <section class="panel">
        <table class="tbl">
          <tr><td>Lavadero</td><td class="r"><b>${esc(lav.name)}</b></td></tr>
          <tr><td>Día y hora</td><td class="r">${esc(dateStr(b.date_key))} · ${hourStr(b.slot)}</td></tr>
          <tr><td>Vehículo</td><td class="r">${VEHICLES[b.vehicle_type]?.icon || ""} ${esc(b.plate || VEHICLES[b.vehicle_type]?.label || "")}</td></tr>
          <tr><td>Servicio</td><td class="r">${esc(b.service_name)}</td></tr>
          <tr><td>Valor</td><td class="r"><b>${money(b.order_total ?? b.price)}</b></td></tr>
        </table>
        ${lav.address ? `<p class="small">📍 ${esc(lav.address)}</p>` : ""}
        <div class="row wrap">
          ${lav.phone ? `<a class="btn success" target="_blank" rel="noopener" href="${waLink(lav.phone, `Hola, tengo una reserva para el ${dateStr(b.date_key)} a las ${hourStr(b.slot)} (${b.plate || b.client_name}).`)}">💬 Escribir al lavadero</a>` : ""}
          ${open ? `<button class="btn ghost" id="cancel">Cancelar reserva</button>` : ""}
          <a class="btn ghost" href="#/r/${esc(lav.slug)}">Ver precios / reservar otra</a>
        </div>
        <p class="small muted">Guarda este enlace para ver cómo va tu reserva. Se actualiza solo.</p>
      </section>`);
    const c = $("#cancel", root);
    if (c) c.onclick = async () => {
      if (!(await confirmBox("¿Seguro que quieres cancelar la reserva?", "Sí, cancelar"))) return;
      try { await rpc("cancel_booking", { p_id: id }); toast("Reserva cancelada"); draw(); } catch (e) { toast(errMsg(e), "err"); }
    };
  };
  await draw();
  setTimer(setInterval(() => document.visibilityState === "visible" && draw(), 20000));
}
