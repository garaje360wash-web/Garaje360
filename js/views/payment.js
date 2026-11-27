import { store, isOwner, patchOrder, methods, CASH } from "../store.js";
import { esc, money, modal, parseMoney, fmtInput, dateKey, moneyInput, toast } from "../utils.js";
import { orderTitle } from "./board.js";

export function openPayment(o) {

  if (o.courtesy === "pendiente") {
    const m = modal(`<h3>🎁 Cortesía pendiente</h3>
      <p>${orderTitle(o)} fue registrado como cortesía. Solo el dueño puede aprobarla.</p>
      <div class="row end"><button class="btn ghost" data-close>Cerrar</button>
      ${isOwner() ? `<button class="btn ghost" id="rej">Rechazar (cobrar normal)</button><button class="btn primary" id="apr">Aprobar</button>`
        : `<button class="btn primary" id="rej">Quitar cortesía y cobrar</button>`}</div>`);
    m.el.querySelector("#apr")?.addEventListener("click", () => { patchOrder(o.id, { courtesy: "aprobada" }, "Cortesía aprobada"); m.close(); });
    m.el.querySelector("#rej").onclick = () => {
      m.close();
      patchOrder(o.id, { courtesy: "rechazada" });
      openPayment({ ...o, courtesy: "rechazada" });
    };
    return;
  }

  const total = o.courtesy === "aprobada" ? 0 : Number(o.price) || 0;
  const ms = methods();
  const m = modal(`<h3>Cobrar ${orderTitle(o)}</h3>
    <p class="muted">${esc(o.serviceName)} · ${esc(o.washerName || "")}</p>
    <div class="big-total">${money(total)}</div>
    ${total === 0 ? `<p class="center">Cortesía aprobada: no se cobra.</p>` : `
      <p class="small muted">Puedes dividir el pago entre varios medios.</p>
      ${ms.map((name, i) => `<div class="pay-row"><span>${esc(name)}</span>
        <input inputmode="numeric" data-m="${i}" placeholder="0">
        <button type="button" class="btn sm ghost" data-all="${i}">Todo</button></div>`).join("")}
      <div class="row between"><span>Falta</span><b id="rest"></b></div>
      <div id="change-box" class="pay-row hidden"><span>Recibido en efectivo</span><input inputmode="numeric" id="recv" placeholder="0"><b id="chg"></b></div>`}
    <div class="row end"><button class="btn ghost" data-close>Cancelar</button>
    <button class="btn success" id="ok">Confirmar cobro</button></div>`);

  const inputs = [...m.el.querySelectorAll("input[data-m]")];
  const val = (i) => parseMoney(inputs[i].value);
  const cashIdx = ms.indexOf(CASH);
  const recalc = () => {
    if (!inputs.length) return;
    const paid = inputs.reduce((a, _, i) => a + val(i), 0);
    const rest = total - paid;
    const restEl = m.el.querySelector("#rest");
    restEl.textContent = rest === 0 ? "✔ Completo" : rest > 0 ? money(rest) : `Sobra ${money(-rest)}`;
    restEl.className = rest === 0 ? "good" : "bad";
    const cash = cashIdx >= 0 ? val(cashIdx) : 0;
    m.el.querySelector("#change-box").classList.toggle("hidden", !cash);
    const recv = parseMoney(m.el.querySelector("#recv").value);
    m.el.querySelector("#chg").textContent = recv > cash ? `Cambio: ${money(recv - cash)}` : "";
  };
  inputs.forEach((inp) => { moneyInput(inp); inp.addEventListener("input", recalc); });
  const recv = m.el.querySelector("#recv");
  if (recv) { moneyInput(recv); recv.addEventListener("input", recalc); }
  m.el.querySelectorAll("[data-all]").forEach((b) =>
    (b.onclick = () => {
      inputs.forEach((inp, i) => (inp.value = i === Number(b.dataset.all) ? fmtInput(total) : ""));
      recalc();
    })
  );
  if (cashIdx >= 0 && inputs.length) inputs[cashIdx].value = fmtInput(total);
  recalc();

  m.el.querySelector("#ok").onclick = () => {
    const payments = ms.map((method, i) => ({ method, amount: inputs.length ? val(i) : 0 })).filter((p) => p.amount > 0);
    const paid = payments.reduce((a, p) => a + p.amount, 0);
    if (paid !== total) return toast(`Los pagos suman ${money(paid)} y el total es ${money(total)}`, "err");
    const now = Date.now();
    patchOrder(o.id, {
      status: "cobrado", payments, total, paidMs: now, paidDateKey: dateKey(),
      paidBy: store.profile.name, doneMs: o.doneMs || now,
    }, `Cobrado ${money(total)}`);
    m.close();
  };
}
