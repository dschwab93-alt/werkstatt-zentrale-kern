// Ordner auf dem PC: CAD und Platinen als Kacheln mit Auswahl rechts, STL und Code als Liste.
(() => {
  const REITER = {
    funde: ["stl", false, "Ordner mit STL- und 3MF-Dateien auf diesem PC."],
    cad: ["cad", true, "CAD-Ordner. Fusion-360-Designs liegen meist nur in der Autodesk-Cloud; hier erscheint, was exportiert oder gespeichert ist."],
    pcb: ["pcb", true, "Platinen und Schaltpläne (KiCad, Eagle, Fritzing)."],
    code: ["code", false, "Code-Projekte und Skripte."],
  };
  let daten = { gruppen: {}, stand: "", laeuft: false };
  let warte = null;

  const inhalt = (e) => Object.entries(e.arten).map(([a, n]) => `${n}× ${a}`).join(", ");
  const datum = (e) => e.geaendert ? new Date(e.geaendert * 1000).toLocaleDateString("de-DE") : "";
  const oeffne = (gruppe, pfad, name = "") => guard(() => api("/api/projekte/oeffnen", { method: "POST", body: { gruppe, pfad, name } }));
  const PROGRAMM = { cad: "Fusion 360", pcb: "KiCad" };
  const starte = (gruppe, pfad) => guard(() => api("/api/projekte/oeffnen", { method: "POST", body: { gruppe, pfad, programm: true } }));
  // Geht in den Windows-Papierkorb; gelöscht werden nur die angezeigten Dateien, nie der ganze Ordner.
  async function weg(reiter, gruppe, e, name = "") {
    const was = name || `${e.name}: ${anzahl(e)}`;
    if (!await dialog(`${was} in den Papierkorb legen?`, [], "Weg damit")) return;
    await guard(async () => {
      await api("/api/projekte/loeschen", { method: "POST", body: { gruppe, pfad: e.pfad, name } });
      zeigeProjekt("");
      await load(reiter);
    }, "Im Papierkorb");
  }
  const anzahl = (e) => `${(e.dateien ?? []).length} Datei(en)`;
  const bildUrl = (gruppe, pfad) => `/api/projekte/bild?gruppe=${gruppe}&pfad=${encodeURIComponent(pfad)}`;

  // Vorschaubild erst holen, wenn die Kachel sichtbar ist; ohne Bild bleibt die Fläche leer.
  const bilder = new IntersectionObserver((liste) => {
    for (const x of liste.filter(x => x.isIntersecting)) {
      bilder.unobserve(x.target);
      fetch(x.target.dataset.quelle).then(async r => {
        const typ = r.headers.get("Content-Type") || "";
        if (r.ok && typ.startsWith("image/")) x.target.src = URL.createObjectURL(await r.blob());
        else if (r.ok && typ.startsWith("model/")) x.target.src = Dateien.zeichne(await r.arrayBuffer());
      }).catch(() => {});
    }
  });

  function waehle(reiter, gruppe, e, karte) {
    karte.parentElement.querySelectorAll(".gewaehlt").forEach(x => x.classList.remove("gewaehlt"));
    karte.classList.add("gewaehlt");
    const bild = karte.querySelector("img")?.getAttribute("src");
    zeigeProjekt(`<h2>Auswahl</h2>${bild ? `<img class="bild" alt="" src="${esc(bild)}">` : ""}<p><b>${esc(e.name)}</b></p>
      ${PROGRAMM[gruppe] ? `<p><button class="primary" data-programm>▶ In ${PROGRAMM[gruppe]} öffnen</button></p>` : ""}
      <p><button data-pfad="">📂 Dateien ansehen</button>${gruppe === "cad" || gruppe === "stl" ? ` <button class="gefahr" data-weg="">🗑 Löschen</button>` : ""}</p>
      <dl class="werte"><dt>Ordner</dt><dd>${esc(e.pfad)}</dd><dt>Geändert</dt><dd>${datum(e)}</dd></dl>
      <ul class="i-dateien">${(e.dateien ?? []).map(d => `<li><button data-pfad="${esc(d)}">${esc(d)}</button>${gruppe === "cad" || gruppe === "stl" ? `<button class="gefahr" data-weg="${esc(d)}" title="In den Papierkorb">🗑</button>` : ""}</li>`).join("")}</ul>`);
    $("iProj").onclick = (ev) => {
      if (ev.target.closest("[data-programm]")) return starte(gruppe, e.pfad);
      const w = ev.target.closest("button[data-weg]");
      if (w) return weg(reiter, gruppe, e, w.dataset.weg);
      const b = ev.target.closest("button[data-pfad]");
      if (b) oeffne(gruppe, e.pfad, b.dataset.pfad);
    };
  }

  // Häkchen auf den Kacheln: mehrere Projekte auf einmal in den Papierkorb.
  function mehrfach(reiter, gruppe, ziel, teil) {
    const block = ziel.closest("table") ?? ziel, seite = block.parentElement;
    let leiste = seite.querySelector(":scope > .mehr");
    if (!leiste?.classList.contains("mehr")) {
      block.insertAdjacentHTML("beforebegin", `<div class="mehr row"><button></button><button class="gefahr"></button></div>`);
      leiste = seite.querySelector(":scope > .mehr");
    }
    const [alle, loesche] = leiste.children;
    const haken = [...ziel.querySelectorAll(".d3-mark")];
    const gewaehlt = () => haken.filter(x => x.checked).map(x => teil[x.closest("[data-i]").dataset.i]);
    const zaehle = () => {
      const n = gewaehlt().length;
      leiste.hidden = !haken.length;
      alle.textContent = n && n === haken.length ? "☐ Nichts markieren" : "☑ Alle markieren";
      loesche.hidden = !n;
      loesche.textContent = `🗑 ${n} markierte löschen`;
    };
    ziel.onchange = zaehle;
    alle.onclick = () => { const an = !haken.every(x => x.checked); haken.forEach(x => x.checked = an); zaehle(); };
    loesche.onclick = async () => {
      const liste = gewaehlt();
      const dateien = liste.reduce((s, e) => s + (e.dateien ?? []).length, 0);
      if (!await dialog(`${liste.length} Projekte mit ${dateien} Datei(en) in den Papierkorb legen?`, [], "Weg damit")) return;
      await guard(async () => {
        try { for (const e of liste) await api("/api/projekte/loeschen", { method: "POST", body: { gruppe, pfad: e.pfad } }); }
        finally { zeigeProjekt(""); await load(reiter); }
      }, "Im Papierkorb");
    };
    zaehle();
  }

  function zeige(reiter) {
    const [gruppe] = REITER[reiter];
    const kacheln = store.get(`ansicht_${reiter}`, REITER[reiter][1] ? "raster" : "liste") === "raster";
    const s = $(`tab-${reiter}`);
    const q = s.querySelector("input").value.toLowerCase();
    const alle = daten.gruppen[gruppe] ?? [];
    const liste = alle.filter(e => `${e.pfad} ${(e.dateien ?? []).join(" ")}`.toLowerCase().includes(q));
    s.querySelector(".proj-info").textContent = daten.laeuft ? "Suche läuft…"
      : `${liste.length} von ${alle.length} Ordnern · Stand ${daten.stand}${liste.length > 500 ? " · erste 500, bitte suchen" : ""}`;
    const ziel = s.querySelector(kacheln ? "div.proj" : "tbody.proj");
    s.querySelector("div.proj").hidden = !kacheln;
    s.querySelector("table").hidden = kacheln;
    s.querySelector(kacheln ? "tbody.proj" : "div.proj").innerHTML = "";
    s.querySelectorAll(".ansicht button").forEach(b => b.classList.toggle("active", (b.dataset.a === "raster") === kacheln));
    const teil = liste.slice(0, 500);
    ziel.innerHTML = teil.map((e, i) => kacheln
      ? `<div class="karte d3-karte proj-karte" data-i="${i}">${gruppe === "cad" || gruppe === "stl" ? `<input type="checkbox" class="d3-mark" title="Markieren">` : ""}<div class="proj-bild" data-art="${esc(Object.keys(e.arten)[0].toUpperCase())}"><img class="d3-bild" alt="" data-quelle="${esc(bildUrl(gruppe, e.pfad))}"></div>
          <div class="d3-text"><b>${esc(e.name)}</b><small>${esc(inhalt(e))}</small></div></div>`
      : `<tr data-i="${i}"><td>${gruppe === "cad" || gruppe === "stl" ? `<input type="checkbox" class="proj-mark d3-mark" title="Markieren">` : ""}<b>${esc(e.name)}</b><br><small class="muted">${esc(e.pfad)}</small></td><td>${esc(inhalt(e))}</td><td>${datum(e)}</td><td>${e.erstellt ? new Date(e.erstellt * 1000).toLocaleDateString("de-DE") : ""}</td><td data-wert="${e.groesse || 0}">${e.groesse ? fmtNum(Math.round(e.groesse / 1e5) / 10) + " MB" : ""}</td></tr>`).join("");
    ziel.querySelectorAll("img[data-quelle]").forEach(i => bilder.observe(i));
    mehrfach(reiter, gruppe, ziel, teil);
    const eintrag = (ev) => { const k = ev.target.closest("[data-i]"); return k ? [teil[k.dataset.i], k] : []; };
    ziel.onclick = (ev) => {
      if (ev.target.closest(".d3-mark")) return;
      const [e, k] = eintrag(ev);
      if (e) waehle(reiter, gruppe, e, k);
    };
    ziel.ondblclick = (ev) => { const [e] = eintrag(ev); if (e && !ev.target.closest("input")) PROGRAMM[gruppe] ? starte(gruppe, e.pfad) : oeffne(gruppe, e.pfad); };
  }

  async function load(reiter) {
    daten = await api("/api/projekte");
    zeige(reiter);
    clearTimeout(warte);
    if (daten.laeuft) warte = setTimeout(() => guard(() => load(reiter)), 4000);
  }

  for (const [reiter, [, , hinweis]] of Object.entries(REITER)) {
    const s = $(`tab-${reiter}`);
    s.innerHTML = `<div class="page scroll pad"><p class="hint">${hinweis}</p>
      <div class="toolbar">${reiter === "funde" ? "<button class=\"zurueck\">← Bibliothek</button>" : ""}<input type="search" placeholder="Name oder Pfad…"><button class="neu">⟳ PC neu durchsuchen</button></div>
      <p class="hint proj-info"></p>
      <div class="d3-raster proj"></div><table><thead><tr><th>Ordner</th><th>Inhalt</th><th>Geändert</th><th>Erstellt</th><th>Größe</th></tr></thead><tbody class="proj"></tbody></table></div>`;
    s.querySelector(".neu").insertAdjacentHTML("afterend", `<span class="ansicht"><button type="button" data-a="liste">Liste</button><button type="button" data-a="raster">Fotos</button></span>`);
    s.querySelector(".ansicht").onclick = (e) => {
      const a = e.target.dataset.a;
      if (a) { store.set(`ansicht_${reiter}`, a); zeige(reiter); }
    };
    s.querySelector("input").oninput = () => zeige(reiter);
    s.querySelector(".neu").onclick = () => guard(async () => { await api("/api/projekte/suchen", { method: "POST" }); await load(reiter); });
    s.querySelector(".zurueck")?.addEventListener("click", () => showTab("dateien"));
    registerTab(reiter, () => load(reiter));
    // Beim erneuten Öffnen neu laden: der Stand kann sich inzwischen geändert haben.
    document.querySelector(`nav.tabs button[data-tab="${reiter}"]`)?.addEventListener("click", () => guard(() => load(reiter)));
  }
  $("d3Funde").onclick = () => { zeigeProjekt(""); showTab("funde"); };
  // War dieser Reiter zuletzt offen, ist er schon sichtbar, bevor er sich angemeldet hat.
  const offen = store.get("tab", "");
  if (REITER[offen]) showTab(offen);
})();
