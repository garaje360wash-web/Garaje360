import { rpc } from "../supabase.js";
import { $, $$, esc, money, VEHICLES, normPlate, digits, toast, errMsg, dateStr, hourStr, waLink, confirmBox } from "../utils.js";

// Página para clientes (sin cuenta), con el mismo estilo de la administración.
//   #/r/<slug>        → precios · reservar · mis reservas
//   #/reserva/<id>    → estado de una reserva
const MINE = "g360-reservas";
const mine = () => { try { return JSON.parse(localStorage.getItem(MINE)) || []; } catch { return []; } };
const remember = (id) => localStorage.setItem(MINE, JSON.stringify([id, ...mine().filter((x) => x !== id)].slice(0, 10)));
const DAY_NAMES = ["domingos", "lunes", "martes", "miércoles", "jueves", "viernes", "sábados"];

function frame(root, lav, tabs = []) {
  root.innerHTML = `
    <header class="topbar">
      <div class="brand"><img class="top-logo" src="./icons/logo-sm.webp" alt="" width="34" height="34"><span>${esc(lav?.name || "Garaje360")}</span></div>
      <div class="who">${lav?.phone ? `<a class="btn sm ghost" target="_blank" rel="noopener" href="${waLink(lav.phone, "Hola, quiero información sobre el lavado")}">💬 <span class="hide-sm">WhatsApp</span></a>` : ""}</div>
    </header>
    ${tabs.length ? `<nav class="tabsbar">${tabs.map(([k, icon, label]) =>
      `<a role="button" tabindex="0" data-tab="${k}"><span class="ico">${icon}</span><span>${label}</span><b class="badge hidden"></b></a>`).join("")}</nav>` : ""}
    <main class="pub-main"><div class="view" id="pv"></div></main>
    <footer class="pub-foot small">Garaje360 · Car &amp; Moto Wash · Cuidado total sobre ruedas</footer>`;
  return $("#pv", root);
}

export function renderPublic(root, kind, id) {
  let timer = null;
  window.onhashchange = () => {
    const m = location.hash.match(/^#\/(r|reserva)\/([\w-]+)/);
    if (!m) return location.reload(); // salió de la página pública
    clearInterval(timer);
    kind = m[1]; id = m[2];
    go();
  };
  const go = () => (kind === "r" ? lavaderoPage(root, id) : bookingPage(root, id, (t) => (timer = t)));
  go();
}

// ============================================================ lavadero
async function lavaderoPage(root, slug) {
  frame(root, null).innerHTML = `<div class="spinner"></div>`;
  let lav;
  try { lav = await rpc("public_lavadero", { p_slug: slug }); }
  catch (e) { $("#pv", root).innerHTML = `<div class="panel center">${esc(errMsg(e))}</div>`; return; }
  if (!lav) { $("#pv", root).innerHTML = `<div class="panel center"><h2>No encontramos este lavadero</h2><p class="muted">Revisa el enlace.</p></div>`; return; }
  document.title = `${lav.name} · Precios y reservas`;

  const services = lav.services || [];
  const types = Object.keys(VEHICLES).filter((t) => services.some((s) => s.vehicle_type === t));
  const st = { tab: "precios", priceType: types[0] || "moto", type: types[0] || "moto", serviceId: null, date: null, time: null };

  const view = frame(root, lav, [["precios", "💲", "Precios"], ["reservar", "📅", "Reservar"], ["mis", "🧾", "Mis reservas"]]);
  const setTab = (t) => {
    st.tab = t;
    $$(".tabsbar a", root).forEach((a) => a.classList.toggle("active", a.dataset.tab === t));
    ({ precios: drawPrices, reservar: drawBooking, mis: drawMine })[t]();
    window.scrollTo({ top: 0 });
  };
  root.querySelector(".tabsbar").addEventListener("click", (e) => { const a = e.target.closest("[data-tab]"); if (a) setTab(a.dataset.tab); });
  const mineBadge = $('.tabsbar a[data-tab="mis"] .badge', root);
  if (mine().length) { mineBadge.textContent = mine().length; mineBadge.classList.remove("hidden"); }

  // ---------------------------------------------------------- precios
  function drawPrices() {
    const min = services.length ? Math.min(...services.map((s) => s.price)) : 0;
    const list = services.filter((s) => s.vehicle_type === st.priceType);
    view.innerHTML = `
      <section class="pub-hero">
        <img src="./icons/logo.webp" alt="Garaje360 Car & Moto Wash" width="132" height="132">
        <div>
          <h1>${esc(lav.name)}</h1>
          <p>Lavado profesional de motos, carros y más. Reserva tu turno en línea y te avisamos cuando esté listo.</p>
          <div class="row wrap">
            ${lav.booking_enabled ? `<button class="btn primary" data-go="reservar">📅 Reservar ahora</button>` : ""}
            ${lav.phone ? `<a class="btn ghost light" target="_blank" rel="noopener" href="${waLink(lav.phone, "Hola, quiero información sobre el lavado")}">💬 Escríbenos</a>` : ""}
          </div>
        </div>
      </section>
      <div class="kpis">
        <div class="kpi"><span>Horario</span><b class="kpi-sm">${hourStr(lav.open_time)} – ${hourStr(lav.close_time)}</b>
          <small>${lav.closed_days?.length ? "Cerrado " + lav.closed_days.map((x) => DAY_NAMES[x]).join(", ") : "Todos los días"}</small></div>
        ${lav.address ? `<div class="kpi"><span>Ubicación</span><b class="kpi-sm">${esc(lav.address)}</b>
          <small><a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(lav.address)}">Ver en el mapa ↗</a></small></div>` : ""}
        <div class="kpi"><span>Precios desde</span><b>${money(min)}</b><small>${services.length} servicios</small></div>
        <div class="kpi good"><span>Reservas</span><b class="kpi-sm">${lav.booking_enabled ? "En línea" : "Por WhatsApp"}</b>
          <small>${lav.booking_enabled ? "Elige día y hora" : "Escríbenos para agendar"}</small></div>
      </div>
      <section class="panel">
        <div class="row between wrap"><h3>Lista de precios</h3>
          <div class="chips">${types.map((t) => `<button type="button" class="chip ${t === st.priceType ? "on" : ""}" data-ptype="${t}">${VEHICLES[t].icon} ${VEHICLES[t].label}</button>`).join("")}</div></div>
        <div class="svc-grid">${list.map((s) => `
          <div class="svc-card">
            <div class="svc-name">${esc(s.name)}</div>
            <div class="svc-type small muted">${VEHICLES[s.vehicle_type]?.icon || ""} ${VEHICLES[s.vehicle_type]?.label || ""}</div>
            <div class="svc-price">${money(s.price)}</div>
            ${lav.booking_enabled ? `<button class="btn sm primary block" data-book="${s.id}">Reservar</button>` : ""}
          </div>`).join("") || `<p class="empty">Sin servicios publicados.</p>`}</div>
      </section>`;
  }

  // ---------------------------------------------------------- reservar
  const days = [];
  {
    const [y, m, d] = lav.today.split("-").map(Number);
    for (let i = 0; days.length < 10 && i < 31; i++) {
      const dt = new Date(y, m - 1, d + i);
      if ((lav.closed_days || []).includes(dt.getDay())) continue;
      days.push(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`);
    }
  }
  const dayLabel = (k) => (k === lav.today ? "Hoy" : dateStr(k));

  function drawBooking() {
    if (!lav.booking_enabled) {
      view.innerHTML = `<section class="panel center"><h3>Reservas en línea no disponibles</h3>
        <p class="muted">Por ahora agendamos por WhatsApp.</p>
        ${lav.phone ? `<a class="btn success" target="_blank" rel="noopener" href="${waLink(lav.phone, "Hola, quiero reservar una lavada")}">💬 Escribir por WhatsApp</a>` : ""}</section>`;
      return;
    }
    if (!st.date) st.date = days[0] || null;
    view.innerHTML = `
      <div class="row between wrap"><h2>Reservar lavada</h2><span class="small muted">Te confirmamos por WhatsApp</span></div>
      <form id="bf" class="book-grid" autocomplete="on">
        <div class="book-steps">
          <section class="panel step"><h3><i>1</i> Tipo de vehículo</h3>
            <div class="chips" id="b-types">${types.map((t) => `<button type="button" class="chip" data-btype="${t}">${VEHICLES[t].icon} ${VEHICLES[t].label}</button>`).join("")}</div></section>
          <section class="panel step"><h3><i>2</i> Servicio</h3><div class="svc-pick" id="b-svcs"></div></section>
          <section class="panel step"><h3><i>3</i> Día y hora</h3>
            <div class="chips scroll" id="b-days">${days.map((k) => `<button type="button" class="chip" data-day="${k}">${esc(dayLabel(k))}</button>`).join("")}</div>
            <div class="slots" id="b-slots"></div></section>
          <section class="panel step"><h3><i>4</i> Tus datos</h3>
            <div class="grid2">
              <label>Nombre<input name="name" autocomplete="name" required maxlength="60" placeholder="Tu nombre"></label>
              <label>Celular (WhatsApp)<input name="phone" inputmode="tel" autocomplete="tel" required maxlength="15" placeholder="300 123 4567"></label>
              <label id="b-plate-l">Placa<input name="plate" class="plate-input" maxlength="8" placeholder="ABC12D"></label>
              <label>Comentario<input name="notes" maxlength="200" placeholder="Opcional"></label>
            </div></section>
        </div>
        <aside class="panel book-sum">
          <h3>Resumen</h3>
          <table class="tbl" id="b-sum"></table>
          <button class="btn primary block big" id="b-ok">Confirmar reserva</button>
          <p class="small muted">Puedes cancelarla después desde el enlace que te damos.</p>
        </aside>
      </form>`;
    const f = $("#bf", view);
    f.phone.value = localStorage.getItem("g360-phone") || "";
    f.name.value = localStorage.getItem("g360-name") || "";
    f.plate.addEventListener("input", () => (f.plate.value = normPlate(f.plate.value)));
    f.addEventListener("click", onBookClick);
    f.onsubmit = submit;
    setType(st.type, true);
    markDay();
    loadSlots();
  }

  const summary = () => {
    const s = services.find((x) => x.id === st.serviceId);
    const box = $("#b-sum", view);
    if (!box) return;
    box.innerHTML = `
      <tr><td>Vehículo</td><td class="r">${VEHICLES[st.type]?.icon || ""} ${esc(VEHICLES[st.type]?.label || "—")}</td></tr>
      <tr><td>Servicio</td><td class="r">${s ? esc(s.name) : `<span class="muted">Elige uno</span>`}</td></tr>
      <tr><td>Día</td><td class="r">${st.date ? esc(dayLabel(st.date)) : "—"}</td></tr>
      <tr><td>Hora</td><td class="r">${st.time ? hourStr(st.time) : `<span class="muted">Elige una</span>`}</td></tr>
      <tr class="total"><td>Total</td><td class="r">${s ? money(s.price) : "—"}</td></tr>`;
  };
  const drawSvcs = () => {
    const list = services.filter((s) => s.vehicle_type === st.type);
    if (!list.some((s) => s.id === st.serviceId)) st.serviceId = list[0]?.id || null;
    $("#b-svcs", view).innerHTML = list.map((s) => `
      <button type="button" class="svc-opt ${s.id === st.serviceId ? "on" : ""}" data-bsvc="${s.id}">
        <span>${esc(s.name)}</span><b>${money(s.price)}</b></button>`).join("");
    summary();
  };
  const setType = (t) => {
    st.type = t;
    $$("#b-types .chip", view).forEach((c) => c.classList.toggle("on", c.dataset.btype === t));
    $("#b-plate-l", view).classList.toggle("hidden", t === "bicicleta");
    drawSvcs();
  };
  const markDay = () => $$("#b-days .chip", view).forEach((c) => c.classList.toggle("on", c.dataset.day === st.date));
  const loadSlots = async () => {
    const box = $("#b-slots", view);
    if (!box) return;
    if (!st.date) { box.innerHTML = `<p class="muted small">No hay días disponibles.</p>`; return; }
    box.innerHTML = `<div class="spinner"></div>`;
    try {
      const slots = await rpc("public_slots", { p_slug: lav.slug, p_date: st.date });
      if (!slots.some((s) => s.time === st.time && s.free > 0)) st.time = null;
      box.innerHTML = slots.length
        ? slots.map((s) => `<button type="button" class="slot ${s.time === st.time ? "on" : ""}" data-slot="${s.time}" ${s.free > 0 ? "" : "disabled"}>${hourStr(s.time)}</button>`).join("")
        : `<p class="muted small">No quedan horas este día. Prueba otro día.</p>`;
    } catch (e) { box.innerHTML = `<p class="small">${esc(errMsg(e))}</p>`; }
    summary();
  };
  function onBookClick(e) {
    const t = e.target.closest("[data-btype]"); if (t) setType(t.dataset.btype);
    const s = e.target.closest("[data-bsvc]"); if (s) { st.serviceId = s.dataset.bsvc; drawSvcs(); }
    const d = e.target.closest("[data-day]"); if (d) { st.date = d.dataset.day; markDay(); loadSlots(); }
    const h = e.target.closest("[data-slot]");
    if (h && !h.disabled) { st.time = h.dataset.slot; $$("#b-slots .slot", view).forEach((c) => c.classList.toggle("on", c === h)); summary(); }
  }
  async function submit(e) {
    e.preventDefault();
    const f = e.target;
    if (!st.serviceId) return toast("Elige un servicio", "err");
    if (!st.date) return toast("Elige el día", "err");
    if (!st.time) return toast("Elige la hora", "err");
    if (st.type !== "bicicleta" && normPlate(f.plate.value).length < 4) return toast("Escribe la placa", "err");
    const btn = $("#b-ok", view);
    btn.disabled = true;
    try {
      const r = await rpc("create_booking", {
        p_slug: lav.slug, p_date: st.date, p_time: st.time, p_type: st.type, p_plate: f.plate.value,
        p_name: f.name.value, p_phone: f.phone.value, p_service: st.serviceId, p_notes: f.notes.value,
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
  }

  // ---------------------------------------------------------- mis reservas
  async function drawMine() {
    view.innerHTML = `<h2>Mis reservas</h2><div class="spinner"></div>`;
    const list = (await Promise.all(mine().map((x) => rpc("public_booking", { p_id: x }).catch(() => null)))).filter(Boolean)
      .sort((a, b) => (b.date_key + b.slot).localeCompare(a.date_key + a.slot));
    if (st.tab !== "mis") return;
    view.innerHTML = `<h2>Mis reservas</h2>
      <section class="panel">${list.map((b) => {
        const L = label(b);
        return `<a class="card mine-item" href="#/reserva/${b.id}">
          <div class="row between"><span class="plate">${VEHICLES[b.vehicle_type]?.icon || ""} ${esc(b.plate || b.client_name)}</span>
            <span class="tag ${L.cls}">${esc(L.title)}</span></div>
          <div class="small">${esc(b.service_name)} · ${money(b.price)}</div>
          <div class="small muted">${esc(dateStr(b.date_key))} · ${hourStr(b.slot)} · ${esc(b.lavadero.name)}</div></a>`;
      }).join("") || `<p class="empty">Aún no tienes reservas en este celular.</p>
        ${lav.booking_enabled ? `<div class="center"><button class="btn primary" data-go="reservar">Reservar ahora</button></div>` : ""}`}</section>`;
  }

  view.addEventListener("click", (e) => {
    const go = e.target.closest("[data-go]"); if (go) setTab(go.dataset.go);
    const p = e.target.closest("[data-ptype]"); if (p) { st.priceType = p.dataset.ptype; drawPrices(); }
    const b = e.target.closest("[data-book]");
    if (b) {
      const s = services.find((x) => x.id === b.dataset.book);
      st.type = s.vehicle_type; st.serviceId = s.id;
      setTab("reservar");
    }
  });
  setTab("precios");
}

// ============================================================ estado de reserva
function label(b) {
  if (b.status === "llego") {
    return {
      cola: { title: "En cola", icon: "⏳", cls: "", text: "Ya estás en la fila. En un momento empezamos." },
      lavando: { title: "Lavando", icon: "🧽", cls: "", text: "Estamos lavando tu vehículo." },
      listo: { title: "Listo para recoger", icon: "✨", cls: "ok", text: "Tu vehículo quedó listo. Puedes pasar por él." },
      cobrado: { title: "Entregado", icon: "✅", cls: "muted", text: "¡Gracias por tu visita! Te esperamos pronto." },
      cancelado: { title: "Anulado", icon: "✕", cls: "muted", text: "Este servicio fue anulado." },
    }[b.order_status] || { title: "Recibido", icon: "🏁", cls: "", text: "Recibimos tu vehículo." };
  }
  return {
    pendiente: { title: "Por confirmar", icon: "📨", cls: "warn", text: "Recibimos tu reserva. El lavadero la confirmará pronto por WhatsApp." },
    confirmada: { title: "Confirmada", icon: "✅", cls: "ok", text: "Tu reserva está confirmada. ¡Te esperamos!" },
    cancelada: { title: "Cancelada", icon: "✕", cls: "muted", text: "Esta reserva fue cancelada." },
    no_vino: { title: "No asististe", icon: "⌛", cls: "muted", text: "La hora de la reserva ya pasó." },
  }[b.status] || { title: b.status, icon: "", cls: "", text: "" };
}

async function bookingPage(root, id, setTimer) {
  frame(root, null).innerHTML = `<div class="spinner"></div>`;
  const steps = ["pendiente", "confirmada", "cola", "lavando", "listo", "cobrado"];
  let framed = false;
  const draw = async () => {
    let b;
    try { b = await rpc("public_booking", { p_id: id }); } catch (e) { return toast(errMsg(e), "err"); }
    if (!b) { $("#pv", root).innerHTML = `<div class="panel center"><h2>No encontramos esta reserva</h2></div>`; return; }
    remember(b.id);
    const lav = b.lavadero;
    if (!framed) { frame(root, lav); framed = true; document.title = `Mi reserva · ${lav.name}`; }
    const view = $("#pv", root);
    const L = label(b);
    const cur = b.status === "llego" ? b.order_status : b.status;
    const idx = steps.indexOf(cur);
    const open = b.status === "pendiente" || b.status === "confirmada";
    view.innerHTML = `
      <div class="row between wrap"><h2>Mi reserva</h2><a class="btn sm ghost" href="#/r/${esc(lav.slug)}">← Precios y reservas</a></div>
      <section class="panel track">
        <div class="track-head"><div class="track-icon">${L.icon}</div>
          <div><span class="tag ${L.cls}">${esc(L.title)}</span><h3>${esc(L.text)}</h3></div></div>
        ${idx >= 0 ? `<ol class="steps">${["Recibida", "Confirmada", "En cola", "Lavando", "Lista", "Entregada"].map((s, i) => `<li class="${i <= idx ? "done" : ""} ${i === idx ? "cur" : ""}">${s}</li>`).join("")}</ol>` : ""}
      </section>
      <div class="kpis">
        <div class="kpi"><span>Día</span><b class="kpi-sm">${esc(dateStr(b.date_key))}</b></div>
        <div class="kpi"><span>Hora</span><b class="kpi-sm">${hourStr(b.slot)}</b></div>
        <div class="kpi"><span>Vehículo</span><b class="kpi-sm">${VEHICLES[b.vehicle_type]?.icon || ""} ${esc(b.plate || VEHICLES[b.vehicle_type]?.label || "")}</b></div>
        <div class="kpi good"><span>Valor</span><b>${money(b.order_total ?? b.price)}</b><small>${esc(b.service_name)}</small></div>
      </div>
      <section class="panel">
        <h3>${esc(lav.name)}</h3>
        ${lav.address ? `<p class="small">📍 ${esc(lav.address)} · <a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(lav.address)}">Ver en el mapa ↗</a></p>` : ""}
        <div class="row wrap">
          ${lav.phone ? `<a class="btn success" target="_blank" rel="noopener" href="${waLink(lav.phone, `Hola, tengo una reserva para el ${dateStr(b.date_key)} a las ${hourStr(b.slot)} (${b.plate || b.client_name}).`)}">💬 Escribir al lavadero</a>` : ""}
          ${open ? `<button class="btn ghost" id="cancel">Cancelar reserva</button>` : ""}
        </div>
        <p class="small muted">Guarda este enlace: la página se actualiza sola con el estado de tu vehículo.</p>
      </section>`;
    const c = $("#cancel", view);
    if (c) c.onclick = async () => {
      if (!(await confirmBox("¿Seguro que quieres cancelar la reserva?", "Sí, cancelar"))) return;
      try { await rpc("cancel_booking", { p_id: id }); toast("Reserva cancelada"); draw(); } catch (e) { toast(errMsg(e), "err"); }
    };
  };
  await draw();
  setTimer(setInterval(() => document.visibilityState === "visible" && draw(), 20000));
}
