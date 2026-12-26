-- Minuter av en övertid som låg i kvartstid. Kvartstiden är redan betald med ¼,
-- så de minuterna ger övertid för ¾ (lönespec 8 mars 2026: 70 min = 0,88 h).
alter table public.overtime add column if not exists kvarts_min integer not null default 0 check (kvarts_min >= 0);
