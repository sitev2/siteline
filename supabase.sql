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
  balance_cents  integer not null default 0,             -- 25–100 cents per reported match; buys cases (earn-only)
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
-- headshots can't exceed kills, only known gun names count.
-- Every reported match pays 25 cents to $1.00 into the balance, worked out here from the capped numbers
-- (never sent by the game): 25 for playing, + 25 for a win, + 2 a kill (up to 10 kills = 20),
-- + 1 per 100 damage (up to 1500 = 15), + 2 a headshot (up to 3 = 6), + 1 a round won (up to 9 = 9; deathmatch has
-- no rounds, so there kills 11–19 count 1 each instead), at most 100. Blend In ('hd') pays the same way: a catch as the hunter
-- counts as a kill, a round survived as a round won; it has no damage or headshots and leaves the shooter stats alone. The balance is earn-only: it buys cases
-- (see "gun skins and cases" at the end), is never bought with real money and is never cashed out.
-- Carts vs Drones ('cd') pays the same way (kills = carts blown up, damage = blast damage, rounds = rounds won, up to 6;
-- no headshots) but only adds to its own counters below, never to the shooter stats.
alter table public.profiles add column if not exists cd_played  integer not null default 0;
alter table public.profiles add column if not exists cd_won     integer not null default 0;
alter table public.profiles add column if not exists cd_wrecked integer not null default 0;
alter table public.profiles add column if not exists cd_lost    integer not null default 0;
create or replace function public.report_match(
  p_mode text, p_won boolean, p_kills int, p_deaths int, p_headshots int, p_damage int, p_rounds_won int, p_weapon_kills jsonb
) returns json
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  prof public.profiles%rowtype;
  k int; d int; hs int; dmg int; rw int; bonus int := 0; bal int;
  wk jsonb := '{}'::jsonb; key text; val int; total int := 0;
  guns text[] := array['glock','usp','tec9','deagle','mac10','mp9','mag7','xm1014','galil','ak47','m4a4','m4a1s','ssg08','awp'];
begin
  if me is null then raise exception 'not logged in'; end if;
  select * into prof from public.profiles where id = me for update;
  if not found then raise exception 'no profile'; end if;
  if prof.last_report is not null and prof.last_report > now() - interval '2 minutes' then
    raise exception 'Too soon: one match report every 2 minutes';
  end if;
  if p_mode not in ('wingman', 'dm', 'cd', 'hd') then raise exception 'unknown mode'; end if;

  k   := greatest(0, least(coalesce(p_kills, 0), 60));
  d   := greatest(0, least(coalesce(p_deaths, 0), 60));
  hs  := case when p_mode = 'cd' then 0 else greatest(0, least(coalesce(p_headshots, 0), k)) end;
  dmg := greatest(0, least(coalesce(p_damage, 0), 9000));
  rw  := case when p_mode in ('wingman', 'hd') then greatest(0, least(coalesce(p_rounds_won, 0), 9))
              when p_mode = 'cd' then greatest(0, least(coalesce(p_rounds_won, 0), 6)) else 0 end;

  -- Blend In: only the payout (25 + 25 a win + 2 a catch (≤ 10) + 1 a round survived (≤ 9)); the shooter stats stay as they are
  if p_mode = 'hd' then
    bonus := 25 + case when coalesce(p_won, false) then 25 else 0 end + least(k, 10) * 2 + least(rw, 9);
    bonus := greatest(25, least(bonus, 100));
    update public.profiles set balance_cents = balance_cents + bonus, last_report = now()
    where id = me returning balance_cents into bal;
    return json_build_object('bonus_cents', bonus, 'balance_cents', bal);
  end if;

  for key, val in select * from jsonb_each_text(case when p_mode = 'cd' then '{}'::jsonb else coalesce(p_weapon_kills, '{}'::jsonb) end) loop
    if key = any(guns) then
      val := greatest(0, least(val::int, k - total));
      if val > 0 then
        wk := wk || jsonb_build_object(key, val);
        total := total + val;
      end if;
    end if;
  end loop;

  -- the payout (cents): see the note above
  bonus := 25
    + case when coalesce(p_won, false) then 25 else 0 end
    + least(k, 10) * 2
    + least(dmg / 100, 15)
    + least(hs, 3) * 2
    + case when p_mode in ('wingman', 'cd') then least(rw, 9) else least(greatest(k - 10, 0), 9) end;
  bonus := greatest(25, least(bonus, 100));

  -- Carts vs Drones: its own counters and the payout, nothing else
  if p_mode = 'cd' then
    update public.profiles set
      cd_played = cd_played + 1, cd_won = cd_won + (case when p_won then 1 else 0 end),
      cd_wrecked = cd_wrecked + k, cd_lost = cd_lost + d,
      balance_cents = balance_cents + bonus, last_report = now()
    where id = me
    returning balance_cents into bal;
    return json_build_object('bonus_cents', bonus, 'balance_cents', bal);
  end if;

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
  where id = me
  returning balance_cents into bal;

  return json_build_object('bonus_cents', bonus, 'balance_cents', bal);
end $$;
revoke all on function public.report_match(text, boolean, int, int, int, int, int, jsonb) from public, anon;
grant execute on function public.report_match(text, boolean, int, int, int, int, int, jsonb) to authenticated;

-- ---------- money for every other finished game (owner's request, v10.5) ----------
-- Every mode pays something now, Practice and games against bots too: whatever report_match above doesn't cover
-- (Practice / bot games of any mode, the Backrooms, Minigames, Volleyball, drones, Deathrun, Kingdoms, Board Games,
-- Estates…) calls earn_play when the game ends. Money only: no stats change. 25 cents for playing + 25 for a win
-- + up to 25 for how well you did there (the game sends a few points, capped here), so 25 to 75 cents; at most one
-- every 2 minutes (its own clock, so an online match's report is never refused because of it). Earn-only as always.
alter table public.profiles add column if not exists last_earn timestamptz;
create or replace function public.earn_play(p_mode text, p_won boolean, p_points integer) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); prev timestamptz; bonus integer; bal integer;
begin
  if me is null then raise exception 'not logged in'; end if;
  if p_mode is null or p_mode not in ('wingman', 'dm', 'br', 'mg', 'vb', 'fpv', 'race', 'lz', 'cd', 'dr', 'kd', 'bg', 'es', 'hd') then
    raise exception 'unknown mode';
  end if;
  select last_earn into prev from public.profiles where id = me for update;
  if not found then raise exception 'no profile'; end if;
  if prev is not null and prev > now() - interval '2 minutes' then raise exception 'Too soon: one game''s money every 2 minutes'; end if;
  bonus := 25 + case when coalesce(p_won, false) then 25 else 0 end + greatest(0, least(coalesce(p_points, 0), 25));
  bonus := greatest(25, least(bonus, 75));
  update public.profiles set balance_cents = balance_cents + bonus, last_earn = now() where id = me returning balance_cents into bal;
  return json_build_object('bonus_cents', bonus, 'balance_cents', bal);
end $$;
revoke all on function public.earn_play(text, boolean, integer) from public, anon;
grant execute on function public.earn_play(text, boolean, integer) to authenticated;

-- ---------- daily reward, a login streak (owner's request, v10.6) ----------
-- Once a UTC day a logged-in player collects a little money. Coming back the next day adds 1 to the streak; missing a
-- day starts it again at 1. Days 1-6 of each week pay 10, 15, 20, 25, 30, 40 cents; every 7th day (7, 14, 21...) pays
-- a big one: $1.00 on day 7, $1.50 on day 14, $2.00 on day 21, $2.50 from day 28 on. v10.7: all x2.5 (owner's request),
-- rounded to the cent: 25, 38, 50, 63, 75, 100 cents, then $2.50 / $3.75 / $5.00 / $6.25. Earn-only as always.
alter table public.profiles add column if not exists daily_streak integer not null default 0;
alter table public.profiles add column if not exists daily_last date;
create or replace function public.daily_amount(p_day integer) returns integer
language sql immutable set search_path = public as $$
  select round(2.5 * case when p_day % 7 = 0 then least(250, 50 + 50 * (p_day / 7))
              else (array[10, 15, 20, 25, 30, 40])[p_day % 7] end)::integer
$$;
create or replace function public.claim_daily() returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); today date := (now() at time zone 'utc')::date; last date; st integer; bonus integer; bal integer;
begin
  if me is null then raise exception 'not logged in'; end if;
  select daily_last, daily_streak, balance_cents into last, st, bal from public.profiles where id = me for update;
  if not found then raise exception 'no profile'; end if;
  if last = today then
    return json_build_object('claimed', false, 'streak', st, 'balance_cents', bal);
  end if;
  st := case when last = today - 1 then st + 1 else 1 end;
  bonus := public.daily_amount(st);
  update public.profiles set daily_streak = st, daily_last = today, balance_cents = balance_cents + bonus
    where id = me returning balance_cents into bal;
  return json_build_object('claimed', true, 'streak', st, 'bonus_cents', bonus, 'balance_cents', bal);
end $$;
revoke all on function public.claim_daily() from public, anon;
grant execute on function public.claim_daily() to authenticated;
revoke all on function public.daily_amount(integer) from public, anon;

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

-- ---------- admin cheat panel (owner's request) ----------
-- The in-game admin panel (adminpanel.js: wall hack, aim assist, infinite ammo, no recoil, god mode, speed) is only for
-- the accounts in public.admins above. When someone joins a room, the room's host gives their seat a random one-time code.
-- Only an admin can register that code here (admin_claim); the host then asks admin_check, which answers true once for
-- a code an admin registered in the last 10 minutes, and deletes it. Nothing a player's page says about itself counts.
create table if not exists public.admin_proofs (
  nonce   text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  at      timestamptz not null default now()
);
alter table public.admin_proofs enable row level security;
revoke all on public.admin_proofs from anon, authenticated;

create or replace function public.admin_claim(p_nonce text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  if p_nonce is null or p_nonce !~ '^[a-z0-9]{24}$' then raise exception 'bad code'; end if;
  delete from public.admin_proofs where at < now() - interval '10 minutes';
  insert into public.admin_proofs (nonce, user_id) values (p_nonce, auth.uid()) on conflict (nonce) do nothing;
  return true;
end $$;
revoke all on function public.admin_claim(text) from public, anon;
grant execute on function public.admin_claim(text) to authenticated;

create or replace function public.admin_check(p_nonce text) returns boolean
language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  if p_nonce is null or p_nonce !~ '^[a-z0-9]{24}$' then return false; end if;
  with d as (
    delete from public.admin_proofs where nonce = p_nonce and at > now() - interval '10 minutes' returning user_id
  ) select exists (select 1 from d join public.admins a on a.user_id = d.user_id) into ok;
  return coalesce(ok, false);
end $$;
revoke all on function public.admin_check(text) from public;
grant execute on function public.admin_check(text) to anon, authenticated;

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

-- ---------- gun skins and cases ----------
-- The money is the balance players already have (profiles.balance_cents, from report_match above): earn-only, never
-- bought with real money and never cashed out. Running this file again leaves every balance exactly as it is.
-- Every case costs its price_cents of that balance (50 = $0.50). Buying, opening (the roll) and equipping all happen
-- in the functions below, never in the browser: players can't write any of these tables directly.
-- The catalogue here is a copy of skins.js in the game (ids, guns, names, rarities, odds, prices, what is in each
-- case): change both together (node check_skins.mjs compares them). The looks themselves live in skins.js / skinfx.js.
-- Trading (friends swap skins and unopened cases; never balance) is at the end. Room for later (not built yet):
-- gambling would spend the same balance through new functions like these.

-- rarity tiers: weight = chance out of the case's total (a case without a tier shares its chance out over the rest)
create table if not exists public.skin_rarities (
  id     text primary key,
  rank   integer not null,
  weight integer not null check (weight >= 0)
);
create table if not exists public.skin_cases (
  id          text primary key,
  name        text not null,
  price_cents integer not null check (price_cents > 0),
  active      boolean not null default true          -- false = no longer sold (owned ones can still be opened)
);
-- a rare case: only this many for sale each week (Monday 00:00 UTC), for the whole game, first come first served;
-- null = an ordinary case in the daily rotation
alter table public.skin_cases add column if not exists weekly integer check (weekly is null or weekly > 0);
create table if not exists public.skin_weekly_sales (
  case_id text not null references public.skin_cases(id) on delete cascade,
  week    date not null,                               -- the Monday (UTC) the week starts
  n       integer not null default 0,                  -- sold that week
  primary key (case_id, week)
);
alter table public.skin_weekly_sales enable row level security;
revoke all on public.skin_weekly_sales from anon, authenticated;
create table if not exists public.skin_catalog (
  id     text primary key,
  gun    text not null,
  name   text not null,
  rarity text not null references public.skin_rarities(id),
  active boolean not null default true               -- false = no longer in any case (owned ones stay)
);
create table if not exists public.skin_case_items (
  case_id text not null references public.skin_cases(id) on delete cascade,
  skin_id text not null references public.skin_catalog(id) on delete cascade,
  primary key (case_id, skin_id)
);

-- what each player owns: unopened cases (a count per case), skins (one row each), and the skin equipped on each gun
create table if not exists public.skin_owned_cases (
  user_id uuid not null references public.profiles(id) on delete cascade,
  case_id text not null references public.skin_cases(id),
  n       integer not null default 0 check (n >= 0),
  primary key (user_id, case_id)
);
create table if not exists public.skin_items (
  id         bigserial primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  skin_id    text not null references public.skin_catalog(id),
  seed       integer not null default 0,             -- 0–999, rolled with the skin: for patterns in the real designs
  source     text not null default 'case',           -- 'case:<id>' (later perhaps 'trade')
  created_at timestamptz not null default now()
);
create index if not exists skin_items_user on public.skin_items (user_id, id);
create table if not exists public.skin_loadout (
  user_id uuid not null references public.profiles(id) on delete cascade,
  gun     text not null,
  item_id bigint not null references public.skin_items(id) on delete cascade,
  primary key (user_id, gun)
);
-- every buy and every case opened, with the balance after it (for checking problems, and for trading later)
create table if not exists public.skin_log (
  id            bigserial primary key,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  kind          text not null check (kind in ('buy', 'open', 'trade')),
  case_id       text,
  cents         integer not null default 0,           -- balance spent
  item_id       bigint,                                -- the skin a case gave
  trade_id      bigint,                                -- the trade (kind 'trade': one row for each side)
  balance_after integer,
  created_at    timestamptz not null default now()
);
create index if not exists skin_log_user on public.skin_log (user_id, id);
alter table public.skin_log add column if not exists trade_id bigint;
alter table public.skin_log drop constraint if exists skin_log_kind_check;
alter table public.skin_log add constraint skin_log_kind_check check (kind in ('buy', 'open', 'trade', 'tradeup'));
-- the ticket a player shows in game rooms, so others' screens can look up what they have equipped (skin_loadouts)
alter table public.profiles add column if not exists skin_ticket text unique;

alter table public.skin_rarities enable row level security;
alter table public.skin_cases enable row level security;
alter table public.skin_catalog enable row level security;
alter table public.skin_case_items enable row level security;
alter table public.skin_owned_cases enable row level security;
alter table public.skin_items enable row level security;
alter table public.skin_loadout enable row level security;
alter table public.skin_log enable row level security;
revoke all on public.skin_rarities, public.skin_cases, public.skin_catalog, public.skin_case_items,
  public.skin_owned_cases, public.skin_items, public.skin_loadout, public.skin_log from anon, authenticated;

-- a skin that changes owner (trading, later) comes off the old owner's guns
create or replace function public.skin_item_moved() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.user_id <> old.user_id then delete from public.skin_loadout where item_id = new.id and user_id <> new.user_id; end if;
  return new;
end $$;
revoke all on function public.skin_item_moved() from public, anon, authenticated;
drop trigger if exists skin_item_moved on public.skin_items;
create trigger skin_item_moved after update of user_id on public.skin_items for each row execute function public.skin_item_moved();

-- the catalogue (a copy of skins.js; safe to run again: nothing anyone owns is removed)
insert into public.skin_rarities (id, rank, weight) values
  ('common', 0, 550),
  ('uncommon', 1, 270),
  ('rare', 2, 120),
  ('epic', 3, 45),
  ('legendary', 4, 12),
  ('mythic', 5, 3)
on conflict (id) do update set rank = excluded.rank, weight = excluded.weight;

insert into public.skin_cases (id, name, price_cents, active) values
  ('field', 'Field Case', 50, true),
  ('neon', 'Neon Case', 50, true),
  ('arctic', 'Arctic Case', 50, true),
  ('ember', 'Ember Case', 50, true),
  ('dusk', 'Dusk Case', 50, true),
  ('vault', 'Vault Case', 50, true)
on conflict (id) do update set name = excluded.name, price_cents = excluded.price_cents, active = true;
update public.skin_cases set weekly = case id when 'vault' then 1 end;   -- the rare weekly case(s) and how many a week
update public.skin_cases set active = false where id not in ('field', 'neon', 'arctic', 'ember', 'dusk', 'vault');

insert into public.skin_catalog (id, gun, name, rarity, active) values
  ('glock_sand', 'glock', 'Sand', 'common', true),
  ('mp9_olive', 'mp9', 'Olive Drab', 'common', true),
  ('galil_moss', 'galil', 'Moss', 'uncommon', true),
  ('mag7_rust', 'mag7', 'Rust Bucket', 'uncommon', true),
  ('usp_slate', 'usp', 'Slate Digital', 'rare', true),
  ('m4a4_forest', 'm4a4', 'Deep Woods', 'epic', true),
  ('ak47_copper', 'ak47', 'Copper Forge', 'legendary', true),
  ('awp_gold', 'awp', 'Golden Harvest', 'mythic', true),
  ('tec9_lime', 'tec9', 'Lime', 'common', true),
  ('mac10_cyan', 'mac10', 'Cyan', 'common', true),
  ('xm1014_violet', 'xm1014', 'Violet Stripe', 'uncommon', true),
  ('glock_pink', 'glock', 'Paint Splat', 'uncommon', true),
  ('ssg08_teal', 'ssg08', 'Teal Grid', 'rare', true),
  ('deagle_magenta', 'deagle', 'Magenta Weave', 'epic', true),
  ('m4a1s_ultra', 'm4a1s', 'Ultraviolet Circuit', 'legendary', true),
  ('ak47_neon', 'ak47', 'Neon Rider', 'mythic', true),
  ('usp_frost', 'usp', 'Frost', 'common', true),
  ('mag7_ice', 'mag7', 'Ice', 'common', true),
  ('mp9_glacier', 'mp9', 'Snow Digital', 'uncommon', true),
  ('tec9_storm', 'tec9', 'Storm Marble', 'uncommon', true),
  ('galil_white', 'galil', 'Whiteout', 'rare', true),
  ('awp_polar', 'awp', 'Pack Ice', 'epic', true),
  ('deagle_chrome', 'deagle', 'Mirror Frost', 'legendary', true),
  ('m4a4_aurora', 'm4a4', 'Aurora', 'mythic', true),
  ('mac10_brick', 'mac10', 'Brick', 'common', true),
  ('glock_clay', 'glock', 'Clay', 'common', true),
  ('ssg08_ember', 'ssg08', 'Ember Tiger', 'uncommon', true),
  ('mp9_rustred', 'mp9', 'Scorched', 'uncommon', true),
  ('m4a1s_sunset', 'm4a1s', 'Sunset', 'rare', true),
  ('xm1014_lava', 'xm1014', 'Cooled Lava', 'epic', true),
  ('awp_cinder', 'awp', 'Cinder Crack', 'legendary', true),
  ('deagle_inferno', 'deagle', 'Inferno', 'mythic', true),
  ('xm1014_navy', 'xm1014', 'Navy', 'common', true),
  ('deagle_plum', 'deagle', 'Plum', 'common', true),
  ('galil_twilight', 'galil', 'Twilight Stripe', 'uncommon', true),
  ('usp_ink', 'usp', 'Ink Blot', 'uncommon', true),
  ('ak47_indigo', 'ak47', 'Indigo Hive', 'rare', true),
  ('mac10_starlit', 'mac10', 'Starlit', 'epic', true),
  ('ssg08_midnight', 'ssg08', 'Midnight Steel', 'legendary', true),
  ('glock_nebula', 'glock', 'Nebula', 'mythic', true),
  ('glock_gilded', 'glock', 'Gilded Weave', 'rare', true),
  ('mp9_pearl', 'mp9', 'Pearl', 'rare', true),
  ('mag7_onyx', 'mag7', 'Onyx Vein', 'rare', true),
  ('m4a1s_regal', 'm4a1s', 'Regal Damask', 'epic', true),
  ('galil_jade', 'galil', 'Imperial Jade', 'epic', true),
  ('usp_royal', 'usp', 'Royal Seal', 'legendary', true),
  ('ak47_obsidian', 'ak47', 'Obsidian Rift', 'legendary', true),
  ('awp_crown', 'awp', 'Crown Jewel', 'mythic', true)
on conflict (id) do update set gun = excluded.gun, name = excluded.name, rarity = excluded.rarity, active = true;
update public.skin_catalog set active = false where id not in (
  'glock_sand', 'mp9_olive', 'galil_moss', 'mag7_rust', 'usp_slate', 'm4a4_forest', 'ak47_copper', 'awp_gold',
  'tec9_lime', 'mac10_cyan', 'xm1014_violet', 'glock_pink', 'ssg08_teal', 'deagle_magenta', 'm4a1s_ultra', 'ak47_neon',
  'usp_frost', 'mag7_ice', 'mp9_glacier', 'tec9_storm', 'galil_white', 'awp_polar', 'deagle_chrome', 'm4a4_aurora',
  'mac10_brick', 'glock_clay', 'ssg08_ember', 'mp9_rustred', 'm4a1s_sunset', 'xm1014_lava', 'awp_cinder', 'deagle_inferno',
  'xm1014_navy', 'deagle_plum', 'galil_twilight', 'usp_ink', 'ak47_indigo', 'mac10_starlit', 'ssg08_midnight', 'glock_nebula',
  'glock_gilded', 'mp9_pearl', 'mag7_onyx', 'm4a1s_regal', 'galil_jade', 'usp_royal', 'ak47_obsidian', 'awp_crown');

with want (case_id, skin_id) as (values
  ('field', 'glock_sand'), ('field', 'mp9_olive'), ('field', 'galil_moss'), ('field', 'mag7_rust'),
  ('field', 'usp_slate'), ('field', 'm4a4_forest'), ('field', 'ak47_copper'), ('field', 'awp_gold'),
  ('neon', 'tec9_lime'), ('neon', 'mac10_cyan'), ('neon', 'xm1014_violet'), ('neon', 'glock_pink'),
  ('neon', 'ssg08_teal'), ('neon', 'deagle_magenta'), ('neon', 'm4a1s_ultra'), ('neon', 'ak47_neon'),
  ('arctic', 'usp_frost'), ('arctic', 'mag7_ice'), ('arctic', 'mp9_glacier'), ('arctic', 'tec9_storm'),
  ('arctic', 'galil_white'), ('arctic', 'awp_polar'), ('arctic', 'deagle_chrome'), ('arctic', 'm4a4_aurora'),
  ('ember', 'mac10_brick'), ('ember', 'glock_clay'), ('ember', 'ssg08_ember'), ('ember', 'mp9_rustred'),
  ('ember', 'm4a1s_sunset'), ('ember', 'xm1014_lava'), ('ember', 'awp_cinder'), ('ember', 'deagle_inferno'),
  ('dusk', 'xm1014_navy'), ('dusk', 'deagle_plum'), ('dusk', 'galil_twilight'), ('dusk', 'usp_ink'),
  ('dusk', 'ak47_indigo'), ('dusk', 'mac10_starlit'), ('dusk', 'ssg08_midnight'), ('dusk', 'glock_nebula'),
  ('vault', 'glock_gilded'), ('vault', 'mp9_pearl'), ('vault', 'mag7_onyx'), ('vault', 'm4a1s_regal'),
  ('vault', 'galil_jade'), ('vault', 'usp_royal'), ('vault', 'ak47_obsidian'), ('vault', 'awp_crown')),
gone as (delete from public.skin_case_items i where not exists (select 1 from want w where w.case_id = i.case_id and w.skin_id = i.skin_id))
insert into public.skin_case_items (case_id, skin_id) select case_id, skin_id from want on conflict do nothing;

-- a random whole number 0 … n-1 from the database's strong random generator (gen_random_uuid: 122 random bits)
create or replace function public.skin_rand(n integer) returns integer
language sql volatile set search_path = public as $$
  select ((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint) % greatest(n, 1))::integer;
$$;
revoke all on function public.skin_rand(integer) from public, anon, authenticated;

-- the caller's ticket for game rooms (made the first time)
create or replace function public.skin_ticket() returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if auth.uid() is null then raise exception 'not logged in'; end if;
  select skin_ticket into t from public.profiles where id = auth.uid();
  if t is null then
    t := substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
    update public.profiles set skin_ticket = t where id = auth.uid();
  end if;
  return t;
end $$;
revoke all on function public.skin_ticket() from public, anon;
grant execute on function public.skin_ticket() to authenticated;

-- everything the caller owns: { balance, cases: {case: n}, items: [{id, skin, seed, at}], loadout: {gun: item id}, ticket }
create or replace function public.skins_mine() returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not logged in'; end if;
  return json_build_object(
    'balance', (select balance_cents from public.profiles where id = me),
    'cases',   (select coalesce(json_object_agg(case_id, n), '{}'::json) from public.skin_owned_cases where user_id = me and n > 0),
    'items',   (select coalesce(json_agg(json_build_object('id', id, 'skin', skin_id, 'seed', seed, 'at', created_at) order by id desc), '[]'::json)
                from public.skin_items where user_id = me),
    'loadout', (select coalesce(json_object_agg(gun, item_id), '{}'::json) from public.skin_loadout where user_id = me),
    'ticket',  public.skin_ticket(),
    'stock',   public.case_stock(),
    'trades',  (select count(*) from public.skin_trades t where t.to_id = me and t.status = 'open'
                and t.created_at > now() - interval '7 days'));
end $$;
revoke all on function public.skins_mine() from public, anon;
grant execute on function public.skins_mine() to authenticated;

-- the shop's stock: every day (UTC) 3 of the cases on sale, picked at random but the same for every player (a hash of
-- the date and the case id). Cases bought on other days stay yours and can be opened or traded any time.
create or replace function public.case_stock_ids(d date) returns text[]
language sql security definer set search_path = public stable as $$
  select coalesce(array_agg(id order by k), '{}') from (
    select id, md5(id || ':' || d::text) as k from public.skin_cases where active and weekly is null order by k limit 3) x;
$$;
revoke all on function public.case_stock_ids(date) from public, anon, authenticated;
-- { day, cases: [ids], next: when the stock changes, weekly: [{ id, left, next }] (the rare cases this week) }
-- (anyone may ask, guests too)
create or replace function public.case_stock() returns json
language sql security definer set search_path = public stable as $$
  select json_build_object('day', d, 'cases', to_json(public.case_stock_ids(d)), 'next', (d + 1)::timestamp at time zone 'utc',
    'weekly', (select coalesce(json_agg(json_build_object('id', c.id,
                 'left', greatest(c.weekly - coalesce((select n from public.skin_weekly_sales s where s.case_id = c.id and s.week = w), 0), 0),
                 'next', (w + 7)::timestamp at time zone 'utc') order by c.id), '[]'::json)
               from public.skin_cases c where c.active and c.weekly is not null))
  from (select (now() at time zone 'utc')::date as d, date_trunc('week', now() at time zone 'utc')::date as w) x;
$$;
revoke all on function public.case_stock() from public;
grant execute on function public.case_stock() to anon, authenticated;

-- buy 1–10 of a case with the balance: { balance, n (how many of that case you now have) }
create or replace function public.buy_case(p_case text, p_count integer default 1) returns json
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  c public.skin_cases%rowtype;
  cnt integer := coalesce(p_count, 1);
  cost integer; bal integer; have integer; sold integer;
begin
  if me is null then raise exception 'not logged in'; end if;
  if cnt < 1 or cnt > 10 then raise exception 'Buy 1 to 10 cases at a time.'; end if;
  select * into c from public.skin_cases where id = p_case and active;
  if not found then raise exception 'That case isn''t in the shop.'; end if;
  if c.weekly is not null then
    if cnt > c.weekly then raise exception 'Only % of the % can be bought each week.', c.weekly, c.name; end if;
  elsif not (c.id = any (public.case_stock_ids((now() at time zone 'utc')::date))) then
    raise exception 'That case isn''t in the shop today: the shop has 3 different cases every day.';
  end if;
  cost := c.price_cents * cnt;
  select balance_cents into bal from public.profiles where id = me for update;   -- (one buy or open at a time per player)
  if bal is null then raise exception 'no profile'; end if;
  if bal < cost then raise exception 'Not enough balance: you have $%, this costs $%.', to_char(bal / 100.0, 'FM999990.00'), to_char(cost / 100.0, 'FM999990.00'); end if;
  if c.weekly is not null then
    -- this week's stock, shared by the whole game: taken in one step, so two players can never both get the last one
    insert into public.skin_weekly_sales (case_id, week, n) values (c.id, date_trunc('week', now() at time zone 'utc')::date, cnt)
      on conflict (case_id, week) do update set n = skin_weekly_sales.n + excluded.n
      where skin_weekly_sales.n + excluded.n <= c.weekly
      returning n into sold;
    if sold is null then raise exception 'Sold out: the % is gone for this week. A new one comes on Monday.', c.name; end if;
  end if;
  update public.profiles set balance_cents = balance_cents - cost where id = me returning balance_cents into bal;
  insert into public.skin_owned_cases (user_id, case_id, n) values (me, c.id, cnt)
    on conflict (user_id, case_id) do update set n = skin_owned_cases.n + cnt
    returning n into have;
  insert into public.skin_log (user_id, kind, case_id, cents, balance_after) values (me, 'buy', c.id, cost, bal);
  return json_build_object('balance', bal, 'n', have);
end $$;
revoke all on function public.buy_case(text, integer) from public, anon;
grant execute on function public.buy_case(text, integer) to authenticated;

-- open one of your cases (p_buy: if you have none, buy one first, in the same step). The roll happens here:
-- a rarity by the weights of the tiers the case has, then one of its skins of that rarity, evenly.
-- Returns { item: {id, skin, seed, rarity, at}, balance, n (that case left) }.
create or replace function public.open_case(p_case text, p_buy boolean default false) returns json
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  c public.skin_cases%rowtype;
  bal integer; have integer; total integer; r integer; pick text; tier text; cnt integer; item public.skin_items%rowtype;
  t record;
begin
  if me is null then raise exception 'not logged in'; end if;
  select * into c from public.skin_cases where id = p_case;
  if not found then raise exception 'There is no such case.'; end if;
  select balance_cents into bal from public.profiles where id = me for update;   -- (one buy or open at a time per player)
  if bal is null then raise exception 'no profile'; end if;
  if (select count(*) from public.skin_items where user_id = me) >= 2000 then
    raise exception 'Your inventory is full (2000 skins).';
  end if;

  -- take one of your cases, or buy one
  update public.skin_owned_cases set n = n - 1 where user_id = me and case_id = c.id and n > 0 returning n into have;
  if not found then
    if not coalesce(p_buy, false) then raise exception 'You have no % to open.', c.name; end if;
    if not c.active then raise exception 'That case isn''t in the shop any more.'; end if;
    if c.weekly is not null then raise exception 'Buy the % first.', c.name; end if;
    if not (c.id = any (public.case_stock_ids((now() at time zone 'utc')::date))) then
      raise exception 'That case isn''t in the shop today.';
    end if;
    if bal < c.price_cents then raise exception 'Not enough balance: you have $%, a case costs $%.', to_char(bal / 100.0, 'FM999990.00'), to_char(c.price_cents / 100.0, 'FM999990.00'); end if;
    update public.profiles set balance_cents = balance_cents - c.price_cents where id = me returning balance_cents into bal;
    insert into public.skin_log (user_id, kind, case_id, cents, balance_after) values (me, 'buy', c.id, c.price_cents, bal);
    have := coalesce((select n from public.skin_owned_cases where user_id = me and case_id = c.id), 0);
  end if;

  -- the roll: a rarity tier, then a skin
  select coalesce(sum(weight), 0) into total from public.skin_rarities ra
    where exists (select 1 from public.skin_case_items i join public.skin_catalog s on s.id = i.skin_id
                  where i.case_id = c.id and s.active and s.rarity = ra.id);
  if total <= 0 then raise exception 'That case is empty.'; end if;
  r := public.skin_rand(total);
  for t in select ra.id, ra.weight from public.skin_rarities ra
      where exists (select 1 from public.skin_case_items i join public.skin_catalog s on s.id = i.skin_id
                    where i.case_id = c.id and s.active and s.rarity = ra.id)
      order by ra.rank loop
    if r < t.weight then tier := t.id; exit; end if;
    r := r - t.weight;
  end loop;
  select count(*) into cnt from public.skin_case_items i join public.skin_catalog s on s.id = i.skin_id
    where i.case_id = c.id and s.active and s.rarity = tier;
  select s.id into pick from public.skin_case_items i join public.skin_catalog s on s.id = i.skin_id
    where i.case_id = c.id and s.active and s.rarity = tier
    order by s.id offset public.skin_rand(cnt) limit 1;

  insert into public.skin_items (user_id, skin_id, seed, source) values (me, pick, public.skin_rand(1000), 'case:' || c.id)
    returning * into item;
  insert into public.skin_log (user_id, kind, case_id, item_id, balance_after) values (me, 'open', c.id, item.id, bal);
  return json_build_object(
    'item', json_build_object('id', item.id, 'skin', item.skin_id, 'seed', item.seed, 'rarity', tier, 'at', item.created_at),
    'balance', bal, 'n', have);
end $$;
revoke all on function public.open_case(text, boolean) from public, anon;
grant execute on function public.open_case(text, boolean) to authenticated;

-- put one of your skins on its gun (replacing the one there) / take a gun's skin off. Both return { gun: item id }.
create or replace function public.equip_skin(p_item bigint) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); g text;
begin
  if me is null then raise exception 'not logged in'; end if;
  select s.gun into g from public.skin_items i join public.skin_catalog s on s.id = i.skin_id where i.id = p_item and i.user_id = me;
  if g is null then raise exception 'That skin isn''t yours.'; end if;
  insert into public.skin_loadout (user_id, gun, item_id) values (me, g, p_item)
    on conflict (user_id, gun) do update set item_id = excluded.item_id;
  return (select coalesce(json_object_agg(gun, item_id), '{}'::json) from public.skin_loadout where user_id = me);
end $$;
revoke all on function public.equip_skin(bigint) from public, anon;
grant execute on function public.equip_skin(bigint) to authenticated;

create or replace function public.unequip_skin(p_gun text) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not logged in'; end if;
  delete from public.skin_loadout where user_id = me and gun = p_gun;
  return (select coalesce(json_object_agg(gun, item_id), '{}'::json) from public.skin_loadout where user_id = me);
end $$;
revoke all on function public.unequip_skin(text) from public, anon;
grant execute on function public.unequip_skin(text) to authenticated;

-- what the players in a game room have equipped, by the tickets they show there (up to 16):
-- { ticket: { gun: skin id } }. Anyone may ask (guests see others' skins too); it shows nothing else about them.
create or replace function public.skin_loadouts(p_tickets text[]) returns json
language sql security definer set search_path = public stable as $$
  select coalesce(json_object_agg(x.skin_ticket, x.guns), '{}'::json) from (
    select p.skin_ticket, json_object_agg(l.gun, i.skin_id) as guns
    from public.profiles p
    join public.skin_loadout l on l.user_id = p.id
    join public.skin_items i on i.id = l.item_id and i.user_id = p.id
    where p.skin_ticket = any ((coalesce(p_tickets, '{}'::text[]))[1:16])
    group by p.skin_ticket) x;
$$;
revoke all on function public.skin_loadouts(text[]) from public;
grant execute on function public.skin_loadouts(text[]) to anon, authenticated;


-- ---------- trading skins and cases between friends ----------
-- A player offers some of their skins and unopened cases for some of a friend's; the friend accepts or declines.
-- Balance can never be traded (it stays earn-only and can't be passed on or sold). Everything is checked and moved
-- here, in one step, when the offer is accepted: if either side no longer has what was offered, the trade fails and
-- nothing moves. A skin that moves comes off its old owner's gun (trigger skin_item_moved). Offers last 7 days.
create table if not exists public.skin_trades (
  id         bigserial primary key,
  from_id    uuid not null references public.profiles(id) on delete cascade,   -- made the offer
  to_id      uuid not null references public.profiles(id) on delete cascade,   -- answers it
  give_items bigint[] not null default '{}',     -- from_id's skins (skin_items ids)
  give_cases jsonb not null default '{}',        -- from_id's cases { case id: count }
  get_items  bigint[] not null default '{}',     -- to_id's skins
  get_cases  jsonb not null default '{}',        -- to_id's cases
  status     text not null default 'open' check (status in ('open', 'done', 'declined', 'cancelled', 'failed', 'expired')),
  created_at timestamptz not null default now(),
  done_at    timestamptz,
  check (from_id <> to_id)
);
create index if not exists skin_trades_to on public.skin_trades (to_id, status);
create index if not exists skin_trades_from on public.skin_trades (from_id, status);
alter table public.skin_trades enable row level security;
revoke all on public.skin_trades from anon, authenticated;

-- why owner can't give these (null = they can): every skin theirs, every case count in hand
create or replace function public.trade_problem(owner uuid, items bigint[], cases jsonb) returns text
language plpgsql security definer set search_path = public stable as $$
declare k text; v jsonb; have integer;
begin
  items := coalesce(items, '{}'); cases := coalesce(cases, '{}'::jsonb);
  if jsonb_typeof(cases) <> 'object' then return 'bad cases'; end if;
  if cardinality(items) > 20 then return 'At most 20 skins a side.'; end if;
  if (select count(distinct x) from unnest(items) x) <> cardinality(items) then return 'A skin is in the trade twice.'; end if;
  if (select count(*) from public.skin_items where id = any (items) and user_id = owner) <> cardinality(items) then
    return 'Some of those skins have changed hands since.';
  end if;
  for k, v in select * from jsonb_each(cases) loop
    if jsonb_typeof(v) <> 'number' or (v #>> '{}') !~ '^[0-9]+$' or (v #>> '{}')::integer not between 1 and 50 then return 'bad case count'; end if;
    if not exists (select 1 from public.skin_cases where id = k) then return 'unknown case'; end if;
    select n into have from public.skin_owned_cases where user_id = owner and case_id = k;
    if coalesce(have, 0) < (v #>> '{}')::integer then return 'Some of those cases have been opened or traded since.'; end if;
  end loop;
  return null;
end $$;
revoke all on function public.trade_problem(uuid, bigint[], jsonb) from public, anon, authenticated;

-- offers to and from me past 7 days run out
create or replace function public.trade_expire(me uuid) returns void
language sql security definer set search_path = public as $$
  update public.skin_trades set status = 'expired', done_at = now()
  where status = 'open' and created_at < now() - interval '7 days' and me in (from_id, to_id);
$$;
revoke all on function public.trade_expire(uuid) from public, anon, authenticated;

-- what a friend has that I could ask for: { name, items: [{id, skin, seed}], cases: { id: n } }
create or replace function public.trade_inventory(p_name text) returns json
language plpgsql security definer set search_path = public stable as $$
declare me uuid := auth.uid(); them uuid; nm text;
begin
  if me is null then raise exception 'not logged in'; end if;
  select id, username into them, nm from public.profiles where lower(username) = lower(trim(p_name));
  if them is null or not public.are_friends(me, them) then raise exception 'You can only trade with your friends.'; end if;
  return json_build_object('name', nm,
    'items', (select coalesce(json_agg(json_build_object('id', id, 'skin', skin_id, 'seed', seed) order by id desc), '[]'::json)
              from public.skin_items where user_id = them),
    'cases', (select coalesce(json_object_agg(case_id, n), '{}'::json) from public.skin_owned_cases where user_id = them and n > 0));
end $$;
revoke all on function public.trade_inventory(text) from public, anon;
grant execute on function public.trade_inventory(text) to authenticated;

-- make an offer: my skins / cases (give) for a friend's (get). Returns { id }.
create or replace function public.trade_offer(p_to text, p_give bigint[], p_give_cases jsonb, p_get bigint[], p_get_cases jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); them uuid; why text; nid bigint;
begin
  if me is null then raise exception 'not logged in'; end if;
  select id into them from public.profiles where lower(username) = lower(trim(p_to));
  if them is null or them = me or not public.are_friends(me, them) then raise exception 'You can only trade with your friends.'; end if;
  p_give := coalesce(p_give, '{}'); p_get := coalesce(p_get, '{}');
  p_give_cases := coalesce(p_give_cases, '{}'::jsonb); p_get_cases := coalesce(p_get_cases, '{}'::jsonb);
  if cardinality(p_give) = 0 and cardinality(p_get) = 0 and p_give_cases = '{}'::jsonb and p_get_cases = '{}'::jsonb then
    raise exception 'Pick something to trade first.';
  end if;
  perform public.trade_expire(me);
  if (select count(*) from public.skin_trades where from_id = me and status = 'open') >= 10 then
    raise exception 'You already have 10 offers waiting: cancel one first.';
  end if;
  if (select count(*) from public.skin_trades where from_id = me and created_at > now() - interval '1 minute') >= 6 then
    raise exception 'Slow down a little: try again in a minute.';
  end if;
  why := public.trade_problem(me, p_give, p_give_cases);
  if why is not null then raise exception '%', why; end if;
  why := public.trade_problem(them, p_get, p_get_cases);
  if why is not null then raise exception '%', why; end if;
  insert into public.skin_trades (from_id, to_id, give_items, give_cases, get_items, get_cases)
    values (me, them, p_give, p_give_cases, p_get, p_get_cases) returning id into nid;
  return json_build_object('id', nid);
end $$;
revoke all on function public.trade_offer(text, bigint[], jsonb, bigint[], jsonb) from public, anon;
grant execute on function public.trade_offer(text, bigint[], jsonb, bigint[], jsonb) to authenticated;

-- my offers: { incoming: [...], outgoing: [...], past: [...] (the last 20 finished, 14 days) }; each
-- { id, from, to, give: [{id, skin, seed}], give_cases, get: [...], get_cases, status, at, ok (open: still possible) }
create or replace function public.trade_list() returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not logged in'; end if;
  perform public.trade_expire(me);
  return (with t as (
    select t.*, pf.username as from_name, pt.username as to_name,
      (select coalesce(json_agg(json_build_object('id', i.id, 'skin', i.skin_id, 'seed', i.seed) order by i.id), '[]'::json)
       from public.skin_items i where i.id = any (t.give_items)) as give,
      (select coalesce(json_agg(json_build_object('id', i.id, 'skin', i.skin_id, 'seed', i.seed) order by i.id), '[]'::json)
       from public.skin_items i where i.id = any (t.get_items)) as get,
      case when t.status = 'open' then public.trade_problem(t.from_id, t.give_items, t.give_cases) is null
                                    and public.trade_problem(t.to_id, t.get_items, t.get_cases) is null end as ok
    from public.skin_trades t
    join public.profiles pf on pf.id = t.from_id
    join public.profiles pt on pt.id = t.to_id
    where me in (t.from_id, t.to_id) and (t.status = 'open' or t.done_at > now() - interval '14 days')
  ), j as (
    select t.*, json_build_object('id', t.id, 'from', t.from_name, 'to', t.to_name, 'give', t.give, 'give_cases', t.give_cases,
      'get', t.get, 'get_cases', t.get_cases, 'status', t.status, 'at', coalesce(t.done_at, t.created_at), 'ok', t.ok) as o
    from t
  )
  select json_build_object(
    'incoming', (select coalesce(json_agg(o order by id desc), '[]'::json) from j where status = 'open' and to_id = me),
    'outgoing', (select coalesce(json_agg(o order by id desc), '[]'::json) from j where status = 'open' and from_id = me),
    'past',     (select coalesce(json_agg(o order by done_at desc), '[]'::json)
                 from (select * from j where status <> 'open' order by done_at desc limit 20) p)));
end $$;
revoke all on function public.trade_list() from public, anon;
grant execute on function public.trade_list() to authenticated;

-- accept an offer made to me: everything moves at once, or nothing does. Returns { ok, error }.
create or replace function public.trade_accept(p_id bigint) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t public.skin_trades%rowtype; why text; k text; v jsonb; cnt integer;
begin
  if me is null then raise exception 'not logged in'; end if;
  perform public.trade_expire(me);
  select * into t from public.skin_trades where id = p_id and to_id = me for update;
  if not found then raise exception 'That offer isn''t there any more.'; end if;
  if t.status <> 'open' then raise exception 'That offer has already been answered or has run out.'; end if;
  if not public.are_friends(t.from_id, t.to_id) then
    update public.skin_trades set status = 'failed', done_at = now() where id = t.id;
    return json_build_object('ok', false, 'error', 'You are no longer friends.');
  end if;
  -- both players' balance rows locked, always in the same order: no case can be opened or bought meanwhile
  perform 1 from public.profiles where id in (t.from_id, t.to_id) order by id for update;
  perform 1 from public.skin_items where id = any (t.give_items || t.get_items) order by id for update;
  why := coalesce(public.trade_problem(t.from_id, t.give_items, t.give_cases), public.trade_problem(t.to_id, t.get_items, t.get_cases));
  if why is null and (select count(*) from public.skin_items where user_id = t.to_id) + cardinality(t.give_items) - cardinality(t.get_items) > 2000
    then why := 'Your inventory would be over 2000 skins.'; end if;
  if why is null and (select count(*) from public.skin_items where user_id = t.from_id) + cardinality(t.get_items) - cardinality(t.give_items) > 2000
    then why := 'Their inventory would be over 2000 skins.'; end if;
  if why is not null then
    update public.skin_trades set status = 'failed', done_at = now() where id = t.id;
    return json_build_object('ok', false, 'error', why);
  end if;
  update public.skin_items set user_id = t.to_id where id = any (t.give_items);
  update public.skin_items set user_id = t.from_id where id = any (t.get_items);
  for k, v in select * from jsonb_each(t.give_cases) loop
    cnt := (v #>> '{}')::integer;
    update public.skin_owned_cases set n = skin_owned_cases.n - cnt where user_id = t.from_id and case_id = k;
    insert into public.skin_owned_cases (user_id, case_id, n) values (t.to_id, k, cnt)
      on conflict (user_id, case_id) do update set n = skin_owned_cases.n + excluded.n;
  end loop;
  for k, v in select * from jsonb_each(t.get_cases) loop
    cnt := (v #>> '{}')::integer;
    update public.skin_owned_cases set n = skin_owned_cases.n - cnt where user_id = t.to_id and case_id = k;
    insert into public.skin_owned_cases (user_id, case_id, n) values (t.from_id, k, cnt)
      on conflict (user_id, case_id) do update set n = skin_owned_cases.n + excluded.n;
  end loop;
  update public.skin_trades set status = 'done', done_at = now() where id = t.id;
  insert into public.skin_log (user_id, kind, trade_id, balance_after)
    select x, 'trade', t.id, (select balance_cents from public.profiles where id = x) from unnest(array[t.from_id, t.to_id]) x;
  return json_build_object('ok', true);
end $$;
revoke all on function public.trade_accept(bigint) from public, anon;
grant execute on function public.trade_accept(bigint) to authenticated;

-- decline an offer made to me, or cancel one I made
create or replace function public.trade_close(p_id bigint) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t public.skin_trades%rowtype;
begin
  if me is null then raise exception 'not logged in'; end if;
  select * into t from public.skin_trades where id = p_id and me in (from_id, to_id) and status = 'open' for update;
  if not found then raise exception 'That offer isn''t open any more.'; end if;
  update public.skin_trades set status = case when me = t.to_id then 'declined' else 'cancelled' end, done_at = now() where id = t.id;
  return json_build_object('ok', true);
end $$;
revoke all on function public.trade_close(bigint) from public, anon;
grant execute on function public.trade_close(bigint) to authenticated;

-- for the game's quick check once a minute: { waiting: offers to me, last: my newest finished trade's id (changes when one goes through) }
create or replace function public.trade_waiting() returns json
language sql security definer set search_path = public stable as $$
  select json_build_object(
    'waiting', (select count(*) from public.skin_trades where to_id = auth.uid() and status = 'open' and created_at > now() - interval '7 days'),
    'last',    (select coalesce(max(id), 0) from public.skin_trades where auth.uid() in (from_id, to_id) and status = 'done'));
$$;
revoke all on function public.trade_waiting() from public, anon;
grant execute on function public.trade_waiting() to authenticated;

-- ---------- trade-ups: 10 skins of one rarity for 1 of the next (owner's request, v10.5) ----------
-- Common → Uncommon → Rare → Epic → Legendary → Mythic (mythic is the top). The 10 go (off their guns too, the loadout
-- row goes with the skin), and the new skin is rolled here: one of the 10 is picked at random, and the new skin is
-- one of the next rarity from a case that skin comes from (evenly); if those cases have none, any skin of that rarity.
-- skins.js tradeUpOdds shows the same odds. Never costs or pays balance.
create or replace function public.trade_up(p_items bigint[]) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); ids bigint[]; n integer; lo integer; hi integer; nxt text; base text; cnt integer; won text;
  item public.skin_items%rowtype;
begin
  if me is null then raise exception 'not logged in'; end if;
  perform 1 from public.profiles where id = me for update;        -- (one at a time, and never during a trade of yours)
  select array_agg(distinct x) into ids from unnest(coalesce(p_items, '{}'::bigint[])) x;
  if coalesce(array_length(ids, 1), 0) <> 10 then raise exception 'Pick exactly 10 skins.'; end if;
  select count(*), min(ra.rank), max(ra.rank) into n, lo, hi
    from public.skin_items i join public.skin_catalog s on s.id = i.skin_id join public.skin_rarities ra on ra.id = s.rarity
    where i.id = any(ids) and i.user_id = me;
  if n <> 10 then raise exception 'Some of those skins aren''t yours any more.'; end if;
  if lo <> hi then raise exception 'All 10 skins must be the same rarity.'; end if;
  select id into nxt from public.skin_rarities where rank = lo + 1;
  if nxt is null then raise exception 'Mythic is the top rarity: those can''t be traded up.'; end if;
  select i.skin_id into base from public.skin_items i where i.id = any(ids) order by i.id offset public.skin_rand(10) limit 1;
  select count(*) into cnt from public.skin_catalog s where s.active and s.rarity = nxt and exists (
    select 1 from public.skin_case_items a join public.skin_case_items b on b.case_id = a.case_id where a.skin_id = base and b.skin_id = s.id);
  if cnt > 0 then
    select s.id into won from public.skin_catalog s where s.active and s.rarity = nxt and exists (
      select 1 from public.skin_case_items a join public.skin_case_items b on b.case_id = a.case_id where a.skin_id = base and b.skin_id = s.id)
      order by s.id offset public.skin_rand(cnt) limit 1;
  else
    select count(*) into cnt from public.skin_catalog where active and rarity = nxt;
    select id into won from public.skin_catalog where active and rarity = nxt order by id offset public.skin_rand(cnt) limit 1;
  end if;
  if won is null then raise exception 'There is nothing to trade up into right now.'; end if;
  delete from public.skin_items where id = any(ids) and user_id = me;
  insert into public.skin_items (user_id, skin_id, seed, source) values (me, won, public.skin_rand(1000), 'tradeup') returning * into item;
  insert into public.skin_log (user_id, kind, item_id) values (me, 'tradeup', item.id);
  return json_build_object('item', json_build_object('id', item.id, 'skin', item.skin_id, 'seed', item.seed, 'rarity', nxt, 'at', item.created_at),
    'used', ids, 'loadout', (select coalesce(json_object_agg(gun, item_id), '{}'::json) from public.skin_loadout where user_id = me));
end $$;
revoke all on function public.trade_up(bigint[]) from public, anon;
grant execute on function public.trade_up(bigint[]) to authenticated;

-- ---------- games of chance with the balance (house games + duels between players) ----------
-- The balance is earned by playing only: never bought with real money, never cashed out, never traded. Every bet, roll and
-- payout happens here, in one step, with the player's profile locked: a browser only says "I bet N on X" and shows the answer.
-- Limits: 5 cents to $5.00 a bet (gamble_min / gamble_max), never more than you have, at most 120 bets a minute.
-- Coin Flip: heads or tails, a win pays 1.9x the bet (95 % back on average). Dice: pick a win chance of 5–90 %, the roll is
-- 0.00–99.99, under your chance wins bet x 95 / chance (also 95 % back on average). Duels: a coin flip between two players,
-- each puts in the same bet and the winner takes both (nothing kept by the game); open to anyone or sent to one friend,
-- 3 open at a time, gone after 10 minutes (the bet comes back).
-- v10.5 (owner: "add 3 more games"): Roulette (0–36, one green 0; red / black / even / odd / 1–18 / 19–36 pay 1.95x,
-- one number pays 35x: about 95 % back), Rocket (pick where to cash out, 1.10x–50x; the rocket's crash point is rolled
-- here, P(it gets past x) = 0.95 / x, so 95 % back whatever you pick) and Slots (three reels of coin / bell / gem / star /
-- trophy weighted 8/6/3/2/1 of 20; three of a kind pays 5 / 10 / 30 / 80 / 250x, two gems 1x, two stars 2x, two
-- trophies 4x: about 94 % back).
create table if not exists public.gamble_log (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  game text not null check (game in ('coin', 'dice', 'duel')),
  bet integer not null,
  payout integer not null default 0,
  roll integer,
  pick text,
  balance_after integer,
  at timestamptz not null default now()
);
create index if not exists gamble_log_user on public.gamble_log (user_id, at desc);
alter table public.gamble_log drop constraint if exists gamble_log_game_check;
alter table public.gamble_log add constraint gamble_log_game_check check (game in ('coin', 'dice', 'duel', 'roulette', 'rocket', 'slots'));
alter table public.gamble_log enable row level security;
revoke all on public.gamble_log from anon, authenticated;

create table if not exists public.gamble_duels (
  id bigserial primary key,
  from_id uuid not null references public.profiles(id) on delete cascade,
  to_id uuid references public.profiles(id) on delete cascade,      -- null = open to anyone
  bet integer not null check (bet > 0),
  status text not null default 'open' check (status in ('open', 'done', 'cancelled', 'expired')),
  by_id uuid references public.profiles(id) on delete set null,     -- who took it
  winner uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create index if not exists gamble_duels_open on public.gamble_duels (status, created_at);
alter table public.gamble_duels enable row level security;
revoke all on public.gamble_duels from anon, authenticated;

create or replace function public.gamble_min() returns integer language sql immutable as $$ select 5 $$;
create or replace function public.gamble_max() returns integer language sql immutable as $$ select 500 $$;

-- checks a bet and takes it from the (locked) balance; returns the balance left
create or replace function public.gamble_take(me uuid, p_bet integer) returns integer
language plpgsql security definer set search_path = public as $$
declare bal integer;
begin
  if me is null then raise exception 'not logged in'; end if;
  if p_bet is null or p_bet < public.gamble_min() or p_bet > public.gamble_max() then
    raise exception 'Bets are $% to $%.', to_char(public.gamble_min() / 100.0, 'FM0.00'), to_char(public.gamble_max() / 100.0, 'FM0.00');
  end if;
  select balance_cents into bal from public.profiles where id = me for update;
  if bal is null then raise exception 'no profile'; end if;
  if bal < p_bet then raise exception 'Not enough balance: you have $%.', to_char(bal / 100.0, 'FM999990.00'); end if;
  if (select count(*) from public.gamble_log where user_id = me and at > now() - interval '1 minute') >= 120 then
    raise exception 'Slow down a little: try again in a minute.';
  end if;
  update public.profiles set balance_cents = balance_cents - p_bet where id = me returning balance_cents into bal;
  return bal;
end $$;
revoke all on function public.gamble_take(uuid, integer) from public, anon, authenticated;

create or replace function public.gamble_coin(p_bet integer, p_side text) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); bal integer; flip text; pay integer := 0;
begin
  if p_side not in ('heads', 'tails') then raise exception 'Pick heads or tails.'; end if;
  perform public.gamble_take(me, p_bet);
  flip := case when public.skin_rand(2) = 0 then 'heads' else 'tails' end;
  if flip = p_side then pay := p_bet * 19 / 10; end if;
  update public.profiles set balance_cents = balance_cents + pay where id = me returning balance_cents into bal;
  insert into public.gamble_log (user_id, game, bet, payout, pick, roll, balance_after) values (me, 'coin', p_bet, pay, p_side, (flip = 'heads')::int, bal);
  return json_build_object('flip', flip, 'win', pay > 0, 'payout', pay, 'balance', bal);
end $$;
revoke all on function public.gamble_coin(integer, text) from public, anon;
grant execute on function public.gamble_coin(integer, text) to authenticated;

create or replace function public.gamble_dice(p_bet integer, p_chance integer) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); bal integer; r integer; pay integer := 0;
begin
  if p_chance is null or p_chance < 5 or p_chance > 90 then raise exception 'Pick a chance from 5 %% to 90 %%.'; end if;
  perform public.gamble_take(me, p_bet);
  r := public.skin_rand(10000);                      -- 0.00 … 99.99
  if r < p_chance * 100 then pay := p_bet * 95 / p_chance; end if;
  update public.profiles set balance_cents = balance_cents + pay where id = me returning balance_cents into bal;
  insert into public.gamble_log (user_id, game, bet, payout, pick, roll, balance_after) values (me, 'dice', p_bet, pay, p_chance::text, r, bal);
  return json_build_object('roll', r, 'win', pay > 0, 'payout', pay, 'balance', bal);
end $$;
revoke all on function public.gamble_dice(integer, integer) from public, anon;
grant execute on function public.gamble_dice(integer, integer) to authenticated;

-- Roulette: p_pick = 'red' | 'black' | 'even' | 'odd' | 'low' | 'high' (pays 1.95x) or a number '0'…'36' (pays 35x)
create or replace function public.gamble_roulette(p_bet integer, p_pick text) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); bal integer; n integer; pay integer := 0; win boolean := false; num integer;
  reds integer[] := array[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36];
begin
  if p_pick is null or not (p_pick in ('red', 'black', 'even', 'odd', 'low', 'high') or p_pick ~ '^[0-9]{1,2}$') then raise exception 'Pick a colour, a half or a number.'; end if;
  if p_pick ~ '^[0-9]{1,2}$' then num := p_pick::integer; if num > 36 then raise exception 'Numbers go from 0 to 36.'; end if; end if;
  perform public.gamble_take(me, p_bet);
  n := public.skin_rand(37);                         -- 0 … 36
  if num is not null then win := n = num;
  elsif n > 0 then win := case p_pick
    when 'red' then n = any(reds) when 'black' then not (n = any(reds))
    when 'even' then n % 2 = 0 when 'odd' then n % 2 = 1
    when 'low' then n <= 18 else n >= 19 end;
  end if;
  if win then pay := case when num is not null then p_bet * 35 else p_bet * 195 / 100 end; end if;
  update public.profiles set balance_cents = balance_cents + pay where id = me returning balance_cents into bal;
  insert into public.gamble_log (user_id, game, bet, payout, pick, roll, balance_after) values (me, 'roulette', p_bet, pay, p_pick, n, bal);
  return json_build_object('number', n, 'red', n = any(reds), 'win', pay > 0, 'payout', pay, 'balance', bal);
end $$;
revoke all on function public.gamble_roulette(integer, text) from public, anon;
grant execute on function public.gamble_roulette(integer, text) to authenticated;

-- Rocket: p_target = where you cash out, in hundredths (110 = 1.10x … 5000 = 50x). The crash point (also hundredths, at
-- least 1.00x) is rolled here; it got to your target = you get bet x target.
create or replace function public.gamble_rocket(p_bet integer, p_target integer) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); bal integer; crash integer; pay integer := 0;
begin
  if p_target is null or p_target < 110 or p_target > 5000 then raise exception 'Cash out between 1.10x and 50x.'; end if;
  perform public.gamble_take(me, p_bet);
  crash := greatest(100, least(1000000, 95000000 / (public.skin_rand(1000000) + 1)));
  if crash >= p_target then pay := p_bet * p_target / 100; end if;
  update public.profiles set balance_cents = balance_cents + pay where id = me returning balance_cents into bal;
  insert into public.gamble_log (user_id, game, bet, payout, pick, roll, balance_after) values (me, 'rocket', p_bet, pay, p_target::text, crash, bal);
  return json_build_object('crash', crash, 'win', pay > 0, 'payout', pay, 'balance', bal);
end $$;
revoke all on function public.gamble_rocket(integer, integer) from public, anon;
grant execute on function public.gamble_rocket(integer, integer) to authenticated;

-- Slots: three reels, each lands on 0 coin, 1 bell, 2 gem, 3 star, 4 trophy (weights 8, 6, 3, 2, 1 of 20)
create or replace function public.slot_reel() returns integer
language plpgsql volatile set search_path = public as $$
declare r integer := public.skin_rand(20);
begin
  return case when r < 8 then 0 when r < 14 then 1 when r < 17 then 2 when r < 19 then 3 else 4 end;
end $$;
revoke all on function public.slot_reel() from public, anon, authenticated;
create or replace function public.gamble_slots(p_bet integer) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); bal integer; a integer; b integer; c integer; two integer; mult integer := 0; pay integer;
begin
  perform public.gamble_take(me, p_bet);
  a := public.slot_reel(); b := public.slot_reel(); c := public.slot_reel();
  if a = b and b = c then mult := (array[5, 10, 30, 80, 250])[a + 1];
  else
    two := case when a = b or a = c then a when b = c then b else -1 end;
    if two >= 2 then mult := (array[1, 2, 4])[two - 1]; end if;
  end if;
  pay := p_bet * mult;
  update public.profiles set balance_cents = balance_cents + pay where id = me returning balance_cents into bal;
  insert into public.gamble_log (user_id, game, bet, payout, pick, roll, balance_after) values (me, 'slots', p_bet, pay, null, a * 100 + b * 10 + c, bal);
  return json_build_object('reels', json_build_array(a, b, c), 'mult', mult, 'win', pay > 0, 'payout', pay, 'balance', bal);
end $$;
revoke all on function public.gamble_slots(integer) from public, anon;
grant execute on function public.gamble_slots(integer) to authenticated;

-- duels left open 10 minutes go back to whoever made them
create or replace function public.duel_expire() returns void
language plpgsql security definer set search_path = public as $$
declare d record;
begin
  for d in update public.gamble_duels set status = 'expired', done_at = now()
           where status = 'open' and created_at < now() - interval '10 minutes' returning from_id, bet loop
    update public.profiles set balance_cents = balance_cents + d.bet where id = d.from_id;
  end loop;
end $$;
revoke all on function public.duel_expire() from public, anon, authenticated;

create or replace function public.duel_create(p_bet integer, p_to text default null) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); them uuid; bal integer; nid bigint;
begin
  if me is null then raise exception 'not logged in'; end if;
  perform public.duel_expire();
  if p_to is not null and trim(p_to) <> '' then
    select id into them from public.profiles where lower(username) = lower(trim(p_to));
    if them is null or them = me or not public.are_friends(me, them) then raise exception 'You can only send a duel to a friend.'; end if;
  end if;
  if (select count(*) from public.gamble_duels where from_id = me and status = 'open') >= 3 then
    raise exception 'You already have 3 duels waiting: cancel one first.';
  end if;
  bal := public.gamble_take(me, p_bet);
  insert into public.gamble_duels (from_id, to_id, bet) values (me, them, p_bet) returning id into nid;
  insert into public.gamble_log (user_id, game, bet, payout, pick, balance_after) values (me, 'duel', p_bet, 0, 'made', bal);
  return json_build_object('id', nid, 'balance', bal);
end $$;
revoke all on function public.duel_create(integer, text) from public, anon;
grant execute on function public.duel_create(integer, text) to authenticated;

create or replace function public.duel_cancel(p_id bigint) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); b integer; bal integer;
begin
  if me is null then raise exception 'not logged in'; end if;
  update public.gamble_duels set status = 'cancelled', done_at = now()
    where id = p_id and from_id = me and status = 'open' returning bet into b;
  if b is null then raise exception 'That duel isn''t open any more.'; end if;
  update public.profiles set balance_cents = balance_cents + b where id = me returning balance_cents into bal;
  return json_build_object('balance', bal);
end $$;
revoke all on function public.duel_cancel(bigint) from public, anon;
grant execute on function public.duel_cancel(bigint) to authenticated;

-- take someone's duel: your bet goes in, the coin is flipped here, the winner gets both bets
create or replace function public.duel_accept(p_id bigint) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); d public.gamble_duels%rowtype; bal integer; win uuid; mybal integer;
begin
  if me is null then raise exception 'not logged in'; end if;
  perform public.duel_expire();
  select * into d from public.gamble_duels where id = p_id for update;
  if not found or d.status <> 'open' then raise exception 'That duel isn''t open any more.'; end if;
  if d.from_id = me then raise exception 'That''s your own duel.'; end if;
  if d.to_id is not null and d.to_id <> me then raise exception 'That duel was sent to someone else.'; end if;
  -- both profiles locked in the same order every time (no deadlocks)
  perform 1 from public.profiles where id in (me, d.from_id) order by id for update;
  bal := public.gamble_take(me, d.bet);
  win := case when public.skin_rand(2) = 0 then d.from_id else me end;
  update public.profiles set balance_cents = balance_cents + d.bet * 2 where id = win;
  update public.gamble_duels set status = 'done', by_id = me, winner = win, done_at = now() where id = d.id;
  select balance_cents into mybal from public.profiles where id = me;
  insert into public.gamble_log (user_id, game, bet, payout, pick, balance_after)
    values (me, 'duel', d.bet, case when win = me then d.bet * 2 else 0 end, 'took', mybal),
           (d.from_id, 'duel', d.bet, case when win = d.from_id then d.bet * 2 else 0 end, 'result', null);
  return json_build_object('win', win = me, 'payout', case when win = me then d.bet * 2 else 0 end, 'balance', mybal,
    'other', (select username from public.profiles where id = d.from_id));
end $$;
revoke all on function public.duel_accept(bigint) from public, anon;
grant execute on function public.duel_accept(bigint) to authenticated;

-- open duels you can take, your own open ones and your last 10 finished ones; your last 10 bets of any game
create or replace function public.duel_list() returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not logged in'; end if;
  perform public.duel_expire();
  return json_build_object(
    'min', public.gamble_min(), 'max', public.gamble_max(),
    'open', coalesce((select json_agg(x order by x.at desc) from (
      select d.id, d.bet, p.username as "from", d.to_id is not null as private, d.created_at as at
      from public.gamble_duels d join public.profiles p on p.id = d.from_id
      where d.status = 'open' and d.from_id <> me and (d.to_id is null or d.to_id = me)
      order by d.created_at desc limit 20) x), '[]'::json),
    'mine', coalesce((select json_agg(x order by x.at desc) from (
      select d.id, d.bet, t.username as "to", d.created_at as at
      from public.gamble_duels d left join public.profiles t on t.id = d.to_id
      where d.status = 'open' and d.from_id = me) x), '[]'::json),
    'past', coalesce((select json_agg(x order by x.at desc) from (
      select d.id, d.bet, case when d.from_id = me then b.username else f.username end as other, d.winner = me as won, d.done_at as at
      from public.gamble_duels d join public.profiles f on f.id = d.from_id left join public.profiles b on b.id = d.by_id
      where d.status = 'done' and me in (d.from_id, d.by_id)
      order by d.done_at desc limit 10) x), '[]'::json),
    'history', coalesce((select json_agg(x order by x.at desc) from (
      select game, bet, payout, at from public.gamble_log where user_id = me and not (game = 'duel' and pick = 'made')
      order by at desc limit 10) x), '[]'::json));
end $$;
revoke all on function public.duel_list() from public, anon;
grant execute on function public.duel_list() to authenticated;

-- ---------- Ranked 2v2 (v14.3) ----------
-- A rating per player (starts at 1000, Elo), changed only here and only by whole ranked matches played on a game server.
-- The game server makes a code for each ranked match and tells everyone in it. Each player's own game then calls
-- ranked_start(code, squad) as the match begins and ranked_end(code, …) when it ends. Nobody can move their rating alone:
--   * the result counts once both teams have reported the same one;
--   * different results from the two teams = the match doesn't count;
--   * if only one team reports (the other shut the page), it counts 45 minutes after the start, or at once when everyone
--     on the other team pressed Leave;
--   * whoever pressed Leave and didn't come back loses the match, whatever the score;
--   * at most 8 counted matches a day against the same opponent, so two accounts can't push each other up.
create table if not exists public.ranked_players (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  rating  integer not null default 1000 check (rating >= 0),
  peak    integer not null default 1000,
  played  integer not null default 0,
  won     integer not null default 0,
  lost    integer not null default 0,
  drawn   integer not null default 0,
  last_at timestamptz
);
create index if not exists ranked_players_rating on public.ranked_players (rating desc);
create table if not exists public.ranked_matches (
  id         text primary key check (id ~ '^[a-z0-9]{24}$'),
  started_at timestamptz not null default now(),
  status     text not null default 'open' check (status in ('open', 'done', 'void')),
  why        text,                    -- why it doesn't count
  winner     smallint,                -- the squad that won (0 / 1), -1 = a draw
  score      smallint[],
  done_at    timestamptz
);
create index if not exists ranked_matches_open on public.ranked_matches (started_at) where status = 'open';
create table if not exists public.ranked_seats (
  match_id    text not null references public.ranked_matches(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  squad       smallint not null check (squad in (0, 1)),
  gone        boolean not null default false,       -- pressed Leave
  reported_at timestamptz,
  winner      smallint, score smallint[], reason text,      -- what this player's game says
  before      integer, delta integer,                       -- filled in when it counts
  primary key (match_id, user_id)
);
create index if not exists ranked_seats_user on public.ranked_seats (user_id);
alter table public.ranked_players enable row level security;
alter table public.ranked_matches enable row level security;
alter table public.ranked_seats enable row level security;
revoke all on public.ranked_players, public.ranked_matches, public.ranked_seats from anon, authenticated;

-- (inside only) settle one match if it can be settled
create or replace function public.ranked_settle(p_match text) returns void
language plpgsql security definer set search_path = public as $$
declare
  m public.ranked_matches%rowtype; r0 integer; r1 integer; n0 integer; n1 integer; kinds integer; w smallint; sc smallint[]; rs text; last_rep timestamptz;
  a0 numeric; a1 numeric; e0 numeric; s record; res numeric; k integer; d integer; reason_ text;
begin
  select * into m from public.ranked_matches where id = p_match for update;
  if not found or m.status <> 'open' then return; end if;
  select count(*) filter (where squad = 0), count(*) filter (where squad = 1),
         count(*) filter (where squad = 0 and reported_at is not null), count(*) filter (where squad = 1 and reported_at is not null),
         count(distinct (winner, score)) filter (where reported_at is not null), max(reported_at)
    into n0, n1, r0, r1, kinds, last_rep from public.ranked_seats where match_id = p_match;
  if r0 + r1 = 0 then
    if m.started_at < now() - interval '3 hours' then update public.ranked_matches set status = 'void', why = 'no result', done_at = now() where id = p_match; end if;
    return;
  end if;
  if n0 = 0 or n1 = 0 then reason_ := 'the other team was not logged in';
  elsif kinds > 1 then reason_ := 'the teams reported different results';
  end if;
  select winner, score, reason into w, sc, rs from public.ranked_seats where match_id = p_match and reported_at is not null order by reported_at limit 1;
  if reason_ is null and (r0 = 0 or r1 = 0) then
    -- only one team has said how it ended: is the other one gone for good, or do we wait a little?
    if not exists (select 1 from public.ranked_seats where match_id = p_match and squad = (case when r0 = 0 then 0 else 1 end) and not gone)
       or m.started_at < now() - interval '45 minutes' then null;
    else return; end if;
  end if;
  -- (a match that was over before it had begun)
  if reason_ is null and last_rep < m.started_at + (case when rs = 'forfeit' then interval '60 seconds' else interval '3 minutes' end) then reason_ := 'it was too short'; end if;
  if reason_ is null and exists (
    select 1 from public.ranked_seats x join public.ranked_seats y on y.match_id = x.match_id and y.squad <> x.squad
    where x.match_id = p_match and x.squad = 0 and (
      select count(*) from public.ranked_seats p join public.ranked_seats q on q.match_id = p.match_id and q.squad <> p.squad
        join public.ranked_matches o on o.id = p.match_id
      where p.user_id = x.user_id and q.user_id = y.user_id and o.status = 'done' and o.done_at > now() - interval '24 hours') >= 8)
  then reason_ := 'you have played each other 8 times today'; end if;
  if reason_ is not null then
    update public.ranked_matches set status = 'void', why = reason_, done_at = now() where id = p_match;
    return;
  end if;
  insert into public.ranked_players (user_id) select user_id from public.ranked_seats where match_id = p_match on conflict do nothing;
  perform 1 from public.ranked_players where user_id in (select user_id from public.ranked_seats where match_id = p_match) order by user_id for update;
  select avg(p.rating) filter (where t.squad = 0), avg(p.rating) filter (where t.squad = 1) into a0, a1
    from public.ranked_seats t join public.ranked_players p on p.user_id = t.user_id where t.match_id = p_match;
  e0 := 1 / (1 + power(10::numeric, (a1 - a0) / 400));       -- how much of the match team 0 was expected to win
  for s in select t.user_id, t.squad, t.gone, p.rating, p.played from public.ranked_seats t join public.ranked_players p on p.user_id = t.user_id where t.match_id = p_match order by t.user_id loop
    res := case when s.gone then 0 when w = -1 then 0.5 when w = s.squad then 1 else 0 end;
    k := case when s.played < 10 then 48 else 32 end;        -- the first ten matches move you faster
    d := round(k * (res - case when s.squad = 0 then e0 else 1 - e0 end));
    if res = 1 then d := greatest(d, 1); elsif res = 0 then d := least(d, -1); end if;
    d := greatest(d, -s.rating);
    update public.ranked_players set rating = rating + d, peak = greatest(peak, rating + d), played = played + 1,
      won = won + (res = 1)::int, lost = lost + (res = 0)::int, drawn = drawn + (res = 0.5)::int, last_at = now() where user_id = s.user_id;
    update public.ranked_seats set before = s.rating, delta = d where match_id = p_match and user_id = s.user_id;
  end loop;
  update public.ranked_matches set status = 'done', winner = w, score = sc, done_at = now() where id = p_match;
end $$;
revoke all on function public.ranked_settle(text) from public, anon, authenticated;

-- (inside only) matches of mine that waited for the other team long enough
create or replace function public.ranked_due(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare x text;
begin
  for x in select m.id from public.ranked_matches m join public.ranked_seats t on t.match_id = m.id
    where t.user_id = p_user and m.status = 'open' and m.started_at < now() - interval '45 minutes' order by m.started_at limit 20 loop
    perform public.ranked_settle(x);
  end loop;
end $$;
revoke all on function public.ranked_due(uuid) from public, anon, authenticated;

-- (inside only) what one match did for one player
create or replace function public.ranked_line(p_match text, p_user uuid) returns json
language sql security definer set search_path = public stable as $$
  select json_build_object('status', m.status, 'why', m.why, 'delta', t.delta, 'before', t.before, 'left', t.gone,
    'rating', coalesce(p.rating, 1000), 'played', coalesce(p.played, 0))
  from public.ranked_matches m join public.ranked_seats t on t.match_id = m.id and t.user_id = p_user
  left join public.ranked_players p on p.user_id = p_user where m.id = p_match;
$$;
revoke all on function public.ranked_line(text, uuid) from public, anon, authenticated;

-- a ranked match has begun and I am in it (also when I come back into it: then I haven't left after all)
create or replace function public.ranked_start(p_match text, p_squad integer) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m public.ranked_matches%rowtype; mine integer;
begin
  if me is null then raise exception 'not logged in'; end if;
  if p_match is null or p_match !~ '^[a-z0-9]{24}$' or p_squad is null or p_squad not in (0, 1) then raise exception 'bad match'; end if;
  perform public.ranked_due(me);
  if (select count(*) from public.ranked_seats t join public.ranked_matches x on x.id = t.match_id where t.user_id = me and x.started_at > now() - interval '10 minutes') > 12 then raise exception 'too many matches'; end if;
  insert into public.ranked_matches (id) values (p_match) on conflict (id) do nothing;
  select * into m from public.ranked_matches where id = p_match for update;
  update public.ranked_seats set gone = false where match_id = p_match and user_id = me and m.status = 'open' returning squad into mine;
  if mine is null and m.status = 'open' and m.started_at > now() - interval '3 minutes'
     and (select count(*) from public.ranked_seats where match_id = p_match and squad = p_squad) < 2 then
    insert into public.ranked_seats (match_id, user_id, squad) values (p_match, me, p_squad) on conflict do nothing;
    mine := p_squad;
  end if;
  return json_build_object('in', mine is not null);
end $$;
revoke all on function public.ranked_start(text, integer) from public, anon;
grant execute on function public.ranked_start(text, integer) to authenticated;

-- how it ended: the squad that won (0 / 1, -1 = a draw), the rounds of squad 0 and squad 1, and 'score' / 'draw' / 'forfeit'.
-- Ask again with the same numbers to see whether the other team's result has come in.
create or replace function public.ranked_end(p_match text, p_winner integer, p_a integer, p_b integer, p_reason text) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not logged in'; end if;
  perform 1 from public.ranked_matches where id = p_match for update;
  if not found or not exists (select 1 from public.ranked_seats where match_id = p_match and user_id = me) then return null; end if;
  if p_winner is null or p_a is null or p_b is null or p_a not between 0 and 9 or p_b not between 0 and 9 or not (case p_reason
      when 'score' then (p_winner = 0 and p_a = 9 and p_b < 9) or (p_winner = 1 and p_b = 9 and p_a < 9)
      when 'draw' then p_winner = -1 and p_a = 8 and p_b = 8
      when 'forfeit' then p_winner in (0, 1) and p_a < 9 and p_b < 9
      else false end) then raise exception 'bad result'; end if;
  update public.ranked_seats t set reported_at = now(), winner = p_winner, score = array[p_a, p_b]::smallint[], reason = p_reason, gone = false
    from public.ranked_matches m where m.id = p_match and m.status = 'open' and t.match_id = p_match and t.user_id = me and t.reported_at is null;
  perform public.ranked_settle(p_match);
  return public.ranked_line(p_match, me);
end $$;
revoke all on function public.ranked_end(text, integer, integer, integer, text) from public, anon;
grant execute on function public.ranked_end(text, integer, integer, integer, text) to authenticated;

-- I pressed Leave in the middle of it
create or replace function public.ranked_leave(p_match text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not logged in'; end if;
  perform 1 from public.ranked_matches where id = p_match for update;
  update public.ranked_seats t set gone = true from public.ranked_matches m
    where m.id = p_match and m.status = 'open' and t.match_id = p_match and t.user_id = auth.uid() and t.reported_at is null;
  perform public.ranked_settle(p_match);
end $$;
revoke all on function public.ranked_leave(text) from public, anon;
grant execute on function public.ranked_leave(text) to authenticated;

-- my rating, my last matches, how many still wait for the other team's result
create or replace function public.ranked_me() returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); p public.ranked_players%rowtype;
begin
  if me is null then raise exception 'not logged in'; end if;
  perform public.ranked_due(me);
  select * into p from public.ranked_players where user_id = me;
  return json_build_object('rating', coalesce(p.rating, 1000), 'peak', coalesce(p.peak, 1000), 'played', coalesce(p.played, 0),
    'won', coalesce(p.won, 0), 'lost', coalesce(p.lost, 0), 'drawn', coalesce(p.drawn, 0),
    'waiting', (select count(*) from public.ranked_seats t join public.ranked_matches m on m.id = t.match_id where t.user_id = me and m.status = 'open' and t.reported_at is not null),
    'last', coalesce((select json_agg(x) from (
      select m.done_at as at, t.delta, m.winner = -1 and not t.gone as drawn, m.winner = t.squad and not t.gone as won, t.gone as "left",
        case when t.squad = 0 then m.score[1] else m.score[2] end as mine, case when t.squad = 0 then m.score[2] else m.score[1] end as theirs,
        (select string_agg(q.username, ', ' order by q.username) from public.ranked_seats o join public.profiles q on q.id = o.user_id where o.match_id = m.id and o.squad <> t.squad) as versus
      from public.ranked_seats t join public.ranked_matches m on m.id = t.match_id
      where t.user_id = me and m.status = 'done' order by m.done_at desc limit 10) x), '[]'::json));
end $$;
revoke all on function public.ranked_me() from public, anon;
grant execute on function public.ranked_me() to authenticated;

-- the board: the best 50 with at least 3 matches, and my own line even if I am further down. Anyone can look.
create or replace function public.ranked_board() returns json
language sql security definer set search_path = public stable as $$
  select json_build_object(
    'top', coalesce((select json_agg(x) from (select q.username as name, p.rating, p.played, p.won, p.lost, p.drawn from public.ranked_players p join public.profiles q on q.id = p.user_id
      where p.played >= 3 order by p.rating desc, p.won desc, q.username limit 50) x), '[]'::json),
    'me', (select json_build_object('name', q.username, 'rating', p.rating, 'played', p.played, 'won', p.won, 'lost', p.lost, 'drawn', p.drawn,
      'rank', case when p.played >= 3 then (select count(*) + 1 from public.ranked_players o where o.played >= 3 and o.rating > p.rating) end)
      from public.ranked_players p join public.profiles q on q.id = p.user_id where p.user_id = auth.uid()));
$$;
revoke all on function public.ranked_board() from public;
grant execute on function public.ranked_board() to anon, authenticated;

-- the ranks of the people in a room, by the same tickets their skins are looked up with
create or replace function public.ranked_cards(p_tickets text[]) returns json
language sql security definer set search_path = public stable as $$
  select coalesce(json_object_agg(q.skin_ticket, json_build_array(coalesce(p.rating, 1000), coalesce(p.played, 0))), '{}'::json)
  from public.profiles q left join public.ranked_players p on p.user_id = q.id
  where q.skin_ticket = any ((coalesce(p_tickets, '{}'::text[]))[1:16]);
$$;
revoke all on function public.ranked_cards(text[]) from public;
grant execute on function public.ranked_cards(text[]) to anon, authenticated;
