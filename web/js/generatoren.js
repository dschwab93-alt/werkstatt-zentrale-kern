// Reiter „Generatoren“: Online-Generatoren als Bildkacheln und die eigene Box nach Maß. Liste: web/generatoren.json.
(() => {
  const seite = $("tab-generatoren");
  const FELDER = [["name", "Name", "Box"], ["breite", "Breite außen (mm)", 160], ["tiefe", "Tiefe außen (mm)", 110], ["hoehe", "Höhe (mm)", 60],
    ["quer", "Fächer nebeneinander", 1], ["laengs", "Fächer hintereinander", 1], ["wand", "Wand (mm)", 1.2], ["boden", "Boden (mm)", 1]];
  const kachel = (g) => `<button class="vh-zeile vh-modell" data-url="${esc(g.url)}" title="${esc(g.url)}">
      <span class="vh-bild">${g.bild ? `<img src="${esc(g.bild)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}</span>
      <b>${esc(g.name)}</b><span class="small muted">${esc(new URL(g.url).hostname)}</span></button>`;

  let liste = [], offen = "";
  const oeffnen = (url) => (window.pywebview ? surfe(url) : window.open(url));

  // Rechte Leiste: was der angeklickte Generator macht. Geöffnet wird erst per Knopf oder Doppelklick.
  function erklaere(url) {
    const g = liste.find((x) => x.url === url), feld = $("iGen");
    for (const k of seite.querySelectorAll("[data-url]")) k.classList.toggle("gewaehlt", k.dataset.url === url);
    feld.innerHTML = `<h2>Generator</h2>${g.bild ? `<img class="bild" alt="" referrerpolicy="no-referrer" src="${esc(g.bild)}">` : ""}<p><b>${esc(g.name)}</b></p>
      <p>${esc(g.info || "Noch keine Erklärung.")}</p><p class="small muted">${esc(new URL(g.url).hostname)}</p><button class="primary" id="genAuf">Generator öffnen</button>`;
    $("genAuf").onclick = () => guard(async () => oeffnen(url));
  }
  seite.ondblclick = (e) => { const k = e.target.closest("[data-url]"); if (k) guard(async () => oeffnen(k.dataset.url)); };
  const ordner = (name, l) => `<button class="vh-zeile vh-modell" data-genordner="${esc(name)}">
      <span class="vh-bild gen-vier">${l.filter((g) => g.bild).slice(0, 4).map((g) => `<img src="${esc(g.bild)}" alt="" loading="lazy" referrerpolicy="no-referrer">`).join("")}</span>
      <b>${esc(name)}</b><span class="small muted">${l.length} Generatoren</span></button>`;

  // Ohne Suche: Ordnerkacheln wie im STL-Reiter. Ordner offen oder Suche: die einzelnen Generatoren.
  function inhalt() {
    const such = $("genSuche").value.trim().toLowerCase();
    const gruppen = {};
    for (const g of liste) (gruppen[g.gruppe] ??= []).push(g);
    const treffer = such ? liste.filter((g) => `${g.name} ${g.url} ${g.gruppe} ${g.info ?? ""}`.toLowerCase().includes(such)) : gruppen[offen];
    $("genInhalt").innerHTML = treffer
      ? `<div class="reihe"><button data-genordner="">← Alle Ordner</button><h3>${esc(such ? "Treffer" : offen)} (${treffer.length})</h3></div><div class="vh-raster">${treffer.map(kachel).join("")}</div>`
      : `<div class="vh-raster">${Object.entries(gruppen).map(([n, l]) => ordner(n, l)).join("")}</div>`;
    for (const img of $("genInhalt").querySelectorAll("img")) img.onerror = () => img.remove();
  }

  async function zeige() {
    liste = await (await fetch("generatoren.json")).json();
    seite.innerHTML = `<h2>Generatoren</h2><p class="small muted">Klick auf eine Kachel erklärt den Generator rechts; Doppelklick oder „Generator öffnen“ startet ihn hier in der Zentrale. Heruntergeladene STL, 3MF und ZIP landen in der 3D-Bibliothek.</p>
      <details><summary>Box nach Maß (eigener Generator)</summary>
      <div class="vh-box">${FELDER.map(([k, text, wert]) => `<label>${text}<input id="gen_${k}" type="${k === "name" ? "text" : "number"}" step="0.1" value="${wert}"></label>`).join("")}
        <div class="reihe"><button class="primary" id="genBox">STL erzeugen</button></div></div></details>
      <p><input type="search" id="genSuche" placeholder="Generator suchen … (z. B. Zahnrad, Kabel, Haken)"></p>
      <div id="genInhalt"></div>`;
    $("genSuche").oninput = inhalt;
    inhalt();
  }

  seite.onclick = (e) => guard(async () => {
    const o = e.target.closest("[data-genordner]");
    if (o) { offen = o.dataset.genordner; $("genSuche").value = ""; inhalt(); seite.scrollTop = 0; return; }
    const k = e.target.closest("[data-url]");
    if (k) return matchMedia("(max-width:1100px)").matches ? oeffnen(k.dataset.url) : erklaere(k.dataset.url);
    if (e.target.id !== "genBox") return;
    const werte = Object.fromEntries(FELDER.map(([n]) => [n, $("gen_" + n).value]));
    const r = await api("/api/vorhaben/box", { method: "POST", body: { pid: "", ...werte } });
    toast(`${r.datei} liegt in der 3D-Bibliothek unter Aufbewahrung → Eigene Boxen`);
  });

  tabs.generatoren = { onShow: () => guard(zeige) };
})();
