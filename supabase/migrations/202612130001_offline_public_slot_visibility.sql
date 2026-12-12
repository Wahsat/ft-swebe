-- Hide public offline tournament slot counts per event.
-- Existing events keep their current public display by default.
ALTER TABLE public.offline_events
  ADD COLUMN IF NOT EXISTS show_slot_counts boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.offline_events.show_slot_counts IS
  'When false, hide registered slot counts and maximum capacity from public event pages. Owner dashboard remains unchanged.';
