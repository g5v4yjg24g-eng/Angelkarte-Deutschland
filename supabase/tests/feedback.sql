\pset tuples_only on
\pset format unaligned
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1'),('00000000-0000-0000-0000-0000000000a2'),('00000000-0000-0000-0000-0000000000b1'),('00000000-0000-0000-0000-0000000000c1');
insert into public.profiles(id, username, display_name) values
  ('00000000-0000-0000-0000-0000000000a1','anna','Anna'),
  ('00000000-0000-0000-0000-0000000000a2','ali','Ali'),
  ('00000000-0000-0000-0000-0000000000b1','bert','Bert'),
  ('00000000-0000-0000-0000-0000000000c1','carl','Carl');
-- A1 und A2 sind Moderatoren; nur A1 hat ein Gerät
insert into public.moderators(user_id) values ('00000000-0000-0000-0000-0000000000a1'),('00000000-0000-0000-0000-0000000000a2');
insert into public.push_devices(user_id, token) values ('00000000-0000-0000-0000-0000000000a1', repeat('a', 64));
create function public.t(q text) returns text language plpgsql as $$ declare r text; begin execute q into r; return coalesce(r,'∅'); exception when others then return 'FEHLER: '||sqlerrm; end $$;
grant execute on function public.t(text) to authenticated;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \g /dev/null
-- gültiger Bogen
select 'Abschicken', t($q$ select (public.submit_feedback('idea', 4, '{"map":5,"weather":3}', '  Mehr Karten bitte  ', true, '1.2.3', 'ios-app') is not null)::text $q$);
-- Ungültiges wird abgelehnt
select 'Art falsch', t($q$ select public.submit_feedback('spam', 4, '{}', 'x', false, null, 'web')::text $q$);
select 'Sterne falsch', t($q$ select public.submit_feedback('bug', 7, '{}', 'x', false, null, 'web')::text $q$);
select 'Bereich unbekannt', t($q$ select public.submit_feedback('bug', 3, '{"karte":5}', 'x', false, null, 'web')::text $q$);
select 'Bereich ohne Zahl', t($q$ select public.submit_feedback('bug', 3, '{"map":"5"}', 'x', false, null, 'web')::text $q$);
select 'Bereich 6', t($q$ select public.submit_feedback('bug', 3, '{"map":6}', 'x', false, null, 'web')::text $q$);
select 'Gerät falsch', t($q$ select public.submit_feedback('bug', 3, '{}', 'x', false, null, 'android')::text $q$);
select 'Leer', t($q$ select public.submit_feedback('other', null, '{}', '   ', false, null, 'web')::text $q$);
select 'Zu lang', t($q$ select public.submit_feedback('other', null, '{}', repeat('a', 2001), false, null, 'web')::text $q$);
select 'Nur Sterne', t($q$ select (public.submit_feedback('praise', 5, '{}', '', false, null, 'web') is not null)::text $q$);
-- nicht lesbar, nicht schreibbar
select 'Direkt lesen', t($q$ select count(*)::text from public.feedback $q$);
select 'Direkt schreiben', t($q$ insert into public.feedback(user_id, kind, rating, platform) values ('00000000-0000-0000-0000-0000000000b1','bug',3,'web') returning id::text $q$);
-- Grenze 5 je Tag
select 'Dritter', t($q$ select (public.submit_feedback('bug', 3, '{}', 'drei', false, null, 'web') is not null)::text $q$);
select 'Vierter', t($q$ select (public.submit_feedback('bug', 3, '{}', 'vier', false, null, 'web') is not null)::text $q$);
select 'Fünfter', t($q$ select (public.submit_feedback('bug', 3, '{}', 'fünf', false, null, 'web') is not null)::text $q$);
select 'Sechster', t($q$ select (public.submit_feedback('bug', 3, '{}', 'sechs', false, null, 'web') is not null)::text $q$);
reset role;

-- Gespeichertes
select 'Gespeichert', count(*), string_agg(distinct platform, ','), min(char_length(message)) from public.feedback;
select 'Text gekürzt', message, app_version, wants_reply, areas::text from public.feedback where kind = 'idea';
-- Mitteilungen: nur Moderator mit Gerät, nur Art, höchstens eine je 10 Minuten
select 'Mitteilungen', count(*), string_agg(distinct kind || ':' || excerpt, ','), bool_and(actor = user_id), bool_and(user_id = '00000000-0000-0000-0000-0000000000a1')
  from public.push_outbox where kind = 'feedback_new';

-- Gesperrte schicken nichts
insert into public.bans(user_id, until, reason) values ('00000000-0000-0000-0000-0000000000c1', null, 'test') on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c1',false) \g /dev/null
select 'Gesperrt', t($q$ select public.submit_feedback('bug', 3, '{}', 'x', false, null, 'web')::text $q$);
reset role;

-- Moderatoren
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false) \g /dev/null
select 'Offen gezählt', t($q$ select public.mod_feedback_open_count()::text $q$);
select 'Liste offen', t($q$ select count(*)::text from public.mod_feedback_list('open') $q$);
select 'Liste mit Namen', t($q$ select concat_ws(' ', user_name, user_username, kind, rating, platform) from public.mod_feedback_list('open') where kind = 'idea' $q$);
select 'Falscher Filter', t($q$ select count(*)::text from public.mod_feedback_list('x') $q$);
select 'In Bearbeitung', t($q$ select public.mod_feedback_set_status((select id from public.mod_feedback_list('open') where kind = 'idea'), 'in_progress', ' erst prüfen ')::text $q$);
select 'Stand', t($q$ select concat_ws(' ', status, note, handled_by_name) from public.mod_feedback_list('all') where kind = 'idea' $q$);
select 'Offen danach', t($q$ select public.mod_feedback_open_count()::text $q$);
select 'Erledigt', t($q$ select public.mod_feedback_set_status((select id from public.mod_feedback_list('in_progress') limit 1), 'done')::text $q$);
select 'Notiz bleibt', t($q$ select note from public.mod_feedback_list('done') $q$);
select 'Wieder offen', t($q$ select public.mod_feedback_set_status((select id from public.mod_feedback_list('done') limit 1), 'open')::text $q$);
select 'Wieder offen: Bearbeiter leer', t($q$ select coalesce(handled_by_name, '∅') || ' ' || coalesce(handled_at::text, '∅') from public.mod_feedback_list('open') where kind = 'idea' $q$);
select 'Falscher Stand', t($q$ select public.mod_feedback_set_status((select id from public.mod_feedback_list('open') limit 1), 'weg')::text $q$);
select 'Unbekannt', t($q$ select public.mod_feedback_set_status('00000000-0000-0000-0000-000000000000', 'done')::text $q$);
-- normale Konten und Gäste
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \g /dev/null
select 'Normal: Liste', t($q$ select count(*)::text from public.mod_feedback_list('all') $q$);
select 'Normal: Stand setzen', t($q$ select public.mod_feedback_set_status('00000000-0000-0000-0000-000000000000', 'done')::text $q$);
select 'Normal: Zahl', t($q$ select public.mod_feedback_open_count()::text $q$);
reset role;
set role anon;
select 'Gast: abschicken', t($q$ select public.submit_feedback('bug', 3, '{}', 'x', false, null, 'web')::text $q$);
reset role;
-- Konto löschen entfernt die Bögen
delete from auth.users where id = '00000000-0000-0000-0000-0000000000b1';
select 'Nach Kontolöschung', count(*) from public.feedback;

-- ---------------------------------------------------------------------------------------------------------
-- Antworten (Variante A): zwei neue Konten, eins mit Gerät
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000d1'),('00000000-0000-0000-0000-0000000000d2');
insert into public.profiles(id, username, display_name) values
  ('00000000-0000-0000-0000-0000000000d1','dora','Dora'),('00000000-0000-0000-0000-0000000000d2','dirk','Dirk');
insert into public.push_devices(user_id, token) values ('00000000-0000-0000-0000-0000000000d1', repeat('d', 64));
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false) \g /dev/null
select 'D1 mit Wunsch', t($q$ select (public.submit_feedback('idea', 5, '{}', 'Bitte Dunkelmodus', true, '1', 'web') is not null)::text $q$);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false) \g /dev/null
select 'D2 ohne Wunsch', t($q$ select (public.submit_feedback('praise', 5, '{}', 'Super', false, '1', 'web') is not null)::text $q$);
reset role;
delete from public.push_outbox where kind = 'feedback_new';

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false) \g /dev/null
select 'Antwort ohne Wunsch', t($q$ select public.mod_feedback_reply((select id from public.mod_feedback_list('all') where user_username = 'dirk'), 'Danke')::text $q$);
select 'Antwort leer', t($q$ select public.mod_feedback_reply((select id from public.mod_feedback_list('all') where user_username = 'dora'), '   ')::text $q$);
select 'Antwort zu lang', t($q$ select public.mod_feedback_reply((select id from public.mod_feedback_list('all') where user_username = 'dora'), repeat('a', 501))::text $q$);
select 'Antwort unbekannt', t($q$ select public.mod_feedback_reply('00000000-0000-0000-0000-000000000000', 'Hallo')::text $q$);
select 'Antwort', t($q$ select public.mod_feedback_reply((select id from public.mod_feedback_list('all') where user_username = 'dora'), '  Kommt in einer der nächsten Versionen.  ')::text $q$);
select 'Zweite Antwort', t($q$ select public.mod_feedback_reply((select id from public.mod_feedback_list('all') where user_username = 'dora'), 'Nochmal')::text $q$);
select 'Liste mit Antwort', t($q$ select concat_ws(' | ', status, reply, replied_by_name, handled_by_name) from public.mod_feedback_list('all') where user_username = 'dora' $q$);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \g /dev/null
select 'Normal: antworten', t($q$ select public.mod_feedback_reply('00000000-0000-0000-0000-000000000000', 'Hallo')::text $q$);
reset role;
-- Mitteilung: Eintrag und Push ohne Antworttext, Auslöser ist die Person selbst
select 'Eintrag', count(*), string_agg(distinct kind, ','), bool_and(actor = user_id), bool_and(excerpt is null) from public.notifications where kind = 'feedback_reply';
select 'Push', count(*), bool_and(user_id = '00000000-0000-0000-0000-0000000000d1'), bool_and(excerpt is null) from public.push_outbox where kind = 'feedback_reply';

-- Eigene Bögen: mit Antwort, ohne Notiz/Stand der anderen
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false) \g /dev/null
select 'Meine Bögen', t($q$ select concat_ws(' | ', kind, message, wants_reply, reply) from public.my_feedback() $q$);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false) \g /dev/null
select 'Meine Bögen D2', t($q$ select concat_ws(' | ', kind, message, coalesce(reply, '∅')) from public.my_feedback() $q$);
reset role;
set role anon;
select 'Gast: eigene Bögen', t($q$ select count(*)::text from public.my_feedback() $q$);
reset role;
