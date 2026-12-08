-- Owner-only SWEBE portal controls for offline events.
-- Apply this migration in Supabase SQL Editor before deploying the Worker.
alter table public.offline_events
  add column if not exists is_homepage_visible boolean not null default true,
  add column if not exists is_archived boolean not null default false;

create table if not exists public.portal_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.portal_settings enable row level security;
revoke all on public.portal_settings from anon, authenticated;
grant all on public.portal_settings to service_role;

insert into public.portal_settings (key, value)
values ('offline_event_layout', '{"desktop":3,"mobile":2}'::jsonb)
on conflict (key) do nothing;
