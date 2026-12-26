-- Turregister från SJ och verkliga tågtider från Trafikverket, för att räkna övertid av försenade tåg.
-- Bara nya tabeller och ett nytt schemalagt anrop. Inget befintligt ändras.

-- Månadens turregister per person: { month, station, tours: [{ name, dag, days, segments }] } (se src/lib/turregister.js)
create table if not exists public.tour_registers (
  member_id uuid not null references public.members(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  station text,
  tours jsonb not null default '[]'::jsonb,
  dismissed text[] not null default '{}',   -- övertidsförslag man har sagt nej till
  uploaded_at timestamptz not null default now(),
  primary key (member_id, month)
);
alter table public.tour_registers enable row level security;
create policy "eget turregister" on public.tour_registers for all
  using (member_id in (select id from members where user_id = auth.uid()))
  with check (member_id in (select id from members where user_id = auth.uid()));
grant select, insert, update, delete on public.tour_registers to authenticated;

-- Verkliga tider för tågen i mina turer. Fylls av servern (train-times), appen läser.
create table if not exists public.train_times (
  member_id uuid not null references public.members(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  train text not null,
  dep_day date not null,           -- dagen tåget går enligt turen
  adv_dep text, adv_arr text,      -- planerat 'HH:MM' enligt turen
  arr_day date,
  act_dep timestamptz, act_arr timestamptz,   -- verklig avgång och ankomst (null tills tåget har gått/kommit)
  tv_adv_arr timestamptz,          -- Trafikverkets annonserade ankomst
  canceled boolean not null default false,
  fetched_at timestamptz not null default now(),
  primary key (member_id, train, dep_day)
);
alter table public.train_times enable row level security;
create policy "egna tågtider" on public.train_times for select
  using (member_id in (select id from members where user_id = auth.uid()));
grant select on public.train_times to authenticated;
alter publication supabase_realtime add table public.train_times;

-- Schemalagt anrop var 30:e minut. Samma hemliga nyckel som påminnelserna; adressen byts från send-reminders till train-times.
create or replace function public.call_train_times() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform net.http_post(
    url := replace((select value from app_secrets where name = 'function_url'), 'send-reminders', 'train-times'),
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select value from app_secrets where name = 'cron_secret')),
    body := '{}'::jsonb);
end $$;
revoke execute on function public.call_train_times() from public, anon, authenticated;
select cron.schedule('train-times', '7,37 * * * *', 'select public.call_train_times()');
