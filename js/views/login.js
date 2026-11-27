import { sb, rpc } from "../supabase.js";
import { $, $$, esc, toast, errMsg } from "../utils.js";
import { boot, logout } from "../app.js";

export const washerLogin = { pending: false };

const redirectUrl = () => location.origin + location.pathname;

export function renderLogin(root) {
  const savedCode = localStorage.getItem("lavCode") || "";
  root.innerHTML = `<div class="auth-wrap"><div class="auth-card">
    <img class="auth-logo" src="./icons/logo.webp" alt="Garaje360 Car & Moto Wash" width="180" height="180">
    <p class="muted center">Registro, turnos, caja y liquidación de tu lavadero.</p>
    <div class="seg" id="tabs">
      <button data-tab="staff" class="on">Dueño / Caja</button>
      <button data-tab="washer">Lavador</button>
      <button data-tab="signup">Crear cuenta</button>
    </div>

    <form id="f-staff" class="pane">
      <label>Correo<input name="email" type="email" required autocomplete="email"></label>
      <label>Contraseña<input name="pass" type="password" required autocomplete="current-password"></label>
      <button class="btn primary block">Entrar</button>
      <p class="center small"><a href="#" id="forgot">Olvidé mi contraseña</a></p>
    </form>

    <form id="f-washer" class="pane hidden">
      <label>Código del lavadero<input name="code" required maxlength="6" class="upper" value="${esc(savedCode)}" placeholder="Ej: K7P2QX"></label>
      <div class="pin-dots" id="dots">${"<i></i>".repeat(5)}</div>
      <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" data-k="${n}">${n}</button>`).join("")}
        <button type="button" data-k="del">⌫</button><button type="button" data-k="0">0</button>
        <button type="submit" class="ok">Entrar</button></div>
    </form>

    <form id="f-signup" class="pane hidden">
      <label>Tu nombre<input name="name" required></label>
      <label>Correo<input name="email" type="email" required autocomplete="email"></label>
      <label>Contraseña (mín. 6)<input name="pass" type="password" minlength="6" required autocomplete="new-password"></label>
      <button class="btn primary block">Crear cuenta</button>
      <p class="muted small">Si eres el dueño, después de confirmar tu correo creas tu lavadero.
        Si eres cajero, pide al dueño que te invite con este mismo correo.</p>
    </form>
  </div></div>`;

  $$("#tabs button").forEach((b) =>
    (b.onclick = () => {
      $$("#tabs button").forEach((x) => x.classList.toggle("on", x === b));
      $$(".pane").forEach((p) => p.classList.toggle("hidden", p.id !== "f-" + b.dataset.tab));
    })
  );
  const busy = (form, on) => form.querySelectorAll("button").forEach((b) => (b.disabled = on));

  $("#f-staff").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    busy(f, true);
    const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.pass.value });
    if (error) { toast(errMsg(error), "err"); busy(f, false); }
  };

  $("#forgot").onclick = async (e) => {
    e.preventDefault();
    const email = $("#f-staff").email.value.trim();
    if (!email) return toast("Escribe tu correo arriba", "err");
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: redirectUrl() });
    toast(error ? errMsg(error) : "Te enviamos un correo para cambiar la contraseña", error ? "err" : "ok");
  };

  $("#f-signup").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    busy(f, true);
    const { data, error } = await sb.auth.signUp({
      email: f.email.value.trim(),
      password: f.pass.value,
      options: { emailRedirectTo: redirectUrl(), data: { name: f.name.value.trim() } },
    });
    busy(f, false);
    if (error) return toast(errMsg(error), "err");
    if (!data.session)
      f.innerHTML = `<p class="center">📧 Te enviamos un correo a <b>${esc(f.email.value)}</b>.<br>
        Ábrelo y confirma tu cuenta; luego vuelve aquí y entra.</p>`;
  };

  // ---- PIN del lavador
  let pin = "";
  const fw = $("#f-washer");
  const paint = () => $$("#dots i").forEach((d, i) => d.classList.toggle("on", i < pin.length));
  fw.querySelectorAll("[data-k]").forEach((b) =>
    (b.onclick = () => {
      if (b.dataset.k === "del") pin = pin.slice(0, -1);
      else if (pin.length < 5) pin += b.dataset.k;
      paint();
      if (pin.length === 5) fw.requestSubmit();
    })
  );
  fw.onsubmit = async (e) => {
    e.preventDefault();
    const code = fw.code.value.trim().toUpperCase();
    if (code.length < 4) return toast("Escribe el código del lavadero", "err");
    if (pin.length !== 5) return toast("El PIN tiene 5 dígitos", "err");
    busy(fw, true);
    washerLogin.pending = true;
    try {
      // El lavador usa una sesión anónima de Supabase que el PIN vincula a su perfil.
      let { data: { session } } = await sb.auth.getSession();
      if (!session) {
        const { data, error } = await sb.auth.signInAnonymously();
        if (error) throw error;
        session = data.session;
      }
      const res = await rpc("washer_login", { p_code: code, p_pin: pin });
      if (!res?.ok) throw new Error(res?.error || "No se pudo entrar");
      localStorage.setItem("lavCode", code);
      washerLogin.pending = false;
      await boot(session);
    } catch (err) {
      washerLogin.pending = false;
      toast(errMsg(err), "err");
      pin = "";
      paint();
      busy(fw, false);
    }
  };
}

/** Usuario con correo confirmado pero sin lavadero: crear uno o esperar invitación. */
export function renderOnboarding(root, session) {
  const email = session.user.email;
  const name = session.user.user_metadata?.name || "";
  root.innerHTML = `<div class="auth-wrap"><div class="auth-card">
    <img class="auth-logo" src="./icons/logo.webp" alt="Garaje360 Car & Moto Wash" width="180" height="180">
    <h2 class="center">¡Bienvenido${name ? ", " + esc(name) : ""}!</h2>
    <form id="f-lav">
      <h3>Soy el dueño: crear mi lavadero</h3>
      <label>Nombre del lavadero<input name="lav" required placeholder="Lavadero La 80"></label>
      <label>Tu nombre<input name="name" required value="${esc(name)}"></label>
      <button class="btn primary block">Crear lavadero</button>
      <p class="muted small">Se crean servicios y medios de pago de ejemplo que puedes editar en Ajustes.</p>
    </form>
    <hr>
    <h3>Soy cajero</h3>
    <p class="small">Pide al dueño que te invite desde <b>Equipo → Cajeros</b> con el correo <b>${esc(email)}</b> y luego toca:</p>
    <button class="btn block" id="recheck">Ya me invitaron</button>
    <button class="btn ghost block" id="out">Cerrar sesión</button>
  </div></div>`;

  $("#f-lav").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    f.querySelector("button").disabled = true;
    try {
      await rpc("create_lavadero", { p_name: f.lav.value.trim(), p_owner_name: f.name.value.trim() });
      toast("¡Lavadero creado!");
      boot(session);
    } catch (err) {
      toast(errMsg(err), "err");
      f.querySelector("button").disabled = false;
    }
  };
  $("#recheck").onclick = () => boot(session);
  $("#out").onclick = logout;
}
