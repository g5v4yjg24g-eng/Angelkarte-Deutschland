-- Fangpunkt – Antwort auf einen Feedback-Bogen (Wunsch Nutzer 2026-11-29, Variante A mit Schnellantworten).
-- Moderatoren antworten einmal je Bogen (nur wenn die Person „Rückmeldung erwünscht“ angekreuzt hat, höchstens
-- 500 Zeichen). Die Person bekommt eine Mitteilung ohne Antworttext (Push und Eintrag unter Mitteilungen) und liest
-- die Antwort in der App unter Mehr → Feedback geben. Wer antwortet, bleibt für die Person unsichtbar.
-- Nur erweiternd bis auf mod_feedback_list (zusätzliche Spalten).

alter table public.feedback
  add column reply text check (char_length(reply) <= 500),
  add column replied_at timestamptz,
  add column replied_by uuid references auth.users (id) on delete set null;

-- Mitteilungsart (alle bisherigen bleiben)
alter table public.push_outbox drop constraint push_outbox_kind_check;
alter table public.push_outbox add constraint push_outbox_kind_check
  check (kind in ('friend_request', 'friend_accepted', 'like', 'comment', 'spot', 'session_invite',
                  'new_post', 'comment_reply', 'session_joined', 'session_highlight', 'test', 'new_follower',
                  'trip_invite', 'trip_start', 'spot_link', 'spot_link_accepted',
                  'session_pause', 'session_resume', 'session_end', 'report_new', 'feedback_new', 'feedback_reply'));
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('friend_request', 'friend_accepted', 'new_follower', 'like', 'comment', 'comment_reply', 'spot',
                  'session_invite', 'session_joined', 'session_highlight', 'trip_invite', 'trip_start',
                  'spot_link', 'spot_link_accepted', 'session_pause', 'session_resume', 'session_end',
                  'feedback_reply'));

create or replace function public.record_notification(recipient uuid, what text, who uuid, target text, snippet text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if what not in ('friend_request', 'friend_accepted', 'new_follower', 'like', 'comment', 'comment_reply', 'spot',
                  'session_invite', 'session_joined', 'session_highlight', 'trip_invite', 'trip_start',
                  'spot_link', 'spot_link_accepted', 'session_pause', 'session_resume', 'session_end', 'feedback_reply') then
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
revoke execute on function public.record_notification(uuid, text, uuid, text, text) from public, anon, authenticated;

-- Liste für Moderatoren jetzt mit Antwort (Rückgabeform ändert sich: Funktion neu anlegen)
drop function public.mod_feedback_list(text, timestamptz);
create function public.mod_feedback_list(state text default 'open', before timestamptz default null)
returns table (
  id uuid, created_at timestamptz, kind text, rating smallint, areas jsonb, message text, wants_reply boolean,
  app_version text, platform text, status text, note text, handled_at timestamptz, handled_by_name text,
  user_id uuid, user_name text, user_username text, reply text, replied_at timestamptz, replied_by_name text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_moderator();
  if state not in ('open', 'in_progress', 'done', 'all') then raise exception 'bad_state'; end if;
  return query
  select f.id, f.created_at, f.kind, f.rating, f.areas, f.message, f.wants_reply, f.app_version, f.platform,
         f.status, f.note, f.handled_at, hp.display_name, f.user_id, up.display_name, up.username,
         f.reply, f.replied_at, rp.display_name
  from public.feedback f
  left join public.profiles up on up.id = f.user_id
  left join public.profiles hp on hp.id = f.handled_by
  left join public.profiles rp on rp.id = f.replied_by
  where (state = 'all' or f.status = state)
    and (before is null or f.created_at < before)
  order by f.created_at desc
  limit 50;
end;
$$;
revoke execute on function public.mod_feedback_list(text, timestamptz) from public, anon;
grant execute on function public.mod_feedback_list(text, timestamptz) to authenticated;

-- Antworten: einmal je Bogen, nur bei Wunsch nach Rückmeldung; der Bogen gilt danach als erledigt.
-- Fehler: not_found, no_reply_wanted, already_replied, bad_reply
create function public.mod_feedback_reply(item uuid, answer text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  f public.feedback;
  text_in text := btrim(coalesce(answer, ''));
  new_id uuid;
begin
  perform public.require_moderator();
  if char_length(text_in) < 1 or char_length(text_in) > 500 then raise exception 'bad_reply'; end if;
  select * into f from public.feedback x where x.id = item for update;
  if not found then raise exception 'not_found'; end if;
  if not f.wants_reply then raise exception 'no_reply_wanted'; end if;
  if f.reply is not null then raise exception 'already_replied'; end if;
  update public.feedback x set
    reply = text_in, replied_at = now(), replied_by = auth.uid(),
    status = 'done', handled_by = auth.uid(), handled_at = now()
  where x.id = item;
  if public.is_banned(f.user_id) then return; end if;
  -- Eintrag unter Mitteilungen (Auslöser ist die Person selbst; die App zeigt „Fangpunkt“) und Push ohne Antworttext
  perform public.record_notification(f.user_id, 'feedback_reply', f.user_id, f.id::text, null);
  if exists (select 1 from public.push_devices d where d.user_id = f.user_id) then
    insert into public.push_outbox (user_id, kind, actor, ref, excerpt)
      values (f.user_id, 'feedback_reply', f.user_id, f.id::text, null)
    returning id into new_id;
    perform net.http_post(
      url := public.push_function_url(),
      body := jsonb_build_object('id', new_id),
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
  end if;
end;
$$;
revoke execute on function public.mod_feedback_reply(uuid, text) from public, anon;
grant execute on function public.mod_feedback_reply(uuid, text) to authenticated;

-- Eigene Bögen mit Antwort (ohne Stand, Notiz und Bearbeiter)
create function public.my_feedback()
returns table (
  id uuid, created_at timestamptz, kind text, rating smallint, message text, wants_reply boolean,
  reply text, replied_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select f.id, f.created_at, f.kind, f.rating, f.message, f.wants_reply, f.reply, f.replied_at
  from public.feedback f
  where f.user_id = auth.uid()
  order by f.created_at desc
  limit 30;
$$;
revoke execute on function public.my_feedback() from public, anon;
grant execute on function public.my_feedback() to authenticated;

notify pgrst, 'reload schema';
