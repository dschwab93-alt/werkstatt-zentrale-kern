// Etiketten-Studio (31.12.2026): frei gestalten, aufteilen, Foto/Ansage -> Etiketten, Niimbot, Windows-Drucker, A4-Bogen.
const Etiketten = (() => {
  // ---------- Drucker und Formate ----------
  const NIIMBOT = { id: "d101", name: "Niimbot D101", art: "niimbot",
    formate: [[40, 12], [30, 12], [22, 12], [30, 15], [40, 14], [50, 25], [50, 28], [75, 12], [109, 12]] };
  const A4 = { id: "a4", name: "DIN-A4-Drucker", art: "bogen" };
  // Bogen: [Name, Breite, Höhe, Spalten, Zeilen, Rand links, Rand oben, Abstand x, Abstand y]
  const BOEGEN = [
    ["70 × 36 (3×8)", 70, 36, 3, 8, 0, 4.5, 0, 0], ["70 × 37 (3×8)", 70, 37, 3, 8, 0, 0.5, 0, 0],
    ["63,5 × 38,1 (3×7)", 63.5, 38.1, 3, 7, 7.2, 15.1, 2.5, 0], ["48,5 × 25,4 (4×11)", 48.5, 25.4, 4, 11, 8, 8.8, 0, 0],
    ["38 × 21,2 (5×13)", 38, 21.2, 5, 13, 10, 10.7, 0, 0], ["105 × 74 (2×4)", 105, 74, 2, 4, 0, 0.5, 0, 0],
    ["105 × 148 (2×2)", 105, 148, 2, 2, 0, 0.5, 0, 0], ["Ganze Seite 190 × 277", 190, 277, 1, 1, 10, 10, 0, 0],
    ["Zum Ausschneiden 50 × 25", 50, 25, 3, 10, 27, 20, 3, 2], ["Zum Ausschneiden 40 × 12", 40, 12, 4, 19, 19, 12, 4, 2],
  ];
  const BEKANNTE_ROLLEN = { "01222281": "40x12", "08042122": "50x25", "09272173": "50x28" };
  const eigene = () => store.get("stDrucker", []);
  const drucker = () => [NIIMBOT, A4, ...eigene()];
  const aktuell = () => drucker().find(d => d.id === ui.drucker) ?? NIIMBOT;
  const boegen = () => [...BOEGEN, ...store.get("stBoegen", [])];

  // ---------- Zustand ----------
  let ui = { drucker: "d101", format: "40x12", bogen: 0 };
  let doc = { w: 40, h: 12, el: [] };
  let wahl = null, verlaufZurueck = [], verlaufVor = [], zwischen = null;
  const bilder = new Map(); // dataURL -> Image
  const neuId = () => Math.random().toString(36).slice(2, 9);
  const el = (t, o) => ({ id: neuId(), t, x: 1, y: 1, w: 10, h: 6, rot: 0, text: "", size: 0, bold: true, italic: false, align: "center", font: "Segoe UI", invert: false, stroke: 0.3, ...o });
  const gewaehlt = () => doc.el.find(e => e.id === wahl);

  function merken() {
    const s = JSON.stringify(doc);
    if (verlaufZurueck.at(-1) !== s) { verlaufZurueck.push(s); if (verlaufZurueck.length > 80) verlaufZurueck.shift(); }
    verlaufVor = [];
  }
  function schritt(von, nach) {
    const s = von.pop(); if (!s) return;
    nach.push(JSON.stringify(doc)); doc = JSON.parse(s); alles();
  }
  const sichern = () => { store.set("stUi", ui); store.set("stDoc", doc); };

  // Blättern: gezeigtes Etikett und Stückzahl je Etikett (0 = nicht drucken)
  let aktiv = 0, stueck = [], marken = new Set(), ankerKarte = 0;
  const anzahlVon = (i) => stueck[i] ?? 1;

  // ---------- Zeichnen ----------
  const ersetzen = (s, n) => String(s)
    .replace(/\{n(?::(\d+))?\}/g, (_, st) => String(n).padStart(Number(st) || 1, "0"))
    .replaceAll("{datum}", new Date().toLocaleDateString("de-DE"));

  function zeichneText(ctx, e, w, h, k, n) {
    const zeilen = ersetzen(e.text, n).split("\n");
    const font = (px) => `${e.italic ? "italic " : ""}${e.bold ? 700 : 400} ${px}px "${e.font}", sans-serif`;
    let lines = zeilen, size = e.size * 0.3528 * k; // pt -> px
    if (!e.size) {
      if (zeilen.length === 1) ({ lines, size } = fitText(ctx, zeilen[0], w, h, 1e4, 3, font));
      else {
        size = h / (zeilen.length * 1.12);
        ctx.font = font(size);
        const breit = Math.max(...zeilen.map(l => ctx.measureText(l).width));
        if (breit > w) size *= w / breit;
      }
    }
    size *= e.skala || 1;
    ctx.font = font(size);
    ctx.textBaseline = "middle"; ctx.textAlign = e.align;
    const x = e.align === "left" ? 0 : e.align === "right" ? w : w / 2;
    let y = (h - lines.length * size * 1.12) / 2 + size * 0.56;
    for (const l of lines) { ctx.fillText(l, x, y); y += size * 1.12; }
  }

  function zeichneElement(ctx, e, k, n) {
    ctx.save();
    ctx.translate((e.x + e.w / 2) * k, (e.y + e.h / 2) * k);
    ctx.rotate(e.rot * Math.PI / 180);
    let [bw, bh] = e.rot % 180 ? [e.h, e.w] : [e.w, e.h];
    if (e.rot % 90) [bw, bh] = [Math.hypot(e.w, e.h) * 0.68, Math.min(e.w, e.h) * 0.45]; // schräg: entlang der Diagonale
    const w = bw * k, h = bh * k;
    ctx.translate(-w / 2, -h / 2);
    ctx.fillStyle = ctx.strokeStyle = "#000";
    if (e.invert) { ctx.fillRect(0, 0, w, h); ctx.fillStyle = ctx.strokeStyle = "#fff"; }
    if (e.t === "text") zeichneText(ctx, e, w, h, k, n);
    else if (e.t === "qr" && e.text) { const s = Math.min(w, h); drawQr(ctx, ersetzen(e.text, n), (w - s) / 2, (h - s) / 2, s); }
    else if (e.t === "barcode" && e.text) drawBarcode(ctx, ersetzen(e.text, n), 0, 0, w, h);
    else if (e.t === "linie") ctx.fillRect(0, 0, w, h);
    else if (e.t === "schnitt") {
      const lang = w >= h, ende = lang ? w : h, dick = Math.max(1, Math.round(0.25 * k));
      for (let p = 0; p < ende; p += 2 * k) {
        const l = Math.min(1.2 * k, ende - p);
        if (lang) ctx.fillRect(p, (h - dick) / 2, l, dick); else ctx.fillRect((w - dick) / 2, p, dick, l);
      }
    }
    else if (e.t === "rahmen") { const s = Math.max(1, e.stroke * k); ctx.lineWidth = s; ctx.strokeRect(s / 2, s / 2, w - s, h - s); }
    else if (e.t === "bild") {
      let img = bilder.get(e.text);
      if (!img) { img = new Image(); img.onload = () => zeigen(); img.src = e.text; bilder.set(e.text, img); }
      if (img.complete && img.width) { const s = Math.min(w / img.width, h / img.height); ctx.drawImage(img, (w - img.width * s) / 2, (h - img.height * s) / 2, img.width * s, img.height * s); }
    }
    ctx.restore();
  }

  /** Dokument d auf canvas, k = Pixel je mm. */
  function male(canvas, d, k, n = 1) {
    canvas.width = Math.round(d.w * k); canvas.height = Math.round(d.h * k);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const e of d.el) zeichneElement(ctx, e, k, n);
    return canvas;
  }

  // ---------- Format ----------
  function formatGroesse() {
    const d = aktuell();
    if (d.art === "bogen") { const b = boegen()[ui.bogen] ?? boegen()[0]; return [b[1], b[2]]; }
    return ui.format.split("x").map(Number);
  }
  function formatSetzen() {
    const [w, h] = formatGroesse();
    if (w === doc.w && h === doc.h) return;
    merken();
    const fx = w / doc.w, fy = h / doc.h;
    for (const e of doc.el) { e.x *= fx; e.w *= fx; e.y *= fy; e.h *= fy; }
    doc.w = w; doc.h = h;
  }

  // ---------- Anzeige ----------
  let k = 8; // Bildschirm-Pixel je mm
  function zeigen() {
    const platz = $("stBuehne"); if (!platz?.clientWidth) return;
    k = Math.max(2, Math.min(16, (platz.clientWidth - 50) / doc.w, (platz.clientHeight - 50) / doc.h));
    const blatt = $("stBlatt");
    blatt.style.width = `${doc.w * k}px`; blatt.style.height = `${doc.h * k}px`;
    male($("stBild"), nutztListe() && liste().length ? fuellen(gruppen()[aktiv = Math.min(aktiv, gruppen().length - 1)]) : doc, k * (devicePixelRatio || 1), Number($("stStart").value) || 1);
    blatt.querySelectorAll(".st-el").forEach(x => x.remove());
    for (const e of doc.el) {
      const b = document.createElement("div");
      b.className = "st-el" + (e.id === wahl ? " an" : ""); b.dataset.id = e.id;
      Object.assign(b.style, { left: `${e.x * k}px`, top: `${e.y * k}px`, width: `${e.w * k}px`, height: `${e.h * k}px` });
      if (e.id === wahl && !doc.fest) b.append(document.createElement("i"));
      if (doc.fest) b.style.cursor = "default";
      blatt.append(b);
    }
    $("stFest").textContent = doc.fest ? "🔓 Lösen" : "⊞ Ausrichten + fixieren";
    vorschauAlle();
    sichern();
  }
  function vorschauAlle() {
    const g = nutztListe() && liste().length ? gruppen() : [];
    $("stWahl").hidden = g.length < 2;
    $("stAlle").replaceChildren(...(g.length > 1 ? g.map((t, i) => {
      const karte = document.createElement("div"), c = male(document.createElement("canvas"), fuellen(t), 6);
      karte.className = "st-karte" + (i === aktiv ? " an" : "") + (marken.has(i) ? " mark" : "") + (anzahlVon(i) ? "" : " aus");
      c.title = `Etikett ${i + 1} ansehen und ändern`;
      c.onclick = (ev) => {
        if (ev.shiftKey) for (let j = Math.min(ankerKarte, i); j <= Math.max(ankerKarte, i); j++) marken.add(j);
        else if (ev.ctrlKey) { marken.has(i) ? marken.delete(i) : marken.add(i); ankerKarte = i; }
        else { marken.clear(); ankerKarte = i; }
        aktiv = i; eigenschaften(); zeigen();
      };
      const l = document.createElement("label"); l.innerHTML = `<span>${i + 1}</span><input type="number" min="0" max="200" title="Stückzahl, 0 = nicht drucken" value="${anzahlVon(i)}">×`;
      l.querySelector("input").onchange = (ev) => { stueck[i] = Math.max(0, Number(ev.target.value) || 0); zeigen(); };
      karte.append(c, l);
      return karte;
    }) : []));
    for (const j of marken) if (j >= g.length) marken.delete(j);
    $("stNur").textContent = marken.size ? `🖨 ${marken.size} markierte drucken` : "🖨 Nur dieses drucken";
    if (g.length > 1) $("stSumme").textContent = `Etikett ${aktiv + 1} von ${g.length} · ${g.reduce((n, _, i) => n + anzahlVon(i), 0)} werden gedruckt`;
  }
  const alleStueck = (n) => { stueck = liste().length ? gruppen().map(() => n) : []; zeigen(); };

  // Feld mit Listenplatz: angezeigt und geändert wird der echte Text des gezeigten Etiketts.
  const platzNr = (e) => { const m = e.t !== "bild" && /^\{liste(?::(\d+))?\}$/.exec(e.text); return m ? aktiv * jeDokument() + (Number(m[1]) || 1) - 1 : -1; };
  const feldText = (e) => { const i = platzNr(e); return i < 0 ? e.text : alsText(liste()[i] ?? ""); };
  function feldSetzen(e, wert) {
    const i = platzNr(e); if (i < 0) { e.text = wert; return; }
    const t = liste(); while (t.length <= i) t.push("|");
    t[i] = wert.replaceAll("\n", " | ") || "|";
    $("stListe").value = t.join("\n"); store.set("stListe", $("stListe").value);
  }

  function eigenschaften() {
    const e = gewaehlt();
    $("stEigen").hidden = !e; $("stKeine").hidden = !!e;
    if (!e) return;
    const textart = ["text", "qr", "barcode"].includes(e.t);
    $("stEigen").querySelectorAll("[data-nur]").forEach(x => x.hidden = !x.dataset.nur.split(" ").includes(e.t));
    $("stText").hidden = !textart;
    if (textart) $("stText").value = feldText(e);
    for (const f of $("stEigen").querySelectorAll("[data-f]")) {
      if (f.type === "checkbox") f.checked = e[f.dataset.f]; else f.value = typeof e[f.dataset.f] === "number" ? Math.round(e[f.dataset.f] * 10) / 10 : e[f.dataset.f];
    }
  }
  const waehle = (id) => { wahl = id; eigenschaften(); zeigen(); };
  function alles() { if (!gewaehlt()) wahl = null; eigenschaften(); zeigen(); }

  // ---------- Bearbeiten ----------
  function dazu(e) { merken(); doc.el.push(e); waehle(e.id); if (e.t === "text") { $("stText").focus(); $("stText").select(); } }
  function neuesElement(t) {
    const W = doc.w, H = doc.h, s = Math.min(W, H) - 2;
    if (t === "text") return dazu(el(t, { x: 1, y: 1, w: W - 2, h: H - 2, text: "Text" }));
    if (t === "qr") return dazu(el(t, { x: 1, y: 1, w: s, h: s, text: "https://" }));
    if (t === "barcode") return dazu(el(t, { x: 1, y: H / 2, w: W - 2, h: H / 2 - 1, text: "12345678" }));
    if (t === "schnitt") return dazu(el(t, { x: W / 2 - 0.15, y: 0, w: 0.3, h: H }));
    if (t === "linie") return dazu(el(t, { x: 1, y: H / 2, w: W - 2, h: 0.4 }));
    if (t === "rahmen") return dazu(el(t, { x: 0.5, y: 0.5, w: W - 1, h: H - 1 }));
  }
  function loeschen() { if (!wahl) return; merken(); doc.el = doc.el.filter(e => e.id !== wahl); waehle(null); }
  function kopieren(e) { if (e) dazu({ ...e, id: neuId(), x: Math.min(e.x + 1, doc.w - 1), y: Math.min(e.y + 1, doc.h - 1) }); }

  /** Etikett (oder das gewählte Element) in Spalten × Zeilen teilen. texte füllt die Felder der Reihe nach. */
  function teilen(sp, ze, texte = [], linien = true) {
    const basis = !texte.length && gewaehlt() ? gewaehlt() : null;
    const r = basis ?? { x: 0, y: 0, w: doc.w, h: doc.h };
    merken();
    doc.fest = false;
    doc.el = basis ? doc.el.filter(e => e !== basis) : [];
    const fw = r.w / sp, fh = r.h / ze;
    for (let z = 0; z < ze; z++) for (let s = 0; s < sp; s++)
      doc.el.push(el("text", { x: r.x + s * fw + 0.6, y: r.y + z * fh + 0.4, w: fw - 1.2, h: fh - 0.8, text: texte.length ? texte[z * sp + s] ?? "" : `Fach ${z * sp + s + 1}` }));
    if (linien) {
      for (let s = 1; s < sp; s++) doc.el.push(el("linie", { x: r.x + s * fw - 0.15, y: r.y, w: 0.3, h: r.h }));
      for (let z = 1; z < ze; z++) doc.el.push(el("linie", { x: r.x, y: r.y + z * fh - 0.15, w: r.w, h: 0.3 }));
    }
    waehle(null);
  }

  // Felder je Fach (begrenzt durch Linien/Schnittkanten) zeilenweise mittig setzen, Größen bleiben.
  function ausrichten() {
    if (!doc.el.length) return;
    merken();
    const trenner = doc.el.filter(e => e.t === "linie" || e.t === "schnitt");
    const xs = [0, ...trenner.filter(e => e.h > e.w).map(e => e.x + e.w / 2).sort((a, b) => a - b), doc.w];
    const ys = [0, ...trenner.filter(e => e.w >= e.h).map(e => e.y + e.h / 2).sort((a, b) => a - b), doc.h];
    const bereich = (m, g) => { let i = 0; while (i < g.length - 2 && m > g[i + 1]) i++; return i; };
    const faecher = new Map();
    for (const e of doc.el) {
      if (trenner.includes(e)) continue;
      if (e.t === "rahmen") { e.x = (doc.w - e.w) / 2; e.y = (doc.h - e.h) / 2; continue; }
      const key = `${bereich(e.x + e.w / 2, xs)},${bereich(e.y + e.h / 2, ys)}`;
      faecher.set(key, [...faecher.get(key) ?? [], e]);
    }
    for (const [key, teile] of faecher) {
      const [i, j] = key.split(",").map(Number), zeilen = [];
      for (const e of teile.sort((a, b) => a.y + a.h / 2 - b.y - b.h / 2)) {
        const z = zeilen.at(-1), mitte = e.y + e.h / 2;
        if (z && mitte < z.unten) { z.teile.push(e); z.unten = Math.max(z.unten, e.y + e.h); }
        else zeilen.push({ teile: [e], unten: e.y + e.h });
      }
      const hoch = zeilen.map(z => Math.max(...z.teile.map(e => e.h)));
      let y = (ys[j] + ys[j + 1] - hoch.reduce((a, b) => a + b, 0)) / 2;
      zeilen.forEach((z, n) => {
        let x = (xs[i] + xs[i + 1] - z.teile.reduce((a, e) => a + e.w, 0)) / 2;
        for (const e of z.teile.sort((a, b) => a.x - b.x)) {
          e.x = x; e.y = y + (hoch[n] - e.h) / 2; x += e.w;
          if (e.t === "text") e.align = "center";
        }
        y += hoch[n];
      });
    }
    doc.fest = true;
    alles(); status("Ausgerichtet und fixiert – zum Verschieben auf „Lösen“.");
  }
  function festhalten() {
    if (!doc.fest) return ausrichten();
    merken(); doc.fest = false; alles(); status("Felder sind wieder verschiebbar.");
  }

  // Ziehen und Größe ändern, rastet auf 0,5 mm, Ränder und Mitte ein.
  function ziehen(ev) {
    const box = ev.target.closest(".st-el");
    if (!box) return waehle(null);
    const e = doc.el.find(x => x.id === box.dataset.id), griff = ev.target.tagName === "I";
    ev.preventDefault();
    if (wahl !== e.id) waehle(e.id); else document.activeElement?.blur();
    if (doc.fest) return; // fixiert: nur auswählen
    const a = { ...e }, x0 = ev.clientX, y0 = ev.clientY, vorher = JSON.stringify(doc);
    let bewegt = false;
    const raste = (v, ziele) => ziele.find(z => Math.abs(z - v) < 0.6) ?? Math.round(v * 2) / 2;
    const move = (m) => {
      const dx = (m.clientX - x0) / k, dy = (m.clientY - y0) / k;
      if (!bewegt && Math.hypot(m.clientX - x0, m.clientY - y0) < 3) return;
      bewegt = true;
      if (griff) { e.w = Math.max(0.3, raste(a.w + dx, [doc.w - a.x])); e.h = Math.max(0.3, raste(a.h + dy, [doc.h - a.y])); }
      else { e.x = raste(a.x + dx, [0, (doc.w - a.w) / 2, doc.w - a.w]); e.y = raste(a.y + dy, [0, (doc.h - a.h) / 2, doc.h - a.h]); }
      zeigen();
    };
    const up = () => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", up);
      if (bewegt) { verlaufZurueck.push(vorher); verlaufVor = []; eigenschaften(); }
    };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  }

  function tasten(ev) {
    if ($("tab-etiketten").hidden || document.querySelector("dialog[open]")) return;
    const c = ev.ctrlKey, t = ev.key.toLowerCase();
    if (c && t === "p") { ev.preventDefault(); return drucken(); }
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    const e = gewaehlt();
    if (c && t === "z") schritt(verlaufZurueck, verlaufVor);
    else if (c && t === "y") schritt(verlaufVor, verlaufZurueck);
    else if (c && t === "c" && e) zwischen = { ...e };
    else if (c && t === "v") kopieren(zwischen);
    else if (c && t === "x" && e) { zwischen = { ...e }; loeschen(); }
    else if (c && t === "a" && nutztListe()) { gruppen().forEach((_, i) => marken.add(i)); zeigen(); }
    else if (ev.key === "F2" && e && !$("stText").hidden) { $("stText").focus(); $("stText").select(); }
    else if (ev.key === "Escape") { marken.clear(); waehle(null); }
    else if (c && t === "d") kopieren(e);
    else if (ev.key === "Delete") loeschen();
    else if (ev.key.startsWith("Arrow") && e && !doc.fest) {
      merken();
      const s = ev.shiftKey ? 2 : 0.25;
      if (ev.key === "ArrowLeft") e.x -= s; if (ev.key === "ArrowRight") e.x += s;
      if (ev.key === "ArrowUp") e.y -= s; if (ev.key === "ArrowDown") e.y += s;
      alles();
    } else return;
    ev.preventDefault();
  }

  // ---------- Liste (aus Foto, Ansage oder getippt) ----------
  const liste = () => $("stListe").value.split("\n").map(s => s.trim()).filter(Boolean);
  const alsText = (s) => s.replaceAll("|", "\n").trim();
  const PLATZ = /\{liste(?::(\d+))?\}/g;
  const jeDokument = () => Math.max(0, ...doc.el.filter(e => e.t !== "bild").flatMap(e => [...e.text.matchAll(PLATZ)].map(m => Number(m[1]) || 1)));
  const nutztListe = () => jeDokument() > 0;

  function listeAufEins() {
    const t = liste().map(alsText); if (!t.length) return status("Die Liste ist leer.");
    const sp = Math.min(t.length, Math.max(1, Math.round(Math.sqrt(t.length * doc.w / doc.h / 2))));
    wahl = null; teilen(sp, Math.ceil(t.length / sp), t);
  }
  /** Felder für n Teile: Spalten x Zeilen so, dass die Schrift möglichst groß wird. */
  function raster(n) {
    const wunsch = $("stAnordnung").value;
    let sp = n, ze = 1, best = 0;
    if (wunsch === "raster") { sp = Math.max(1, +$("stSp").value || 1); ze = Math.max(1, +$("stZe").value || 1); n = sp * ze; }
    else if (wunsch === "unter") [sp, ze] = [1, n];
    else if (wunsch === "auto") for (let s = 1; s <= n; s++) {
      if (n % s) continue;
      const fw = doc.w / s, fh = doc.h / (n / s);
      const wert = $("stRichtung").value === "auto" ? Math.max(Math.min(fw / 3, fh), Math.min(fh / 3, fw)) : Math.min(fw / 3, fh);
      if (wert > best) { best = wert; sp = s; ze = n / s; }
    }
    const fw = doc.w / sp, fh = doc.h / ze;
    const felder = Array.from({ length: n }, (_, i) => ({ x: (i % sp) * fw, y: Math.floor(i / sp) * fh, w: fw, h: fh }));
    const linien = [];
    if ($("stSchnitt").checked) {
      for (let s = 1; s < sp; s++) linien.push(el("schnitt", { x: s * fw - 0.15, y: 0, w: 0.3, h: doc.h }));
      for (let z = 1; z < ze; z++) linien.push(el("schnitt", { x: 0, y: z * fh - 0.15, w: doc.w, h: 0.3 }));
    }
    return { felder, linien };
  }
  const richtung = (f) => $("stRichtung").value === "auto" ? (f.h > f.w * 1.2 ? 90 : 0) : Number($("stRichtung").value);
  const innen = (f) => ({ x: f.x + 0.8, y: f.y + 0.6, w: f.w - 1.6, h: f.h - 1.2 });

  function listeAusDesign() {
    const t = doc.el.filter(e => e.t === "text" && e.text.trim() && !e.text.includes("{liste")).map(e => e.text.trim().replaceAll("\n", " | "));
    if (!t.length) return false;
    $("stListe").value = t.join("\n"); store.set("stListe", $("stListe").value);
    return true;
  }
  function listeEinzeln() {
    if (!liste().length && !listeAusDesign()) return status("Die Liste ist leer – Texte eintragen (einer pro Zeile).");
    const n = Number($("stJe").value), { felder, linien } = raster(n);
    merken();
    doc.fest = false;
    doc.el = [...felder.map((f, i) => el("text", { ...innen(f), rot: richtung(f), skala: Number($("stSchrift").value), text: i ? `{liste:${i + 1}}` : "{liste}" })), ...linien];
    aktiv = 0; stueck = []; marken.clear(); waehle(null);
    status(`${gruppen().length} Etikett(en) mit je ${felder.length} – „Drucken“ druckt alle.`);
  }
  // Das fertige Design n-mal nebeneinander auf ein Etikett.
  function vervielfachen() {
    const n = Number($("stJe").value);
    if ((n < 2 && $("stAnordnung").value !== "raster") || !doc.el.length) return status("Bei „Pro Etikett“ mindestens 2 wählen.");
    const { felder, linien } = raster(n), vorlage = doc.el.filter(e => e.t !== "schnitt");
    merken();
    doc.fest = false;
    doc.el = [...felder.flatMap(f => vorlage.map(e => ({ ...e, id: neuId(), x: f.x + e.x * f.w / doc.w, y: f.y + e.y * f.h / doc.h, w: e.w * f.w / doc.w, h: e.h * f.h / doc.h, size: 0, ...($("stRichtung").value === "auto" ? {} : { rot: richtung(f) }) }))), ...linien];
    waehle(null);
  }

  // ---------- Versandetikett ----------
  async function versand() {
    const r = await dialog("Versandetikett", [
      { key: "von", label: "Absender (eine Zeile, wird gemerkt)", value: store.get("stAbsender", "") },
      { key: "an", label: "Empfänger (Name, Straße, PLZ Ort)", type: "textarea", value: "" },
      { key: "info", label: "Hinweis, z. B. Zerbrechlich (leer = ohne)", value: "" },
      { key: "code", label: "Barcode / Sendungsnummer (leer = ohne)", value: "" },
    ]);
    if (!r?.an?.trim()) return;
    store.set("stAbsender", r.von.trim());
    // Zu kleines Format: auf A6 (Viertel eines A4-Blatts) umstellen
    if (doc.w < 90 || doc.h < 50) { ui.drucker = "a4"; ui.bogen = boegen().findIndex(b => b[1] === 105 && b[2] === 148); auswahlen(); formatSetzen(); }
    $("stVoll").checked = false;
    merken();
    const W = doc.w, H = doc.h, links = { x: 6, w: W - 12, align: "left" };
    doc.fest = false;
    doc.el = [
      el("text", { ...links, y: H * 0.05, h: H * 0.06, bold: false, text: r.von.trim() ? `Abs.: ${r.von.trim()}` : " " }),
      el("linie", { x: 6, y: H * 0.13, w: W - 12, h: 0.4 }),
      el("text", { ...links, y: H * 0.22, h: H * 0.38, text: r.an.trim() }),
    ];
    if (r.info.trim()) doc.el.push(el("text", { x: 6, y: H * 0.64, w: W - 12, h: H * 0.1, invert: true, text: r.info.trim() }));
    if (r.code.trim()) doc.el.push(el("barcode", { x: 6, y: H * 0.78, w: W - 12, h: H * 0.16, text: r.code.trim() }));
    waehle(null);
    status("Versandetikett fertig – Felder anklicken zum Anpassen. Ersetzt keine Paketmarke mit Porto.");
  }

  /** Die zu druckenden Etiketten: je Eintrag ein Dokument mit Nummer. */
  function auftraege(nurAktiv = false) {
    const start = Number($("stStart").value) || 1, menge = Math.max(1, Number($("stMenge").value) || 1);
    const texte = nutztListe() ? gruppen() : null;
    const serie = texte ? texte.length : doc.el.some(e => /\{n(:\d+)?\}/.test(e.text) && e.t !== "bild") ? Math.max(1, Number($("stSerie").value) || 1) : 1;
    return Array.from({ length: serie }, (_, i) => ({ n: start + i, qty: menge * (texte ? anzahlVon(i) : 1), doc: texte ? fuellen(texte[i]) : doc, i })).filter(j => j.qty && (!nurAktiv || !texte || (marken.size ? marken.has(j.i) : j.i === aktiv)));
  }
  const fuellen = (t) => ({ ...doc, el: doc.el.map(e => e.t === "bild" ? e : { ...e, text: e.text.replace(PLATZ, (_, i) => t[(Number(i) || 1) - 1] ?? "") }) });
  const gruppen = () => { const je = jeDokument(), t = liste().map(alsText); return Array.from({ length: Math.ceil(t.length / je) }, (_, i) => t.slice(i * je, (i + 1) * je)); };

  // ---------- Drucken ----------
  const status = (s) => { $("stStatus").textContent = s; };
  let druckt = false, abbruch = false;

  async function drucken(nurAktiv = false) {
    if (druckt) return;
    if (!doc.el.length) return status("Das Etikett ist leer.");
    const a = auftraege(nurAktiv === true);
    if (!a.length) return status("Nichts zum Drucken – Stückzahl prüfen.");
    const d = aktuell();
    if (d.art !== "niimbot") return windowsDruck(d, a);
    if (!nativ) return status("Der D101 druckt nur in der Programm-App.");
    druckt = true; $("stDruck").disabled = true;
    try {
      const jobs = a.map(j => {
        const voll = male(document.createElement("canvas"), j.doc, PX_PER_MM, j.n);
        const c = document.createElement("canvas"); c.width = voll.width; c.height = Math.min(voll.height, 192);
        const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(voll, Number($("lblOffX").value) * PX_PER_MM, (c.height - voll.height) / 2 + Number($("lblOffY").value) * PX_PER_MM);
        return Array(j.qty).fill({ png: c.toDataURL("image/png"), qty: 1 });
      }).flat();
      abbruch = false; $("stAbbruch").hidden = false;
      // jedes Etikett einzeln senden, bei abgerissener Verbindung bis zu dreimal
      let fertig = 0;
      for (const [i, job] of jobs.entries()) {
        if (abbruch) break;
        for (let versuch = 1; ; versuch++) {
          status(`Drucke ${i + 1} von ${jobs.length}${versuch > 1 ? ` (Versuch ${versuch}/3)` : ""}…`);
          try { await api("/api/print", { method: "POST", body: { jobs: [job], density: Number($("lblDensity").value) } }); break; }
          catch (e) {
            log(`DRUCK-FEHLER Studio ${i + 1}/${jobs.length} Versuch ${versuch}: ${e.message}`);
            if (abbruch || versuch >= 3) throw new Error(`${e.message} (${fertig} gedruckt). Drucker laden bzw. aus- und einschalten.`);
            await sleep(4000);
          }
        }
        fertig += job.qty;
      }
      status(abbruch ? `Abgebrochen nach ${fertig} von ${jobs.length}.` : `✔ ${fertig} Etikett(en) gedruckt.`);
      log("DRUCK Studio ok");
    } catch (e) { status(`Nicht gedruckt: ${e.message}`); log(`DRUCK-FEHLER Studio ${e.message}`); }
    finally { druckt = false; $("stDruck").disabled = false; $("stAbbruch").hidden = true; }
  }

  // Windows-Druckdialog: A4-Bogen oder jeder Etikettendrucker mit Windows-Treiber.
  function windowsDruck(d, a) {
    const bild = (j) => male(document.createElement("canvas"), j.doc, 300 / 25.4, j.n).toDataURL("image/png");
    const alle = a.flatMap(j => Array(j.qty).fill(bild(j)));
    const img = (src, x, y, w, h) => `<img src="${src}" style="left:${x}mm;top:${y}mm;width:${w}mm;height:${h}mm">`;
    let seiten = [], papier;
    if (d.art === "bogen") {
      const [, w, h, sp, ze, rl, ro, ax, ay] = boegen()[ui.bogen] ?? boegen()[0];
      const platz = sp * ze, erstes = Math.min(platz, Math.max(1, Number($("stPosition").value) || 1)) - 1;
      // ein einzelnes Etikett ohne Serie füllt auf Wunsch den ganzen Bogen
      const felder = $("stVoll").checked && alle.length === 1 ? Array(platz - erstes).fill(alle[0]) : alle;
      felder.forEach((src, i) => {
        const p = erstes + i, s = Math.floor(p / platz), f = p % platz;
        (seiten[s] ??= []).push(img(src, rl + (f % sp) * (w + ax), ro + Math.floor(f / sp) * (h + ay), w, h));
      });
      papier = [210, 297];
    } else {
      seiten = alle.map(src => [img(src, 0, 0, doc.w, doc.h)]);
      papier = [doc.w, doc.h];
    }
    let b = $("stDruckbereich");
    if (!b) { b = document.createElement("div"); b.id = "stDruckbereich"; document.body.append(b); }
    let st = $("stSeite");
    if (!st) { st = document.createElement("style"); st.id = "stSeite"; document.head.append(st); }
    st.textContent = `@page{size:${papier[0]}mm ${papier[1]}mm;margin:0}`;
    b.innerHTML = seiten.map(s => `<div class="seite" style="width:${papier[0]}mm;height:${papier[1] - 0.5}mm">${(s ?? []).join("")}</div>`).join("");
    Promise.all([...b.querySelectorAll("img")].map(i => i.decode().catch(() => {}))).then(() => {
      document.body.classList.add("st-druck");
      addEventListener("afterprint", () => { document.body.classList.remove("st-druck"); b.innerHTML = ""; st.textContent = ""; }, { once: true });
      print();
    });
    status("Im Druckfenster den Drucker wählen, Skalierung 100 %, Ränder keine.");
  }

  // ---------- Foto, Webcam, Ansage ----------
  let foto = null, strom = null;
  function fotoSetzen(quelle, bw, bh) {
    const f = Math.min(1, 1600 / Math.max(bw, bh)), c = document.createElement("canvas");
    c.width = Math.round(bw * f); c.height = Math.round(bh * f);
    c.getContext("2d").drawImage(quelle, 0, 0, c.width, c.height);
    foto = c.toDataURL("image/jpeg", 0.88);
    $("stFoto").src = foto; $("stFoto").hidden = false; $("stFotoWeg").hidden = false;
  }
  async function dateiBild(datei) {
    if (!datei?.type.startsWith("image/")) return;
    try { const b = await createImageBitmap(datei); fotoSetzen(b, b.width, b.height); status("Bild geladen – „Erkennen“ drücken."); }
    catch { status("Das Bild konnte nicht gelesen werden."); }
  }
  function kameraAus() { strom?.getTracks().forEach(t => t.stop()); strom = null; $("stKamera").hidden = true; }
  async function kameraAn(geraet) {
    strom?.getTracks().forEach(t => t.stop());
    try {
      strom = await navigator.mediaDevices.getUserMedia({ video: { ...(geraet ? { deviceId: { exact: geraet } } : {}), width: { ideal: 1920 }, height: { ideal: 1080 } } });
    } catch (e) { return status(`Kamera nicht verfügbar: ${e.message}`); }
    $("stKamera").hidden = false; $("stVideo").srcObject = strom;
    const alle = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput");
    const jetzt = strom.getVideoTracks()[0].getSettings().deviceId;
    $("stKameras").innerHTML = alle.map((d, i) => `<option value="${esc(d.deviceId)}"${d.deviceId === jetzt ? " selected" : ""}>${esc(d.label || `Kamera ${i + 1}`)}</option>`).join("");
    store.set("stKamera", jetzt);
  }
  function aufnehmen() {
    const v = $("stVideo"); if (!v.videoWidth) return;
    fotoSetzen(v, v.videoWidth, v.videoHeight); kameraAus(); status("Foto gemacht – „Erkennen“ drücken.");
  }
  async function erkennen() {
    const ansage = $("stAnsage").value.trim();
    if (!foto && !ansage) return status("Erst ein Foto wählen oder etwas ansagen.");
    $("stKi").disabled = true; status("Claude liest…");
    try {
      const r = await api("/api/etiketten-ki", { method: "POST", body: { bild: foto, ansage, liste: liste() } });
      $("stListe").value = r.etiketten.map(t => t.replaceAll("\n", " | ")).join("\n");
      store.set("stListe", $("stListe").value);
      status(`${r.etiketten.length} Texte – prüfen, ändern, dann „Alle auf eins“ oder „Je ein Etikett“.`);
      zeigen();
    } catch (e) { status(`Nicht erkannt: ${e.message}`); }
    finally { $("stKi").disabled = false; }
  }

  // ---------- Vorlagen ----------
  function vorlagenListe() {
    $("stVorlagen").innerHTML = store.get("stVorlagen", []).map((v, i) =>
      `<button data-i="${i}"><span>${esc(v.name)}</span><span data-weg="${i}" title="Vorlage löschen">✕</span></button>`).join("") || `<span class="hint">Noch keine gespeichert.</span>`;
  }
  async function vorlageSpeichern() {
    const r = await dialog("Vorlage speichern", [{ key: "name", label: "Name", value: "" }]);
    if (!r?.name?.trim()) return;
    const name = r.name.trim();
    store.set("stVorlagen", [{ name, ui: { ...ui }, doc, liste: $("stListe").value }, ...store.get("stVorlagen", []).filter(v => v.name !== name)]);
    vorlagenListe();
  }
  function vorlageKlick(ev) {
    const alle = store.get("stVorlagen", []), weg = ev.target.dataset.weg;
    if (weg !== undefined) {
      if (confirm(`Vorlage „${alle[weg].name}“ löschen?`)) { alle.splice(weg, 1); store.set("stVorlagen", alle); vorlagenListe(); }
      return;
    }
    const b = ev.target.closest("[data-i]"); if (!b) return;
    const v = structuredClone(alle[b.dataset.i]);
    merken(); doc = v.doc; ui = { ...ui, ...v.ui }; $("stListe").value = v.liste ?? ""; auswahlen(); waehle(null);
  }

  // ---------- Drucker- und Formatwahl ----------
  function auswahlen() {
    if (!drucker().some(d => d.id === ui.drucker)) ui.drucker = "d101";
    $("stDrucker").innerHTML = drucker().map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join("");
    $("stDrucker").value = ui.drucker;
    const d = aktuell();
    if (d.art === "bogen") {
      $("stFormat").innerHTML = boegen().map((b, i) => `<option value="${i}">${esc(b[0])}</option>`).join("");
      $("stFormat").value = ui.bogen;
    } else {
      const f = d.formate.map(([a, b]) => `${a}x${b}`);
      if (!f.includes(ui.format)) { if (d.art === "niimbot") f.unshift(ui.format); else ui.format = f[0]; }
      $("stFormat").innerHTML = f.map(x => `<option value="${x}">${x.replace("x", " × ")} mm</option>`).join("");
      $("stFormat").value = ui.format;
    }
    $("tab-etiketten").querySelectorAll("[data-art]").forEach(x => x.hidden = !x.dataset.art.split(" ").includes(d.art));
  }
  async function neuerDrucker() {
    const r = await dialog("Drucker oder Format hinzufügen", [
      { key: "art", label: "Was?", type: "select", value: "rolle", options: [{ value: "rolle", label: "Etikettendrucker (mit Windows-Treiber)" }, { value: "bogen", label: "A4-Etikettenbogen" }] },
      { key: "name", label: "Name", value: "" },
      { key: "w", label: "Etikett Breite (mm)", type: "number", value: 50 },
      { key: "h", label: "Etikett Höhe (mm)", type: "number", value: 30 },
      { key: "sp", label: "Nur Bogen: Spalten", type: "number", value: 3 },
      { key: "ze", label: "Nur Bogen: Zeilen", type: "number", value: 8 },
      { key: "rl", label: "Nur Bogen: Rand links (mm)", type: "number", value: 0 },
      { key: "ro", label: "Nur Bogen: Rand oben (mm)", type: "number", value: 0 },
    ]);
    const name = r?.name?.trim(), w = Number(r?.w), h = Number(r?.h);
    if (!name || !(w > 0) || !(h > 0)) return;
    if (r.art === "bogen") {
      store.set("stBoegen", [...store.get("stBoegen", []), [name, w, h, Math.max(1, +r.sp), Math.max(1, +r.ze), +r.rl || 0, +r.ro || 0, 0, 0]]);
      ui.drucker = "a4"; ui.bogen = boegen().length - 1;
    } else {
      const alt = eigene().find(d => d.name === name), id = alt?.id ?? neuId();
      store.set("stDrucker", [...eigene().filter(d => d.id !== id), { id, name, art: "windows", formate: [[w, h], ...(alt?.formate ?? [])] }]);
      ui.drucker = id; ui.format = `${w}x${h}`;
    }
    auswahlen(); formatSetzen(); alles();
  }
  let rollenMass = ""; // nur bei neuer Rolle umstellen, eine Handwahl bleibt sonst stehen
  function rolleUebernehmen() {
    if (aktuell().art !== "niimbot") return;
    const [w, h] = LabelSettings.sizeMm();
    if (w > 0 && h > 0 && `${w}x${h}` !== rollenMass) { rollenMass = `${w}x${h}`; ui.format = `${w}x${h}`; auswahlen(); formatSetzen(); }
  }

  const SYMBOLE = ["⚠", "⚡", "★", "✔", "✖", "➜", "↑", "●", "■", "°C", "Ø", "µ", "Ω", "×", "⌀", "✱", "♻", "⏚"];
  const knopf = (id, text, extra = "") => `<button id="${id}" ${extra}>${text}</button>`;
  const HTML = () => `<div class="st">
<div>
  <h2>Drucker</h2>
  <select id="stDrucker"></select><select id="stFormat"></select>
  <div class="reihe">${knopf("stNeuDrucker", "+ Drucker / Format")}${knopf("stRolle", "Rolle lesen", 'data-art="niimbot"')}</div>
  <h2>Einfügen</h2>
  <div class="st-werk">${[["text", "Text"], ["qr", "QR-Code"], ["barcode", "Barcode"], ["linie", "Linie"], ["schnitt", "Schnittkante"], ["rahmen", "Rahmen"]].map(([t, n]) => `<button data-neu="${t}">${n}</button>`).join("")}${knopf("stBildNeu", "Bild")}</div>
  <div class="st-symbole">${SYMBOLE.map((s, i) => `<button data-z="${i}">${s}</button>`).join("")}</div>
  ${knopf("stVersand", "📦 Versandetikett")}
  <h2>Aufteilen</h2>
  <div class="reihe"><label>Spalten<input id="stSp" type="number" min="1" max="20" value="2"></label><label>Zeilen<input id="stZe" type="number" min="1" max="20" value="2"></label></div>
  <label><span><input id="stLinien" type="checkbox" checked> Trennlinien</span></label>
  ${knopf("stTeilen", "Teilen", 'title="Teilt das gewählte Feld, sonst das ganze Etikett"')}
  <h2>Vorlagen</h2>
  ${knopf("stSpeichern", "Aktuelles speichern")}<div class="st-liste" id="stVorlagen"></div>
</div>
<div>
  <div class="reihe">${knopf("stZurueck", "↶ Zurück")}${knopf("stVor", "↷ Vor")}${knopf("stLeer", "Leeren")}${knopf("stFest", "⊞ Ausrichten + fixieren", 'class="primary"')}</div>
  <div class="st-buehne" id="stBuehne"><div class="st-blatt" id="stBlatt"><canvas id="stBild"></canvas></div></div>
  <div id="stWahl" class="reihe" hidden><span id="stSumme" class="hint"></span>${knopf("stNur", "🖨 Nur dieses drucken", 'class="primary"')}${knopf("stKeine0", "Keins")}${knopf("stAlle1", "Alle 1×")}</div>
  <div id="stAlle" class="st-alle"></div>
  <div id="stKamera" hidden>
    <video id="stVideo" autoplay playsinline muted style="width:100%;max-height:300px;background:#000"></video>
    <div class="reihe"><select id="stKameras"></select>${knopf("stAufnehmen", "Aufnehmen", 'class="primary"')}${knopf("stKameraZu", "Abbrechen")}</div>
  </div>
  <h2>Aus Foto oder Ansage</h2>
  <div class="reihe">${knopf("stCam", "📷 Webcam")}${knopf("stDatei", "Bild wählen")}<span class="hint">oder Bild hierher ziehen / Strg+V</span></div>
  <div class="reihe"><img id="stFoto" hidden alt="Foto" style="max-height:110px;border-radius:4px">${knopf("stFotoWeg", "✕ Foto", "hidden")}</div>
  <div class="reihe"><input id="stAnsage" style="flex:1" placeholder="Ansage, z. B. „ohne Stückzahlen, nur die Schrauben“">${knopf("stMik", "🎤 Sprechen")}${knopf("stKi", "Erkennen", 'class="primary"')}</div>
  <textarea id="stListe" rows="5" placeholder="Ein Etikett pro Zeile, | = Zeilenumbruch"></textarea>
  <div class="reihe"><label>Pro Etikett<select id="stJe">${[1, 2, 3, 4, 5, 6, 8].map(n => `<option>${n}</option>`).join("")}</select></label><label>Anordnung<select id="stAnordnung"><option value="auto">automatisch</option><option value="neben">nebeneinander</option><option value="unter">untereinander</option><option value="raster">Raster (Spalten × Zeilen links)</option></select></label><label>Textrichtung<select id="stRichtung"><option value="auto">automatisch</option><option value="0">waagrecht</option><option value="90">hochkant (von oben)</option><option value="270">hochkant (von unten)</option><option value="180">kopfüber</option><option value="315">schräg steigend</option><option value="45">schräg fallend</option></select></label><label>Schrift<select id="stSchrift"><option value="1">passend</option><option value="0.8">80 %</option><option value="0.65">65 %</option><option value="0.5">50 %</option></select></label><label><span><input id="stSchnitt" type="checkbox" checked> Schnittkante</span></label></div>
  <div class="reihe">${knopf("stEinzeln", "Liste verteilen", 'class="primary"')}${knopf("stAufEins", "Alle auf ein Etikett")}${knopf("stMal", "Design vervielfachen")}</div>
</div>
<div>
  <h2>Feld</h2>
  <p class="hint" id="stKeine">Feld anklicken zum Bearbeiten, ziehen zum Verschieben, Ecke für die Größe. {n} = laufende Nummer, {datum} = heute.</p>
  <div id="stEigen" hidden style="display:flex;flex-direction:column;gap:8px">
    <textarea id="stText" rows="3"></textarea>
    <div class="reihe" data-nur="text"><label>Schrift<select data-f="font">${["Segoe UI", "Arial", "Arial Narrow", "Bahnschrift", "Consolas", "Times New Roman", "Impact"].map(f => `<option>${f}</option>`).join("")}</select></label><label>Größe (0 = passt)<input data-f="size" type="number" min="0" max="200"></label></div>
    <div class="reihe" data-nur="text"><label>Ausrichtung<select data-f="align"><option value="left">links</option><option value="center">mittig</option><option value="right">rechts</option></select></label><label><span><input type="checkbox" data-f="bold"> fett</span><span><input type="checkbox" data-f="italic"> kursiv</span></label></div>
    <label data-nur="text qr rahmen linie"><span><input type="checkbox" data-f="invert"> weiß auf schwarz</span></label>
    <label data-nur="rahmen">Strichstärke (mm)<input data-f="stroke" type="number" step="0.1" min="0.1"></label>
    <div class="reihe"><label>X<input data-f="x" type="number" step="0.5"></label><label>Y<input data-f="y" type="number" step="0.5"></label></div>
    <div class="reihe"><label>Breite<input data-f="w" type="number" step="0.5" min="0.3"></label><label>Höhe<input data-f="h" type="number" step="0.5" min="0.3"></label></div>
    <label>Drehen<select data-f="rot">${[0, 45, 90, 135, 180, 225, 270, 315].map(g => `<option value="${g}">${g}°</option>`).join("")}</select></label>
    <div class="reihe">${knopf("stFuellen", "Ganze Fläche")}${knopf("stDoppelt", "Doppeln")}${knopf("stWeg", "Löschen")}</div>
  </div>
  <h2>Drucken</h2>
  <div class="reihe"><label>Kopien<input id="stMenge" type="number" min="1" max="200" value="1"></label><label>Serie {n}<input id="stSerie" type="number" min="1" max="500" value="1"></label><label>ab Nr.<input id="stStart" type="number" min="0" value="1"></label></div>
  <div class="reihe" data-art="niimbot"><label>Dichte<select id="stDichte"><option>1</option><option>2</option><option>3</option></select></label><label>Versatz X<input id="stOffX" type="number" step="0.5"></label><label>Versatz Y<input id="stOffY" type="number" step="0.5"></label></div>
  <div data-art="bogen" style="display:flex;flex-direction:column;gap:6px"><label>Beginnen bei Feld<input id="stPosition" type="number" min="1" value="1"></label><label><span><input id="stVoll" type="checkbox" checked> ein Etikett füllt den ganzen Bogen</span></label></div>
  <button id="stDruck" class="primary big">Drucken</button>
  <button id="stAbbruch" class="big" hidden>✖ Druck abbrechen</button>
  <p class="hint" id="stStatus">Strg+P druckt.</p>
</div></div>
<input id="stBildDatei" type="file" accept="image/*" hidden><input id="stFotoDatei" type="file" accept="image/*" hidden>`;

  function init() {
    $("tab-etiketten").innerHTML = HTML();
    ui = { ...ui, ...store.get("stUi", {}) };
    doc = store.get("stDoc", null) ?? { w: 40, h: 12, el: [el("text", { x: 1, y: 1, w: 38, h: 10, text: "Text" })] };
    auswahlen(); vorlagenListe();
    const tab = $("tab-etiketten");
    tab.addEventListener("click", (ev) => {
      const neu = ev.target.dataset?.neu; if (neu) return neuesElement(neu);
      const zk = ev.target.closest(".st-symbole button");
      if (zk) {
        const e = gewaehlt(), z = SYMBOLE[zk.dataset.z];
        if (e?.t === "text") { merken(); const t = $("stText"); t.setRangeText(z, t.selectionStart, t.selectionEnd, "end"); feldSetzen(e, t.value); return zeigen(); }
        return dazu(el("text", { x: 1, y: 1, w: Math.min(doc.w, doc.h) - 2, h: Math.min(doc.w, doc.h) - 2, text: z }));
      }
    });
    const bei = (id, fn) => { $(id).onclick = fn; };
    bei("stNeuDrucker", neuerDrucker);
    bei("stRolle", async () => { status("Lese Rolle…"); await rolleNativ(); status($("rollInfo").textContent || "Rolle gelesen."); });
    bei("stTeilen", () => teilen(Math.max(1, +$("stSp").value || 1), Math.max(1, +$("stZe").value || 1), [], $("stLinien").checked));
    bei("stSpeichern", vorlageSpeichern); $("stVorlagen").onclick = vorlageKlick;
    bei("stZurueck", () => schritt(verlaufZurueck, verlaufVor)); bei("stVor", () => schritt(verlaufVor, verlaufZurueck));
    bei("stLeer", () => { merken(); doc.el = []; doc.fest = false; waehle(null); });
    bei("stCam", () => kameraAn(store.get("stKamera", "")).then(() => { if (!strom) kameraAn(); }));
    bei("stAufnehmen", aufnehmen); bei("stKameraZu", kameraAus);
    $("stKameras").onchange = () => kameraAn($("stKameras").value);
    bei("stDatei", () => $("stFotoDatei").click());
    $("stFotoDatei").onchange = (ev) => { dateiBild(ev.target.files[0]); ev.target.value = ""; };
    bei("stFotoWeg", () => { foto = null; $("stFoto").hidden = $("stFotoWeg").hidden = true; });
    bei("stMik", async () => { $("stAnsage").focus(); await guard(() => api("/api/diktat", { method: "POST" })); });
    bei("stKi", erkennen);
    $("stAnsage").onkeydown = (ev) => { if (ev.key === "Enter") erkennen(); };
    bei("stAufEins", listeAufEins); bei("stEinzeln", listeEinzeln); bei("stMal", vervielfachen); bei("stVersand", versand);
    const wahlen = { je: "2", anordnung: "auto", richtung: "auto", schrift: "1", schnitt: true, ...store.get("stTeilung", {}) };
    $("stJe").value = wahlen.je; $("stAnordnung").value = wahlen.anordnung; $("stSchnitt").checked = wahlen.schnitt; $("stRichtung").value = wahlen.richtung; $("stSchrift").value = wahlen.schrift;
    for (const id of ["stJe", "stAnordnung", "stSchnitt", "stRichtung", "stSchrift", "stSp", "stZe"]) $(id).onchange = () => {
      store.set("stTeilung", { richtung: $("stRichtung").value, schrift: $("stSchrift").value, je: $("stJe").value, anordnung: $("stAnordnung").value, schnitt: $("stSchnitt").checked });
      if (id !== "stJe" && !nutztListe()) return;
      listeEinzeln();
    };
    $("stListe").value = store.get("stListe", "");
    $("stListe").oninput = () => { store.set("stListe", $("stListe").value); zeigen(); };
    bei("stBildNeu", () => $("stBildDatei").click());
    $("stBildDatei").onchange = (ev) => {
      const datei = ev.target.files[0]; ev.target.value = ""; if (!datei) return;
      createImageBitmap(datei).then(b => {
        const f = Math.min(1, 600 / Math.max(b.width, b.height)), c = document.createElement("canvas");
        c.width = Math.round(b.width * f); c.height = Math.round(b.height * f); c.getContext("2d").drawImage(b, 0, 0, c.width, c.height);
        dazu(el("bild", { x: 0.5, y: 0.5, w: doc.w - 1, h: doc.h - 1, text: c.toDataURL("image/png") }));
      }).catch(() => status("Das Bild konnte nicht gelesen werden."));
    };
    $("stDrucker").onchange = () => { ui.drucker = $("stDrucker").value; auswahlen(); formatSetzen(); alles(); };
    $("stFormat").onchange = () => {
      if (aktuell().art === "bogen") ui.bogen = Number($("stFormat").value); else ui.format = $("stFormat").value;
      // Niimbot: Größe auch für die eingelegte Rolle merken
      if (aktuell().art === "niimbot" && [...$("lblSize").options].some(o => o.value === ui.format)) { $("lblSize").value = ui.format; $("lblSize").dispatchEvent(new Event("change")); }
      formatSetzen(); alles();
    };
    $("stBlatt").onpointerdown = ziehen;
    $("stBlatt").ondblclick = () => { if (gewaehlt() && !$("stText").hidden) { $("stText").focus(); $("stText").select(); } };
    let getippt = null;
    $("stText").oninput = () => { const e = gewaehlt(); if (!e) return; if (getippt !== e.id) { merken(); getippt = e.id; } feldSetzen(e, $("stText").value); zeigen(); };
    $("stText").onblur = () => { getippt = null; };
    for (const f of $("stEigen").querySelectorAll("[data-f]")) f.onchange = () => {
      const e = gewaehlt(); if (!e) return; merken();
      const n = f.dataset.f;
      e[n] = f.type === "checkbox" ? f.checked : f.type === "number" || n === "rot" ? Number(f.value) || 0 : f.value;
      zeigen();
    };
    bei("stFest", festhalten);
    bei("stFuellen", () => { const e = gewaehlt(); merken(); Object.assign(e, { x: 0.5, y: 0.5, w: doc.w - 1, h: doc.h - 1 }); alles(); });
    bei("stDoppelt", () => kopieren(gewaehlt())); bei("stWeg", loeschen);
    bei("stDruck", () => drucken()); bei("stNur", () => drucken(true));
    bei("stKeine0", () => alleStueck(0)); bei("stAlle1", () => alleStueck(1));
    bei("stAbbruch", () => { abbruch = true; status("Breche nach dem laufenden Etikett ab…"); });
    for (const [id, ziel] of [["stDichte", "lblDensity"], ["stOffX", "lblOffX"], ["stOffY", "lblOffY"]]) {
      $(id).value = $(ziel).value;
      $(id).onchange = () => { $(ziel).value = $(id).value; LabelSettings.save(); };
    }
    $("stStart").oninput = zeigen;
    tab.ondragover = (ev) => ev.preventDefault();
    tab.ondrop = (ev) => { ev.preventDefault(); dateiBild(ev.dataTransfer.files[0]); };
    addEventListener("paste", (ev) => { if (!tab.hidden) dateiBild([...ev.clipboardData.files][0]); });
    addEventListener("keydown", tasten);
    new ResizeObserver(() => zeigen()).observe($("stBuehne"));
    // Kamera beim Verlassen des Reiters abschalten
    new MutationObserver(() => { if (tab.hidden) kameraAus(); }).observe(tab, { attributes: true, attributeFilter: ["hidden"] });
  }

  // Aufgerufen beim Öffnen des Reiters und wenn eine Rolle erkannt wurde.
  function load() { rolleUebernehmen(); alles(); }

  return { init, load, zeigen: () => zeigen() };
})();
