-- Hybrid realtime invalidation channel for FT SWEBE.
-- Broadcasts contain metadata only; clients refetch through existing Worker APIs.
create or replace function public.broadcast_swebe_table_change()
returns trigger
language plpgsql
security definer
set search_path = public, realtime
as $$
begin
  perform realtime.send(
    jsonb_build_object('table', TG_TABLE_NAME, 'operation', TG_OP),
    'db_change',
    'swebe:updates',
    false
  );
  if TG_OP = 'DELETE' then
    return OLD;
  end if;
  return NEW;
end;
$$;

do $$
declare
  table_name text;
  target_tables text[] := array[
    'sessions',
    'registrations',
    'payments',
    'payment_transactions',
    'offline_events',
    'offline_event_modes',
    'offline_registrations',
    'offline_payments',
    'offline_payment_installments'
  ];
begin
  foreach table_name in array target_tables loop
    if to_regclass('public.' || table_name) is not null then
      execute format('drop trigger if exists swebe_realtime_broadcast on public.%I', table_name);
      execute format(
        'create trigger swebe_realtime_broadcast after insert or update or delete on public.%I for each row execute function public.broadcast_swebe_table_change()',
        table_name
      );
    end if;
  end loop;
end;
$$;

-- No table grants or RLS policies are changed by this migration.
