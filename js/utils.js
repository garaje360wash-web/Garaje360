export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const fmt = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
export const money = (n) => fmt.format(Math.round(Number(n) || 0));
export const parseMoney = (v) => Number(String(v ?? "").replace(/[^\d]/g, "")) || 0;
export const fmtInput = (n) => (n ? Number(n).toLocaleString("es-CO") : "");
export const sum = (arr, f = (x) => x) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);

export const dateKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const monthStart = () => dateKey(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
export const timeStr = (ms) => (ms ? new Date(ms).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" }) : "");
export const dateStr = (k) => {
  if (!k) return "";
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es-CO", { weekday: "short", day: "numeric", month: "short" });
};
export const elapsed = (ms) => {
  if (!ms) return "";
  const m = Math.max(0, Math.floor((Date.now() - ms) / 60000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

export const VEHICLES = {
  moto: { label: "Moto", icon: "🏍️" },
  carro: { label: "Carro", icon: "🚗" },
  camioneta: { label: "Camioneta", icon: "🛻" },
  pesado: { label: "Pesado", icon: "🚚" },
  bicicleta: { label: "Bicicleta", icon: "🚲" },
};
export const STATUS = { cola: "En cola", lavando: "Lavando", listo: "Listo · por cobrar", cobrado: "Cobrado", cancelado: "Cancelado" };
export const ROLE_LABEL = { owner: "Dueño", cashier: "Caja", washer: "Lavador" };

export const normPlate = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const digits = (s) => String(s || "").replace(/\D/g, "");
export const randCode = (n = 6) => {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint32Array(n)), (x) => a[x % a.length]).join("");
};

const ERRORS = [
  [/invalid login credentials/i, "Correo o contraseña incorrectos."],
  [/email not confirmed/i, "Confirma tu correo: revisa tu bandeja de entrada (y spam)."],
  [/user already registered/i, "Ese correo ya tiene cuenta. Usa «Entrar»."],
  [/password should be at least/i, "La contraseña debe tener al menos 6 caracteres."],
  [/anonymous sign-ins are disabled/i, "Activa «Anonymous sign-ins» en Supabase (ver README) para el ingreso de lavadores."],
  [/rate limit|too many/i, "Demasiados intentos. Espera unos minutos."],
  [/row-level security|permission denied/i, "No tienes permiso para esta acción."],
  [/failed to fetch|network/i, "Sin conexión a internet."],
  [/lavaderos_slug_key/i, "Esa dirección ya la usa otro lavadero. Prueba otra."],
  [/lavaderos_slug_check/i, "La dirección solo puede tener minúsculas, números y guiones (3 a 40)."],
  [/lavaderos_hours_check/i, "Revisa el horario: la apertura debe ser antes del cierre."],
  [/duplicate key/i, "Ese registro ya existe."],
];
export const errMsg = (e) => {
  const m = e?.message || String(e);
  return ERRORS.find(([re]) => re.test(m))?.[1] || m;
};

export function toast(msg, type = "ok") {
  let box = $("#toasts");
  if (!box) {
    box = document.createElement("div");
    box.id = "toasts";
    document.body.appendChild(box);
  }
  const t = document.createElement("div");
  t.className = `toast ${type}`;
  t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => t.classList.add("out"), 3200);
  setTimeout(() => t.remove(), 3700);
}

export function modal(html, { onClose } = {}) {
  const bg = document.createElement("div");
  bg.className = "modal-bg";
  bg.innerHTML = `<div class="modal" role="dialog">${html}</div>`;
  document.body.appendChild(bg);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    bg.remove();
    onClose?.();
  };
  bg.addEventListener("click", (e) => {
    if (e.target === bg || e.target.closest("[data-close]")) close();
  });
  bg.querySelector("input,select")?.focus();
  return { el: bg.querySelector(".modal"), close };
}

export function confirmBox(msg, okLabel = "Confirmar", danger = true) {
  return new Promise((res) => {
    let ok = false;
    const m = modal(
      `<p>${esc(msg)}</p><div class="row end"><button class="btn ghost" data-close>Cancelar</button>
       <button class="btn ${danger ? "danger" : "primary"}" id="cf-ok">${esc(okLabel)}</button></div>`,
      { onClose: () => res(ok) }
    );
    m.el.querySelector("#cf-ok").onclick = () => { ok = true; m.close(); };
  });
}

// Redibuja un contenedor conservando lo que el usuario estaba escribiendo.
export function redraw(el, html) {
  const vals = {};
  el.querySelectorAll("input[id],select[id],textarea[id]").forEach((i) => {
    vals[i.id] = i.type === "checkbox" ? i.checked : i.value;
  });
  const focus = document.activeElement?.id;
  el.innerHTML = html;
  for (const [id, v] of Object.entries(vals)) {
    const i = el.querySelector("#" + CSS.escape(id));
    if (!i || (i.dataset.fresh !== undefined && id !== focus)) continue;
    if (i.type === "checkbox") i.checked = v;
    else if (i.tagName !== "SELECT" || [...i.options].some((o) => o.value === v)) i.value = v;
  }
  if (focus) el.querySelector("#" + CSS.escape(focus))?.focus();
}

export const moneyInput = (input) =>
  input.addEventListener("input", () => {
    const n = parseMoney(input.value);
    input.value = fmtInput(n);
  });

export function bars(rows, { fmtVal = money } = {}) {
  if (!rows.length) return `<p class="muted">Sin datos.</p>`;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return `<div class="bars">${rows
    .map(
      (r) => `<div class="bar-row"><span class="bar-label">${esc(r.label)}</span>
      <span class="bar"><i style="width:${(r.value / max) * 100}%"></i></span>
      <span class="bar-val">${fmtVal(r.value)}${r.extra ? ` <small class="muted">${esc(r.extra)}</small>` : ""}</span></div>`
    )
    .join("")}</div>`;
}

export const BOOKING = {
  pendiente: { label: "Por confirmar", cls: "warn" },
  confirmada: { label: "Confirmada", cls: "ok" },
  llego: { label: "Llegó", cls: "" },
  cancelada: { label: "Cancelada", cls: "muted" },
  no_vino: { label: "No vino", cls: "muted" },
};
/** Enlace de WhatsApp. Celulares colombianos de 10 dígitos reciben el +57. */
export const waLink = (phone, text = "") => {
  let p = digits(phone);
  if (p.length === 10 && p.startsWith("3")) p = "57" + p;
  return `https://wa.me/${p}${text ? "?text=" + encodeURIComponent(text) : ""}`;
};
export const hourStr = (hm) => {
  const [h, m] = String(hm || "").split(":").map(Number);
  if (isNaN(h)) return "";
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`;
};
export const publicUrl = (slug) => `${location.origin}${location.pathname}#/r/${slug}`;

// Categorías de gastos
export const EXPENSE_CATS = {
  insumos: { label: "Insumos", icon: "🧴" },
  agua: { label: "Agua", icon: "💧" },
  energia: { label: "Energía", icon: "⚡" },
  arriendo: { label: "Arriendo", icon: "🏠" },
  nomina: { label: "Pagos a personal", icon: "👷" },
  otros: { label: "Otros", icon: "📦" },
};
export const catOf = (x) => EXPENSE_CATS[x?.category] || EXPENSE_CATS.otros;
export const INSUMOS_SUGERIDOS = ["Shampoo", "Desengrasante", "Cera", "Silicona", "Abrillantador de llantas", "Polish", "Microfibras",
  "Esponjas", "Cepillos", "Ambientador", "Limpiavidrios", "Jabón", "Hidrolavadora (repuestos)", "Recibo de agua", "Carrotanque de agua"];
export const monthEnd = (k) => { const [y, m] = k.split("-").map(Number); return dateKey(new Date(y, m, 0)); };
