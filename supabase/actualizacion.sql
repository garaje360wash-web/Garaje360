-- =====================================================================
-- Garaje360 · Actualización 1: página pública (precios y reservas) + gastos por categoría
-- Ejecútalo DESPUÉS de schema.sql (Supabase → SQL Editor → New query → Run).
-- No borra datos: se puede ejecutar varias veces.
-- =====================================================================

-- ------------------------------------------------ datos públicos del lavadero
alter table public.lavaderos
  add column if not exists slug text,
  add column if not exists phone text,
  add column if not exists address text,
  add column if not exists booking_enabled boolean not null default true,
  add column if not exists open_time text not null default '08:00',
  add column if not exists close_time text not null default '18:00',
  add column if not exists slot_minutes integer not null default 30,
  add column if not exists slot_capacity integer not null default 2,
  add column if not exists closed_days integer[] not null default '{}',
  add column if not exists timezone text not null default 'America/Bogota';

do $$ begin
  alter table public.lavaderos add constraint lavaderos_slug_key unique (slug);
exception when duplicate_table or duplicate_object then null; end $$;
do $$ begin
  alter table public.lavaderos add constraint lavaderos_slug_check check (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.lavaderos add constraint lavaderos_hours_check check (
    open_time ~ '^([01]\d|2[0-3]):[0-5]\d$' and close_time ~ '^([01]\d|2[0-3]):[0-5]\d$' and open_time < close_time
    and slot_minutes between 10 and 240 and slot_capacity between 1 and 50);
exception when duplicate_object then null; end $$;

-- "Lavadero La 80" → "lavadero-la-80" (si ya existe, le agrega letras al final)
create or replace function public.make_slug(p_name text) returns text
language plpgsql volatile security definer set search_path = public as $$
declare base text; s text;
begin
  base := lower(translate(coalesce(p_name, ''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'));
  base := trim(both '-' from regexp_replace(base, '[^a-z0-9]+', '-', 'g'));
  base := left(base, 30);
  if length(base) < 3 then base := 'lavadero'; end if;
  s := base;
  while exists (select 1 from lavaderos where slug = s) loop
    s := base || '-' || substr(md5(random()::text), 1, 4);
  end loop;
  return s;
end $$;

create or replace function public.lavaderos_slug() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.slug is null or new.slug = '' then new.slug := make_slug(new.name); end if;
  return new;
end $$;
drop trigger if exists lavaderos_slug on public.lavaderos;
create trigger lavaderos_slug before insert on public.lavaderos for each row execute function public.lavaderos_slug();
update public.lavaderos set slug = public.make_slug(name) where slug is null;

-- El dueño puede editar los datos públicos y el horario.
grant update (name, default_commission, payment_methods, slug, phone, address, booking_enabled,
  open_time, close_time, slot_minutes, slot_capacity, closed_days) on public.lavaderos to authenticated;

-- ------------------------------------------------------------------ reservas
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  lavadero_id uuid not null references public.lavaderos on delete cascade,
  date_key text not null,                          -- YYYY-MM-DD
  slot text not null,                              -- HH:MM
  vehicle_type text not null,
  plate text,
  client_name text not null,
  phone text not null,
  service_id uuid references public.services on delete set null,
  service_name text,
  price integer,
  notes text,
  status text not null default 'pendiente'
    check (status in ('pendiente','confirmada','llego','cancelada','no_vino')),
  cancelled_by_client boolean not null default false,
  order_id uuid,
  created_ms bigint,
  created_at timestamptz not null default now()
);
create index if not exists bookings_lav_date on public.bookings (lavadero_id, date_key);
create index if not exists bookings_phone on public.bookings (lavadero_id, phone);

alter table public.bookings enable row level security;
drop policy if exists bk_select on public.bookings;
drop policy if exists bk_insert on public.bookings;
drop policy if exists bk_update on public.bookings;
drop policy if exists bk_delete on public.bookings;
create policy bk_select on public.bookings for select using (public.is_staff(lavadero_id));
create policy bk_insert on public.bookings for insert with check (public.is_staff(lavadero_id));
create policy bk_update on public.bookings for update using (public.is_staff(lavadero_id)) with check (public.is_staff(lavadero_id));
create policy bk_delete on public.bookings for delete using (public.is_owner(lavadero_id));
revoke all on public.bookings from anon;
grant select, insert, update, delete on public.bookings to authenticated;

-- --------------------------------------------- gastos: categoría y origen
alter table public.expenses
  add column if not exists category text not null default 'otros',
  add column if not exists paid_cash boolean not null default true;   -- false = no salió del cajón (transferencia, etc.)
do $$ begin
  alter table public.expenses add constraint expenses_category_check
    check (category in ('insumos','agua','energia','arriendo','nomina','otros'));
exception when duplicate_object then null; end $$;
create index if not exists expenses_lav_date on public.expenses (lavadero_id, date_key);

-- ------------------------------------------------------- funciones públicas
-- Las usa la página del cliente sin iniciar sesión. Solo devuelven lo necesario.

create or replace function public.local_now(tz text) returns timestamp
language sql stable as $$ select now() at time zone coalesce(tz, 'America/Bogota') $$;

-- Datos del lavadero + lista de precios.
create or replace function public.public_lavadero(p_slug text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'name', l.name, 'slug', l.slug, 'phone', l.phone, 'address', l.address,
    'booking_enabled', l.booking_enabled, 'open_time', l.open_time, 'close_time', l.close_time,
    'slot_minutes', l.slot_minutes, 'closed_days', l.closed_days,
    'today', to_char(local_now(l.timezone), 'YYYY-MM-DD'),
    'services', coalesce((select json_agg(json_build_object('id', s.id, 'name', s.name, 'vehicle_type', s.vehicle_type, 'price', s.price)
                          order by s.vehicle_type, s.price)
                          from services s where s.lavadero_id = l.id and s.active), '[]'::json))
  from lavaderos l where l.slug = lower(trim(p_slug))
$$;

-- Horas de un día con cupos libres.
create or replace function public.public_slots(p_slug text, p_date text) returns json
language plpgsql stable security definer set search_path = public as $$
declare l lavaderos; d date; nowl timestamp; t time; out json;
begin
  select * into l from lavaderos where slug = lower(trim(p_slug));
  if not found or not l.booking_enabled then return '[]'; end if;
  begin d := p_date::date; exception when others then return '[]'; end;
  nowl := local_now(l.timezone);
  if d < nowl::date or d > nowl::date + 30 or extract(dow from d)::int = any (l.closed_days) then return '[]'; end if;
  select coalesce(json_agg(json_build_object('time', g.hm, 'free', greatest(l.slot_capacity - coalesce(b.n, 0), 0)) order by g.hm), '[]')
    into out
  from (
    select to_char(x, 'HH24:MI') hm, x
    from generate_series(d + l.open_time::time, d + l.close_time::time - make_interval(mins => l.slot_minutes),
                         make_interval(mins => l.slot_minutes)) x
  ) g
  left join (select slot, count(*) n from bookings
             where lavadero_id = l.id and date_key = p_date and status in ('pendiente','confirmada') group by slot) b
    on b.slot = g.hm
  where g.x > nowl + interval '20 minutes';
  return out;
end $$;

create or replace function public.create_booking(p_slug text, p_date text, p_time text, p_type text, p_plate text,
  p_name text, p_phone text, p_service uuid, p_notes text) returns json
language plpgsql volatile security definer set search_path = public as $$
declare l lavaderos; s services; ph text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  pl text := upper(regexp_replace(coalesce(p_plate, ''), '[^A-Za-z0-9]', '', 'g'));
  free int; bid uuid;
begin
  select * into l from lavaderos where slug = lower(trim(p_slug));
  if not found then raise exception 'Lavadero no encontrado'; end if;
  if not l.booking_enabled then raise exception 'Este lavadero no está recibiendo reservas en línea'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Escribe tu nombre'; end if;
  if length(ph) < 7 or length(ph) > 15 then raise exception 'Escribe un número de celular válido'; end if;
  if p_type <> 'bicicleta' and length(pl) < 4 then raise exception 'Escribe la placa'; end if;
  select * into s from services where id = p_service and lavadero_id = l.id and active;
  if not found then raise exception 'Elige un servicio'; end if;
  if s.vehicle_type <> p_type then raise exception 'El servicio no corresponde al tipo de vehículo'; end if;

  -- Un cupo a la vez: evita que dos personas tomen el último cupo al mismo tiempo.
  perform pg_advisory_xact_lock(hashtext(l.id::text || p_date || p_time));
  select (x ->> 'free')::int into free from json_array_elements(public_slots(l.slug, p_date)) x where x ->> 'time' = p_time;
  if free is null then raise exception 'Esa hora ya no está disponible'; end if;
  if free <= 0 then raise exception 'Esa hora ya se llenó. Elige otra.'; end if;

  -- Anti-abuso
  if (select count(*) from bookings where lavadero_id = l.id and phone = ph and status in ('pendiente','confirmada')
        and date_key >= to_char(local_now(l.timezone), 'YYYY-MM-DD')) >= 3 then
    raise exception 'Ya tienes 3 reservas activas. Cancela una para hacer otra.';
  end if;
  if (select count(*) from bookings where lavadero_id = l.id and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Demasiadas reservas en este momento. Intenta más tarde.';
  end if;

  insert into bookings (lavadero_id, date_key, slot, vehicle_type, plate, client_name, phone, service_id, service_name,
                        price, notes, created_ms)
  values (l.id, p_date, p_time, p_type, nullif(pl, ''), left(trim(p_name), 60), ph, s.id, s.name, s.price,
          nullif(left(trim(coalesce(p_notes, '')), 200), ''), (extract(epoch from now()) * 1000)::bigint)
  returning id into bid;
  return json_build_object('id', bid);
end $$;

-- Estado de una reserva (el id es secreto: solo lo tiene quien reservó).
create or replace function public.public_booking(p_id uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'id', b.id, 'status', b.status, 'date_key', b.date_key, 'slot', b.slot, 'vehicle_type', b.vehicle_type,
    'plate', b.plate, 'client_name', b.client_name, 'service_name', b.service_name, 'price', b.price,
    'order_status', o.status, 'order_total', o.total,
    'lavadero', json_build_object('name', l.name, 'slug', l.slug, 'phone', l.phone, 'address', l.address))
  from bookings b join lavaderos l on l.id = b.lavadero_id
  left join orders o on o.id = b.order_id
  where b.id = p_id
$$;

create or replace function public.cancel_booking(p_id uuid) returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  update bookings set status = 'cancelada', cancelled_by_client = true
   where id = p_id and status in ('pendiente','confirmada');
  return found;
end $$;

-- ------------------------------------------------------------------ permisos
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.pin_in_use from authenticated;
revoke execute on function public.make_slug, public.lavaderos_slug from authenticated;
grant execute on function public.public_lavadero, public.public_slots, public.create_booking,
  public.public_booking, public.cancel_booking, public.local_now to anon, authenticated;

-- ------------------------------------------------------------------ realtime
do $$ begin
  alter publication supabase_realtime add table public.bookings;
exception when others then raise notice 'realtime: %', sqlerrm;
end $$;
