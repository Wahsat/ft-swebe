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
  v_teams bigint := 0;
begin
  -- Remove child/payment records before their parent registrations and teams.
  -- WHERE true is intentional: Supabase's safe-update guard rejects unqualified DELETE.
  delete from public.payment_transactions where true;
  get diagnostics v_payment_transactions = row_count;

  delete from public.offline_payments where true;
  get diagnostics v_offline_payments = row_count;

  delete from public.offline_registrations where true;
  get diagnostics v_offline_registrations = row_count;

  delete from public.registrations where true;
  get diagnostics v_registrations = row_count;

  -- Teams are safe to clear after registrations; match_results is currently empty.
  delete from public.teams where true;
  get diagnostics v_teams = row_count;

  return jsonb_build_object(
    'payment_transactions', v_payment_transactions,
    'offline_payments', v_offline_payments,
    'registrations', v_registrations,
    'offline_registrations', v_offline_registrations,
    'teams', v_teams,
    'total_deleted', v_payment_transactions + v_offline_payments + v_registrations + v_offline_registrations + v_teams
  );
end;
$$;

revoke all on function public.reset_swebe_operational_data() from public, anon, authenticated;
grant execute on function public.reset_swebe_operational_data() to service_role;
