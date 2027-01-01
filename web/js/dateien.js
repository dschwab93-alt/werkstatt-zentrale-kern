// 3D-Dateien: ziehen, prüfen, einsortieren; darunter die Bibliothek mit Vorschaubildern.
const Dateien = (() => {
  let daten = { produkte: [], kategorien: [] };
  let merk = {}, drucke = {};   // Schlagwörter/Stern und Druckhistorie je "Kategorie/Produkt"
  const rel = (p) => `${p.kategorie}/${p.name}`;
  const post = (was, body) => api(`/api/3d/${was}`, { method: "POST", body });
  const optionen = (liste, wahl, leer) => `<option value="">${leer}</option>` +
    liste.map(k => `<option${k === wahl ? " selected" : ""}>${esc(k)}</option>`).join("");

  async function load() {
    daten = await api("/api/3d/liste");
    $("d3Produkte").innerHTML = daten.produkte.map(p => `<option value="${esc(p.name)}">`).join("");
    zeige();
    // Historie kommt von den Druckern und darf die Liste nicht aufhalten.
    api("/api/3d/extras").then(x => { merk = x.merk; drucke = x.drucke; filterListe(); zeige(); }).catch(() => {});
  }

  /** STL ohne Zusatzbibliothek zeichnen: Flächen von hinten nach vorn. */
  function punkteAus(buf) {
    const v = new DataView(buf);
    const n = buf.byteLength > 84 ? v.getUint32(80, true) : 0;
    let punkte = [];
    if (84 + 50 * n === buf.byteLength) {
      for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) punkte.push(v.getFloat32(96 + 50 * i + 4 * k, true));
    } else {
      for (const m of new TextDecoder().decode(buf).matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) punkte.push(+m[1], +m[2], +m[3]);
    }
    return punkte;
  }

  function male(c, punkte, dreh = .6, neig = 1.05, zoom = 1, schritt = 1) {
    const ca = Math.cos(dreh), sa = Math.sin(dreh), cb = Math.cos(neig), sb = Math.sin(neig);
    const min = [Infinity, Infinity], max = [-Infinity, -Infinity], tris = [];
    for (let i = 0; i + 9 <= punkte.length; i += 9 * schritt) {
      const t = [0, 3, 6].map(o => {
        const [x, y, z] = punkte.slice(i + o, i + o + 3);
        const u = x * ca - y * sa, w = x * sa + y * ca;
        const p = [u, -(w * cb + z * sb), -w * sb + z * cb];
        for (let d = 0; d < 2; d++) { min[d] = Math.min(min[d], p[d]); max[d] = Math.max(max[d], p[d]); }
        return p;
      });
      tris.push(t);
    }
    tris.sort((a, b) => (a[0][2] + a[1][2] + a[2][2]) - (b[0][2] + b[1][2] + b[2][2]));
    const g = c.getContext("2d"), s = zoom * Math.min(c.width * .92 / (max[0] - min[0] || 1), c.height * .9 / (max[1] - min[1] || 1));
    g.clearRect(0, 0, c.width, c.height);
    for (const [a, b, d] of tris) {
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
      const nx = u[1] * w[2] - u[2] * w[1], ny = u[2] * w[0] - u[0] * w[2], nz = u[0] * w[1] - u[1] * w[0];
      const h = Math.round(70 + 150 * Math.abs(.3 * nx - .4 * ny + .86 * nz) / (Math.hypot(nx, ny, nz) || 1));
      g.fillStyle = g.strokeStyle = `rgb(${h},${h},${h + 8})`;
      g.beginPath();
      for (const p of [a, b, d]) g.lineTo(c.width / 2 + (p[0] - (min[0] + max[0]) / 2) * s, c.height / 2 + (p[1] - (min[1] + max[1]) / 2) * s);
      g.closePath(); g.fill(); g.stroke();
    }
  }

  function zeichne(buf) {
    const c = document.createElement("canvas"); c.width = 400; c.height = 300;
    male(c, punkteAus(buf));
    return c.toDataURL();
  }

  /** Drehbare 3D-Ansicht: ziehen dreht, Mausrad zoomt. */
  async function ansicht(quelle, titel, fremd) {
    const r = await fetch(quelle);
    if (!r.ok) throw new Error((await r.json()).error);
    const punkte = punkteAus(await r.arrayBuffer());
    const d = document.createElement("dialog");
    d.className = "d3-ansicht";
    d.innerHTML = `<div class="row"><b>${esc(titel)}</b><span class="muted">ziehen = drehen · Mausrad = Zoom</span>${fremd ? `<button data-a="bearbeiten">Bearbeiten</button>` : ""}<button data-a="zu">Schließen</button></div><canvas width="900" height="620"></canvas>`;
    document.body.append(d);
    const c = d.querySelector("canvas");
    let dreh = .6, neig = 1.05, zoom = 1, letzte = null, offen = false;
    const grob = Math.max(1, Math.ceil(punkte.length / 9 / 25000));   // beim Drehen weniger Dreiecke
    const neu = (schritt = 1) => {
      if (offen) return;
      offen = true;
      requestAnimationFrame(() => { offen = false; male(c, punkte, dreh, neig, zoom, schritt); });
    };
    c.onpointerdown = (e) => { letzte = [e.clientX, e.clientY]; c.setPointerCapture(e.pointerId); };
    c.onpointermove = (e) => {
      if (!letzte) return;
      dreh += (e.clientX - letzte[0]) * .01; neig += (e.clientY - letzte[1]) * .01;
      letzte = [e.clientX, e.clientY];
      neu(grob);
    };
    c.onpointerup = () => { letzte = null; setTimeout(neu, 30); };
    c.onwheel = (e) => { e.preventDefault(); zoom *= e.deltaY < 0 ? 1.15 : 1 / 1.15; neu(); };
    d.querySelector("[data-a=zu]").onclick = () => d.close();
    if (fremd) d.querySelector("[data-a=bearbeiten]").onclick = () => guard(async () => {
      const { datei } = await post("extern-uebernehmen", { pfad: fremd });
      d.close(); showTab("dateien"); await load(); await aendere(datei);
    });
    d.onclose = () => d.remove();
    d.showModal();
    neu();
  }
  const extern = (pfad) => guard(() => ansicht(`/api/3d/extern?pfad=${encodeURIComponent(pfad)}`, pfad.split(/[\\/]/).pop(), pfad));

  // Bilder erst laden, wenn die Karte sichtbar wird, und nacheinander.
  const fertig = {}, fotos = new Set();
  let kette = Promise.resolve();
  async function hole(img) {
    const u = img.dataset.url;
    if (!fertig[u]) {
      const r = await fetch(u);
      const art = r.headers.get("Content-Type") || "";
      if (/jpeg|webp/.test(art)) fotos.add(u);
      if (art.startsWith("image/")) fertig[u] = URL.createObjectURL(await r.blob());
      else {
        fertig[u] = zeichne(await r.arrayBuffer());
        if (r.headers.get("Content-Type") !== "application/octet-stream") post("merken", { rel: new URL(u, location.href).searchParams.get("pfad"), png: fertig[u] }).catch(() => {});
      }
    }
    img.classList.toggle("echtfoto", fotos.has(u));
    img.src = fertig[u];
  }
  const beobachter = new IntersectionObserver((eintraege) => {
    for (const e of eintraege.filter(x => x.isIntersecting)) {
      beobachter.unobserve(e.target);
      kette = kette.then(() => e.target.isConnected && hole(e.target)).catch(() => {});
    }
  });

  let ordner = [];   // [] = Kategorien, [Kategorie] = Produkte, [Kategorie, Produkt] = Dateien
  const knoepfe = `<div class="d3-orca">${["Drucker1", "Drucker2"].map(d => `<button class="primary" data-orca="${d}">Orca ${d}</button>`).join("")}</div>`;

  const url = (p, datei) => `/api/3d/bild?pfad=${encodeURIComponent(`${p.kategorie}/${p.name}/${datei}`)}`;
  const bild = (u, klasse = "d3-bild") => `<img class="${klasse}" alt="" ${u ? `data-url="${esc(u)}"` : ""}>`;
  const anzahl = (n, ein, viele) => `${n} ${n === 1 ? ein : viele}`;
  const loesch = `<button class="d3-weg" data-weg title="Löschen (Papierkorb)">🗑</button>`;
  const karte = (attr, kopf, titel, unten) =>
    `<div class="karte d3-karte" ${attr}>${/data-(prod|datei)=/.test(attr) ? `<input type="checkbox" class="d3-mark" title="Markieren">` : ""}${kopf}<div class="d3-text"><b>${esc(titel)}</b>${unten}</div></div>`;

  function gehe(neu) { ordner = neu; $("d3Suche").value = ""; zeige(); $("tab-dateien").querySelector(".page").scrollTop = 0; }

  // Vorschaubild eines Produkts: selbst gewählt oder automatisch die erste Datei.
  const titelbild = (p) => p.vorschau ? `${url(p, ".vorschau.png")}&v=${p.vorschau}` : p.bild && url(p, p.bild);
  const alsPng = async (quelle) => {
    const img = new Image(); img.src = quelle; await img.decode();
    const c = document.createElement("canvas"), f = Math.min(1, 600 / Math.max(img.width, img.height));
    c.width = img.width * f; c.height = img.height * f;
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/png");
  };
  function vorschauWahl(p) {
    const d = document.createElement("dialog");
    d.className = "d3-wahl";
    d.innerHTML = `<h3>Welches Vorschaubild für „${esc(p.name)}“?</h3><div class="d3-wahlfeld">` +
      (p.foto ? `<button data-foto><img alt="" referrerpolicy="no-referrer" src="${esc(p.foto)}"><small>Foto der Modellseite</small></button>` : "") +
      p.dateien.filter(x => /\.(stl|3mf)$/i.test(x)).map(x => `<button data-bild>${bild(url(p, x), "")}<small>${esc(x.replace(/\.[^.]+$/, ""))}</small></button>`).join("") +
      `</div><div class="row"><label class="d3-eigen">📷 Eigenes Bild…<input type="file" accept="image/*" hidden></label><button data-auto>Automatisch</button><button data-zu>Abbrechen</button></div>`;
    document.body.append(d);
    const setze = (was) => guard(async () => { await post("vorschau", { kategorie: p.kategorie, produkt: p.name, ...was }); d.close(); await load(); });
    d.onclose = () => d.remove();
    d.onclick = (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.zu !== undefined) d.close();
      else if (b.dataset.auto !== undefined) setze({});
      else if (b.dataset.foto !== undefined) setze({ url: p.foto });
      else if (b.querySelector("img").src) guard(async () => setze({ png: await alsPng(b.querySelector("img").src) }));
    };
    d.querySelector("input").onchange = (e) => guard(async () => {
      const u = URL.createObjectURL(e.target.files[0]);
      await setze({ png: await alsPng(u) });
    });
    d.showModal();
    d.querySelectorAll("img[data-url]").forEach(img => { kette = kette.then(() => img.isConnected && hole(img)).catch(() => {}); });
  }

  function produktKarte(p) {
    return karte(`data-kat="${esc(p.kategorie)}" data-prod="${esc(p.name)}"`, bild(titelbild(p)), p.name,
      `<small>${anzahl(p.dateien.length, "Datei", "Dateien")}${marken(p)}</small>${knoepfe}${loesch}` +
      `<button class="d3-stern${merk[rel(p)]?.favorit ? " an" : ""}" data-stern title="Favorit">${merk[rel(p)]?.favorit ? "★" : "☆"}</button>`);
  }

  const marken = (p) => (merk[rel(p)]?.drucken ? " · 📌 will ich drucken" : "") + (drucke[rel(p)]?.oft ? " · 🔥 oft gedruckt" : "") + (merk[rel(p)]?.tags ?? []).map(t => ` · #${esc(t)}`).join("");
  async function merke(pfad, aenderung) {
    merk = await post("merkmal", { rel: pfad, ...aenderung });
    filterListe(); zeige(); document.dispatchEvent(new Event("d3merk"));
  }
  const stern = (pfad) => merke(pfad, { favorit: !merk[pfad]?.favorit });
  const vormerken = (pfad) => merke(pfad, { drucken: !merk[pfad]?.drucken });
  async function schlagworte(pfad) {
    const r = await dialog("Schlagwörter (mit Komma trennen)", [{ key: "tags", label: pfad.split("/")[1], value: (merk[pfad]?.tags ?? []).join(", ") }], "Speichern");
    if (r) await merke(pfad, { tags: r.tags.split(",") });
  }
  function filterListe() {
    const wahl = $("d3Filter").value;
    const tags = [...new Set(Object.values(merk).flatMap(e => e.tags))].sort((a, b) => a.localeCompare(b, "de"));
    $("d3Filter").innerHTML = `<option value="">Alle</option><option value="pin">📌 Will ich drucken</option><option value="fav">⭐ Favoriten</option><option value="oft">🔥 Oft gedruckt</option><option value="Drucker1">3MF Drucker1</option><option value="Drucker2">3MF Drucker2</option>` +
      tags.map(t => `<option value="#${esc(t)}">#${esc(t)}</option>`).join("");
    $("d3Filter").value = wahl;
    if ($("d3Filter").selectedIndex < 0) $("d3Filter").value = "";
  }
  const passt = (p, f) => f === "Drucker1" || f === "Drucker2" ? Object.values(p.drucker ?? {}).includes(f) : f === "pin" ? merk[rel(p)]?.drucken : f === "fav" ? merk[rel(p)]?.favorit : f === "oft" ? drucke[rel(p)]?.oft : merk[rel(p)]?.tags.includes(f.slice(1));
  // Einfache Bearbeitung; das Original bleibt, das Ergebnis liegt als neue Datei daneben.
  async function aendere(pfad) {
    const grad = ["0", "90", "180", "270"].map(g => ({ value: g, label: `${g}°` }));
    const r = await dialog(`Bearbeiten: ${pfad.split("/").pop()}`, [
      { key: "prozent", label: "Größe in %", type: "number", value: 100 },
      { key: "x", label: "Drehen um X", type: "select", value: "0", options: grad },
      { key: "y", label: "Drehen um Y", type: "select", value: "0", options: grad },
      { key: "z", label: "Drehen um Z", type: "select", value: "0", options: grad },
      { key: "spiegeln", label: "Spiegeln", type: "select", value: "", options: [{ value: "", label: "nein" }, { value: "x", label: "X" }, { value: "y", label: "Y" }, { value: "z", label: "Z" }] },
      { key: "teilen", label: "In Einzelkörper trennen", type: "select", value: "", options: [{ value: "", label: "nein" }, { value: "1", label: "ja" }] },
      { key: "schnitt", label: "Durchschneiden", type: "select", value: "", options: [{ value: "", label: "nein" }, { value: "z", label: "waagrecht (Z)" }, { value: "x", label: "senkrecht (X)" }, { value: "y", label: "senkrecht (Y)" }] },
      { key: "stelle", label: "Schnitt bei %", type: "number", value: 50 },
      { key: "repariert", label: "Netz reparieren", type: "select", value: "", options: [{ value: "", label: "nein" }, { value: "1", label: "ja" }] },
    ], "Als neue Datei speichern");
    if (!r) return;
    const erg = await post("bearbeiten", { rel: pfad, prozent: r.prozent, dreh: [+r.x, +r.y, +r.z], spiegeln: r.spiegeln, teilen: !!r.teilen, schnitt: r.schnitt, stelle: r.stelle, repariert: !!r.repariert });
    await load();
    toast(`Neu: ${erg.neu.join(", ")} (${erg.masse.join(" × ")} mm)`);
    const ordnerPfad = pfad.split("/").slice(0, 2);
    gehe(ordnerPfad);
    await ansicht(`/api/3d/netz?pfad=${encodeURIComponent(`${ordnerPfad.join("/")}/${erg.neu[0]}`)}`, erg.neu[0]);
  }
  const info = (kat, prod) => ({ merk: merk[`${kat}/${prod}`], druck: drucke[`${kat}/${prod}`] });

  async function doppelte() {
    toast("Suche doppelte Dateien…");
    const gruppen = await api("/api/3d/doppelt");
    if (!gruppen.length) return toast("Keine doppelten Dateien gefunden");
    const d = document.createElement("dialog");
    d.className = "d3-doppelt";
    d.innerHTML = `<h3>${gruppen.length} Gruppen mit gleichem Inhalt</h3><p class="muted">Angehakt = in den Papierkorb. Je Gruppe bleibt mindestens eine.</p>` +
      gruppen.map(g => `<fieldset>${g.map((x, i) => `<label><input type="checkbox" value="${esc(x)}"${i ? " checked" : ""}> ${esc(x)}</label>`).join("")}</fieldset>`).join("") +
      `<div class="row"><button class="gefahr" data-ja>🗑 Angehakte löschen</button><button data-nein>Abbrechen</button></div>`;
    document.body.append(d);
    d.onclose = () => d.remove();
    d.querySelector("[data-nein]").onclick = () => d.close();
    d.querySelector("[data-ja]").onclick = () => guard(async () => {
      if ([...d.querySelectorAll("fieldset")].some(f => !f.querySelector("input:not(:checked)"))) throw new Error("In jeder Gruppe muss eine Datei bleiben");
      const weg = [...d.querySelectorAll("input:checked")].map(x => x.value);
      d.close();
      try { for (const alt of weg) await post("entfernen", { alt }); }
      finally { await load(); }
    });
    d.showModal();
  }

  const groesse = (p) => Object.values(p.info ?? {}).reduce((s, i) => s + i[1], 0);
  function ordne(liste, name, zeit, mass) {
    const art = $("d3Sort")?.value;
    return [...liste].sort((a, b) => art === "neu" ? zeit(b) - zeit(a) : art === "gross" ? mass(b) - mass(a) : name(a).localeCompare(name(b), "de", { numeric: true }));
  }
  // Vorgemerkte Modelle stehen immer vorn.
  const produkte = (l) => ordne(l, (x) => x.name, (x) => x.erstellt, groesse).sort((a, b) => !!merk[rel(b)]?.drucken - !!merk[rel(a)]?.drucken);
  function zeige() {
    const q = $("d3Suche").value.toLowerCase();
    const [kat, prod] = ordner;
    const p = prod && daten.produkte.find(x => x.kategorie === kat && x.name === prod);
    if (prod && !p) ordner = [kat];
    let karten, info;
    const f = $("d3Filter").value;
    if (q || (f && !p)) {
      const t = daten.produkte.filter(x => `${x.name} ${x.kategorie} ${x.dateien.join(" ")} ${(merk[rel(x)]?.tags ?? []).join(" ")}`.toLowerCase().includes(q) && (!f || passt(x, f)));
      karten = produkte(t).map(produktKarte); info = anzahl(t.length, "Treffer", "Treffer");
    } else if (p) {
      karten = ordne(p.dateien, (d) => d, (d) => p.info?.[d]?.[0] ?? 0, (d) => p.info?.[d]?.[1] ?? 0).map(d => karte(`data-datei="${esc(d)}"`, bild(url(p, d)), d.replace(/\.[^.]+$/, ""),
        `<small>${esc(d.split(".").pop().toUpperCase())}${p.drucker?.[d] ? " · " + p.drucker[d] : ""}</small>${knoepfe}${loesch}`));
      info = anzahl(p.dateien.length, "Datei", "Dateien");
    } else if (kat) {
      const t = daten.produkte.filter(x => x.kategorie === kat);
      if (!t.length) ordner = [];
      karten = produkte(t).map(produktKarte); info = anzahl(t.length, "Produkt", "Produkte");
    } else {
      const gruppen = {};
      for (const x of daten.produkte) (gruppen[x.kategorie] ??= []).push(x);
      karten = Object.entries(gruppen).map(([k, t]) => karte(`data-kat="${esc(k)}"`,
        `<div class="d3-mosaik">${[0, 1, 2, 3].map(i => bild(t[i] && titelbild(t[i]), "")).join("")}</div>`,
        `📁 ${k}`, `<small>${anzahl(t.length, "Produkt", "Produkte")}</small>`));
      info = `${daten.produkte.length} Produkte in ${Object.keys(gruppen).length} Ordnern`;
    }
    $("d3Pfad").innerHTML = `<button data-ebene="0">🏠 Alle Ordner</button>` +
      (ordner[0] ? `›<button data-ebene="1">${esc(ordner[0])}</button>` : "") +
      (p ? `›<b>${esc(p.name)}</b><button data-was="ordner">📂 Alle Dateien</button>${p.anleitung ? `<button data-was="anleitung">📖 Aufbauanleitung</button>` : ""}<button data-was="stern">${merk[rel(p)]?.favorit ? "★ Favorit" : "☆ Favorit"}</button><button data-was="pin">${merk[rel(p)]?.drucken ? "📌 vorgemerkt" : "📌 Vormerken"}</button><button data-was="tags">🏷 Schlagwörter</button><button data-was="bild">🖼 Vorschaubild</button><button data-was="aendern">✏️ Ändern</button><button data-was="weg" class="gefahr">🗑</button><span class="muted">Alle Teile:</span>${knoepfe}` : "");
    $("d3Info").textContent = info;
    beobachter.disconnect();
    $("d3Liste").innerHTML = karten.join("");
    $("d3Liste").querySelectorAll("img[data-url]").forEach(img => beobachter.observe(img));
    zaehle();
  }

  // Mehrfachauswahl: Häkchen auf den Karten, gemeinsam in den Papierkorb.
  const markiert = () => [...$("d3Liste").querySelectorAll(".d3-mark:checked")].map(x => {
    const k = x.closest(".d3-karte");
    return k.dataset.datei ? `${ordner.join("/")}/${k.dataset.datei}` : `${k.dataset.kat}/${k.dataset.prod}`;
  });
  function zaehle() {
    const haken = $("d3Liste").querySelectorAll(".d3-mark"), n = markiert().length;
    $("d3Mehr").hidden = !haken.length;
    $("d3Alle").textContent = n && n === haken.length ? "☐ Nichts markieren" : "☑ Alle markieren";
    $("d3AlleWeg").hidden = !n;
    $("d3AlleWeg").textContent = `🗑 ${n} markierte löschen`;
    document.querySelectorAll("[data-zusammen]").forEach(x => {
      x.hidden = !n;
      x.textContent = `Orca ${x.dataset.zusammen}: ${n} markierte zusammen`;
    });
  }
  // Markierte Produkte bringen alle ihre Teile mit, markierte Dateien nur sich selbst.
  const markierteTeile = () => markiert().flatMap(pfad => {
    const [kat, prod, ...datei] = pfad.split("/");
    return datei.length ? [pfad] : teile(kat, prod);
  });
  function initMarken() {
    $("d3Liste").insertAdjacentHTML("beforebegin", `<div id="d3Mehr" class="row" hidden><button id="d3Alle"></button><button id="d3AlleWeg" class="gefahr" hidden></button>${["Drucker1", "Drucker2"].map(d => `<button class="primary" data-zusammen="${d}" hidden></button>`).join("")}</div>`);
    $("d3Mehr").addEventListener("click", (e) => { const d = e.target.closest("[data-zusammen]")?.dataset.zusammen; if (d) guard(() => oeffneOrca(d, markierteTeile())); });
    $("d3Liste").addEventListener("change", zaehle);
    $("d3Alle").onclick = () => {
      const haken = [...$("d3Liste").querySelectorAll(".d3-mark")], an = !haken.every(x => x.checked);
      haken.forEach(x => x.checked = an);
      zaehle();
    };
    $("d3AlleWeg").onclick = () => guard(async () => {
      const pfade = markiert();
      if (!await dialog(`${pfade.length} Einträge in den Papierkorb legen?`, [], "Weg damit")) return;
      try { for (const alt of pfade) await post("entfernen", { alt }); }
      finally { await load(); }
    });
  }

  async function oeffneOrca(drucker, pfade = []) {
    const modus = store.get("tab") === "dreimf" ? "projekt" : $("d3Modus").value;
    const erg = await post("orca", { drucker, pfade, modus });
    toast(`OrcaSlicer für ${drucker} wird gestartet…`);
    if (erg.meldung) melde(`⚙️ ${esc(erg.meldung)}`);
  }

  const teile = (kat, prod) => daten.produkte.find(x => x.kategorie === kat && x.name === prod)
    .dateien.map(d => `${kat}/${prod}/${d}`);

  async function aktion(was) {
    const [kat, prod] = ordner, pfad = ordner.join("/");
    if (was === "stern") return stern(pfad);
    if (was === "pin") return vormerken(pfad);
    if (was === "tags") return schlagworte(pfad);
    if (was === "bild") return vorschauWahl(daten.produkte.find(x => x.kategorie === kat && x.name === prod));
    if (was === "ordner") return post("oeffnen", { rel: pfad });
    if (was === "anleitung") return post("oeffnen", { rel: `${pfad}/Aufbauanleitung` });
    if (was === "aendern") {
      const r = await dialog("Produkt ändern", [
        { key: "produkt", label: "Name", value: prod },
        { key: "kategorie", label: "Ordner", type: "select", value: kat, options: daten.kategorien.map(k => ({ value: k, label: k })) },
      ], "Speichern");
      if (!r) return;
      await post("verschieben", { alt: pfad, kategorie: r.kategorie, produkt: r.produkt });
      ordner = [r.kategorie];
    } else {
      if (!await dialog(`„${prod}“ in den Papierkorb legen?`, [], "Weg damit")) return;
      await post("entfernen", { alt: pfad });
      ordner = [kat];
    }
    await load();
  }

  function melde(html) {
    const k = document.createElement("div");
    k.className = "karte d3-neu";
    k.innerHTML = `<span>${html}</span><button>OK</button>`;
    k.querySelector("button").onclick = () => k.remove();
    $("d3Eingang").append(k);
  }

  // Downloads aus dem eingebauten Browser (das Programmfenster schickt sie hierher).
  async function download(e) {
    await guard(async () => {
      if (e.hinweis && !e.id) return toast(e.hinweis);
      if (e.fehler) throw new Error(e.fehler);
      await load();
      showTab("dateien");
      frage(e);
    });
  }

  async function fertigAbgelegt(e, kategorie, produkt) {
    const erg = await post("ablegen", { ident: e.id, kategorie, produkt });
    await load();
    const k = document.createElement("div");
    k.className = "karte d3-neu";
    k.innerHTML = `<span>✅ <b>${esc(e.quelle)}</b> → ${esc(kategorie)} › ${esc(produkt)} (${erg.neu} neu${erg.doppelt ? `, ${erg.doppelt} schon vorhanden` : ""})</span>
      <button class="primary">Ansehen / ändern</button><button>OK</button>` +
      (e.umbenannt?.length ? `<small class="d3-hinweis">✏️ ${e.umbenannt.map(([a, b]) => `${esc(a)} → <b>${esc(b)}</b>`).join(", ")}</small>` : "") +
      (e.hinweis ? `<small class="d3-hinweis">⚠️ ${esc(e.hinweis)}</small>` : "");
    const [zeig, weg] = k.querySelectorAll("button");
    // Der Server säubert den Namen; deshalb die Liste befragen statt zu raten.
    const p = daten.produkte.find(x => x.kategorie === kategorie && x.name === produkt);
    zeig.onclick = () => gehe(p ? [kategorie, produkt] : [kategorie]);
    weg.onclick = () => k.remove();
    $("d3Eingang").append(k);
  }

  // Vor dem Ablegen immer nachfragen (29.12.2026): der Vorschlag ist vorausgewählt, entschieden wird per Klick.
  function frage(e) {
    const k = document.createElement("div");
    k.className = "karte d3-neu";
    const liste = `d3Ziel-${e.id}`;
    k.innerHTML = `<h3>${esc(e.quelle)}: Wo gehört das hin?</h3>
      <small class="d3-hinweis">${(e.dateien || []).map(esc).join(" · ")}</small>
      <select>${optionen(daten.kategorien, e.kategorie, "Ordner wählen…")}</select>
      <input list="${esc(liste)}" value="${esc(e.produkt)}" placeholder="Produktname"><datalist id="${esc(liste)}"></datalist>
      <button class="primary">Einsortieren</button>${e.analyse ? `<button data-fuer="Drucker1">Einsortieren + für Drucker1 anpassen</button><button data-fuer="Drucker2">Einsortieren + für Drucker2 anpassen</button>` : ""}${e.vorhanden ? "<button data-eigen>Eigener Ordner</button>" : ""}<button data-nein>Verwerfen</button>` +
      (e.vorhanden ? `<small class="d3-hinweis">Vorschlag ist der vorhandene Ordner „${esc(e.produkt)}“. Passt das nicht: „Eigener Ordner“.</small>` : "") +
      (e.hinweis ? `<small class="d3-hinweis">⚠️ ${esc(e.hinweis)}</small>` : "") +
      (e.analyse ? `<small class="d3-hinweis">🔍 ${esc(e.analyse)}<br>Anpassen heißt: dein Profil für den Drucker, dazu nur die Druckwerte des Erstellers. Orca öffnet sich.</small>` : "");
    const wahl = k.querySelector("select"), name = k.querySelector("input");
    const namen = () => (k.querySelector("datalist").innerHTML = daten.produkte.filter(p => p.kategorie === wahl.value)
      .map(p => `<option value="${esc(p.name)}"></option>`).join(""));
    wahl.onchange = namen;
    namen();
    k.querySelector(".primary").onclick = () => guard(async () => {
      await fertigAbgelegt(e, wahl.value, name.value);
      k.remove();
      // Gleich fragen, welches Bild die Kachel zeigen soll (nur wenn es etwas zu wählen gibt).
      const p = daten.produkte.find(x => x.kategorie === wahl.value && x.name === name.value.trim());
      if (p && !p.vorschau && (p.foto || p.dateien.length > 1)) vorschauWahl(p);
    });
    k.querySelectorAll("[data-fuer]").forEach(b => b.onclick = () => guard(async () => {
      const kat = wahl.value, prod = name.value.trim();
      await fertigAbgelegt(e, kat, prod);
      k.remove();
      const p = daten.produkte.find(x => x.kategorie === kat && x.name === prod);
      const mf = (p?.dateien || []).filter(d => e.dateien.includes(d) && d.toLowerCase().endsWith(".3mf"));
      if (!mf.length) return toast("Einsortiert – 3MF im Ordner anklicken und mit Orca öffnen.");
      const erg = await post("orca", { drucker: b.dataset.fuer, pfade: mf.map(d => `${kat}/${prod}/${d}`), modus: "ersteller" });
      toast(`OrcaSlicer für ${b.dataset.fuer} wird gestartet…`);
      if (erg.meldung) melde(`⚙️ ${esc(erg.meldung)}`);
    }));
    k.querySelector("[data-eigen]")?.addEventListener("click", () => { name.value = e.titel; name.focus(); });
    k.querySelector("[data-nein]").onclick = () => k.remove();
    $("d3Eingang").append(k);
    k.scrollIntoView({ block: "nearest" });
  }

  async function annehmen(dateien) {
    for (const f of dateien) {
      await guard(async () => {
        const r = await fetch(`/api/3d/eingang?name=${encodeURIComponent(f.name)}`, { method: "POST", body: f });
        const e = await r.json();
        if (!r.ok) throw new Error(e.error ?? `HTTP ${r.status}`);
        frage(e);
      });
    }
  }

  function init() {
    const zone = $("d3Zone"), seite = $("tab-dateien");
    initMarken();
    $("d3Neu").insertAdjacentHTML("beforebegin", `<select id="d3Filter" title="Favoriten, oft gedruckt, Schlagwörter"></select><button id="d3Doppelt">⧉ Doppelte</button><select id="d3Sort" title="Sortieren"><option value="name">Name</option><option value="neu">Erstellt (neueste zuerst)</option><option value="gross">Größe (größte zuerst)</option></select>`);
    $("d3Sort").value = store.get("d3Sort", "name");
    $("d3Sort").onchange = (e) => { store.set("d3Sort", e.target.value); zeige(); };
    filterListe();
    $("d3Filter").onchange = () => { ordner = []; zeige(); };
    $("d3Doppelt").onclick = () => guard(doppelte);
    $("d3Wahl").onchange = (e) => { annehmen([...e.target.files]); e.target.value = ""; };
    // Ablegen überall auf dem Reiter; sonst würde das Fenster die Datei selbst öffnen.
    window.addEventListener("dragover", (e) => e.preventDefault());
    window.addEventListener("drop", (e) => e.preventDefault());
    seite.addEventListener("dragover", () => zone.classList.add("ueber"));
    seite.addEventListener("dragleave", (e) => { if (!seite.contains(e.relatedTarget)) zone.classList.remove("ueber"); });
    seite.addEventListener("drop", (e) => { zone.classList.remove("ueber"); annehmen([...e.dataTransfer.files]); });
    $("d3Suche").oninput = zeige;
    $("d3Browser").onclick = () => surfe("https://three-drop.com/?w=b");
    $("d3Modus").value = localStorage.getItem("d3Modus") || "ersteller";
    $("d3Modus").onchange = (e) => localStorage.setItem("d3Modus", e.target.value);
    document.querySelectorAll("[data-leer]").forEach(x => x.onclick = () => guard(() => oeffneOrca(x.dataset.leer)));
    $("d3Pfad").onclick = (e) => guard(async () => {
      const b = e.target.closest("button");
      if (b?.dataset.orca) await oeffneOrca(b.dataset.orca, teile(...ordner));
      else if (b?.dataset.ebene) gehe(ordner.slice(0, +b.dataset.ebene));
      else if (b) await aktion(b.dataset.was);
    });
    $("d3Liste").onclick = (e) => guard(async () => {
      const k = e.target.closest(".d3-karte");
      if (!k || e.target.closest(".d3-mark")) return;
      if (e.target.closest("[data-stern]")) return stern(`${k.dataset.kat}/${k.dataset.prod}`);
      if (e.target.closest("[data-weg]")) {
        const pfad = k.dataset.datei ? `${ordner.join("/")}/${k.dataset.datei}` : `${k.dataset.kat}/${k.dataset.prod}`;
        if (!await dialog(`„${k.dataset.datei || k.dataset.prod}“ in den Papierkorb legen?`, [], "Weg damit")) return;
        await post("entfernen", { alt: pfad });
        return load();
      }
      const d = e.target.closest("[data-orca]")?.dataset.orca;
      if (d) await oeffneOrca(d, k.dataset.datei ? [`${ordner.join("/")}/${k.dataset.datei}`] : teile(k.dataset.kat, k.dataset.prod));
      else if (!k.dataset.datei && !k.dataset.prod) gehe([k.dataset.kat]);   // Ordner: ein Klick
      else if (k.dataset.prod && produkt(k.dataset.kat, k.dataset.prod).dateien.length > 1) gehe([k.dataset.kat, k.dataset.prod]);
    });
    // Produkte und Teile: ein Klick markiert (rechts "Auswahl"), Doppelklick öffnet.
    $("d3Liste").ondblclick = (e) => {
      const k = e.target.closest(".d3-karte[data-prod]");
      if (k && !e.target.closest("button, input")) gehe([k.dataset.kat, k.dataset.prod]);
    };
    $("d3Neu").onclick = () => guard(load);
  }

  async function entferne(pfad) {
    if (!await dialog(`„${pfad.split("/").pop()}“ in den Papierkorb legen?`, [], "Weg damit")) return;
    await post("entfernen", { alt: pfad });
    await load();
  }
  async function umbenennen(pfad) {
    const [kat, prod] = pfad.split("/");
    const r = await dialog("Umbenennen", [{ key: "produkt", label: "Name", value: prod }], "Speichern");
    if (!r?.produkt?.trim() || r.produkt === prod) return;
    await post("verschieben", { alt: pfad, kategorie: kat, produkt: r.produkt });
    await load();
  }
  async function einfuegen(pfade, kategorie, art) {
    try {
      for (const alt of pfade) {
        if (art === "kopieren") await post("kopieren", { alt, kategorie });
        else await post("verschieben", { alt, kategorie, produkt: alt.split("/")[1] });
      }
    } finally { await load(); }
  }
  const produkt = (kat, prod) => daten.produkte.find(x => x.kategorie === kat && x.name === prod);
  const offen = () => [...ordner];
  const anleitung = (kat, prod) => post("oeffnen", { rel: `${kat}/${prod}/Aufbauanleitung` });

  /** Reiter „3MF“: nur die 3MF für Drucker1 und Drucker2, je Drucker eine Gruppe. */
  async function dreimf() {
    const { produkte } = await api("/api/3d/liste");
    $("mfListe").innerHTML = ["Drucker1", "Drucker2"].map(d => {
      const t = produkte.flatMap(p => Object.entries(p.drucker ?? {}).filter(([, wer]) => wer === d).map(([datei]) =>
        karte(`data-mf="${esc(`${p.kategorie}/${p.name}/${datei}`)}" data-fuer="${d}"`, bild(url(p, datei)), datei.replace(/\.3mf$/i, ""), `<small>${esc(p.name)}</small>`)));
      return `<h3>${d} (${t.length})</h3><div class="d3-raster">${t.join("") || `<p class="muted">noch keine</p>`}</div>`;
    }).join("");
    $("mfListe").querySelectorAll("img[data-url]").forEach(img => beobachter.observe(img));
    $("mfListe").onclick = (e) => {
      const k = e.target.closest("[data-mf]");
      if (!k) return;
      const [kat, prod, ...datei] = k.dataset.mf.split("/");
      guard(() => waehleTeil(kat, prod, datei.join("/"), k));  // nur auswählen, wie im STL-Reiter
    };
  }

  return { umbenennen, einfuegen, markierteTeile, dreimf, init, load, download, produkt, offen, orca: oeffneOrca, anleitung, lies: (rel) => post("oeffnen", { rel }), entferne, ansicht, extern, vormerken, stern, schlagworte, info, aendere, zeichne };
})();
