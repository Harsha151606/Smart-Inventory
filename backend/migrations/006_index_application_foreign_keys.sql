-- Cover foreign keys used by joins and referential actions.
CREATE INDEX IF NOT EXISTS idx_deliveries_item_id ON public.deliveries(item_id);
CREATE INDEX IF NOT EXISTS idx_deliveries_vehicle_id ON public.deliveries(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_transaction_logs_user_id ON public.transaction_logs(user_id);
