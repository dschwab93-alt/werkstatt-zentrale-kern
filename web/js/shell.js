// Oberflächen-Rahmen: Symbole, Titel, Tabellensortierung, Ansichtsumschalter.
(() => {
  const NAV = { frag: "mikro", partdb: "chip", grocy: "glas", spoolman: "spule", bestellen: "wagen", vorhaben: "ordner", dateien: "wuerfel", dreimf: "wuerfel", editor: "wuerfel", generatoren: "wuerfel", fotos: "ordner", cad: "ordner", drucker1: "drucker3d", drucker2: "drucker3d", gcodes: "log", pcb: "chip", code: "log", funde: "lupe", browser: "welt",
    drucker: "drucker3d", etiketten: "etikett", werkzeuge: "schluessel", kosten: "waage", esphome: "schluessel", ha: "schluessel", settings: "regler" };
  const reiter = [...document.querySelectorAll("nav.tabs button")];
  for (const b of reiter) b.innerHTML = Symbole.icon(NAV[b.dataset.tab]) + `<span>${b.textContent.trim()}</span>`;
  const titel = () => { $("ort").textContent = document.querySelector("nav.tabs button.active")?.textContent ?? ""; };
  new MutationObserver(titel).observe(document.querySelector("nav.tabs"), { subtree: true, attributeFilter: ["class"] });
  titel();

  // Emojis aus allen Reitern durch Icons ersetzen, auch in nachgeladenen Inhalten.
  Symbole.ersetze(document.body);
  new MutationObserver((liste) => {
    for (const m of liste) {
      if (m.type === "characterData") Symbole.ersetze(m.target);
      else m.addedNodes.forEach(Symbole.ersetze);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true });

  // Tabellen: Klick auf den Spaltenkopf sortiert.
  const wert = (tr, i) => {
    const t = tr.cells[i]?.dataset.wert ?? tr.cells[i]?.querySelector("input:not([type=checkbox])")?.value ?? tr.cells[i]?.textContent.trim() ?? "";
    const d = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t);
    return d ? `${d[3]}${d[2].padStart(2, "0")}${d[1].padStart(2, "0")}` : t;
  };
  const vergleich = new Intl.Collator("de", { numeric: true }).compare;
  function sortiere(tabelle) {
    const th = tabelle.querySelector("th[data-sort]"), body = tabelle.tBodies[0];
    if (!th || !body) return;
    const i = th.cellIndex, r = th.dataset.sort === "auf" ? 1 : -1;
    const zeilen = [...body.rows], neu = [...zeilen].sort((a, b) => r * vergleich(wert(a, i), wert(b, i)));
    if (neu.some((z, k) => z !== zeilen[k])) body.append(...neu);
  }
  document.addEventListener("click", (e) => {
    const th = e.target.closest("th");
    if (!th || !th.textContent.trim()) return;
    const tabelle = th.closest("table"), richtung = th.dataset.sort === "auf" ? "ab" : "auf";
    tabelle.querySelectorAll("th[data-sort]").forEach(x => delete x.dataset.sort);
    th.dataset.sort = richtung;
    sortiere(tabelle);
  });
  document.querySelectorAll("section.tab table tbody").forEach(b =>
    new MutationObserver(() => sortiere(b.closest("table"))).observe(b, { childList: true }));

  // Umschalter Liste / Raster
  function umschalter(ziel, schluessel, klasse, klasseIstRaster, standard) {
    const k = document.createElement("span");
    k.className = "ansicht";
    k.innerHTML = `<button type="button" data-a="liste" title="Listenansicht">Liste</button><button type="button" data-a="raster" title="Rasteransicht">Raster</button>`;
    const setze = (a) => {
      store.set(schluessel, a);
      document.body.classList.toggle(klasse, (a === "raster") === klasseIstRaster);
      k.querySelectorAll("button").forEach(b => b.classList.toggle("active", b.dataset.a === a));
    };
    k.onclick = (e) => { const b = e.target.closest("button"); if (b) { setze(b.dataset.a); document.dispatchEvent(new Event("ansicht")); } };
    ziel.append(k);
    setze(store.get(schluessel, standard));
  }
  umschalter($("smReload").parentElement, "smAnsicht", "sm-raster", true, "raster");
  umschalter($("d3Neu").parentElement, "d3Ansicht", "d3-zeilen", false, "raster");
  umschalter($("pdReload").parentElement, "pdAnsicht2", "pd-raster", true, "raster");
  umschalter($("grReload").parentElement, "grAnsicht2", "gr-raster", true, "raster");
  document.dispatchEvent(new Event("ansicht"));
})();
