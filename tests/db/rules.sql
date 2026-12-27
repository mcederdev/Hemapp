-- Kim (det andra hemmet) ska se och kunna ändra det som är delat om Elsa, men inget annat
set role authenticated;
select set_config('request.uid', '00000000-0000-0000-0000-0000000000b1', false);
do $$ begin
  if (select string_agg(title, ',') from child_info) is distinct from 'Skostorlek' then raise exception 'Kim ser fel rader: %', (select string_agg(title, ',') from child_info); end if;
  update child_info set value = '35';
  if (select count(*) from child_info where value = '35') <> 1 then raise exception 'Kim kan inte ändra delad uppgift'; end if;
  begin
    update child_info set shared = false;
    raise exception 'Kim kunde ta bort delningen';
  exception when insufficient_privilege then null; end;
  begin
    insert into child_info (household_id, child_id, title) values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', 'x');
    raise exception 'Kim kunde skriva om Nils';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.uid', '00000000-0000-0000-0000-0000000000a1', false);
do $$ begin
  if (select count(*) from child_info) <> 3 then raise exception 'Erik ser inte sina rader'; end if;
end $$;
-- Gästen och den som inte är inloggad ser inget
select set_config('request.uid', '00000000-0000-0000-0000-0000000000c1', false);
do $$ begin if exists (select 1 from child_info) then raise exception 'Gästen ser barnets uppgifter'; end if; end $$;
select set_config('request.uid', '', false);
do $$ begin if exists (select 1 from child_info) then raise exception 'Utloggad ser barnets uppgifter'; end if; end $$;

-- Klockan (053): kopplade klockor är bara mina. Hashen av klockans token syns inte ens för mig.
reset role;
insert into watch_devices (member_id, household_id, name, token_hash) values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Eriks klocka', 'hash-erik');
insert into watch_pair_codes (member_id, household_id, code_hash, expires_at) values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'kod', now() + interval '5 minutes');
set role authenticated;
select set_config('request.uid', '00000000-0000-0000-0000-0000000000a1', false);
do $$ begin
  if (select string_agg(name, ',') from (select id, name from watch_devices) x) is distinct from 'Eriks klocka' then raise exception 'Erik ser inte sin klocka'; end if;
  begin perform token_hash from watch_devices; raise exception 'Erik kan läsa hashen'; exception when insufficient_privilege then null; end;
  begin insert into watch_devices (member_id, household_id, token_hash) values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'egen'); raise exception 'Erik kunde lägga in en klocka själv'; exception when insufficient_privilege then null; end;
  begin perform 1 from watch_pair_codes; raise exception 'Erik kan läsa koderna'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.uid', '00000000-0000-0000-0000-0000000000b1', false);
do $$ begin
  if exists (select 1 from (select id from watch_devices) x) then raise exception 'Kim ser Eriks klocka'; end if;
  delete from watch_devices;
end $$;
select set_config('request.uid', '00000000-0000-0000-0000-0000000000a1', false);
do $$ begin
  if (select count(*) from (select id from watch_devices) x) <> 1 then raise exception 'Kim kunde ta bort Eriks klocka'; end if;
  delete from watch_devices;
  if exists (select 1 from (select id from watch_devices) x) then raise exception 'Erik kunde inte ta bort sin klocka'; end if;
end $$;
reset role;
