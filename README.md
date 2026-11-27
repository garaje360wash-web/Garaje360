# 🏍️ Garaje360: software para lavaderos (Supabase + GitHub Pages)

Sistema web para administrar un lavadero de motos (y también carros, camionetas, pesados y bicicletas).
Funciona en el celular, la tablet o el PC, sin instalar nada. También se puede "instalar" como app desde el navegador.

- **Frontend**: HTML + JavaScript puro, sin compilar. Se publica tal cual en GitHub Pages.
- **Backend**: Supabase. Usa Postgres con seguridad por filas (RLS), Auth y Realtime para el tablero en vivo.

## Funciones

| Módulo | Qué hace |
|---|---|
| **Registro** | Placa, tipo de vehículo y servicio en segundos. Si la placa ya vino antes, trae el nombre, el celular y el historial del cliente. Las bicicletas se registran por el celular del cliente. |
| **Turnos automáticos** | Asigna el vehículo al lavador con menos carga. También se puede elegir o cambiar a mano. |
| **Tablero en vivo** | Columnas *En cola → Lavando → Listo/por cobrar → Cobrado*. Se actualiza al instante en todos los dispositivos. |
| **Cobro** | Permite pagos divididos (ej. $10.000 en efectivo + $12.000 Nequi + $8.000 Daviplata) y calcula el cambio. |
| **Página para clientes** | Sin cuenta ni contraseña, el cliente ve los **precios** y **reserva** día y hora. Después sigue su reserva en vivo: *confirmada → en cola → lavando → lista*. |
| **Reservas** | La caja ve las reservas del día, las confirma por WhatsApp y, cuando el cliente llega, con un toque pasa a *Registrar* con todo lleno. |
| **Gastos** | Registro de **insumos**, **agua**, energía, arriendo y otros: insumo y valor. Resumen del mes y en qué insumos se gasta más. |
| **Caja** | Lleva la base inicial, los egresos y los vales, y muestra el **efectivo que debe haber en el cajón**. Al cierre se cuenta el efectivo y se registra la diferencia. |
| **Lavadores** | Entran con **código del lavadero + PIN de 5 dígitos** (sin correo). Ven sus vehículos, lo que ganaron hoy, sus vales y sus liquidaciones. |
| **Vales y liquidación** | Calcula la comisión por periodo, descuenta los vales y da el neto a pagar. Lo pagado queda marcado para no pagarlo dos veces. |
| **Cortesías** | Un servicio gratis solo pasa si el dueño lo aprueba. La base de datos lo hace cumplir. |
| **Roles** | *Dueño* (todo), *Caja* (registro, cobro, caja, vales) y *Lavador* (solo su portal). |
| **Reportes** | **Ingresos vs gastos**: utilidad, margen, costo de insumos y de agua por lavado, comparación con el periodo anterior y detalle día por día. También medios de pago, servicios más vendidos, comisiones, horas pico y clientes frecuentes. |
| **Cortes de internet** | Si se cae la conexión con la app abierta, los registros y cobros se guardan en el navegador y se envían solos al volver. |
| **Multi-lavadero** | Cada lavadero que se registra ve solo sus propios datos. |

La comisión se busca en este orden: **% del servicio → % del lavador → % general** (Ajustes).

## 1. Crear el proyecto en Supabase (plan gratis)

1. Entra a <https://supabase.com>, crea una cuenta y un **New project**. Para Colombia, la región más cercana es `South America (São Paulo)`.
2. **SQL Editor → New query**: pega todo el contenido de [`supabase/schema.sql`](supabase/schema.sql) y dale **Run**.
   Crea las tablas, la seguridad (RLS), las funciones y el tiempo real.
   ⚠️ Si lo vuelves a ejecutar, **borra todos los datos**.
   Luego, en otra *New query*, pega y ejecuta [`supabase/actualizacion.sql`](supabase/actualizacion.sql) (reservas y gastos). Este **no** borra nada.
3. **Authentication → Sign In / Providers**:
   - **Email**: déjalo habilitado y con **Confirm email ACTIVADO**. Es lo que impide que alguien se haga pasar por un cajero invitado.
   - **Allow anonymous sign-ins: ACTIVAR**. Lo usa el ingreso de lavadores con PIN.
4. **Authentication → URL Configuration**:
   - *Site URL*: `https://garaje360wash-web.github.io/Garaje360/` (o `http://localhost:3000` mientras pruebas).
   - *Redirect URLs*: agrega las dos anteriores.
5. **Project Settings → API**: copia la **Project URL** y la clave **anon public** en [`js/supabase-config.js`](js/supabase-config.js).

> La clave *anon* no es secreta: la seguridad la dan las políticas RLS. **Nunca** pongas la clave `service_role` en el frontend.

> Los correos de confirmación del plan gratis tienen un límite bajo, unos pocos por hora. Si vas a registrar varias cuentas, configura tu propio SMTP en *Authentication → Emails → SMTP Settings* (por ejemplo, Gmail o Resend).

## 2. Probar en tu PC

```bash
npx serve . -l 3000      # o: python -m http.server 3000
```

Abre <http://localhost:3000> y sigue estos pasos:
1. **Crear cuenta** → confirma el correo → **Entrar**.
2. Escribe el nombre de tu lavadero → **Crear lavadero**. Se crean servicios de ejemplo que puedes cambiar en **Ajustes**.

## 3. Publicar en GitHub Pages

```bash
git init
git add .
git commit -m "Garaje360"
git branch -M main
git remote add origin https://github.com/garaje360wash-web/Garaje360.git
git push -u origin main
```

En GitHub: **Settings → Pages → Source: Deploy from a branch → `main` / `(root)` → Save**.
En 1 o 2 minutos queda en `https://garaje360wash-web.github.io/Garaje360/`. Esa URL debe estar en *Site URL / Redirect URLs* de Supabase (paso 1.4).

## 4. Uso diario

1. **Dueño**, en *Equipo*:
   - **Agregar lavador**: nombre + PIN de 5 dígitos + comisión opcional.
   - **Invitar cajero**: nombre + correo. El cajero entra a la página, toca **Crear cuenta** con ese correo, lo confirma y queda unido al lavadero.
2. **Lavadores**: pestaña **Lavador** → código del lavadero (aparece en *Equipo* y en *Ajustes*) → PIN.
3. **Caja**: *Registrar* → el vehículo entra a la cola → el lavador marca *Empezar* / *Terminé* → caja **Cobra**.
4. **Cierre**: en *Caja* se escribe la base de la mañana y, al final del día, el efectivo contado → **Cerrar caja**.
5. **Pago a lavadores**: *Equipo → Liquidación* → lavador + fechas → **Calcular** → **Registrar liquidación**.

6. **Página para clientes**: en *Ajustes → Página para clientes* pon el WhatsApp, la dirección y el horario. El enlace (`…/#/r/tu-lavadero`) se copia desde *Reservas* para compartirlo por WhatsApp, Instagram o un QR.
7. **Gastos**: en *Gastos* elige la categoría (insumos, agua…), escribe el insumo y el valor. Si se pagó con plata del cajón, déjalo marcado para que la caja lo descuente.

## Estructura

```
index.html              página única (SPA)
css/styles.css          estilos
js/supabase-config.js   ← URL y clave anon de tu proyecto
js/supabase.js          cliente, consultas en vivo (Realtime) y cola de escrituras sin conexión
js/store.js             estado compartido y reglas de negocio (turnos, comisiones)
js/views/*.js           pantallas: login, tablero, registro, cobro, caja, equipo, reportes, ajustes, lavador
supabase/schema.sql     tablas, RLS, funciones (PIN, liquidación, invitaciones) y realtime
supabase/actualizacion.sql  reservas, página pública y categorías de gastos (se ejecuta después)
sw.js, manifest.json    para instalar como app
```

### Seguridad
- Cada tabla tiene RLS: un usuario solo ve los datos de su lavadero, y el lavador solo ve sus propios vehículos, vales y liquidaciones.
- Un trigger en `orders` impide que la caja apruebe cortesías, anule servicios o toque liquidaciones. También impide que un lavador cambie algo distinto al estado.
- Los PIN se guardan cifrados con bcrypt en una tabla que la app no puede leer. Tras 10 PIN errados, el lavadero queda bloqueado 15 minutos para nuevos intentos.
- Cambiar el PIN de un lavador cierra sus sesiones abiertas.

## Notas

- **Sin internet**: si la conexión se cae con la app abierta, se puede seguir registrando y cobrando, y todo se envía al volver (arriba aparece "⏳ N sin enviar"). Para *abrir* la app por primera vez sí se necesita internet.
- El plan gratis de Supabase pausa el proyecto tras 7 días **sin ningún uso**. Con uso diario no pasa; si se pausa, se reactiva desde el panel.
