# Supabase migration (Cloudflare Workers branch)

## Current state

- Supabase project: `smart-inventory` (Mumbai region).
- Application schema is created without demo/seed rows.
- `users.supabase_user_id` is nullable and unique so existing accounts can be linked gradually.
- Existing Argon2id hashes remain in `users.password_hash` during the migration; the new Supabase Auth flow must not attempt to interpret them.
- Legacy `refresh_tokens` are deliberately not imported. Users must sign in again after cutover.
- The Vercel frontend URL remains `https://smart-inventory-harsha-6f44.vercel.app`.

## Safe data migration

1. Take a provider-side backup/snapshot of the current PostgreSQL database.
2. Apply `001_supabase_application_schema.sql` and `003_supabase_auth_linking.sql` to the destination if they have not already been applied. The Supabase project created for this migration already has both migrations applied.
3. Obtain the source database URL from the current backend provider and the Supabase PostgreSQL connection URL from Supabase Dashboard -> Project Settings -> Database. Prefer the Supavisor session pooler URL if your network does not support direct IPv6 connections.
4. Run the import script from this directory:

   ```bash
   export SOURCE_DATABASE_URL='postgresql://...'
   export SUPABASE_DATABASE_URL='postgresql://...'
   bash scripts/import-existing-data.sh
   ```

   Do not commit either URL or paste it into chat. The script refuses to import unless the destination application tables are empty. It copies application rows and sequence values, but intentionally omits legacy refresh-token sessions.
5. Verify counts for all seven application tables, foreign keys, sequence values, and the transaction audit hash chain. Keep the source database unchanged until the new deployment has passed acceptance testing.

## Existing account migration

- Never copy plaintext passwords or create passwords on behalf of users.
- Keep the old password hashes only for a rollback/forensics window; Supabase Auth owns all new credentials.
- Existing accounts are linked only after a successful Supabase email verification for the same normalized email address. Role and display name are loaded from the existing `public.users` row, never trusted from user-editable Auth metadata.
- Keep `supabase_user_id` nullable during rollout. A failed claim must not change the legacy account.
- Disable legacy login only after all active users have migrated and the new login, refresh, logout, role checks, CSRF protections, and data access have passed end-to-end tests.

## Important

This is a staged migration scaffold, not a production cutover. Do not change the Vercel frontend's API target or the production backend secrets until the Worker has been built, tested, and deployed with a working Hyperdrive binding and Supabase Auth configuration.
