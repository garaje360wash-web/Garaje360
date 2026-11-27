import { write, pendingWrites } from "./supabase.js";
import { dateKey, toast, errMsg } from "./utils.js";

export const store = {
  session: null,
  profile: null, // { userId, role, name, lavaderoId, washerId? }
  lid: null,
  lav: null, // fila del lavadero
  services: [],
  washers: [],
  orders: new Map(), // órdenes de hoy + pendientes (con cambios locales aplicados)
  bookings: [], // reservas de hoy en adelante
  prefill: null, // datos para "Registrar" cuando llega una reserva
};

const listeners = new Set();
export const onChange = (f) => (listeners.add(f), () => listeners.delete(f));
export const emit = () =>
  listeners.forEach((f) => {
    try { f(); } catch (e) { console.error(e); }
  });

export const isOwner = () => store.profile?.role === "owner";
export const CASH = "Efectivo";
export const methods = () => (store.lav?.paymentMethods?.length ? store.lav.paymentMethods : [CASH, "Nequi", "Daviplata", "Transferencia", "Tarjeta"]);
export const defaultPct = () => Number(store.lav?.defaultCommission ?? 40);

const num = (v) => (v === "" || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v));
export const pctFor = (svc, washer) => num(svc?.commissionPct) ?? num(washer?.commissionPct) ?? defaultPct();

export const activeWashers = () => store.washers.filter((w) => w.active).sort((a, b) => a.name.localeCompare(b.name));

// Sugerencia de turno: el lavador con menos carros en cola/lavando; empate → el que menos ha lavado hoy.
export function nextWasher() {
  const list = activeWashers();
  if (!list.length) return null;
  const today = dateKey();
  const orders = [...store.orders.values()];
  const load = (id) => orders.filter((o) => o.washerId === id && (o.status === "cola" || o.status === "lavando")).length;
  const done = (id) => orders.filter((o) => o.washerId === id && o.dateKey === today && o.status !== "cancelado").length;
  return list.map((w) => ({ w, l: load(w.id), d: done(w.id) })).sort((a, b) => a.l - b.l || a.d - b.d)[0].w;
}

/** Ejecuta una escritura sin bloquear la pantalla; muestra el error si el servidor la rechaza. */
export function save(op, okMsg) {
  const p = write(op);
  p.then((ok) => { if (ok === false) toast("Sin conexión: se guardará al volver el internet", "warn"); })
    .catch((e) => toast(errMsg(e), "err"));
  if (okMsg) toast(okMsg);
  return p;
}

// ------------------------------------------------ cambios optimistas de órdenes
// Se ven al instante (aunque no haya internet) y se descartan cuando el servidor ya los refleja.
const overlay = new Map(); // id -> { patch, ms, full }
let serverOrders = new Map();

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
export function setServerOrders(map) {
  serverOrders = map;
  mergeOrders();
}
function mergeOrders() {
  const m = new Map(serverOrders);
  for (const [id, ov] of overlay) {
    const srv = m.get(id);
    const settled = srv && Object.entries(ov.patch).every(([k, v]) => same(srv[k], v));
    if (settled || (!pendingWrites() && Date.now() - ov.ms > 20000)) { overlay.delete(id); continue; }
    m.set(id, { ...(srv || {}), ...ov.patch });
  }
  store.orders = m;
  emit();
}
function pushOverlay(id, patch) {
  const prev = overlay.get(id);
  overlay.set(id, { patch: { ...(prev?.patch || {}), ...patch }, ms: Date.now() });
  mergeOrders();
}

export function addOrder(order) {
  pushOverlay(order.id, order);
  return save({ kind: "insert", table: "orders", values: order });
}
export function patchOrder(id, patch, okMsg) {
  if (store.orders.has(id)) pushOverlay(id, patch);
  const p = save({ kind: "update", table: "orders", match: { id }, values: patch }, okMsg);
  p.catch(() => { overlay.delete(id); mergeOrders(); });
  return p;
}
