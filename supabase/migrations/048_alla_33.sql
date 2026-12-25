-- Lönebeskedet (punkt 132): vad som betalats ut per månad, { "2026-11": { "ob": 1234.5, "ot": 0 } }
alter table public.overtime_settings add column if not exists paid jsonb not null default '{}'::jsonb;

-- Bilens fördelning över tid (punkt 110): [{ "from": "2026-12-25", "share": 70 }]. Tom = owner_share gäller alltid.
alter table public.cars add column if not exists share_history jsonb not null default '[]'::jsonb;

-- Abonnemang i räkningsfördelningen (punkt 131): kopplingen till räkningen som fördelas
alter table public.subscriptions add column if not exists bill_id uuid references public.bills(id) on delete set null;

-- Triggerfunktion som ingen ska kunna anropa själv (punkt 138). Triggern fungerar som förut.
revoke execute on function public.count_bought() from public, anon, authenticated;
