-- Turregister för överliggningar: { "M1L494": { "end1": "22:34", "start2": "08:14" } }
-- Privat per person, samma RLS som övriga övertidsinställningar.
alter table public.overtime_settings add column if not exists tours jsonb not null default '{}'::jsonb;
