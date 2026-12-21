# Radiation — gra online (PWA + Supabase + GitHub Pages)

Tekstowa gra RPG / klikanka postapokaliptyczna na podstawie finalnego podręcznika
gry Radiation. Mechanika **SUZI**, testy **k100**, 12 miast Nowej Polski, podróże,
questy, handel, walka turowa ze stworami z bestiariusza, rozwój postaci.

Gra jest **online**: każdy gracz loguje się na email i ma **maksymalnie 3 postacie**
zapisane na serwerze (dostępne z każdego urządzenia).

- **Front:** statyczne pliki (HTML/CSS/vanilla JS) hostowane za darmo na **GitHub Pages**.
- **Backend:** darmowy **Supabase** — Auth (email + hasło) i baza Postgres z tabelą
  `characters`. Bezpieczeństwo zapewniają reguły RLS (każdy widzi tylko swoje postacie),
  a limit 3 postaci wymusza trigger w bazie.
- Service worker cache'uje tylko pliki gry; dane postaci zawsze pobierane są z Supabase.


## Interfejs (kierunek B: karciany, jasny i czytelny)

- **Dolna nawigacja** (zawsze widoczna po zalogowaniu, safe-area):
  Gra · Postać · Karczma · Kodeks · Więcej — ikona + podpis, aktywna zakładka
  wyróżniona bursztynową pigułką. W „Więcej”: Panel Mistrza Gry (tylko admin),
  Moje postacie, Zapisz, Wyloguj, email konta i status zapisu.
- **HUD u góry**: imię postaci, profesja/pakiet, poziom, gamble oraz paski
  PŻ/PE/PN z liczbami. Bez wybranej postaci — prosty nagłówek z logo ☢.
- **Paleta**: papierowe jasne tło, białe karty, ciemnozielona karta miasta,
  bursztynowy akcent (gamble/XP/główne akcje). Tekst bazowy 16 px,
  cele dotykowe min. 48 px, status nigdy samym kolorem (ikony/etykiety/▲▼).
- Ekran gry to karty: karta miasta, karta zleceń, akcje z hierarchią
  (Podróż/Szaber/Zlecenia wyróżnione) i dziennik. Podróż i handel to karty
  wierszowe zamiast tabel; walka ma kartę wroga z dużym paskiem PŻ i duże
  akcje na dole; karczma to dymki czatu ze złotymi odznakami XP; Kodeks to
  czytnik; ekwipunek pokazuje sylwetkę ze slotami, siatkę plecaka i porównanie
  broni/pancerza (▲▼=) względem założonego sprzętu.

## Uruchomienie krok po kroku

### 1. Załóż darmowy projekt Supabase

1. Wejdź na <https://supabase.com> i załóż konto (możesz przez GitHub).
2. Kliknij **New project**, wybierz nazwę (np. `radiation`), ustaw hasło bazy
   (zapisz je, nie będzie potrzebne w grze) i region np. Frankfurt.
3. Poczekaj, aż projekt się utworzy.

### 2. Utwórz tabelę postaci

1. W projekcie Supabase otwórz **SQL Editor** (ikona w lewym menu).
2. Kliknij **New query**, wklej całą zawartość pliku
   [`supabase/schema.sql`](supabase/schema.sql) i kliknij **Run**.
3. Powinieneś zobaczyć komunikat o sukcesie. W **Table Editor** pojawi się tabela
   `characters`.

### 3. Podłącz grę do projektu

1. W Supabase otwórz **Settings → API** (albo **Project Settings → API Keys**).
2. Skopiuj **Project URL** oraz klucz **anon / public**.
3. W pliku [`config.js`](config.js) uzupełnij:

   ```js
   window.RADIATION_CONFIG = {
     SUPABASE_URL: 'https://twoj-projekt.supabase.co',
     SUPABASE_ANON_KEY: 'eyJ...' // klucz anon/public
   };
   ```

   Klucz anon jest publiczny i może leżeć w repozytorium — dostęp do danych
   ograniczają reguły RLS. **Nigdy nie wklejaj tu klucza `service_role`.**

### 4. Opublikuj na GitHub Pages

1. Utwórz na GitHubie publiczne repozytorium, np. `radiation`.
2. Wgraj do niego zawartość tego folderu (`index.html`, `app.js`, `data.js`,
   `config.js`, `style.css`, `manifest.webmanifest`, `sw.js`, `icons/`, `img/`,
   opcjonalnie `supabase/` i ten README).
3. W repozytorium otwórz **Settings → Pages** i ustaw:
   **Source: Deploy from a branch**, gałąź `main`, folder `/ (root)`. Zapisz.
4. Po chwili gra będzie dostępna pod adresem
   `https://TWOJA-NAZWA.github.io/radiation/`.

### 5. Ustaw adresy powrotne w Supabase (ważne dla rejestracji)

Żeby linki z emaila potwierdzającego konto prowadziły do gry:

1. W Supabase otwórz **Authentication → URL Configuration**.
2. **Site URL** ustaw na adres gry, np. `https://TWOJA-NAZWA.github.io/radiation/`.
3. W **Redirect URLs** dodaj ten sam adres (możesz też dodać `http://localhost:8000/`
   do testów lokalnych).

Opcjonalnie: w **Authentication → Providers → Email** możesz wyłączyć
„Confirm email”, jeśli chcesz, żeby gracze mogli grać od razu po rejestracji
bez klikania linku w emailu. Gra obsługuje oba warianty.

### 6. Graj

Otwórz adres gry, zarejestruj konto (email + hasło), potwierdź email, jeśli
Supabase o to poprosi, zaloguj się i utwórz postać. Na telefonie możesz dodać
grę do ekranu głównego (PWA — manifest i ikony są przygotowane).

## Panel administratora / Mistrza Gry

Administrator gry (Mistrz Gry) widzi w grze dodatkowy **Panel Mistrza Gry**:
listę graczy (email, data rejestracji, liczba postaci), wszystkie postacie
wszystkich graczy z podglądem karty, akcje na postaci (dodaj/odejmij gamble,
dodaj XP z awansem poziomu, ulecz do pełna, przenieś do innego miasta, usuń
postać) oraz ogłoszenia widoczne dla wszystkich graczy na ekranie postaci
i na głównym ekranie gry. Zwykli gracze panelu nie widzą — dostępu pilnują
reguły RLS i funkcja `is_admin()` w bazie, nie tylko interfejs.

### Włączenie panelu (kolejność jest ważna)

1. **Najpierw zarejestruj się w grze** na email administratora
   (`l.walesiuk@gmail.com`) i potwierdź konto linkiem z emaila.
   Konto musi istnieć, zanim baza będzie mogła oznaczyć je jako administratora.
2. W Supabase otwórz **SQL Editor → New query**, wklej całą zawartość pliku
   [`supabase/admin.sql`](supabase/admin.sql) i kliknij **Run**.
   Skrypt tworzy tabelę `admins`, funkcję `is_admin()`, dodatkowe polityki RLS
   (administrator widzi/edytuje/usuwa wszystkie postacie), tabelę `announcements`
   z ogłoszeniami oraz funkcję `admin_list_players()` z listą graczy.
   Jest idempotentny — można go uruchamiać wielokrotnie, np. jeszcze raz po
   rejestracji, jeśli za pierwszym razem konto administratora nie istniało.
3. **Wyloguj się i zaloguj ponownie** w grze — w górnym pasku i na ekranie
   postaci pojawi się przycisk **☢ Panel Mistrza Gry**.

Bez uruchomionego `admin.sql` gra działa normalnie, panel po prostu się nie
pokazuje. Aby dodać kolejnego administratora, dopisz go w tabeli `admins`
(np. analogicznym `insert ... select ... from auth.users where email = '...'`
w SQL Editorze).

## Karczma

**Karczma „Pod Promiennym Kuflem”** to wspólny czat klimatyczny: gracze piszą
do siebie **jako swoje postacie** (wiadomość pokazuje nazwę postaci, nie email
gracza). Wejście przyciskiem **🍺 Karczma** w górnym pasku albo z głównego
ekranu gry; pisze się aktywną postacią, więc najpierw trzeba ją wybrać
z listy postaci. Wiadomości odświeżają się same co ok. 5 sekund, widać
ostatnie 100, jedna wiadomość ma maks. 1000 znaków.

Mistrz Gry (administrator) widzi przy każdej wiadomości przyciski nagrody
**+5 / +10 / +25 XP** oraz pole własnej kwoty (1–500 XP). Przyznane XP trafia
od razu na postać autora (z awansem poziomu i wpisem do jej dziennika),
a przy wiadomości pojawia się oznaczenie „+X XP od MG” (suma nagród).
MG może też usuwać wiadomości (moderacja); gracz może usunąć własną.

### Włączenie karczmy

Wymaga wcześniej uruchomionych `supabase/schema.sql` i `supabase/admin.sql`
(panel Mistrza Gry). Potem w Supabase otwórz **SQL Editor → New query**,
wklej całą zawartość pliku [`supabase/karczma.sql`](supabase/karczma.sql)
i kliknij **Run**. Skrypt tworzy tabelę `tavern_messages` z regułami RLS
(czytają zalogowani, pisze się tylko jako własna postać, usuwa autor lub MG)
oraz funkcję `award_tavern_xp()` przyznającą XP. Jest idempotentny —
można go uruchamiać wielokrotnie. Bez niego gra działa normalnie,
a karczma pokazuje komunikat „Karczma nie jest jeszcze otwarta”.

## Kodeks (Biblioteka)

Po zalogowaniu każdy gracz ma dostęp do **Kodeksu** (przycisk 📚 w górnym pasku,
na ekranie postaci i w akcjach gry) — opisów i opowiadań z podręcznika finalnego,
bez mechaniki liczbowej. Kodeks działa też przed wyborem postaci.

- Kategorie: Świat i historia, Regiony i miasta, Frakcje, Ważne postacie,
  Wierzenia i zjawiska, Bestiariusz, Profesje, Opowiadania (razem 235 wpisów).
- Wyszukiwarka po tytule i treści (działa też bez polskich znaków),
  spis treści z zajawkami, czytanie wpisu z nawigacją poprzedni/następny
  w kategorii.
- Przeczytane wpisy są oznaczone ✓, a postęp (x/235 i per kategoria)
  zapisuje się w localStorage przeglądarki — nie na koncie, więc na innym
  urządzeniu postęp zaczyna się od zera.
- Treść jest w pliku `biblioteka.js` (generowana z podręcznika); nie wymaga
  żadnych zmian w Supabase.

## Test lokalny

```bash
cd gra
python3 -m http.server 8000
# otwórz http://localhost:8000
```

Bez uzupełnionego `config.js` gra pokaże ekran „gra nie jest jeszcze podłączona
do serwera” zamiast błędu.

## Jak grać

1. **Tworzenie postaci** — imię, pochodzenie (modyfikatory cech), 60 punktów na
   6 cech (BUD, ZRE, PER, SPR, CHA, WYT), profesja i pakiet SUZI (5 umiejętności
   +25% i Bajer), 100 wolnych punktów umiejętności, zdrowie/choroba/mutacja na start.
2. **Testy k100** — rzut 1–100 ≤ wartość umiejętności to sukces; rzut ≤ 1/10 celu
   to krytyk, 96–100 to fumble. Rany i napromieniowanie obniżają testy.
3. **Akcje** — podróże między 12 miastami (czas, pogoda, zdarzenia), szaber,
   zlecenia, plotki, handel w gambach, praca, klinika, sen (regeneracja PE i PŻ).
4. **Walka** — turowa, inicjatywa, broń i amunicja, pancerz, uniki, ucieczka,
   łupy i XP. Śmierć jest nieodwołalna (Punkt Szczęścia może uratować raz).
5. **Rozwój** — XP, poziomy, punkty rozwoju na umiejętności; rozwój przez użycie.
6. **Wyposażenie i plecak** — ekran postaci pokazuje sylwetkę ze slotami
   (głowa, broń, pancerz/ubranie, plecak, akcesorium) i siatkę kafelków
   plecaka z wagą przedmiotów. Zakładanie/zdejmowanie zmienia statystyki:
   broń i pancerz działają w walce, maska i kombinezon chronią przed PN,
   założony plecak daje +20 kg udźwigu (bez niego udźwig to 10 + BUD×2 kg).
   Pasek obciążenia ostrzega o przeciążeniu (marsz wolniejszy o 2 km/h).
   „Użyj” na przedmiocie do założenia zakłada go; przedmioty zużywalne
   (leczenie, jedzenie, antyrad) działają z komunikatem.
7. **Zapis** — automatyczny na serwerze po każdej akcji (+ przycisk „Zapisz”).
   W ekranie postaci możesz też pobrać/wczytać kopię zapasową JSON.

## Struktura plików

| Plik | Rola |
|---|---|
| `index.html` | strona gry |
| `config.js` | adres i publiczny klucz Supabase (do uzupełnienia) |
| `biblioteka.js` | Kodeks: opisy i opowiadania z podręcznika (235 wpisów) |
| `data.js` | dane gry z podręcznika (profesje, pakiety, lokacje, stwory, przedmioty) |
| `app.js` | logika gry, ekrany, auth, zapis do Supabase |
| `style.css` | wygląd (mobile-first, ciemny klimat) |
| `manifest.webmanifest`, `sw.js`, `icons/` | PWA (instalacja, cache plików gry) |
| `img/` | grafiki z projektu Radiation |
| `supabase/schema.sql` | tabela `characters`, RLS, trigger limitu 3 postaci |
| `supabase/admin.sql` | panel Mistrza Gry: `admins`, `is_admin()`, polityki admina, `announcements`, `admin_list_players()` |
| `supabase/karczma.sql` | karczma: `tavern_messages`, RLS, funkcja `award_tavern_xp()` (nagrody XP od MG) |

## Uwagi

- Darmowy plan Supabase wystarcza na długo: baza 500 MB, 50 000 aktywnych
  użytkowników miesięcznie. Projekt nieużywany przez dłuższy czas może zostać
  uśpiony — wystarczy wtedy wejść do panelu Supabase i go obudzić.
- Limit 3 postaci działa na trzech poziomach: przycisk w UI, komunikat gry
  i trigger w bazie danych.
