# FT SWEBE Offline Tournament

Development branch: `feature/offline-tournament`

## Database migrations
Run in Supabase SQL Editor in this order:
1. `supabase/migrations/202612070001_offline_tournament.sql`
2. `supabase/migrations/202612070002_offline_public_checkout.sql`

The module uses isolated tables: `offline_events`, `offline_event_modes`, `offline_registrations`, and `offline_payments`. The second migration adds `create_offline_order`, which locks the mode row while reserving capacity, expires overdue pending orders, enforces BR single-slot and CS multi-slot limits, and creates one payment order for all requested slots. Only the service role may execute it. RLS is enabled and public clients have no direct table access.

## Implemented in this branch
- Owner-only event management, custom per-slot price, direct poster upload to Supabase Storage (JPG/PNG/WEBP, max 5 MB), date, location, status, BR/CS modes, independent quotas and mode-specific WhatsApp links.
- Public INFO OFFLINE BYL page with open events, remaining slots and registration forms.
- CS multi-slot with one QRIS invoice for the combined slot price.
- Guest access code and member-session authorization for payment status.
- Signed SWEBE PAY webhook branch that confirms every offline slot without touching FT 5K registration/payment tables.
- WhatsApp link is returned only after the corresponding mode order is paid.
- Owner participant lists grouped by mode, payment history and CSV export.

## Worker secrets required
`SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SWEBE_PAY_API_KEY`, and `SWEBE_PAY_WEBHOOK_SECRET`.

Keep the SWEBE PAY webhook destination at `https://swebe.site/api/webhooks/swebe-pay`.

## Production validation gate
The code and migrations are committed to this branch, but live end-to-end payment is not verified until migrations are applied, the branch is deployed to a preview Worker, and a real or gateway-supported test payment completes.

Test before production merge:
1. Apply migrations `202612070001`, `202612070002`, `202612070003`, then `202612070004_offline_poster_storage.sql` (the first three may already be applied).
2. Create BR-only, CS-only and dual-mode events.
3. Upload a poster and verify its preview and public URL.
4. Verify independent quotas and group links.
5. Verify BR single-slot and CS per-team multi-slot limits.
6. Verify concurrent orders cannot overbook capacity.
7. Verify one CS multi-slot order creates one invoice for fee × slot count.
8. Verify signed webhook marks payment paid and every slot confirmed; replay is idempotent.
9. Verify unpaid orders cannot access WhatsApp; paid orders get only their mode's group link.
10. Regression-test existing FT 5K registration, payment and webhook.

Poster upload now uses the authenticated Owner API and the public `offline-posters` Supabase Storage bucket. Apply migration `202612070004_offline_poster_storage.sql` before testing upload.
