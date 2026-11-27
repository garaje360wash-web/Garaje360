import { sb, isConfigured, rows, rpc, live, onQueue, pendingWrites, setWriteErrorHandler } from "./supabase.js";
import { store, emit, onChange, isOwner, setServerOrders } from "./store.js";
import { $, esc, toast, dateKey, errMsg, ROLE_LABEL, modal } from "./utils.js";
import { renderLogin, renderOnboarding, washerLogin } from "./views/login.js";
import { renderBoard } from "./views/board.js";
import { renderRegister } from "./views/register.js";
import { renderCash } from "./views/cash.js";
import { renderTeam } from "./views/team.js";
import { renderReports } from "./views/reports.js";
import { renderSettings } from "./views/settings.js";
import { renderWasher } from "./views/washer.js";
import { renderBookings } from "./views/bookings.js";
import { renderExpenses } from "./views/expenses.js";
import { renderPublic } from "./views/public.js";

const root = $("#app");
const PUBLIC_RE = /^#\/(r|reserva)\/([\w-]+)/;

const ROUTES = {
  tablero: { label: "Tablero", icon: "📋", roles: ["owner", "cashier"], view: renderBoard },
  reservas: { label: "Reservas", icon: "📅", roles: ["owner", "cashier"], view: renderBookings },
  registrar: { label: "Registrar", icon: "➕", roles: ["owner", "cashier"], view: renderRegister },
  caja: { label: "Caja", icon: "💵", roles: ["owner", "cashier"], view: renderCash },
  gastos: { label: "Gastos", icon: "🧾", roles: ["owner", "cashier"], view: renderExpenses },
  equipo: { label: "Equipo", icon: "👥", roles: ["owner", "cashier"], view: renderTeam },
  reportes: { label: "Reportes", icon: "📊", roles: ["owner"], view: renderReports },
  ajustes: { label: "Ajustes", icon: "⚙️", roles: ["owner"], view: renderSettings },
};

let subs = [];
let viewCleanup = null;
let dayTimer = null;
let currentUid = null;

const onErr = (e) => { console.error(e); toast(errMsg(e), "err"); };
setWriteErrorHandler(onErr);

function stopSession() {
  subs.forEach((u) => u());
  subs = [];
  viewCleanup?.();
  viewCleanup = null;
  clearInterval(dayTimer);
  window.onhashchange = null;
  Object.assign(store, { lav: null, services: [], washers: [], orders: new Map(), bookings: [], prefill: null, profile: null, lid: null });
}

export function screen(html) {
  root.innerHTML = `<div class="auth-wrap"><div class="auth-card center">${html}</div></div>`;
}

export async function logout() {
  if (store.profile?.role === "washer") await rpc("washer_logout").catch(() => {});
  await sb.auth.signOut();
}

function noAccess(msg) {
  stopSession();
  screen(`<img class="auth-logo" src="./icons/logo.webp" alt="Garaje360" width="180" height="180"><p>${esc(msg)}</p>
    <button class="btn primary" id="out">Cerrar sesión</button>`);
  $("#out").onclick = logout;
}

if (!isConfigured) {
  screen(`<img class="auth-logo" src="./icons/logo.webp" alt="Garaje360" width="180" height="180">
    <h2>Falta configurar Supabase</h2>
    <p>Edita <code>js/supabase-config.js</code> con la URL y la clave <i>anon</i> de tu proyecto.
    Las instrucciones están en el <code>README.md</code>.</p>`);
} else if (PUBLIC_RE.test(location.hash)) {
  // Página pública para clientes: precios, reservas y seguimiento (sin iniciar sesión).
  const [, kind, id] = location.hash.match(PUBLIC_RE);
  renderPublic(root, kind, id);
} else {
  sb.auth.onAuthStateChange((event, session) => {
    // No llamar a Supabase dentro del callback (recomendación oficial): diferirlo.
    setTimeout(() => {
      const uid = session?.user?.id || null;
      if (uid && uid === currentUid && event !== "SIGNED_IN") return; // refresco de token
      if (uid && uid === currentUid && store.profile) return;
      currentUid = uid;
      boot(session);
    }, 0);
  });
}

/** Carga el perfil del usuario y arranca la pantalla que le corresponde. */
export async function boot(session) {
  stopSession();
  store.session = session;
  if (!session) return renderLogin(root);
  if (washerLogin.pending) return; // el login de lavador termina y vuelve a llamar boot()

  screen(`<div class="spinner"></div><p class="muted">Cargando…</p>`);
  const uid = session.user.id;
  const anon = !!session.user.is_anonymous;
  try {
    let [profile] = await rows("profiles", (q) => q.eq("user_id", uid));
    if (!profile && !anon && (await rpc("claim_invite"))) [profile] = await rows("profiles", (q) => q.eq("user_id", uid));
    if (!profile) return anon ? renderLogin(root) : renderOnboarding(root, session);
    if (!profile.active) return noAccess("Tu cuenta fue desactivada. Habla con el dueño del lavadero.");
    const [lav] = await rows("lavaderos", (q) => q.eq("id", profile.lavaderoId));
    if (!lav) return noAccess(profile.role === "washer" ? "Tu usuario de lavador está desactivado." : "No tienes acceso a este lavadero.");
    store.profile = profile;
    store.lid = profile.lavaderoId;
    store.lav = lav;
    startSession();
  } catch (e) {
    console.error(e);
    screen(`<p>No se pudo cargar: ${esc(errMsg(e))}</p><button class="btn primary" id="retry">Reintentar</button>
      <button class="btn ghost" id="out">Cerrar sesión</button>`);
    $("#retry").onclick = () => boot(session);
    $("#out").onclick = logout;
  }
}

function startSession() {
  const lid = store.lid;
  const byLav = `lavadero_id=eq.${lid}`;
  const uid = store.profile.userId;

  subs.push(
    live("lavaderos", { eq: { id: lid }, channelFilter: `id=eq.${lid}` }, ([l]) => { if (l) { store.lav = l; emit(); } }, onErr),
    // Si el dueño desactiva la cuenta o cambia el PIN, se cierra el acceso al instante.
    live("profiles", { eq: { userId: uid }, channelFilter: `user_id=eq.${uid}`, key: (r) => r.userId }, ([p]) => {
      if (!p || !p.active) noAccess("Tu acceso fue desactivado o cambió tu PIN.");
    }, () => {})
  );

  if (store.profile.role !== "washer") {
    subs.push(
      live("services", { eq: { lavaderoId: lid }, channelFilter: byLav }, (list) => {
        store.services = list.sort((a, b) => (a.vehicleType || "").localeCompare(b.vehicleType || "") || a.price - b.price);
        emit();
      }, onErr),
      live("washers", { eq: { lavaderoId: lid }, channelFilter: byLav }, (list) => { store.washers = list; emit(); }, onErr),
      live("bookings", { eq: { lavaderoId: lid }, gte: ["dateKey", dateKey()], channelFilter: byLav }, (list) => { store.bookings = list; emit(); }, () => {})
    );
    subscribeOrders();
  }
  renderShell();
}

// Órdenes de hoy + todas las pendientes (aunque sean de días anteriores).
function subscribeOrders() {
  const lid = store.lid;
  let today = [], pending = [];
  let day = dateKey();
  const merge = () => setServerOrders(new Map([...pending, ...today].map((o) => [o.id, o])));
  const chan = `lavadero_id=eq.${lid}`;
  const subToday = () => live("orders", { eq: { lavaderoId: lid, dateKey: day }, channelFilter: chan }, (l) => { today = l; merge(); }, onErr);
  let unToday = subToday();
  const unPend = live("orders", { eq: { lavaderoId: lid }, inList: ["status", ["cola", "lavando", "listo"]], channelFilter: chan },
    (l) => { pending = l; merge(); }, onErr);
  dayTimer = setInterval(() => {
    if (dateKey() !== day) { day = dateKey(); unToday(); unToday = subToday(); }
  }, 60000);
  subs.push(() => unToday(), unPend);
}

function header() {
  const p = store.profile;
  return `<header class="topbar">
    <div class="brand"><img class="top-logo" src="./icons/logo-sm.webp" alt="" width="34" height="34"><span id="lav-name">${esc(store.lav?.name || "Garaje360")}</span></div>
    <div class="who"><span class="net-dot" id="net" title="Conexión"></span><span id="queue" class="small"></span>
      <span class="hide-sm">${esc(p.name)} · ${ROLE_LABEL[p.role]}</span>
      <button id="logout" class="btn sm ghost">Salir</button></div>
  </header>`;
}

function renderShell() {
  const role = store.profile.role;
  if (role === "washer") {
    root.innerHTML = `${header()}<main id="main"><div class="view" id="v"></div></main>`;
    viewCleanup = renderWasher($("#v"));
  } else {
    // En celular caben 4 pestañas; el resto va en "Más".
    const mine = Object.entries(ROUTES).filter(([, r]) => r.roles.includes(role));
    const MAIN = 4;
    const extras = mine.slice(MAIN);
    const nav = mine
      .map(([k, r], i) => `<a href="#/${k}" data-r="${k}" class="${i >= MAIN ? "extra" : ""}"><span class="ico">${r.icon}</span><span>${r.label}</span><b class="badge hidden"></b></a>`)
      .join("") + (extras.length ? `<a role="button" tabindex="0" class="more-tab" id="more-tab"><span class="ico">☰</span><span>Más</span></a>` : "");
    root.innerHTML = `${header()}<nav class="tabsbar">${nav}</nav><main id="main"></main>`;
    $("#more-tab")?.addEventListener("click", () => {
      const m = modal(`<h3>Más opciones</h3><div class="more-grid">${extras.map(([k, r]) =>
        `<a href="#/${k}" data-close><span class="ico">${r.icon}</span>${r.label}</a>`).join("")}</div>
        <button class="btn ghost block" data-close>Cerrar</button>`);
      m.el.closest(".modal-bg").classList.add("sheet");
    });
    window.onhashchange = route;
    route();
  }
  $("#logout").onclick = logout;

  const net = () => {
    $("#net")?.classList.toggle("off", !navigator.onLine);
    const n = pendingWrites();
    const q = $("#queue");
    if (q) q.textContent = n ? `⏳ ${n} sin enviar` : "";
  };
  window.addEventListener("online", net);
  window.addEventListener("offline", net);
  subs.push(onQueue(net), () => { window.removeEventListener("online", net); window.removeEventListener("offline", net); });
  net();

  subs.push(onChange(() => {
    const n = $("#lav-name");
    if (n) n.textContent = store.lav?.name || "Garaje360";
    // Insignia: cortesías pendientes (dueño) o vehículos por cobrar (caja)
    const b = $('a[data-r="tablero"] .badge');
    if (b) {
      const os = [...store.orders.values()];
      const count = isOwner()
        ? os.filter((o) => o.courtesy === "pendiente" && o.status !== "cancelado").length
        : os.filter((o) => o.status === "listo").length;
      b.textContent = count;
      b.classList.toggle("hidden", !count);
    }
    // Insignia: reservas por confirmar
    const rb = $('a[data-r="reservas"] .badge');
    if (rb) {
      const n = store.bookings.filter((x) => x.status === "pendiente").length;
      rb.textContent = n;
      rb.classList.toggle("hidden", !n);
    }
  }));
  emit();
}

function route() {
  const role = store.profile.role;
  let r = location.hash.replace(/^#\/?/, "");
  if (!ROUTES[r] || !ROUTES[r].roles.includes(role)) r = "tablero";
  document.querySelectorAll(".tabsbar a").forEach((a) => a.classList.toggle("active", a.dataset.r === r));
  $("#more-tab")?.classList.toggle("active", !!document.querySelector(`.tabsbar a.extra[data-r="${r}"]`));
  viewCleanup?.();
  const main = $("#main");
  main.innerHTML = `<div class="view"></div>`;
  viewCleanup = ROUTES[r].view(main.firstElementChild) || null;
}

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
