\pset tuples_only on
\pset format unaligned
-- a1 Anna (Verfasserin), b1 Bert (folgt gegenseitig), c1 Carl (folgt nur einseitig), d1 Dora (blockiert Anna)
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1'),('00000000-0000-0000-0000-0000000000b1'),
  ('00000000-0000-0000-0000-0000000000c1'),('00000000-0000-0000-0000-0000000000d1');
insert into public.profiles(id, username, display_name) values
  ('00000000-0000-0000-0000-0000000000a1','anna','Anna'),
  ('00000000-0000-0000-0000-0000000000b1','bert','Bert'),
  ('00000000-0000-0000-0000-0000000000c1','carl','Carl'),
  ('00000000-0000-0000-0000-0000000000d1','dora','Dora');
insert into public.follows(follower, followee, status) values
  ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1','accepted'),
  ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1','accepted'),
  ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000c1','accepted'),
  ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000d1','accepted'),
  ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000a1','accepted');
insert into public.blocks(blocker, blocked) values ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000a1');
insert into public.push_devices(token, user_id) values (repeat('b',64),'00000000-0000-0000-0000-0000000000b1');
insert into public.posts(id, author_id, caption, visibility, photo_paths, created_at) values
  ('11111111-1111-4111-8111-111111111111','00000000-0000-0000-0000-0000000000a1','Zwei Fotos','friends',array['x/0.jpg','x/1.jpg'], now() - interval '2 hours'),
  ('22222222-2222-4222-8222-222222222222','00000000-0000-0000-0000-0000000000a1','Nur ich','private',array['y/0.jpg'], now() - interval '1 hour');
create function public.t(q text) returns text language plpgsql as $$ declare r text; begin execute q into r; return coalesce(r,'∅'); exception when others then return 'FEHLER: '||sqlerrm; end $$;
grant execute on function public.t(text) to authenticated, anon;
create function public.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000'||u, false); $$;
grant execute on function public.as_user(text) to authenticated;
create function public.id(u text) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000000'||u)::uuid $$;
grant execute on function public.id(text) to authenticated;
set role authenticated;
select as_user('a1') \g /dev/null
select 'Direkt schreiben', t($q$ insert into public.post_tags(post_id, user_id, x, y) values ('11111111-1111-4111-8111-111111111111', id('b1'), 0.5, 0.5) returning 'ok' $q$);
select 'Bert markieren', t($q$ select public.set_post_tags('11111111-1111-4111-8111-111111111111', jsonb_build_array(jsonb_build_object('user', id('b1'), 'photo', 1, 'x', 0.25, 'y', 0.75)))::text $q$);
select 'Carl (einseitig) übersprungen', t($q$ select public.set_post_tags('11111111-1111-4111-8111-111111111111', jsonb_build_array(
  jsonb_build_object('user', id('b1'), 'photo', 1, 'x', 0.25, 'y', 0.75), jsonb_build_object('user', id('c1'), 'photo', 0, 'x', 0.5, 'y', 0.5)))::text $q$);
select 'Dora (blockiert) übersprungen', t($q$ select public.set_post_tags('11111111-1111-4111-8111-111111111111', jsonb_build_array(
  jsonb_build_object('user', id('b1'), 'photo', 1, 'x', 0.25, 'y', 0.75), jsonb_build_object('user', id('d1'), 'photo', 0, 'x', 0.5, 'y', 0.5)))::text $q$);
select 'Selbst markieren übersprungen', t($q$ select public.set_post_tags('11111111-1111-4111-8111-111111111111', jsonb_build_array(
  jsonb_build_object('user', id('a1'), 'photo', 0, 'x', 0.5, 'y', 0.5)))::text $q$);
select 'Foto außerhalb', t($q$ select public.set_post_tags('11111111-1111-4111-8111-111111111111', jsonb_build_array(
  jsonb_build_object('user', id('b1'), 'photo', 5, 'x', 0.5, 'y', 0.5)))::text $q$);
select 'Position außerhalb', t($q$ select public.set_post_tags('11111111-1111-4111-8111-111111111111', jsonb_build_array(
  jsonb_build_object('user', id('b1'), 'photo', 0, 'x', 1.5, 'y', 0.5)))::text $q$);
select 'Privater Beitrag', t($q$ select public.set_post_tags('22222222-2222-4222-8222-222222222222', jsonb_build_array(
  jsonb_build_object('user', id('b1'), 'photo', 0, 'x', 0.5, 'y', 0.5)))::text $q$);
reset role;
select 'Dora nicht markiert', t($q$ select count(*)::text from public.post_tags where user_id = id('d1') $q$);
set role authenticated;
select 'Nochmal nur Bert', t($q$ select public.set_post_tags('11111111-1111-4111-8111-111111111111', jsonb_build_array(jsonb_build_object('user', id('b1'), 'photo', 1, 'x', 0.25, 'y', 0.75)))::text $q$);
select 'Anzahl aktiv', t($q$ select count(*)::text from public.post_tags_for(array['11111111-1111-4111-8111-111111111111'::uuid]) $q$);
reset role;
select 'Bert: Mitteilung (Liste)', t($q$ select string_agg(kind||':'||ref, ',') from public.notifications where user_id = id('b1') and kind = 'post_tag' $q$);
select 'Bert: Push', t($q$ select string_agg(kind||':'||coalesce(excerpt,''), ',') from public.push_outbox where user_id = id('b1') and kind = 'post_tag' $q$);
set role authenticated;
select as_user('a1') \g /dev/null
select 'Erneut setzen: keine zweite Mitteilung', t($q$ select public.set_post_tags('11111111-1111-4111-8111-111111111111', jsonb_build_array(jsonb_build_object('user', id('b1'), 'photo', 0, 'x', 0.1, 'y', 0.2)))::text $q$);
reset role;
select 'Mitteilungen nach erneutem Setzen', t($q$ select count(*)::text from public.notifications where user_id = id('b1') and kind = 'post_tag' $q$);
set role authenticated;
select as_user('b1') \g /dev/null
select 'Bert sieht Markierung', t($q$ select string_agg(username||'@'||photo_index||':'||x||'/'||y, ',') from public.post_tags_for(array['11111111-1111-4111-8111-111111111111'::uuid]) $q$);
select 'Bert: Liste enthält Beitragsbezug', t($q$ select string_agg(kind||':'||coalesce(post_author_username,'-'), ',') from public.my_notifications2() where kind = 'post_tag' $q$);
select 'Bert: Markiert-Reiter', t($q$ select string_agg(caption, ',') from public.tagged_posts(id('b1')) $q$);
select 'Bert setzt Markierung von Anna nicht', t($q$ select public.set_post_tags('11111111-1111-4111-8111-111111111111', '[]'::jsonb)::text $q$);
select as_user('c1') \g /dev/null
select 'Carl entfernt fremde Markierung', t($q$ select public.remove_post_tag('11111111-1111-4111-8111-111111111111', id('b1'))::text $q$);
select 'Carl sieht keine Markierung (Beitrag nicht sichtbar)', t($q$ select count(*)::text from public.post_tags_for(array['11111111-1111-4111-8111-111111111111'::uuid]) $q$);
select as_user('b1') \g /dev/null
select 'Bert entfernt sich selbst', t($q$ select public.remove_post_tag('11111111-1111-4111-8111-111111111111', id('b1'))::text $q$);
select 'Danach nicht mehr sichtbar', t($q$ select count(*)::text from public.post_tags_for(array['11111111-1111-4111-8111-111111111111'::uuid]) $q$);
select 'Markiert-Reiter leer', t($q$ select count(*)::text from public.tagged_posts(id('b1')) $q$);
select as_user('a1') \g /dev/null
select 'Anna kann Bert nicht erneut markieren', t($q$ select public.set_post_tags('11111111-1111-4111-8111-111111111111', jsonb_build_array(jsonb_build_object('user', id('b1'), 'photo', 0, 'x', 0.1, 'y', 0.2)))::text $q$);
reset role;
select 'Zeile bleibt als entfernt', t($q$ select status||':'||removed_by::text from public.post_tags where user_id = id('b1') $q$);
set role authenticated;
select as_user('a1') \g /dev/null
select 'Anna entfernt (Verfasserin) nicht vorhanden', t($q$ select public.remove_post_tag('11111111-1111-4111-8111-111111111111', id('c1'))::text $q$);
select 'Ohne Anmeldung', t($q$ select set_config('request.jwt.claim.sub', '', false) $q$);
select 'Anonym: markieren', t($q$ select public.set_post_tags('11111111-1111-4111-8111-111111111111', '[]'::jsonb)::text $q$);
reset role;
