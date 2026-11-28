-- Link legacy application users to verified Supabase Auth identities.
-- Nullable during the migration so no existing account is locked out.
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS supabase_user_id UUID UNIQUE
    REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS auth_linked_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_users_supabase_user_id
  ON public.users(supabase_user_id)
  WHERE supabase_user_id IS NOT NULL;
