/* Radiation — formatowanie wiadomości karczmy (lekki Markdown).
   *akcja*  **pogrubienie**  _myśl_  ((OOC))  ~~przekreślenie~~
   linie "> cytat". Bezpieczeństwo: tekst jest escapowany, a zamieniane
   są wyłącznie powyższe znaczniki — HTML gracza nigdy nie trafia do DOM.
   Linki celowo NIE są zamieniane automatycznie (brak ryzyka phishingu
   i psucia klimatu; adres zostaje zwykłym tekstem).
   Funkcja czysta — testowana w Node (tests/karczma-format.test.mjs). */
'use strict';
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KarczmaFormat = api;
})(typeof self !== 'undefined' ? self : this, function () {
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var ZNAK = /[0-9A-Za-zÀ-ÖØ-öø-ÿĀ-ž]/; // litera/cyfra (też polskie znaki)
  function jestZnakiem(c) { return c !== undefined && ZNAK.test(c); }
  function jestBialym(c) { return c === undefined || /\s/.test(c); }

  /* Znaczniki inline: [otwarcie, zamknięcie, klasa CSS, znacznik HTML].
     Kolejność ma znaczenie: ** przed *, (( przed zwykłym tekstem. */
  var ZNACZNIKI = [
    ['**', '**', null, 'strong'],
    ['((', '))', 'karczma-ooc', 'span'],
    ['~~', '~~', null, 's'],
    ['*', '*', 'karczma-akcja', 'em'],
    ['_', '_', 'karczma-mysl', 'em']
  ];

  /* Czy znacznik w pozycji i może otwierać formatowanie?
     Nie w środku słowa (2*3*4, a_b_c) i nie przed spacją (* akcja *). */
  function mozeOtwierac(tekst, i, znacznik) {
    var przed = tekst[i - 1];
    var po = tekst[i + znacznik.length];
    if (jestZnakiem(przed)) return false;
    if (jestBialym(po)) return false;
    if (znacznik === '*' && po === '*') return false; // ** obsługuje wyżej
    if (znacznik === '_' && po === '_') return false;
    return true;
  }
  /* Czy znacznik w pozycji i może zamykać? Nie po spacji, nie przed literą. */
  function mozeZamykac(tekst, i, znacznik) {
    var przed = tekst[i - 1];
    var po = tekst[i + znacznik.length];
    if (jestBialym(przed)) return false;
    if (jestZnakiem(po)) return false;
    if (znacznik === '*' && (przed === '*' || po === '*')) return false;
    if (znacznik === '_' && (przed === '_' || po === '_')) return false;
    return true;
  }

  function formatujInline(tekst) {
    var wynik = '';
    var i = 0;
    while (i < tekst.length) {
      var dopasowano = false;
      for (var z = 0; z < ZNACZNIKI.length; z++) {
        var otw = ZNACZNIKI[z][0], zam = ZNACZNIKI[z][1];
        var klasa = ZNACZNIKI[z][2], tag = ZNACZNIKI[z][3];
        if (!tekst.startsWith(otw, i) || !mozeOtwierac(tekst, i, otw)) continue;
        // szukaj zamknięcia; treść nie może być pusta ani zawierać nowej linii
        var j = i + otw.length;
        var koniec = -1;
        while (j < tekst.length) {
          var k = tekst.indexOf(zam, j);
          if (k === -1) break;
          var tresc = tekst.slice(i + otw.length, k);
          if (tresc.indexOf('\n') !== -1) break;
          if (tresc.length && mozeZamykac(tekst, k, zam)) { koniec = k; break; }
          j = k + 1;
        }
        if (koniec === -1) continue; // niedomknięty znacznik = zwykły tekst
        var srodek = tekst.slice(i + otw.length, koniec);
        wynik += '<' + tag + (klasa ? ' class="' + klasa + '"' : '') + '>' +
          formatujInline(srodek) + '</' + tag + '>';
        i = koniec + zam.length;
        dopasowano = true;
        break;
      }
      if (!dopasowano) { wynik += esc(tekst[i]); i++; }
    }
    return wynik;
  }

  /* Cała wiadomość: linie "> " grupowane w cytat, reszta inline,
     nowe linie zachowane jako <br>. */
  function formatujKarczme(tekst) {
    var linie = String(tekst == null ? '' : tekst).replace(/\r\n?/g, '\n').split('\n');
    var wynik = [];
    var cytat = [];
    function zamknijCytat() {
      if (cytat.length) {
        wynik.push('<blockquote class="karczma-cytat">' +
          cytat.map(formatujInline).join('<br>') + '</blockquote>');
        cytat = [];
      }
    }
    linie.forEach(function (linia) {
      var m = /^>\s?(.*)$/.exec(linia);
      if (m) cytat.push(m[1]);
      else { zamknijCytat(); wynik.push(formatujInline(linia)); }
    });
    zamknijCytat();
    return wynik.join('<br>');
  }

  return { formatujKarczme: formatujKarczme, esc: esc };
});
