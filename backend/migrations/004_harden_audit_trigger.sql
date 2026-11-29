-- Harden the audit trigger function against mutable role search_path settings.
ALTER FUNCTION public.prevent_audit_tampering()
  SET search_path = pg_catalog, public;
