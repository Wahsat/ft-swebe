-- Tour Offline: DP 50% and pelunasan ledger
-- Safe default: existing events remain full-payment only.
alter table public.offline_events
  add column if not exists allow_dp boolean not null default false;

create table if not exists public.offline_payment_installments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  event_id uuid not null references public.offline_events(id) on delete cascade,
  installment_type text not null check (installment_type in ('dp','pelunasan','full')),
  amount integer not null check (amount > 0),
  payment_method text not null default 'qris_all_payment'
    check (payment_method in ('qris_all_payment','dana_app')),
  provider text not null default 'swebe_pay',
  provider_reference text unique,
  invoice_code text,
  qris_payload text,
  total_amount integer,
  status text not null default 'pending'
    check (status in ('pending','paid','expired','failed','cancelled')),
  expires_at timestamptz,
  paid_at timestamptz,
  manually_confirmed_at timestamptz,
  manually_confirmed_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists offline_payment_installments_order_idx
  on public.offline_payment_installments(order_id, created_at);
create index if not exists offline_payment_installments_event_idx
  on public.offline_payment_installments(event_id, created_at desc);

-- Idempotent payment settlement used by gateway webhook and owner confirmation.
create or replace function public.settle_offline_installment(
  p_installment_id uuid,
  p_paid_at timestamptz default now(),
  p_owner_user_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst public.offline_payment_installments%rowtype;
  v_order public.offline_payments%rowtype;
  v_total integer;
  v_paid integer;
  v_registration_status text;
begin
  select * into v_inst
  from public.offline_payment_installments
  where id = p_installment_id
  for update;

  if not found then
    raise exception 'Pembayaran bertahap tidak ditemukan.';
  end if;

  if v_inst.status = 'paid' then
    return jsonb_build_object('ok', true, 'already_paid', true, 'order_id', v_inst.order_id);
  end if;

  if v_inst.status not in ('pending','expired') then
    raise exception 'Status pembayaran tidak dapat dikonfirmasi: %', v_inst.status;
  end if;

  update public.offline_payment_installments
  set status = 'paid',
      paid_at = coalesce(p_paid_at, now()),
      manually_confirmed_at = case when p_owner_user_id is null then manually_confirmed_at else now() end,
      manually_confirmed_by = coalesce(p_owner_user_id, manually_confirmed_by),
      updated_at = now()
  where id = p_installment_id;

  select * into v_order
  from public.offline_payments
  where order_id = v_inst.order_id
  for update;

  if not found then
    raise exception 'Pesanan Tour Offline tidak ditemukan.';
  end if;

  select coalesce(sum(fee_amount),0) into v_total
  from public.offline_registrations
  where order_id = v_inst.order_id;

  select coalesce(sum(amount),0) into v_paid
  from public.offline_payment_installments
  where order_id = v_inst.order_id and status = 'paid';

  if v_paid > 0 then
    update public.offline_registrations
    set status = 'confirmed', updated_at = now()
    where order_id = v_inst.order_id and status in ('pending','expired');
  end if;

  if v_paid >= v_total then
    update public.offline_payments
    set status = 'paid', paid_at = coalesce(p_paid_at, now()), updated_at = now()
    where order_id = v_inst.order_id;
    v_registration_status := 'lunas';
  else
    -- Parent stays non-paid until the outstanding balance is fully settled.
    update public.offline_payments
    set status = 'pending', updated_at = now()
    where order_id = v_inst.order_id and status <> 'paid';
    v_registration_status := 'dp';
  end if;

  return jsonb_build_object(
    'ok', true,
    'order_id', v_inst.order_id,
    'paid_amount', v_paid,
    'total_amount', v_total,
    'remaining_amount', greatest(v_total - v_paid, 0),
    'payment_status', v_registration_status
  );
end;
$$;

-- Owner-only manual confirmation endpoint calls this RPC after validating role in Worker.
create or replace function public.owner_confirm_offline_installment(
  p_installment_id uuid,
  p_owner_user_id uuid
) returns jsonb
language sql
security definer
set search_path = public
as $$
  select public.settle_offline_installment(p_installment_id, now(), p_owner_user_id);
$$;

revoke all on function public.settle_offline_installment(uuid,timestamptz,uuid) from public, anon, authenticated;
revoke all on function public.owner_confirm_offline_installment(uuid,uuid) from public, anon, authenticated;
grant execute on function public.settle_offline_installment(uuid,timestamptz,uuid) to service_role;
grant execute on function public.owner_confirm_offline_installment(uuid,uuid) to service_role;
