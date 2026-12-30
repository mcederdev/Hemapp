-- Planerade tjänster ur SJ:s IVU, en rad per tjänst och dag, för statistiken över betald arbetstid.
-- Bara en ny tabell. Inget befintligt ändras.
-- segments = [{ type, s, e }] i minuter efter dagens midnatt (över 1440 = nästa dag),
-- type: arbete, betald_rast, kvartstid (betald med ¼), obetalt, disp. Se src/lib/ivuDuties.js.
create table if not exists public.work_duties (
  member_id uuid not null references public.members(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  day date not null,
  start_time text not null check (start_time ~ '^\d\d:\d\d$'),
  tour text not null,
  kind text not null default 'tur' check (kind in ('tur', 'annan', 'franvaro')),
  segments jsonb not null default '[]'::jsonb,
  source text not null default 'ivu',
  updated_at timestamptz not null default now(),
  primary key (member_id, day, start_time)
);
alter table public.work_duties enable row level security;
create policy "egna tjänster" on public.work_duties for all
  using (member_id in (select id from members where user_id = auth.uid()))
  with check (member_id in (select id from members where user_id = auth.uid()));
grant select, insert, update, delete on public.work_duties to authenticated;
