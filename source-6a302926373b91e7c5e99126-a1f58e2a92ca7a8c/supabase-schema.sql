-- ================================================================
-- NexPlay Portal — Supabase Database Schema
-- Run this in: Supabase Dashboard → SQL Editor
-- ================================================================

-- Enable UUID generation
create extension if not exists "uuid-ossp";

-- ----------------------------------------------------------------
-- 1. PROFILES TABLE
--    Linked to auth.users. One row per registered player.
-- ----------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid        references auth.users(id) on delete cascade primary key,
  username    text        unique not null,
  player_pid  text        not null,
  is_banned   boolean     default false,
  xp          integer     default 0 check (xp >= 0),
  level       integer     default 1 check (level >= 1),
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

comment on table public.profiles is 'Player profiles linked to Supabase auth users.';

-- ----------------------------------------------------------------
-- 2. SYSTEM NOTICES TABLE
--    Admin-posted platform-wide broadcast messages.
-- ----------------------------------------------------------------
create table if not exists public.system_notices (
  id          uuid        default gen_random_uuid() primary key,
  message     text        not null check (char_length(message) > 0 and char_length(message) <= 200),
  created_at  timestamptz default now()
);

comment on table public.system_notices is 'Platform-wide broadcast notices posted by admin.';

-- ----------------------------------------------------------------
-- 3. ROW LEVEL SECURITY
-- ----------------------------------------------------------------
alter table public.profiles       enable row level security;
alter table public.system_notices enable row level security;

-- Profiles: anyone can read
create policy "profiles_select_all" on public.profiles
  for select using (true);

-- Profiles: users can update their own row
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id);

-- Profiles: only insert own row
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = id);

-- Profiles: admin can update any row (for bans)
create policy "profiles_admin_update" on public.profiles
  for update using (
    exists (
      select 1 from public.profiles
      where id = auth.uid() and username = 'admin'
    )
  );

-- System notices: anyone can read
create policy "notices_select_all" on public.system_notices
  for select using (true);

-- System notices: only admin can insert
create policy "notices_admin_insert" on public.system_notices
  for insert with check (
    exists (
      select 1 from public.profiles
      where id = auth.uid() and username = 'admin'
    )
  );

-- System notices: only admin can delete
create policy "notices_admin_delete" on public.system_notices
  for delete using (
    exists (
      select 1 from public.profiles
      where id = auth.uid() and username = 'admin'
    )
  );

-- ----------------------------------------------------------------
-- 4. AUTO-CREATE PROFILE ON SIGNUP
--    Triggered by auth.users INSERT.
-- ----------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_username text;
  v_pid      text;
begin
  -- Prefer username from metadata, fall back to email prefix
  v_username := lower(coalesce(
    new.raw_user_meta_data->>'username',
    split_part(new.email, '@', 1)
  ));

  -- Sanitize: keep only alphanumeric + underscore, max 20 chars
  v_username := regexp_replace(v_username, '[^a-z0-9_]', '', 'g');
  v_username := left(v_username, 20);

  -- Fallback if empty after sanitization
  if v_username = '' then
    v_username := 'player' || floor(random() * 9999)::text;
  end if;

  -- Ensure username uniqueness by appending a counter if needed
  declare
    v_base text := v_username;
    v_n    int  := 1;
  begin
    while exists (select 1 from public.profiles where username = v_username) loop
      v_username := v_base || v_n::text;
      v_n := v_n + 1;
    end loop;
  end;

  -- Generate unique Player ID token
  v_pid := '#' || lpad(floor(random() * 99999)::text, 5, '0');

  insert into public.profiles (id, username, player_pid, is_banned, xp, level)
  values (new.id, v_username, v_pid, false, 0, 1);

  return new;
end;
$$;

-- Attach trigger
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ----------------------------------------------------------------
-- 5. REALTIME — Enable change streams on both tables
-- ----------------------------------------------------------------
alter publication supabase_realtime add table public.profiles;
alter publication supabase_realtime add table public.system_notices;

-- ----------------------------------------------------------------
-- 6. UPDATED_AT TRIGGER
-- ----------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute procedure public.set_updated_at();

-- ----------------------------------------------------------------
-- DONE. Run the above SQL in Supabase SQL Editor.
-- Also configure Authentication → Email → "Confirm email" to
-- "Disabled" for instant signups during development, or leave
-- enabled for production.
-- ----------------------------------------------------------------
