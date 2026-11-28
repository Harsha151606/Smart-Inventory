-- Supabase Auth manages credentials for newly created users.
-- Keep existing Argon2id hashes intact, but allow NULL for accounts created after cutover.
ALTER TABLE public.users
  ALTER COLUMN password_hash DROP NOT NULL;
