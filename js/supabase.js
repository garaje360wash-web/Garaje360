import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./supabase-config.js";

export const isConfigured = !SUPABASE_URL.includes("TU_PROYECTO") && !SUPABASE_ANON_KEY.startsWith("TU_");

export const sb = createClient(
  isConfigured ? SUPABASE_URL : "https://placeholder.supabase.co",
  isConfigured ? SUPABASE_ANON_KEY : "placeholder",
  { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }
);

// La base usa snake_case; la app usa camelCase.
const camel = (s) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
export const snake = (s) => s.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase());
export const toCamel = (r) => (r ? Object.fromEntries(Object.entries(r).map(([k, v]) => [camel(k), v])) : r);
export const toSnake = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [snake(k), v]));

const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};

/** Consulta simple. build recibe el query builder: q => q.eq("date_key", x) */
export async function rows(table, build = (q) => q) {
  return check(await build(sb.from(table).select("*"))).map(toCamel);
}
export async function rpc(fn, args = {}) {
  return check(await sb.rpc(fn, args));
}

// ---------------------------------------------------------------- en vivo
const reloaders = new Set();
let seq = 0;

/**
 * Consulta "en vivo": carga inicial + cambios por Realtime.
 * eq: { campoCamel: valor }, inList: [campoCamel, [valores]], channelFilter: filtro de Realtime ("lavadero_id=eq.X").
 */
export function live(table, { eq = {}, inList = null, gte = null, channelFilter, key = (r) => r.id }, onRows, onErr) {
  const map = new Map();
  let alive = true;
  const matches = (r) =>
    Object.entries(eq).every(([k, v]) => r[k] === v) && (!inList || inList[1].includes(r[inList[0]])) && (!gte || String(r[gte[0]] ?? "") >= gte[1]);
  const push = () => alive && onRows([...map.values()]);
  const load = async () => {
    try {
      let q = sb.from(table).select("*");
      for (const [k, v] of Object.entries(eq)) q = q.eq(snake(k), v);
      if (inList) q = q.in(snake(inList[0]), inList[1]);
      if (gte) q = q.gte(snake(gte[0]), gte[1]);
      const data = check(await q);
      map.clear();
      data.map(toCamel).forEach((r) => map.set(key(r), r));
      push();
    } catch (e) {
      if (alive) onErr?.(e);
    }
  };
  const ch = sb
    .channel(`${table}-${++seq}`)
    .on("postgres_changes", { event: "*", schema: "public", table, ...(channelFilter && { filter: channelFilter }) }, (p) => {
      if (p.eventType === "DELETE") map.delete(key(toCamel(p.old)));
      else {
        const r = toCamel(p.new);
        if (matches(r)) map.set(key(r), r);
        else map.delete(key(r));
      }
      push();
    })
    .subscribe((status) => { if (status === "SUBSCRIBED") load(); });
  load();
  reloaders.add(load);
  return () => {
    alive = false;
    reloaders.delete(load);
    sb.removeChannel(ch);
  };
}

// ---------------------------------------------- escrituras con cola offline
// Si no hay internet, la operación se guarda en el navegador y se envía al volver la conexión.
const QKEY = "garaje360-outbox";
let outbox = JSON.parse(localStorage.getItem(QKEY) || "[]");
const persist = () => localStorage.setItem(QKEY, JSON.stringify(outbox));
const queueListeners = new Set();
export const onQueue = (f) => (queueListeners.add(f), () => queueListeners.delete(f));
export const pendingWrites = () => outbox.length;
const notify = () => queueListeners.forEach((f) => f(outbox.length));
const isNetErr = (e) => !navigator.onLine || /fetch|network|load failed|timeout/i.test(e?.message || "");

async function run(op) {
  let q;
  if (op.kind === "insert") q = sb.from(op.table).upsert(toSnake(op.values), { onConflict: op.onConflict || "id", ignoreDuplicates: true });
  else if (op.kind === "upsert") q = sb.from(op.table).upsert(toSnake(op.values), { onConflict: op.onConflict || "id" });
  else if (op.kind === "update" || op.kind === "delete") {
    q = op.kind === "update" ? sb.from(op.table).update(toSnake(op.values)) : sb.from(op.table).delete();
    for (const [k, v] of Object.entries(op.match)) q = q.eq(snake(k), v);
  } else if (op.kind === "rpc") q = sb.rpc(op.fn, op.args);
  check(await q);
}

let onWriteError = null;
export const setWriteErrorHandler = (f) => (onWriteError = f);

let flushing = false;
export async function flush() {
  if (flushing) return;
  flushing = true;
  try {
    while (outbox.length) {
      try {
        await run(outbox[0]);
      } catch (e) {
        if (isNetErr(e)) return;
        console.error("Operación descartada", outbox[0], e);
        onWriteError?.(e);
      }
      outbox.shift();
      persist();
      notify();
    }
    reloaders.forEach((f) => f());
  } finally {
    flushing = false;
  }
}

/** Ejecuta una escritura; si no hay red la encola. Lanza error solo si el servidor la rechaza. */
export async function write(op) {
  if (outbox.length || !navigator.onLine) {
    outbox.push(op);
    persist();
    notify();
    flush();
    return false;
  }
  try {
    await run(op);
    return true;
  } catch (e) {
    if (!isNetErr(e)) throw e;
    outbox.push(op);
    persist();
    notify();
    return false;
  }
}

window.addEventListener("online", () => flush());
setInterval(() => outbox.length && navigator.onLine && flush(), 15000);
