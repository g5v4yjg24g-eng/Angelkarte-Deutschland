\pset tuples_only on
\pset format unaligned
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1'),('00000000-0000-0000-0000-0000000000b1'),
  ('00000000-0000-0000-0000-0000000000c1'),('00000000-0000-0000-0000-0000000000d1'),('00000000-0000-0000-0000-0000000000e1');
insert into public.profiles(id, username, display_name) values
  ('00000000-0000-0000-0000-0000000000a1','anna','Anna'),
  ('00000000-0000-0000-0000-0000000000b1','bert','Bert'),
  ('00000000-0000-0000-0000-0000000000c1','carl','Carl'),
  ('00000000-0000-0000-0000-0000000000d1','dora','Dora');
-- Bert folgt Anna (bestätigt), Carl ist fremd, Dora hat Anna blockiert
insert into public.follows(follower, followee, status, accepted_at) values ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1','accepted',now());
insert into public.blocks(blocker, blocked) values ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000a1');
create function public.t(q text) returns text language plpgsql as $$ declare r text; begin execute q into r; return coalesce(r,'∅'); exception when others then return 'FEHLER: '||sqlerrm; end $$;
grant execute on function public.t(text) to authenticated, anon;
create function public.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', case when u = '' then '' else '00000000-0000-0000-0000-0000000000'||u end, false); $$;
grant execute on function public.as_user(text) to authenticated, anon;
create function public.dex(u text) returns text language sql as $$
  select string_agg(coalesce(species,'-')||coalesce(':'||first_year::text,'')||case when visible then '' else '(verborgen)' end, ',' order by species)
  from public.user_dex(('00000000-0000-0000-0000-0000000000'||u)::uuid) $$;
grant execute on function public.dex(text) to authenticated, anon;
set role authenticated;
select as_user('a1') \g /dev/null
select 'Tabelle direkt lesen', t($q$ select count(*)::text from public.user_dex $q$);
select 'Tabelle direkt schreiben', t($q$ insert into public.user_dex values ('00000000-0000-0000-0000-0000000000a1','pike',2026) returning 'ok' $q$);
select 'Standard-Sichtbarkeit', t($q$ select public.my_dex_visibility() $q$);
select 'Hochladen', t($q$ select public.set_my_dex('[{"species":"pike","year":2026},{"species":"perch","year":2025},{"species":"zander","year":2099}]')::text $q$);
select 'Zukunft gekappt', t($q$ select (first_year <= extract(year from now())::int)::text from public.user_dex('00000000-0000-0000-0000-0000000000a1') where species = 'zander' $q$);
select 'Nochmal: früheres Jahr gilt, späteres nicht', t($q$ select public.set_my_dex('[{"species":"pike","year":2024},{"species":"perch","year":2030},{"species":"tench","year":2026}]')::text $q$);
select 'Jahre', dex('a1');
select 'Kein Array', t($q$ select public.set_my_dex('{"species":"pike"}')::text $q$);
select 'Falsche Kennung', t($q$ select public.set_my_dex('[{"species":"Pike!","year":2026}]')::text $q$);
select 'Falsches Jahr', t($q$ select public.set_my_dex('[{"species":"pike","year":"gestern"}]')::text $q$);
select 'Jahr 1999', t($q$ select public.set_my_dex('[{"species":"pike","year":1999}]')::text $q$);
select 'Zu viele', t($q$ select public.set_my_dex((select jsonb_agg(jsonb_build_object('species','s'||n,'year',2026)) from generate_series(1,151) n))::text $q$);
select 'Selbst', dex('a1');
select as_user('b1') \g /dev/null
select 'Follower (Standard)', dex('a1');
select 'Bert ohne Arten', dex('b1');
select as_user('c1') \g /dev/null
select 'Fremder (Standard)', dex('a1');
select 'Unbekanntes Konto', t($q$ select count(*)::text from public.user_dex('00000000-0000-0000-0000-0000000000ff') $q$);
select as_user('a1') \g /dev/null
select 'Falsche Sichtbarkeit', t($q$ select public.set_my_dex_visibility('alle')::text $q$);
select 'Auf public', t($q$ select public.set_my_dex_visibility('public')::text $q$);
select as_user('c1') \g /dev/null
select 'Fremder (public)', dex('a1');
select as_user('d1') \g /dev/null
select 'Blockierende (public)', dex('a1');
select as_user('a1') \g /dev/null
select 'Auf private', t($q$ select public.set_my_dex_visibility('private')::text $q$);
select 'Selbst (private)', dex('a1');
select as_user('b1') \g /dev/null
select 'Follower (private)', dex('a1');
select as_user('e1') \g /dev/null
select 'Ohne Profil Sichtbarkeit', t($q$ select public.set_my_dex_visibility('public')::text $q$);
reset role;
insert into public.bans(user_id, reason) values ('00000000-0000-0000-0000-0000000000a1','Test');
set role authenticated;
select as_user('a1') \g /dev/null
select 'Gesperrt hochladen', t($q$ select public.set_my_dex('[{"species":"wels","year":2026}]')::text $q$);
select as_user('b1') \g /dev/null
select 'Gesperrt sehen (Follower)', dex('a1');
reset role;
set role anon;
select as_user('') \g /dev/null
select 'Anon lesen', t($q$ select count(*)::text from public.user_dex('00000000-0000-0000-0000-0000000000a1') $q$);
select 'Anon schreiben', t($q$ select public.set_my_dex('[]')::text $q$);
