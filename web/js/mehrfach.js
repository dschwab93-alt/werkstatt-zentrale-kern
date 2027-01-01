// Markieren wie in Windows: Strg+Klick schaltet einzeln um, Umschalt+Klick markiert den Bereich.
// Gilt für alle Zeilen und Kacheln mit Häkchen (Part-DB, Spoolman, STL, CAD, Platinen).
(() => {
  const HAKEN = "input[type=checkbox].sel, input[type=checkbox].d3-mark";
  const anker = new WeakMap(); // Liste -> zuletzt geklickte Zeile/Kachel
  addEventListener("click", (e) => {
    if (!(e.ctrlKey || e.shiftKey || e.metaKey) || e.target.closest("input,button,a,select,textarea,label")) return;
    const teil = e.target.closest("tr, .karte");
    const haken = teil?.querySelector(HAKEN);
    if (!haken) return;
    e.preventDefault(); e.stopImmediatePropagation(); // sonst öffnet der Klick den Ordner oder die Auswahl
    const liste = teil.parentElement, alle = [...liste.children].filter(x => x.querySelector(HAKEN));
    const von = alle.indexOf(anker.get(liste));
    if (e.shiftKey && von >= 0) {
      const bis = alle.indexOf(teil);
      for (const x of alle.slice(Math.min(von, bis), Math.max(von, bis) + 1)) {
        const h = x.querySelector(HAKEN); if (!h.checked) h.click();
      }
    } else { haken.click(); anker.set(liste, teil); }
    getSelection().removeAllRanges();
  }, true);
  // Umschalt+Klick soll keinen Text blau markieren.
  addEventListener("mousedown", (e) => { if (e.shiftKey && e.target.closest("tr, .karte, .st-karte")) e.preventDefault(); }, true);
})();
