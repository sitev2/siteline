-- SITELINE accounts: paste ALL of this into Supabase → SQL Editor → New query → Run.
-- Safe to run again (it replaces the functions and keeps existing players).

-- ---------- player profiles ----------
create table if not exists public.profiles (
  id             uuid primary key references auth.users on delete cascade,
  username       text unique not null check (username ~ '^[A-Za-z0-9_]{3,16}$'),
  kills          integer not null default 0,
  deaths         integer not null default 0,
  headshots      integer not null default 0,
  damage         bigint  not null default 0,
  matches_played integer not null default 0,
  matches_won    integer not null default 0,
  rounds_won     integer not null default 0,
  dm_wins        integer not null default 0,
  weapon_kills   jsonb   not null default '{}'::jsonb,   -- kills per gun, for "favourite weapon"
  balance_cents  integer not null default 0,             -- 10–80 cents per match win (does nothing yet)
  settings       jsonb   not null default '{}'::jsonb,   -- keybinds, crosshair, phone layout, graphics
  last_report    timestamptz,
  created_at     timestamptz not null default now()
);

-- Row-level security: you can read your own profile and change only your settings.
-- Stats and balance can ONLY change through report_match() below.
alter table public.profiles enable row level security;
drop policy if exists "read own profile" on public.profiles;
create policy "read own profile" on public.profiles for select using (auth.uid() = id);
drop policy if exists "update own settings" on public.profiles;
create policy "update own settings" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);
revoke insert, update, delete on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (settings) on public.profiles to authenticated;

-- ---------- make a profile when someone signs up ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username)
  values (new.id, coalesce(new.raw_user_meta_data->>'username', 'player_' || substr(new.id::text, 1, 8)));
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- is a username free? (checked before signing up) ----------
create or replace function public.username_available(name text) returns boolean
language sql security definer set search_path = public stable as $$
  select not exists (select 1 from public.profiles where lower(username) = lower(name));
$$;
grant execute on function public.username_available(text) to anon, authenticated;

-- ---------- add a finished match to your stats ----------
-- Limits: one report per 2 minutes, numbers capped to what one match can produce,
-- headshots can't exceed kills, only known gun names count. A win adds 10–80 cents.
create or replace function public.report_match(
  p_mode text, p_won boolean, p_kills int, p_deaths int, p_headshots int, p_damage int, p_rounds_won int, p_weapon_kills jsonb
) returns json
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  prof public.profiles%rowtype;
  k int; d int; hs int; dmg int; rw int; bonus int := 0;
  wk jsonb := '{}'::jsonb; key text; val int; total int := 0;
  guns text[] := array['glock','usp','tec9','deagle','mac10','mp9','mag7','xm1014','galil','ak47','m4a4','m4a1s','ssg08','awp'];
begin
  if me is null then raise exception 'not logged in'; end if;
  select * into prof from public.profiles where id = me for update;
  if not found then raise exception 'no profile'; end if;
  if prof.last_report is not null and prof.last_report > now() - interval '2 minutes' then
    raise exception 'Too soon: one match report every 2 minutes';
  end if;
  if p_mode not in ('wingman', 'dm') then raise exception 'unknown mode'; end if;

  k   := greatest(0, least(coalesce(p_kills, 0), 60));
  d   := greatest(0, least(coalesce(p_deaths, 0), 60));
  hs  := greatest(0, least(coalesce(p_headshots, 0), k));
  dmg := greatest(0, least(coalesce(p_damage, 0), 9000));
  rw  := case when p_mode = 'wingman' then greatest(0, least(coalesce(p_rounds_won, 0), 9)) else 0 end;

  for key, val in select * from jsonb_each_text(coalesce(p_weapon_kills, '{}'::jsonb)) loop
    if key = any(guns) then
      val := greatest(0, least(val::int, k - total));
      if val > 0 then
        wk := wk || jsonb_build_object(key, val);
        total := total + val;
      end if;
    end if;
  end loop;

  if coalesce(p_won, false) then bonus := 10 + floor(random() * 71)::int; end if;

  update public.profiles set
    kills = kills + k, deaths = deaths + d, headshots = headshots + hs, damage = damage + dmg,
    matches_played = matches_played + 1,
    matches_won = matches_won + (case when p_won then 1 else 0 end),
    rounds_won = rounds_won + rw,
    dm_wins = dm_wins + (case when p_won and p_mode = 'dm' then 1 else 0 end),
    weapon_kills = (
      select coalesce(jsonb_object_agg(g, coalesce((weapon_kills->>g)::int, 0) + coalesce((wk->>g)::int, 0)), '{}'::jsonb)
      from unnest(guns) as g
      where coalesce((weapon_kills->>g)::int, 0) + coalesce((wk->>g)::int, 0) > 0
    ),
    balance_cents = balance_cents + bonus,
    last_report = now()
  where id = me;

  return json_build_object('bonus_cents', bonus);
end $$;
revoke all on function public.report_match(text, boolean, int, int, int, int, int, jsonb) from public, anon;
grant execute on function public.report_match(text, boolean, int, int, int, int, int, jsonb) to authenticated;

-- ---------- friends, online status and game invites ----------
-- Friends are added by username and must accept. Only friends see each other's online status,
-- what they're doing and their stats. Invites carry a room code and expire after 3 minutes.
-- Nobody can read or change these tables directly: only through the functions below.
alter table public.profiles add column if not exists last_seen timestamptz;
alter table public.profiles add column if not exists activity  text;

create table if not exists public.friends (
  user_id    uuid not null references public.profiles(id) on delete cascade,   -- sent the request
  friend_id  uuid not null references public.profiles(id) on delete cascade,   -- received it
  accepted   boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);
alter table public.friends enable row level security;
revoke all on public.friends from anon, authenticated;

create table if not exists public.game_invites (
  id         bigserial primary key,
  from_id    uuid not null references public.profiles(id) on delete cascade,
  to_id      uuid not null references public.profiles(id) on delete cascade,
  code       text not null check (code ~ '^[A-Z0-9]{4,8}$'),
  created_at timestamptz not null default now()
);
alter table public.game_invites enable row level security;
revoke all on public.game_invites from anon, authenticated;

create or replace function public.are_friends(a uuid, b uuid) returns boolean
language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.friends
                 where accepted and ((user_id = a and friend_id = b) or (user_id = b and friend_id = a)));
$$;
revoke all on function public.are_friends(uuid, uuid) from public, anon, authenticated;

-- "I'm online": called every 20 s while the game is open. Returns friend requests and invites waiting for me.
create or replace function public.heartbeat(p_activity text) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not logged in'; end if;
  update public.profiles set last_seen = now(), activity = left(coalesce(p_activity, ''), 40) where id = me;
  delete from public.game_invites where created_at < now() - interval '10 minutes';
  return json_build_object(
    'requests', (select count(*) from public.friends where friend_id = me and not accepted),
    'invites', coalesce((
      select json_agg(json_build_object('id', i.id, 'from', p.username, 'code', i.code) order by i.id)
      from public.game_invites i join public.profiles p on p.id = i.from_id
      where i.to_id = me and i.created_at > now() - interval '3 minutes'), '[]'::json));
end $$;

-- Everyone on my friends list (and requests both ways), with status and stats for real friends.
create or replace function public.friend_list() returns json
language sql security definer set search_path = public stable as $$
  select coalesce(json_agg(row_to_json(x) order by x.state, x.online desc, lower(x.username)), '[]'::json) from (
    select p.id, p.username,
      case when f.accepted then 'friend' when f.user_id = auth.uid() then 'outgoing' else 'incoming' end as state,
      (f.accepted and p.last_seen > now() - interval '90 seconds') as online,
      case when f.accepted and p.last_seen > now() - interval '90 seconds' then p.activity end as activity,
      case when f.accepted then p.last_seen end as last_seen,
      case when f.accepted then json_build_object(
        'kills', p.kills, 'deaths', p.deaths, 'headshots', p.headshots, 'damage', p.damage,
        'matches_played', p.matches_played, 'matches_won', p.matches_won, 'rounds_won', p.rounds_won,
        'dm_wins', p.dm_wins, 'weapon_kills', p.weapon_kills) end as stats
    from public.friends f
    join public.profiles p on p.id = case when f.user_id = auth.uid() then f.friend_id else f.user_id end
    where auth.uid() in (f.user_id, f.friend_id)
  ) x;
$$;

-- Send a friend request by username. If they already asked me, this accepts it.
create or replace function public.add_friend(p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); them uuid; row_ public.friends%rowtype;
begin
  if me is null then raise exception 'not logged in'; end if;
  select id into them from public.profiles where lower(username) = lower(trim(p_name));
  if them is null then raise exception 'No player is called "%".', trim(p_name); end if;
  if them = me then raise exception 'That''s you!'; end if;
  select * into row_ from public.friends where user_id = them and friend_id = me;
  if found then
    if row_.accepted then raise exception 'You''re already friends.'; end if;
    update public.friends set accepted = true where user_id = them and friend_id = me;
    return 'accepted';
  end if;
  select * into row_ from public.friends where user_id = me and friend_id = them;
  if found then
    if row_.accepted then raise exception 'You''re already friends.'; end if;
    raise exception 'Request already sent. Waiting for them to accept.';
  end if;
  if (select count(*) from public.friends where user_id = me and not accepted) >= 30 then
    raise exception 'Too many requests waiting. Cancel some first.';
  end if;
  insert into public.friends (user_id, friend_id) values (me, them);
  return 'sent';
end $$;

create or replace function public.answer_friend(p_other uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_accept then
    update public.friends set accepted = true where user_id = p_other and friend_id = auth.uid();
  else
    delete from public.friends where user_id = p_other and friend_id = auth.uid() and not accepted;
  end if;
end $$;

-- Unfriend, or cancel a request I sent.
create or replace function public.remove_friend(p_other uuid) returns void
language sql security definer set search_path = public as $$
  delete from public.friends
  where (user_id = auth.uid() and friend_id = p_other) or (user_id = p_other and friend_id = auth.uid());
  delete from public.game_invites
  where (from_id = auth.uid() and to_id = p_other) or (from_id = p_other and to_id = auth.uid());
$$;

create or replace function public.invite_friend(p_other uuid, p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not logged in'; end if;
  if not public.are_friends(me, p_other) then raise exception 'You can only invite friends.'; end if;
  delete from public.game_invites where from_id = me and to_id = p_other;
  insert into public.game_invites (from_id, to_id, code) values (me, p_other, upper(p_code));
end $$;

create or replace function public.dismiss_invite(p_id bigint) returns void
language sql security definer set search_path = public as $$
  delete from public.game_invites where id = p_id and to_id = auth.uid();
$$;

do $$
declare f text;
begin
  foreach f in array array['heartbeat(text)', 'friend_list()', 'add_friend(text)', 'answer_friend(uuid, boolean)',
                           'remove_friend(uuid)', 'invite_friend(uuid, text)', 'dismiss_invite(bigint)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------- chat between friends ----------
-- Only friends can message each other. Messages are deleted after 7 days (and when you unfriend).
-- At most 20 messages a minute, 200 characters each.
create table if not exists public.messages (
  id         bigserial primary key,
  from_id    uuid not null references public.profiles(id) on delete cascade,
  to_id      uuid not null references public.profiles(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 200),
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index if not exists messages_pair on public.messages (from_id, to_id, id);
create index if not exists messages_unread on public.messages (to_id) where read_at is null;
create index if not exists messages_age on public.messages (created_at);
alter table public.messages enable row level security;
revoke all on public.messages from anon, authenticated;

create or replace function public.send_message(p_to uuid, p_body text) returns bigint
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); b text := trim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g')); new_id bigint;
begin
  if me is null then raise exception 'not logged in'; end if;
  if not public.are_friends(me, p_to) then raise exception 'You can only message friends.'; end if;
  if b = '' then raise exception 'Type a message first.'; end if;
  if (select count(*) from public.messages where from_id = me and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Slow down: too many messages in a minute.';
  end if;
  delete from public.messages where created_at < now() - interval '7 days';
  insert into public.messages (from_id, to_id, body) values (me, p_to, left(b, 200)) returning id into new_id;
  return new_id;
end $$;

-- The last 100 messages with a friend (only newer than p_after if given). Marks theirs as read.
create or replace function public.chat_history(p_other uuid, p_after bigint default 0) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); res json;
begin
  if me is null then raise exception 'not logged in'; end if;
  select coalesce(json_agg(json_build_object('id', id, 'mine', from_id = me, 'body', body, 'at', created_at) order by id), '[]'::json)
    into res from (
      select * from public.messages
      where ((from_id = me and to_id = p_other) or (from_id = p_other and to_id = me))
        and id > coalesce(p_after, 0) and created_at > now() - interval '7 days'
      order by id desc limit 100) m;
  update public.messages set read_at = now() where from_id = p_other and to_id = me and read_at is null;
  return res;
end $$;

-- unread messages per friend: { "<friend id>": count }
create or replace function public.unread_counts() returns json
language sql security definer set search_path = public stable as $$
  select coalesce(json_object_agg(from_id, n), '{}'::json) from (
    select from_id, count(*) as n from public.messages
    where to_id = auth.uid() and read_at is null and created_at > now() - interval '7 days'
    group by from_id) u;
$$;

-- the newest unread messages to me (up to 5), so the game can show them during a match.
-- Does NOT mark them read: they stay unread until you open the chat.
create or replace function public.unread_latest() returns json
language sql security definer set search_path = public stable as $$
  select coalesce(json_agg(json_build_object('id', m.id, 'from', m.from_id, 'name', p.username, 'body', m.body) order by m.id), '[]'::json)
  from (select * from public.messages
        where to_id = auth.uid() and read_at is null and created_at > now() - interval '7 days'
        order by id desc limit 5) m
  join public.profiles p on p.id = m.from_id;
$$;
revoke all on function public.unread_latest() from public, anon, authenticated;

-- ---------- playtime (for the admin screen) ----------
-- Each heartbeat adds the time since the one before (at most 60 s, so a closed tab never counts) to the player's
-- playtime, to the day's total, and to whatever they were doing then. A gap of over 5 minutes starts a new session.
-- Only real time can be added: calling heartbeat faster never adds more than the clock has moved.
alter table public.profiles add column if not exists play_seconds    bigint  not null default 0;   -- game open
alter table public.profiles add column if not exists game_seconds    bigint  not null default 0;   -- in a game (not menu / lobby)
alter table public.profiles add column if not exists mode_seconds    jsonb   not null default '{}'::jsonb;   -- per activity
alter table public.profiles add column if not exists sessions        integer not null default 0;
alter table public.profiles add column if not exists session_start   timestamptz;
alter table public.profiles add column if not exists longest_session integer not null default 0;   -- seconds
alter table public.profiles add column if not exists device          text;                         -- phone / tablet / pc

create table if not exists public.play_days (
  user_id      uuid not null references public.profiles(id) on delete cascade,
  day          date not null,
  seconds      integer not null default 0,
  game_seconds integer not null default 0,
  primary key (user_id, day)
);
alter table public.play_days enable row level security;
revoke all on public.play_days from anon, authenticated;

-- the most players online at once, per day
create table if not exists public.online_peaks (
  day  date primary key,
  peak integer not null default 0,
  at   timestamptz
);
alter table public.online_peaks enable row level security;
revoke all on public.online_peaks from anon, authenticated;

-- heartbeat again, now also reporting unread messages (with the newest ones' text), saving the room code you're in
-- (friends see it and get a "Join" button, so they can jump into your game without an invite), counting playtime
-- and saving what kind of device you're on
alter table public.profiles add column if not exists room text;
drop function if exists public.heartbeat(text);
drop function if exists public.heartbeat(text, text);
create or replace function public.heartbeat(p_activity text, p_room text default null, p_device text default null) returns json
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  prev timestamptz; prev_act text; started timestamptz;
  gap double precision; secs int := 0; game_add int := 0; fresh boolean; n int;
begin
  if me is null then raise exception 'not logged in'; end if;
  select last_seen, activity, session_start into prev, prev_act, started from public.profiles where id = me;
  gap := extract(epoch from now() - prev);
  fresh := prev is null or started is null or gap > 300;
  if not fresh and gap > 0 then
    secs := least(60, round(gap))::int;
    prev_act := coalesce(nullif(prev_act, ''), 'Online');
    if prev_act not in ('In the menu', 'In a lobby', 'Online') then game_add := secs; end if;
  end if;
  update public.profiles set
    last_seen = now(), activity = left(coalesce(p_activity, ''), 40),
    room = case when upper(p_room) ~ '^[A-Z0-9]{4,8}$' then upper(p_room) end,
    device = case when p_device in ('phone', 'tablet', 'pc') then p_device else device end,
    play_seconds = play_seconds + secs,
    game_seconds = game_seconds + game_add,
    mode_seconds = case when secs > 0 and (mode_seconds ? prev_act or (select count(*) from jsonb_object_keys(mode_seconds)) < 40)
                        then mode_seconds || jsonb_build_object(prev_act, coalesce((mode_seconds->>prev_act)::bigint, 0) + secs)
                        else mode_seconds end,
    sessions = sessions + (case when fresh then 1 else 0 end),
    session_start = case when fresh then now() else session_start end,
    longest_session = case when fresh then longest_session
                           else greatest(longest_session, extract(epoch from now() - session_start)::int) end
  where id = me;
  if secs > 0 then
    insert into public.play_days (user_id, day, seconds, game_seconds) values (me, current_date, secs, game_add)
    on conflict (user_id, day) do update set seconds = play_days.seconds + excluded.seconds,
                                             game_seconds = play_days.game_seconds + excluded.game_seconds;
  end if;
  select count(*) into n from public.profiles where last_seen > now() - interval '90 seconds';
  insert into public.online_peaks (day, peak, at) values (current_date, n, now())
  on conflict (day) do update set peak = excluded.peak, at = excluded.at where online_peaks.peak < excluded.peak;
  if random() < 0.002 then delete from public.play_days where day < current_date - 400; end if;
  delete from public.game_invites where created_at < now() - interval '10 minutes';
  return json_build_object(
    'requests', (select count(*) from public.friends where friend_id = me and not accepted),
    'unread', public.unread_counts(),
    'latest', public.unread_latest(),
    'invites', coalesce((
      select json_agg(json_build_object('id', i.id, 'from', p.username, 'code', i.code) order by i.id)
      from public.game_invites i join public.profiles p on p.id = i.from_id
      where i.to_id = me and i.created_at > now() - interval '3 minutes'), '[]'::json));
end $$;

-- friend list again, now with the room code of online friends who are in a game
create or replace function public.friend_list() returns json
language sql security definer set search_path = public stable as $$
  select coalesce(json_agg(row_to_json(x) order by x.state, x.online desc, lower(x.username)), '[]'::json) from (
    select p.id, p.username,
      case when f.accepted then 'friend' when f.user_id = auth.uid() then 'outgoing' else 'incoming' end as state,
      (f.accepted and p.last_seen > now() - interval '90 seconds') as online,
      case when f.accepted and p.last_seen > now() - interval '90 seconds' then p.activity end as activity,
      case when f.accepted and p.last_seen > now() - interval '90 seconds' then p.room end as room,
      case when f.accepted then p.last_seen end as last_seen,
      case when f.accepted then json_build_object(
        'kills', p.kills, 'deaths', p.deaths, 'headshots', p.headshots, 'damage', p.damage,
        'matches_played', p.matches_played, 'matches_won', p.matches_won, 'rounds_won', p.rounds_won,
        'dm_wins', p.dm_wins, 'weapon_kills', p.weapon_kills) end as stats
    from public.friends f
    join public.profiles p on p.id = case when f.user_id = auth.uid() then f.friend_id else f.user_id end
    where auth.uid() in (f.user_id, f.friend_id)
  ) x;
$$;

-- unfriending also deletes your chat
create or replace function public.remove_friend(p_other uuid) returns void
language sql security definer set search_path = public as $$
  delete from public.friends
  where (user_id = auth.uid() and friend_id = p_other) or (user_id = p_other and friend_id = auth.uid());
  delete from public.game_invites
  where (from_id = auth.uid() and to_id = p_other) or (from_id = p_other and to_id = auth.uid());
  delete from public.messages
  where (from_id = auth.uid() and to_id = p_other) or (from_id = p_other and to_id = auth.uid());
$$;

do $$
declare f text;
begin
  foreach f in array array['send_message(uuid, text)', 'chat_history(uuid, bigint)', 'unread_counts()', 'heartbeat(text, text, text)', 'remove_friend(uuid)', 'friend_list()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------- the Backrooms: which level a player has unlocked ----------
-- 0 = only Level 0; 1 = has escaped Level 0, so Level 1 is unlocked. It follows the player to other devices.
-- It can only go up, and only through unlock_br_level() (players can't write the column themselves).
-- 1 = escaped Level 0 (Level 1 unlocked), 2 = escaped Level 1 (the Poolrooms unlocked), 3 = escaped the Poolrooms.
alter table public.profiles add column if not exists br_level integer not null default 0;

create or replace function public.unlock_br_level(p_level integer) returns integer
language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  if auth.uid() is null then raise exception 'not logged in'; end if;
  update public.profiles set br_level = greatest(br_level, least(greatest(coalesce(p_level, 0), 0), 3))
    where id = auth.uid() returning br_level into v;
  return coalesce(v, 0);
end $$;
revoke all on function public.unlock_br_level(integer) from public, anon;
grant execute on function public.unlock_br_level(integer) to authenticated;

-- ---------- admin view (read-only) ----------
-- Admins can see game-wide numbers and every player's stats and online status, to check for
-- problems. They can NOT see emails, passwords or what anyone wrote in chat, and they can't change anything.
-- The admins are whoever owns these usernames WHEN THIS FILE IS RUN: create the accounts first.
create table if not exists public.admins (
  user_id uuid primary key references public.profiles(id) on delete cascade
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;
-- The admin list is exactly these usernames: anyone else is removed from it each time this file runs.
delete from public.admins a using public.profiles p
  where p.id = a.user_id and lower(p.username) not in ('test123');
insert into public.admins (user_id)
  select id from public.profiles where lower(username) in ('test123')
  on conflict do nothing;

create or replace function public.is_admin() returns boolean
language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

create or replace function public.admin_overview() returns json
language plpgsql security definer set search_path = public stable as $$
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  return json_build_object(
    'players',          (select count(*) from public.profiles),
    'online_now',       (select count(*) from public.profiles where last_seen > now() - interval '90 seconds'),
    'in_game_now',      (select count(*) from public.profiles where last_seen > now() - interval '90 seconds'
                           and coalesce(activity, '') not in ('', 'In the menu', 'In a lobby')),
    'active_24h',       (select count(*) from public.profiles where last_seen > now() - interval '24 hours'),
    'active_7d',        (select count(*) from public.profiles where last_seen > now() - interval '7 days'),
    'active_30d',       (select count(*) from public.profiles where last_seen > now() - interval '30 days'),
    'new_24h',          (select count(*) from public.profiles where created_at > now() - interval '24 hours'),
    'new_7d',           (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'matches',          (select coalesce(sum(matches_played), 0) from public.profiles),
    'kills',            (select coalesce(sum(kills), 0) from public.profiles),
    'headshots',        (select coalesce(sum(headshots), 0) from public.profiles),
    'damage',           (select coalesce(sum(damage), 0) from public.profiles),
    'matches_24h',      (select count(*) from public.profiles where last_report > now() - interval '24 hours'),
    'friendships',      (select count(*) from public.friends where accepted),
    'pending_requests', (select count(*) from public.friends where not accepted),
    'invites_now',      (select count(*) from public.game_invites where created_at > now() - interval '3 minutes'),
    'messages_24h',     (select count(*) from public.messages where created_at > now() - interval '24 hours'),
    'messages_7d',      (select count(*) from public.messages where created_at > now() - interval '7 days'),
    'balance_total',    (select coalesce(sum(balance_cents), 0) from public.profiles),
    'db_mb',            round(pg_database_size(current_database()) / 1048576.0, 1),
    'activities',       (select coalesce(json_object_agg(a, n), '{}'::json) from (
                           select coalesce(nullif(activity, ''), 'Online') as a, count(*) as n from public.profiles
                           where last_seen > now() - interval '90 seconds' group by 1) x),
    -- playtime
    'play_total',       (select coalesce(sum(play_seconds), 0) from public.profiles),
    'game_total',       (select coalesce(sum(game_seconds), 0) from public.profiles),
    'play_today',       (select coalesce(sum(seconds), 0) from public.play_days where day = current_date),
    'play_7d',          (select coalesce(sum(seconds), 0) from public.play_days where day > current_date - 7),
    'sessions',         (select coalesce(sum(sessions), 0) from public.profiles),
    'longest_session',  (select coalesce(max(longest_session), 0) from public.profiles),
    'peak_today',       (select coalesce(max(peak), 0) from public.online_peaks where day = current_date),
    'peak_ever',        (select coalesce(max(peak), 0) from public.online_peaks),
    'peak_ever_day',    (select day from public.online_peaks order by peak desc, day desc limit 1),
    'modes',            (select coalesce(json_object_agg(k, v), '{}'::json) from (
                           select e.key as k, sum(e.value::bigint) as v from public.profiles p, jsonb_each_text(p.mode_seconds) e
                           group by e.key) x),
    'devices',          (select coalesce(json_object_agg(d, n), '{}'::json) from (
                           select coalesce(device, 'unknown') as d, count(*) as n from public.profiles
                           where last_seen > now() - interval '30 days' group by 1) x),
    'br_levels',        (select coalesce(json_object_agg(l, n), '{}'::json) from (
                           select br_level as l, count(*) as n from public.profiles group by 1) x),
    'push_devices',     (select count(*) from public.push_subs),
    'push_players',     (select count(distinct user_id) from public.push_subs),
    'days',             (select coalesce(json_agg(json_build_object('day', d.day, 'seconds', coalesce(s.seconds, 0),
                                   'players', coalesce(s.players, 0), 'peak', coalesce(k.peak, 0),
                                   'new', (select count(*) from public.profiles p where p.created_at::date = d.day)) order by d.day), '[]'::json)
                         from (select (current_date - g)::date as day from generate_series(0, 29) g) d
                         left join (select day, sum(seconds) as seconds, count(*) as players from public.play_days
                                    where day > current_date - 30 group by day) s on s.day = d.day
                         left join public.online_peaks k on k.day = d.day),
    'checked_at',       now());
end $$;

-- Every player (newest activity first), up to 500.
create or replace function public.admin_players() returns json
language plpgsql security definer set search_path = public stable as $$
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  return (select coalesce(json_agg(row_to_json(x)), '[]'::json) from (
    select p.username, p.created_at, p.last_seen,
      (p.last_seen > now() - interval '90 seconds') as online,
      case when p.last_seen > now() - interval '90 seconds' then p.activity end as activity,
      case when p.last_seen > now() - interval '90 seconds' then p.room end as room,
      case when p.last_seen > now() - interval '90 seconds' then extract(epoch from now() - p.session_start)::int end as session_now,
      p.kills, p.deaths, p.headshots, p.damage, p.matches_played, p.matches_won, p.rounds_won, p.dm_wins,
      p.weapon_kills, p.balance_cents, p.last_report, p.br_level,
      p.play_seconds, p.game_seconds, p.mode_seconds, p.sessions, p.longest_session, p.device,
      (select coalesce(sum(d.seconds), 0) from public.play_days d where d.user_id = p.id and d.day = current_date) as play_today,
      (select coalesce(sum(d.seconds), 0) from public.play_days d where d.user_id = p.id and d.day > current_date - 7) as play_7d,
      (select count(*) from public.play_days d where d.user_id = p.id) as days_played,
      (select count(*) from public.push_subs s where s.user_id = p.id) as push_devices,
      (select count(*) from public.friends f where f.accepted and p.id in (f.user_id, f.friend_id)) as friends,
      (select count(*) from public.messages m where m.from_id = p.id and m.created_at > now() - interval '7 days') as messages_7d,
      exists (select 1 from public.admins a where a.user_id = p.id) as admin
    from public.profiles p
    order by p.last_seen desc nulls last, p.created_at desc
    limit 500) x);
end $$;

-- One player in detail: playtime per day (last 30 days) and their friends (names only, never chat text).
create or replace function public.admin_player(p_username text) returns json
language plpgsql security definer set search_path = public stable as $$
declare uid uuid;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  select id into uid from public.profiles where lower(username) = lower(trim(p_username));
  if uid is null then raise exception 'No player is called "%".', p_username; end if;
  return json_build_object(
    'days', (select coalesce(json_agg(json_build_object('day', d.day, 'seconds', coalesce(s.seconds, 0),
                    'game', coalesce(s.game_seconds, 0)) order by d.day), '[]'::json)
             from (select (current_date - g)::date as day from generate_series(0, 29) g) d
             left join public.play_days s on s.user_id = uid and s.day = d.day),
    'first_day', (select min(day) from public.play_days where user_id = uid),
    'friends', (select coalesce(json_agg(json_build_object('name', p.username,
                       'online', p.last_seen > now() - interval '90 seconds') order by lower(p.username)), '[]'::json)
                from public.friends f
                join public.profiles p on p.id = case when f.user_id = uid then f.friend_id else f.user_id end
                where f.accepted and uid in (f.user_id, f.friend_id)),
    'requests_out', (select count(*) from public.friends where user_id = uid and not accepted),
    'requests_in',  (select count(*) from public.friends where friend_id = uid and not accepted),
    'messages_total', (select count(*) from public.messages where from_id = uid));
end $$;

do $$
declare f text;
begin
  foreach f in array array['is_admin()', 'admin_overview()', 'admin_players()', 'admin_player(text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------- username-only accounts + owner password reset ----------
-- Players sign up with a username and password only; the game gives Supabase a made-up email
-- (name@players.siteline.invalid) that never receives mail, so "Confirm email" must be OFF.
-- Anyone who signed up while it was still on gets confirmed here.
update auth.users set email_confirmed_at = now()
  where email like '%@players.siteline.invalid' and email_confirmed_at is null;

-- Reset a player's password. ONLY you can run this, here in the SQL Editor
-- (players and admin accounts can't). Replace the name and the temporary password, then Run:
--     select public.owner_reset_password('PlayerName', 'temporary123');
-- Tell the player the temporary password; they log in and press "Change password".
create extension if not exists pgcrypto with schema extensions;
create or replace function public.owner_reset_password(p_username text, p_password text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid; uname text;
begin
  if char_length(coalesce(p_password, '')) < 6 then raise exception 'Use a temporary password of at least 6 characters.'; end if;
  select id, username into uid, uname from public.profiles where lower(username) = lower(trim(p_username));
  if uid is null then raise exception 'No player is called "%".', trim(p_username); end if;
  update auth.users
    set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
        email_confirmed_at = coalesce(email_confirmed_at, now()),
        updated_at = now()
    where id = uid;
  return format('Password reset for %s. Tell them the temporary password; they log in and press "Change password".', uname);
end $$;
revoke all on function public.owner_reset_password(text, text) from public, anon, authenticated;

-- ---------- notifications on phones / iPads (friend messages + game invites) ----------
-- A device that switched notifications on saves its "subscription" here (push_save). Right after a friend's
-- message or invite is saved, a trigger tells the Supabase function `push` (push-function.js, set up once:
-- see SUPABASE.md "Notifications"), which sends the notification to the receiver's devices.
-- Nobody can read these tables directly. A failing notification never stops a message or invite from going through.
do $$ begin
  create extension if not exists pg_net with schema extensions;
exception when others then
  raise notice 'Could not turn on pg_net (needed for notifications): %. Turn it on under Database > Extensions.', sqlerrm;
end $$;

create table if not exists public.push_subs (
  endpoint   text primary key,                                              -- the device's own address at Apple / Google / Mozilla
  user_id    uuid not null references public.profiles(id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user on public.push_subs (user_id);
alter table public.push_subs enable row level security;
revoke all on public.push_subs from anon, authenticated;

-- the sender's key pair (the function makes it itself the first time; only the function can read it)
create table if not exists public.push_keys (
  id          int primary key default 1 check (id = 1),
  public_key  text not null,
  private_jwk text not null
);
alter table public.push_keys enable row level security;
revoke all on public.push_keys from anon, authenticated;

alter table public.messages     add column if not exists pushed_at timestamptz;
alter table public.game_invites add column if not exists pushed_at timestamptz;

create or replace function public.push_save(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not logged in'; end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = ''
     or length(p_p256dh) > 200 or length(p_auth) > 100 then
    raise exception 'That device can''t get notifications.';
  end if;
  -- a device belongs to whoever saved it last (a second account on the same iPad takes it over)
  insert into public.push_subs (endpoint, user_id, p256dh, auth) values (p_endpoint, me, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  -- at most 5 devices per account: the oldest go
  delete from public.push_subs where user_id = me and endpoint in (
    select endpoint from public.push_subs where user_id = me order by created_at desc offset 5);
end $$;

create or replace function public.push_remove(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from public.push_subs where endpoint = p_endpoint and user_id = auth.uid();
$$;

do $$
declare f text;
begin
  foreach f in array array['push_save(text, text, text)', 'push_remove(text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- after a message / invite is saved: if the receiver has a device signed up, ask the function to send it.
-- (The address below is this project's function. If you ever move to another Supabase project, change it.)
create or replace function public.push_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if exists (select 1 from public.push_subs where user_id = new.to_id) then
      perform net.http_post(
        url := 'https://jignmwagssltldjbswgq.supabase.co/functions/v1/push',
        body := jsonb_build_object('kind', tg_argv[0], 'id', new.id),
        headers := '{"Content-Type": "application/json"}'::jsonb);
    end if;
  exception when others then
    null;   -- no notification is never a reason to lose the message
  end;
  return new;
end $$;
revoke all on function public.push_after_insert() from public, anon, authenticated;

drop trigger if exists push_after_message on public.messages;
create trigger push_after_message after insert on public.messages
  for each row execute function public.push_after_insert('msg');
drop trigger if exists push_after_invite on public.game_invites;
create trigger push_after_invite after insert on public.game_invites
  for each row execute function public.push_after_insert('invite');

-- ---------- FPV drone leaderboard (v7.1) ----------
-- Best lap on each race circuit (the game sends your best lap when a race ends), and Laser Drones (online
-- matches without bots: matches won, rounds won, kills). Anyone can READ the boards (guests too); only a
-- logged-in player can add their own result, and only through these functions.
create table if not exists public.drone_laps (
  user_id uuid not null references public.profiles(id) on delete cascade,
  map     text not null check (map ~ '^[a-z0-9_]{1,24}$'),
  best_ms integer not null check (best_ms > 0),
  at      timestamptz not null default now(),
  primary key (user_id, map)
);
alter table public.drone_laps enable row level security;
revoke all on public.drone_laps from anon, authenticated;

create table if not exists public.drone_laser (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  matches    integer not null default 0,
  wins       integer not null default 0,
  rounds_won integer not null default 0,
  kills      integer not null default 0,
  last_at    timestamptz
);
alter table public.drone_laser enable row level security;
revoke all on public.drone_laser from anon, authenticated;

-- a new best lap (ms). Laps under 4 s can't be real on any circuit. Returns your best and your place.
create or replace function public.drone_lap(p_map text, p_ms integer) returns json
language plpgsql security definer set search_path = public as $$
declare v integer; r integer;
begin
  if auth.uid() is null then raise exception 'not logged in'; end if;
  if p_map is null or p_map !~ '^[a-z0-9_]{1,24}$' then raise exception 'bad map'; end if;
  if p_ms is null or p_ms < 4000 or p_ms > 3600000 then raise exception 'bad time'; end if;
  insert into public.drone_laps (user_id, map, best_ms) values (auth.uid(), p_map, p_ms)
    on conflict (user_id, map) do update set best_ms = least(drone_laps.best_ms, excluded.best_ms),
      at = case when excluded.best_ms < drone_laps.best_ms then now() else drone_laps.at end;
  select best_ms into v from public.drone_laps where user_id = auth.uid() and map = p_map;
  select count(*) + 1 into r from public.drone_laps where map = p_map and best_ms < v;
  return json_build_object('best', v, 'rank', r);
end $$;
revoke all on function public.drone_lap(text, integer) from public, anon;
grant execute on function public.drone_lap(text, integer) to authenticated;

-- one finished online Laser Drones match (at most one a minute; numbers kept to what a match can hold)
create or replace function public.drone_laser_report(p_won boolean, p_rounds integer, p_kills integer) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not logged in'; end if;
  if exists (select 1 from public.drone_laser where user_id = auth.uid() and last_at > now() - interval '60 seconds') then return; end if;
  insert into public.drone_laser (user_id, matches, wins, rounds_won, kills, last_at)
    values (auth.uid(), 1, case when p_won then 1 else 0 end, least(greatest(coalesce(p_rounds, 0), 0), 8), least(greatest(coalesce(p_kills, 0), 0), 40), now())
    on conflict (user_id) do update set matches = drone_laser.matches + 1, wins = drone_laser.wins + excluded.wins,
      rounds_won = drone_laser.rounds_won + excluded.rounds_won, kills = drone_laser.kills + excluded.kills, last_at = now();
end $$;
revoke all on function public.drone_laser_report(boolean, integer, integer) from public, anon;
grant execute on function public.drone_laser_report(boolean, integer, integer) to authenticated;

-- a board: p_map = a circuit's id (best laps, fastest first) or 'laser' (most wins, then kills). The top 25
-- usernames and numbers, plus your own line (when logged in) even if you are further down.
create or replace function public.drone_board(p_map text) returns json
language plpgsql security definer set search_path = public stable as $$
declare top json; mine json;
begin
  if p_map = 'laser' then
    select coalesce(json_agg(t), '[]'::json) into top from (
      select p.username as name, l.wins, l.rounds_won as rounds, l.kills, l.matches
      from public.drone_laser l join public.profiles p on p.id = l.user_id
      order by l.wins desc, l.kills desc, l.matches asc limit 25) t;
    if auth.uid() is not null then
      select json_build_object('name', p.username, 'wins', l.wins, 'rounds', l.rounds_won, 'kills', l.kills, 'matches', l.matches,
        'rank', (select count(*) + 1 from public.drone_laser o where o.wins > l.wins or (o.wins = l.wins and o.kills > l.kills)))
        into mine from public.drone_laser l join public.profiles p on p.id = l.user_id where l.user_id = auth.uid();
    end if;
  else
    select coalesce(json_agg(t), '[]'::json) into top from (
      select p.username as name, d.best_ms as ms, d.at
      from public.drone_laps d join public.profiles p on p.id = d.user_id
      where d.map = p_map order by d.best_ms asc, d.at asc limit 25) t;
    if auth.uid() is not null then
      select json_build_object('name', p.username, 'ms', d.best_ms,
        'rank', (select count(*) + 1 from public.drone_laps o where o.map = p_map and o.best_ms < d.best_ms))
        into mine from public.drone_laps d join public.profiles p on p.id = d.user_id where d.user_id = auth.uid() and d.map = p_map;
    end if;
  end if;
  return json_build_object('top', top, 'me', mine);
end $$;
revoke all on function public.drone_board(text) from public;
grant execute on function public.drone_board(text) to anon, authenticated;

-- ---------- Kingdoms: account stats (no leaderboard) ----------
-- Added after an online match (never Practice): matches, wins, enemy troops killed, own troops lost, buildings built,
-- enemy buildings destroyed. Only through kd_report() (players can't write the columns), at most once every 2 minutes,
-- every number clamped to what one 20-minute match could give.
alter table public.profiles add column if not exists kd_matches integer not null default 0;
alter table public.profiles add column if not exists kd_wins    integer not null default 0;
alter table public.profiles add column if not exists kd_kills   integer not null default 0;
alter table public.profiles add column if not exists kd_lost    integer not null default 0;
alter table public.profiles add column if not exists kd_built   integer not null default 0;
alter table public.profiles add column if not exists kd_wrecked integer not null default 0;
alter table public.profiles add column if not exists kd_last    timestamptz;

create or replace function public.kd_report(p_won boolean, p_kills integer, p_lost integer, p_built integer, p_wrecked integer) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not logged in'; end if;
  update public.profiles set
    kd_matches = kd_matches + 1,
    kd_wins    = kd_wins + case when p_won then 1 else 0 end,
    kd_kills   = kd_kills + least(greatest(coalesce(p_kills, 0), 0), 2000),
    kd_lost    = kd_lost + least(greatest(coalesce(p_lost, 0), 0), 2000),
    kd_built   = kd_built + least(greatest(coalesce(p_built, 0), 0), 400),
    kd_wrecked = kd_wrecked + least(greatest(coalesce(p_wrecked, 0), 0), 400),
    kd_last    = now()
  where id = auth.uid() and (kd_last is null or kd_last < now() - interval '120 seconds');
end $$;
revoke all on function public.kd_report(boolean, integer, integer, integer, integer) from public, anon;
grant execute on function public.kd_report(boolean, integer, integer, integer, integer) to authenticated;

-- Board Games (v8.5): games played / won per game, online games only (never Practice or games with a bot).
-- Only through bg_report() (players can't write the columns), at most once every 20 seconds.
-- p_game: 'chess', 'check' (checkers), 'c4' (Connect 4), 'ships' (Battleship), 'estates'.
alter table public.profiles add column if not exists bg_chess_played   integer not null default 0;
alter table public.profiles add column if not exists bg_chess_won      integer not null default 0;
alter table public.profiles add column if not exists bg_check_played   integer not null default 0;
alter table public.profiles add column if not exists bg_check_won      integer not null default 0;
alter table public.profiles add column if not exists bg_c4_played      integer not null default 0;
alter table public.profiles add column if not exists bg_c4_won         integer not null default 0;
alter table public.profiles add column if not exists bg_ships_played   integer not null default 0;
alter table public.profiles add column if not exists bg_ships_won      integer not null default 0;
alter table public.profiles add column if not exists bg_estates_played integer not null default 0;
alter table public.profiles add column if not exists bg_estates_won    integer not null default 0;
alter table public.profiles add column if not exists bg_draws          integer not null default 0;
alter table public.profiles add column if not exists bg_last           timestamptz;
create or replace function public.bg_report(p_game text, p_won boolean, p_draw boolean) returns void
language plpgsql security definer set search_path = public as $$
declare w integer := case when p_won and not coalesce(p_draw, false) then 1 else 0 end;
begin
  if auth.uid() is null then raise exception 'not logged in'; end if;
  if p_game not in ('chess', 'check', 'c4', 'ships', 'estates') then return; end if;
  update public.profiles set
    bg_chess_played   = bg_chess_played   + case when p_game = 'chess'   then 1 else 0 end,
    bg_chess_won      = bg_chess_won      + case when p_game = 'chess'   then w else 0 end,
    bg_check_played   = bg_check_played   + case when p_game = 'check'   then 1 else 0 end,
    bg_check_won      = bg_check_won      + case when p_game = 'check'   then w else 0 end,
    bg_c4_played      = bg_c4_played      + case when p_game = 'c4'      then 1 else 0 end,
    bg_c4_won         = bg_c4_won         + case when p_game = 'c4'      then w else 0 end,
    bg_ships_played   = bg_ships_played   + case when p_game = 'ships'   then 1 else 0 end,
    bg_ships_won      = bg_ships_won      + case when p_game = 'ships'   then w else 0 end,
    bg_estates_played = bg_estates_played + case when p_game = 'estates' then 1 else 0 end,
    bg_estates_won    = bg_estates_won    + case when p_game = 'estates' then w else 0 end,
    bg_draws          = bg_draws + case when coalesce(p_draw, false) then 1 else 0 end,
    bg_last           = now()
  where id = auth.uid() and (bg_last is null or bg_last < now() - interval '20 seconds');
end $$;
revoke all on function public.bg_report(text, boolean, boolean) from public, anon;
grant execute on function public.bg_report(text, boolean, boolean) to authenticated;

-- Estates (v8.8): games played / won / finished in the top 3, online games only (never Practice or games with bots).
-- Only through es_report() (players can't write the columns), at most once every 60 seconds. No leaderboard.
alter table public.profiles add column if not exists es_played integer not null default 0;
alter table public.profiles add column if not exists es_won    integer not null default 0;
alter table public.profiles add column if not exists es_podium integer not null default 0;
alter table public.profiles add column if not exists es_last   timestamptz;
create or replace function public.es_report(p_won boolean, p_rank integer) returns void
language plpgsql security definer set search_path = public as $$
declare r integer := least(greatest(coalesce(p_rank, 6), 1), 6);
begin
  if auth.uid() is null then raise exception 'not logged in'; end if;
  update public.profiles set
    es_played = es_played + 1,
    es_won    = es_won + case when coalesce(p_won, false) and r = 1 then 1 else 0 end,
    es_podium = es_podium + case when r <= 3 then 1 else 0 end,
    es_last   = now()
  where id = auth.uid() and (es_last is null or es_last < now() - interval '60 seconds');
end $$;
revoke all on function public.es_report(boolean, integer) from public, anon;
grant execute on function public.es_report(boolean, integer) to authenticated;
