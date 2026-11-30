-- Fangpunkt – Fischdex im Profil anderer (Wunsch Nutzer 2026-11-29; Vorgabe: Follower).
-- Der Fischdex wird auf dem Gerät aus dem Fangbuch berechnet. Übertragen werden nur die Art-Kennung und das Jahr des
-- ersten Fangs – keine Gewässer, Orte, Fotos, Zahlen oder Größen. Wer ihn sieht, stellt jede Person selbst ein:
-- Follower (Standard), Alle mit Konto oder Niemand. Nur erweiternd: es wird nichts gelöscht.

alter table public.profiles
  add column dex_visibility text not null default 'friends'
    check (dex_visibility in ('friends', 'public', 'private'));

create table public.user_dex (
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Art-Kennung wie in der App (domain/species.ts)
  species text not null check (species ~ '^[a-z][a-z0-9_]{0,39}$'),
  first_year smallint not null check (first_year between 2000 and 2100),
  primary key (user_id, species)
);
alter table public.user_dex enable row level security;
revoke all on public.user_dex from anon, authenticated;
-- gesperrte Konten schreiben nichts (wie *_mod_users.sql)
create trigger zz_deny_banned before insert or update on public.user_dex
  for each row execute function public.deny_banned_writes();

-- Eigene Arten übertragen: Liste aus {species, year}, höchstens 150; nimmt nur dazu, ein früheres Jahr ersetzt ein
-- späteres, ein Jahr in der Zukunft wird auf das laufende gekappt
create function public.set_my_dex(entries jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  changed integer;
  this_year integer := extract(year from now())::integer;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if jsonb_typeof(entries) <> 'array' then raise exception 'bad_entries'; end if;
  if jsonb_array_length(entries) > 150 then raise exception 'bad_entries'; end if;
  if exists (
    select 1 from jsonb_array_elements(entries) e
    where jsonb_typeof(e) <> 'object'
       or coalesce(e ->> 'species', '') !~ '^[a-z][a-z0-9_]{0,39}$'
       or coalesce(e ->> 'year', '') !~ '^[0-9]{4}$'
       or (e ->> 'year')::integer < 2000
  ) then raise exception 'bad_entries'; end if;
  insert into public.user_dex (user_id, species, first_year)
  select auth.uid(), e ->> 'species', least((e ->> 'year')::integer, this_year)
  from jsonb_array_elements(entries) e
  on conflict (user_id, species) do update
    set first_year = least(public.user_dex.first_year, excluded.first_year)
    where excluded.first_year < public.user_dex.first_year;
  get diagnostics changed = row_count;
  return changed;
end;
$$;
revoke execute on function public.set_my_dex(jsonb) from public, anon;
grant execute on function public.set_my_dex(jsonb) to authenticated;

create function public.my_dex_visibility() returns text
language sql stable security definer set search_path = '' as $$
  select p.dex_visibility from public.profiles p where p.id = auth.uid();
$$;
revoke execute on function public.my_dex_visibility() from public, anon;
grant execute on function public.my_dex_visibility() to authenticated;

create function public.set_my_dex_visibility(v text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if v not in ('friends', 'public', 'private') then raise exception 'bad_visibility'; end if;
  update public.profiles p set dex_visibility = v where p.id = auth.uid();
  if not found then raise exception 'no_profile'; end if;
end;
$$;
revoke execute on function public.set_my_dex_visibility(text) from public, anon;
grant execute on function public.set_my_dex_visibility(text) to authenticated;

-- Fischdex einer Person – nur, wenn deren Einstellung es erlaubt („friends“ heißt: bestätigter Follower); nie
-- zwischen Blockierten, nie von Gesperrten. visible = false heißt: nicht freigegeben.
create function public.user_dex(author uuid)
returns table (visible boolean, species text, first_year smallint)
language plpgsql stable security definer set search_path = '' as $$
declare
  vis text;
  ok boolean;
begin
  if auth.uid() is null then return; end if;
  select p.dex_visibility into vis from public.profiles p where p.id = author;
  if not found then return; end if;
  ok := author = auth.uid()
     or (not public.is_blocked_between(author, auth.uid()) and not public.is_banned(author)
         and (vis = 'public' or (vis = 'friends' and public.is_follower(auth.uid(), author))));
  if not ok then
    return query select false, null::text, null::smallint;
    return;
  end if;
  return query
  select true, d.species, d.first_year from public.user_dex d where d.user_id = author
  order by d.first_year desc, d.species;
  if not found then return query select true, null::text, null::smallint; end if;
end;
$$;
revoke execute on function public.user_dex(uuid) from public, anon;
grant execute on function public.user_dex(uuid) to authenticated;

notify pgrst, 'reload schema';
