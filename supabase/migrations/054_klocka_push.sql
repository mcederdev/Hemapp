-- Apple Watch del 3: push från servern när tåget närmar sig ett uppehåll, byter spår eller blir mer försenat.
-- Bara nya kolumner på watch_devices och ett schemalagt anrop. Inget befintligt ändras.
-- Kolumnerna syns inte för webben (watch_devices har bara uppräknade kolumner för authenticated, se 053).
alter table public.watch_devices
  add column if not exists push_token text,          -- klockans push-adress från Apple
  add column if not exists push_env text,            -- 'sandbox' (byggd från Xcode) eller 'production'
  add column if not exists push_ok_at timestamptz,   -- senast Apple tog emot en notis till klockan
  add column if not exists follow_train text,        -- tåget klockan följer manuellt
  add column if not exists follow_until timestamptz, -- följs högst 12 timmar
  add column if not exists push_state jsonb not null default '{}'::jsonb; -- skickade notiser och senaste spår/försening per tåg

-- Varje minut, men bara om någon klocka har push påslaget
create or replace function public.call_min_tur_push() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not exists (select 1 from watch_devices where push_token is not null) then return; end if;
  perform net.http_post(
    url := replace((select value from app_secrets where name = 'function_url'), 'send-reminders', 'min-tur'),
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select value from app_secrets where name = 'cron_secret')),
    body := '{"action":"push_tick"}'::jsonb);
end $$;
revoke execute on function public.call_min_tur_push() from public, anon, authenticated;
select cron.schedule('min-tur-push', '* * * * *', 'select public.call_min_tur_push()');
