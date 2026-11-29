-- Fangpunkt – Feedback-Bogen (Wunsch Nutzer 2026-11-29; Entscheidungen: nur angemeldete Nutzer, ausführlicher Bogen,
-- Mitteilung an alle Moderatoren, Liste unter Verwaltung).
-- Ein angemeldetes Konto füllt in der App einen Bogen aus (Art, Gesamtbewertung, Bewertung je Bereich, Text,
-- Wunsch nach Rückmeldung). Der Bogen landet im Moderationsbereich; Moderatoren mit Gerät bekommen eine Mitteilung
-- (höchstens eine je 10 Minuten und Moderator). Die Tabelle ist für Nutzer weder lesbar noch schreibbar – nur über
-- submit_feedback() und die mod_feedback_*-Funktionen. Wird das Konto gelöscht, verschwinden die Bögen mit.

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('praise', 'idea', 'bug', 'other')),
  rating smallint check (rating between 1 and 5),
  areas jsonb not null default '{}'::jsonb,
  message text not null default '' check (char_length(message) <= 2000),
  wants_reply boolean not null default false,
  app_version text check (char_length(app_version) <= 40),
  platform text not null check (platform in ('ios-app', 'web')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'done')),
  handled_by uuid references auth.users (id) on delete set null,
  handled_at timestamptz,
  note text check (char_length(note) <= 1000),
  check (rating is not null or char_length(btrim(message)) > 0)
);
create index feedback_user_day on public.feedback (user_id, created_at desc);
create index feedback_status on public.feedback (status, created_at desc);
alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;

-- Mitteilungsart für die Warteschlange (alle bisherigen Arten bleiben)
alter table public.push_outbox drop constraint push_outbox_kind_check;
alter table public.push_outbox add constraint push_outbox_kind_check
  check (kind in ('friend_request', 'friend_accepted', 'like', 'comment', 'spot', 'session_invite',
                  'new_post', 'comment_reply', 'session_joined', 'session_highlight', 'test', 'new_follower',
                  'trip_invite', 'trip_start', 'spot_link', 'spot_link_accepted',
                  'session_pause', 'session_resume', 'session_end', 'report_new', 'feedback_new'));

-- Bereiche, die bewertet werden können (gleiche Liste wie in der App, domain/feedback.ts)
create function public.feedback_areas_ok(a jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(a) = 'object'
    and not exists (
      select 1 from jsonb_each(a) e
      where e.key not in ('map', 'catchbook', 'weather', 'sessions', 'feed', 'law', 'knots')
         or jsonb_typeof(e.value) <> 'number'
         or (e.value)::text !~ '^[1-5]$'
    );
$$;
revoke execute on function public.feedback_areas_ok(jsonb) from public, anon, authenticated;

-- Bogen abschicken: nur angemeldet, nicht gesperrt, höchstens 5 je 24 Stunden
create function public.submit_feedback(
  kind text, rating integer, areas jsonb, message text, wants_reply boolean, app_version text, platform text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  msg text := btrim(coalesce(message, ''));
  result uuid;
begin
  if me is null then raise exception 'not signed in'; end if;
  if public.is_banned(me) then raise exception 'banned'; end if;
  if kind not in ('praise', 'idea', 'bug', 'other') then raise exception 'bad_kind'; end if;
  if rating is not null and (rating < 1 or rating > 5) then raise exception 'bad_rating'; end if;
  if char_length(msg) > 2000 then raise exception 'too_long'; end if;
  if not public.feedback_areas_ok(coalesce(areas, '{}'::jsonb)) then raise exception 'bad_areas'; end if;
  if platform not in ('ios-app', 'web') then raise exception 'bad_platform'; end if;
  if rating is null and msg = '' then raise exception 'empty'; end if;
  if (select count(*) from public.feedback f where f.user_id = me and f.created_at > now() - interval '1 day') >= 5 then
    raise exception 'too_many';
  end if;
  insert into public.feedback (user_id, kind, rating, areas, message, wants_reply, app_version, platform)
    values (me, kind, rating, coalesce(areas, '{}'::jsonb), msg, coalesce(wants_reply, false),
            left(nullif(btrim(coalesce(app_version, '')), ''), 40), platform)
  returning id into result;
  return result;
end;
$$;
revoke execute on function public.submit_feedback(text, integer, jsonb, text, boolean, text, text) from public, anon;
grant execute on function public.submit_feedback(text, integer, jsonb, text, boolean, text, text) to authenticated;

-- Mitteilung an Moderatoren mit Gerät; als „Auslöser“ steht der Moderator selbst (Spalte darf nicht leer sein),
-- die Mitteilung nennt nur die Art, nie die Person oder den Text.
create function public.notify_moderators_of_feedback()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  m record;
  new_id uuid;
begin
  for m in
    select mo.user_id from public.moderators mo
    where exists (select 1 from public.push_devices d where d.user_id = mo.user_id)
      and not public.is_banned(mo.user_id)
      and not exists (
        select 1 from public.push_outbox o
        where o.user_id = mo.user_id and o.kind = 'feedback_new' and o.created_at > now() - interval '10 minutes'
      )
  loop
    insert into public.push_outbox (user_id, kind, actor, ref, excerpt)
      values (m.user_id, 'feedback_new', m.user_id, new.id::text, new.kind)
    returning id into new_id;
    perform net.http_post(
      url := public.push_function_url(),
      body := jsonb_build_object('id', new_id),
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
  end loop;
  return new;
end;
$$;
revoke execute on function public.notify_moderators_of_feedback() from public, anon, authenticated;

create trigger feedback_alert_moderators
  after insert on public.feedback
  for each row execute function public.notify_moderators_of_feedback();

-- Liste für Moderatoren: Auswahl open/in_progress/done/all, neueste zuerst, 50 je Seite (before = created_at des
-- letzten Eintrags der Seite). Name und Nutzername nur, damit Rückfragen möglich sind; keine E-Mail.
create function public.mod_feedback_list(state text default 'open', before timestamptz default null)
returns table (
  id uuid, created_at timestamptz, kind text, rating smallint, areas jsonb, message text, wants_reply boolean,
  app_version text, platform text, status text, note text, handled_at timestamptz, handled_by_name text,
  user_id uuid, user_name text, user_username text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_moderator();
  if state not in ('open', 'in_progress', 'done', 'all') then raise exception 'bad_state'; end if;
  return query
  select f.id, f.created_at, f.kind, f.rating, f.areas, f.message, f.wants_reply, f.app_version, f.platform,
         f.status, f.note, f.handled_at, hp.display_name, f.user_id, up.display_name, up.username
  from public.feedback f
  left join public.profiles up on up.id = f.user_id
  left join public.profiles hp on hp.id = f.handled_by
  where (state = 'all' or f.status = state)
    and (before is null or f.created_at < before)
  order by f.created_at desc
  limit 50;
end;
$$;
revoke execute on function public.mod_feedback_list(text, timestamptz) from public, anon;
grant execute on function public.mod_feedback_list(text, timestamptz) to authenticated;

-- Stand setzen, optional mit interner Notiz (die Person sieht sie nie)
create function public.mod_feedback_set_status(item uuid, new_status text, note text default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_moderator();
  if new_status not in ('open', 'in_progress', 'done') then raise exception 'bad_status'; end if;
  if char_length(coalesce(note, '')) > 1000 then raise exception 'too_long'; end if;
  update public.feedback f set
    status = new_status,
    handled_by = case when new_status = 'open' then null else auth.uid() end,
    handled_at = case when new_status = 'open' then null else now() end,
    note = coalesce(nullif(btrim(mod_feedback_set_status.note), ''), f.note)
  where f.id = item;
  if not found then raise exception 'not_found'; end if;
end;
$$;
revoke execute on function public.mod_feedback_set_status(uuid, text, text) from public, anon;
grant execute on function public.mod_feedback_set_status(uuid, text, text) to authenticated;

-- Zahl der offenen Bögen (für die Übersicht und die Verwaltung)
create function public.mod_feedback_open_count() returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_moderator();
  return (select count(*)::integer from public.feedback f where f.status = 'open');
end;
$$;
revoke execute on function public.mod_feedback_open_count() from public, anon;
grant execute on function public.mod_feedback_open_count() to authenticated;

notify pgrst, 'reload schema';
