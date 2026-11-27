-- =====================================================================
-- Garaje360 · Esquema para Supabase
-- Pega TODO este archivo en Supabase → SQL Editor → New query → Run.
-- Se puede volver a ejecutar: borra y recrea todo (¡también los datos!).
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

drop table if exists public.login_attempts, public.cash_closes, public.expenses, public.settlements,
  public.vales, public.orders, public.clients, public.services, public.invites, public.profiles,
  public.washer_pins, public.washers, public.bookings, public.lavaderos cascade;

-- ---------------------------------------------------------------- tablas
create table public.lavaderos (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null unique,                       -- código con el que entran los lavadores
  owner_id uuid not null references auth.users on delete cascade,
  default_commission numeric not null default 40,
  payment_methods text[] not null default array['Efectivo','Nequi','Daviplata','Transferencia','Tarjeta'],
  created_at timestamptz not null default now()
);

create table public.washers (
  id uuid primary key default gen_random_uuid(),
  lavadero_id uuid not null references public.lavaderos on delete cascade,
  name text not null,
  active boolean not null default true,
  commission_pct numeric,
  created_ms bigint
);

-- PIN cifrado; sin políticas RLS = nadie lo puede leer desde la app.
create table public.washer_pins (
  washer_id uuid primary key references public.washers on delete cascade,
  lavadero_id uuid not null references public.lavaderos on delete cascade,
  pin_hash text not null
);

create table public.profiles (
  user_id uuid primary key references auth.users on delete cascade,
  lavadero_id uuid not null references public.lavaderos on delete cascade,
  role text not null check (role in ('owner','cashier','washer')),
  name text not null,
  email text,
  washer_id uuid references public.washers on delete cascade,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  lavadero_id uuid not null references public.lavaderos on delete cascade,
  email text not null,
  name text not null,
  role text not null default 'cashier' check (role = 'cashier'),
  used boolean not null default false,
  created_at timestamptz not null default now(),
  unique (lavadero_id, email)
);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  lavadero_id uuid not null references public.lavaderos on delete cascade,
  name text not null,
  vehicle_type text not null default 'moto',
  price integer not null default 0,
  commission_pct numeric,
  active boolean not null default true,
  created_ms bigint
);

create table public.clients (
  lavadero_id uuid not null references public.lavaderos on delete cascade,
  key text not null,                               -- placa, o BICI-<celular>
  plate text, vehicle_type text, name text, phone text,
  visits integer not null default 0,
  last_service text, last_date text, last_ms bigint,
  primary key (lavadero_id, key)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  lavadero_id uuid not null references public.lavaderos on delete cascade,
  plate text, vehicle_type text, client_key text, client_name text, phone text,
  service_id uuid, service_name text,
  price integer not null default 0,
  washer_id uuid references public.washers on delete set null, washer_name text,
  commission_pct numeric, commission integer not null default 0,
  status text not null default 'cola' check (status in ('cola','lavando','listo','cobrado','cancelado')),
  courtesy text not null default '' check (courtesy in ('','pendiente','aprobada','rechazada')),
  notes text,
  date_key text not null,                          -- YYYY-MM-DD (fecha local del lavadero)
  created_ms bigint, started_ms bigint, done_ms bigint,
  paid_ms bigint, paid_date_key text, paid_by text,
  payments jsonb not null default '[]', total integer,
  created_by uuid, created_by_name text,
  cancelled_ms bigint, cancelled_by text,
  settlement_id uuid
);
create index on public.orders (lavadero_id, date_key);
create index on public.orders (lavadero_id, status);
create index on public.orders (lavadero_id, paid_date_key);
create index on public.orders (washer_id, date_key);

create table public.vales (
  id uuid primary key default gen_random_uuid(),
  lavadero_id uuid not null references public.lavaderos on delete cascade,
  washer_id uuid not null references public.washers on delete cascade, washer_name text,
  amount integer not null, note text, date_key text not null,
  created_ms bigint, created_by text,
  settled boolean not null default false, settlement_id uuid
);

create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  lavadero_id uuid not null references public.lavaderos on delete cascade,
  washer_id uuid not null references public.washers on delete cascade, washer_name text,
  from_date text, to_date text, count integer,
  order_ids uuid[], vale_ids uuid[],
  commission integer, vales_total integer, net integer,
  created_ms bigint, created_by text
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  lavadero_id uuid not null references public.lavaderos on delete cascade,
  concept text not null, amount integer not null, date_key text not null,
  created_ms bigint, created_by text
);

create table public.cash_closes (
  lavadero_id uuid not null references public.lavaderos on delete cascade,
  date_key text not null,
  base integer not null default 0,
  closed boolean not null default false,
  counted integer, expected integer, diff integer, sales integer, cash_sales integer,
  by_method jsonb, expenses integer, vales integer, services integer,
  closed_ms bigint, closed_by text,
  primary key (lavadero_id, date_key)
);

create table public.login_attempts (
  id bigserial primary key,
  lavadero_id uuid not null,
  ts timestamptz not null default now()
);

-- ------------------------------------------------- funciones de identidad
create or replace function public.my_profile() returns public.profiles
language sql stable security definer set search_path = public as $$
  select p.* from public.profiles p
  left join public.washers w on w.id = p.washer_id
  where p.user_id = auth.uid() and p.active
    and (p.role <> 'washer' or coalesce(w.active, false))
$$;
create or replace function public.my_lavadero() returns uuid language sql stable as $$ select (public.my_profile()).lavadero_id $$;
create or replace function public.my_role() returns text language sql stable as $$ select (public.my_profile()).role $$;
create or replace function public.my_washer() returns uuid language sql stable as $$ select (public.my_profile()).washer_id $$;
create or replace function public.is_member(lid uuid) returns boolean language sql stable as $$ select lid is not null and public.my_lavadero() = lid $$;
create or replace function public.is_staff(lid uuid) returns boolean language sql stable as $$ select public.is_member(lid) and public.my_role() in ('owner','cashier') $$;
create or replace function public.is_owner(lid uuid) returns boolean language sql stable as $$ select public.is_member(lid) and public.my_role() = 'owner' $$;

-- ------------------------------------------------------------------- RLS
alter table public.lavaderos enable row level security;
alter table public.washers enable row level security;
alter table public.washer_pins enable row level security;
alter table public.profiles enable row level security;
alter table public.invites enable row level security;
alter table public.services enable row level security;
alter table public.clients enable row level security;
alter table public.orders enable row level security;
alter table public.vales enable row level security;
alter table public.settlements enable row level security;
alter table public.expenses enable row level security;
alter table public.cash_closes enable row level security;
alter table public.login_attempts enable row level security;

create policy lav_select on public.lavaderos for select using (public.is_member(id));
create policy lav_update on public.lavaderos for update using (public.is_owner(id)) with check (public.is_owner(id));

create policy prof_select on public.profiles for select using (user_id = auth.uid() or public.is_owner(lavadero_id));
create policy prof_update on public.profiles for update
  using (public.is_owner(lavadero_id) and user_id <> auth.uid())
  with check (public.is_owner(lavadero_id) and role <> 'owner');

create policy inv_all on public.invites for all using (public.is_owner(lavadero_id)) with check (public.is_owner(lavadero_id));

create policy svc_select on public.services for select using (public.is_member(lavadero_id));
create policy svc_write on public.services for all using (public.is_owner(lavadero_id)) with check (public.is_owner(lavadero_id));

create policy wsh_select on public.washers for select using (public.is_member(lavadero_id));
create policy wsh_update on public.washers for update using (public.is_owner(lavadero_id)) with check (public.is_owner(lavadero_id));

create policy cli_all on public.clients for all using (public.is_staff(lavadero_id)) with check (public.is_staff(lavadero_id));

create policy ord_select on public.orders for select using (public.is_staff(lavadero_id) or (washer_id is not null and washer_id = public.my_washer()));
create policy ord_insert on public.orders for insert with check (public.is_staff(lavadero_id));
create policy ord_update on public.orders for update
  using (public.is_staff(lavadero_id) or (washer_id is not null and washer_id = public.my_washer()))
  with check (public.is_staff(lavadero_id) or (washer_id is not null and washer_id = public.my_washer()));
create policy ord_delete on public.orders for delete using (public.is_owner(lavadero_id));

create policy val_select on public.vales for select using (public.is_staff(lavadero_id) or washer_id = public.my_washer());
create policy val_insert on public.vales for insert with check (public.is_staff(lavadero_id));
create policy val_update on public.vales for update using (public.is_owner(lavadero_id)) with check (public.is_owner(lavadero_id));
create policy val_delete on public.vales for delete using (public.is_owner(lavadero_id));

create policy stl_select on public.settlements for select using (public.is_staff(lavadero_id) or washer_id = public.my_washer());

create policy exp_select on public.expenses for select using (public.is_staff(lavadero_id));
create policy exp_insert on public.expenses for insert with check (public.is_staff(lavadero_id));
create policy exp_delete on public.expenses for delete using (public.is_owner(lavadero_id));

create policy cc_all on public.cash_closes for all using (public.is_staff(lavadero_id)) with check (public.is_staff(lavadero_id));

-- Permisos por columna: el código y el dueño del lavadero no se pueden cambiar.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on public.washer_pins, public.login_attempts from anon, authenticated;
revoke all on all tables in schema public from anon;
revoke insert, update, delete on public.lavaderos from authenticated;
grant update (name, default_commission, payment_methods) on public.lavaderos to authenticated;
revoke insert, update, delete on public.profiles from authenticated;
grant update (active) on public.profiles to authenticated;
revoke insert, delete on public.washers from authenticated;
revoke insert, update, delete on public.settlements from authenticated;

-- ------------------------------------- reglas de negocio en las órdenes
create or replace function public.orders_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := public.my_role();
begin
  if auth.uid() is null or r = 'owner' then return new; end if;  -- SQL editor / dueño
  if tg_op = 'INSERT' then
    if new.courtesy = 'aprobada' then raise exception 'Solo el dueño puede aprobar cortesías'; end if;
    return new;
  end if;
  if new.lavadero_id <> old.lavadero_id then raise exception 'Operación no permitida'; end if;
  if r = 'washer' then
    if new.status not in ('lavando','listo')
       or (to_jsonb(new) - array['status','started_ms','done_ms']) is distinct from (to_jsonb(old) - array['status','started_ms','done_ms']) then
      raise exception 'Un lavador solo puede cambiar el estado de sus vehículos';
    end if;
    return new;
  end if;
  -- caja
  if new.courtesy = 'aprobada' and old.courtesy <> 'aprobada' then raise exception 'Solo el dueño puede aprobar cortesías'; end if;
  if new.status = 'cancelado' and old.status <> 'cancelado' then raise exception 'Solo el dueño puede anular servicios'; end if;
  if new.settlement_id is distinct from old.settlement_id then raise exception 'Solo el dueño liquida lavadores'; end if;
  return new;
end $$;
create trigger orders_guard before insert or update on public.orders for each row execute function public.orders_guard();

-- ----------------------------------------------------------------- RPCs
create or replace function public.create_lavadero(p_name text, p_owner_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); lid uuid; c text; now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  if uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Debes iniciar sesión con tu correo';
  end if;
  if exists (select 1 from profiles where user_id = uid) then raise exception 'Tu cuenta ya pertenece a un lavadero'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Escribe el nombre del lavadero'; end if;
  loop
    c := '';
    for i in 1..6 loop c := c || substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1); end loop;
    exit when not exists (select 1 from lavaderos where code = c);
  end loop;
  insert into lavaderos (name, code, owner_id) values (trim(p_name), c, uid) returning id into lid;
  insert into profiles (user_id, lavadero_id, role, name, email)
    values (uid, lid, 'owner', coalesce(nullif(trim(p_owner_name), ''), 'Dueño'), auth.jwt() ->> 'email');
  insert into services (lavadero_id, name, vehicle_type, price, created_ms) values
    (lid, 'Lavado sencillo', 'moto', 12000, now_ms),
    (lid, 'Lavado completo', 'moto', 18000, now_ms),
    (lid, 'Lavado + desengrase de motor', 'moto', 25000, now_ms),
    (lid, 'Lavado + polichado', 'moto', 35000, now_ms),
    (lid, 'Lavado sencillo', 'carro', 30000, now_ms),
    (lid, 'Lavado completo', 'carro', 45000, now_ms),
    (lid, 'Lavado completo', 'camioneta', 55000, now_ms),
    (lid, 'Lavado', 'bicicleta', 10000, now_ms);
  return lid;
end $$;

-- Un cajero invitado por correo se une al lavadero (el correo debe estar confirmado).
create or replace function public.claim_invite() returns boolean
language plpgsql security definer set search_path = public as $$
declare inv invites; em text;
begin
  select email into em from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if em is null or exists (select 1 from profiles where user_id = auth.uid()) then return false; end if;
  select * into inv from invites where lower(email) = lower(em) and not used order by created_at desc limit 1;
  if not found then return false; end if;
  insert into profiles (user_id, lavadero_id, role, name, email) values (auth.uid(), inv.lavadero_id, inv.role, inv.name, em);
  update invites set used = true where id = inv.id;
  return true;
end $$;

create or replace function public.pin_in_use(lid uuid, p_pin text, except_washer uuid) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from washer_pins where lavadero_id = lid and washer_id is distinct from except_washer
                 and pin_hash = crypt(p_pin, pin_hash))
$$;
revoke execute on function public.pin_in_use from public, anon, authenticated;

create or replace function public.create_washer(p_name text, p_pin text, p_pct numeric) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare lid uuid := my_lavadero(); wid uuid;
begin
  if my_role() is distinct from 'owner' then raise exception 'Solo el dueño puede crear lavadores'; end if;
  if p_pin !~ '^\d{5}$' then raise exception 'El PIN debe tener 5 números'; end if;
  if pin_in_use(lid, p_pin, null) then raise exception 'Ese PIN ya lo usa otro lavador'; end if;
  insert into washers (lavadero_id, name, commission_pct, created_ms)
    values (lid, trim(p_name), p_pct, (extract(epoch from now()) * 1000)::bigint) returning id into wid;
  insert into washer_pins values (wid, lid, crypt(p_pin, gen_salt('bf')));
  return wid;
end $$;

create or replace function public.set_washer_pin(p_washer uuid, p_pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare lid uuid := my_lavadero();
begin
  if my_role() is distinct from 'owner' or not exists (select 1 from washers where id = p_washer and lavadero_id = lid) then
    raise exception 'No autorizado';
  end if;
  if p_pin !~ '^\d{5}$' then raise exception 'El PIN debe tener 5 números'; end if;
  if pin_in_use(lid, p_pin, p_washer) then raise exception 'Ese PIN ya lo usa otro lavador'; end if;
  insert into washer_pins values (p_washer, lid, crypt(p_pin, gen_salt('bf')))
    on conflict (washer_id) do update set pin_hash = excluded.pin_hash;
  delete from profiles where washer_id = p_washer;   -- cierra las sesiones con el PIN anterior
end $$;

-- Login de lavador: sesión anónima de Supabase + código del lavadero + PIN.
create or replace function public.washer_login(p_code text, p_pin text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid := auth.uid(); lid uuid; w washers; fails int;
begin
  if uid is null then return json_build_object('ok', false, 'error', 'Sin sesión'); end if;
  if exists (select 1 from profiles where user_id = uid and role <> 'washer') then
    return json_build_object('ok', false, 'error', 'Cierra la sesión actual primero');
  end if;
  select id into lid from lavaderos where code = upper(trim(p_code));
  if lid is null then return json_build_object('ok', false, 'error', 'Ese código de lavadero no existe'); end if;
  select count(*) into fails from login_attempts where lavadero_id = lid and ts > now() - interval '15 minutes';
  if fails >= 10 then return json_build_object('ok', false, 'error', 'Demasiados intentos. Espera 15 minutos.'); end if;
  select wa.* into w from washers wa join washer_pins wp on wp.washer_id = wa.id
    where wa.lavadero_id = lid and wa.active and wp.pin_hash = crypt(p_pin, wp.pin_hash) limit 1;
  if not found then
    insert into login_attempts (lavadero_id) values (lid);
    return json_build_object('ok', false, 'error', 'PIN incorrecto');
  end if;
  insert into profiles (user_id, lavadero_id, role, name, washer_id) values (uid, lid, 'washer', w.name, w.id)
    on conflict (user_id) do update set lavadero_id = excluded.lavadero_id, washer_id = excluded.washer_id,
      name = excluded.name, active = true;
  return json_build_object('ok', true, 'name', w.name);
end $$;

create or replace function public.washer_logout() returns void
language sql security definer set search_path = public as $$
  delete from profiles where user_id = auth.uid() and role = 'washer'
$$;

create or replace function public.touch_client(p_key text, p_plate text, p_type text, p_name text, p_phone text,
  p_service text, p_date text, p_ms bigint) returns void
language sql security invoker set search_path = public as $$
  insert into clients (lavadero_id, key, plate, vehicle_type, name, phone, visits, last_service, last_date, last_ms)
  values (my_lavadero(), p_key, nullif(p_plate, ''), p_type, nullif(p_name, ''), nullif(p_phone, ''), 1, p_service, p_date, p_ms)
  on conflict (lavadero_id, key) do update set
    vehicle_type = excluded.vehicle_type,
    name = coalesce(excluded.name, clients.name),
    phone = coalesce(excluded.phone, clients.phone),
    visits = clients.visits + 1,
    last_service = excluded.last_service, last_date = excluded.last_date, last_ms = excluded.last_ms
$$;

create or replace function public.register_settlement(p_washer uuid, p_from text, p_to text, p_by text) returns json
language plpgsql security definer set search_path = public as $$
declare lid uuid := my_lavadero(); sid uuid := gen_random_uuid(); wname text;
  oids uuid[]; oc int; com int; vids uuid[]; vt int;
begin
  if my_role() is distinct from 'owner' then raise exception 'Solo el dueño puede liquidar'; end if;
  select name into wname from washers where id = p_washer and lavadero_id = lid;
  if not found then raise exception 'Lavador no encontrado'; end if;
  select coalesce(array_agg(id), '{}'), count(*), coalesce(sum(commission), 0) into oids, oc, com
    from orders where lavadero_id = lid and washer_id = p_washer and date_key between p_from and p_to
      and status in ('listo','cobrado') and settlement_id is null;
  select coalesce(array_agg(id), '{}'), coalesce(sum(amount), 0) into vids, vt
    from vales where lavadero_id = lid and washer_id = p_washer and not settled;
  if oc = 0 and vt = 0 then raise exception 'No hay nada pendiente por liquidar'; end if;
  insert into settlements (id, lavadero_id, washer_id, washer_name, from_date, to_date, count, order_ids, vale_ids,
    commission, vales_total, net, created_ms, created_by)
  values (sid, lid, p_washer, wname, p_from, p_to, oc, oids, vids, com, vt, com - vt,
    (extract(epoch from now()) * 1000)::bigint, p_by);
  update orders set settlement_id = sid where id = any (oids);
  update vales set settled = true, settlement_id = sid where id = any (vids);
  return json_build_object('id', sid, 'count', oc, 'commission', com, 'vales', vt, 'net', com - vt);
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.pin_in_use from authenticated;

-- ------------------------------------------------------------- realtime
do $$ begin
  alter publication supabase_realtime add table public.lavaderos, public.profiles, public.services, public.washers,
    public.orders, public.vales, public.settlements, public.expenses, public.cash_closes;
exception when others then raise notice 'realtime: %', sqlerrm;
end $$;
