-- Övertid & OB för kollegor: egna tabeller i Hemappens databas, utan koppling till familjens tabeller.
-- Bara edge-funktionen "kollega" (service role) läser och skriver. Inga personuppgifter: turregister och tågens tider.
create table if not exists public.kollega_registers (
  month text primary key,          -- 'YYYY-MM'
  station text,
  tours jsonb not null,
  uploaded_at timestamptz not null default now()
);
create table if not exists public.kollega_train_times (
  train text not null,
  dep_day date not null,
  arr_day date,
  adv_dep text not null, adv_arr text not null, -- turens tider 'HH:MM' (samma tåg kan köras av flera turer, var sin sträcka)
  act_dep timestamptz, act_arr timestamptz,
  tv_adv_arr timestamptz,
  canceled boolean not null default false,
  reason text,
  fetched_at timestamptz not null default now(),
  primary key (train, dep_day, adv_dep, adv_arr)
);
alter table public.kollega_registers enable row level security;
alter table public.kollega_train_times enable row level security;
revoke all on public.kollega_registers, public.kollega_train_times from anon, authenticated;

create or replace function public.call_kollega() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform net.http_post(
    url := replace((select value from app_secrets where name = 'function_url'), 'send-reminders', 'kollega'),
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select value from app_secrets where name = 'cron_secret')),
    body := '{"action":"fetch"}'::jsonb);
end $$;
revoke execute on function public.call_kollega() from public, anon, authenticated;
select cron.schedule('kollega-train-times', '12,42 * * * *', 'select public.call_kollega()');
