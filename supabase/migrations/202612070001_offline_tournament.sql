-- FT SWEBE Offline Tournament module
-- Apply in Supabase SQL Editor before deploying the application branch.
create extension if not exists pgcrypto;

create table if not exists public.offline_events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  poster_url text,
  event_date date,
  location text,
  registration_fee integer not null check (registration_fee > 0),
  status text not null default 'draft' check (status in ('draft','open','closed','completed','cancelled')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.offline_event_modes (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.offline_events(id) on delete cascade,
  mode text not null check (mode in ('BR','CS')),
  max_slots integer not null check (max_slots > 0),
  allow_multi_slot boolean not null default false,
  max_slots_per_team integer not null default 1 check (max_slots_per_team > 0),
  whatsapp_group_url text,
  created_at timestamptz not null default now(),
  unique(event_id, mode),
  check ((mode = 'BR' and allow_multi_slot = false and max_slots_per_team = 1)
      or (mode = 'CS' and (allow_multi_slot = true or max_slots_per_team = 1))),
  check (whatsapp_group_url is null or whatsapp_group_url ~ '^https://(chat\.)?whatsapp\.com/')
);

create table if not exists public.offline_registrations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.offline_events(id) on delete restrict,
  event_mode_id uuid not null references public.offline_event_modes(id) on delete restrict,
  order_id uuid not null,
  slot_number integer not null check (slot_number > 0),
  team_name text not null,
  captain_name text not null,
  whatsapp text not null,
  member_names jsonb not null default '[]'::jsonb,
  user_id uuid references auth.users(id) on delete set null,
  registration_code text not null unique,
  status text not null default 'pending' check (status in ('pending','confirmed','expired','cancelled')),
  fee_amount integer not null check (fee_amount > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(event_mode_id, order_id, slot_number)
);

create index if not exists offline_registrations_event_mode_idx
  on public.offline_registrations(event_id, event_mode_id, created_at);
create index if not exists offline_registrations_order_idx
  on public.offline_registrations(order_id);

create table if not exists public.offline_payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique,
  event_id uuid not null references public.offline_events(id) on delete restrict,
  event_mode_id uuid not null references public.offline_event_modes(id) on delete restrict,
  provider text not null default 'swebe_pay',
  provider_reference text unique,
  invoice_code text,
  slot_count integer not null check (slot_count > 0),
  amount integer not null check (amount > 0),
  total_amount integer not null check (total_amount >= amount),
  status text not null default 'pending' check (status in ('pending','paid','expired','cancelled','failed')),
  qris_payload text,
  expires_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists offline_payments_event_idx
  on public.offline_payments(event_id, status, created_at desc);

create or replace function public.set_offline_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists offline_events_updated_at on public.offline_events;
create trigger offline_events_updated_at before update on public.offline_events
for each row execute function public.set_offline_updated_at();
drop trigger if exists offline_registrations_updated_at on public.offline_registrations;
create trigger offline_registrations_updated_at before update on public.offline_registrations
for each row execute function public.set_offline_updated_at();
drop trigger if exists offline_payments_updated_at on public.offline_payments;
create trigger offline_payments_updated_at before update on public.offline_payments
for each row execute function public.set_offline_updated_at();

-- The Worker uses the Supabase service-role key server-side. No public table access.
alter table public.offline_events enable row level security;
alter table public.offline_event_modes enable row level security;
alter table public.offline_registrations enable row level security;
alter table public.offline_payments enable row level security;

revoke all on public.offline_events, public.offline_event_modes,
  public.offline_registrations, public.offline_payments from anon, authenticated;
grant select, insert, update, delete on public.offline_events,
  public.offline_event_modes, public.offline_registrations,
  public.offline_payments to service_role;
