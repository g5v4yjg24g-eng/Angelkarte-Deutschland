-- Personen in Beiträgen markieren (Wunsch Nutzer 2026-12-29).
-- Nur Personen, die einander folgen (`are_friends`); die markierte Person bekommt eine Mitteilung (Liste + Push, unabhängig
-- von `push_prefs`). Beide Seiten können die Markierung entfernen: der Verfasser löscht sie, die markierte Person setzt
-- sie auf `removed` (der Verfasser kann sie dann nicht erneut setzen). Sichtbar nur, wo der Beitrag sichtbar ist.
-- Gespeichert werden nur Person, Foto-Nr. und Position (0–1) – nie Text oder Beitragsinhalt.

create table public.post_tags (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  photo_index smallint not null default 0 check (photo_index between 0 and 19),
  x real not null check (x between 0 and 1),
  y real not null check (y between 0 and 1),
  status text not null default 'active' check (status in ('active', 'removed')),
  removed_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index post_tags_user_idx on public.post_tags (user_id, created_at desc) where status = 'active';
alter table public.post_tags enable row level security;
revoke all on public.post_tags from anon, authenticated;

-- Mitteilungsart (alle bisherigen bleiben)
alter table public.push_outbox drop constraint push_outbox_kind_check;
alter table public.push_outbox add constraint push_outbox_kind_check
  check (kind in ('friend_request', 'friend_accepted', 'like', 'comment', 'spot', 'session_invite',
                  'new_post', 'comment_reply', 'session_joined', 'session_highlight', 'test', 'new_follower',
                  'trip_invite', 'trip_start', 'spot_link', 'spot_link_accepted',
                  'session_pause', 'session_resume', 'session_end', 'report_new', 'feedback_new', 'feedback_reply',
                  'post_tag'));
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('friend_request', 'friend_accepted', 'new_follower', 'like', 'comment', 'comment_reply', 'spot',
                  'session_invite', 'session_joined', 'session_highlight', 'trip_invite', 'trip_start',
                  'spot_link', 'spot_link_accepted', 'session_pause', 'session_resume', 'session_end',
                  'feedback_reply', 'post_tag'));

-- enqueue_push wie in session_signals.sql; neu: `post_tag` – einmal je Person und Beitrag, ohne Push-Einstellung
create or replace function public.enqueue_push(recipient uuid, what text, who uuid, target text, snippet text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  prefs public.push_prefs;
  new_id uuid;
begin
  if recipient is null or who is null or recipient = who then return; end if;
  if public.is_banned(who) then return; end if;
  if public.is_blocked_between(recipient, who) then return; end if;
  perform public.record_notification(recipient, what, who, target, snippet);
  if not exists (select 1 from public.push_devices d where d.user_id = recipient) then return; end if;
  select * into prefs from public.push_prefs p where p.user_id = recipient;
  if prefs.user_id is not null then
    if what in ('friend_request', 'friend_accepted', 'new_follower') and not prefs.friends then return; end if;
    if what = 'like' and not prefs.likes then return; end if;
    if what in ('comment', 'comment_reply') and not prefs.comments then return; end if;
    if what in ('spot', 'spot_link', 'spot_link_accepted') and not prefs.spots then return; end if;
    if what in ('session_invite', 'session_joined', 'session_highlight', 'trip_invite', 'trip_start',
                'session_pause', 'session_resume', 'session_end')
       and not prefs.sessions then return; end if;
    if what = 'new_post' and not prefs.posts then return; end if;
  end if;
  if what = 'like' and exists (
    select 1 from public.push_outbox o
    where o.user_id = recipient and o.kind = 'like' and o.actor = who and o.ref = target
      and o.created_at > now() - interval '1 day'
  ) then return; end if;
  if what = 'comment_reply' and exists (
    select 1 from public.push_outbox o
    where o.user_id = recipient and o.kind = 'comment_reply' and o.ref = target
      and o.created_at > now() - interval '1 hour'
  ) then return; end if;
  if what = 'trip_invite' and exists (
    select 1 from public.push_outbox o
    where o.user_id = recipient and o.kind = 'trip_invite' and o.actor = who and o.ref = target
  ) then return; end if;
  if what in ('spot_link', 'spot_link_accepted') and exists (
    select 1 from public.push_outbox o
    where o.user_id = recipient and o.kind = what and o.actor = who and o.ref = target
      and o.created_at > now() - interval '1 day'
  ) then return; end if;
  if what = 'post_tag' and exists (
    select 1 from public.push_outbox o
    where o.user_id = recipient and o.kind = 'post_tag' and o.actor = who and o.ref = target
  ) then return; end if;
  if what in ('friend_request', 'new_follower') and exists (
    select 1 from public.push_outbox o
    where o.user_id = recipient and o.kind in ('friend_request', 'new_follower') and o.actor = who
      and o.created_at > now() - interval '1 day'
  ) then return; end if;
  insert into public.push_outbox (user_id, kind, actor, ref, excerpt)
    values (recipient, what, who, target, left(btrim(snippet), 140))
  returning id into new_id;
  perform net.http_post(
    url := public.push_function_url(),
    body := jsonb_build_object('id', new_id),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
end;
$$;

-- record_notification wie in feedback_reply.sql; neu: `post_tag` (nie doppelt für denselben Beitrag)
create or replace function public.record_notification(recipient uuid, what text, who uuid, target text, snippet text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if what not in ('friend_request', 'friend_accepted', 'new_follower', 'like', 'comment', 'comment_reply', 'spot',
                  'session_invite', 'session_joined', 'session_highlight', 'trip_invite', 'trip_start',
                  'spot_link', 'spot_link_accepted', 'session_pause', 'session_resume', 'session_end', 'feedback_reply', 'post_tag') then
    return;
  end if;
  if what = 'like' and exists (
    select 1 from public.notifications n
    where n.user_id = recipient and n.kind = 'like' and n.actor = who and n.ref is not distinct from target
      and n.created_at > now() - interval '1 day'
  ) then return; end if;
  if what = 'comment_reply' and exists (
    select 1 from public.notifications n
    where n.user_id = recipient and n.kind = 'comment_reply' and n.ref is not distinct from target
      and n.created_at > now() - interval '1 hour'
  ) then return; end if;
  if what = 'trip_invite' and exists (
    select 1 from public.notifications n
    where n.user_id = recipient and n.kind = 'trip_invite' and n.actor = who and n.ref is not distinct from target
  ) then return; end if;
  if what in ('spot_link', 'spot_link_accepted') and exists (
    select 1 from public.notifications n
    where n.user_id = recipient and n.kind = what and n.actor = who and n.ref is not distinct from target
      and n.created_at > now() - interval '1 day'
  ) then return; end if;
  if what = 'post_tag' and exists (
    select 1 from public.notifications n
    where n.user_id = recipient and n.kind = 'post_tag' and n.actor = who and n.ref is not distinct from target
  ) then return; end if;
  if what in ('friend_request', 'new_follower') and exists (
    select 1 from public.notifications n
    where n.user_id = recipient and n.kind in ('friend_request', 'new_follower') and n.actor = who
      and n.created_at > now() - interval '1 day'
  ) then return; end if;
  insert into public.notifications (user_id, kind, actor, ref, excerpt)
    values (recipient, what, who, target, left(btrim(snippet), 140));
  delete from public.notifications n
  where n.user_id = recipient
    and (n.created_at < now() - interval '90 days'
         or n.id in (select o.id from public.notifications o where o.user_id = recipient
                     order by o.created_at desc offset 200));
end;
$$;

-- Liste: Beitragsbezug jetzt auch bei `post_tag`
create or replace function public.my_notifications2(before timestamptz default null, max_rows integer default 30)
returns table (
  id uuid, kind text, actor_id uuid, actor_username text, actor_display_name text, ref text, excerpt text,
  created_at timestamptz, is_read boolean,
  post_author_username text, post_created_at timestamptz, post_is_mine boolean,
  invite_status text, trip_title text, trip_water_name text, trip_date date, trip_from text, trip_to text, trip_tz text,
  session_title text
)
language sql stable security definer set search_path = '' as $$
  select n.id, n.kind, n.actor, a.username, a.display_name, n.ref, n.excerpt, n.created_at, n.read_at is not null,
         case when pv.id is not null then pa.username end,
         case when pv.id is not null then pv.created_at end,
         case when pv.id is not null then pv.author_id = auth.uid() end,
         case
           when n.kind = 'trip_invite' then ti.status
           when n.kind = 'spot_link' then
             case sl.status when 'pending' then 'invited' when 'accepted' then 'accepted' when 'declined' then 'declined' end
           when n.kind in ('session_invite', 'trip_start') then
             case gm.status when 'invited' then 'invited' when 'joined' then 'accepted' when 'declined' then 'declined'
                            when 'left' then 'accepted' end
         end,
         ti.title, ti.water_name, ti.trip_date, ti.from_time, ti.to_time, ti.tz,
         coalesce(gs.title, gs.water_name)
  from public.notifications n
  join public.profiles a on a.id = n.actor
  left join lateral (
    select p.id, p.author_id, p.created_at from public.posts p
    where n.kind in ('like', 'comment', 'comment_reply', 'post_tag')
      and n.ref ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      and p.id = n.ref::uuid
      and (p.author_id = auth.uid() or public.can_see_post_id(p.id))
  ) pv on true
  left join public.profiles pa on pa.id = pv.author_id
  left join public.trip_invites ti
    on n.kind = 'trip_invite' and ti.trip_id::text = n.ref and ti.user_id = auth.uid()
  left join public.group_session_members gm
    on n.kind in ('session_invite', 'trip_start') and gm.session_id::text = n.ref and gm.user_id = auth.uid()
  left join public.group_sessions gs on gs.id = gm.session_id
  left join public.spot_links sl
    on n.kind = 'spot_link' and sl.id::text = n.ref and sl.b_id = auth.uid()
  where n.user_id = auth.uid()
    and (before is null or n.created_at < before)
    and not public.is_banned(n.actor)
    and not public.is_blocked_between(auth.uid(), n.actor)
  order by n.created_at desc
  limit least(greatest(coalesce(max_rows, 30), 1), 50);
$$;

-- Markierungen eines eigenen Beitrags setzen: `tags` = Liste von {user, photo, x, y}; ersetzt die aktiven Markierungen.
-- Unzulässige Einträge (nicht gegenseitig folgend, blockiert, gesperrt, man selbst) werden übersprungen. Neue Personen
-- bekommen eine Mitteilung. Hat sich eine Person selbst entfernt, bleibt sie entfernt.
-- Fehler: 'not_found', 'private_post', 'too_many' (höchstens 10), 'too_many_tags' (50 neue je 24 h), 'bad_tags', 'banned'
create function public.set_post_tags(post uuid, tags jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p public.posts;
  t jsonb;
  uid uuid;
  ph integer;
  fx numeric;
  fy numeric;
  ex public.post_tags;
  ok_ids uuid[] := '{}';
begin
  if me is null then raise exception 'not signed in'; end if;
  if public.is_banned(me) then raise exception 'banned'; end if;
  select * into p from public.posts x where x.id = post;
  if p.id is null or p.author_id <> me then raise exception 'not_found'; end if;
  if tags is null or jsonb_typeof(tags) <> 'array' then raise exception 'bad_tags'; end if;
  if jsonb_array_length(tags) > 10 then raise exception 'too_many'; end if;
  if jsonb_array_length(tags) > 0 and p.visibility = 'private' then raise exception 'private_post'; end if;
  for t in select * from jsonb_array_elements(tags) loop
    begin
      uid := (t ->> 'user')::uuid;
      ph := (t ->> 'photo')::integer;
      fx := (t ->> 'x')::numeric;
      fy := (t ->> 'y')::numeric;
    exception when others then
      raise exception 'bad_tags';
    end;
    if uid is null or ph is null or fx is null or fy is null
       or ph < 0 or ph >= coalesce(array_length(p.photo_paths, 1), 0)
       or fx < 0 or fx > 1 or fy < 0 or fy > 1 then
      raise exception 'bad_tags';
    end if;
    if uid = me or not public.are_friends(me, uid) or public.is_banned(uid)
       or public.is_blocked_between(me, uid) then
      continue;
    end if;
    select * into ex from public.post_tags g where g.post_id = post and g.user_id = uid;
    if ex.post_id is null then
      if (select count(*) from public.post_tags g join public.posts q on q.id = g.post_id
          where q.author_id = me and g.created_at > now() - interval '1 day') >= 50 then
        raise exception 'too_many_tags';
      end if;
      insert into public.post_tags (post_id, user_id, photo_index, x, y) values (post, uid, ph, fx, fy);
      ok_ids := ok_ids || uid;
      perform public.enqueue_push(uid, 'post_tag', me, post::text, '');
    elsif ex.status = 'active' then
      update public.post_tags g set photo_index = ph, x = fx, y = fy where g.post_id = post and g.user_id = uid;
      ok_ids := ok_ids || uid;
    end if;
  end loop;
  -- vom Verfasser herausgenommene aktive Markierungen löschen (selbst entfernte bleiben als `removed`)
  delete from public.post_tags g
  where g.post_id = post and g.status = 'active' and not (g.user_id = any (ok_ids));
end;
$$;

-- Markierung entfernen: die markierte Person (sich selbst) oder der Verfasser (jede Markierung am eigenen Beitrag).
-- Fehler: 'not_found'
create function public.remove_post_tag(post uuid, who uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p public.posts;
  g public.post_tags;
begin
  if me is null then raise exception 'not signed in'; end if;
  select * into p from public.posts x where x.id = post;
  select * into g from public.post_tags x where x.post_id = post and x.user_id = who;
  if p.id is null or g.post_id is null then raise exception 'not_found'; end if;
  if me = who then
    update public.post_tags x set status = 'removed', removed_by = me where x.post_id = post and x.user_id = who;
  elsif p.author_id = me then
    delete from public.post_tags x where x.post_id = post and x.user_id = who;
    delete from public.notifications n where n.user_id = who and n.kind = 'post_tag' and n.ref = post::text;
  else
    raise exception 'not_found';
  end if;
end;
$$;

-- Markierungen für eine Seite Beiträge (höchstens 60 Beiträge): nur aktive, nur an sichtbaren Beiträgen
create function public.post_tags_for(posts uuid[])
returns table (post_id uuid, user_id uuid, username text, display_name text, photo_index integer, x real, y real)
language sql stable security definer set search_path = '' as $$
  select g.post_id, g.user_id, pr.username, pr.display_name, g.photo_index::integer, g.x, g.y
  from public.post_tags g
  join public.posts p on p.id = g.post_id
  join public.profiles pr on pr.id = g.user_id
  where auth.uid() is not null
    and g.post_id = any (posts[1:60])
    and g.status = 'active'
    and (p.author_id = auth.uid() or public.can_see_post_id(p.id))
    and not public.is_banned(g.user_id)
    and not public.is_blocked_between(g.user_id, auth.uid())
  order by g.created_at
  limit 600;
$$;

-- Beiträge, in denen `subject` markiert ist (Reiter „Markiert“): Form wie `feed`. Eigene immer; fremde nur, wenn das
-- Konto nicht privat ist oder ich bestätigter Follower bin – und nur Beiträge, die ich sehen darf.
create function public.tagged_posts(subject uuid, before timestamptz default null, max_rows integer default 20)
returns table (
  id uuid, author_id uuid, username text, display_name text, badges text[], caption text, visibility text,
  photo_paths text[], created_at timestamptz, species_id text, length_cm numeric,
  group_session_id uuid, group_title text
)
language sql stable security definer set search_path = '' as $$
  select p.id, p.author_id, pr.username, pr.display_name,
         coalesce((select array_agg(b.badge order by b.badge) from public.user_badges b where b.user_id = p.author_id), '{}'),
         p.caption, p.visibility, p.photo_paths, p.created_at, p.species_id, p.length_cm,
         p.group_session_id, coalesce(s.title, s.water_name)
  from public.post_tags g
  join public.posts p on p.id = g.post_id
  join public.profiles pr on pr.id = p.author_id
  left join public.group_sessions s on s.id = p.group_session_id
  where auth.uid() is not null
    and g.user_id = subject
    and g.status = 'active'
    and (subject = auth.uid()
         or (not public.is_banned(subject)
             and not public.is_blocked_between(subject, auth.uid())
             and (public.is_follower(auth.uid(), subject)
                  or not coalesce((select q.is_private from public.profiles q where q.id = subject), true))))
    and (p.author_id = auth.uid() or public.can_see_post_id(p.id))
    and (before is null or p.created_at < before)
  order by p.created_at desc
  limit least(greatest(coalesce(max_rows, 20), 1), 50);
$$;

revoke execute on function public.set_post_tags(uuid, jsonb) from public, anon;
revoke execute on function public.remove_post_tag(uuid, uuid) from public, anon;
revoke execute on function public.post_tags_for(uuid[]) from public, anon;
revoke execute on function public.tagged_posts(uuid, timestamptz, integer) from public, anon;
grant execute on function public.set_post_tags(uuid, jsonb) to authenticated;
grant execute on function public.remove_post_tag(uuid, uuid) to authenticated;
grant execute on function public.post_tags_for(uuid[]) to authenticated;
grant execute on function public.tagged_posts(uuid, timestamptz, integer) to authenticated;

notify pgrst, 'reload schema';

revoke execute on function public.enqueue_push(uuid, text, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.record_notification(uuid, text, uuid, text, text) from public, anon, authenticated;
