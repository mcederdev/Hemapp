-- 84–106: bara nya kolumner och en ny tabell. Inget tas bort och äldre versioner av appen påverkas inte.

-- Fast vecka för lämna och hämta (punkt 93): { barnets id: { "lamna": { "1": person-id, … "5": … }, "hamta": { … } } }, 1 = måndag
alter table public.households add column if not exists pickup_pattern jsonb not null default '{}'::jsonb;

-- Notiser per person (punkt 95): { "morning": 7, "off": ["vab", …] }. Tomt = som hushållets inställning.
alter table public.members add column if not exists push_prefs jsonb not null default '{}'::jsonb;
alter table public.members add column if not exists last_morning_push date;

-- Infobank om barnet: storlekar, allergier, viktiga nummer. Delade rader syns för barnets andra hem.
create table if not exists public.child_info (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  child_id uuid not null references public.members(id) on delete cascade,
  kind text not null default 'other' check (kind in ('health', 'size', 'school', 'contact', 'other')),
  title text not null,
  value text not null default '',
  shared boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists child_info_child_idx on public.child_info (child_id);
create index if not exists child_info_household_idx on public.child_info (household_id);
alter table public.child_info enable row level security;
create policy "barnets uppgifter" on public.child_info for all to authenticated
  using (household_id in (select my_household_ids()) or (shared and child_id in (select my_shared_child_ids())))
  with check (household_id in (select my_household_ids()) or (shared and child_id in (select my_shared_child_ids())));
grant select, insert, update, delete on public.child_info to authenticated;
alter publication supabase_realtime add table public.child_info;

-- Säkerhetskopior varje vecka (punkt 102). Privat: inga regler betyder att bara servern kommer åt filerna.
insert into storage.buckets (id, name, public) values ('backups', 'backups', false) on conflict (id) do nothing;
