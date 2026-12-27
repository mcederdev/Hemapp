-- Apple Watch: kopplade klockor och engångskoder för att koppla en klocka.
-- Bara nya tabeller. Inget befintligt ändras.

-- En kopplad klocka. Bara en hash av klockans token sparas; själva token finns bara i klockans Keychain.
create table if not exists public.watch_devices (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null default 'Apple Watch',
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
alter table public.watch_devices enable row level security;
create policy "egna klockor" on public.watch_devices for select
  using (member_id in (select id from members where user_id = auth.uid()));
create policy "egna klockor tas bort" on public.watch_devices for delete
  using (member_id in (select id from members where user_id = auth.uid()));
-- Hashen visas inte ens för ägaren. Nya klockor läggs bara in av servern (min-tur).
revoke all on public.watch_devices from anon, authenticated;
grant select (id, member_id, household_id, name, created_at, last_seen_at), delete on public.watch_devices to authenticated;

-- Sexsiffrig kod som gäller 5 minuter och en gång. Bara servern läser och skriver (ingen regel = ingen åtkomst från appen).
create table if not exists public.watch_pair_codes (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  code_hash text not null,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.watch_pair_codes enable row level security;
revoke all on public.watch_pair_codes from anon, authenticated;
