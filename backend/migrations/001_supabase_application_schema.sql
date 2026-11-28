-- Fresh application schema for Smart Inventory on Supabase Postgres.
-- No demo data is inserted. Import production rows separately after a verified backup.

CREATE TABLE IF NOT EXISTS public.users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff')),
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.refresh_tokens (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.categories (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  color VARCHAR(7) NOT NULL DEFAULT '#0ea5e9',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.items (
  id SERIAL PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  category_id INTEGER REFERENCES public.categories(id) ON DELETE SET NULL,
  quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  threshold INTEGER NOT NULL DEFAULT 5 CHECK (threshold >= 0),
  unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  unit VARCHAR(32) NOT NULL DEFAULT 'pcs',
  description TEXT NOT NULL DEFAULT '',
  sku VARCHAR(64) NOT NULL DEFAULT '',
  qr_data TEXT NOT NULL DEFAULT '',
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.transaction_logs (
  id SERIAL PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  user_id INTEGER REFERENCES public.users(id) ON DELETE SET NULL,
  action_type VARCHAR(32) NOT NULL,
  quantity_change INTEGER NOT NULL DEFAULT 0,
  previous_quantity INTEGER NOT NULL DEFAULT 0,
  new_quantity INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  prev_hash CHAR(64) NOT NULL,
  record_hash CHAR(64) NOT NULL,
  timestamp_iso TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.alert_logs (
  id SERIAL PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  alert_type VARCHAR(32) NOT NULL,
  message TEXT NOT NULL,
  sent_via VARCHAR(32) NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.vehicles (
  id SERIAL PRIMARY KEY,
  plate_number VARCHAR(32) NOT NULL UNIQUE,
  model VARCHAR(120) NOT NULL,
  cargo_type VARCHAR(80) NOT NULL,
  capacity_cubic_m NUMERIC(10, 3) NOT NULL CHECK (capacity_cubic_m > 0),
  current_load_pct INTEGER NOT NULL DEFAULT 0 CHECK (current_load_pct >= 0 AND current_load_pct <= 100),
  status VARCHAR(24) NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'assigned', 'service_needed')),
  last_service_date TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.deliveries (
  id SERIAL PRIMARY KEY,
  tracking_code VARCHAR(64) NOT NULL UNIQUE,
  vehicle_id INTEGER NOT NULL REFERENCES public.vehicles(id) ON DELETE RESTRICT,
  item_id INTEGER NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  origin VARCHAR(160) NOT NULL,
  destination VARCHAR(160) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_transit', 'delivered', 'delayed')),
  eta TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION public.prevent_audit_tampering()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Audit ledger records are append-only and immutable';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_transaction_logs_immutable ON public.transaction_logs;
CREATE TRIGGER trg_transaction_logs_immutable
  BEFORE UPDATE OR DELETE ON public.transaction_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_tampering();

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON public.refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_items_category ON public.items(category_id) WHERE is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS idx_items_active ON public.items(is_deleted, name);
CREATE INDEX IF NOT EXISTS idx_txns_item_created ON public.transaction_logs(item_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_item_created ON public.alert_logs(item_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_vehicles_status_created ON public.vehicles(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_deliveries_status_vehicle ON public.deliveries(status, vehicle_id);

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaction_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alert_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deliveries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.users, public.refresh_tokens, public.categories, public.items,
  public.transaction_logs, public.alert_logs, public.vehicles, public.deliveries
FROM anon, authenticated;
