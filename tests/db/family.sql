-- En påhittad familj med minst en rad i varje tabell. Id:n: 1… hushåll, 2… personer osv.
insert into households (id, name) values ('10000000-0000-0000-0000-000000000001', 'Familjen Ek'), ('10000000-0000-0000-0000-000000000002', 'Kims hem');
insert into members (id, household_id, user_id, name, role) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Erik', 'parent'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', null, 'Elsa', 'child'),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', null, 'Nils', 'child'),
  ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000b1', 'Kim', 'parent');
insert into guests (household_id, user_id, name) values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c1', 'Mormor');
insert into household_links (id, a, b) values ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002');
insert into shared_children (link_id, child_id) values ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002');
insert into shopping_lists (id, household_id, name) values ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Kalas');
insert into shopping_items (household_id, list_id, name, done) values ('10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', 'Mjölk "3%" $kopia$ '' ; --', true);
insert into item_catalog (household_id, name, times_added) values ('10000000-0000-0000-0000-000000000001', 'Kaffe', 3);
insert into barcodes (household_id, code, name) values ('10000000-0000-0000-0000-000000000001', '7310000000000', 'Kaffe');
insert into chore_plans (id, household_id, title) values ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Dammsuga');
insert into chores (household_id, title, plan_id) values ('10000000-0000-0000-0000-000000000001', 'Dammsuga', '50000000-0000-0000-0000-000000000001');
insert into chore_templates (household_id, title) values ('10000000-0000-0000-0000-000000000001', 'Vattna');
insert into routines (id, household_id, member_id, title) values ('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'Borsta tänderna');
insert into routine_checks (household_id, routine_id, day) values ('10000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', '2026-12-01');
insert into events (household_id, member_id, title, starts_at, rrule, exdates) values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'Fotboll', '2026-12-01T16:00:00Z', 'FREQ=WEEKLY', '{2026-12-08T16:00:00Z}');
insert into dishes (household_id, name) values ('10000000-0000-0000-0000-000000000001', 'Pannkakor');
insert into dish_items (household_id, dish, items) values ('10000000-0000-0000-0000-000000000001', 'Pannkakor', '{Ägg,Mjölk}');
insert into meal_plan (household_id, day, dish) values ('10000000-0000-0000-0000-000000000001', '2026-12-24', 'Pannkakor');
insert into bills (id, household_id, name, amount) values ('70000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Film', 99.5);
insert into settlements (household_id, month, amount) values ('10000000-0000-0000-0000-000000000001', '2026-11-01', 1200);
insert into subscriptions (household_id, name, amount, bill_id) values ('10000000-0000-0000-0000-000000000001', 'Film', 99.5, '70000000-0000-0000-0000-000000000001');
insert into grocery_spend (household_id, amount) values ('10000000-0000-0000-0000-000000000001', 512.35);
insert into overtime_settings (member_id, household_id) values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001');
insert into tour_registers (member_id, household_id, month, station, tours) values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '2026-12', 'M1L', '[{"name":"M1L524","dag":1,"days":[16],"segments":[{"type":"tag","s":368,"e":534,"train":"524"}]}]');
insert into work_duties (member_id, household_id, day, start_time, tour, kind, segments) values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '2026-12-16', '06:08', 'M1L524', 'tur', '[{"type":"arbete","s":368,"e":534}]');
insert into overtime (household_id, member_id, day, starts_at, ends_at) values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '2026-12-01', '2026-12-01T16:00:00Z', '2026-12-01T18:00:00Z');
insert into vab_days (household_id, child_id, day) values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', '2026-12-02');
insert into reminders (household_id, title, due_date) values ('10000000-0000-0000-0000-000000000001', 'Byt batteri', '2027-01-01');
insert into birthdays (household_id, name, day) values ('10000000-0000-0000-0000-000000000001', 'Mormor', '1950-02-03');
insert into notes (household_id, text) values ('10000000-0000-0000-0000-000000000001', 'Hej 👋');
insert into messages (household_id, link_id, author, text) values ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Hej Kim');
insert into custody (id, household_id, child_id, anchor, link_id) values ('80000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', '2026-12-06', '30000000-0000-0000-0000-000000000001');
insert into custody_exceptions (custody_id, from_date, to_date, with_anchor) values ('80000000-0000-0000-0000-000000000001', '2026-12-24', '2026-12-26', true);
insert into packing_items (household_id, child_id, title) values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'Pyjamas');
insert into medicines (id, household_id, member_id, name, times) values ('90000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'Allergimedicin', '[{"time":"08:00","amount":5}]');
insert into medicine_takes (household_id, medicine_id, day, at_time) values ('10000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001', '2026-12-01', '08:00');
insert into pickups (household_id, child_id, day, kind) values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', '2026-12-01', 'lamna');
insert into moods (household_id, member_id, day, mood) values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', '2026-12-01', 5);
insert into pantry_items (household_id, name) values ('10000000-0000-0000-0000-000000000001', 'Ris');
insert into cars (id, household_id, link_id) values ('a0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001');
insert into car_costs (car_id, day, amount) values ('a0000000-0000-0000-0000-000000000001', '2026-12-01', 499.9);
insert into car_settlements (car_id, day, amount) values ('a0000000-0000-0000-0000-000000000001', '2026-12-02', 250);
insert into child_info (household_id, child_id, kind, title, value, shared) values
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'size', 'Skostorlek', '34', true),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'other', 'Bara hos oss', 'ja', false),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', 'size', 'Skostorlek Nils', '28', true);
