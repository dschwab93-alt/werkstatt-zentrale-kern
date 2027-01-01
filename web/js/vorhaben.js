// Reiter „Projekte“: Projekte, Teileliste mit Maßen, Suche und Auswahl je Teil.
const Vorhaben = (() => {
  let daten = { projekte: [] };
  const offen = {};      // Teil-ID -> gezeigte Suchart
  const fehler = {};     // Teil-ID -> Meldung der letzten Suche
  const bestand = {};    // Projekt-ID -> was schon in der 3D-Bibliothek liegt
  let auf = "";          // aufgeklapptes Teil
  const laeuft = new Set();
  const inhalte = {};    // Projekt-ID -> Dateien im Ordner
  const programme = {};  // Projekt-ID -> Adresse des Projektprogramms

  const senden = (was, body) => api(`/api/vorhaben/${was}`, { method: "POST", body });
  const aktuell = () => daten.projekte.find(p => p.id === store.get("vhProjekt")) ?? daten.projekte.find(p => !p.erledigt) ?? daten.projekte[0];
  const link = (url, text) => /^https?:\/\//i.test(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text);

  const MB = (n) => n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`;
  const dateiUrl = (p, pfad) => `/api/vorhaben/datei/${p.id}/${pfad.split("/").map(encodeURIComponent).join("/")}`;

  // Digitale Mappe je Projekt: Programm, Unterlagen, Druckteile, Teileliste – immer ein Blatt offen.
  const titel = (pfad) => pfad.split("/").pop().replace(/\.[a-z0-9]+$/i, "").replace(/^Werkbank-Bauheft.*/i, "Bauheft Regal")
    .replace(/ \d{3}\.\d{3}\.\d{2}$/, "").replace(/^layout$/i, "Schubladen-Layout");

  function blaetter(p) {
    const i = inhalte[p.id] ?? { dateien: [], programm: false };
    const liste = i.programm ? [{ id: "5s", name: "Werkstatt 5S", url: programme[p.id] }] : [];
    for (const d of i.dateien.filter(d => /\.(pdf|png|jpe?g)$/i.test(d.pfad))) liste.push({ id: d.pfad, name: titel(d.pfad), url: dateiUrl(p, d.pfad) });
    if (i.dateien.some(d => /\.(stl|3mf)$/i.test(d.pfad)) || p.bibliothek?.length) liste.push({ id: "druck", name: "Druckteile" });
    const selbst = p.teile.filter(t => t.selbst).length;
    if (selbst) liste.push({ id: "vor", name: `Vorschläge (${selbst})` });
    liste.push({ id: "box", name: "Box nach Maß" });
    liste.push({ id: "teile", name: `Teileliste (${p.teile.length})` });
    return liste;
  }

  // Ordner aus der 3D-Bibliothek, die zum Projekt gehören.
  let bib = null;
  const bibLaden = async () => { bib = (await api("/api/3d/liste")).produkte; };
  function ausBibliothek(p) {
    if (p.bibliothek?.length && !bib) guard(async () => { await bibLaden(); zeigen(); });
    return (p.bibliothek ?? []).map(o => {
      const prod = bib?.find(x => `${x.kategorie}/${x.name}` === o);
      const l = (prod?.dateien ?? []).filter(f => /\.(stl|3mf)$/i.test(f));
      return `<div class="reihe"><b>${esc(o.split("/").pop())}</b><span class="small muted">${l.length} Dateien</span><button data-a="bibWeg" data-pfad="${esc(o)}">Aus dem Projekt nehmen</button></div>
        <div class="vh-raster">${l.map(f => `<button class="vh-zeile vh-modell" data-a="stl" data-datei="${esc(`${o}/${f}`)}">
          <span class="vh-bild"><img data-stl="/api/3d/netz?pfad=${encodeURIComponent(`${o}/${f}`)}" alt=""></span>
          <b>${esc(titel(f))}</b><span class="small muted">${esc(f.split(".").pop().toUpperCase())}</span></button>`).join("")}</div>`;
    }).join("");
  }

  let boxTeil = "";  // Teil, dessen Maße vorausgefüllt werden
  const boxFelder = [["breite", "Breite außen (mm)", 160], ["tiefe", "Tiefe außen (mm)", 110], ["hoehe", "Höhe (mm)", 60],
    ["quer", "Fächer nebeneinander", 1], ["laengs", "Fächer hintereinander", 1], ["wand", "Wand (mm)", 1.2], ["boden", "Boden (mm)", 1]];
  function boxBlatt(p) {
    const t = p.teile.find(x => x.id === boxTeil);
    const mass = (t?.masse.match(/\d+/g) ?? []).map(Number);
    return `<div class="vh-box"><label>Für welches Teil?<select id="boxWahl"><option value="">Eigene Box</option>${p.teile.filter(x => x.ikea && !/^1-/.test(x.name)).map(x => `<option value="${x.id}" ${x === t ? "selected" : ""}>${esc(x.name.slice(5))} · ${esc(x.masse)}</option>`).join("")}</select></label>
      <label>Name<input id="box_name" value="${esc(t ? t.name.slice(5) : "Box")}"></label>
      ${boxFelder.map(([k, text, wert], i) => `<label>${text}<input id="box_${k}" type="number" step="0.1" value="${i < 3 ? mass[i] ?? wert : wert}"></label>`).join("")}
      <div class="reihe"><button class="primary" data-a="boxNeu">STL erzeugen</button><button data-a="prompt">CAD-Prompt kopieren</button></div>
      <p class="small muted">Die STL landet unter „Druckteile“ → Eigene Boxen. Bis 250 mm passt sie auf beide Drucker, bis 300 mm nur auf Drucker2.</p></div>`;
  }

  function druckteile(p) {
    const gruppen = {};
    for (const d of (inhalte[p.id]?.dateien ?? []).filter(d => /\.(stl|3mf)$/i.test(d.pfad))) (gruppen[d.pfad.split("/").slice(0, -1).join("/")] ??= []).push(d);
    return `<div class="reihe"><button class="primary" data-a="bibDazu">+ Aus meiner 3D-Bibliothek hinzufügen</button></div>` + ausBibliothek(p) + Object.entries(gruppen).map(([g, l]) => `<div class="reihe"><b>${esc(g.replace(/\/STL$/i, "") || "Projektordner")}</b><button data-a="uebernehmen" data-pfad="${esc(g || ".")}">In 3D-Bibliothek</button></div>
      <div class="vh-raster">${l.map(d => `<button class="vh-zeile vh-modell" data-a="oeffnen" data-pfad="${esc(d.pfad)}" title="Ansehen und bearbeiten">
        <span class="vh-bild"><img data-stl="/api/vorhaben/netz/${p.id}/${d.pfad.split("/").map(encodeURIComponent).join("/")}" alt=""></span>
        <b>${esc(titel(d.pfad))}</b><span class="small muted">${esc(d.pfad.split(".").pop().toUpperCase())}</span></button>`).join("")}</div>`).join("");
  }

  // Vorschaubilder der Modelle nacheinander zeichnen, je Datei nur einmal.
  const vorschau = new Map();
  let kette = Promise.resolve();
  function bilderZeichnen() {
    for (const img of $("vhRest").querySelectorAll("img[data-stl]:not([src])")) {
      const url = img.dataset.stl;
      if (!vorschau.has(url)) vorschau.set(url, kette = kette.then(async () => {
        const r = await fetch(url);
        return r.ok ? Dateien.zeichne(await r.arrayBuffer()) : "";
      }).catch(() => ""));
      vorschau.get(url).then((bild) => { if (bild) img.src = bild; });
    }
  }

  // Der Rahmen steht in einem eigenen Bereich, damit er beim Neuzeichnen nicht neu lädt.
  function rahmen(blatt) {
    const feld = $("vhProg"), url = blatt?.url ?? "";
    if (feld.dataset.url === url) return;
    feld.dataset.url = url;
    feld.innerHTML = url ? `<iframe id="vhRahmen" src="${esc(url)}" title="${esc(blatt.name)}"></iframe>` : "";
  }

  async function ordnerLesen(p) {
    if (!p?.ordner || inhalte[p.id]) return;
    inhalte[p.id] = await api(`/api/vorhaben/inhalt/${p.id}`);
    if (inhalte[p.id].programm) programme[p.id] = (await senden("programm", { pid: p.id })).url;
    zeigen();
  }

  function zeigen() {
    const p = aktuell();
    const sortiert = [...daten.projekte].sort((a, b) => a.erledigt - b.erledigt || a.name.localeCompare(b.name, "de"));
    $("vhListe").innerHTML = sortiert.map(x => `<button data-p="${x.id}" class="${x === p ? "aktiv" : ""}${x.erledigt ? " vh-fertig" : ""}">${x.erledigt ? "✓ " : ""}${esc(x.name)}</button>`).join("");
    const alle = p ? blaetter(p) : [];
    const blatt = alle.find(b => b.id === (p && store.get("vhBlatt-" + p.id))) ?? alle[0];
    $("vhKopf").innerHTML = !p ? "<p>Noch keine Projekte. Neu anlegen oder aus den Projektordnern einlesen.</p>" :
      `<div class="reihe"><h2>${esc(p.name)}</h2><label><input type="checkbox" id="vhErledigt" ${p.erledigt ? "checked" : ""}> erledigt</label></div>
       <div class="reihe vh-mappe">${alle.map(b => `<button data-a="blatt" data-blatt="${esc(b.id)}" class="${b === blatt ? "active" : ""}">${esc(b.name)}</button>`).join("")}</div>`;
    rahmen(blatt);
    $("vhRest").innerHTML = !blatt ? "" : blatt.id === "box" ? boxBlatt(p) : blatt.id === "druck" ? druckteile(p) : blatt.id === "vor" ? Teileliste.vorschlaege(p.teile, (t) => ({ laeuft: laeuft.has(t.id), fehler: fehler[t.id], bestand: bestand[p.id] ?? {} }), store.get("vhVor")) : blatt.id !== "teile" ? "" :
      Teileliste.html(p.teile, (t) => ({ offen: auf === t.id, art: offen[t.id], laeuft: laeuft.has(t.id), fehler: fehler[t.id], bestand: bestand[p.id] ?? {} }));
    bilderZeichnen();
    if ($("boxWahl")) $("boxWahl").onchange = (e) => { boxTeil = e.target.value; zeigen(); };
    guard(() => ordnerLesen(p));
  }

  async function teilDialog(p, t) {
    const r = await dialog(t ? "Teil ändern" : "Neues Teil", [
      { key: "name", label: "Teil", type: "text", value: t?.name ?? "" },
      { key: "masse", label: "Maße (z. B. 210 × 145 × 90 mm)", type: "text", value: t?.masse ?? "" },
      { key: "begriff", label: "Suchbegriff (leer = automatisch)", type: "text", value: t?.begriff ?? "" },
    ], "Speichern");
    if (!r?.name.trim()) return;
    daten = await senden("teil", { pid: p.id, tid: t?.id ?? "", ...r });
    zeigen();
  }

  async function bestandLesen(p) {
    bestand[p.id] = await senden("bestand", { pid: p.id });
    zeigen();
  }

  async function suchen(p, tid, art) {
    laeuft.add(tid); delete fehler[tid]; zeigen();
    try { daten = await senden("suchen", { pid: p.id, tid, art }); await bestandLesen(p); }
    catch (e) { fehler[tid] = "Suche fehlgeschlagen: " + e.message; }
    finally { laeuft.delete(tid); zeigen(); }
  }

  // Suchart zeigen: suchen, falls noch nie gesucht, sonst fehlende Bilder nachholen.
  async function artZeigen(p, t, art) {
    offen[t.id] = art;
    if (!t.such[art]) return laeuft.has(t.id) ? zeigen() : suchen(p, t.id, art);
    zeigen();
    if (t.such[art].treffer.some(x => !x.bild && !x.geprueft)) { daten = await senden("bilder", { pid: p.id, tid: t.id, art }); zeigen(); }
  }

  const bereich1 = (t) => t.name.startsWith("1-");

  async function klick(e) {
    const b = e.target.closest("[data-a]"), p = aktuell();
    if (!b || !p) return;
    const tid = b.closest("[data-teil]")?.dataset.teil, t = p.teile.find(x => x.id === tid);
    const { a, art, url, pfad, seite } = b.dataset;
    if (a === "seite") return window.pywebview ? surfe(url) : window.open(url);
    if (a === "selbst" || a === "selbstweg") {
      daten = await senden("selbst", { pid: p.id, tid, an: a === "selbst" });
      if (a === "selbstweg") return zeigen();
      store.set("vhBlatt-" + p.id, "vor"); store.set("vhVor", tid); zeigen();
      const teil = aktuell().teile.find(x => x.id === tid);
      // Alte Ergebnisse (leer oder ohne Maßprüfung) gleich neu suchen.
      return teil.such.druck?.treffer.some(x => "passt" in x) ? artZeigen(aktuell(), teil, "druck") : suchen(aktuell(), tid, "druck");
    }
    if (a === "bibDazu") {
      await bibLaden();
      const r = await dialog("Zum Projekt hinzufügen", [{ key: "ordner", label: "Aus der 3D-Bibliothek", type: "select", value: "",
        options: bib.map(x => ({ value: `${x.kategorie}/${x.name}`, label: `${x.name} (${x.kategorie})` })).sort((x, y) => x.label.localeCompare(y.label, "de")) }], "Hinzufügen");
      if (!r?.ordner) return;
      daten = await senden("bibliothek", { pid: p.id, ordner: r.ordner }); return zeigen();
    }
    if (a === "bibWeg") { daten = await senden("bibliothek", { pid: p.id, ordner: pfad, an: false }); return zeigen(); }
    if (a === "box") { boxTeil = tid; store.set("vhBlatt-" + p.id, "box"); return zeigen(); }
    if (a === "prompt" || a === "boxNeu") {
      const w = (k) => tid ? undefined : $("box_" + k)?.value;
      const mass = (t?.masse.match(/\d+/g) ?? []).map(Number);
      const [bb, tt, hh] = tid ? mass : [w("breite"), w("tiefe"), w("hoehe")];
      const name = tid ? t.name.slice(5) : w("name");
      if (a === "prompt") {
        await navigator.clipboard.writeText(`Erstelle als STL und STEP eine druckbare offene Aufbewahrungsbox „${name}“. Außenmaß ${bb} x ${tt} x ${hh} mm (Breite x Tiefe x Höhe), Wand 1,2 mm, Boden 1 mm, oben offen. Ohne Stützmaterial druckbar, Druckbett höchstens 300 x 300 mm.`);
        return toast("CAD-Prompt kopiert – im Chat einfügen");
      }
      daten = await senden("box", { pid: p.id, ...Object.fromEntries(["name", ...boxFelder.map(f => f[0])].map(k => [k, $("box_" + k).value])) });
      bib = null; store.set("vhBlatt-" + p.id, "druck"); zeigen();
      const gross = Math.max(Number(bb), Number(tt));
      return toast(gross > 300 ? "Erzeugt – größer als jedes Druckbett (300 mm)!" : gross > 250 ? "Erzeugt – passt nur auf Drucker2 (300 × 300)." : "Box erzeugt, steht unter Druckteile.", gross > 250);
    }
    if (a === "vorwahl") { store.set("vhVor", b.dataset.id); return zeigen(); }
    if (a === "blatt") { store.set("vhBlatt-" + p.id, b.dataset.blatt); return zeigen(); }
    if (a === "oeffnen") {
      const r = await senden("dateioeffnen", { pid: p.id, pfad });
      if (r.extern) Dateien.extern(r.extern);
      return;
    }
    if (a === "uebernehmen") return toast((await senden("uebernehmen", { pid: p.id, pfad })).ziel);
    if (a === "teilNeu") return teilDialog(p);
    if (a === "bearbeiten") return teilDialog(p, t);
    if (a === "haken") { daten = await senden("haken", { pid: p.id, tid, erledigt: b.checked }); return zeigen(); }
    if (a === "weg") {
      if (!confirm(`Teil „${t.name}“ aus der Liste löschen? Deine Dateien bleiben.`)) return;
      daten = await senden("teilweg", { pid: p.id, tid }); return zeigen();
    }
    if (a === "auf") {
      auf = auf === tid ? "" : tid;
      if (!auf) return zeigen();
      return artZeigen(p, t, offen[tid] ?? (bereich1(t) ? "kauf" : "druck"));
    }
    if (a === "art") return artZeigen(p, t, art);
    if (a === "loesen") { daten = await senden("zuordnen", { pid: p.id, tid, ordner: "" }); return bestandLesen(p); }
    if (a === "zuordnen") {
      const { produkte } = await api("/api/3d/liste");
      const r = await dialog(`Vorhandenes Modell für „${t.name}“`, [{ key: "ordner", label: "Aus der 3D-Bibliothek", type: "select", value: t.stl ?? "",
        options: produkte.map(x => ({ value: `${x.kategorie}/${x.name}`, label: `${x.name} (${x.kategorie})` })).sort((x, y) => x.label.localeCompare(y.label, "de")) }], "Zuordnen");
      if (!r?.ordner) return;
      daten = await senden("zuordnen", { pid: p.id, tid, ordner: r.ordner }); return bestandLesen(p);
    }
    if (a === "stl") {  // ein Klick: rechts Auswahl mit Orca; Doppelklick: 3D-Ansicht
      if (e.detail > 1) return Dateien.ansicht(`/api/3d/netz?pfad=${encodeURIComponent(b.dataset.datei)}`, b.dataset.datei.split("/").pop());
      const [kat, prod, ...rest] = b.dataset.datei.split("/");
      return waehleTeil(kat, prod, rest.join("/"), b);
    }
    if (a === "stlAendern") { showTab("dateien"); await Dateien.load(); return Dateien.aendere(b.dataset.datei); }
    if (a === "trefferweg") { daten = await senden("trefferweg", { pid: p.id, tid, art, url }); return zeigen(); }
    if (a === "suchen") return suchen(p, tid, art);
    if (a === "waehlen") {
      b.disabled = true;
      try {
        const r = await senden("waehlen", { pid: p.id, tid, art, url });
        daten = r.daten; toast(r.ziel);
      } finally { b.disabled = false; }
      zeigen();
    }
  }

  async function load() {
    for (const id in inhalte) delete inhalte[id];
    await guard(async () => {
      daten = await api("/api/vorhaben"); zeigen();
      const p = aktuell(); if (p) bestandLesen(p).catch(() => {});
      if (daten.projekte.some(p => p.ordner && !p.stueckliste)) { daten = await senden("einlesen", {}); zeigen(); }
    });
  }

  function init() {
    const root = $("tab-vorhaben");
    root.innerHTML = `<div class="reihe"><button id="vhNeu">+ Projekt</button><button id="vhEinlesen">Projektordner einlesen</button></div>
      <div id="vhRoot"><div id="vhListe"></div><div id="vhInhalt"><div id="vhKopf"></div><div id="vhProg"></div><div id="vhRest"></div></div></div>`;
    $("vhNeu").onclick = () => guard(async () => {
      const r = await dialog("Neues Projekt", [{ key: "name", label: "Name", type: "text", value: "" }], "Anlegen");
      if (!r?.name.trim()) return;
      daten = await senden("neu", r);
      store.set("vhProjekt", daten.projekte.at(-1).id); zeigen();
    });
    $("vhEinlesen").onclick = () => guard(async () => { daten = await senden("einlesen", {}); zeigen(); }, "Eingelesen");
    $("vhListe").onclick = (e) => { const b = e.target.closest("[data-p]"); if (b) { store.set("vhProjekt", b.dataset.p); zeigen(); guard(() => bestandLesen(aktuell())); } };
    $("vhInhalt").onclick = (e) => guard(() => klick(e));
    $("vhInhalt").onchange = (e) => {
      if (e.target.id === "vhErledigt") guard(async () => { daten = await senden("haken", { pid: aktuell().id, erledigt: e.target.checked }); zeigen(); });
    };
  }
  return { init, load };
})();
