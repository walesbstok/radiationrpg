-- Radiation — schemat bazy Supabase.
-- Wklej całość w Supabase → SQL Editor → Run.

-- Tabela postaci: jeden wiersz = jedna postać, cały stan gry w kolumnie data (jsonb).
create table if not exists public.characters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists characters_user_id_idx on public.characters (user_id);

-- Row Level Security: użytkownik widzi i edytuje tylko własne postacie.
alter table public.characters enable row level security;

drop policy if exists "characters_select_own" on public.characters;
create policy "characters_select_own"
  on public.characters for select
  using (auth.uid() = user_id);

drop policy if exists "characters_insert_own" on public.characters;
create policy "characters_insert_own"
  on public.characters for insert
  with check (auth.uid() = user_id);

drop policy if exists "characters_update_own" on public.characters;
create policy "characters_update_own"
  on public.characters for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "characters_delete_own" on public.characters;
create policy "characters_delete_own"
  on public.characters for delete
  using (auth.uid() = user_id);

-- Limit: maksymalnie 3 postacie na konto (wymuszony w bazie, niezależnie od UI).
create or replace function public.enforce_character_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select count(*) from public.characters where user_id = new.user_id) >= 3 then
    raise exception 'Limit 3 postaci na konto został osiągnięty.';
  end if;
  return new;
end;
$$;

drop trigger if exists characters_limit_trigger on public.characters;
create trigger characters_limit_trigger
  before insert on public.characters
  for each row execute function public.enforce_character_limit();
