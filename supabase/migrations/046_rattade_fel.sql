-- Rättade fel 75, 78 och 79 (genomgången 22 december 2026).

-- 79: en återkommande räkning kan sluta från en viss månad, så att äldre månader inte ändras.
-- ended_month = första dagen i den första månaden räkningen INTE längre gäller.
alter table public.bills add column if not exists ended_month date;
-- Inkomsterna som gällde när månaden reglerades: { medlems-id: kronor per månad }
alter table public.settlements add column if not exists incomes jsonb;

-- 75: en gäst kunde läsa hela hushållsraden (med inbjudningskoden) och medlemmarnas inkomst och telefon.
-- Gästsidan hämtar i stället bara det den visar.
create or replace function public.guest_family() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'household', (select json_build_object('id', h.id, 'name', h.name) from households h where h.id = g.household_id),
    'members', (select coalesce(json_agg(json_build_object('id', m.id, 'household_id', m.household_id, 'name', m.name, 'role', m.role,
      'color', m.color, 'avatar_url', m.avatar_url, 'created_at', m.created_at) order by m.created_at), '[]'::json) from members m where m.household_id = g.household_id))
  from guests g where g.user_id = auth.uid()
$$;
revoke execute on function public.guest_family() from public, anon;
grant execute on function public.guest_family() to authenticated;

drop policy if exists "gäst ser hushållet" on public.households;
drop policy if exists "gäst ser medlemmar" on public.members;

-- En gäst kan inte gå med som förälder med familjens kod
create or replace function public.join_household(code text, my_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  if auth.uid() is null then raise exception 'Inte inloggad'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then
    raise exception 'Du tillhör redan ett hushåll';
  end if;
  if exists (select 1 from guests where user_id = auth.uid()) then
    raise exception 'Du är gäst hos en familj. Be dem ta bort dig som gäst först.';
  end if;
  if length(trim(code)) < 6 then raise exception 'Fel kod'; end if;
  select id into hid from households where invite_code = upper(trim(code));
  if hid is null then raise exception 'Fel kod'; end if;
  insert into members (household_id, user_id, name, role, color)
    values (hid, auth.uid(), my_name, 'parent', '#e0567a');
  return hid;
end $$;

-- Regeln för schemats avvikelser gällde alla som ser schemat, alltså även gäster. De ska bara kunna läsa.
create policy "gäster ändrar inte schemat (ny)" on public.custody_exceptions as restrictive for insert to authenticated
  with check (exists (select 1 from public.my_household_ids()));
create policy "gäster ändrar inte schemat (ändra)" on public.custody_exceptions as restrictive for update to authenticated
  using (exists (select 1 from public.my_household_ids()));
create policy "gäster ändrar inte schemat (ta bort)" on public.custody_exceptions as restrictive for delete to authenticated
  using (exists (select 1 from public.my_household_ids()));
