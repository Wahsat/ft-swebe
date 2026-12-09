-- Owner-only operational reset. Keeps events, sessions, users, portal settings and payment configuration.
create or replace function public.reset_swebe_operational_data()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment_transactions bigint := 0;
  v_offline_payments bigint := 0;
  v_registrations bigint := 0;
  v_offline_registrations bigint := 0;
begin
  delete from public.payment_transactions;
  get diagnostics v_payment_transactions = row_count;

  delete from public.offline_payments;
  get diagnostics v_offline_payments = row_count;

  delete from public.registrations;
  get diagnostics v_registrations = row_count;

  delete from public.offline_registrations;
  get diagnostics v_offline_registrations = row_count;

  return jsonb_build_object(
    'payment_transactions', v_payment_transactions,
    'offline_payments', v_offline_payments,
    'registrations', v_registrations,
    'offline_registrations', v_offline_registrations,
    'total_deleted', v_payment_transactions + v_offline_payments + v_registrations + v_offline_registrations
  );
end;
$$;

revoke all on function public.reset_swebe_operational_data() from public, anon, authenticated;
grant execute on function public.reset_swebe_operational_data() to service_role;
