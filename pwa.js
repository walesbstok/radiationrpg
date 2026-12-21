/* Radiation — okienko instalacji PWA.
   Sprawdzane po zalogowaniu, raz na sesję logowania. „Później” odkłada
   pokazanie o 24 h; zaznaczone „Nie pokazuj więcej” wyłącza je na stałe
   (localStorage), nawet bez instalacji. */
'use strict';
(function () {
  var KLUCZ_NIE = 'radiation-pwa-nie-pokazuj';
  var KLUCZ_OSTATNIE = 'radiation-pwa-ostatnie-pokazanie';
  var KLUCZ_SESJA = 'radiation-pwa-sprawdzono-sesja';
  var DOBA = 24 * 60 * 60 * 1000;
  var zdarzeniePrompt = null;
  var oczekujeNaPrompt = false;
  var pokazane = false;

  /* Czysta decyzja — testowana w Node (tests/pwa.test.mjs). */
  function decyzja(o) {
    if (o.zainstalowana) return { pokaz: false, tryb: null, powod: 'zainstalowana' };
    if (o.niePokazuj) return { pokaz: false, tryb: null, powod: 'nie-pokazuj' };
    if (o.ostatniePokazanie && o.teraz - o.ostatniePokazanie < DOBA) {
      return { pokaz: false, tryb: null, powod: 'pozniej' };
    }
    if (o.maPrompt) return { pokaz: true, tryb: 'prompt', powod: null };
    if (o.ios) return { pokaz: true, tryb: 'ios', powod: null };
    return { pokaz: false, tryb: null, powod: 'brak-promptu' };
  }

  function czyZainstalowana() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;
  }
  function czyIOS() {
    var ua = navigator.userAgent || '';
    return /iPhone|iPad|iPod/.test(ua) ||
      (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  }
  function czytaj(klucz) { try { return localStorage.getItem(klucz); } catch (e) { return null; } }
  function zapisz(klucz, wartosc) { try { localStorage.setItem(klucz, wartosc); } catch (e) {} }

  function zamknij(niePokazuj) {
    if (niePokazuj) zapisz(KLUCZ_NIE, '1');
    var el = document.getElementById('pwa-okienko');
    if (el) el.remove();
  }

  function pokaz(tryb) {
    if (pokazane || document.getElementById('pwa-okienko')) return;
    pokazane = true;
    zapisz(KLUCZ_OSTATNIE, String(Date.now()));
    var tlo = document.createElement('div');
    tlo.id = 'pwa-okienko';
    tlo.className = 'pwa-tlo';
    tlo.innerHTML =
      '<div class="pwa-karta" role="dialog" aria-modal="false" aria-label="Instalacja aplikacji Radiation">' +
      '<button class="pwa-x" aria-label="Zamknij">✕</button>' +
      '<div class="pwa-ikona">☢</div>' +
      '<h2>Zainstaluj Radiation</h2>' +
      (tryb === 'ios'
        ? '<p>Dodaj grę do ekranu głównego: stuknij <b>Udostępnij</b> ' +
          '<span aria-hidden="true">⎋</span>, a potem <b>„Dodaj do ekranu głównego”</b>. ' +
          'Gra otworzy się jak zwykła aplikacja, na pełnym ekranie.</p>'
        : '<p>Dodaj grę do ekranu głównego — otworzy się jak zwykła aplikacja, ' +
          'na pełnym ekranie i szybciej niż w przeglądarce.</p>') +
      '<label class="pwa-check"><input type="checkbox" id="pwa-nie-pokazuj"> Nie pokazuj więcej</label>' +
      '<div class="pwa-akcje">' +
      (tryb === 'prompt' ? '<button class="primary" id="pwa-instaluj">Zainstaluj</button>' : '') +
      '<button id="pwa-pozniej">' + (tryb === 'ios' ? 'Rozumiem' : 'Później') + '</button>' +
      '</div></div>';
    document.body.appendChild(tlo);
    var niePokazuj = function () {
      var c = document.getElementById('pwa-nie-pokazuj');
      return !!(c && c.checked);
    };
    tlo.querySelector('.pwa-x').addEventListener('click', function () { zamknij(niePokazuj()); });
    document.getElementById('pwa-pozniej').addEventListener('click', function () { zamknij(niePokazuj()); });
    tlo.addEventListener('click', function (e) { if (e.target === tlo) zamknij(niePokazuj()); });
    var btn = document.getElementById('pwa-instaluj');
    if (btn) btn.addEventListener('click', function () {
      var nie = niePokazuj();
      zamknij(nie);
      if (zdarzeniePrompt) {
        zdarzeniePrompt.prompt();
        zdarzeniePrompt.userChoice.then(function (wybor) {
          if (wybor && wybor.outcome === 'accepted') zapisz(KLUCZ_NIE, '1');
          zdarzeniePrompt = null;
        }).catch(function () {});
      }
    });
  }

  /* Wywoływane z app.js po zalogowaniu (i przy przywróconej sesji). */
  function sprawdzPoZalogowaniu() {
    try {
      if (sessionStorage.getItem(KLUCZ_SESJA)) return;
      sessionStorage.setItem(KLUCZ_SESJA, '1');
    } catch (e) { /* brak sessionStorage — decyzja i tak ogranicza spam */ }
    var d = decyzja({
      zainstalowana: czyZainstalowana(),
      niePokazuj: czytaj(KLUCZ_NIE) === '1',
      ostatniePokazanie: Number(czytaj(KLUCZ_OSTATNIE)) || 0,
      teraz: Date.now(),
      maPrompt: !!zdarzeniePrompt,
      ios: czyIOS()
    });
    if (d.pokaz) { setTimeout(function () { pokaz(d.tryb); }, 600); return; }
    /* Chrome czasem zgłasza beforeinstallprompt dopiero po chwili —
       jeśli jedyną przeszkodą jest brak promptu, poczekaj na niego
       w tej sesji (desktop bez promptu nie zobaczy okienka). */
    if (d.powod === 'brak-promptu') oczekujeNaPrompt = true;
  }

  if (typeof window === 'undefined') { module.exports = { decyzja: decyzja }; return; }
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    zdarzeniePrompt = e;
    if (oczekujeNaPrompt) { oczekujeNaPrompt = false; pokaz('prompt'); }
  });
  window.addEventListener('appinstalled', function () {
    zapisz(KLUCZ_NIE, '1');
    zamknij(false);
  });

  window.PWAInstalacja = { decyzja: decyzja, sprawdzPoZalogowaniu: sprawdzPoZalogowaniu };
})();
