-- Public registration + atomic slot reservation for offline tournaments.
alter table public.offline_payments
  add column if not exists access_code_hash text,
  add column if not exists guest_name text,
  add column if not exists guest_whatsapp text;

create or replace function public.create_offline_order(
  p_event_id uuid,
  p_event_mode_id uuid,
  p_team_name text,
  p_captain_name text,
  p_whatsapp text,
  p_slot_count integer,
  p_user_id uuid default null,
  p_access_code_hash text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event public.offline_events%rowtype;
  v_mode public.offline_event_modes%rowtype;
  v_order_id uuid := gen_random_uuid();
  v_fee integer;
  v_used integer;
  v_i integer;
begin
  if length(trim(coalesce(p_team_name,''))) < 2 or length(trim(coalesce(p_captain_name,''))) < 2
     or length(regexp_replace(coalesce(p_whatsapp,''),'\D','','g')) < 9
     or p_slot_count < 1 then
    raise exception 'Data pendaftaran tidak valid';
  end if;

  select * into v_event from public.offline_events
    where id=p_event_id and status='open' for share;
  if not found then raise exception 'Pendaftaran turnamen belum dibuka'; end if;

  select * into v_mode from public.offline_event_modes
    where id=p_event_mode_id and event_id=p_event_id for update;
  if not found then raise exception 'Mode turnamen tidak ditemukan'; end if;
  if v_mode.mode='BR' and p_slot_count<>1 then raise exception 'Battle Royale hanya menerima satu slot per tim'; end if;
  if not v_mode.allow_multi_slot and p_slot_count<>1 then raise exception 'Mode ini tidak mengizinkan multi-slot'; end if;
  if p_slot_count > v_mode.max_slots_per_team then raise exception 'Jumlah slot melebihi batas maksimal per tim'; end if;

  update public.offline_registrations r set status='expired'
  from public.offline_payments p
  where r.order_id=p.order_id and p.event_mode_id=p_event_mode_id
    and p.status='pending' and p.expires_at is not null and p.expires_at < now()
    and r.status='pending';
  update public.offline_payments set status='expired'
    where event_mode_id=p_event_mode_id and status='pending'
      and expires_at is not null and expires_at < now();

  select count(*) into v_used from public.offline_registrations
    where event_mode_id=p_event_mode_id and status in ('pending','confirmed');
  if v_used + p_slot_count > v_mode.max_slots then
    raise exception 'Slot tidak mencukupi. Sisa slot: %', greatest(0,v_mode.max_slots-v_used);
  end if;

  v_fee := v_event.registration_fee;
  insert into public.offline_payments(order_id,event_id,event_mode_id,slot_count,amount,total_amount,status,access_code_hash,guest_name,guest_whatsapp,expires_at)
  values(v_order_id,p_event_id,p_event_mode_id,p_slot_count,v_fee,v_fee*p_slot_count,'pending',p_access_code_hash,trim(p_captain_name),trim(p_whatsapp),now()+interval '15 minutes');

  for v_i in 1..p_slot_count loop
    insert into public.offline_registrations(
      event_id,event_mode_id,order_id,slot_number,team_name,captain_name,whatsapp,user_id,
      registration_code,status,fee_amount
    ) values (
      p_event_id,p_event_mode_id,v_order_id,v_i,trim(p_team_name),trim(p_captain_name),trim(p_whatsapp),p_user_id,
      'OFF-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),'pending',v_fee
    );
  end loop;
  return jsonb_build_object('order_id',v_order_id,'amount',v_fee,'total_amount',v_fee*p_slot_count,'slot_count',p_slot_count);
end;
$$;

revoke all on function public.create_offline_order(uuid,uuid,text,text,text,integer,uuid,text) from public, anon, authenticated;
grant execute on function public.create_offline_order(uuid,uuid,text,text,text,integer,uuid,text) to service_role;
