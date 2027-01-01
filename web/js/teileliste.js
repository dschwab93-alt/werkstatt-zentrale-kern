// Teileliste im Reiter „Projekte“: nach Bereichen, eine Zeile je Teil, Suche erst beim Aufklappen.
const Teileliste = (() => {
  const ARTEN = { druck: "Druckdateien", anleitung: "Anleitungen", code: "Schaltpläne & Code", kauf: "Kaufteile" };
  const BEREICHE = { 1: "Schrank (IKEA kaufen)", 2: "Boxen", 3: "Sortierboxen für die Schubladen", x: "Eigene Teile" };
  const link = (url, text) => /^https?:\/\//i.test(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text);
  const bereich = (t) => /^([123])-\d\d /.exec(t.name)?.[1] ?? "x";
  const name = (t) => t.name.replace(/^\d-\d\d\s+/, "");
  const euro = (n) => n.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
  const kurz = (titel) => titel.split(/\s*\|\s*| - Free | - Download/i)[0];

  function karte(x, art, t, da) {
    const gemerkt = t.ablage.some(a => a.url === x.url);
    const info = art === "kauf" ? (x.preis || "Preis auf der Seite") : (x.lizenz || "Lizenz auf der Seite prüfen");
    const holen = `<button data-a="waehlen" data-art="${art}" data-url="${esc(x.url)}">${art === "druck" ? (gemerkt ? "✓ aufgenommen" : "Aufnehmen") : gemerkt ? "✓ gemerkt" : "Merken"}</button>`;
    const vorhanden = da ? `<span class="vh-marke ${da.sicher ? "ok" : ""}">${da.sicher ? "✓ in deiner Bibliothek" : "vermutlich vorhanden"}</span>
      <div class="reihe"><button data-a="stl" data-datei="${esc(da.datei)}">Ansehen</button><button data-a="stlAendern" data-datei="${esc(da.datei)}">Bearbeiten</button></div>` : "";
    return `<div class="vh-karte"><button class="vh-x" data-a="trefferweg" data-art="${art}" data-url="${esc(x.url)}" title="Diesen Treffer löschen">✕ Löschen</button>${x.bild ? `<img src="${esc(x.bild)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<div class="vh-leer">${esc(x.quelle)}</div>`}
      <b>${link(x.url, kurz(x.titel))}</b><span class="small muted">${esc(x.quelle)}${x.ersteller ? " · " + esc(x.ersteller) : ""}</span>
      <span class="small">${esc(info)}</span>${art === "druck" && t.masse ? `<span class="vh-marke ${x.passt ? "ok" : ""}">${x.passt ? "✓ passt zum Maß" : "Maß auf der Seite prüfen"}</span>` : ""}${vorhanden}${da?.sicher ? "" : holen}</div>`;
  }

  function treffer(t, z) {
    const art = z.art, such = t.such[art];
    if (z.laeuft) return `<p class="muted">Suche läuft … (bis zu 30 Sekunden)</p>`;
    if (z.fehler) return `<p class="vh-fehler">${esc(z.fehler)} <button data-a="suchen" data-art="${art}">Nochmal</button></p>`;
    if (!such) return `<p class="muted">Oben wählen, was du suchst.</p>`;
    const rang = (x) => z.bestand[x.url] ? 0 : x.url.includes("printables.com") ? 1 : 2;
    const liste = [...such.treffer].sort((a, b) => rang(a) - rang(b));
    return `<p class="small muted">Stand ${esc(such.stand)} <button data-a="suchen" data-art="${art}">⟳ Neu suchen</button></p>
      <div class="vh-treffer">${liste.map(x => karte(x, art, t, art === "druck" ? z.bestand[x.url] : null)).join("") || "Nichts gefunden – über ✎ einen anderen Suchbegriff eintragen."}</div>`;
  }

  function zeile(t, z) {
    const alle = Object.values(t.such).flatMap(s => s.treffer);
    const zu = z.bestand["teil:" + t.id];
    const da = zu ?? [...alle, ...t.ablage].map(x => z.bestand[x.url]).find(d => d?.sicher);
    const eigene = `<div class="reihe vh-eigene">${zu ? `<span class="vh-marke ok">✓ ${esc(zu.ordner.split("/").pop())}</span><button data-a="stl" data-datei="${esc(zu.datei)}">Ansehen</button><button data-a="stlAendern" data-datei="${esc(zu.datei)}">Bearbeiten</button><button data-a="loesen">Lösen</button>` : ""}
      <button data-a="zuordnen">${zu ? "Andere wählen" : "Schon vorhanden? Aus meiner Bibliothek wählen"}</button></div>`;
    const bild = zu ? "" : t.foto || alle.find(x => x.bild)?.bild;
    const modell = zu ? `<img data-stl="/api/3d/netz?pfad=${encodeURIComponent(zu.datei)}" alt="">` : "";
    const n = t.such.druck?.treffer.length;
    const stand = da ? `<span class="vh-marke ok">✓ Druckdatei da</span>` : t.ablage.length ? `<span class="vh-marke">gemerkt</span>` : n ? `<span class="vh-marke">${n} Modelle gefunden</span>` : "";
    const angaben = [t.masse, t.anz ? `${t.anz} Stück` : "", t.einzel ? `je ${euro(t.einzel)}` : ""].filter(Boolean).join(" · ");
    const wahl = t.ablage.length ? `<ul class="small">${t.ablage.map(a => `<li>${link(a.url, kurz(a.titel))} – ${esc(ARTEN[a.art])}${a.preis ? " · " + esc(a.preis) : ""} <button data-a="trefferweg" data-art="${a.art}" data-url="${esc(a.url)}" title="Merkung löschen">✕</button></li>`).join("")}</ul>` : "";
    // Gekauft wird bei IKEA: nur die IKEA-Seite. Druckdateien gibt es nur bei Teilen, die gedruckt werden.
    const kauf = !!t.ikea;
    const auf = kauf ? `data-url="${esc(t.ikea)}" data-a="seite"` : `data-a="auf"`;
    const detail = !z.offen || kauf ? "" : `<div class="vh-detail"><div class="reihe">${Object.entries(ARTEN).map(([k, n]) =>
        `<button data-a="art" data-art="${k}" class="${z.art === k ? "active" : ""}">${n}</button>`).join("")}
        <span class="vh-rechts"><button data-a="bearbeiten">✎ Ändern</button></span></div>${eigene}${wahl}${treffer(t, z)}</div>`;
    return `<div class="vh-zeile${t.erledigt ? " vh-fertig" : ""}${z.offen ? " auf" : ""}" data-teil="${t.id}">
      <div class="vh-kopf"><input type="checkbox" data-a="haken" title="Habe ich" ${t.erledigt ? "checked" : ""}>
        <div class="vh-bild" ${auf}>${bild ? `<img src="${esc(bild)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : modell}</div>
        <div class="vh-name" ${auf}><b>${esc(name(t))}</b><span class="small muted">${esc(angaben || "ohne Maße")}</span></div>
        ${kauf ? `<button ${auf}>IKEA-Seite</button>${bereich(t) === "1" ? "" : `<button data-a="selbst">${t.selbst ? "✓ Selbstdruck" : "Selbstdruck"}</button>`}` : `${stand}<button data-a="auf">${z.offen ? "Zuklappen" : "Druckdateien"}</button>`}<button data-a="weg" title="Teil aus der Liste löschen">✕</button></div>${detail}</div>`;
  }

  // zustand(t) liefert { offen, art, laeuft, fehler, bestand }
  function html(teile, zustand) {
    const fertig = teile.filter(t => t.erledigt).length;
    const gruppen = {};
    for (const t of teile) (gruppen[bereich(t)] ??= []).push(t);
    return `<div class="vh-stand"><progress max="${teile.length || 1}" value="${fertig}"></progress><span>${fertig} von ${teile.length} vorhanden</span>
        <span class="small muted">Haken setzen = habe ich. „IKEA-Seite“ zum Kaufen, „Selbstdruck“ sucht Druckdateien und legt sie unter „Vorschläge“ ab.</span><button data-a="teilNeu">+ Teil</button></div>
      ${Object.keys(BEREICHE).filter(k => gruppen[k]).map(k => `<h3>${BEREICHE[k]}</h3><div class="vh-raster">${gruppen[k].map(t => zeile(t, zustand(t))).join("")}</div>`).join("")}`;
  }
  // Reiter „Vorschläge“: gefundene Druckdateien je Selbstdruck-Teil, aufnehmen oder löschen.
  const vorschlaege = (teile, zustand, aktiv) => {
    const liste = teile.filter(t => t.selbst);
    const t = liste.find(x => x.id === aktiv) ?? liste[0];
    if (!t) return "";
    const z = { ...zustand(t), art: "druck" };
    const wahl = liste.length < 2 ? "" : `<div class="reihe vh-mappe-teile">${liste.map(x => `<button data-a="vorwahl" data-id="${x.id}" class="${x === t ? "active" : ""}">${esc(name(x))}</button>`).join("")}</div>`;
    return wahl + `<div data-teil="${t.id}"><div class="reihe"><h3>${esc(name(t))}: Was möchtest du drucken?</h3><span class="small muted">${esc(t.masse)}</span><button class="primary" data-a="box">Box in diesem Maß erzeugen</button><button data-a="prompt">CAD-Prompt kopieren</button><button data-a="selbstweg">Doch kaufen</button></div>
      ${!t.such.druck && !z.laeuft && !z.fehler ? `<button data-a="suchen" data-art="druck">Suchen</button>` : treffer(t, z)}</div>`;
  };

  return { html, vorschlaege };
})();
