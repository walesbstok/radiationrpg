-- Radiation — panel administratora / Mistrza Gry.
-- Wklej całość w Supabase → SQL Editor → Run.
-- Skrypt jest idempotentny: można go uruchamiać wielokrotnie.
--
-- WAŻNA KOLEJNOŚĆ:
-- 1. Najpierw zarejestruj się w grze na email l.walesiuk@gmail.com
--    i potwierdź konto linkiem z emaila (konto musi istnieć w auth.users).
-- 2. Dopiero potem uruchom ten skrypt. Jeśli uruchomisz go przed rejestracją,
--    tabele i polityki powstaną, ale administrator się nie dopisze —
--    po rejestracji uruchom skrypt jeszcze raz.
-- 3. Wyloguj się i zaloguj ponownie w grze — pojawi się „Panel Mistrza Gry”.

-- Tabela administratorów gry.
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;

drop policy if exists "admins_select_own" on public.admins;
create policy "admins_select_own"
  on public.admins for select
  using (auth.uid() = user_id);

grant select on public.admins to authenticated;

-- Czy zalogowany użytkownik jest administratorem?
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admins where user_id = auth.uid()
  );
$$;

revoke execute on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- Administrator gry: Łukasz (konto musi już istnieć — patrz uwaga na górze).
insert into public.admins (user_id, email)
select id, email
from auth.users
where lower(email) = lower('l.walesiuk@gmail.com')
on conflict (user_id) do nothing;

-- Administrator widzi, edytuje i usuwa WSZYSTKIE postacie
-- (obok istniejących polityk „tylko własne” ze schema.sql).
-- Trigger limitu 3 postaci działa tylko przy INSERT, więc edycja przez
-- administratora nie jest przez niego blokowana.
drop policy if exists "characters_select_admin" on public.characters;
create policy "characters_select_admin"
  on public.characters for select
  using (public.is_admin());

drop policy if exists "characters_update_admin" on public.characters;
create policy "characters_update_admin"
  on public.characters for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "characters_delete_admin" on public.characters;
create policy "characters_delete_admin"
  on public.characters for delete
  using (public.is_admin());

grant select, update, delete on public.characters to authenticated;

-- Ogłoszenia Mistrza Gry: czytają wszyscy zalogowani,
-- dodaje i usuwa tylko administrator.
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid()
);

alter table public.announcements enable row level security;

drop policy if exists "announcements_select_authenticated" on public.announcements;
create policy "announcements_select_authenticated"
  on public.announcements for select
  to authenticated
  using (true);

drop policy if exists "announcements_insert_admin" on public.announcements;
create policy "announcements_insert_admin"
  on public.announcements for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "announcements_delete_admin" on public.announcements;
create policy "announcements_delete_admin"
  on public.announcements for delete
  to authenticated
  using (public.is_admin());

grant select, insert, delete on public.announcements to authenticated;

-- Lista graczy dla panelu Mistrza Gry (emaile są w auth.users,
-- niedostępnej bezpośrednio z frontu — stąd funkcja security definer).
create or replace function public.admin_list_players()
returns table (
  user_id uuid,
  email text,
  created_at timestamptz,
  liczba_postaci bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Brak uprawnień administratora.' using errcode = '42501';
  end if;

  return query
  select
    u.id,
    u.email::text,
    u.created_at,
    count(c.id)
  from auth.users u
  left join public.characters c on c.user_id = u.id
  group by u.id, u.email, u.created_at
  order by u.created_at asc;
end;
$$;

revoke execute on function public.admin_list_players() from public;
grant execute on function public.admin_list_players() to authenticated;
