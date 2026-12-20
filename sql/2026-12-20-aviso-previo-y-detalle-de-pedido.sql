-- Aviso previo elegible en recordatorios + detalle del pedido (plan Pro)
-- Requisitos: haber corrido antes
--   sql/2026-11-08-notificaciones-push.sql y
--   sql/2026-11-10-recordatorio-6-horas-antes.sql
-- Ejecutar en Supabase → SQL Editor → pegar todo → Run (se puede repetir).
--
-- 1) merchant_reminders.remind_before → minutos antes de la hora para el aviso
--    previo (0 = sin aviso previo; vacío = 6 horas, como antes). El despachador
--    push avisa con la anticipación que eligió cada recordatorio.
-- 2) orders.items → detalle del pedido (productos, cantidad, precio). Lo llena
--    el cliente en el formulario (solo tiendas Pro) o el negociante en
--    Envíos → Ver resumen.
--      * merchant_is_pro(id)          → el formulario sabe si mostrar la sección.
--      * set_order_items(código, json) → guarda el detalle justo después de
--                                        crear el pedido (como el vendedor).

-- 1) Aviso previo ------------------------------------------------------------
alter table public.merchant_reminders add column if not exists remind_before int;
alter table public.merchant_reminders drop constraint if exists merchant_reminders_remind_before_check;
alter table public.merchant_reminders
  add constraint merchant_reminders_remind_before_check check (remind_before is null or remind_before between 0 and 10080);

-- Si cambias el día, la hora, el aviso previo o lo reabres, se vuelve a avisar.
create or replace function public.reset_reminder_push()
returns trigger language plpgsql as $$
begin
  if new.due_date is distinct from old.due_date or new.due_time is distinct from old.due_time
     or new.remind_before is distinct from old.remind_before or (old.done and not new.done) then
    new.pushed_at := null;
    new.pushed_advance_at := null;
  end if;
  return new;
end; $$;
drop trigger if exists reset_reminder_push on public.merchant_reminders;
create trigger reset_reminder_push before update on public.merchant_reminders
  for each row execute function public.reset_reminder_push();

-- Recordatorios cuyo aviso previo ya toca (y su hora aún no llega).
-- Devuelve los minutos que faltan y los marca como enviados en la misma operación.
drop function if exists public.push_claim_advance_reminders();
create or replace function public.push_claim_advance_reminders()
returns table (merchant_id uuid, reminder_id text, text text, phone text, note text, due_time text, hours_left int, minutes_left int)
language sql security definer set search_path = public as $$
  update public.merchant_reminders r
     set pushed_advance_at = now()
   where not r.done and not r.deleted
     and r.pushed_advance_at is null
     and r.due_date is not null and r.due_time is not null
     and coalesce(r.remind_before, 360) > 0
     and (r.due_date + r.due_time::time) - make_interval(mins => coalesce(r.remind_before, 360)) <= (now() at time zone 'America/Lima')
     and (r.due_date + r.due_time::time) > (now() at time zone 'America/Lima') + interval '1 minute'
     and public.push_is_pro(r.merchant_id)
  returning r.merchant_id, r.id, r.text, r.sale->>'phone', r.sale->>'note', r.due_time,
            greatest(1, round(extract(epoch from ((r.due_date + r.due_time::time) - (now() at time zone 'America/Lima'))) / 3600))::int,
            greatest(1, ceil(extract(epoch from ((r.due_date + r.due_time::time) - (now() at time zone 'America/Lima'))) / 60))::int;
$$;
revoke all on function public.push_claim_advance_reminders() from public, anon, authenticated;
grant execute on function public.push_claim_advance_reminders() to service_role;

-- 2) Detalle del pedido --------------------------------------------------------
alter table public.orders add column if not exists items jsonb;
alter table public.orders drop constraint if exists orders_items_check;
alter table public.orders
  add constraint orders_items_check check (
    items is null or (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 50 and length(items::text) <= 20000)
  );

-- ¿La tienda tiene plan Pro? (solo dice sí/no; lo usa el formulario público)
create or replace function public.merchant_is_pro(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.merchants m join public.plans p on p.id = m.plan_id
     where m.id = p_id and m.active and p.name ~* '\mpro\M'
  );
$$;
revoke all on function public.merchant_is_pro(uuid) from public;
grant execute on function public.merchant_is_pro(uuid) to anon, authenticated;

-- Detalle que mandó el cliente: solo pedidos de los últimos 10 minutos, sin
-- detalle todavía y de tiendas Pro. Así nadie puede cambiar el detalle de un
-- pedido viejo por su código.
create or replace function public.set_order_items(p_code text, p_items jsonb)
returns void
language plpgsql security definer set search_path = public as $$
declare
  clean jsonb;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then return; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'name', left(regexp_replace(coalesce(e->>'name', ''), '[[:cntrl:]]', ' ', 'g'), 120),
           'qty', case when coalesce(e->>'qty', '') ~ '^[0-9]{1,5}(\.[0-9]{1,2})?$' and (e->>'qty')::numeric > 0 then (e->>'qty')::numeric else 1 end,
           'price', case when coalesce(e->>'price', '') ~ '^[0-9]+(\.[0-9]{1,2})?$' then least((e->>'price')::numeric, 9999999) else null end
         )), '[]'::jsonb)
    into clean
    from (select e from jsonb_array_elements(p_items) e limit 50) s
   where trim(coalesce(e->>'name', '')) <> '';
  if jsonb_array_length(clean) = 0 then return; end if;
  update public.orders o
     set items = clean
   where o.tracking_code = upper(trim(p_code))
     and o.items is null
     and o.created_at > now() - interval '10 minutes'
     and public.merchant_is_pro(o.merchant_id);
end; $$;
revoke all on function public.set_order_items(text, jsonb) from public;
grant execute on function public.set_order_items(text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';

-- Verificación: deben salir 1, 1, 1 y 1.
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'merchant_reminders' and column_name = 'remind_before') as columna_aviso_previo,
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'orders' and column_name = 'items') as columna_detalle,
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'set_order_items') as funcion_detalle,
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'merchant_is_pro') as funcion_pro;
