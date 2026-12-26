-- Orsak till förseningen (Trafikverkets Deviation, bara SJ:s tåg). Ny kolumn, inget annat ändras.
alter table public.train_times add column if not exists reason text;
