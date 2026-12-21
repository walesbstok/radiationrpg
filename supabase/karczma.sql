-- Radiation — Karczma: gracze piszą do siebie jako swoje postacie,
-- a Mistrz Gry może nagrodzić akcję/wiadomość punktami XP.
-- Wklej całość w Supabase → SQL Editor → Run.
-- Skrypt jest idempotentny: można go uruchamiać wielokrotnie.
--
-- WYMAGA wcześniej uruchomionych: supabase/schema.sql (tabela characters)
-- oraz supabase/admin.sql (tabela admins i funkcja is_admin()).

-- Wiadomości karczmy. character_name to migawka nazwy postaci z chwili
-- wysyłki — wiadomość zostaje czytelna także po usunięciu postaci
-- (character_id ustawia się wtedy na null).
create table if not exists public.tavern_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  character_id uuid references public.characters (id) on delete set null,
  character_name text not null check (char_length(character_name) between 1 and 80),
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  xp_awarded int not null default 0 check (xp_awarded >= 0),
  xp_awarded_by uuid references auth.users (id) on delete set null,
  xp_awarded_at timestamptz
);

create index if not exists tavern_messages_created_at_idx
  on public.tavern_messages (created_at desc);
create index if not exists tavern_messages_character_id_idx
  on public.tavern_messages (character_id);

alter table public.tavern_messages enable row level security;

-- Czytają wszyscy zalogowani gracze.
drop policy if exists "tavern_select_authenticated" on public.tavern_messages;
create policy "tavern_select_authenticated"
  on public.tavern_messages for select
  to authenticated
  using (true);

-- Pisze się tylko jako własna postać: autor = zalogowany użytkownik,
-- a character_id musi wskazywać postać należącą do tego użytkownika.
-- xp_awarded nie da się ustawić przy wysyłce (musi być 0).
drop policy if exists "tavern_insert_own_character" on public.tavern_messages;
create policy "tavern_insert_own_character"
  on public.tavern_messages for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and character_id is not null
    and xp_awarded = 0
    and xp_awarded_by is null
    and xp_awarded_at is null
    and exists (
      select 1 from public.characters c
      where c.id = character_id and c.user_id = auth.uid()
    )
  );

-- Usuwać może autor własnej wiadomości albo administrator (moderacja).
drop policy if exists "tavern_delete_own_or_admin" on public.tavern_messages;
create policy "tavern_delete_own_or_admin"
  on public.tavern_messages for delete
  to authenticated
  using (auth.uid() = user_id or public.is_admin());

-- Bezpośredni update wiadomości tylko dla administratora
-- (przyznawanie XP idzie przez funkcję award_tavern_xp poniżej).
drop policy if exists "tavern_update_admin" on public.tavern_messages;
create policy "tavern_update_admin"
  on public.tavern_messages for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select, insert, delete, update on public.tavern_messages to authenticated;

-- Nagroda XP od Mistrza Gry za wiadomość/akcję w karczmie.
-- Tylko administrator, kwota 1–500 XP. Aktualizuje postać w characters.data
-- tą samą logiką co gra (progi poziomów z data.js: poziomyXP, powyżej
-- 3300 XP każdy kolejny poziom co 1200 XP; awans: +1 PŻ maks. i +1 PŻ,
-- +10 punktów rozwoju), dopisuje wpis do dziennika postaci i sumuje
-- xp_awarded na wiadomości. Zwraca jsonb z nowym XP i poziomem postaci.
create or replace function public.award_tavern_xp(message_id uuid, amount int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  msg public.tavern_messages%rowtype;
  char_row public.characters%rowtype;
  progi constant int[] := array[0,100,250,450,700,1000,1400,1900,2500,3300];
  nowy_xp int;
  stary_poziom int;
  nowy_poziom int;
  pz int;
  pz_max int;
  punkty int;
  dziennik jsonb;
  wpis jsonb;
  i int;
begin
  if not public.is_admin() then
    raise exception 'Tylko Mistrz Gry może przyznawać XP w karczmie.'
      using errcode = '42501';
  end if;
  if amount is null or amount < 1 or amount > 500 then
    raise exception 'Kwota XP musi być liczbą od 1 do 500.'
      using errcode = '22023';
  end if;

  select * into msg from public.tavern_messages where id = message_id;
  if not found then
    raise exception 'Nie ma takiej wiadomości w karczmie.'
      using errcode = 'P0002';
  end if;
  if msg.character_id is null then
    raise exception 'Postać autora tej wiadomości została usunięta — nie można przyznać XP.'
      using errcode = 'P0002';
  end if;

  select * into char_row from public.characters where id = msg.character_id
    for update;
  if not found then
    raise exception 'Postać autora tej wiadomości została usunięta — nie można przyznać XP.'
      using errcode = 'P0002';
  end if;

  nowy_xp := coalesce((char_row.data -> 'postac' ->> 'xp')::int, 0) + amount;
  stary_poziom := coalesce((char_row.data -> 'postac' ->> 'poziom')::int, 1);
  pz := coalesce((char_row.data -> 'postac' ->> 'pz')::int, 0);
  pz_max := coalesce((char_row.data -> 'postac' ->> 'pzMax')::int, pz);
  punkty := coalesce((char_row.data -> 'postac' ->> 'punktyRozwoju')::int, 0);

  -- Poziom z progów, dokładnie jak dodajXP() w app.js.
  nowy_poziom := 1;
  for i in 1 .. array_length(progi, 1) loop
    if nowy_xp >= progi[i] then
      nowy_poziom := i;
    end if;
  end loop;
  if nowy_xp >= 3300 then
    nowy_poziom := 10 + floor((nowy_xp - 3300) / 1200.0)::int;
  end if;
  nowy_poziom := greatest(nowy_poziom, stary_poziom);

  -- Awanse: +1 PŻ maks. i +1 PŻ oraz +10 punktów rozwoju za poziom.
  if nowy_poziom > stary_poziom then
    pz_max := pz_max + (nowy_poziom - stary_poziom);
    pz := least(pz_max, pz + (nowy_poziom - stary_poziom));
    punkty := punkty + 10 * (nowy_poziom - stary_poziom);
  end if;

  -- Wpis do dziennika postaci (struktura jak w grze: [{dzien, tekst, klasa}]).
  dziennik := coalesce(char_row.data -> 'dziennik', '[]'::jsonb);
  if jsonb_typeof(dziennik) <> 'array' then
    dziennik := '[]'::jsonb;
  end if;
  wpis := jsonb_build_object(
    'dzien', coalesce((char_row.data ->> 'dzien')::int, 1),
    'tekst', 'Mistrz Gry: +' || amount || ' XP za akcję w karczmie (razem '
      || nowy_xp || ' XP, poziom ' || nowy_poziom || ').',
    'klasa', 'gold'
  );
  dziennik := jsonb_build_array(wpis) || dziennik;
  -- Gra trzyma maks. 120 wpisów dziennika.
  select coalesce(jsonb_agg(elem order by ord), '[]'::jsonb)
    into dziennik
    from (
      select elem, ord
      from jsonb_array_elements(dziennik) with ordinality as t(elem, ord)
      where ord <= 120
    ) s;

  update public.characters
  set data = jsonb_set(
        jsonb_set(
          jsonb_set(
            jsonb_set(
              jsonb_set(
                jsonb_set(char_row.data, '{postac,xp}', to_jsonb(nowy_xp)),
                '{postac,poziom}', to_jsonb(nowy_poziom)),
              '{postac,pz}', to_jsonb(pz)),
            '{postac,pzMax}', to_jsonb(pz_max)),
          '{postac,punktyRozwoju}', to_jsonb(punkty)),
        '{dziennik}', dziennik),
      updated_at = now()
  where id = char_row.id;

  update public.tavern_messages
  set xp_awarded = xp_awarded + amount,
      xp_awarded_by = auth.uid(),
      xp_awarded_at = now()
  where id = message_id
  returning xp_awarded into msg.xp_awarded;

  return jsonb_build_object(
    'character_id', char_row.id,
    'character_name', msg.character_name,
    'awarded', amount,
    'xp_awarded_total', msg.xp_awarded,
    'xp', nowy_xp,
    'poziom', nowy_poziom,
    'poziom_wzrost', nowy_poziom > stary_poziom
  );
end;
$$;

revoke execute on function public.award_tavern_xp(uuid, int) from public;
grant execute on function public.award_tavern_xp(uuid, int) to authenticated;
