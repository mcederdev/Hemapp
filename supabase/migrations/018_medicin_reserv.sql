-- Hur många oöppnade flaskor/askar som finns hemma. Ändringen gjordes direkt i databasen 2026-11 och saknades här.
alter table medicines add column if not exists spare int not null default 0;
