-- FT SWEBE Offline Tournament compatibility migration.
-- Safe for the existing legacy tables: keeps all legacy columns and data.
-- The current legacy offline tables were confirmed empty before this migration.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Keep the legacy columns while adding the names used by the new application.
ALTER TABLE public.offline_events
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS location text,
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

UPDATE public.offline_events
SET title = COALESCE(NULLIF(title, ''), event_name),
    location = COALESCE(location, venue)
WHERE title IS NULL OR title = '' OR location IS NULL;

ALTER TABLE public.offline_events
  ALTER COLUMN event_name SET DEFAULT '',
  ALTER COLUMN registration_fee SET DEFAULT 1;

ALTER TABLE public.offline_events
  DROP CONSTRAINT IF EXISTS offline_events_status_check,
  DROP CONSTRAINT IF EXISTS offline_events_registration_fee_check;

UPDATE public.offline_events
SET status = 'open'
WHERE status = 'published';

ALTER TABLE public.offline_events
  ALTER COLUMN title SET NOT NULL,
  ADD CONSTRAINT offline_events_status_check
    CHECK (status IN ('draft','open','closed','completed','cancelled')),
  ADD CONSTRAINT offline_events_registration_fee_check
    CHECK (registration_fee > 0);

-- Synchronize legacy and new event-name/location columns for inserts from either UI.
CREATE OR REPLACE FUNCTION public.sync_offline_event_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.title := COALESCE(NULLIF(NEW.title, ''), NEW.event_name);
    NEW.event_name := COALESCE(NULLIF(NEW.event_name, ''), NEW.title);
    NEW.location := COALESCE(NEW.location, NEW.venue);
    NEW.venue := COALESCE(NEW.venue, NEW.location);
  ELSE
    IF NEW.title IS DISTINCT FROM OLD.title THEN
      NEW.event_name := NEW.title;
    ELSIF NEW.event_name IS DISTINCT FROM OLD.event_name THEN
      NEW.title := NEW.event_name;
    END IF;

    IF NEW.location IS DISTINCT FROM OLD.location THEN
      NEW.venue := NEW.location;
    ELSIF NEW.venue IS DISTINCT FROM OLD.venue THEN
      NEW.location := NEW.venue;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_offline_event_columns ON public.offline_events;
CREATE TRIGGER sync_offline_event_columns
BEFORE INSERT OR UPDATE ON public.offline_events
FOR EACH ROW EXECUTE FUNCTION public.sync_offline_event_columns();

-- Mode configuration, isolated from FT 5K tables.
CREATE TABLE IF NOT EXISTS public.offline_event_modes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.offline_events(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('BR','CS')),
  max_slots integer NOT NULL CHECK (max_slots > 0),
  allow_multi_slot boolean NOT NULL DEFAULT false,
  max_slots_per_team integer NOT NULL DEFAULT 1 CHECK (max_slots_per_team > 0),
  whatsapp_group_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(event_id, mode),
  CHECK (
    (mode = 'BR' AND allow_multi_slot = false AND max_slots_per_team = 1)
    OR (mode = 'CS' AND (allow_multi_slot = true OR max_slots_per_team = 1))
  ),
  CHECK (
    whatsapp_group_url IS NULL
    OR whatsapp_group_url ~ '^https://(chat\\.)?whatsapp\\.com/'
  )
);

-- Add new registration fields while preserving every legacy field.
ALTER TABLE public.offline_registrations
  ADD COLUMN IF NOT EXISTS event_mode_id uuid,
  ADD COLUMN IF NOT EXISTS order_id uuid DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS slot_number integer DEFAULT 1,
  ADD COLUMN IF NOT EXISTS member_names jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS registration_code text,
  ADD COLUMN IF NOT EXISTS fee_amount integer DEFAULT 1,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Do not guess a mode for historical registrations.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.offline_registrations
    WHERE event_mode_id IS NULL
  ) THEN
    RAISE EXCEPTION
      'Offline registrations exist without event_mode_id. Map their modes before continuing.';
  END IF;
END;
$$;

UPDATE public.offline_registrations
SET registration_code = 'OFF-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
WHERE registration_code IS NULL;

ALTER TABLE public.offline_registrations
  ALTER COLUMN event_mode_id SET NOT NULL,
  ALTER COLUMN order_id SET NOT NULL,
  ALTER COLUMN slot_number SET NOT NULL,
  ALTER COLUMN registration_code SET NOT NULL,
  ALTER COLUMN fee_amount SET NOT NULL;

ALTER TABLE public.offline_registrations
  DROP CONSTRAINT IF EXISTS offline_registrations_status_check,
  ADD CONSTRAINT offline_registrations_status_check
    CHECK (status IN ('pending','confirmed','expired','cancelled'));

ALTER TABLE public.offline_registrations
  ADD CONSTRAINT offline_registrations_event_mode_id_fkey
  FOREIGN KEY (event_mode_id)
  REFERENCES public.offline_event_modes(id)
  ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS offline_registrations_code_uidx
  ON public.offline_registrations(registration_code);
CREATE UNIQUE INDEX IF NOT EXISTS offline_registrations_mode_order_slot_uidx
  ON public.offline_registrations(event_mode_id, order_id, slot_number);
CREATE INDEX IF NOT EXISTS offline_registrations_event_mode_idx
  ON public.offline_registrations(event_id, event_mode_id, created_at);
CREATE INDEX IF NOT EXISTS offline_registrations_order_idx
  ON public.offline_registrations(order_id);

-- Offline payments are kept in their own table and do not touch FT 5K payments.
CREATE TABLE IF NOT EXISTS public.offline_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE,
  event_id uuid NOT NULL REFERENCES public.offline_events(id) ON DELETE RESTRICT,
  event_mode_id uuid NOT NULL REFERENCES public.offline_event_modes(id) ON DELETE RESTRICT,
  provider text NOT NULL DEFAULT 'swebe_pay',
  provider_reference text UNIQUE,
  invoice_code text,
  slot_count integer NOT NULL CHECK (slot_count > 0),
  amount integer NOT NULL CHECK (amount > 0),
  total_amount integer NOT NULL CHECK (total_amount >= amount),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','paid','expired','cancelled','failed')),
  qris_payload text,
  expires_at timestamptz,
  paid_at timestamptz,
  access_code_hash text,
  guest_name text,
  guest_whatsapp text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS offline_payments_event_idx
  ON public.offline_payments(event_id, status, created_at DESC);

CREATE OR REPLACE FUNCTION public.set_offline_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS offline_events_updated_at ON public.offline_events;
CREATE TRIGGER offline_events_updated_at
BEFORE UPDATE ON public.offline_events
FOR EACH ROW EXECUTE FUNCTION public.set_offline_updated_at();

DROP TRIGGER IF EXISTS offline_registrations_updated_at ON public.offline_registrations;
CREATE TRIGGER offline_registrations_updated_at
BEFORE UPDATE ON public.offline_registrations
FOR EACH ROW EXECUTE FUNCTION public.set_offline_updated_at();

DROP TRIGGER IF EXISTS offline_payments_updated_at ON public.offline_payments;
CREATE TRIGGER offline_payments_updated_at
BEFORE UPDATE ON public.offline_payments
FOR EACH ROW EXECUTE FUNCTION public.set_offline_updated_at();

ALTER TABLE public.offline_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.offline_event_modes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.offline_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.offline_payments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.offline_events, public.offline_event_modes,
  public.offline_registrations, public.offline_payments
FROM anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.offline_events,
  public.offline_event_modes, public.offline_registrations,
  public.offline_payments TO service_role;

COMMIT;
