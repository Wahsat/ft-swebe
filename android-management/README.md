# SWEBE MANAGEMENT — Android

Native Android application scaffold using Kotlin and Jetpack Compose.

## Current status
- Initial Android project structure and app shell.
- Management module navigation cards are placeholders, not connected to production APIs yet.
- No payment, member, website-setting, or Bridge actions are enabled in this scaffold.

## Fixed application identity
- Application ID: `site.swebe.management`
- Initial version: `1.0.0` (`versionCode = 1`)
- Minimum Android: 8.0 (API 26)

Do not change the application ID after the first public release.

## Non-destructive update policy
Every release must:
1. Keep the same application ID.
2. Be signed with the same protected release signing key.
3. Increase `versionCode`.
4. Preserve app data; never clear app storage as part of an update.
5. Publish a release note and a verified APK asset over HTTPS.

Android verifies package identity and signing compatibility during installation. The app updater will download a signed APK and hand it to Android's package installer; Android may ask the user to confirm installation and enable permission to install unknown apps for this source. An update is not allowed to silently bypass Android's confirmation.

Never commit keystore files, passwords, service-role keys, Supabase secrets, or merchant credentials to this repository.

## Architecture target
- Android app: Kotlin + Jetpack Compose.
- Existing backend: Cloudflare Worker API.
- Existing data/auth/realtime: Supabase and current Worker authorization.
- Bridge: dedicated Android notification-listener/foreground-service module, implemented separately and tested on supported Android devices.
- Payment truth: server-side payment confirmation/webhook and reconciliation. A device notification is only an observation, never sufficient by itself to mark an invoice PAID.

## Next implementation milestones
1. Confirm existing Worker authentication and management API contracts.
2. Implement secure sign-in and role-based access.
3. Connect read-only dashboard and status views.
4. Add management actions one module at a time with server-side authorization and audit logging.
5. Implement Bridge service and durable retry queue.
6. Implement signed release manifest, APK download, and in-app update handoff.
7. Add automated Android build and release workflow.
