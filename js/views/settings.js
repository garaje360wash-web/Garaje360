import { store, onChange, save, methods, defaultPct, CASH } from "../store.js";
import { $, $$, esc, money, VEHICLES, parseMoney, fmtInput, moneyInput, modal, toast, publicUrl } from "../utils.js";

const DAYS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

export function renderSettings(el) {
  el.innerHTML = `
    <section class="panel">
      <h3>🏪 Lavadero</h3>
      <form id="lav-form" class="grid2">
        <label>Nombre<input name="name"></label>
        <label>Comisión general de lavadores (%)<input name="pct" inputmode="numeric"></label>
        <label class="span2">Medios de pago (separados por coma; "Efectivo" siempre va primero)<input name="methods"></label>
        <div class="span2 row between"><span class="small">Código para que los lavadores entren: <b class="code" id="lav-code"></b></span>
          <button class="btn primary">Guardar</button></div>
      </form>
    </section>
    <section class="panel">
      <h3>🌐 Página para clientes (precios y reservas)</h3>
      <form id="pub-form" class="grid2">
        <label class="check span2"><input type="checkbox" name="enabled"> Recibir reservas en línea</label>
        <label class="span2">Dirección de tu página
          <div class="row nowrap"><span class="small muted">…/#/r/</span><input name="slug" maxlength="40" placeholder="garaje360"></div></label>
        <label>WhatsApp del lavadero<input name="phone" inputmode="tel" placeholder="3001234567"></label>
        <label>Dirección física<input name="address" placeholder="Calle 80 # 20-15, Bogotá"></label>
        <label>Abre<input type="time" name="open" step="900"></label>
        <label>Cierra<input type="time" name="close" step="900"></label>
        <label>Cada turno dura (minutos)<input name="slot" inputmode="numeric"></label>
        <label>Vehículos por turno<input name="cap" inputmode="numeric"></label>
        <div class="span2"><span class="small">Días cerrados:</span>
          <div class="chips" id="closed">${DAYS.map((d, i) => `<button type="button" class="chip" data-day="${i}">${d}</button>`).join("")}</div></div>
        <div class="span2 row between wrap"><a id="pub-link" target="_blank" rel="noopener" class="small"></a>
          <button class="btn primary">Guardar</button></div>
      </form>
    </section>
    <section class="panel">
      <div class="row between"><h3>🧴 Servicios y precios</h3><button class="btn primary sm" id="add-svc">+ Nuevo servicio</button></div>
      <div id="svc-list"></div>
    </section>`;

  const f = $("#lav-form", el);
  const fill = () => {
    f.name.value = store.lav?.name || "";
    f.pct.value = defaultPct();
    f.methods.value = methods().join(", ");
    $("#lav-code", el).textContent = store.lav?.code || "";
  };
  fill();

  // ---- página pública
  const pf = $("#pub-form", el);
  let closed = [];
  const drawClosed = () => $$("#closed .chip", el).forEach((c) => c.classList.toggle("on", closed.includes(Number(c.dataset.day))));
  const fillPub = () => {
    const l = store.lav || {};
    pf.enabled.checked = l.bookingEnabled !== false;
    pf.slug.value = l.slug || "";
    pf.phone.value = l.phone || "";
    pf.address.value = l.address || "";
    pf.open.value = l.openTime || "08:00";
    pf.close.value = l.closeTime || "18:00";
    pf.slot.value = l.slotMinutes ?? 30;
    pf.cap.value = l.slotCapacity ?? 2;
    closed = [...(l.closedDays || [])];
    drawClosed();
    const a = $("#pub-link", el);
    a.href = l.slug ? publicUrl(l.slug) : "#";
    a.textContent = l.slug ? "Ver mi página ↗" : "";
  };
  fillPub();
  $("#closed", el).addEventListener("click", (e) => {
    const c = e.target.closest("[data-day]");
    if (!c) return;
    const d = Number(c.dataset.day);
    closed = closed.includes(d) ? closed.filter((x) => x !== d) : [...closed, d].sort();
    drawClosed();
  });
  pf.onsubmit = (e) => {
    e.preventDefault();
    const slug = pf.slug.value.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)) return toast("La dirección: solo minúsculas, números y guiones (mínimo 3)", "err");
    if (!pf.open.value || !pf.close.value || pf.open.value >= pf.close.value) return toast("La hora de apertura debe ser antes del cierre", "err");
    const slot = Number(pf.slot.value), cap = Number(pf.cap.value);
    if (!(slot >= 10 && slot <= 240)) return toast("El turno debe durar entre 10 y 240 minutos", "err");
    if (!(cap >= 1 && cap <= 50)) return toast("Vehículos por turno: entre 1 y 50", "err");
    save({ kind: "update", table: "lavaderos", match: { id: store.lid }, values: {
      bookingEnabled: pf.enabled.checked, slug, phone: pf.phone.value.trim(), address: pf.address.value.trim(),
      openTime: pf.open.value.slice(0, 5), closeTime: pf.close.value.slice(0, 5), slotMinutes: slot, slotCapacity: cap, closedDays: closed,
    } }, "Página de clientes guardada");
  };

  f.onsubmit = (e) => {
    e.preventDefault();
    const ms = [...new Set(f.methods.value.split(",").map((s) => s.trim()).filter(Boolean))].filter((m) => m.toLowerCase() !== CASH.toLowerCase());
    save({ kind: "update", table: "lavaderos", match: { id: store.lid }, values: {
      name: f.name.value.trim() || store.lav.name,
      defaultCommission: Number(f.pct.value) || 0,
      paymentMethods: [CASH, ...ms],
    } }, "Ajustes guardados");
  };

  const drawSvcs = () => {
    const groups = Object.entries(VEHICLES).map(([k, v]) => {
      const list = store.services.filter((s) => s.vehicleType === k);
      if (!list.length) return "";
      return `<h4>${v.icon} ${v.label}</h4><table class="tbl">${list.map((s) => `<tr class="${s.active === false ? "off" : ""}">
        <td>${esc(s.name)}</td><td class="r">${money(s.price)}</td>
        <td class="r small muted">${s.commissionPct ?? defaultPct()}% com.</td>
        <td class="r nowrap"><button class="btn xs ghost" data-svc="${s.id}">Editar</button>
        <button class="btn xs ghost" data-svc-toggle="${s.id}">${s.active === false ? "Activar" : "Ocultar"}</button></td></tr>`).join("")}</table>`;
    }).join("");
    $("#svc-list", el).innerHTML = groups || `<p class="muted">Sin servicios.</p>`;
  };

  function editSvc(s = {}) {
    const m = modal(`<h3>${s.id ? "Editar" : "Nuevo"} servicio</h3>
      <label>Nombre<input id="s-name" value="${esc(s.name || "")}" placeholder="Lavado completo"></label>
      <label>Tipo de vehículo<select id="s-type">${Object.entries(VEHICLES).map(([k, v]) =>
        `<option value="${k}" ${k === (s.vehicleType || "moto") ? "selected" : ""}>${v.icon} ${v.label}</option>`).join("")}</select></label>
      <label>Precio<input id="s-price" inputmode="numeric" value="${fmtInput(s.price)}"></label>
      <label>Comisión % para este servicio <small class="muted">(vacío = la del lavador o la general)</small>
        <input id="s-pct" inputmode="numeric" value="${s.commissionPct ?? ""}"></label>
      <div class="row end"><button class="btn ghost" data-close>Cancelar</button><button class="btn primary" id="s-ok">Guardar</button></div>`);
    moneyInput($("#s-price", m.el));
    $("#s-ok", m.el).onclick = () => {
      const name = $("#s-name", m.el).value.trim();
      const price = parseMoney($("#s-price", m.el).value);
      const pct = $("#s-pct", m.el).value.trim();
      if (!name || !price) return toast("Nombre y precio son obligatorios", "err");
      const data = { name, price, vehicleType: $("#s-type", m.el).value, commissionPct: pct === "" ? null : Number(pct) };
      if (s.id) save({ kind: "update", table: "services", match: { id: s.id }, values: data }, "Servicio actualizado");
      else save({ kind: "insert", table: "services", values: { ...data, id: crypto.randomUUID(), lavaderoId: store.lid, active: true, createdMs: Date.now() } }, "Servicio creado");
      m.close();
    };
  }

  el.addEventListener("click", (e) => {
    const t = e.target;
    if (t.id === "add-svc") editSvc();
    if (t.dataset.svc) editSvc(store.services.find((s) => s.id === t.dataset.svc));
    if (t.dataset.svcToggle) {
      const s = store.services.find((x) => x.id === t.dataset.svcToggle);
      save({ kind: "update", table: "services", match: { id: s.id }, values: { active: s.active === false } });
    }
  });

  drawSvcs();
  const off = onChange(() => { drawSvcs(); if (!f.contains(document.activeElement)) fill(); if (!pf.contains(document.activeElement)) fillPub(); });
  return off;
}
