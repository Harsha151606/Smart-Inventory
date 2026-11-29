-- Migration: 002_add_vehicles_and_deliveries
-- Fleet schema only. Production migrations must never insert demo vehicle/delivery rows.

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

CREATE INDEX IF NOT EXISTS idx_vehicles_status_created
  ON public.vehicles (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_deliveries_status_vehicle
  ON public.deliveries (status, vehicle_id);

CREATE INDEX IF NOT EXISTS idx_deliveries_item_id ON public.deliveries(item_id);
CREATE INDEX IF NOT EXISTS idx_deliveries_vehicle_id ON public.deliveries(vehicle_id);
