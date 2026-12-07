# FT SWEBE Offline Tournament

This module is isolated from the existing FT 5K tables.

## Current implementation branch

`feature/offline-tournament`

## Database setup

Before deploying this branch, open Supabase SQL Editor and run the complete migration:

`supabase/migrations/202612070001_offline_tournament.sql`

The migration creates:
- `offline_events`: event details, custom fee, poster URL, date, location and status.
- `offline_event_modes`: separate BR/CS quotas and WhatsApp invite links; CS can have owner-configured multi-slot limits, while BR is always single-slot.
- `offline_registrations`: one row per reserved team slot, grouped by `order_id`.
- `offline_payments`: one payment record per order, intended to support one QRIS invoice for a multi-slot CS order.

RLS is enabled and direct access is revoked from `anon` and `authenticated`; the Cloudflare Worker accesses these tables server-side using the service-role key.

## Implemented in this branch

- Owner-only API endpoints for listing/creating/updating offline events.
- Owner-only API endpoints for viewing registrations and offline payment records.
- Owner dashboard UI for event creation, BR/CS selection, independent quotas, CS multi-slot limits, custom price, event date/location, poster URL, per-mode WhatsApp links, participant filtering and CSV export.
- Separate offline tables; existing FT 5K tables are not modified by the migration.

## Not yet production-ready

The public event listing/registration checkout and the payment webhook branch for `offline_payments` still need implementation and end-to-end testing. Do not merge or deploy this branch to production until those are complete and the migration has been applied.

The current poster field accepts an image URL. Supabase Storage upload integration is not included yet.
