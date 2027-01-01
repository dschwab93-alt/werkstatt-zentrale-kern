// Reiter „Browser“: Chromium direkt in der Zentrale. Die Seite liegt als eigenes WebView2 über #brSeite.
(() => {
  const FAVORITEN = [["Printables", "https://www.printables.com"], ["MakerWorld", "https://makerworld.com/de"],
    ["Thingiverse", "https://www.thingiverse.com"], ["Thangs", "https://thangs.com"],
    ["three-drop Suche", "https://three-drop.com/?w=b"], ["IKEA", "https://www.ikea.com/de/de/"],
    ["DuckDuckGo", "https://duckduckgo.com"]];
  const feld = $("tab-browser");
  feld.innerHTML = `<form id="brForm" class="reihe">
      <button type="button" id="brZurueck" title="Zurück zur Zentrale (Backspace)">✕ Zentrale</button>
      <button type="button" data-aktion="zurueck" title="Zurück">←</button>
      <button type="button" data-aktion="vor" title="Vor">→</button>
      <button type="button" data-aktion="neu" title="Neu laden">⟳</button>
      <button type="button" data-aktion="start" title="Startseite">⌂</button>
      <input id="brAdresse" type="text" placeholder="Adresse oder Suchbegriff" style="flex:1;min-width:220px">
      <button class="primary">Los</button></form>
    <div class="reihe br-fav">${FAVORITEN.map(([n, u]) => `<button data-url="${u}">${n}</button>`).join("")}</div>
    <div id="brSeite"><p class="muted">Seite wird geladen … (nur im Programmfenster der Zentrale)</p></div>`;

  let offen = false, laeuft = false, davor = "dateien";
  // Solange der Browser-Reiter offen ist, gehört ihm das ganze Fenster.
  const nav = document.querySelector("nav.tabs");
  const merke = () => {
    const tab = nav.querySelector("button.active")?.dataset.tab;
    document.body.classList.toggle("browser-voll", tab === "browser");
    if (tab && tab !== "browser") davor = tab;
  };
  new MutationObserver(merke).observe(nav, { subtree: true, attributeFilter: ["class"] });
  merke();
  function verlassen() { nav.querySelector(`[data-tab="${davor}"]`)?.click(); }
  $("brZurueck").onclick = verlassen;
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Backspace" || feld.hidden || e.target.closest?.("input, textarea, select, [contenteditable], dialog")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    verlassen();
  }, true);
  // Sichtbar nur, wenn nichts darüberliegt (Dialoge und Meldungen wären sonst verdeckt).
  function rahmen() {
    if (feld.hidden || document.hidden) return null;
    const platz = $("brSeite"), r = platz.getBoundingClientRect();
    const hoehe = innerHeight - r.top - 8;
    if (r.width < 50 || hoehe < 80) return null;
    platz.style.height = `${hoehe}px`;
    const punkte = [[.5, .5], [.02, .02], [.98, .02], [.02, .98], [.98, .98]];
    const frei = punkte.every(([x, y]) => platz.contains(document.elementFromPoint(r.left + r.width * x, r.top + hoehe * y)));
    return frei && !document.querySelector("dialog[open]") ? [r.left, r.top, r.width, hoehe, innerWidth] : null;
  }

  async function senden(zusatz = {}) {
    const wo = rahmen();
    if (!wo && !offen && !zusatz.adresse) return;
    const erg = await api("/api/browser", { method: "POST", body: { rahmen: wo, ...zusatz } });
    offen = !!wo;
    if (erg.url && document.activeElement !== $("brAdresse")) $("brAdresse").value = erg.url === "about:blank" ? "" : erg.url;
    if (erg.fehler) toast(erg.fehler);
    if (erg.zurueck) verlassen();
  }
  setInterval(async () => {
    if (laeuft) return;
    laeuft = true;
    try { await senden(); } catch { /* Server kurz weg */ } finally { laeuft = false; }
  }, 400);

  // Home Assistant: eigene Ansicht ohne Adresszeile (zweites WebView2, Anmeldung bleibt gespeichert).
  let haOffen = false, haLaeuft = false;
  setInterval(async () => {
    if (haLaeuft) return;
    const panel = $("tab-ha"), platz = $("haSeite");
    let wo = null;
    if (!panel.hidden && !document.hidden && !document.querySelector("dialog[open]")) {
      const r = platz.getBoundingClientRect(), hoehe = innerHeight - r.top - 8;
      if (r.width >= 50 && hoehe >= 80) { platz.style.height = `${hoehe}px`; wo = [r.left, r.top, r.width, hoehe, innerWidth]; }
    }
    if (!wo && !haOffen) return;
    haLaeuft = true;
    try { await api("/api/browser", { method: "POST", body: { wer: "ha", rahmen: wo } }); haOffen = !!wo; }
    catch { /* Server kurz weg */ } finally { haLaeuft = false; }
  }, 400);

  // Modellsuche aus STL, Projekten und von Jarvis: Reiter zeigen und Seite dort laden.
  window.surfe = (adresse) => {
    document.querySelectorAll("dialog[open]").forEach((d) => d.close());
    document.querySelector("nav.tabs [data-tab=browser]").click();
    guard(() => senden({ adresse }));
  };
  // Alle Web-Links der Zentrale (Projekte, Teileliste, Bestellen …) bleiben im Programm.
  document.addEventListener("click", (e) => {
    const l = e.target.closest?.('a[href^="http"]');
    if (!l || !window.pywebview || l.origin === location.origin) return;
    e.preventDefault();
    e.stopPropagation();
    document.querySelectorAll("dialog[open]").forEach((d) => d.close());
    surfe(l.href);
  }, true);
  $("brForm").onsubmit = (e) => {
    e.preventDefault();
    const adresse = $("brAdresse").value.trim();
    $("brAdresse").blur();
    if (adresse) guard(() => senden({ adresse, frei: true }));
  };
  feld.onclick = (e) => {
    const b = e.target.closest("button[data-url], button[data-aktion]");
    if (b) guard(() => senden(b.dataset.url ? { adresse: b.dataset.url } : { aktion: b.dataset.aktion }));
  };
})();
