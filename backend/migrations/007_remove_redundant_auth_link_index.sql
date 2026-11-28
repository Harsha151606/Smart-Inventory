-- The UNIQUE constraint on users.supabase_user_id already provides the required index.
DROP INDEX IF EXISTS public.idx_users_supabase_user_id;
