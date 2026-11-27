import { rows } from "../supabase.js";
import { store, onChange, isOwner, save, addOrder, nextWasher, activeWashers, pctFor } from "../store.js";
import { $, $$, esc, money, VEHICLES, normPlate, digits, parseMoney, fmtInput, moneyInput, toast, dateKey, dateStr } from "../utils.js";

export function renderRegister(el) {
  let type = "moto";
  let serviceId = null;
  let lookupTimer = null;
  let booking = store.prefill; // viene de "Reservas → Llegó"
  store.prefill = null;

  el.innerHTML = `<div class="panel narrow">
    <h2>Registrar vehículo</h2>
    <div id="from-booking"></div>
    <form id="rf" autocomplete="off">
      <div class="chips" id="types">${Object.entries(VEHICLES).map(([k, v]) =>
        `<button type="button" class="chip ${k === type ? "on" : ""}" data-type="${k}">${v.icon} ${v.label}</button>`).join("")}</div>
      <label id="plate-l">Placa<input name="plate" class="plate-input" maxlength="8" placeholder="ABC12D" autofocus></label>
      <div id="client-info"></div>
      <div class="grid2">
        <label>Cliente<input name="name" placeholder="Opcional"></label>
        <label id="phone-l">Celular<input name="phone" inputmode="tel" placeholder="Opcional"></label>
      </div>
      <label>Servicio</label>
      <div class="chips" id="svcs"></div>
      <div class="grid2">
        <label>Precio<input name="price" inputmode="numeric" required></label>
        <label>Lavador<select name="washer" id="washer-sel"></select></label>
      </div>
      <label class="check"><input type="checkbox" name="courtesy"> 🎁 Cortesía (no se cobra)${isOwner() ? "" : " · requiere aprobación del dueño"}</label>
      <label>Notas<input name="notes" placeholder="Ej: casco, rayón en el tanque…"></label>
      <button class="btn primary block big">Registrar en cola</button>
    </form></div>`;

  const f = $("#rf", el);
  moneyInput(f.price);

  const drawServices = () => {
    const list = store.services.filter((s) => s.active !== false && s.vehicleType === type);
    if (!list.some((s) => s.id === serviceId)) {
      serviceId = list[0]?.id || null;
      f.price.value = fmtInput(list[0]?.price);
    }
    $("#svcs", el).innerHTML = list.length
      ? list.map((s) => `<button type="button" class="chip ${s.id === serviceId ? "on" : ""}" data-svc="${s.id}">${esc(s.name)} · ${money(s.price)}</button>`).join("")
      : `<p class="muted small">No hay servicios para ${VEHICLES[type].label}. ${isOwner() ? `<a href="#/ajustes">Crea uno en Ajustes</a>.` : "Pídele al dueño que los cree."}</p>`;
  };

  const drawWashers = () => {
    const sel = $("#washer-sel", el);
    const cur = sel.value || "auto";
    const sug = nextWasher();
    sel.innerHTML = `<option value="auto">Automático${sug ? ` (→ ${esc(sug.name)})` : ""}</option>` +
      activeWashers().map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join("");
    sel.value = [...sel.options].some((o) => o.value === cur) ? cur : "auto";
  };

  const setType = (t) => {
    type = t;
    $$("#types .chip", el).forEach((c) => c.classList.toggle("on", c.dataset.type === t));
    $("#plate-l", el).classList.toggle("hidden", t === "bicicleta");
    f.phone.placeholder = t === "bicicleta" ? "Para reconocer al cliente" : "Opcional";
    serviceId = null;
    drawServices();
  };

  const clientKey = () => (type === "bicicleta" ? (digits(f.phone.value).length >= 7 ? "BICI-" + digits(f.phone.value) : "") : normPlate(f.plate.value));

  const lookup = () => {
    clearTimeout(lookupTimer);
    lookupTimer = setTimeout(async () => {
      const key = clientKey();
      const info = $("#client-info", el);
      if (key.length < 4) { info.innerHTML = ""; return; }
      try {
        const [c] = await rows("clients", (q) => q.eq("lavadero_id", store.lid).eq("key", key));
        if (key !== clientKey()) return; // el usuario siguió escribiendo
        if (!c) { info.innerHTML = `<p class="hint">Cliente nuevo</p>`; return; }
        if (!f.name.value) f.name.value = c.name || "";
        if (!f.phone.value) f.phone.value = c.phone || "";
        if (c.vehicleType && c.vehicleType !== type && type !== "bicicleta") setType(c.vehicleType);
        info.innerHTML = `<p class="hint good">⭐ Cliente frecuente · ${c.visits || 1} visita(s) · última: ${esc(c.lastService || "")} ${c.lastDate ? "(" + dateStr(c.lastDate) + ")" : ""}</p>`;
      } catch { info.innerHTML = ""; }
    }, 350);
  };

  el.addEventListener("click", (e) => {
    const t = e.target.closest("[data-type]");
    if (t) setType(t.dataset.type);
    const s = e.target.closest("[data-svc]");
    if (s) {
      serviceId = s.dataset.svc;
      f.price.value = fmtInput(store.services.find((x) => x.id === serviceId)?.price);
      drawServices();
    }
  });
  f.plate.addEventListener("input", () => { f.plate.value = normPlate(f.plate.value); lookup(); });
  f.phone.addEventListener("input", () => type === "bicicleta" && lookup());

  f.onsubmit = (e) => {
    e.preventDefault();
    const plate = type === "bicicleta" ? "" : normPlate(f.plate.value);
    if (type !== "bicicleta" && plate.length < 4) return toast("Escribe la placa", "err");
    if (type === "bicicleta" && !f.name.value.trim() && !f.phone.value.trim()) return toast("Para bicicletas escribe nombre o celular del cliente", "err");
    const svc = store.services.find((s) => s.id === serviceId);
    if (!svc) return toast("Elige un servicio", "err");
    const w = f.washer.value === "auto" ? nextWasher() : store.washers.find((x) => x.id === f.washer.value);
    if (!w) return toast("No hay lavadores activos. Agrégalos en Equipo.", "err");
    const price = parseMoney(f.price.value);
    const pct = pctFor(svc, w);
    const now = Date.now();
    const key = clientKey();
    const order = {
      id: crypto.randomUUID(), lavaderoId: store.lid,
      plate, vehicleType: type, clientKey: key,
      clientName: f.name.value.trim(), phone: f.phone.value.trim(),
      serviceId: svc.id, serviceName: svc.name, price,
      washerId: w.id, washerName: w.name, commissionPct: pct, commission: Math.round((price * pct) / 100),
      status: "cola", courtesy: f.courtesy.checked ? (isOwner() ? "aprobada" : "pendiente") : "",
      notes: f.notes.value.trim(), createdMs: now, dateKey: dateKey(),
      createdBy: store.profile.userId, createdByName: store.profile.name,
    };
    addOrder(order);
    if (booking) {
      save({ kind: "update", table: "bookings", match: { id: booking.bookingId }, values: { status: "llego", orderId: order.id } });
      booking = null;
      $("#from-booking", el).innerHTML = "";
    }
    if (key)
      save({ kind: "rpc", fn: "touch_client", args: {
        p_key: key, p_plate: plate, p_type: type, p_name: order.clientName, p_phone: order.phone,
        p_service: svc.name, p_date: order.dateKey, p_ms: now,
      } });
    toast(`${plate || order.clientName || "Bicicleta"} → ${w.name} ✔`);
    f.reset();
    $("#client-info", el).innerHTML = "";
    serviceId = null;
    drawServices();
    drawWashers();
    f.plate.focus();
  };

  setType("moto");
  drawWashers();
  if (booking) {
    $("#from-booking", el).innerHTML = `<p class="tag ok">📅 Reserva de ${esc(booking.name)}: revisa y registra.</p>`;
    setType(booking.vehicleType || "moto");
    f.plate.value = booking.plate;
    f.name.value = booking.name;
    f.phone.value = booking.phone;
    f.notes.value = booking.notes;
    const svc = store.services.find((x) => x.id === booking.serviceId && x.vehicleType === type);
    if (svc) { serviceId = svc.id; f.price.value = fmtInput(svc.price); drawServices(); }
    lookup();
  }
  const off = onChange(() => { drawServices(); if (document.activeElement?.id !== "washer-sel") drawWashers(); });
  return () => { off(); clearTimeout(lookupTimer); };
}
