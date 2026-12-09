-- Offline tournament admin: manual payment confirmation with capacity protection.
alter table public.offline_payments
  add column if not exists manually_confirmed_at timestamptz,
  add column if not exists manually_confirmed_by uuid references auth.users(id) on delete set null;

create or replace function public.owner_confirm_offline_payment(
  p_order_id uuid,
  p_owner_user_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.offline_payments%rowtype;
  v_mode public.offline_event_modes%rowtype;
  v_mode_id uuid;
  v_used integer;
begin
  if p_order_id is null or p_owner_user_id is null then
    raise exception 'Data konfirmasi tidak lengkap';
  end if;

  -- Use the same lock order as create_offline_order: mode first, payment second.
  select event_mode_id into v_mode_id
  from public.offline_payments
  where order_id = p_order_id;

  if not found then raise exception 'Pembayaran tidak ditemukan'; end if;

  select * into v_mode
  from public.offline_event_modes
  where id = v_mode_id
  for update;

  if not found then raise exception 'Mode turnamen tidak ditemukan'; end if;

  select * into v_payment
  from public.offline_payments
  where order_id = p_order_id
  for update;

  if not found then raise exception 'Pembayaran tidak ditemukan'; end if;
  if v_payment.status = 'paid' then
    raise exception 'Pembayaran ini sudah berstatus PAID';
  end if;
  if v_payment.status not in ('pending','expired') then
    raise exception 'Status pembayaran tidak dapat dikonfirmasi: %', v_payment.status;
  end if;

  if v_payment.status = 'expired' then
    select count(*) into v_used
    from public.offline_registrations
    where event_mode_id = v_payment.event_mode_id
      and status in ('pending','confirmed');

    if v_used + v_payment.slot_count > v_mode.max_slots then
      raise exception 'Slot tidak tersedia untuk mengaktifkan pembayaran terlambat. Kuota mode sudah penuh.';
    end if;
  end if;

  update public.offline_payments
  set status = 'paid',
      paid_at = coalesce(paid_at, now()),
      manually_confirmed_at = now(),
      manually_confirmed_by = p_owner_user_id,
      updated_at = now()
  where order_id = p_order_id;

  update public.offline_registrations
  set status = 'confirmed', updated_at = now()
  where order_id = p_order_id
    and status in ('pending','expired');

  return jsonb_build_object(
    'ok', true,
    'order_id', p_order_id,
    'event_id', v_payment.event_id,
    'event_mode_id', v_payment.event_mode_id,
    'slot_count', v_payment.slot_count,
    'previous_status', v_payment.status,
    'status', 'paid'
  );
end;
$$;

revoke all on function public.owner_confirm_offline_payment(uuid,uuid) from public, anon, authenticated;
grant execute on function public.owner_confirm_offline_payment(uuid,uuid) to service_role;
