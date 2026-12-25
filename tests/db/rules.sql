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
