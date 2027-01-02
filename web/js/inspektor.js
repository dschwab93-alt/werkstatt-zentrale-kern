// Linker Baum (3D-Bibliothek, Geräte, Automationen) und rechter Inspektor.
(() => {
  const STATUS = { standby: "Bereit", printing: "Druckt", paused: "Pausiert", complete: "Fertig", cancelled: "Abgebrochen", error: "Fehler" };
  let drucker = {}, esps = [], ordner = {}, wahl = null;
  const ico = Symbole.icon;
  const nurNeu = (el, h) => { if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; } };
  const werte = (paare) => `<dl class="werte">${paare.filter(p => p[1] !== undefined && p[1] !== "")
    .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(String(v))}</dd>`).join("")}</dl>`;
  const zustand = (d) => !d.online ? "nicht erreichbar" : d.klipper !== "ready" ? "Störung" : STATUS[d.status] ?? d.status;
  const temp = (x) => `${Math.round(x?.temperature ?? 0)}° / ${Math.round(x?.target ?? 0)}°`;
  const zweig = (attr, symbol, name, zusatz = "") => `<button class="zweig" ${attr}>${symbol}<span>${esc(name)}</span><small>${esc(String(zusatz))}</small></button>`;
  const punkt = (an) => `<i class="punkt ${an ? "an" : "aus"}"></i>`;

  // Rechts steht nur, was zum Reiter gehört: Etikett, Dateivorschau, laufender Druck.
  $("inspektor").innerHTML = `<section id="iGen" hidden></section><section id="iLauf" hidden><h2>Laufender Druck</h2><div id="iDrucker"></div></section><section id="iWahl" hidden></section><section id="iProj" hidden></section>`;
  const reiter = () => document.querySelector("nav.tabs button.active")?.dataset.tab;
  const ETIKETT = ["partdb", "grocy", "spoolman"];
  let offen = store.get("etikettOffen", false);
  const knopf = document.createElement("button");
  knopf.textContent = "Etikettenfeld";
  knopf.onclick = () => { offen = !offen; store.set("etikettOffen", offen); ordne(); };
  $("ort").after(knopf);

  const laeuft = (d) => d.online && d.klipper === "ready" && ["printing", "paused"].includes(d.status);
  function ordne() {
    const etikett = ETIKETT.includes(reiter()) && (offen || $("queueList").childElementCount > 0);
    knopf.hidden = !ETIKETT.includes(reiter());
    knopf.classList.toggle("active", etikett);
    $("iGen").hidden = reiter() !== "generatoren" || !$("iGen").childElementCount;
    document.body.classList.toggle("mit-etikett", etikett);
    document.body.classList.toggle("ohne-rechts", !etikett && $("iGen").hidden && $("iLauf").hidden && $("iWahl").hidden && $("iProj").hidden);
  }
  new MutationObserver(ordne).observe($("queueList"), { childList: true });
  new MutationObserver(ordne).observe($("iGen"), { childList: true });
  new MutationObserver(ordne).observe(document.querySelector("nav.tabs"), { subtree: true, attributeFilter: ["class"] });

  function zeichne() {
    const drucke = ["drucker", "ha"].includes(reiter()) || reiter()?.startsWith("g-") ? [] : Object.entries(drucker).filter(([, d]) => laeuft(d));
    nurNeu($("iDrucker"), drucke.map(([n, d]) => `<div class="geraet" data-reiter="drucker" data-drucker="${esc(n)}">
      <div>${punkt(true)} <b>${esc(n)}</b> <span class="muted">${esc(zustand(d))}</span></div>
      <div class="druckdatei">${esc(d.datei ?? "")}</div>
      ${werte([["Düse", temp(d.duese)], ["Bett", temp(d.bett)], ["Fortschritt", `${Math.round(d.fortschritt * 100)} %`]])}<div class="balken"><i style="width:${Math.round(d.fortschritt * 100)}%"></i></div></div>`).join(""));
    $("iLauf").hidden = !drucke.length;
    $("fuss").innerHTML = Object.entries(drucker).map(([n, d]) => `<span>${punkt(d.online)}${esc(n)}: ${esc(zustand(d))}</span>`).join("")
      + (esps.length ? `<span>ESP: ${esps.filter(e => e.online).length}/${esps.length} online</span>` : "");
    zeigeWahl();
  }

  // Auswahl der Reiter CAD und Platinen (js/projekte.js).
  window.zeigeProjekt = (h) => { $("iProj").innerHTML = h; $("iProj").hidden = !h; ordne(); };

  const drucktext = ({ merk, druck }) => (merk?.tags.length ? `<p>${merk.tags.map(t => `#${esc(t)}`).join(" ")}</p>` : "") +
    (druck ? `<p class="muted">${druck.fertig}× gedruckt${druck.fehl ? `, ${druck.fehl}× abgebrochen` : ""} · zuletzt ${new Date(druck.zuletzt * 1000).toLocaleDateString("de-DE")} auf ${esc(druck.drucker.join(" und "))}</p>` : "");
  document.addEventListener("d3merk", () => zeigeWahl());

  // Druckdatei im Projekt: dieselbe Auswahl-Leiste wie im STL-Reiter.
  window.waehleTeil = async (kat, prod, datei, karte) => {
    if (!Dateien.produkt(kat, prod)) await Dateien.load();
    wahl = { kat, prod, datei, titel: karte.querySelector("b")?.textContent ?? datei, bild: karte.querySelector("img[src]")?.src, foto: !!karte.querySelector("img.echtfoto") };
    markiere(karte); zeigeWahl();
  };

  function zeigeWahl() {
    const p = wahl && Dateien.produkt(wahl.kat, wahl.prod);
    const imProjekt = reiter() === "vorhaben";
    const da = !!p && (reiter() === "dateien" || (imProjekt && !!document.querySelector("#vhRest .gewaehlt")) || (reiter() === "dreimf" && !!document.querySelector("#mfListe .gewaehlt")));
    $("iWahl").hidden = !da;
    nurNeu($("iWahl"), !da ? "" : `<h2>Auswahl</h2>${wahl.bild ? `<img class="bild${wahl.foto ? " echtfoto" : ""}" alt="" src="${esc(wahl.bild)}">` : ""}<p><b>${esc(wahl.titel)}</b></p>` +
      `<div class="d3-orca">${["Drucker1", "Drucker2"].map(d => `<button class="primary" data-iorca="${d}">Orca ${d}</button>`).join("")}</div>` +
      (p.anleitungen ?? []).map(a => `<p><button data-ilesen="${esc(a)}">📖 ${esc(a.split("/").pop().replace(/^Anleitung( \d+)?\.html$/, "Anleitung$1 (Modellseite)"))}</button></p>`).join("") +
      `<p><button data-i3d>🧊 3D-Ansicht</button> <button data-i3e>🛠 Im 3D-Editor</button> <button data-ibau>✂️ Bearbeiten</button> <button data-ipin>${Dateien.info(p.kategorie, p.name).merk?.drucken ? "📌 vorgemerkt" : "📌 Vormerken"}</button> <button data-istern>${Dateien.info(p.kategorie, p.name).merk?.favorit ? "★" : "☆"} Favorit</button> <button data-itags>🏷 Schlagwörter</button></p>` +
      drucktext(Dateien.info(p.kategorie, p.name)) +
      (imProjekt ? "" : `<p><button class="gefahr" data-iweg>🗑 Löschen</button></p>`) +
      (p.quelle ? `<p><a href="${esc(p.quelle)}" target="_blank" rel="noreferrer">Modellseite öffnen</a></p>` : "") +
      werte([["Ordner", `${p.kategorie} › ${p.name}`]]) +
      `<ul class="i-dateien">${p.dateien.filter(x => reiter() !== "dreimf" || /\.3mf$/i.test(x)).map(d => `<li class="${d === wahl.datei ? "aktiv" : ""}">${esc(d)}</li>`).join("")}</ul>`);
    ordne();
  }

  // Nur das gewählte Teil drucken, sonst alle Teile des Produkts.
  $("iWahl").addEventListener("click", (e) => {
    const d = e.target.closest("[data-iorca]")?.dataset.iorca;
    const p = wahl && Dateien.produkt(wahl.kat, wahl.prod);
    if (!p) return;
    if (d) {
      // Sind Häkchen gesetzt, gehen alle markierten zusammen auf die Platte.
      const viele = reiter() === "dateien" ? Dateien.markierteTeile() : [];
      guard(() => Dateien.orca(d, viele.length ? viele : (wahl.datei ? [wahl.datei] : p.dateien).map(x => `${p.kategorie}/${p.name}/${x}`)));
    }
    else if (e.target.closest("[data-i3d]")) {
      const datei = wahl.datei ?? p.dateien.find(x => /\.stl$/i.test(x)) ?? p.dateien.find(x => /\.3mf$/i.test(x));
      if (datei) guard(() => Dateien.ansicht(`/api/3d/netz?pfad=${encodeURIComponent(`${p.kategorie}/${p.name}/${datei}`)}`, datei));
    }
    else if (e.target.closest("[data-i3e]")) {
      const datei = wahl.datei ?? p.dateien.find(x => /\.stl$/i.test(x)) ?? p.dateien.find(x => /\.3mf$/i.test(x));
      if (datei) guard(() => imEditorOeffnen(`${p.kategorie}/${p.name}/${datei}`));
    }
    else if (e.target.closest("[data-ibau]")) {
      const datei = wahl.datei ?? p.dateien.find(x => /\.stl$/i.test(x)) ?? p.dateien.find(x => /\.3mf$/i.test(x));
      if (datei) guard(() => Dateien.aendere(`${p.kategorie}/${p.name}/${datei}`));
    }
    else if (e.target.closest("[data-ipin]")) guard(() => Dateien.vormerken(`${p.kategorie}/${p.name}`));
    else if (e.target.closest("[data-istern]")) guard(() => Dateien.stern(`${p.kategorie}/${p.name}`));
    else if (e.target.closest("[data-itags]")) guard(() => Dateien.schlagworte(`${p.kategorie}/${p.name}`));
    else if (e.target.closest("[data-iweg]")) guard(async () => { await Dateien.entferne([p.kategorie, p.name, wahl.datei].filter(Boolean).join("/")); if (reiter() === "dreimf") { await Dateien.dreimf(); wahl = null; zeigeWahl(); } });
    else if (e.target.closest("[data-ilesen]")) guard(() => Dateien.lies(`${p.kategorie}/${p.name}/${e.target.closest("[data-ilesen]").dataset.ilesen}`));
  });

  function merkeKarte(k) {
    const bild = k.querySelector("img[src]");
    const [kat, prod] = k.dataset.datei ? Dateien.offen() : [k.dataset.kat, k.dataset.prod];
    wahl = prod ? { kat, prod, datei: k.dataset.datei, titel: k.querySelector("b")?.textContent ?? "", bild: bild?.src, foto: bild?.classList.contains("echtfoto") } : null;
  }
  function markiere(el) {
    document.querySelectorAll(".gewaehlt").forEach(x => x.classList.remove("gewaehlt"));
    el.classList.add("gewaehlt");
  }

  function oeffneOrdner(name, versuch = 0) {
    showTab("dateien");
    document.querySelector('#d3Pfad [data-ebene="0"]')?.click();
    const k = [...document.querySelectorAll("#d3Liste [data-kat]:not([data-prod])")].find(x => x.dataset.kat === name);
    if (k) k.click();
    else if (versuch < 10) setTimeout(() => oeffneOrdner(name, versuch + 1), 200);
  }

  document.querySelector("nav.tabs").addEventListener("click", () => { wahl = null; zeigeProjekt(""); zeichne(); });

  // Erfassungsphase: die Karte wird gelesen, bevor der Reiter sie neu zeichnet.
  document.addEventListener("click", (e) => {
    const z = e.target.closest("[data-ordner],[data-geraet],[data-reiter]");
    if (z?.dataset.ordner) return oeffneOrdner(z.dataset.ordner);
    if (z?.dataset.geraet) { showTab(z.dataset.geraet === "esp" ? "werkzeuge" : "drucker"); if (z.dataset.geraet === "drucker") [...document.querySelectorAll("#drWahl button")].find(b => b.dataset.name === z.dataset.name)?.click(); wahl = null; return zeichne(); }
    if (z?.dataset.reiter) {
      wahl = null;
      showTab(z.dataset.reiter);
      zeichne();
      if (z.dataset.drucker) [...document.querySelectorAll("#drWahl button")].find(b => b.dataset.name === z.dataset.drucker)?.click();
      return;
    }
    const karte = e.target.closest(".d3-karte:not(.proj-karte)");
    if (!karte) return;
    merkeKarte(karte); markiere(karte); zeigeWahl();
  }, true);

  async function holeDrucker() {
    try { drucker = await api("/api/drucker"); zeichne(); } catch {}
    setTimeout(holeDrucker, 4000);
  }
  async function holeRest() {
    try { esps = await api("/api/esphome"); zeichne(); } catch {}
    try {
      const d = await api("/api/3d/liste");
      ordner = {};
      for (const p of d.produkte) ordner[p.kategorie] = (ordner[p.kategorie] ?? 0) + 1;
      zeichne();
    } catch {}
    setTimeout(holeRest, 60000);
  }
  zeichne(); holeDrucker(); holeRest();
})();
