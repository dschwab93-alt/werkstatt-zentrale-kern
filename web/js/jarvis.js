// Jarvis: versteht die Befehle der Zentrale lokal (ohne Tokens). Nur eine Recherche geht an die Cloud.
// Er kann ausschließlich, was hier steht: kein Haus, keine Mails.
(() => {
  const RECHERCHE = /^(bitte\s+)?(recherchier\w*|google\w*|such\w*\s+(mal\s+)?(im|in dem)\s+(internet|netz)|frag\w*\s+(das\s+)?(internet|netz))\b/i;
  const ZAHL = { ein: 1, eine: 1, einen: 1, eins: 1, zwei: 2, drei: 3, vier: 4, "fünf": 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, "zwölf": 12 };
  const BEHAELTER = "((?:test[- ]?)?(?:kiste|box|fach|schublade))\\s+([\\wäöüÄÖÜ-]+(?:\\s+\\d+)?)";
  const REITER = { browser: "browser", "part-db": "partdb", partdb: "partdb", grocy: "grocy", spoolman: "spoolman", bestellen: "bestellen", stl: "dateien", dateien: "dateien", editor: "editor", fotos: "fotos", cad: "cad", platinen: "pcb", code: "code", "g-codes": "gcodes", drucker1: "drucker1", drucker2: "drucker2", etiketten: "etiketten", "geräte": "werkzeuge", einstellungen: "settings" };
  const FUELL = /\b(wo|wie|viel|viele|liegt|liegen|ist|sind|habe|hab|ich|noch|der|die|das|den|dem|ein|eine|einen|mir|mal|bitte|such|suche|finde|zeig|stl|modell|datei|druckdatei|für|von|an)\b/gi;
  const verlauf = [];
  let bereit = false, timer = 0;

  const zahlen = (t) => t.replace(/[a-zäöüß]+/gi, w => ZAHL[w.toLowerCase()] ?? w);
  const behaelter = (m) => `${m[1][0].toUpperCase()}${m[1].slice(1)} ${zahlen(m[2])}`;
  const stichworte = (t) => t.replace(FUELL, " ").replace(/[?.!,]/g, " ").split(/\s+/).filter(Boolean);
  const passt = (liste, woerter) => woerter.length ? liste.filter(e => { const h = JSON.stringify(e).toLowerCase(); return woerter.every(w => h.includes(w.toLowerCase().replace(/(?<=\w{4})(en|n|e)$/, ""))); }) : [];
  const posten = (p) => p.lots.map(l => `${l.unknown ? "?" : l.amount}× in ${l.location || "ohne Lagerort"}`).join(", ") || "ohne Bestand";

  const teile = async () => (await api("/api/partdb-parts")).parts;
  // "Kiste TEST 99" findet auch den Lagerort "TEST-99".
  const gleichOrt = (ort, name) => { const n = (x) => x.toLowerCase().replace(/[\s-]/g, ""); return !!ort && (n(ort) === n(name) || n(ort) === n(name).replace(/^(kiste|box|fach|schublade)/, "")); };
  const inKiste = async (name) => (await teile()).flatMap(p => p.lots.filter(l => gleichOrt(l.location, name)).map(l => ({ menge: l.unknown ? 1 : l.amount, name: p.name, ort: l.location_id })));

  // Wie in Home Assistant: erst lokal, sonst das Sprachmodell (nur mit den Werkzeugen der Zentrale).
  async function cloud(t) {
    const a = await api("/api/frage", { method: "POST", body: { verlauf: [...verlauf, { role: "user", content: t }] } });
    verlauf.push({ role: "user", content: t }, { role: "assistant", content: a.antwort });
    a.aktionen.forEach(x => {
      if (x.typ === "reiter") showTab(x.name);
      if (x.typ === "kiste") guard(() => Kiste.einlagern(x.kiste, x.inhalt));
      if (x.typ === "spulenbox") { showTab("spoolman"); $("aiText").value = x.satz; $("aiGo").click(); }
      if (x.typ === "bauteil") { showTab("partdb"); const k = $("pdNeu"); k.dataset.name = x.name; k.dataset.beschreibung = x.beschreibung; k.click(); }
    });
    return `☁ ${a.antwort}`;
  }

  const FARBEN = { rot: "red", blau: "blue", grün: "green", schwarz: "black", weiß: "white", grau: "gr[ae]y", gelb: "yellow", orange: "orange", lila: "violett|purple", pink: "rosa", braun: "brown", silber: "silver", gold: "gold", transparent: "clear" };
  function sortiment(t, alle) {
    const farbe = Object.keys(FARBEN).find(f => new RegExp(`(^|\\s)${f}(e[smnr]?)?(?=\\s|\\?|,|$)`, "i").test(t));
    const art = t.match(/\b(pla|petg|abs|asa|tpu|pa12|pa6)\b/i)?.[1].toLowerCase();
    const muster = farbe && new RegExp(`(^|[\\s-])(${farbe}|${FARBEN[farbe]})($|[\\s-])`, "i");
    const sorten = new Map();
    let n = 0, summe = 0;
    for (const s of alle) {
      const f = s.filament, g = s.remaining_weight || 0;
      if (s.archived || g <= 0 || (art && !(f.material ?? "").toLowerCase().includes(art)) || (muster && !muster.test(f.name ?? ""))) continue;
      const zu = !(s.tags?.length) && g >= (s.initial_weight ?? f.weight ?? Infinity);
      const name = `${f.material ?? ""} ${f.vendor?.name ?? ""} ${f.name ?? ""}`.trim();
      const x = sorten.get(name) ?? { offen: 0, offenG: 0, zu: 0, zuG: 0 };
      if (zu) { x.zu++; x.zuG += g; } else { x.offen++; x.offenG += g; }
      sorten.set(name, x); n++; summe += g;
    }
    if (!n) return "Keine passende Spule.";
    const zeilen = [...sorten].sort((a, b) => a[0].localeCompare(b[0])).map(([name, x]) =>
      `${name}: ${[x.offen && `${x.offen} offen ${Math.round(x.offenG)} g`, x.zu && `${x.zu} verschlossen ${Math.round(x.zuG)} g`].filter(Boolean).join(", ")}`);
    return `${n === 1 ? "1 Spule" : `${n} Spulen`}, zusammen ${Math.round(summe)} g. ${zeilen.join("; ")}.`;
  }

  function vorrat(was, bestand) {
    const worte = was.toLowerCase().replace(/^(welche[nrs]?|noch|eine?n?)\s+/, "").split(/\s+/);
    const da = bestand.filter(x => x.amount > 0 && worte.every(w => x.product.name.toLowerCase().includes(w)));
    return da.length ? `Ja: ${da.map(x => `${x.amount}× ${x.product.name}`).join(", ")}.` : `Nein, ${was} steht nicht im Vorrat.`;
  }

  async function ausfuehren(text) {
    const t = text.replace(/^(hey\s+|hallo\s+)?jarvis[,:]?\s*/i, "").replace(/[.!]+$/, "").trim();
    let m;
    if (RECHERCHE.test(t)) return cloud(t);
    if (/\bspulen?\b/i.test(t) && /\bbox\b/i.test(t) && /\d|\b(eins|zwei|drei|vier|fünf)\b/i.test(t)) {
      showTab("spoolman"); $("aiText").value = t; $("aiGo").click();
      return "An den Box-Assistenten übergeben.";
    }
    if ((m = t.match(new RegExp(`etikett.*?${BEHAELTER}`, "i")))) {
      const name = behaelter(m), inhalt = await inKiste(name);
      if (!inhalt.length) return `In ${name} ist nichts gebucht.`;
      Kiste.etikett(name, inhalt[0].ort, inhalt).catch(e => toast(e.message, true));
      return `Etikett für ${name} vorbereitet.`;
    }
    if ((m = t.match(new RegExp(`^was\\s+(?:ist|liegt|befindet sich)\\s+in\\s+(?:der\\s+)?${BEHAELTER}`, "i")))) {
      const name = behaelter(m), inhalt = await inKiste(name);
      return inhalt.length ? `In ${name}: ${inhalt.map(x => `${x.menge}× ${x.name}`).join(", ")}.` : `In ${name} ist nichts gebucht.`;
    }
    // "In Kiste 3 liegen …" oder "Leg … in Kiste 3"
    const vorn = t.match(new RegExp(`in\\s+(?:der\\s+|die\\s+)?${BEHAELTER}\\s+(?:liegt|liegen|ist|sind|kommt|kommen)\\s+(.+)$`, "i"));
    const hinten = t.match(new RegExp(`^(?:leg\\w*|pack\\w*|tu\\w*|buch\\w*)\\s+(.+?)\\s+in\\s+(?:die\\s+)?${BEHAELTER}`, "i"));
    if (vorn || hinten) {
      const name = behaelter(vorn ? vorn : [null, hinten[2], hinten[3]]);
      const inhalt = zahlen(vorn ? vorn[3] : hinten[1]).split(/\s*(?:,|;|\bund\b|\bsowie\b|\baußerdem\b)\s*/i).filter(Boolean).join("\n");
      Kiste.einlagern(name, inhalt).catch(e => toast(e.message, true));
      return `${name}: bitte prüfen und bestätigen.`;
    }
    if ((m = t.match(/^(?:zeig|öffne|geh\w*)\b.*?(part-?db|grocy|spoolman|bestellen|stl|dateien|editor|fotos|cad|platinen|code|g-codes|drucker1|drucker2|etiketten|geräte|einstellungen|browser)/i))) {
      showTab(REITER[m[1].toLowerCase()]);
      return `${m[1]} ist offen.`;
    }
    const woerter = stichworte(t);
    if (/\b(stl|modell|druckdatei|datei|such\w*|finde)\b/i.test(t)) {
      const treffer = passt((await api("/api/3d/liste")).produkte, woerter);
      if (treffer.length) { showTab("dateien"); return `${treffer.length} in der Bibliothek: ${treffer.slice(0, 5).map(p => p.name ?? p.produkt ?? p.pfad).join(", ")}.`; }
    }
    // Lebensmittel aus Grocy: "Habe ich noch Spaghetti im Haus?"
    const essen = !/filament|spule|\b(pla|petg|abs|asa|tpu|pa12|pa6)\b/i.test(t) &&
      t.match(/^(?:habe?n?\s+(?:ich|wir)|gibt\s+es|sind|ist)\s+(?:(?:noch|hier)\s+)*(.+?)\s+(?:im\s+haus|zu\s*hause|daheim|im\s+vorrat|vorrätig|da)\b/i);
    if (essen) return vorrat(essen[1], await api("/api/grocy/stock"));
    // Ganzes Spulen-Sortiment mit Farbe und offen/verschlossen (wie jarvis_filament.py).
    if (/\b(spule\w*|filament\w*|pla|petg|abs|asa|tpu|pa12|pa6)\b/i.test(t)) return sortiment(t, await api("/api/spoolman/spool"));
    const funde = passt(await teile(), woerter);
    if (funde.length) return funde.slice(0, 5).map(p => `${p.name}: ${posten(p)}`).join("; ") + ".";
    return cloud(t);
  }

  const zeile = (klasse, text) => {
    const d = document.createElement("div");
    d.className = `karte frag-${klasse}`;
    d.textContent = text;
    $("fragVerlauf").append(d);
    d.scrollIntoView({ block: "nearest" });
    return d;
  };
  // Dieselbe Stimme wie Jarvis in Home Assistant; ohne HA die Windows-Stimme.
  let ton = null;
  const still = () => { ton?.pause(); window.speechSynthesis?.cancel(); };
  async function sprich(text) {
    still();
    const satz = text.replace(/^☁ /, "").replace(/[*#]/g, "").slice(0, 400);
    try {
      const { url } = await api("/api/jarvis/stimme", { method: "POST", body: { text: satz } });
      ton = new Audio(url);
      await ton.play();
    } catch {
      const u = new SpeechSynthesisUtterance(satz);
      u.lang = "de-DE";
      window.speechSynthesis?.speak(u);
    }
  }
  const lage = (text, an) => { $("jvStatus").textContent = text; $("jvKern").classList.toggle("an", !!an); };

  async function senden() {
    clearTimeout(timer);
    const text = $("fragText").value.trim();
    if (!text || bereit) return;
    bereit = true; $("fragText").value = "";
    zeile("ich", text);
    lage("Moment…", true);
    const karte = zeile("ki", "…");
    try {
      const antwort = await ausfuehren(text);
      karte.textContent = antwort;
      sprich(antwort);
    } catch (e) {
      karte.textContent = `⚠️ ${e.message}`;
    } finally {
      bereit = false;
      lage("Tippe auf den Kern und sprich");
    }
  }

  // Kern antippen: Windows-Spracheingabe an; nach kurzer Pause wird von selbst abgeschickt.
  $("jvKern").onclick = () => { still(); $("fragText").focus(); lage("Ich höre…", true); guard(() => api("/api/diktat", { method: "POST" })); };
  $("fragText").oninput = () => { clearTimeout(timer); timer = setTimeout(senden, 2000); };
  $("fragText").onkeydown = (e) => { if (e.key === "Enter") senden(); };
})();
