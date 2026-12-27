// Radiation — gra online (PWA). Front statyczny, backend Supabase (Auth + Postgres).
// Zasady: podręcznik finalny (SUZI, k100). Dane postaci zawsze z Supabase.
'use strict';
const $app = document.getElementById('app');
const SAVE_KEY = 'radiation-save-v1';
const SAVE_VERSION = 1;

/* ---------- narzędzia ---------- */
const rnd = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const k100 = () => rnd(1, 100);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function rzucKosci(wzor) { // np. "2k6+2", "1k10", "1k6-2", "3k6"
  const m = /^(\d+)k(\d+)([+-]\d+)?$/.exec(String(wzor).trim());
  if (!m) return 0;
  let suma = 0; const rzuty = [];
  for (let i = 0; i < +m[1]; i++) { const r = rnd(1, +m[2]); rzuty.push(r); suma += r; }
  suma += m[3] ? +m[3] : 0;
  return { suma: Math.max(0, suma), rzuty };
}
const przedmiot = id => DATA.przedmioty.find(p => p.id === id);
const lokacja = id => DATA.lokacje.find(l => l.id === id);
function odleglosc(a, b) {
  const A = lokacja(a), B = lokacja(b);
  return Math.max(20, Math.round(Math.hypot(A.x - B.x, A.y - B.y) * 1.15));
}

/* ---------- stan gry ---------- */
let G = null;          // stan gry aktywnej postaci (zapisywany w Supabase)
let widok = 'start';   // aktualny ekran (niezapisywany)
let walka = null;      // stan walki (niezapisywany)
let tworzenie = null;  // kreator postaci
let sb = null;         // klient Supabase
let uzytkownik = null; // zalogowany użytkownik
let postacieKonta = []; // lista postaci konta (max 3)
let aktywnaPostacId = null; // id wiersza characters
let komunikatAuth = '';
let czyAdmin = false;  // czy zalogowany użytkownik jest administratorem/MG
let najnowszeOgloszenie = null;
let panelMG = { gracze: [], postacie: [], ogloszenia: [], wybrana: null, komunikat: '', ladowanie: false };
let karczma = { wiadomosci: [], ladowanie: false, niedostepna: false, komunikat: '' };
let karczmaTimer = null; // polling nowych wiadomości, gdy ekran karczmy otwarty
let karczmaRozwinietaId = null; // wiadomość z rozwiniętymi opcjami MG (jedna naraz)
let karczmaKwotaXP = ''; // wpisana własna kwota XP — polling jej nie kasuje
let biblioteka = { kategoria: null, wpisId: null, szukaj: '' }; // Kodeks: wybrana kategoria/wpis, fraza
let komunikatEkwipunku = ''; // widoczny komunikat po akcji na ekwipunku (ekran postaci)
let wynikiAkcji = []; // wpisy dziennika z ostatniej akcji — do popupu
let popupCicho = 0; // >0: log nie zbiera popupu (wczytywanie/tworzenie postaci)
const STYLE_GRAFICZNE = [
  ['a', 'A. Terminal SUZI', 'Ciemny terminal Providera: zieleń i bursztyn.'],
  ['b', 'B. Rdza i papier', 'Kartki, stemple i stalowy HUD.'],
  ['c', 'C. Filmowy', 'Czerń, szkło i złoto, duża grafika miasta.'],
  ['d', 'D. Jasny karciany', 'Jasne karty, najbardziej czytelny w dzień.']
];
let stylGraficzny = 'd';
try { stylGraficzny = localStorage.getItem('radiation_styl') || 'd'; } catch (e) {}
function zastosujStyl() { document.body.dataset.styl = stylGraficzny; }
function ustawStyl(id) {
  stylGraficzny = id;
  try { localStorage.setItem('radiation_styl', id); } catch (e) {}
  zastosujStyl(); render();
}
zastosujStyl();
let zapisWToku = false, zapisZaplanowany = null, ostatniZapis = '';

function nowyStan() {
  return {
    version: SAVE_VERSION, postac: null, lokacja: 'warszawa', dzien: 1, godzina: 8,
    pogoda: 'pochmurno', dziennik: [], questy: [], reputacja: {},
    statystyki: { walki: 0, zabici: 0, questy: 0, podroze: 0, szabry: 0 }
  };
}
function zapisz() {
  // Autosave do Supabase (debounce 800 ms) + kopia lokalna jako zabezpieczenie.
  if (!G || !G.postac) return;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(G)); } catch (e) { /* brak miejsca */ }
  if (!sb || !uzytkownik || !aktywnaPostacId) return;
  clearTimeout(zapisZaplanowany);
  zapisZaplanowany = setTimeout(() => zapiszDoBazy(), 800);
}
async function zapiszDoBazy(reczne) {
  if (!sb || !uzytkownik || !aktywnaPostacId || !G || !G.postac || zapisWToku) return;
  zapisWToku = true;
  const { error } = await sb.from('characters')
    .update({ name: G.postac.imie, data: G, updated_at: new Date().toISOString() })
    .eq('id', aktywnaPostacId);
  zapisWToku = false;
  if (error) {
    ostatniZapis = 'Błąd zapisu: ' + error.message;
    if (reczne) { alert('Nie udało się zapisać postaci: ' + error.message); }
  } else {
    ostatniZapis = 'Zapisano ' + new Date().toLocaleTimeString('pl-PL');
    if (reczne) alert('Postać zapisana na serwerze.');
  }
  const el = document.getElementById('status-zapisu');
  if (el) el.textContent = ostatniZapis;
}
function wczytajLokalnie() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (!s || s.version !== SAVE_VERSION || !s.postac) return null;
    return s;
  } catch (e) { return null; }
}
function log(tekst, klasa) {
  G.dziennik.unshift({ dzien: G.dzien, tekst, klasa: klasa || '' });
  G.dziennik = G.dziennik.slice(0, 120);
  if (!popupCicho) wynikiAkcji.push({ tekst, klasa: klasa || '' });
}
function zamknijPopup() {
  const el = document.getElementById('popup-wynik');
  if (el) el.remove();
}
function popupHTML() {
  if (!wynikiAkcji.length) return '';
  if (!['gra','podroz','handel','walka','postac','koniec'].includes(widok)) { wynikiAkcji = []; return ''; }
  const wpisy = wynikiAkcji; wynikiAkcji = [];
  return `<div class="popup-tlo" id="popup-wynik" onclick="if(event.target===this)zamknijPopup()">
    <div class="popup" role="dialog" aria-modal="true" aria-label="Wynik akcji">
      <h3>📓 Wynik akcji</h3>
      <div class="log">${wpisy.map(w => `<p class="${w.klasa}">${w.tekst}</p>`).join('')}</div>
      <button class="primary" onclick="zamknijPopup()">OK</button>
      <button onclick="zamknijPopup();widok='dziennik';render()">Otwórz dziennik</button>
    </div></div>`;
}

/* ---------- postać: wartości pochodne (podręcznik 7–8) ---------- */
function umiejetnosc(nazwa) {
  const p = G.postac;
  const def = DATA.umiejetnosci.find(u => u.nazwa === nazwa);
  if (!def) return 5;
  let v = p.cechy[def.cecha] * 3 + (p.bonusy[nazwa] || 0);
  if (def.spec && !(p.bonusy[nazwa] >= 10) && !p.pakietUm.includes(nazwa)) {
    if (p.pochodzenie !== 'znikad') v -= 20; // nietrenowana specjalistyczna (7.3)
  }
  // cechy specjalne pochodzenia (wybrane efekty liczbowe)
  if (p.pochodzenie === 'warszawa' && G.lokacja === 'warszawa' && (nazwa === 'Gadane' || nazwa === 'Handel')) v += 10;
  if (p.pochodzenie === 'krakow' && nazwa === 'Akrobatyka') v += 10;
  if (p.pochodzenie === 'czestochowa' && (nazwa === 'Dyskrecja' || nazwa === 'Kamuflaż')) v += 10;
  if (p.pochodzenie === 'wroclaw' && nazwa === 'Wyostrzone Zmysły') v += 10;
  if (p.pochodzenie === 'neotajga' && (nazwa === 'Sztuka Przetrwania' || nazwa === 'Łowiectwo')) v += 10;
  if (p.pakiet === 'Rzeczoznawca' && nazwa === 'Handel') v += 0; // bajer działa na ceny
  return clamp(Math.round(v), 5, 95);
}
function modyfikatorRan() {
  const p = G.postac, frac = p.pz / p.pzMax;
  if (frac <= 0.25) return -20;
  if (frac <= 0.5) return -10;
  return 0;
}
function modyfikatorPN() {
  const pn = G.postac.pn;
  if (pn >= 75) return -60; if (pn >= 50) return -40;
  if (pn >= 25) return -20; if (pn >= 10) return -10;
  return 0;
}
/* ---------- wyposażenie: sloty, udźwig, noszenie ---------- */
// Sloty założonego sprzętu. Założony przedmiot znika z listy ekwipunku
// (plecaka) i wraca do niej po zdjęciu — nic się nie dubluje ani nie ginie.
const SLOTY = [
  { id: 'glowa', nazwa: 'Głowa', ikona: '😷', pusty: 'brak maski' },
  { id: 'bron', nazwa: 'Broń', ikona: '🔫', pusty: 'pięści' },
  { id: 'pancerz', nazwa: 'Pancerz / ubranie', ikona: '🦺', pusty: 'zwykłe ubranie' },
  { id: 'plecak', nazwa: 'Plecak', ikona: '🎒', pusty: 'brak plecaka' },
  { id: 'akcesorium', nazwa: 'Akcesorium', ikona: '🔦', pusty: 'pusto' }
];
const UDZWIG_PLECAKA = 20; // kg dokładane przez założony plecak
function normalizujEkwipunek() {
  // Zgodność wsteczna: stare zapisy nie mają pola zalozone — wtedy raz
  // zakładamy automatycznie najlepszą broń/pancerz i plecak z ekwipunku,
  // żeby statystyki walki zostały takie jak przed wprowadzeniem slotów.
  const p = G && G.postac;
  if (!p) return;
  if (!Array.isArray(p.ekwipunek)) p.ekwipunek = [];
  if (!p.zalozone || typeof p.zalozone !== 'object') {
    p.zalozone = { glowa: null, bron: null, pancerz: null, plecak: null, akcesorium: null };
    const kandydaci = [...new Set(p.ekwipunek)]
      .map(id => przedmiot(id)).filter(it => it && it.slot)
      .sort((a, b) => ((b.pancerz || 0) - (a.pancerz || 0)));
    // broń: najlepsza wg średnich obrażeń, jak dawniej bronPostaci()
    const bronie = kandydaci.filter(it => it.slot === 'bron').sort((a, b) => {
      const sr = it => { const m = /^(\d+)k(\d+)/.exec(it.bron.obrazenia); return m ? (+m[1]) * ((+m[2] + 1) / 2) : 0; };
      return sr(b) - sr(a);
    });
    const doZalozenia = [];
    for (const slot of SLOTY) {
      const it = slot.id === 'bron' ? bronie[0] : kandydaci.find(x => x.slot === slot.id);
      if (it) doZalozenia.push(it);
    }
    for (const it of doZalozenia) {
      usunPrzedmiot(it.id);
      p.zalozone[it.slot] = it.id;
    }
    if (doZalozenia.length) {
      log('Wyposażenie uporządkowane: założono ' +
        doZalozenia.map(it => it.nazwa).join(', ') +
        '. Możesz to zmienić na ekranie postaci (🎒 Postać i ekwipunek).', 'gold');
    }
    return;
  }
  for (const slot of SLOTY) {
    const id = p.zalozone[slot.id];
    if (!id) { p.zalozone[slot.id] = null; continue; }
    const it = przedmiot(id);
    if (!it || it.slot !== slot.id) { // uszkodzony/niepasujący wpis — oddaj do plecaka
      if (it) p.ekwipunek.push(id);
      p.zalozone[slot.id] = null;
    }
  }
}
function zalozonyPrzedmiot(slot) {
  normalizujEkwipunek();
  const id = G.postac.zalozone[slot];
  return id ? przedmiot(id) : null;
}
function wagaPrzedmiotu(id) { const it = przedmiot(id); return it && it.waga ? it.waga : 0; }
function obciazenie() {
  normalizujEkwipunek();
  const p = G.postac;
  let kg = p.ekwipunek.reduce((suma, id) => suma + wagaPrzedmiotu(id), 0);
  for (const slot of SLOTY) if (p.zalozone[slot.id]) kg += wagaPrzedmiotu(p.zalozone[slot.id]);
  return Math.round(kg * 100) / 100;
}
function udzwig() {
  normalizujEkwipunek();
  const bazowy = 10 + G.postac.cechy.BUD * 2; // kg bez plecaka
  return bazowy + (G.postac.zalozone.plecak ? UDZWIG_PLECAKA : 0);
}
function przeciazony() { return obciazenie() > udzwig(); }
function fmtKg(kg) { return (Math.round(kg * 10) / 10).toString().replace('.', ',') + ' kg'; }
function komunikatEkw(tekst, klasa) {
  komunikatEkwipunku = tekst;
  log(tekst, klasa || '');
}
function efektZalozenia(it) {
  if (it.slot === 'plecak') return `Udźwig rośnie do ${fmtKg(udzwig())} (+${UDZWIG_PLECAKA} kg).`;
  if (it.slot === 'bron') return `Walczysz teraz: ${it.nazwa} (${it.bron.obrazenia}, ${it.bron.um}).`;
  if (it.slot === 'pancerz') return it.id === 'kombinezon'
    ? 'Kombinezon chroni przed promieniowaniem (przyrost PN dzielony przez 2).'
    : `Pancerz postaci: ${pancerzPostaci()} (odejmowany od obrażeń w walce).`;
  if (it.slot === 'glowa') return 'Maska chroni przed skażeniem (−2 PN przy przyroście napromieniowania).';
  return it.opis;
}
function zalozPrzedmiot(id) {
  normalizujEkwipunek();
  const it = przedmiot(id); const p = G.postac;
  if (!it || ilosc(id) === 0) { komunikatEkw('Nie masz tego przedmiotu w plecaku.', 'bad'); render(); return; }
  if (!it.slot) { komunikatEkw(`${it.nazwa}: tego się nie zakłada. ${it.opis}`); zapisz(); render(); return; }
  const stary = p.zalozone[it.slot];
  if (stary) p.ekwipunek.push(stary);
  usunPrzedmiot(id);
  p.zalozone[it.slot] = id;
  komunikatEkw(`🎒 Zakładasz: ${it.nazwa}${stary ? ` (zdejmujesz: ${przedmiot(stary).nazwa} — wraca do plecaka)` : ''}. ${efektZalozenia(it)}` +
    (przeciazony() ? ` ⚠ Jesteś przeciążony: ${fmtKg(obciazenie())} / ${fmtKg(udzwig())} — marsz będzie wolniejszy.` : ''), 'good');
  zapisz(); render();
}
function zdejmijPrzedmiot(slot) {
  normalizujEkwipunek();
  const p = G.postac; const id = p.zalozone[slot];
  if (!id) { komunikatEkw('Ten slot jest pusty — nie ma czego zdejmować.'); render(); return; }
  const it = przedmiot(id);
  p.zalozone[slot] = null;
  p.ekwipunek.push(id);
  komunikatEkw(`Zdejmujesz: ${it.nazwa} — wraca do plecaka.` +
    (slot === 'plecak' ? ` Udźwig spada do ${fmtKg(udzwig())}.` : '') +
    (przeciazony() ? ` ⚠ Jesteś przeciążony: ${fmtKg(obciazenie())} / ${fmtKg(udzwig())} — marsz będzie wolniejszy, wyrzuć albo sprzedaj coś ciężkiego.` : ''),
    przeciazony() ? 'bad' : '');
  zapisz(); render();
}
function wyrzucPrzedmiot(id) {
  const it = przedmiot(id);
  if (!it || ilosc(id) === 0) return;
  if (typeof confirm === 'function' && !confirm(`Wyrzucić: ${it.nazwa} ×1? Przedmiot przepadnie.`)) return;
  usunPrzedmiot(id);
  komunikatEkw(`Wyrzucasz: ${it.nazwa}. Obciążenie: ${fmtKg(obciazenie())} / ${fmtKg(udzwig())}.`);
  zapisz(); render();
}
function pancerzPostaci() {
  const it = zalozonyPrzedmiot('pancerz');
  return it && it.pancerz ? it.pancerz : 0;
}
function bronPostaci() {
  const it = zalozonyPrzedmiot('bron');
  if (!it) return { nazwa: 'Pięści', um: 'Bijatyka', obrazenia: '1k3', modBud: true, sr: 2 };
  const m = /^(\d+)k(\d+)/.exec(it.bron.obrazenia);
  return { nazwa: it.nazwa, um: it.bron.um, obrazenia: it.bron.obrazenia,
    modBud: !!it.bron.modBud, amunicja: !!it.bron.amunicja,
    sr: m ? (+m[1]) * ((+m[2] + 1) / 2) : 0 };
}
function ilosc(id) { return G.postac.ekwipunek.filter(x => x === id).length; }
function dodajPrzedmiot(id, n) { for (let i = 0; i < (n || 1); i++) G.postac.ekwipunek.push(id); }
function usunPrzedmiot(id, n) {
  let doUsuniecia = n || 1;
  G.postac.ekwipunek = G.postac.ekwipunek.filter(x => {
    if (x === id && doUsuniecia > 0) { doUsuniecia--; return false; }
    return true;
  });
}
function reputacja(id) { return G.reputacja[id] || 0; }
function zmienReputacje(id, delta) {
  G.reputacja[id] = clamp(reputacja(id) + delta, -100, 100);
}

/* ---------- test k100 (podręcznik 7.5–7.7) ---------- */
function test(nazwaUm, modyfikator, opis) {
  const baza = umiejetnosc(nazwaUm);
  const mod = (modyfikator || 0) + modyfikatorRan() + modyfikatorPN();
  const cel = clamp(baza + mod, 1, 95);
  const rzut = k100();
  let stopien;
  if (rzut >= 96) stopien = 'fumble';
  else if (rzut <= Math.max(1, Math.floor(cel / 10))) stopien = 'krytyk';
  else if (rzut <= cel) stopien = 'sukces';
  else stopien = 'porażka';
  const wynik = { um: nazwaUm, baza, mod, cel, rzut, stopien, margines: cel - rzut,
    sukces: stopien === 'sukces' || stopien === 'krytyk' };
  const etykieta = { krytyk: 'KRYTYK!', sukces: 'sukces', 'porażka': 'porażka', fumble: 'FUMBLE!' }[stopien];
  log(`${opis || nazwaUm}: <span class="roll">k100 = ${rzut}</span> / cel ${cel}% ` +
      `(${nazwaUm} ${baza}%${mod ? (mod > 0 ? ' +' : ' ') + mod : ''}) — <b>${etykieta}</b>`,
      wynik.sukces ? 'good' : 'bad');
  // rozwój przez użycie: udany test trudny zaznacza umiejętność (8.12)
  if (wynik.sukces && (modyfikator || 0) <= -20) G.postac.zaznaczone[nazwaUm] = true;
  return wynik;
}
function testCechy(kod, modyfikator, opis) {
  const baza = G.postac.cechy[kod] * 5;
  const cel = clamp(baza + (modyfikator || 0) + modyfikatorPN(), 1, 95);
  const rzut = k100();
  const sukces = rzut < 96 && rzut <= cel;
  log(`${opis || ('Test ' + kod)}: <span class="roll">k100 = ${rzut}</span> / cel ${cel}% (${kod}×5) — <b>${rzut >= 96 ? 'FUMBLE!' : sukces ? 'sukces' : 'porażka'}</b>`,
      sukces ? 'good' : 'bad');
  return { rzut, cel, sukces, fumble: rzut >= 96 };
}

/* ---------- czas, pogoda, energia ---------- */
function losujPogode() {
  const region = lokacja(G.lokacja).region;
  const rzut = k100();
  for (const [prog, nazwa] of DATA.pogoda[region]) {
    if (rzut <= prog) { G.pogoda = nazwa; return; }
  }
  G.pogoda = 'pochmurno';
}
function zuzyjPE(koszt) {
  G.postac.pe = Math.max(0, G.postac.pe - koszt);
  return G.postac.pe > 0;
}
function przesunCzas(godziny) {
  G.godzina += godziny;
  while (G.godzina >= 24) { G.godzina -= 24; nowyDzien(); }
}
function nowyDzien() {
  G.dzien++;
  const p = G.postac;
  losujPogode();
  // promieniowanie: spadek PN (9.6)
  p.pn = Math.max(0, p.pn - 1);
  if (p.pn >= 25 && p.pn < 50) {
    if (!testCechy('WYT', 0, 'Choroba popromienna (dzień)').sukces) {
      const obr = rzucKosci('1k6').suma; p.pz -= obr;
      log(`Choroba popromienna zabiera ci ${obr} PŻ.`, 'bad');
    }
  } else if (p.pn >= 50 && p.pn < 75) {
    const obr = rzucKosci('1k6').suma; p.pz -= obr;
    log(`Ciężkie napromieniowanie: −${obr} PŻ. Wypadają ci włosy.`, 'bad');
  } else if (p.pn >= 75) {
    const obr = rzucKosci('2k6').suma; p.pz -= obr;
    log(`Krytyczne napromieniowanie: −${obr} PŻ. Bez leczenia śmierć w kilka dni.`, 'bad');
  }
  // choroba przewlekła: leki codziennie (9.5)
  if (p.choroba) {
    if (ilosc('leki') > 0) { usunPrzedmiot('leki'); p.dniBezLekow = 0; }
    else {
      p.dniBezLekow++;
      if (p.dniBezLekow === 3) log(`Pierwsze symptomy choroby „${p.choroba}”: −10% testów. Kup leki!`, 'bad');
      if (p.dniBezLekow === 9) log(`Stan ostry choroby „${p.choroba}”: −25% testów!`, 'bad');
      if (p.dniBezLekow >= 27) { p.pz = 0; log(`Choroba „${p.choroba}” w stanie krytycznym zabija cię bez leków.`, 'bad'); }
    }
  }
  log(`— Dzień ${G.dzien}. Pogoda: ${G.pogoda}. —`, 'gold');
  sprawdzSmierc('Nowy dzień cię nie oszczędził.');
}
function sen() {
  const p = G.postac;
  const koszt = ilosc('racja') > 0 ? 0 : 8;
  if (ilosc('racja') > 0) usunPrzedmiot('racja');
  else if (p.gamble >= koszt) p.gamble -= koszt;
  p.pe = p.peMax;
  p.psz = Math.min(3, 2 + (p.pochodzenie === 'lublin' ? 1 : 0));
  // odpoczynek i jedzenie: +1 PŻ dziennie (9.4); szybka regeneracja +1
  if (p.pz > 0 && p.pz < p.pzMax) {
    p.pz = Math.min(p.pzMax, p.pz + 1 + (p.mutacje.includes('Szybka regeneracja') ? 1 : 0));
  }
  p.pn = Math.max(0, p.pn - 1); // dodatkowy spadek przy odpoczynku w czystej strefie
  // rozwój przez użycie: max 3 umiejętności +1% (8.12)
  const zaz = Object.keys(p.zaznaczone).slice(0, 3);
  for (const um of zaz) {
    p.bonusy[um] = (p.bonusy[um] || 0) + 1;
    log(`Rozwój przez użycie: ${um} +1% (teraz ${umiejetnosc(um)}%).`, 'good');
  }
  p.zaznaczone = {};
  przesunCzas(24 - G.godzina + 8);
  log('Śpisz do rana. Energia i Punkty Szczęścia odnowione.', 'good');
  zapisz(); render();
}
function dodajPN(ile, powod) {
  const p = G.postac;
  let przyrost = ile;
  if (zalozonyPrzedmiot('pancerz') && zalozonyPrzedmiot('pancerz').id === 'kombinezon') przyrost = Math.ceil(przyrost / 2);
  if (zalozonyPrzedmiot('glowa') && zalozonyPrzedmiot('glowa').id === 'maska') przyrost = Math.max(0, przyrost - 2);
  if (p.mutacje.includes('Odporność na radiację')) przyrost = Math.ceil(przyrost / 2);
  if (p.mutacje.includes('Podatność na radiację')) przyrost *= 2;
  if (przyrost <= 0) return;
  const przed = p.pn;
  p.pn = clamp(p.pn + przyrost, 0, 100);
  log(`Napromieniowanie +${przyrost} PN (${powod}). Razem: ${p.pn} PN.`, p.pn >= 25 ? 'bad' : '');
  for (const prog of [25, 50, 75]) {
    if (przed < prog && p.pn >= prog) {
      const bonus = p.pakiet === 'Chemik' ? 20 : 0;
      if (!testCechy('WYT', bonus, `Mutacja od radiacji (próg ${prog} PN)`).sukces) losowaMutacja();
    }
  }
  if (p.pn >= 100 && p.pakiet !== 'Chemik') { p.pz = 0; sprawdzSmierc('Śmiertelna dawka promieniowania.'); }
}
function losowaMutacja() {
  const pozytywne = ['Gruba skóra','Noktowizja','Odporność na radiację','Szybka regeneracja',
    'Wyostrzony węch','Silne mięśnie','Refleks mutanta','Odporność na trucizny','Psioniczny potencjał','Długowieczność'];
  const negatywne = ['Widoczna deformacja','Kruche kości','Światłowstręt','Słaby układ odpornościowy',
    'Niestabilny metabolizm','Drżenie rąk','Zaburzenia snu','Podatność na radiację','Głos mutanta','Ból fantomowy'];
  const m = k100() % 2 === 0 ? pick(pozytywne) : pick(negatywne);
  if (!G.postac.mutacje.includes(m)) {
    G.postac.mutacje.push(m);
    if (m === 'Silne mięśnie') G.postac.cechy.BUD += 2;
    if (m === 'Refleks mutanta') G.postac.cechy.ZRE += 1;
    log(`Mutacja! Twoje ciało się zmienia: <b>${m}</b>.`, 'gold');
  }
}
function sprawdzSmierc(powod) {
  if (G.postac && G.postac.pz <= 0 && widok !== 'koniec') {
    G.postac.pz = 0;
    G.powodSmierci = powod || 'Pustkowia okazały się silniejsze.';
    widok = 'koniec'; walka = null;
    zapisz();
  }
}
function dodajXP(ile, powod) {
  const p = G.postac;
  p.xp += ile;
  log(`+${ile} XP (${powod}). Razem: ${p.xp} XP.`, 'gold');
  let poziom = 1;
  DATA.poziomyXP.forEach((prog, i) => { if (p.xp >= prog) poziom = i + 1; });
  if (p.xp >= 3300) poziom = 10 + Math.floor((p.xp - 3300) / 1200);
  while (p.poziom < poziom) {
    p.poziom++;
    p.pzMax += 1; p.pz = Math.min(p.pzMax, p.pz + 1);
    p.punktyRozwoju += 10;
    log(`<b>Poziom ${p.poziom}!</b> +1 PŻ maks., +10 punktów rozwoju (ekran postaci).`, 'gold');
  }
}

/* ---------- akcje w świecie ---------- */
function predkoscMarszu() {
  const wyt = G.postac.cechy.WYT;
  let v = wyt < 8 ? 4 : wyt > 12 ? 6 : 5; // km/h (11.1)
  if (przeciazony()) v = Math.max(2, v - 2); // przeciążenie spowalnia marsz
  return v;
}
function podroz(celId) {
  const km = odleglosc(G.lokacja, celId);
  const godziny = Math.max(2, Math.round(km / predkoscMarszu()));
  const pe = godziny * 10;
  if (G.postac.pe < pe && G.postac.pe < 40) {
    log('Jesteś zbyt wyczerpany na tak długą drogę. Prześpij się najpierw.', 'bad'); render(); return;
  }
  zuzyjPE(pe);
  G.statystyki.podroze++;
  log(`Wyruszasz do: <b>${lokacja(celId).nazwa}</b> (${km} km, ok. ${godziny} h marszu, −${pe} PE).`);
  // test Znajomości Tras: bezpieczna droga
  const t = test('Znajomość Tras', 0, 'Znajomość tras');
  const szansaZdarzenia = t.krytyk || t.stopien === 'krytyk' ? 5 : t.sukces ? 20 : t.stopien === 'fumble' ? 70 : 40;
  przesunCzas(godziny);
  if (G.postac.pz <= 0) { render(); return; }
  // skażenie po drodze wg celu
  if (lokacja(celId).skazenie >= 2 && k100() <= 50) dodajPN(rnd(2, 6), 'skażone ruiny po drodze');
  else if (k100() <= 20) dodajPN(rnd(1, 3), 'opad po drodze');
  G.lokacja = celId;
  losujPogode();
  if (k100() <= szansaZdarzenia) {
    zdarzenieLosowe(true);
    if (walka) { zapisz(); render(); return; }
  } else {
    log(`Docierasz do celu. ${lokacja(celId).nazwa}. Pogoda: ${G.pogoda}.`, 'good');
    dodajXP(5, 'podróż');
  }
  zapisz(); render();
}
function zdarzenieLosowe(wDrodze) {
  const rzut = k100();
  if (rzut <= 45) { // walka
    const stwory = DATA.stwory.filter(s => s.zagr <= 2 + G.postac.poziom);
    const s = pick(stwory.length ? stwory : DATA.stwory.slice(0, 8));
    log(wDrodze ? `Zasadzka na trasie! Atakuje cię: <b>${s.nazwa}</b>.` : `Z ruin wyłania się: <b>${s.nazwa}</b>!`, 'bad');
    rozpocznijWalke(s);
  } else if (rzut <= 65) { // znalezisko
    const lupy = ['racja','bandaz','amunicja','zlom','towar','woda','leki'];
    const id = pick(lupy); const n = id === 'amunicja' ? rnd(3, 10) : rnd(1, 2);
    dodajPrzedmiot(id, n);
    log(`Znajdujesz przy drodze: ${przedmiot(id).nazwa} ×${n}.`, 'good');
  } else if (rzut <= 80) { // wędrowiec / plotka
    const t = test('Gadane', 0, 'Rozmowa z wędrowcem');
    if (t.sukces) { dodajXP(10, 'plotki i wieści'); log('Wędrowiec dzieli się wieściami o szlakach i cenach. Przyda się.', 'good'); }
    else log('Wędrowiec mija cię bez słowa, z ręką na broni.');
  } else if (rzut <= 90) { // skażenie / anomalia
    dodajPN(rnd(3, 8), 'anomalia / opad');
    log('Powietrze smakuje metalem. Licznik Geigera szaleje.', 'bad');
  } else { // handlarz
    const cena = rnd(20, 60);
    if (G.postac.gamble >= cena && k100() <= 70) {
      G.postac.gamble -= cena;
      const id = pick(['stimpack','antyrad','zestaw_pp','artefakt']);
      dodajPrzedmiot(id);
      log(`Wędrowny handlarz sprzedaje ci: ${przedmiot(id).nazwa} za ${cena} gambli.`, 'good');
    } else log('Wędrowny handlarz nie ma nic, na co cię stać — albo nic, czego potrzebujesz.');
  }
}
function eksploracja() {
  if (G.postac.pe < 60) { log('Za mało energii na szaber (trzeba 60 PE). Prześpij się.', 'bad'); render(); return; }
  zuzyjPE(60); przesunCzas(4); G.statystyki.szabry++;
  const t = test('Wyostrzone Zmysły', lokacja(G.lokacja).bezpieczenstwo >= 4 ? -20 : 0, 'Szaber w ruinach');
  if (t.stopien === 'fumble') {
    log('Strop zawala się pod tobą!', 'bad');
    const obr = Math.max(0, rzucKosci('1k6').suma - pancerzPostaci());
    G.postac.pz -= obr; log(`Obrażenia: ${obr} PŻ.`, 'bad');
    sprawdzSmierc('Zasypany w ruinach.');
  } else if (t.sukces) {
    const wartosc = t.stopien === 'krytyk' ? rnd(80, 200) : rnd(20, 90);
    const pula = ['zlom','towar','amunicja','bandaz','racja','leki','artefakt','latarka','lina'];
    let zostalo = wartosc; const znalezione = [];
    while (zostalo > 15) {
      const id = pick(pula); const it = przedmiot(id);
      if (it.cena > zostalo + 30) break;
      dodajPrzedmiot(id); znalezione.push(it.nazwa); zostalo -= it.cena;
    }
    const gamble = rnd(0, 30); G.postac.gamble += gamble;
    log(`Szaber udany! Znajdujesz: ${znalezione.join(', ') || 'drobiazgi'}${gamble ? ` oraz ${gamble} gambli` : ''}.`, 'good');
    dodajXP(t.stopien === 'krytyk' ? 25 : 12, 'szaber');
    if (lokacja(G.lokacja).skazenie >= 1 && k100() <= 40) dodajPN(rnd(1, 5), 'skażone ruiny');
    if (k100() <= 25) zdarzenieLosowe(false);
  } else {
    log('Ruiny są już dawno wyczyszczone. Tylko kurz, kości i cisza.');
    if (k100() <= 30) zdarzenieLosowe(false);
  }
  zapisz(); render();
}
function praca() {
  if (G.postac.pe < 60) { log('Za mało energii na pracę (trzeba 60 PE).', 'bad'); render(); return; }
  zuzyjPE(60); przesunCzas(4);
  const t = test(pick(['Kondycja','Rękodzieło','Logistyka','Sztuka Przetrwania']), 0, 'Prosta praca');
  const zarobek = t.stopien === 'krytyk' ? rnd(40, 60) : t.sukces ? rnd(15, 30) : rnd(0, 8);
  G.postac.gamble += zarobek;
  log(`Pracujesz 4 godziny (polowanie, drewno, ruiny, usługi). Zarobek: ${zarobek} gambli.`, zarobek ? 'good' : '');
  dodajXP(10, 'praca');
  zapisz(); render();
}
function plotki() {
  if (G.postac.pe < 20) { log('Za mało energii (trzeba 20 PE).', 'bad'); render(); return; }
  zuzyjPE(20); przesunCzas(1);
  if (k100() <= 25) { // 25% szans na trop (11.5)
    const cel = pick(DATA.lokacje.filter(l => l.id !== G.lokacja));
    G.questy.push({ typ: 'trop', cel: cel.id, nagroda: rnd(30, 60), xp: rnd(30, 60),
      opis: `Trop ze speluny: w okolicach ${cel.nazwa} ktoś zostawił schowek. Dotrzyj tam i przeszukaj okolicę (akcja „Szaber” na miejscu).` });
    log(`Plotka okazuje się tropem! Nowe zadanie: schowek koło ${cel.nazwa}.`, 'gold');
  } else {
    log('W spelunie tylko dym, bimber i opowieści, które słyszałeś już sto razy.');
  }
  zapisz(); render();
}
/* questy */
const QUESTY_SZABLONY = [
  { typ:'dostawa', um:'Znajomość Tras', opis:(c)=>`Dostarcz paczkę leków do: ${c}. Karawaniarze płacą po dotarciu.`, nagroda:[60,120], xp:[30,60] },
  { typ:'eskorta', um:'Wyostrzone Zmysły', opis:(c)=>`Eskortuj kupca do: ${c}. Droga jest niebezpieczna.`, nagroda:[80,150], xp:[40,80] },
  { typ:'polowanie', um:'Łowiectwo', opis:(c)=>`W okolicach ${c} bestia porywa bydło. Zabij ją albo przepędź.`, nagroda:[70,140], xp:[40,80], walka:true },
  { typ:'negocjacje', um:'Gadane', opis:(c)=>`Władze ${c} potrzebują mediatora w sporze o wodę.`, nagroda:[50,110], xp:[30,60] },
  { typ:'naprawa', um:'Technika', opis:(c)=>`W ${c} padł generator. Napraw go, zanim zamarzną rury.`, nagroda:[60,130], xp:[30,60] },
  { typ:'leczenie', um:'Pierwsza Pomoc', opis:(c)=>`W ${c} ranni po napadzie czekają na medyka.`, nagroda:[50,100], xp:[30,60] }
];
function przyjmijQuest() {
  const szablon = pick(QUESTY_SZABLONY);
  const cel = pick(DATA.lokacje.filter(l => l.id !== G.lokacja));
  G.questy.push({ typ: szablon.typ, um: szablon.um, cel: cel.id, walka: !!szablon.walka,
    nagroda: rnd(szablon.nagroda[0], szablon.nagroda[1]), xp: rnd(szablon.xp[0], szablon.xp[1]),
    opis: szablon.opis(cel.nazwa) });
  log(`Przyjmujesz zlecenie: ${G.questy[G.questy.length-1].opis}`, 'gold');
  zapisz(); render();
}
function wykonajQuest(i) {
  const q = G.questy[i];
  if (!q) return;
  if (q.typ === 'trop') { // trop realizuje szaber na miejscu — tu tylko po dotarciu
    if (G.lokacja !== q.cel) { log('Musisz najpierw dotrzeć na miejsce tropu.'); render(); return; }
    const t = test('Wyostrzone Zmysły', -20, 'Poszukiwania schowka');
    if (t.sukces) {
      G.postac.gamble += q.nagroda; dodajXP(q.xp, 'trop ze speluny');
      dodajPrzedmiot(pick(['artefakt','stimpack','antyrad']));
      log(`Schowek znaleziony! +${q.nagroda} gambli i cenny przedmiot.`, 'good');
      G.questy.splice(i, 1); G.statystyki.questy++; zmienReputacje(G.lokacja, 5);
    } else if (t.stopien === 'fumble') {
      log('Schowek był pułapką!', 'bad'); G.questy.splice(i, 1); zdarzenieLosowe(false);
    } else log('Nic tu nie ma… może spróbuj jeszcze raz (kolejne poszukiwania).');
    zapisz(); render(); return;
  }
  if (G.lokacja !== q.cel) { log(`Zlecenie wymaga dotarcia do: ${lokacja(q.cel).nazwa}.`); render(); return; }
  if (G.postac.pe < 20) { log('Za mało energii (trzeba 20 PE).'); render(); return; }
  zuzyjPE(20); przesunCzas(2);
  if (q.walka) {
    const stwory = DATA.stwory.filter(s => s.zagr >= 3 && s.zagr <= 3 + G.postac.poziom);
    log('Bestia wychodzi z ruin prosto na ciebie!', 'bad');
    rozpocznijWalke(pick(stwory), q);
    zapisz(); render(); return;
  }
  const t = test(q.um, 0, 'Zlecenie: ' + q.typ);
  if (t.sukces) {
    const bonus = t.stopien === 'krytyk' ? Math.round(q.nagroda * 0.5) : 0;
    G.postac.gamble += q.nagroda + bonus;
    dodajXP(q.xp, 'zlecenie');
    zmienReputacje(G.lokacja, t.stopien === 'krytyk' ? 10 : 5);
    log(`Zlecenie wykonane! Zapłata: ${q.nagroda + bonus} gambli. Reputacja w mieście rośnie.`, 'good');
    G.questy.splice(i, 1); G.statystyki.questy++;
  } else if (t.stopien === 'fumble') {
    zmienReputacje(G.lokacja, -10);
    log('Katastrofa. Zleceniodawca zrywa umowę, a miasto zapamięta twoją porażkę.', 'bad');
    G.questy.splice(i, 1);
  } else {
    log('Nie udało się tym razem. Możesz spróbować ponownie.');
  }
  zapisz(); render();
}
/* handel */
function cenaKupna(it) {
  let cena = it.cena;
  const rep = reputacja(G.lokacja);
  if (rep >= 51) cena *= 0.8; else if (rep >= 21) cena *= 0.9;
  else if (rep <= -51) cena *= 1.5; else if (rep <= -21) cena *= 1.2;
  if (G.postac.pakiet === 'Rzeczoznawca') cena *= 0.9; // bajer Skąpiec
  return Math.max(1, Math.round(cena));
}
function kup(id) {
  const it = przedmiot(id); const cena = cenaKupna(it);
  if (G.postac.gamble < cena) { log('Nie stać cię na to.', 'bad'); render(); return; }
  G.postac.gamble -= cena; dodajPrzedmiot(id);
  log(`Kupujesz: ${it.nazwa} za ${cena} gambli.`);
  zapisz(); render();
}
function sprzedaj(id) {
  const it = przedmiot(id);
  // towar handlowy: cena zależy od miasta (losowy mnożnik per lokacja i dzień)
  let cena = Math.round(it.cena * 0.5);
  if (it.typ === 'towar') {
    const seed = (G.dzien * 31 + G.lokacja.length * 17 + id.length * 7) % 100;
    cena = Math.round(it.cena * (0.7 + seed / 100)); // 0.7–1.69 ceny bazowej
  }
  const t = test('Handel', 0, 'Targowanie się');
  if (t.stopien === 'krytyk') cena = Math.round(cena * 1.2);
  else if (t.margines >= 20) cena = Math.round(cena * 1.1);
  else if (!t.sukces) cena = Math.round(cena * 0.85);
  usunPrzedmiot(id); G.postac.gamble += cena;
  log(`Sprzedajesz: ${it.nazwa} za ${cena} gambli.`, 'good');
  zapisz(); render();
}
function uzyjPrzedmiotu(id) {
  normalizujEkwipunek();
  const it = przedmiot(id); const p = G.postac;
  if (!it || ilosc(id) === 0) { komunikatEkw('Nie masz tego przedmiotu w plecaku.', 'bad'); render(); return; }
  if (it.slot) { zalozPrzedmiot(id); return; } // plecak/broń/pancerz/maska: „Użyj” = załóż
  if (it.typ === 'leczenie') {
    if (p.pz >= p.pzMax) { komunikatEkw(`${it.nazwa}: masz pełne PŻ (${p.pz}/${p.pzMax}) — nie marnujesz przedmiotu.`); zapisz(); render(); return; }
    const t = test('Pierwsza Pomoc', 0, 'Opatrywanie ran');
    // zestaw pierwszej pomocy ma kilka użyć (data.js: uzycia)
    let pozostalo = null;
    if (it.uzycia) {
      if (!p.uzyciaZestawu || p.uzyciaZestawu < 1 || p.uzyciaZestawu > it.uzycia) p.uzyciaZestawu = it.uzycia;
      p.uzyciaZestawu--;
      pozostalo = p.uzyciaZestawu;
      if (pozostalo <= 0) { usunPrzedmiot(id); p.uzyciaZestawu = null; }
    } else usunPrzedmiot(id);
    if (t.sukces) {
      const lecz = rzucKosci(it.leczenie).suma * (t.stopien === 'krytyk' ? 2 : 1);
      p.pz = Math.min(p.pzMax, p.pz + lecz);
      komunikatEkw(`✚ ${it.nazwa}: +${lecz} PŻ (teraz ${p.pz}/${p.pzMax}).` +
        (pozostalo !== null ? ` W zestawie zostało użyć: ${pozostalo}.` : ''), 'good');
    } else komunikatEkw(`${it.nazwa} zmarnowany — ręce ci drżą, opatrunek spada w błoto.` +
      (pozostalo !== null ? ` W zestawie zostało użyć: ${pozostalo}.` : ''), 'bad');
  } else if (it.typ === 'antyrad') {
    if (p.pn <= 0) { komunikatEkw('Antyrad: nie jesteś napromieniowany (0 PN) — nie marnujesz dawki.'); zapisz(); render(); return; }
    usunPrzedmiot(id);
    p.pn = Math.max(0, p.pn - 10);
    komunikatEkw(`☢ Antyrad działa. Napromieniowanie: ${p.pn} PN.`, 'good');
  } else if (it.typ === 'jedzenie') {
    if (p.pe >= p.peMax) { komunikatEkw(`${it.nazwa}: masz pełną energię (${p.pe}/${p.peMax} PE) — zostawiasz na później.`); zapisz(); render(); return; }
    usunPrzedmiot(id);
    p.pe = Math.min(p.peMax, p.pe + 20);
    komunikatEkw(`${it.ikona || '🍽'} ${it.nazwa}: +20 PE (teraz ${p.pe}/${p.peMax}).`, 'good');
  } else if (it.typ === 'leki') {
    komunikatEkw(p.choroba
      ? `💊 Leki na chorobę „${p.choroba}” zażywasz automatycznie każdego dnia — masz dawek: ${ilosc('leki')}.`
      : '💊 Leki na chorobę: nie jesteś chory, dawki czekają w plecaku (przydadzą się albo sprzedasz je w handlu).');
  } else if (it.typ === 'amunicja') {
    const bron = bronPostaci();
    komunikatEkw(bron.amunicja
      ? `🧨 Amunicja: ${ilosc('amunicja')} szt. — zużywa się automatycznie przy strzałach z broni: ${bron.nazwa}.`
      : `🧨 Amunicja: ${ilosc('amunicja')} szt. — nie masz założonej broni palnej, więc na razie tylko ją nosisz (albo sprzedaj w handlu).`);
  } else if (it.typ === 'towar') {
    komunikatEkw(`${it.ikona || '📦'} ${it.nazwa}: ${it.opis} Sprzedasz to w zakładce Handel (cena zależy od miasta).`);
  } else {
    komunikatEkw(`${it.ikona || '🎒'} ${it.nazwa}: ${it.opis}`);
  }
  zapisz(); render();
}
function leczenieWMiescie() {
  const p = G.postac; const koszt = 30; // dzień w klinice (11.4)
  if (p.pz >= p.pzMax) { log('Jesteś zdrowy jak na standardy pustkowi.'); render(); return; }
  if (p.gamble < koszt) { log(`Klinika kosztuje ${koszt} gambli za dzień. Nie stać cię.`, 'bad'); render(); return; }
  p.gamble -= koszt;
  const t = test('Leczenie', 20, 'Opieka w klinice');
  const lecz = t.sukces ? rzucKosci('2k6').suma : rzucKosci('1k6').suma;
  p.pz = Math.min(p.pzMax, p.pz + lecz);
  przesunCzas(8);
  log(`Dzień w klinice: +${lecz} PŻ (teraz ${p.pz}/${p.pzMax}).`, 'good');
  zapisz(); render();
}

/* ---------- walka turowa (podręcznik rozdz. 9) ---------- */
function rozpocznijWalke(stwor, quest) {
  const p = G.postac;
  const inicjatywaGracza = p.cechy.ZRE + p.cechy.PER + rnd(1, 10) + (p.pakiet === 'Asasyn' ? 5 : 0);
  const inicjatywaWroga = 18 + stwor.zagr * 2 + rnd(1, 10);
  walka = { stwor: { ...stwor, pz: stwor.pz, pzMax: stwor.pz }, runda: 1,
    inicjatywaGracza, inicjatywaWroga, quest: quest || null,
    sukinkotUzyty: false, magazynekUzyty: false, celowanie: false };
  G.statystyki.walki++;
  zuzyjPE(10);
  log(`Walka! Inicjatywa: ty ${inicjatywaGracza} vs ${stwor.nazwa} ${inicjatywaWroga}. ` +
      (inicjatywaGracza >= inicjatywaWroga ? 'Działasz pierwszy.' : 'Wróg działa pierwszy!'), 'gold');
  widok = 'walka';
  if (inicjatywaWroga > inicjatywaGracza) atakWroga();
}
function atakGracza() {
  if (!walka) return;
  const p = G.postac; const bron = bronPostaci();
  if (bron.amunicja && ilosc('amunicja') === 0) {
    log('Klik. Pusty magazynek!', 'bad');
    if (p.pakiet === 'Militarysta' && !walka.magazynekUzyty) {
      walka.magazynekUzyty = true;
      log('Bajer Pełny Magazynek: masz jeszcze jeden nabój!', 'gold');
    } else { log('Przełączasz się na pięści.'); }
  }
  const uzywaAmunicji = bron.amunicja && ilosc('amunicja') > 0;
  if (uzywaAmunicji) usunPrzedmiot('amunicja');
  const bronEfekt = (bron.amunicja && !uzywaAmunicji && !(p.pakiet === 'Militarysta' && walka.magazynekUzyty))
    ? { nazwa: 'Pięści', um: 'Bijatyka', obrazenia: '1k3', modBud: true } : bron;
  let mod = walka.celowanie ? 10 : 0; walka.celowanie = false;
  if (walka.runda === 1 && walka.inicjatywaGracza > walka.inicjatywaWroga + 10) mod += 20; // zaskoczenie
  const t = test(bronEfekt.um, mod, `Atak (${bronEfekt.nazwa})`);
  if (t.stopien === 'fumble') {
    log(pick(['Broń się zacina!', 'Upuszczasz broń w błoto!', 'Potykasz się i tracisz równowagę!']), 'bad');
  } else if (t.sukces) {
    let obr = rzucKosci(bronEfekt.obrazenia).suma;
    if (bronEfekt.modBud) obr += clamp(Math.floor((p.cechy.BUD - 10) / 2), -3, 3);
    if (t.stopien === 'krytyk') { obr *= 2; log('Krytyczne trafienie — obrażenia ×2!', 'gold'); }
    obr = Math.max(0, obr - walka.stwor.pancerz);
    walka.stwor.pz -= obr;
    log(`Trafiasz: ${obr} obrażeń po pancerzu. ${walka.stwor.nazwa}: ${Math.max(0, walka.stwor.pz)}/${walka.stwor.pzMax} PŻ.`, 'good');
  } else {
    log('Chybiasz. Wróg umyka ciosowi.');
    if (p.pakiet === 'Snajper' && bronEfekt.um === 'Lekkie Giwery' && !walka.tenJedenRaz) {
      walka.tenJedenRaz = true;
      const obr = Math.max(0, rzucKosci(bronEfekt.obrazenia).suma - walka.stwor.pancerz);
      walka.stwor.pz -= obr;
      log(`Bajer Ten Jeden Raz… — strzał jednak trafia: ${obr} obrażeń!`, 'gold');
    }
  }
  poTurzeGracza();
}
function celuj() {
  if (!walka) return;
  walka.celowanie = true;
  log('Celujesz (+10% do następnego ataku).');
  atakWroga(); poRundzie();
}
function uzyjWLeczeniuWalka() {
  const id = ['stimpack','zestaw_pp','bandaz'].find(x => ilosc(x) > 0);
  if (!id) { log('Nie masz przedmiotów leczniczych!', 'bad'); render(); return; }
  const it = przedmiot(id); usunPrzedmiot(id);
  const lecz = rzucKosci(it.leczenie).suma;
  G.postac.pz = Math.min(G.postac.pzMax, G.postac.pz + lecz);
  log(`${it.nazwa}: +${lecz} PŻ (teraz ${G.postac.pz}/${G.postac.pzMax}).`, 'good');
  atakWroga(); poRundzie();
}
function ucieczka() {
  if (!walka) return;
  const t = test('Kondycja', walka.stwor.zagr >= 7 ? -20 : 0, 'Ucieczka');
  if (t.sukces) {
    log('Urywasz się i znikasz w ruinach. Żyjesz — a to już zwycięstwo.', 'good');
    walka = null; widok = 'gra'; przesunCzas(1);
  } else {
    log('Nie udało się uciec!', 'bad');
    atakWroga(); poRundzie();
  }
  zapisz(); render();
}
function atakWroga() {
  if (!walka || walka.stwor.pz <= 0 || G.postac.pz <= 0) return;
  const p = G.postac; const s = walka.stwor;
  const rzut = k100();
  const cel = clamp(s.atak + modyfikatorPN() * 0, 1, 95);
  if (rzut >= 96) { log(`${s.nazwa} potyka się i chybia katastrofalnie!`, 'good'); return; }
  if (rzut <= cel) {
    // unik gracza: ZRE×5% (9.2) — tylko ataki wręcz stworów
    const unik = testCechy('ZRE', 0, 'Unik');
    if (unik.sukces) { log(`Unikasz ataku: ${s.nazwa} tnie powietrze.`, 'good'); return; }
    let obr = rzucKosci(s.obrazenia).suma;
    if (rzut <= Math.max(1, Math.floor(cel / 10))) { obr *= 2; log('Krytyczne trafienie wroga!', 'bad'); }
    obr = Math.max(0, obr - pancerzPostaci());
    p.pz -= obr;
    log(`${s.nazwa} trafia cię za ${obr} obrażeń po pancerzu. Twoje PŻ: ${Math.max(0, p.pz)}/${p.pzMax}.`, 'bad');
    if (p.pakiet === 'Silnoręki' && !walka.sukinkotUzyty && p.pz > 0 && p.pz <= p.pzMax / 3) {
      walka.sukinkotUzyty = true; p.pz = Math.min(p.pzMax, p.pz + 5);
      log('Bajer Sukinkot: +5 PŻ. Jeszcze nie umierasz!', 'gold');
    }
    if (p.pz <= 0) {
      if (p.psz > 0) {
        p.psz--; p.pz = 1;
        log('Punkt Szczęścia ratuje ci życie! Stabilizujesz się na 1 PŻ i wycofujesz.', 'gold');
        walka = null; widok = 'gra';
      } else {
        sprawdzSmierc(`Zabity przez: ${s.nazwa} koło ${lokacja(G.lokacja).nazwa}.`);
      }
    }
  } else {
    log(`${s.nazwa} atakuje i chybia (k100 = ${rzut} / ${cel}%).`);
  }
}
function poTurzeGracza() {
  if (!walka) { zapisz(); render(); return; }
  if (walka.stwor.pz <= 0) { wygranaWalka(); return; }
  atakWroga();
  poRundzie();
}
function poRundzie() {
  if (!walka) { zapisz(); render(); return; }
  walka.runda++;
  zapisz(); render();
}
function wygranaWalka() {
  const s = walka.stwor; const quest = walka.quest;
  G.statystyki.zabici++;
  const xp = 10 + s.zagr * 10;
  log(`<b>${s.nazwa} pada martwy.</b>`, 'good');
  dodajXP(xp, 'walka: ' + s.nazwa);
  // łupy
  const gamble = rnd(0, s.zagr * 15);
  if (gamble) { G.postac.gamble += gamble; log(`Łupy: ${gamble} gambli.`, 'good'); }
  if (k100() <= 40) {
    const id = pick(['amunicja','bandaz','racja','zlom','leki','towar']);
    const n = id === 'amunicja' ? rnd(2, 8) : 1;
    dodajPrzedmiot(id, n);
    log(`Znajdujesz przy zwłokach: ${przedmiot(id).nazwa} ×${n}.`, 'good');
  }
  if (quest) {
    const i = G.questy.indexOf(quest);
    if (i >= 0) G.questy.splice(i, 1);
    G.postac.gamble += quest.nagroda;
    dodajXP(quest.xp, 'zlecenie: polowanie');
    zmienReputacje(G.lokacja, 10);
    G.statystyki.questy++;
    log(`Zlecenie wykonane! Zapłata: ${quest.nagroda} gambli.`, 'gold');
  }
  // zakażenie z ran po walce z mutantami (9.5)
  if (G.postac.pz < G.postac.pzMax && k100() <= 15) {
    if (!testCechy('WYT', 0, 'Odporność na zakażenie').sukces) {
      dodajPN(rnd(2, 5), 'skażone rany');
      log('Rany pieką i cuchną. Coś się w nich zalęgło…', 'bad');
    }
  }
  walka = null; widok = 'gra';
  zapisz(); render();
}

/* ---------- Supabase: połączenie i konto ---------- */
function serwerSkonfigurowany() {
  const c = window.RADIATION_CONFIG || {};
  return !!(c.SUPABASE_URL && c.SUPABASE_ANON_KEY &&
    !String(c.SUPABASE_URL).includes('TWOJ-PROJEKT') &&
    !String(c.SUPABASE_ANON_KEY).includes('WKLEJ'));
}
async function inicjujSupabase() {
  if (!serwerSkonfigurowany()) { widok = 'brak-serwera'; render(); return; }
  try {
    const mod = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    sb = mod.createClient(window.RADIATION_CONFIG.SUPABASE_URL, window.RADIATION_CONFIG.SUPABASE_ANON_KEY);
  } catch (e) {
    komunikatAuth = 'Nie udało się połączyć z serwerem gry. Sprawdź internet i odśwież stronę.';
    widok = 'logowanie'; render(); return;
  }
  const { data } = await sb.auth.getSession();
  uzytkownik = data.session ? data.session.user : null;
  sb.auth.onAuthStateChange(async (_event, session) => {
    uzytkownik = session ? session.user : null;
    if (uzytkownik) {
      await pobierzPostacie(); await sprawdzAdmina(); await pobierzOgloszenie();
      if (widok === 'logowanie' || widok === 'rejestracja' || widok === 'start') widok = 'postacie';
      if (window.PWAInstalacja) window.PWAInstalacja.sprawdzPoZalogowaniu();
    } else {
      postacieKonta = []; aktywnaPostacId = null; G = null;
      czyAdmin = false; najnowszeOgloszenie = null; widok = 'logowanie';
    }
    render();
  });
  if (uzytkownik) { await pobierzPostacie(); await sprawdzAdmina(); await pobierzOgloszenie(); widok = 'postacie';
    if (window.PWAInstalacja) window.PWAInstalacja.sprawdzPoZalogowaniu(); }
  else widok = 'logowanie';
  render();
}
async function pobierzPostacie() {
  const { data, error } = await sb.from('characters')
    .select('id,name,data,created_at,updated_at')
    .eq('user_id', uzytkownik.id)
    .order('created_at', { ascending: true });
  if (error) { komunikatAuth = 'Błąd pobierania postaci: ' + error.message; postacieKonta = []; return; }
  postacieKonta = data || [];
}
async function zaloguj(email, haslo) {
  komunikatAuth = 'Logowanie…'; render();
  const { error } = await sb.auth.signInWithPassword({ email, password: haslo });
  if (error) {
    komunikatAuth = /confirm/i.test(error.message)
      ? 'Konto nie jest jeszcze potwierdzone. Kliknij link w emailu, który wysłaliśmy przy rejestracji.'
      : 'Błąd logowania: ' + error.message;
    render();
  }
}
async function zarejestruj(email, haslo) {
  komunikatAuth = 'Zakładanie konta…'; render();
  const { data, error } = await sb.auth.signUp({
    email, password: haslo,
    options: { emailRedirectTo: window.location.href.split('#')[0] }
  });
  if (error) { komunikatAuth = 'Błąd rejestracji: ' + error.message; render(); return; }
  if (data.session) { komunikatAuth = ''; /* onAuthStateChange przełączy widok */ }
  else {
    komunikatAuth = 'Konto założone! Wysłaliśmy email z linkiem potwierdzającym — kliknij go, a potem zaloguj się.';
    widok = 'logowanie'; render();
  }
}
async function wyloguj() {
  await zapiszDoBazy();
  await sb.auth.signOut();
  uzytkownik = null; postacieKonta = []; aktywnaPostacId = null; G = null; walka = null;
  czyAdmin = false; najnowszeOgloszenie = null;
  panelMG = { gracze: [], postacie: [], ogloszenia: [], wybrana: null, komunikat: '', ladowanie: false };
  karczma = { wiadomosci: [], ladowanie: false, niedostepna: false, komunikat: '' };
  zatrzymajPollingKarczmy();
  widok = 'logowanie'; render();
}
async function usunPostac(id, imie) {
  if (!confirm(`Na pewno usunąć postać „${imie}”? Tej operacji nie da się cofnąć.`)) return;
  const { error } = await sb.from('characters').delete().eq('id', id);
  if (error) { alert('Nie udało się usunąć postaci: ' + error.message); return; }
  if (aktywnaPostacId === id) { aktywnaPostacId = null; G = null; }
  await pobierzPostacie(); widok = 'postacie'; render();
}
function wybierzPostac(id) {
  const wiersz = postacieKonta.find(p => p.id === id);
  if (!wiersz) return;
  G = wiersz.data;
  if (!G || G.version !== SAVE_VERSION || !G.postac) { alert('Zapis tej postaci jest uszkodzony.'); return; }
  aktywnaPostacId = id; walka = null; komunikatEkwipunku = '';
  normalizujEkwipunek();
  widok = G.postac.pz <= 0 ? 'koniec' : 'gra';
  render();
}

/* ---------- kreator postaci (podręcznik rozdz. 8) ---------- */
function nowyKreator() {
  tworzenie = {
    krok: 1, imie: '', pochodzenie: 'warszawa',
    cechy: { BUD: 10, ZRE: 10, PER: 10, SPR: 10, CHA: 10, WYT: 10 },
    profesja: 'Najemnik', pakiet: 'Snajper', bonusy: {}, opcjaStartu: 'zdrowy'
  };
  widok = 'tworzenie'; render();
}
function punktyCech() { return Object.values(tworzenie.cechy).reduce((a, b) => a + b, 0); }
function wolnePunkty() {
  const pula = tworzenie.pakiet === 'Zwyklak' ? 150 : 100;
  return pula - Object.values(tworzenie.bonusy).reduce((a, b) => a + b, 0);
}
function cechyFinalne() {
  const poch = DATA.pochodzenia.find(p => p.id === tworzenie.pochodzenie);
  const c = { ...tworzenie.cechy };
  for (const [kod, mod] of Object.entries(poch.mod)) c[kod] = clamp(c[kod] + mod, 4, 15);
  return c;
}
function umiejetnoscKreatora(nazwa) {
  const def = DATA.umiejetnosci.find(u => u.nazwa === nazwa);
  const cechy = cechyFinalne();
  let v = cechy[def.cecha] * 3 + (tworzenie.bonusy[nazwa] || 0);
  if ((DATA.pakiety[tworzenie.pakiet].um || []).includes(nazwa)) v += 25;
  return clamp(Math.round(v), 5, 95);
}
async function zakonczTworzenie() {
  const t = tworzenie;
  const cechy = cechyFinalne();
  const pakietUm = DATA.pakiety[t.pakiet].um || [];
  const bonusy = { ...t.bonusy };
  for (const um of pakietUm) bonusy[um] = (bonusy[um] || 0) + 25;
  const pzMax = 10 + cechy.WYT + Math.floor(cechy.BUD / 2);
  const peMax = 160 + cechy.WYT * 5;
  const postac = {
    imie: t.imie.trim(), pochodzenie: t.pochodzenie, profesja: t.profesja, pakiet: t.pakiet,
    pakietUm, cechy, bonusy, pz: pzMax, pzMax, pn: 0, pe: peMax, peMax,
    psz: 2 + (t.pochodzenie === 'lublin' ? 1 : 0), gamble: 250, xp: 0, poziom: 1,
    punktyRozwoju: 0, zaznaczone: {}, mutacje: [], choroba: null, dniBezLekow: 0,
    ekwipunek: ['plecak','noz','bandaz','bandaz','racja','racja','racja']
  };
  // zestaw profesji (8.7)
  const zestaw = DATA.zestawy[t.profesja] || 'terenowy';
  if (zestaw === 'bojowy') postac.ekwipunek.push('pistolet','kamizelka_lekka', ...Array(12).fill('amunicja'));
  if (zestaw === 'medyczny') postac.ekwipunek.push('zestaw_pp', ...Array(7).fill('leki'));
  if (zestaw === 'techniczny') postac.ekwipunek.push('narzedzia','latarka','zlom','zlom','zlom');
  if (zestaw === 'handlowy') postac.ekwipunek.push('towar','towar','towar');
  if (zestaw === 'terenowy') postac.ekwipunek.push('namiot','lina');
  if (t.pakiet === 'Historyk') postac.ekwipunek.push('artefakt');
  postac.zalozone = { glowa: null, bron: null, pancerz: null, plecak: null, akcesorium: null };
  // opcja startu (8.8)
  if (t.opcjaStartu === 'zdrowy') postac.gamble -= 100;
  if (t.opcjaStartu === 'choroba') {
    postac.choroba = DATA.choroby[rnd(0, 19)];
    postac.ekwipunek.push(...Array(7).fill('leki'));
  }
  G = nowyStan();
  G.postac = postac;
  // startowe wyposażenie od razu na postaci: plecak, broń, pancerz
  for (const id of ['plecak', 'pistolet', 'noz', 'kamizelka_lekka']) {
    const it = przedmiot(id);
    if (it && it.slot && !postac.zalozone[it.slot] && ilosc(id) > 0) {
      usunPrzedmiot(id); postac.zalozone[it.slot] = id;
    }
  }
  G.lokacja = ['warszawa','krakow','czestochowa','trojmiasto','wroclaw','slask','lublin','neotajga'].includes(t.pochodzenie)
    ? ({ slask: 'katowice' }[t.pochodzenie] || t.pochodzenie) : 'warszawa';
  losujPogode();
  log(`<b>${esc(postac.imie)}</b> — ${postac.profesja}, pakiet ${postac.pakiet}. Rok 2120, ${lokacja(G.lokacja).nazwa}. Witaj na pustkowiach.`, 'gold');
  if (postac.choroba) log(`Choroba przewlekła: ${postac.choroba}. Pamiętaj o codziennych lekach!`, 'bad');
  if (t.opcjaStartu === 'mutacja') losowaMutacja();
  // zapis nowej postaci w Supabase (limit 3 wymusza też baza)
  const { data, error } = await sb.from('characters')
    .insert({ user_id: uzytkownik.id, name: postac.imie, data: G })
    .select('id').single();
  if (error) {
    alert(/limit|3/i.test(error.message)
      ? 'Masz już 3 postacie na koncie. Usuń jedną, aby utworzyć nową.'
      : 'Nie udało się zapisać postaci: ' + error.message);
    G = null; await pobierzPostacie(); widok = 'postacie'; render(); return;
  }
  aktywnaPostacId = data.id;
  await pobierzPostacie();
  tworzenie = null; widok = 'gra';
  zapisz(); render();
}

/* ---------- eksport / import JSON (kopia zapasowa) ---------- */
function eksportujZapis() {
  const blob = new Blob([JSON.stringify(G, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'radiation-' + G.postac.imie.replace(/\s+/g, '_') + '.json';
  a.click();
  URL.revokeObjectURL(a.href);
}
function importujZapis(plik) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const s = JSON.parse(reader.result);
      if (!s || s.version !== SAVE_VERSION || !s.postac) throw new Error('zły format');
      G = s; walka = null; normalizujEkwipunek(); widok = G.postac.pz <= 0 ? 'koniec' : 'gra';
      log('Wczytano zapis z pliku JSON (kopia zapasowa).', 'gold');
      zapisz(); render();
    } catch (e) { alert('Nie udało się wczytać pliku zapisu.'); }
  };
  reader.readAsText(plik);
}


/* ---------- Biblioteka / Kodeks (opisy i opowiadania z podręcznika) ---------- */
const BIBLIOTEKA_KEY = 'radiation-kodeks-przeczytane-v1';
function kodeksWpisy() { return (window.BIBLIOTEKA && window.BIBLIOTEKA.wpisy) || []; }
function kodeksKategorie() { return (window.BIBLIOTEKA && window.BIBLIOTEKA.kategorie) || []; }
function kodeksPrzeczytane() {
  try { return new Set(JSON.parse(localStorage.getItem(BIBLIOTEKA_KEY) || '[]')); }
  catch (e) { return new Set(); }
}
function kodeksOznaczPrzeczytany(id) {
  const s = kodeksPrzeczytane(); s.add(id);
  try { localStorage.setItem(BIBLIOTEKA_KEY, JSON.stringify([...s])); } catch (e) { /* brak miejsca */ }
}
function otworzBiblioteke() { biblioteka.wpisId = null; widok = 'biblioteka'; render(); }
function kodeksKategoria(id) { biblioteka.kategoria = id; biblioteka.wpisId = null; render(); }
function kodeksSzukaj(fraza) { biblioteka.szukaj = fraza; biblioteka.wpisId = null; render();
  const inp = document.getElementById('kodeks-szukaj');
  if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } }
function kodeksOtworz(id) { biblioteka.wpisId = id; kodeksOznaczPrzeczytany(id); render(); }
function kodeksNormalizuj(s) {
  return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
}
function kodeksFiltrowane() {
  const fraza = kodeksNormalizuj(biblioteka.szukaj.trim());
  return kodeksWpisy().filter(w =>
    (!biblioteka.kategoria || w.kategoria === biblioteka.kategoria) &&
    (!fraza || kodeksNormalizuj(w.tytul + ' ' + w.tresc.join(' ') + ' ' + (w.tagi || []).join(' ')).includes(fraza)));
}
function ekranBiblioteki() {
  const wpisy = kodeksWpisy(), przeczytane = kodeksPrzeczytane();
  let h = hero('Kodeks', 'Opisy świata, frakcji, miast i stworów oraz opowiadania z podręcznika Radiation.', 'img/01_mapa_swiata_radiation.jpg');
  if (!wpisy.length) return h + '<div class="panel"><p>Biblioteka nie jest jeszcze dostępna.</p></div>';
  const wpis = biblioteka.wpisId ? wpisy.find(w => w.id === biblioteka.wpisId) : null;
  if (wpis) {
    const kat = kodeksKategorie().find(k => k.id === wpis.kategoria) || {};
    const wKat = wpisy.filter(w => w.kategoria === wpis.kategoria);
    const idx = wKat.findIndex(w => w.id === wpis.id);
    const poprz = wKat[idx - 1], nast = wKat[idx + 1];
    h += `<div class="panel kodeks-czytanie">
      <p class="small muted">${esc(kat.ikona || '')} ${esc(kat.nazwa || '')} · wpis ${idx + 1}/${wKat.length}${wpis.tagi && wpis.tagi.length ? ' · ' + wpis.tagi.map(esc).join(', ') : ''}</p>
      <h2>${esc(wpis.tytul)}</h2>
      ${wpis.tresc.map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}
      <div class="kodeks-nawigacja">
        ${poprz ? `<button onclick="kodeksOtworz('${poprz.id}')">← ${esc(poprz.tytul)}</button>` : '<span></span>'}
        <button onclick="biblioteka.wpisId=null;render()">Spis treści</button>
        ${nast ? `<button onclick="kodeksOtworz('${nast.id}')">${esc(nast.tytul)} →</button>` : '<span></span>'}
      </div></div>`;
    return h;
  }
  const lista = kodeksFiltrowane();
  h += `<div class="panel">
    <p class="muted">Przeczytane: <b>${wpisy.filter(w => przeczytane.has(w.id)).length}/${wpisy.length}</b> wpisów.
    Postęp czytania zapisuje się w tej przeglądarce.</p>
    <input id="kodeks-szukaj" type="search" placeholder="Szukaj w Kodeksie (np. Wrocław, mutant, Provider)…"
      value="${esc(biblioteka.szukaj)}" oninput="kodeksSzukaj(this.value)">
    <div class="kodeks-kategorie">
      <button class="small ${!biblioteka.kategoria ? 'primary' : ''}" onclick="kodeksKategoria(null)">Wszystkie (${wpisy.length})</button>
      ${kodeksKategorie().map(k => {
        const wKat = wpisy.filter(w => w.kategoria === k.id);
        const przec = wKat.filter(w => przeczytane.has(w.id)).length;
        return `<button class="small ${biblioteka.kategoria === k.id ? 'primary' : ''}" onclick="kodeksKategoria('${k.id}')">${esc(k.ikona)} ${esc(k.nazwa)} (${przec}/${wKat.length})</button>`;
      }).join('')}
    </div></div>`;
  if (!lista.length) h += '<div class="panel"><p>Nie znaleziono wpisów dla tej frazy.</p></div>';
  let ostatniaKat = null;
  for (const w of lista) {
    if (!biblioteka.kategoria && w.kategoria !== ostatniaKat) {
      ostatniaKat = w.kategoria;
      const kat = kodeksKategorie().find(k => k.id === ostatniaKat) || {};
      h += `<h3 class="kodeks-naglowek-kat">${esc(kat.ikona || '')} ${esc(kat.nazwa || '')}</h3>`;
    }
    const przec = przeczytane.has(w.id);
    h += `<button class="kodeks-wpis" onclick="kodeksOtworz('${w.id}')">
      <span>${przec ? '✓' : '•'} ${esc(w.tytul)}</span>
      <span class="small muted">${esc(w.tresc[0].slice(0, 110))}…</span></button>`;
  }
  return h;
}

/* ---------- renderowanie ekranów ---------- */
function slugPL(t) {
  return (t||'').toLowerCase().replace(/ą/g,'a').replace(/ć/g,'c').replace(/ę/g,'e')
    .replace(/ł/g,'l').replace(/ń/g,'n').replace(/ó/g,'o').replace(/ś/g,'s')
    .replace(/ź/g,'z').replace(/ż/g,'z').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
}
function grafika(klucz) { return (window.RADIATION_IMG||{})[klucz] || ''; }
function hero(tytul, podtytul, img) {
  return `<div class="hero"><img src="${(window.RADIATION_IMG||{})[img||'img/07_ruiny_miasta.jpg']||img||'img/07_ruiny_miasta.jpg'}" alt="">
    <div class="cap"><h1>${tytul}</h1><p class="muted">${podtytul}</p></div></div>`;
}
function hudHTML() {
  if (!uzytkownik) return '';
  if (!G || !G.postac) {
    return `<div class="hud"><div class="hud-top">
      <span class="hud-logo"><span class="hud-avatar">☢</span> RADIATION</span>
      <span class="small muted">${esc(uzytkownik.email)}</span></div></div>`;
  }
  const p = G.postac;
  const pasek = (etykieta, wartosc, proc, klasa) =>
    `<div>${etykieta}<br><b>${wartosc}</b><div class="bar ${klasa}"><i style="width:${clamp(proc,0,100)}%"></i></div></div>`;
  return `<div class="hud">
    <div class="hud-top">
      <div class="hud-who"><span class="hud-avatar">☢</span>
        <div><div class="hud-name">${esc(p.imie)}</div>
        <div class="hud-sub">${esc(p.profesja)} · ${esc(p.pakiet)}</div></div></div>
      <span class="hud-gamble">◉ ${p.gamble} gambli</span>
      <span class="hud-lvl">POZ. ${p.poziom}</span>
    </div>
    <div class="hud-bars">
      ${pasek('❤️ Zdrowie', `${p.pz}/${p.pzMax} PŻ`, p.pzMax ? p.pz/p.pzMax*100 : 0, 'hp')}
      ${pasek('⚡ Energia', `${p.pe}/${p.peMax} PE`, p.peMax ? p.pe/p.peMax*100 : 0, '')}
      ${pasek('☢ Promieniowanie', `${p.pn} PN`, p.pn, 'rad')}
    </div></div>`;
}
function aktywnaZakladka() {
  if (['gra','podroz','handel','walka','koniec','tworzenie'].includes(widok)) return 'gra';
  if (widok === 'postac') return 'postac';
  if (widok === 'karczma') return 'karczma';
  if (widok === 'dziennik') return 'dziennik';
  return 'wiecej';
}
function bottomNavHTML() {
  if (!uzytkownik) return '';
  const maPostac = !!(G && G.postac);
  const zakladki = [
    ['gra', '☢', 'Gra', maPostac ? "widok=walka?'walka':(G.postac.pz<=0?'koniec':'gra');render()" : "widok='postacie';render()"],
    ['postac', '🎒', 'Postać', maPostac ? "widok='postac';render()" : "widok='postacie';render()"],
    ['karczma', '🍺', 'Karczma', 'otworzKarczme()'],
    ['dziennik', '📓', 'Dziennik', maPostac ? "widok='dziennik';render()" : "widok='postacie';render()"],
    ['wiecej', '☰', 'Więcej', "widok='wiecej';render()"]
  ];
  const aktywna = aktywnaZakladka();
  return `<nav class="bottomnav" aria-label="Główna nawigacja"><div class="bottomnav-in">${
    zakladki.map(([id, ikona, nazwa, akcja]) =>
      `<button class="${aktywna === id ? 'aktywna' : ''}" ${aktywna === id ? 'aria-current="page"' : ''} onclick="${akcja}"><span class="ic">${ikona}</span>${nazwa}</button>`).join('')
  }</div></nav>`;
}
function ekranWiecej() {
  let h = `<div class="panel"><h2>👤 Profil gracza</h2>
    <h3>Styl graficzny</h3>
    <div class="wybor-stylu">${STYLE_GRAFICZNE.map(([id, nazwa, opis]) =>
      `<button class="${stylGraficzny === id ? 'primary' : ''}" onclick="ustawStyl('${id}')" aria-pressed="${stylGraficzny === id}"><b>${nazwa}</b><small>${opis}</small></button>`).join('')}
    </div>
    <p class="small muted">Wybór zapisuje się na tym urządzeniu i działa od razu.</p></div>`;
  h += `<div class="panel"><h2>☰ Więcej</h2>
    <p class="muted">Konto: <b>${esc(uzytkownik.email)}</b><br>
    Status zapisu: <span id="status-zapisu">${esc(ostatniZapis || '—')}</span></p>
    <div class="wiecej-lista">`;
  if (czyAdmin) h += `<button onclick="otworzPanelMG()">☢ Panel Mistrza Gry</button>`;
  h += `<button onclick="otworzBiblioteke()">📚 Kodeks</button>`;
  h += `<button onclick="widok='postacie';render()">👥 Moje postacie (${postacieKonta.length}/3)</button>`;
  if (G && G.postac) h += `<button onclick="zapiszDoBazy(true)">💾 Zapisz postać na serwerze</button>`;
  h += `<button class="danger" onclick="wyloguj()">🚪 Wyloguj się</button>
    </div></div>`;
  return h;
}
function dziennikHTML() {
  return `<div class="panel"><h3>📓 Dziennik aktywności</h3><div class="log">${
    G.dziennik.length ? G.dziennik.map(w => `<p class="${w.klasa}"><span class="muted">[dzień ${w.dzien}]</span> ${w.tekst}</p>`).join('')
      : '<p class="muted">Jeszcze nic tu nie ma. Wykonaj pierwszą akcję w zakładce Gra.</p>'
  }</div></div>`;
}
function ekranDziennika() {
  if (!G || !G.postac) return `<div class="panel"><h2>📓 Dziennik aktywności</h2><p class="muted">Wybierz najpierw postać.</p><button class="primary" onclick="widok='postacie';render()">Moje postacie</button></div>`;
  return dziennikHTML();
}
function statystykiHTML() {
  const p = G.postac;
  const xpProg = DATA.poziomyXP[p.poziom] || (3300 + (p.poziom - 9) * 1200);
  return `<div class="stats">
    <div class="stat"><span>PŻ</span><b>${p.pz}/${p.pzMax}</b><div class="bar hp"><i style="width:${clamp(p.pz/p.pzMax*100,0,100)}%"></i></div></div>
    <div class="stat"><span>Napromien.</span><b>${p.pn} PN</b><div class="bar rad"><i style="width:${p.pn}%"></i></div></div>
    <div class="stat"><span>Energia PE</span><b>${p.pe}/${p.peMax}</b><div class="bar"><i style="width:${clamp(p.pe/p.peMax*100,0,100)}%"></i></div></div>
    <div class="stat"><span>Gamble</span><b>${p.gamble}</b></div>
    <div class="stat"><span>Poziom / XP</span><b>${p.poziom} · ${p.xp}</b><span class="small muted">nast. poziom: ${xpProg} XP</span></div>
    <div class="stat"><span>Reputacja tu</span><b>${reputacja(G.lokacja)}</b></div>
    <div class="stat"><span>Pkt Szczęścia</span><b>${p.psz}</b></div>
    <div class="stat"><span>Dzień / godz.</span><b>${G.dzien} · ${String(G.godzina).padStart(2,'0')}:00</b></div>
  </div>`;
}
let ostatniKluczWidoku = '';
function render() {
  const kluczWidoku = widok + ':' + (widok === 'tworzenie' && typeof tworzenie !== 'undefined' && tworzenie ? tworzenie.krok : '');
  const zachowajScroll = kluczWidoku === ostatniKluczWidoku;
  const scrollY = window.scrollY;
  ostatniKluczWidoku = kluczWidoku;
  if (['postacie','tworzenie','logowanie','rejestracja','brak-serwera'].includes(widok)) wynikiAkcji = [];
  let html = hudHTML();
  if (widok === 'brak-serwera') {
    html += hero('Radiation', 'Postapokaliptyczna Polska, rok 2120. Mechanika SUZI, testy k100.', 'img/08_droga_przez_ruiny.jpg') +
    `<div class="panel"><h2>Gra nie jest jeszcze podłączona do serwera</h2>
     <p>Radiation działa online: każdy gracz loguje się na email i ma maksymalnie 3 postacie zapisane na serwerze.</p>
     <p>Aby uruchomić grę, właściciel strony musi uzupełnić w pliku <span class="kbd">config.js</span> adres projektu Supabase
     (<span class="kbd">SUPABASE_URL</span>) i publiczny klucz (<span class="kbd">SUPABASE_ANON_KEY</span>).
     Instrukcja krok po kroku jest w pliku <span class="kbd">README.md</span>.</p></div>`;
  }
  else if (widok === 'logowanie' || widok === 'rejestracja') {
    const rej = widok === 'rejestracja';
    html += hero('Radiation', 'Postapokaliptyczna Polska, rok 2120. Zaloguj się, aby grać swoją postacią.', 'img/08_droga_przez_ruiny.jpg') +
    `<div class="panel"><h2>${rej ? 'Rejestracja' : 'Logowanie'}</h2>
     ${komunikatAuth ? `<p class="gold">${esc(komunikatAuth)}</p>` : ''}
     <label>Email<input id="auth-email" type="email" autocomplete="email" placeholder="twoj@email.pl"></label>
     <label>Hasło<input id="auth-haslo" type="password" autocomplete="${rej ? 'new-password' : 'current-password'}" placeholder="min. 6 znaków"></label>
     <button class="primary" onclick="authSubmit(${rej})">${rej ? 'Załóż konto' : 'Zaloguj się'}</button>
     <button onclick="widok='${rej ? 'logowanie' : 'rejestracja'}';komunikatAuth='';render()">${rej ? 'Mam już konto' : 'Nie mam konta — rejestracja'}</button>
     <p class="small muted">Konto służy tylko do zapisu postaci (max 3 na konto). Postacie zapisują się na serwerze i są dostępne z każdego urządzenia.</p></div>`;
  }
  else if (widok === 'postacie') {
    html += hero('Twoje postacie', `Konto: ${esc(uzytkownik.email)} · ${postacieKonta.length}/3 postaci`, 'img/01_mapa_swiata_radiation.jpg');
    html += ogloszenieHTML();
    if (komunikatAuth) html += `<div class="panel"><p>${esc(komunikatAuth)}</p></div>`;
    for (const w of postacieKonta) {
      const d = w.data || {}; const p = d.postac || {};
      html += `<div class="panel"><h3>${esc(w.name)} ${p.pz <= 0 ? '☠' : ''}</h3>
        <p class="muted">${esc(p.profesja || '')} · pakiet ${esc(p.pakiet || '')} · poziom ${p.poziom || 1} ·
        ${d.lokacja ? esc(lokacja(d.lokacja).nazwa) : ''} · dzień ${d.dzien || 1}</p>
        <button class="primary" onclick="wybierzPostac('${w.id}')">${p.pz <= 0 ? 'Zobacz podsumowanie' : 'Graj'}</button>
        <button class="danger" onclick="usunPostac('${w.id}','${esc(w.name).replace(/'/g, "\\'")}')">Usuń postać</button></div>`;
    }
    html += `<div class="panel">
      <button class="primary" ${postacieKonta.length >= 3 ? 'disabled' : ''} onclick="nowyKreator()">+ Nowa postać</button>
      ${postacieKonta.length >= 3 ? '<p class="small muted">Masz już 3 postacie — to maksimum na konto. Usuń jedną, aby utworzyć nową.</p>' : ''}
      </div>`;
  }
  else if (widok === 'tworzenie') html += ekranTworzenia();
  else if (widok === 'gra') html += ekranGry();
  else if (widok === 'walka') html += ekranWalki();
  else if (widok === 'postac') html += ekranPostaci();
  else if (widok === 'handel') html += ekranHandlu();
  else if (widok === 'podroz') html += ekranPodrozy();
  else if (widok === 'koniec') html += ekranKonca();
  else if (widok === 'panel-mg') html += ekranPaneluMG();
  else if (widok === 'karczma') html += ekranKarczmy();
  else if (widok === 'biblioteka') html += ekranBiblioteki();
  else if (widok === 'dziennik') html += ekranDziennika();
  else if (widok === 'wiecej') html += ekranWiecej();
  html += '<footer>Radiation — gra fanowska na podstawie podręcznika gry. Mechanika SUZI, testy k100.</footer>';
  html += bottomNavHTML();
  $app.innerHTML = html + popupHTML();
  if (widok === 'karczma') { uruchomPollingKarczmy(); przewinKarczme(); }
  else zatrzymajPollingKarczmy();
  window.scrollTo(0, zachowajScroll ? scrollY : 0);
}
function authSubmit(rejestracja) {
  const email = document.getElementById('auth-email').value.trim();
  const haslo = document.getElementById('auth-haslo').value;
  if (!email || haslo.length < 6) { komunikatAuth = 'Podaj email i hasło (min. 6 znaków).'; render(); return; }
  if (rejestracja) zarejestruj(email, haslo); else zaloguj(email, haslo);
}
function ekranTworzenia() {
  const t = tworzenie;
  let h = hero('Nowa postać', 'Tworzenie postaci krok po kroku (podręcznik, rozdz. 8).', 'img/11_postac_w_masce.jpg');
  if (t.krok === 1) {
    h += `<div class="panel"><h2>1. Imię i pochodzenie</h2>
      <label>Imię postaci<input id="tw-imie" value="${esc(t.imie)}" placeholder="np. Marek „Sokół” Zieliński" oninput="tworzenie.imie=this.value"></label>
      <label>Pochodzenie<select id="tw-poch" onchange="tworzenie.imie=document.getElementById('tw-imie').value;tworzenie.pochodzenie=this.value;render()">
      ${DATA.pochodzenia.map(p => `<option value="${p.id}" ${t.pochodzenie === p.id ? 'selected' : ''}>${p.nazwa}</option>`).join('')}
      </select></label>
      <p class="muted">${esc(DATA.pochodzenia.find(p => p.id === t.pochodzenie).specjalna)}</p>
      <button class="primary" onclick="tworzenie.imie=document.getElementById('tw-imie').value;
        if(!tworzenie.imie.trim()){alert('Podaj imię postaci.');return;} tworzenie.krok=2;render()">Dalej: cechy</button></div>`;
  } else if (t.krok === 2) {
    const suma = punktyCech();
    h += `<div class="panel"><h2>2. Cechy — rozdziel 60 punktów</h2>
      <p>Każda cecha 6–14 (przed modyfikatorami pochodzenia). Rozdzielono: <b>${suma}/60</b>.</p>
      <table>${DATA.cechy.map(c => `<tr><td><b>${c.kod}</b> ${c.nazwa}<br><span class="small muted">${c.opis}</span></td>
        <td><button class="small" onclick="zmienCeche('${c.kod}',-1)">−</button>
        <b style="font-size:1.2rem"> ${t.cechy[c.kod]} </b>
        <button class="small" onclick="zmienCeche('${c.kod}',1)">+</button></td>
        <td class="muted">po pochodzeniu: ${cechyFinalne()[c.kod]}</td></tr>`).join('')}</table>
      <button onclick="losujCechy()">Losuj (2k6+3)</button>
      <button class="primary" ${suma !== 60 ? 'disabled' : ''} onclick="tworzenie.krok=3;render()">Dalej: profesja</button>
      <button onclick="tworzenie.krok=1;render()">Wstecz</button></div>`;
  } else if (t.krok === 3) {
    const pakiety = DATA.profesje[t.profesja];
    if (!pakiety.includes(t.pakiet)) t.pakiet = pakiety[0];
    const pak = DATA.pakiety[t.pakiet];
    h += `<div class="panel"><h2>3. Profesja i pakiet SUZI</h2>
      <label>Profesja<select onchange="tworzenie.profesja=this.value;render()">
      ${Object.keys(DATA.profesje).map(p => `<option ${t.profesja === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      <label>Pakiet<select onchange="tworzenie.pakiet=this.value;render()">
      ${pakiety.map(p => `<option ${t.pakiet === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      ${grafika('gen/profesja-' + slugPL(t.profesja) + '.jpg') ? `<img class="profesja-img" src="${grafika('gen/profesja-' + slugPL(t.profesja) + '.jpg')}" alt="${esc(t.profesja)}">` : ''}
      <p>Umiejętności pakietu (+25%): ${pak.um.length ? pak.um.map(u => `<span class="tag">${u} ${umiejetnoscKreatora(u)}%</span>`).join('') : 'brak — za to +50 wolnych punktów'}</p>
      <p class="muted">Bajer: ${esc(pak.bajer)}</p>
      <button class="primary" onclick="tworzenie.krok=4;render()">Dalej: wolne umiejętności</button>
      <button onclick="tworzenie.krok=2;render()">Wstecz</button></div>`;
  } else if (t.krok === 4) {
    h += `<div class="panel"><h2>4. Wolne umiejętności</h2>
      <p>Do rozdania: <b>${wolnePunkty()} pkt</b> (max +20% do jednej, max 75% na starcie).</p>
      <table>${DATA.umiejetnosci.map(u => {
        const b = t.bonusy[u.nazwa] || 0;
        return `<tr><td>${u.nazwa}${u.spec ? ' *' : ''} <span class="muted small">(${u.cecha})</span></td>
        <td><b>${umiejetnoscKreatora(u.nazwa)}%</b></td>
        <td><button class="small" onclick="zmienBonus('${u.nazwa}',-5)">−5</button>
        <button class="small" onclick="zmienBonus('${u.nazwa}',5)">+5</button>
        <span class="small muted">+${b}</span></td></tr>`;
      }).join('')}</table>
      <button class="primary" ${wolnePunkty() !== 0 ? 'disabled' : ''} onclick="tworzenie.krok=5;render()">Dalej: start</button>
      <button onclick="tworzenie.krok=3;render()">Wstecz</button></div>`;
  } else if (t.krok === 5) {
    const cechy = cechyFinalne();
    const pzMax = 10 + cechy.WYT + Math.floor(cechy.BUD / 2);
    h += `<div class="panel"><h2>5. Zdrowie na start (opcjonalnie, 8.8)</h2>
      <p><b>${esc(t.imie)}</b>, ${t.profesja} / ${t.pakiet}. PŻ: ${pzMax}, PE: ${160 + cechy.WYT * 5}/dobę, gamble: 250.</p>
      ${[['zdrowy','Zdrowy — płacę 100 gambli, bez choroby (zostaje 150)'],
         ['choroba','Losowa choroba przewlekła — zachowuję 250 gambli i 7 dawek leków'],
         ['mutacja','Mutacja startowa — zachowuję 250 gambli']]
        .map(([v, opis]) => `<p><button class="${t.opcjaStartu === v ? 'primary' : ''}" onclick="tworzenie.opcjaStartu='${v}';render()">${opis}</button></p>`).join('')}
      <button class="primary" onclick="zakonczTworzenie()">Rozpocznij grę</button>
      <button onclick="tworzenie.krok=4;render()">Wstecz</button></div>`;
  }
  return h;
}
function zmienCeche(kod, delta) {
  const v = tworzenie.cechy[kod] + delta;
  if (v < 6 || v > 14) return;
  tworzenie.cechy[kod] = v; render();
}
function losujCechy() {
  for (const c of DATA.cechy) tworzenie.cechy[c.kod] = clamp(rnd(1,6) + rnd(1,6) + 3, 6, 14);
  // korekta sumy do 60
  let guard = 0;
  while (punktyCech() !== 60 && guard++ < 200) {
    const kod = pick(DATA.cechy).kod;
    if (punktyCech() < 60 && tworzenie.cechy[kod] < 14) tworzenie.cechy[kod]++;
    if (punktyCech() > 60 && tworzenie.cechy[kod] > 6) tworzenie.cechy[kod]--;
  }
  render();
}
function zmienBonus(nazwa, delta) {
  const obecny = tworzenie.bonusy[nazwa] || 0;
  const nowy = obecny + delta;
  if (nowy < 0 || nowy > 20) return;
  if (delta > 0 && wolnePunkty() < delta) return;
  tworzenie.bonusy[nazwa] = nowy;
  if (umiejetnoscKreatora(nazwa) > 75) { tworzenie.bonusy[nazwa] = obecny; return; }
  render();
}

function ekranGry() {
  const p = G.postac; const loc = lokacja(G.lokacja);
  const miastoImg = grafika('gen/miasto-' + loc.id + '.jpg');
  let h = `<div class="citycard"${miastoImg ? ` style="background-image:linear-gradient(180deg,rgba(20,26,16,.25),rgba(20,26,16,.88)),url(${miastoImg});background-size:cover;background-position:center"` : ''}>
    <div class="loc">Dzień ${G.dzien} · ${String(G.godzina).padStart(2,'0')}:00 · pogoda: ${esc(G.pogoda)}</div>
    <div class="city">${esc(loc.nazwa)}</div>
    <p>${esc(loc.opis)}</p>
    <div class="meta"><span>◉ ${p.gamble} gambli</span><span>Reputacja: ${reputacja(G.lokacja)}</span><span>Populacja: ${loc.pop}</span></div>
  </div>`;
  h += ogloszenieHTML();
  if (p.choroba || p.mutacje.length) {
    h += `<div class="panel"><p class="muted" style="margin:0">${p.choroba ? '🤒 Choroba: ' + esc(p.choroba) + ' — pamiętaj o lekach. ' : ''}${p.mutacje.length ? '🧬 Mutacje: ' + p.mutacje.map(esc).join(', ') : ''}</p></div>`;
  }
  if (G.questy.length) {
    h += `<div class="panel"><h3>📜 Aktywne zlecenia</h3>` + G.questy.map((q, i) =>
      `<div class="quest"><div class="q1">Zlecenie</div><p style="margin:.2em 0">${esc(q.opis)}<br><span class="small muted">Nagroda: ${q.nagroda} gambli, ${q.xp} XP · cel: ${esc(lokacja(q.cel).nazwa)}</span></p>
       <button class="primary" onclick="wykonajQuest(${i})">Wykonaj zlecenie</button></div>`).join('') + `</div>`;
  }
  const akcja = (ikona, nazwa, opis, onclick, glowna) =>
    `<button class="${glowna ? 'glowna' : ''}" onclick="${onclick}"><span class="ic">${ikona}</span><b>${nazwa}</b><small>${opis}</small></button>`;
  h += `<div class="panel"><h3>Co robisz?</h3><div class="actions">
    ${akcja('🧭','Podróż','inne miasta',"widok='podroz';render()",true)}
    ${akcja('🔦','Szaber','ruiny · 60 PE · 4 h','eksploracja()',true)}
    ${akcja('📜','Zlecenia','tablica ogłoszeń','przyjmijQuest()',true)}
    ${akcja('⚖️','Handel','kup / sprzedaj',"widok='handel';render()")}
    ${akcja('🍺','Plotki','speluna · 20 PE','plotki()')}
    ${akcja('⛏️','Praca','60 PE · 4 h','praca()')}
    ${akcja('✚','Klinika','leczenie · 30 gambli','leczenieWMiescie()')}
    ${akcja('🌙','Sen','regeneracja do rana','sen()')}
    ${akcja('☢️','Poza mury','ryzyko i łupy','zdarzenieLosowe(false);zapisz();render()')}
  </div></div>`;
  return h;
}
function ekranPodrozy() {
  const p = G.postac;
  let h = `<div class="panel"><h2>🧭 Podróż</h2>
    <p class="muted">Pieszo ${predkoscMarszu()} km/h (WYT ${p.cechy.WYT}). Koszt: 10 PE za godzinę marszu. Energia: ${p.pe}/${p.peMax} PE.</p>
    <img class="loc" src="${(window.RADIATION_IMG||{})['img/01_mapa_swiata_radiation.jpg']||'img/01_mapa_swiata_radiation.jpg'}" alt="Mapa świata Radiation">
    <div class="wiersze">`;
  for (const loc of DATA.lokacje) {
    if (loc.id === G.lokacja) continue;
    const km = odleglosc(G.lokacja, loc.id);
    const godz = Math.max(2, Math.round(km / predkoscMarszu()));
    h += `<div class="wiersz"><div class="info"><b>${esc(loc.nazwa)}</b><br>
      <span class="small muted">${esc(loc.opis)}</span><br>
      <span class="small muted">${km} km · ${godz} h · ${godz * 10} PE</span></div>
      <button class="primary" onclick="podroz('${loc.id}')">Idź →</button></div>`;
  }
  h += `</div><button onclick="widok='gra';render()">← Wróć</button></div>`;
  return h;
}
function ekranHandlu() {
  const p = G.postac;
  let h = `<div class="panel"><h2>⚖️ Handel — ${esc(lokacja(G.lokacja).nazwa)}</h2>
    <p>Gamble: <b class="gold">◉ ${p.gamble}</b> · reputacja tu: ${reputacja(G.lokacja)} · Handel: ${umiejetnosc('Handel')}%</p>
    <h3>Kup</h3><div class="wiersze">`;
  for (const it of DATA.przedmioty) {
    h += `<div class="wiersz"><div class="info"><b>${it.ikona || ''} ${esc(it.nazwa)}</b>
      <span class="small muted">(${fmtKg(it.waga || 0)})</span><br>
      <span class="small muted">${esc(it.opis)}</span></div>
      <div class="cena">${cenaKupna(it)} g<br>
      <button ${p.gamble < cenaKupna(it) ? 'disabled' : ''} onclick="kup('${it.id}')">Kup</button></div></div>`;
  }
  h += `</div><h3>Sprzedaj (test Handlu)</h3>
    <p class="small muted">Obciążenie: ${fmtKg(obciazenie())} / ${fmtKg(udzwig())}${przeciazony() ? ' — ⚠ przeciążenie!' : ''}.
    Założony sprzęt (broń, pancerz, plecak) sprzedasz dopiero po zdjęciu go na ekranie postaci.</p>
    <div class="wiersze">`;
  const unikalne = [...new Set(p.ekwipunek)];
  if (!unikalne.length) h += '<p class="muted">Plecak pusty.</p>';
  for (const id of unikalne) {
    const it = przedmiot(id); if (!it) continue;
    h += `<div class="wiersz"><div class="info"><b>${it.ikona || ''} ${esc(it.nazwa)}</b> ×${ilosc(id)}<br>
      <span class="small muted">${esc(it.opis)}</span></div>
      <button onclick="sprzedaj('${id}')">Sprzedaj 1</button></div>`;
  }
  h += `</div><button onclick="widok='gra';render()">← Wróć</button></div>`;
  return h;
}
/* ---------- wizualizacja wyposażenia i plecaka ---------- */
function sylwetkaHTML() {
  const p = G.postac;
  const bron = zalozonyPrzedmiot('bron'), pancerz = zalozonyPrzedmiot('pancerz');
  const plecak = zalozonyPrzedmiot('plecak'), glowa = zalozonyPrzedmiot('glowa');
  const akc = zalozonyPrzedmiot('akcesorium');
  const kolorTorsu = pancerz ? (pancerz.id === 'kombinezon' ? '#a8c256' : pancerz.pancerz >= 3 ? '#5b6e46' : '#77875a') : '#8a7a5c';
  return `<div class="sylwetka" role="img" aria-label="Sylwetka postaci z założonym wyposażeniem">
  <svg viewBox="0 0 200 300" xmlns="http://www.w3.org/2000/svg">
    ${plecak ? '<rect x="118" y="86" width="42" height="86" rx="14" fill="#8a6a2a" stroke="#b07d10" stroke-width="2"/><rect x="126" y="100" width="26" height="30" rx="6" fill="#6d5320"/>' : ''}
    <circle cx="100" cy="42" r="26" fill="#c9a37e"/>
    ${glowa ? '<rect x="78" y="34" width="44" height="30" rx="12" fill="#4c5a36" stroke="#6fae3f" stroke-width="2"/><circle cx="90" cy="44" r="6" fill="#2a2620"/><circle cx="110" cy="44" r="6" fill="#2a2620"/><rect x="92" y="54" width="16" height="12" rx="4" fill="#37452a"/>' : '<path d="M74 40 Q100 8 126 40 L126 30 Q100 12 74 30 Z" fill="#4a4234"/>'}
    <rect x="70" y="72" width="60" height="92" rx="16" fill="${kolorTorsu}" stroke="#655c4a" stroke-width="2"/>
    ${pancerz && pancerz.pancerz ? `<rect x="78" y="84" width="44" height="52" rx="8" fill="none" stroke="#f5c542" stroke-width="2" stroke-dasharray="5 4"/><text x="100" y="116" text-anchor="middle" font-size="17" fill="#fff7dd" font-weight="bold">🛡${pancerz.pancerz}</text>` : ''}
    <path d="M70 82 L38 150 L52 158 L72 116 Z" fill="#a8895f"/>
    <path d="M130 82 L164 138 L150 148 L128 116 Z" fill="#a8895f"/>
    <rect x="74" y="164" width="22" height="96" rx="9" fill="#5c5546"/>
    <rect x="104" y="164" width="22" height="96" rx="9" fill="#514a3c"/>
    <rect x="68" y="258" width="32" height="14" rx="5" fill="#3a3428"/>
    <rect x="100" y="258" width="32" height="14" rx="5" fill="#3a3428"/>
    ${bron ? `<text x="168" y="150" font-size="30">${bron.ikona || '🔫'}</text>` : ''}
    ${akc ? `<text x="8" y="168" font-size="24">${akc.ikona || '🔦'}</text>` : ''}
    ${plecak ? '<text x="128" y="196" font-size="22">🎒</text>' : ''}
  </svg>
  <p class="small muted sylwetka-podpis">${esc(p.imie)}${bron ? ' · ' + esc(bron.nazwa) : ' · pięści'}${pancerz ? ' · ' + esc(pancerz.nazwa) : ''}${plecak ? ' · plecak na plecach' : ' · bez plecaka'}</p>
  </div>`;
}
function slotHTML(slot) {
  const it = zalozonyPrzedmiot(slot.id);
  if (!it) return `<div class="slot pusty"><span class="slot-nazwa">${slot.ikona} ${slot.nazwa}</span>
    <span class="slot-przedmiot muted">${slot.pusty}</span>
    <span class="small muted">załóż z plecaka poniżej</span></div>`;
  const szczegol = slot.id === 'bron' ? `${it.bron.obrazenia} obrażeń · ${it.bron.um}`
    : slot.id === 'pancerz' ? (it.pancerz ? `pancerz ${it.pancerz}` : 'ochrona przed PN')
    : slot.id === 'plecak' ? `udźwig +${UDZWIG_PLECAKA} kg`
    : esc(it.opis);
  return `<div class="slot zalozony"><span class="slot-nazwa">${slot.ikona} ${slot.nazwa}</span>
    <span class="slot-przedmiot">${it.ikona || ''} ${esc(it.nazwa)}</span>
    <span class="small muted">${szczegol} · ${fmtKg(it.waga || 0)}</span>
    <button class="small" onclick="zdejmijPrzedmiot('${slot.id}')">Zdejmij</button></div>`;
}
function wyposazenieHTML() {
  normalizujEkwipunek();
  const lewe = SLOTY.filter(x => ['glowa', 'pancerz', 'akcesorium'].includes(x.id));
  const prawe = SLOTY.filter(x => ['bron', 'plecak'].includes(x.id));
  return `<div class="panel"><h3>🧍 Wyposażenie postaci</h3>
    ${komunikatEkwipunku ? `<p class="komunikat-ekw">${esc(komunikatEkwipunku)}</p>` : ''}
    <div class="wyposazenie">
      <div class="sloty">${lewe.map(slotHTML).join('')}</div>
      ${sylwetkaHTML()}
      <div class="sloty">${prawe.map(slotHTML).join('')}
        <div class="slot stat-slot"><span class="slot-nazwa">⚖ Obciążenie</span>
          <span class="slot-przedmiot">${fmtKg(obciazenie())} / ${fmtKg(udzwig())}</span>
          <span class="small muted">broń: ${esc(bronPostaci().nazwa)} (${bronPostaci().obrazenia}) · pancerz: ${pancerzPostaci()}</span></div>
      </div>
    </div></div>`;
}
function porownanieHTML(it) {
  // Porównanie z założonym sprzętem: ▲ lepsze, ▼ gorsze, = równe (nie samym kolorem).
  if (!it.slot || !['bron', 'pancerz'].includes(it.slot)) return '';
  const zal = zalozonyPrzedmiot(it.slot);
  if (!zal) return `<span class="porownanie lepsze">▲ slot pusty — załóż, by używać</span>`;
  if (it.slot === 'bron') {
    const sr = w => { const m = String(w).match(/(\d+)k(\d+)([+-]\d+)?/);
      return m ? (+m[1]) * ((+m[2] + 1) / 2) + (+(m[3] || 0)) : 0; };
    const roznica = sr(it.bron.obrazenia) - sr(zal.bron.obrazenia);
    const znak = roznica > 0.01 ? '▲' : roznica < -0.01 ? '▼' : '=';
    const klasa = roznica > 0.01 ? 'lepsze' : roznica < -0.01 ? 'gorsze' : 'rowne';
    return `<span class="porownanie ${klasa}">${znak} obrażenia ${esc(it.bron.obrazenia)} vs ${esc(zal.nazwa)} (${esc(zal.bron.obrazenia)})</span>`;
  }
  const roznica = (it.pancerz || 0) - (zal.pancerz || 0);
  const znak = roznica > 0 ? '▲' : roznica < 0 ? '▼' : '=';
  const klasa = roznica > 0 ? 'lepsze' : roznica < 0 ? 'gorsze' : 'rowne';
  return `<span class="porownanie ${klasa}">${znak} pancerz ${it.pancerz || 0} vs ${esc(zal.nazwa)} (${zal.pancerz || 0})</span>`;
}
function plecakHTML() {
  normalizujEkwipunek();
  const p = G.postac;
  const obc = obciazenie(), udz = udzwig();
  const proc = udz ? Math.min(100, obc / udz * 100) : 100;
  const klasa = obc > udz ? 'over' : proc >= 85 ? 'warn' : 'ok';
  let h = `<div class="panel"><h3>🎒 Plecak i ekwipunek</h3>
    <div class="obciazenie"><div class="obciazenie-pasek ${klasa}"><i style="width:${proc}%"></i></div>
    <p class="small ${obc > udz ? 'przeciazenie' : 'muted'}">Obciążenie: <b>${fmtKg(obc)} / ${fmtKg(udz)}</b>
    ${p.zalozone.plecak ? `(z plecakiem +${UDZWIG_PLECAKA} kg)` : '(bez plecaka — załóż plecak, by udźwig wzrósł o ' + UDZWIG_PLECAKA + ' kg)'}
    ${obc > udz ? ' — ⚠ PRZECIĄŻENIE: marsz wolniejszy o 2 km/h. Wyrzuć lub sprzedaj coś ciężkiego.' : ''}</p></div>`;
  const unikalne = [...new Set(p.ekwipunek)];
  if (!unikalne.length) return h + '<p class="muted">Plecak pusty — wszystko masz na sobie albo nic nie nosisz.</p></div>';
  h += '<div class="plecak-siatka">';
  for (const id of unikalne) {
    const it = przedmiot(id); if (!it) continue;
    const n = ilosc(id);
    const akcje = [];
    if (it.slot) akcje.push(`<button class="small primary" onclick="zalozPrzedmiot('${id}')">Załóż</button>`);
    else akcje.push(`<button class="small primary" onclick="uzyjPrzedmiotu('${id}')">Użyj</button>`);
    akcje.push(`<button class="small danger" onclick="wyrzucPrzedmiot('${id}')">Wyrzuć</button>`);
    h += `<div class="kafelek">
      <div class="kafelek-ikona">${it.ikona || '🎒'}${n > 1 ? `<span class="kafelek-ilosc">×${n}</span>` : ''}</div>
      <b>${esc(it.nazwa)}</b>
      <span class="small muted">${fmtKg((it.waga || 0) * n)}${n > 1 ? ` (${fmtKg(it.waga || 0)}/szt.)` : ''}${it.slot ? ' · slot: ' + esc((SLOTY.find(x => x.id === it.slot) || {}).nazwa || it.slot) : ''}</span>
      <span class="small muted kafelek-opis">${esc(it.opis)}</span>
      ${porownanieHTML(it)}
      <div class="kafelek-akcje">${akcje.join('')}</div>
    </div>`;
  }
  return h + '</div></div>';
}

function ekranPostaci() {
  const p = G.postac;
  let h = `<div class="panel"><h2>${esc(p.imie)}</h2>
    <p class="muted">${esc(p.profesja)} · pakiet ${esc(p.pakiet)} · pochodzenie: ${esc(DATA.pochodzenia.find(x => x.id === p.pochodzenie).nazwa)}</p>
    <p class="small muted">Bajer: ${esc(DATA.pakiety[p.pakiet].bajer)}</p>
    ${statystykiHTML()}
    <h3>Cechy</h3><div class="stats">${DATA.cechy.map(c =>
      `<div class="stat"><span>${c.kod} ${c.nazwa}</span><b>${p.cechy[c.kod]}</b></div>`).join('')}</div>
    <p class="small muted">Broń: ${esc(bronPostaci().nazwa)} (${bronPostaci().obrazenia}) · pancerz: ${pancerzPostaci()} ·
    amunicja: ${ilosc('amunicja')} · punkty rozwoju: ${p.punktyRozwoju}</p></div>`;
  const najlepsze = [...DATA.umiejetnosci].map(u => ({ nazwa: u.nazwa, v: umiejetnosc(u.nazwa) }))
    .sort((a, b) => b.v - a.v).slice(0, 5);
  h += `<div class="panel"><h3>Umiejętności SUZI</h3>
    <p class="small muted">Najlepsze: ${najlepsze.map(u => `${esc(u.nazwa)} <b>${u.v}%</b>`).join(' · ')}</p>
    ${p.punktyRozwoju > 0 ? '<p class="small">Masz punkty rozwoju — rozwiń listę i kliknij +1% przy umiejętności (koszt wg podręcznika 8.12).</p>' : ''}
    <details class="zwijane" ${p.punktyRozwoju > 0 ? 'open' : ''}><summary>Wszystkie umiejętności (${DATA.umiejetnosci.length})</summary>
    <table>${[...DATA.umiejetnosci].sort((a, b) => umiejetnosc(b.nazwa) - umiejetnosc(a.nazwa)).map(u => {
      const v = umiejetnosc(u.nazwa);
      const koszt = v <= 40 ? 1 : v <= 60 ? 2 : v <= 80 ? 3 : 5;
      return `<tr><td>${u.nazwa}${u.spec ? ' *' : ''} <span class="muted small">(${u.cecha})</span></td>
        <td><b>${v}%</b></td>
        <td>${p.punktyRozwoju >= koszt && v < 95 ? `<button class="small" onclick="rozwojUmiejetnosci('${u.nazwa}',${koszt})">+1% (${koszt} pkt)</button>` : ''}</td></tr>`;
    }).join('')}</table></details></div>`;
  h += wyposazenieHTML();
  h += plecakHTML();
  h += `<div class="panel">
    <h3>Zapis gry</h3>
    <p class="small muted">Postać zapisuje się automatycznie na serwerze po każdej akcji. Dodatkowo możesz pobrać kopię zapasową JSON.</p>
    <button onclick="zapiszDoBazy(true)">Zapisz na serwerze teraz</button>
    <button onclick="eksportujZapis()">Pobierz kopię JSON</button>
    <label class="btn">Wczytaj kopię JSON<input type="file" accept=".json,application/json" style="display:none"
      onchange="if(this.files[0])importujZapis(this.files[0])"></label>
    <p><button class="primary" onclick="widok='gra';render()">Wróć do gry</button></p></div>`;
  return h;
}
function rozwojUmiejetnosci(nazwa, koszt) {
  const p = G.postac;
  if (p.punktyRozwoju < koszt) return;
  p.punktyRozwoju -= koszt;
  p.bonusy[nazwa] = (p.bonusy[nazwa] || 0) + 1;
  log(`Rozwój: ${nazwa} teraz ${umiejetnosc(nazwa)}%.`, 'good');
  zapisz(); render();
}
function ekranWalki() {
  const p = G.postac; const s = walka.stwor; const bron = bronPostaci();
  let h = `<div class="panel wrog-karta"><h2>⚔️ Walka — runda ${walka.runda}</h2>
    ${(() => { const src = grafika('gen/bestia-' + slugPL(s.nazwa) + '.jpg') || (s.img ? ((window.RADIATION_IMG||{})[s.img]||s.img) : ''); return src ? `<img class="loc" src="${src}" alt="${esc(s.nazwa)}">` : ''; })()}
    <h3>${esc(s.nazwa)} <span class="muted small">(zagrożenie ${s.zagr}/10)</span></h3>
    <p>${esc(s.opis)}</p>
    <div class="wrog-pz">❤️ ${Math.max(0, s.pz)}/${s.pzMax} PŻ</div>
    <div class="bar hp duzy"><i style="width:${clamp(s.pz/s.pzMax*100,0,100)}%"></i></div>
    <p class="muted">🛡️ Pancerz wroga: ${s.pancerz} · 🎯 Atak wroga: ${s.atak}% ·
    Twoje PŻ: <b>${p.pz}/${p.pzMax}</b></p>
    <p class="muted">Twoja broń: <b>${esc(bron.nazwa)}</b> (${bron.obrazenia}${bron.modBud ? ' + mod. BUD' : ''}, ${bron.um} ${umiejetnosc(bron.um)}%) ·
    pancerz: ${pancerzPostaci()} · amunicja: ${ilosc('amunicja')}${walka.celowanie ? ' · <b>celujesz (+10%)</b>' : ''}</p>
    <div class="walka-akcje">
      <button class="primary" onclick="atakGracza()">⚔️ Atakuj</button>
      <button onclick="celuj()">🎯 Celuj (+10%)</button>
      <button onclick="uzyjWLeczeniuWalka()">✚ Użyj leczenia</button>
      <button onclick="ucieczka()">🏃 Uciekaj</button>
    </div>
    <p class="small muted">Ucieczka: test Kondycji.</p></div>`;
  return h;
}
function ekranKonca() {
  const p = G.postac; const st = G.statystyki;
  return hero('Koniec', esc(G.powodSmierci || 'Pustkowia okazały się silniejsze.'), 'img/09_miasto_po_zagladzie.jpg') +
  `<div class="panel"><h2>${esc(p.imie)} — nekrolog</h2>
    <p>${esc(p.profesja)}, pakiet ${esc(p.pakiet)}, poziom ${p.poziom}. Przeżył ${G.dzien} dni w Nowej Polsce.</p>
    <table>
      <tr><td>Zdobyte XP</td><td><b>${p.xp}</b></td></tr>
      <tr><td>Walki / zabite stwory</td><td><b>${st.walki} / ${st.zabici}</b></td></tr>
      <tr><td>Wykonane zlecenia</td><td><b>${st.questy}</b></td></tr>
      <tr><td>Podróże / szabry</td><td><b>${st.podroze} / ${st.szabry}</b></td></tr>
      <tr><td>Gamble przy zwłokach</td><td><b>${p.gamble}</b></td></tr>
    </table>
    <p class="muted">Śmierć w Radiation jest nieodwołalna. Usuń postać z listy albo utwórz nową (max 3 na konto).</p>
    <button class="primary" onclick="widok='postacie';render()">Moje postacie</button>
    <button onclick="eksportujZapis()">Pobierz zapis JSON</button></div>`;
}

/* ---------- panel administratora / Mistrza Gry ---------- */
// Wymaga supabase/admin.sql. Bez niego rpc zwraca błąd i panel się nie pokazuje,
// a gra działa normalnie dla wszystkich graczy.
async function sprawdzAdmina() {
  czyAdmin = false;
  if (!sb || !uzytkownik) return false;
  try {
    const { data, error } = await sb.rpc('is_admin');
    czyAdmin = !error && data === true;
  } catch (e) { czyAdmin = false; }
  return czyAdmin;
}
async function pobierzOgloszenie() {
  najnowszeOgloszenie = null;
  if (!sb || !uzytkownik) return null;
  try {
    const { data, error } = await sb.from('announcements')
      .select('id,title,body,created_at')
      .order('created_at', { ascending: false })
      .limit(1);
    if (!error && data && data.length) najnowszeOgloszenie = data[0];
  } catch (e) { najnowszeOgloszenie = null; }
  return najnowszeOgloszenie;
}
function ogloszenieHTML() {
  if (!najnowszeOgloszenie) return '';
  const o = najnowszeOgloszenie;
  return `<div class="panel ogloszenie"><h3>📣 ${esc(o.title)}</h3>
    <p>${esc(o.body)}</p>
    <p class="small muted">Ogłoszenie Mistrza Gry · ${esc(new Date(o.created_at).toLocaleString('pl-PL'))}</p></div>`;
}
async function otworzPanelMG() {
  if (!czyAdmin) return;
  widok = 'panel-mg';
  panelMG.ladowanie = true; panelMG.komunikat = '';
  render();
  await pobierzDanePanelu();
  panelMG.ladowanie = false;
  render();
}
async function pobierzDanePanelu() {
  const [gracze, postacie, ogloszenia] = await Promise.all([
    sb.rpc('admin_list_players'),
    sb.from('characters').select('id,user_id,name,data,created_at,updated_at')
      .order('created_at', { ascending: true }),
    sb.from('announcements').select('id,title,body,created_at')
      .order('created_at', { ascending: false })
  ]);
  const bledy = [gracze.error, postacie.error, ogloszenia.error].filter(Boolean);
  panelMG.gracze = gracze.data || [];
  panelMG.postacie = postacie.data || [];
  panelMG.ogloszenia = ogloszenia.data || [];
  if (bledy.length) {
    panelMG.komunikat = 'Błąd pobierania danych panelu: ' + bledy.map(e => e.message).join('; ') +
      ' — czy admin.sql został uruchomiony w Supabase?';
  }
  if (panelMG.ogloszenia.length) najnowszeOgloszenie = panelMG.ogloszenia[0];
}
function emailWlasciciela(userId) {
  const g = panelMG.gracze.find(x => x.user_id === userId);
  return g ? g.email : '(nieznany gracz)';
}
function mgDziennik(data, tekst) {
  if (!Array.isArray(data.dziennik)) data.dziennik = [];
  data.dziennik.unshift({ dzien: data.dzien || 1, tekst: 'Mistrz Gry: ' + tekst, klasa: 'gold' });
  data.dziennik = data.dziennik.slice(0, 120);
}
async function mgZapiszPostac(wiersz, opis) {
  const { error } = await sb.from('characters')
    .update({ name: wiersz.data.postac.imie, data: wiersz.data, updated_at: new Date().toISOString() })
    .eq('id', wiersz.id);
  if (error) {
    panelMG.komunikat = 'Nie udało się zapisać: ' + error.message;
    render(); return false;
  }
  if (aktywnaPostacId === wiersz.id) G = wiersz.data; // MG edytuje własną aktywną postać
  await pobierzPostacie();
  await pobierzDanePanelu();
  panelMG.komunikat = opis;
  render();
  return true;
}
function mgWiersz(id) { return panelMG.postacie.find(p => p.id === id); }
function mgLiczba(idPola) {
  const el = document.getElementById(idPola);
  const v = el ? parseInt(el.value, 10) : NaN;
  return Number.isFinite(v) ? v : NaN;
}
async function mgGamble(id, znak) {
  const w = mgWiersz(id); if (!w) return;
  const kwota = mgLiczba('mg-gamble-' + id);
  if (!kwota || kwota <= 0) { alert('Podaj dodatnią liczbę gambli.'); return; }
  const delta = znak * kwota;
  if (!confirm(`${delta > 0 ? 'Dodać' : 'Odjąć'} ${kwota} gambli postaci „${w.name}”?`)) return;
  w.data.postac.gamble = Math.max(0, (w.data.postac.gamble || 0) + delta);
  mgDziennik(w.data, `${delta > 0 ? '+' : ''}${delta} gambli (teraz ${w.data.postac.gamble}).`);
  await mgZapiszPostac(w, `Postać „${w.name}”: gamble teraz ${w.data.postac.gamble}.`);
}
async function mgXP(id) {
  const w = mgWiersz(id); if (!w) return;
  const ile = mgLiczba('mg-xp-' + id);
  if (!ile || ile <= 0) { alert('Podaj dodatnią liczbę XP.'); return; }
  if (!confirm(`Dodać ${ile} XP postaci „${w.name}”?`)) return;
  const p = w.data.postac;
  p.xp = (p.xp || 0) + ile;
  let poziom = 1;
  DATA.poziomyXP.forEach((prog, i) => { if (p.xp >= prog) poziom = i + 1; });
  if (p.xp >= 3300) poziom = 10 + Math.floor((p.xp - 3300) / 1200);
  while ((p.poziom || 1) < poziom) {
    p.poziom = (p.poziom || 1) + 1;
    p.pzMax += 1; p.pz = Math.min(p.pzMax, p.pz + 1);
    p.punktyRozwoju = (p.punktyRozwoju || 0) + 10;
  }
  mgDziennik(w.data, `+${ile} XP (razem ${p.xp} XP, poziom ${p.poziom}).`);
  await mgZapiszPostac(w, `Postać „${w.name}”: +${ile} XP, razem ${p.xp} XP, poziom ${p.poziom}.`);
}
async function mgUlecz(id) {
  const w = mgWiersz(id); if (!w) return;
  const p = w.data.postac;
  const wskrzeszenie = p.pz <= 0 ? ' Postać jest martwa — uleczenie ją wskrzesi.' : '';
  if (!confirm(`Uleczyć postać „${w.name}” do pełna (${p.pzMax} PŻ)?${wskrzeszenie}`)) return;
  p.pz = p.pzMax;
  delete w.data.powodSmierci;
  mgDziennik(w.data, `pełne uleczenie (${p.pzMax} PŻ).`);
  await mgZapiszPostac(w, `Postać „${w.name}” uleczona do ${p.pzMax} PŻ.`);
}
async function mgPrzenies(id) {
  const w = mgWiersz(id); if (!w) return;
  const el = document.getElementById('mg-miasto-' + id);
  const cel = el ? lokacja(el.value) : null;
  if (!cel) { alert('Wybierz miasto docelowe.'); return; }
  if (!confirm(`Przenieść postać „${w.name}” do: ${cel.nazwa}?`)) return;
  w.data.lokacja = cel.id;
  mgDziennik(w.data, `przeniesienie do: ${cel.nazwa}.`);
  await mgZapiszPostac(w, `Postać „${w.name}” przeniesiona do: ${cel.nazwa}.`);
}
async function mgUsunPostac(id) {
  const w = mgWiersz(id); if (!w) return;
  if (!confirm(`Na pewno usunąć postać „${w.name}” gracza ${emailWlasciciela(w.user_id)}? Tej operacji nie da się cofnąć.`)) return;
  const { error } = await sb.from('characters').delete().eq('id', id);
  if (error) { panelMG.komunikat = 'Nie udało się usunąć postaci: ' + error.message; render(); return; }
  if (aktywnaPostacId === id) { aktywnaPostacId = null; G = null; }
  if (panelMG.wybrana === id) panelMG.wybrana = null;
  await pobierzPostacie();
  await pobierzDanePanelu();
  panelMG.komunikat = `Postać „${w.name}” usunięta.`;
  render();
}
async function mgDodajOgloszenie() {
  const tytul = document.getElementById('mg-ogl-tytul').value.trim();
  const tresc = document.getElementById('mg-ogl-tresc').value.trim();
  if (!tytul || !tresc) { alert('Podaj tytuł i treść ogłoszenia.'); return; }
  if (!confirm(`Opublikować ogłoszenie „${tytul}” dla wszystkich graczy?`)) return;
  const { error } = await sb.from('announcements')
    .insert({ title: tytul, body: tresc, created_by: uzytkownik.id });
  if (error) { panelMG.komunikat = 'Nie udało się dodać ogłoszenia: ' + error.message; render(); return; }
  await pobierzDanePanelu();
  panelMG.komunikat = 'Ogłoszenie opublikowane — gracze zobaczą je na ekranie postaci i w grze.';
  render();
}
async function mgUsunOgloszenie(id) {
  const o = panelMG.ogloszenia.find(x => x.id === id);
  if (!confirm(`Usunąć ogłoszenie „${o ? o.title : ''}”?`)) return;
  const { error } = await sb.from('announcements').delete().eq('id', id);
  if (error) { panelMG.komunikat = 'Nie udało się usunąć ogłoszenia: ' + error.message; render(); return; }
  await pobierzDanePanelu();
  if (!panelMG.ogloszenia.length) najnowszeOgloszenie = null;
  panelMG.komunikat = 'Ogłoszenie usunięte.';
  render();
}
function ekranPaneluMG() {
  if (!czyAdmin) return '<div class="panel"><h2>Panel Mistrza Gry</h2><p>Brak uprawnień administratora.</p></div>';
  let h = `<div class="panel"><h2>☢ Panel Mistrza Gry</h2>
    <p class="muted">Gracze: ${panelMG.gracze.length} · postacie: ${panelMG.postacie.length} · ogłoszenia: ${panelMG.ogloszenia.length}</p>
    ${panelMG.komunikat ? `<p class="gold">${esc(panelMG.komunikat)}</p>` : ''}
    ${panelMG.ladowanie ? '<p class="muted">Ładowanie danych…</p>' : ''}
    <button onclick="otworzPanelMG()">Odśwież dane</button>
    <button onclick="widok='postacie';render()">Moje postacie</button></div>`;

  h += '<div class="panel"><h3>Gracze</h3>';
  if (!panelMG.gracze.length) h += '<p class="muted">Brak danych o graczach.</p>';
  else {
    h += '<table><tr><th>Email</th><th>Rejestracja</th><th>Postacie</th></tr>' +
      panelMG.gracze.map(g => `<tr><td>${esc(g.email)}</td>
        <td>${esc(new Date(g.created_at).toLocaleDateString('pl-PL'))}</td>
        <td>${g.liczba_postaci}/3</td></tr>`).join('') + '</table>';
  }
  h += '</div>';

  h += '<div class="panel"><h3>Wszystkie postacie</h3>';
  if (!panelMG.postacie.length) h += '<p class="muted">Żaden gracz nie ma jeszcze postaci.</p>';
  for (const w of panelMG.postacie) {
    const d = w.data || {}; const p = d.postac || {};
    const miasto = d.lokacja && lokacja(d.lokacja) ? lokacja(d.lokacja).nazwa : (d.lokacja || '?');
    h += `<div class="mg-postac"><h3>${esc(w.name)} ${p.pz <= 0 ? '☠' : ''}
      <span class="small muted">(${esc(emailWlasciciela(w.user_id))})</span></h3>
      <p class="muted">${esc(p.profesja || '')} · pakiet ${esc(p.pakiet || '')} · poziom ${p.poziom || 1} (${p.xp || 0} XP) ·
      ${esc(miasto)} · dzień ${d.dzien || 1} · PŻ ${p.pz}/${p.pzMax} · ${p.gamble || 0} gambli · ${p.pn || 0} PN</p>
      <div class="mg-akcje">
        <span><input id="mg-gamble-${w.id}" type="number" min="1" value="50" aria-label="Liczba gambli">
          <button class="small" onclick="mgGamble('${w.id}',1)">+ gamble</button>
          <button class="small" onclick="mgGamble('${w.id}',-1)">− gamble</button></span>
        <span><input id="mg-xp-${w.id}" type="number" min="1" value="50" aria-label="Liczba XP">
          <button class="small" onclick="mgXP('${w.id}')">+ XP</button></span>
        <button class="small" onclick="mgUlecz('${w.id}')">✚ Ulecz do pełna</button>
        <span><select id="mg-miasto-${w.id}" aria-label="Miasto docelowe">
          ${DATA.lokacje.map(l => `<option value="${l.id}" ${d.lokacja === l.id ? 'selected' : ''}>${esc(l.nazwa)}</option>`).join('')}
          </select>
          <button class="small" onclick="mgPrzenies('${w.id}')">Przenieś</button></span>
        <button class="small" onclick="panelMG.wybrana = panelMG.wybrana === '${w.id}' ? null : '${w.id}'; render()">
          ${panelMG.wybrana === w.id ? 'Ukryj kartę' : 'Podgląd karty'}</button>
        <button class="small danger" onclick="mgUsunPostac('${w.id}')">Usuń postać</button>
      </div>`;
    if (panelMG.wybrana === w.id) {
      h += `<div class="mg-karta">
        <p><b>Cechy:</b> ${DATA.cechy.map(c => `${c.kod} ${(p.cechy || {})[c.kod] ?? '?'}`).join(' · ')}</p>
        <p><b>Energia:</b> ${p.pe}/${p.peMax} PE · <b>Punkty Szczęścia:</b> ${p.psz} ·
           <b>Punkty rozwoju:</b> ${p.punktyRozwoju || 0}${p.choroba ? ' · <b>Choroba:</b> ' + esc(p.choroba) : ''}
           ${p.mutacje && p.mutacje.length ? ' · <b>Mutacje:</b> ' + p.mutacje.map(esc).join(', ') : ''}</p>
        <p><b>Założone:</b> ${p.zalozone ? Object.values(p.zalozone).filter(Boolean).map(id => { const it = przedmiot(id); return esc(it ? it.nazwa : id); }).join(', ') || 'nic' : 'stary zapis (brak slotów)'}</p>
        <p><b>Ekwipunek:</b> ${[...new Set(p.ekwipunek || [])]
          .map(id => { const it = przedmiot(id); const n = (p.ekwipunek || []).filter(x => x === id).length;
            return esc(it ? it.nazwa : id) + (n > 1 ? ' ×' + n : ''); }).join(', ') || 'pusto'}</p>
        <p><b>Aktywne zlecenia:</b> ${(d.questy || []).length}</p>
        <details><summary>Pełny zapis postaci (JSON)</summary>
        <pre class="json">${esc(JSON.stringify(d, null, 2))}</pre></details></div>`;
    }
    h += '</div>';
  }
  h += '</div>';

  h += `<div class="panel"><h3>Ogłoszenia dla graczy</h3>
    <label>Tytuł<input id="mg-ogl-tytul" placeholder="np. Nowa kampania w Warszawie"></label>
    <label>Treść<textarea id="mg-ogl-tresc" rows="3" placeholder="Treść ogłoszenia widoczna dla wszystkich graczy"></textarea></label>
    <button class="primary" onclick="mgDodajOgloszenie()">Opublikuj ogłoszenie</button>`;
  for (const o of panelMG.ogloszenia) {
    h += `<div class="quest"><p><b>${esc(o.title)}</b><br>${esc(o.body)}<br>
      <span class="small muted">${esc(new Date(o.created_at).toLocaleString('pl-PL'))}</span></p>
      <button class="small danger" onclick="mgUsunOgloszenie('${o.id}')">Usuń ogłoszenie</button></div>`;
  }
  h += '</div>';
  return h;
}

/* ---------- Karczma: gracze piszą jako swoje postacie ---------- */
function karczmaNiedostepnaBlad(error) {
  // Brak tabeli (karczma.sql nieuruchomiony) nie może psuć reszty gry.
  const msg = String((error && error.message) || '');
  return (error && (error.code === 'PGRST205' || error.code === '42P01')) ||
    /tavern_messages|schema cache|does not exist|relation .* does not exist/i.test(msg);
}
function uruchomPollingKarczmy() {
  if (karczmaTimer) return;
  karczmaTimer = setInterval(() => {
    if (widok === 'karczma') pobierzKarczme(true);
    else zatrzymajPollingKarczmy();
  }, 5000);
}
function zatrzymajPollingKarczmy() {
  if (karczmaTimer) { clearInterval(karczmaTimer); karczmaTimer = null; }
}
function przewinKarczme() {
  const el = document.getElementById('karczma-lista');
  if (el) el.scrollTop = el.scrollHeight;
}
async function otworzKarczme() {
  widok = 'karczma';
  karczma.komunikat = '';
  render();
  await pobierzKarczme(false);
}
async function pobierzKarczme(cicho) {
  if (!sb || !uzytkownik) return;
  if (!cicho) { karczma.ladowanie = true; odswiezListeKarczmy(); }
  const { data, error } = await sb.from('tavern_messages')
    .select('id,user_id,character_id,character_name,body,created_at,xp_awarded')
    .order('created_at', { ascending: false })
    .limit(100);
  karczma.ladowanie = false;
  if (error) {
    if (karczmaNiedostepnaBlad(error)) {
      karczma.niedostepna = true;
      karczma.wiadomosci = [];
    } else if (!cicho) {
      karczma.komunikat = 'Nie udało się pobrać wiadomości karczmy: ' + error.message;
    }
  } else {
    karczma.niedostepna = false;
    karczma.wiadomosci = (data || []).slice().reverse(); // najstarsze u góry
  }
  if (widok === 'karczma') {
    // Przy pollingu podmieniamy tylko listę, żeby nie kasować pisanego tekstu.
    const lista = document.getElementById('karczma-lista');
    if (cicho && lista && !karczma.niedostepna) {
      const przyDole = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 80;
      lista.innerHTML = wiadomosciKarczmyHTML();
      if (przyDole) przewinKarczme();
    } else {
      render();
    }
  }
}
function odswiezListeKarczmy() {
  const lista = document.getElementById('karczma-lista');
  if (lista) lista.innerHTML = wiadomosciKarczmyHTML();
  const kom = document.getElementById('karczma-komunikat');
  if (kom) kom.textContent = karczma.komunikat || '';
}
function wiadomosciKarczmyHTML() {
  if (karczma.ladowanie && !karczma.wiadomosci.length) {
    return '<p class="muted">Karczmarz wyciera kufle… ładowanie wiadomości.</p>';
  }
  if (!karczma.wiadomosci.length) {
    return '<p class="muted">Cisza przy stołach. Bądź pierwszą postacią, która coś powie.</p>';
  }
  return karczma.wiadomosci.map(w => {
    const wlasna = uzytkownik && w.user_id === uzytkownik.id;
    const czas = new Date(w.created_at).toLocaleString('pl-PL',
      { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const inicjal = esc((w.character_name || '?').trim().charAt(0).toUpperCase());
    let h = `<div class="karczma-wiadomosc${wlasna ? ' wlasna' : ''}">
      <div class="karczma-avatar" aria-hidden="true">${inicjal}</div>
      <div class="karczma-dymek">
      <p class="karczma-naglowek"><b>${esc(w.character_name)}</b>
      <span class="karczma-czas">${esc(czas)}</span>
      ${w.xp_awarded > 0 ? `<span class="tag karczma-xp">+${w.xp_awarded} XP</span>` : ''}</p>
      <div class="karczma-tresc">${KarczmaFormat.formatujKarczme(w.body)}</div>`;
    if (czyAdmin) {
      const rozwinieta = karczmaRozwinietaId === w.id;
      h += `<div class="karczma-mg-wiersz">
        <button type="button" class="karczma-plus${rozwinieta ? ' otwarty' : ''}"
          aria-expanded="${rozwinieta}" aria-label="${rozwinieta ? 'Zwiń' : 'Rozwiń'} opcje Mistrza Gry dla wiadomości postaci ${esc(w.character_name)}"
          title="Opcje Mistrza Gry" onclick="karczmaPrzelaczOpcjeMG('${w.id}')">${rozwinieta ? '−' : '+'}</button>
      </div>`;
      if (rozwinieta) {
        h += `<div class="karczma-akcje-mg">
          <span class="small muted">Nagroda MG:</span>
          <button class="small" onclick="karczmaNagrodzXP('${w.id}',5)">+5 XP</button>
          <button class="small" onclick="karczmaNagrodzXP('${w.id}',10)">+10 XP</button>
          <button class="small" onclick="karczmaNagrodzXP('${w.id}',25)">+25 XP</button>
          <span><input id="karczma-xp-${w.id}" type="number" min="1" max="500" placeholder="inna kwota"
            aria-label="Własna kwota XP" value="${esc(karczmaKwotaXP)}"
            oninput="karczmaKwotaXP=this.value">
          <button class="small" onclick="karczmaNagrodzXP('${w.id}',0)">Przyznaj XP</button></span>
          <button class="small danger" onclick="karczmaUsunWiadomosc('${w.id}')">Usuń (moderacja)</button>
        </div>`;
      }
    } else if (wlasna) {
      h += `<div class="karczma-akcje-mg">
        <button class="small danger" onclick="karczmaUsunWiadomosc('${w.id}')" aria-label="Usuń swoją wiadomość">🗑 Usuń</button>
      </div>`;
    }
    return h + '</div></div>';
  }).join('');
}
function karczmaPrzelaczOpcjeMG(id) {
  karczmaRozwinietaId = karczmaRozwinietaId === id ? null : id;
  karczmaKwotaXP = '';
  odswiezListeKarczmy();
}
function ekranKarczmy() {
  let h = `<div class="karczma-naglowek-strony"><span class="karczma-ikona">🍺</span>
    <div><h2>Karczma „Pod Promiennym Kuflem”</h2>
    <p class="muted small">Postacie graczy piją, plotkują i opowiadają o pustkowiach. MG nagradza dobre akcje XP.</p></div></div>`;
  if (!uzytkownik) {
    return h + '<div class="panel"><p>Zaloguj się, aby wejść do karczmy.</p></div>';
  }
  if (karczma.niedostepna) {
    return h + `<div class="panel"><h2>Karczma nie jest jeszcze otwarta</h2>
      <p>Karczmarz jeszcze nie odryglował drzwi — właściciel gry musi uruchomić
      plik <span class="kbd">supabase/karczma.sql</span> w SQL Editorze Supabase.
      Reszta gry działa normalnie.</p>
      <button onclick="widok='gra';render()">Wróć do gry</button></div>`;
  }
  const maPostac = !!(G && G.postac && aktywnaPostacId);
  const zywa = maPostac && G.postac.pz > 0;
  if (!maPostac && !czyAdmin) {
    return h + `<div class="panel"><h2>Wybierz postać</h2>
      <p>W karczmie pisze się jako postać. Wybierz najpierw postać z listy,
      a potem wróć tu przyciskiem Karczma.</p>
      <button class="primary" onclick="widok='postacie';render()">Moje postacie</button></div>`;
  }
  h += `<div class="panel karczma-panel">
    <p class="karczma-jako">Piszesz jako <b>${maPostac ? esc(G.postac.imie) : 'Mistrz Gry'}</b> — mów jako postać, nie jako gracz.</p>
    <p id="karczma-komunikat" class="gold">${esc(karczma.komunikat || '')}</p>
    <details class="karczma-legenda">
      <summary>❓ Jak pisać w karczmie</summary>
      <ul>
        <li><code>*siada przy ladzie*</code> <span class="karczma-akcja">akcja postaci</span></li>
        <li>zwykły tekst = <b>wypowiedź</b></li>
        <li><code>**Uwaga!**</code> <b>pogrubienie / okrzyk</b></li>
        <li><code>_ciekawe..._</code> <span class="karczma-mysl">myśl postaci</span></li>
        <li><code>((wracam za 10 min))</code> <span class="karczma-ooc">uwaga gracza (OOC)</span></li>
        <li><code>~~tekst~~</code> <s>przekreślenie</s></li>
        <li><code>&gt; cudze słowa</code> cytat</li>
      </ul>
    </details>
    <div id="karczma-lista" class="karczma-lista">${wiadomosciKarczmyHTML()}</div>`;
  if (zywa) {
    h += `<div class="karczma-kompozytor"><label>Twoja postać mówi / robi:</label>
      <div class="karczma-format-pasek" role="toolbar" aria-label="Formatowanie wiadomości">
        <button type="button" onclick="karczmaWstawFormat('*','*')" title="Akcja postaci">*Akcja*</button>
        <button type="button" onclick="karczmaWstawFormat('**','**')" title="Pogrubienie"><b>Pogrubienie</b></button>
        <button type="button" onclick="karczmaWstawFormat('_','_')" title="Myśl postaci"><i>Myśl</i></button>
        <button type="button" onclick="karczmaWstawFormat('((', '))')" title="Uwaga gracza poza postacią">((OOC))</button>
        <button type="button" onclick="karczmaWstawFormat('~~','~~')" title="Przekreślenie"><s>Przekreślenie</s></button>
      </div>
      <textarea id="karczma-tresc" rows="3" maxlength="1000" aria-label="Treść wiadomości w karczmie"
        placeholder="np. *stawia kufel na stole* Słyszeliście, co szwenda się pod Warszawą?"
        onkeydown="karczmaEnter(event)" oninput="karczmaLicznik()"></textarea>
      <div id="karczma-podglad" class="karczma-podglad" hidden>
        <span class="small muted">Podgląd:</span>
        <div class="karczma-tresc" id="karczma-podglad-tresc"></div>
      </div>
      <p class="small muted"><span id="karczma-licznik">0</span>/1000 znaków · Enter wysyła, Shift+Enter nowa linia</p>
      <button class="primary karczma-wyslij" onclick="karczmaWyslij()">🍺 Powiedz w karczmie</button></div>`;
  } else if (maPostac && !zywa) {
    h += '<p class="muted">Martwa postać nie może już mówić w karczmie. ☠</p>';
  } else {
    h += '<p class="muted">Jako Mistrz Gry możesz nagradzać XP i moderować. Aby pisać, wybierz swoją postać.</p>';
  }
  h += `</div>`;
  return h;
}
function karczmaLicznik() {
  const el = document.getElementById('karczma-tresc');
  const licznik = document.getElementById('karczma-licznik');
  if (el && licznik) licznik.textContent = el.value.length;
  const podglad = document.getElementById('karczma-podglad');
  const tresc = document.getElementById('karczma-podglad-tresc');
  if (podglad && tresc) {
    const ma = !!(el && el.value.trim());
    podglad.hidden = !ma;
    if (ma) tresc.innerHTML = KarczmaFormat.formatujKarczme(el.value.trim());
  }
}
function karczmaWstawFormat(otw, zam) {
  const el = document.getElementById('karczma-tresc');
  if (!el) return;
  const start = el.selectionStart == null ? el.value.length : el.selectionStart;
  const koniec = el.selectionEnd == null ? start : el.selectionEnd;
  const zaznaczenie = el.value.slice(start, koniec);
  el.value = el.value.slice(0, start) + otw + zaznaczenie + zam + el.value.slice(koniec);
  el.focus();
  const kursor = start + otw.length + zaznaczenie.length;
  el.setSelectionRange(zaznaczenie ? kursor + zam.length : kursor,
    zaznaczenie ? kursor + zam.length : kursor);
  karczmaLicznik();
}
function karczmaEnter(event) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    karczmaWyslij();
  }
}
async function karczmaWyslij() {
  const el = document.getElementById('karczma-tresc');
  const tresc = el ? el.value.trim() : '';
  if (!tresc) return;
  if (!G || !G.postac || !aktywnaPostacId) {
    karczma.komunikat = 'Wybierz najpierw postać — w karczmie pisze się jako postać.';
    odswiezListeKarczmy(); return;
  }
  if (tresc.length > 1000) { alert('Wiadomość może mieć maks. 1000 znaków.'); return; }
  const { error } = await sb.from('tavern_messages').insert({
    user_id: uzytkownik.id,
    character_id: aktywnaPostacId,
    character_name: G.postac.imie,
    body: tresc
  });
  if (error) {
    if (karczmaNiedostepnaBlad(error)) { karczma.niedostepna = true; render(); return; }
    karczma.komunikat = 'Nie udało się wysłać: ' + error.message;
    odswiezListeKarczmy(); return;
  }
  if (el) el.value = '';
  karczmaLicznik();
  karczma.komunikat = '';
  await pobierzKarczme(true);
  przewinKarczme();
}
async function karczmaNagrodzXP(id, kwota) {
  if (!czyAdmin) return;
  let ile = kwota;
  if (!ile) {
    const el = document.getElementById('karczma-xp-' + id);
    ile = el ? parseInt(el.value, 10) : NaN;
  }
  if (!Number.isFinite(ile) || ile < 1 || ile > 500) {
    alert('Podaj kwotę XP od 1 do 500.'); return;
  }
  const w = karczma.wiadomosci.find(x => x.id === id);
  if (!confirm(`Przyznać +${ile} XP postaci „${w ? w.character_name : '?'}” za tę akcję w karczmie?`)) return;
  const { data, error } = await sb.rpc('award_tavern_xp', { message_id: id, amount: ile });
  if (error) {
    karczma.komunikat = 'Nie udało się przyznać XP: ' + error.message;
    odswiezListeKarczmy(); return;
  }
  const wynik = Array.isArray(data) ? data[0] : data;
  karczma.komunikat = `+${ile} XP dla postaci „${wynik && wynik.character_name ? wynik.character_name : (w ? w.character_name : '')}”` +
    (wynik && wynik.xp !== undefined ? ` — razem ${wynik.xp} XP, poziom ${wynik.poziom}${wynik.poziom_wzrost ? ' (awans!)' : ''}.` : '.');
  // MG nagrodził własną aktywną postać — zsynchronizuj stan gry z bazą.
  if (w && aktywnaPostacId && w.character_id === aktywnaPostacId) {
    const { data: wiersz } = await sb.from('characters')
      .select('id,name,data,created_at,updated_at').eq('id', aktywnaPostacId).single();
    if (wiersz && wiersz.data && wiersz.data.postac) G = wiersz.data;
    await pobierzPostacie();
  }
  await pobierzKarczme(true);
  odswiezListeKarczmy();
}
async function karczmaUsunWiadomosc(id) {
  const w = karczma.wiadomosci.find(x => x.id === id);
  if (!confirm(`Usunąć wiadomość postaci „${w ? w.character_name : '?'}” z karczmy?`)) return;
  const { error } = await sb.from('tavern_messages').delete().eq('id', id);
  if (error) {
    karczma.komunikat = 'Nie udało się usunąć wiadomości: ' + error.message;
    odswiezListeKarczmy(); return;
  }
  karczma.komunikat = 'Wiadomość usunięta.';
  await pobierzKarczme(true);
  odswiezListeKarczmy();
}

/* ---------- start ---------- */
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js?v=17').then(r=>r.update()).catch(()=>{}).catch(() => {});
}
inicjujSupabase();
