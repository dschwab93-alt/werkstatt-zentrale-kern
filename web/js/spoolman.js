// Bereich Spoolman: Spulen ansehen, Verbrauch/Gewicht/Lagerort buchen, neue Spule, Spulen-Etiketten.
const Spoolman = (() => {
  let url = "", spools = [], filaments = [], locations = [];

  const f = (s) => s.filament ?? {};
  const remaining = (s) => s.remaining_weight ?? null;
  const fullWeight = (s) => s.initial_weight ?? f(s).weight ?? null;
  const percent = (s) => remaining(s) != null && fullWeight(s) ? Math.max(0, Math.min(100, remaining(s) / fullWeight(s) * 100)) : null;
  const title = (s) => f(s).name || f(s).material || `Spule ${s.id}`;
  const vendor = (s) => f(s).vendor?.name ?? "";

  const temp = (s) => [f(s).settings_extruder_temp && `Düse ${f(s).settings_extruder_temp}°`, f(s).settings_bed_temp && `Bett ${f(s).settings_bed_temp}°`].filter(Boolean).join(" · ");
  function spoolLabel(s) {
    return {
      key: `spool:${s.id}`, kind: "Spule",
      label: {
        lines: [{ text: `#${s.id} ${title(s)}` }, { text: [vendor(s), f(s).material].filter(Boolean).join(" · ") }, ...(temp(s) ? [{ text: temp(s) }] : [])],
        code: { type: "qr", value: `${url}/spool/show/${s.id}` },
      },
    };
  }

  // ---------- RFID ----------
  const tagZahl = (s) => s.tags?.length ?? 0;
  const norm = (u) => String(u).replace(/[^0-9a-f]/gi, "").toUpperCase();
  let einlesen = false; // einmal gestartet: ein Klick auf die Karte genügt
  let lernId = null, stempel = null, refill = false, wiegen = false;
  const rfid = (text) => { $("smScan").textContent = text; $("folgeInfo").textContent = text; };

  let pruefen = false;

  const nummer = (id) => { $("smNr").textContent = id ? `#${id}` : ""; };

  // Quittungston: n Pieptöne; tief = nicht gebucht.
  let audio = null;
  function piep(n = 1, hz = 880) {
    audio ??= new AudioContext(); audio.resume();
    for (let i = 0; i < n; i++) {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.22;
      o.frequency.value = hz; g.gain.value = 0.25;
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.14);
    }
  }

  // Etikett direkt drucken (nur in der Programm-App). Bei Bluetooth-Abbruch bis zu drei Versuche, jeder steht in druck.log.
  let druckt = false;
  async function etikettDrucken(s, menge = 1) {
    if (!nativ) { rfid("Drucken geht nur in der Programm-App."); return; }
    if (druckt) { toast("Es wird schon gedruckt – kurz warten.", true); return; }
    druckt = true;
    try {
      const canvas = document.createElement("canvas");
      renderLabel(canvas, spoolLabel(s).label);
      const body = { jobs: [{ png: canvas.toDataURL("image/png"), qty: menge }], density: Number($("lblDensity").value) };
      rfid(`Drucke Etikett #${s.id}…`);
      for (let versuch = 1; ; versuch++) {
        try { await api("/api/print", { method: "POST", body }); log(`DRUCK #${s.id} ok (Versuch ${versuch})`); break; }
        catch (e) {
          log(`DRUCK-FEHLER #${s.id} Versuch ${versuch}: ${e.message}`);
          if (versuch >= 3) throw e;
          rfid(`Etikett #${s.id}: Versuch ${versuch} fehlgeschlagen, neuer Versuch…`);
          await new Promise(r => setTimeout(r, 4000));
        }
      }
      rfid(`Etikett #${s.id} gedruckt.`);
    } catch (e) {
      rfid(`Etikett #${s.id} nicht gedruckt: ${e.message} – mit 🖨 nochmal versuchen.`);
      toast(`Etikett #${s.id} nicht gedruckt`, true);
    } finally { druckt = false; }
  }

  // Fragt die Anzahl ab (1–12), auch nach dem Einlesen: nichts druckt von selbst.
  async function druckFrage(s, kopf = "Beide gescannt") {
    const r = await dialog(`${kopf}: #${s.id} ${title(s)}`, [{ key: "n", label: "Anzahl Etiketten", type: "select", value: 1,
      options: Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: String(i + 1) })) }], "Drucken");
    if (r) await etikettDrucken(s, Number(r.n));
  }

  // Ohne Chip und noch voll = nie eingelesen = verschlossen.
  const zu = (s) => !tagZahl(s) && (remaining(s) ?? 0) >= (s.initial_weight ?? f(s).weight ?? Infinity);

  // Ein Etikett für eine Kiste: alle angehakten Spulen stehen mit Nummer und Name drauf.
  async function boxEtikett() {
    const drin = spools.filter(s => Queue.has(`spool:${s.id}`)).sort((a, b) => a.id - b.id);
    if (!drin.length) { rfid("Box-Etikett: erst die Spulen anhaken, die in die Box kommen."); return; }
    const r = await dialog("Box-Etikett", [{ key: "nr", label: "Box-Nummer oder Name", type: "text", value: "1" }], "In die Warteschlange");
    if (!r?.nr) return;
    const namen = drin.map(s => `#${s.id} ${vendor(s)} ${title(s)}`);
    const zeilen = namen.length <= 4 ? namen : drin.map(s => `#${s.id}`).join(", ").match(/.{1,28}(, |$)/g);
    Queue.remove(drin.map(s => `spool:${s.id}`));
    Queue.add([{ kind: "Box", lines: [{ text: `Box ${r.nr}` }, ...zeilen.map(text => ({ text }))] }]);
    render();
  }

  // Reine Nummern-Sätze („in Box 1 ist #1 bis #5“) ohne API verstehen; sonst null.
  function nummernSatz(satz) {
    const worte = ["null", "eins", "zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht", "neun", "zehn", "elf", "zwölf",
      "dreizehn", "vierzehn", "fünfzehn", "sechzehn", "siebzehn", "achtzehn", "neunzehn", "zwanzig", "einundzwanzig", "zweiundzwanzig", "dreiundzwanzig", "vierundzwanzig"];
    let t = satz.toLowerCase().replace(/[a-zäöüß]+/g, w => w === "ein" ? "1" : worte.includes(w) ? String(worte.indexOf(w)) : w);
    const box = t.match(/(?:box|kiste)\s*(?:nummer\s*|#\s*)?(\d+)/);
    if (!box) return null;
    t = t.replace(box[0], " ");
    const ids = new Set();
    t = t.replace(/(\d+)\s*(?:bis|-|–)\s*(?:(?:hashtag|nummer|#)\s*)?(\d+)/g, (_, a, b) => { for (let i = +a; i <= +b && i < +a + 100; i++) ids.add(i); return " "; });
    t = t.replace(/\d+/g, n => { ids.add(+n); return " "; });
    const rest = t.replace(/[^a-zäöüß]+/g, " ").split(" ").filter(w => w && !/^(in|die|der|das|den|ist|sind|kommt|kommen|liegt|liegen|drin|rein|pack|packe|tu|filament|filamente|spule|spulen|hashtag|nummer|und|sowie|plus|ey|guck|mal|so|oder|also|da|jetzt)$/.test(w));
    return rest.length || !ids.size ? null : { box: box[1], spulen: [...ids], frage: "" };
  }

  async function mikro() {
    $("aiText").value = "";
    $("aiText").focus();
    await guard(() => api("/api/diktat", { method: "POST" }));
  }

  // Satz -> Claude -> Rückfrage -> Lagerort setzen und Box-Etikett drucken.
  async function assistent() {
    const text = $("aiText").value.trim();
    if (!text) return;
    rfid("Ich lese…");
    await guard(async () => {
      await load();
      const a = nummernSatz(text) ?? await api("/api/assistent", { method: "POST", body: { text } });
      const drin = spools.filter(s => a.spulen.includes(s.id)).sort((x, y) => x.id - y.id);
      if (a.frage || !a.box || !drin.length) { rfid(a.frage || "Nicht verstanden – bitte Box und Spulen nennen."); return; }
      const namen = drin.map(s => `#${s.id} ${vendor(s)} ${title(s)}`);
      if (!confirm(`Box ${a.box}:\n${namen.join("\n")}\n\nLagerort setzen und Etikett drucken?`)) { rfid("Abgebrochen."); return; }
      const ort = /^box/i.test(a.box) ? a.box : `Box ${a.box}`;
      for (const s of drin) await api(`/api/spoolman/spool/${s.id}`, { method: "PATCH", body: { location: ort } });
      const zeilen = namen.length <= 4 ? namen : drin.map(s => `#${s.id}`).join(", ").match(/.{1,28}(, |$)/g);
      const canvas = document.createElement("canvas");
      await rolleNativ();
      renderLabel(canvas, { lines: [{ text: ort }, ...zeilen.map(t => ({ text: t }))] });
      await api("/api/print", { method: "POST", body: { jobs: [{ png: canvas.toDataURL("image/png"), qty: 1 }], density: Number($("lblDensity").value) } });
      $("aiText").value = "";
      await load();
      rfid(`${ort}: ${drin.length} Spulen, Etikett gedruckt.`);
    });
  }

  function zaehler() {
    const da = spools.filter(s => !s.archived);
    $("smZahl").textContent = `Mit Chip: ${da.filter(tagZahl).length} · verschlossen: ${da.filter(zu).length} · von ${da.length}`;
  }

  // Refill: Chips der leeren Spule auf eine neue Spule umziehen, alte archivieren, dann nach dem Etikett fragen.
  async function refillSpule(alt) {
    const uids = (alt.tags ?? []).map(t => t.uid);
    const r = await dialog(`Refill: #${alt.id} ${title(alt)} ist leer`, [
      { key: "filament", label: "Neues Filament auf diesem Kern", type: "select", value: alt.filament.id,
        options: filaments.map(x => ({ value: x.id, label: `${x.vendor?.name ?? ""} ${x.name ?? ""} (${x.material ?? ""})`.trim() })),
        hint: `#${alt.id} wird archiviert, ${uids.length} Chip(s) ziehen auf die neue Spule um.` },
    ], "Umziehen");
    if (!r) { rfid("Refill abgebrochen, nichts geändert."); return; }
    await guard(async () => {
      const neu = await api("/api/spoolman/spool", { method: "POST", body: { filament_id: Number(r.filament), location: alt.location || undefined } });
      for (const u of uids) await api(`/api/spoolman/spool/${alt.id}/tag/${encodeURIComponent(u)}`, { method: "DELETE" });
      // Handy-Feld leeren, sonst holt der Abgleich die Chips zur alten Spule zurück
      await api(`/api/spoolman/spool/${alt.id}`, { method: "PATCH", body: { archived: true, extra: { spooltag_tag: JSON.stringify("") } } });
      for (const u of uids) await api(`/api/spoolman/spool/${neu.id}/tag`, { method: "POST", body: { uid: u, format: "ntag" } });
      await api("/api/spool-sync", { method: "POST" });
      await load();
      const spule = spools.find(s => s.id === neu.id);
      nummer(neu.id); rfid(`#${alt.id} archiviert, neue Spule #${neu.id} hat die Chips.`);
      await druckFrage(spule, uids.length >= 2 ? "Beide gescannt" : "Chip übernommen");
    });
  }

  async function wiege(s) {
    const r = await dialog(`Wiegen: #${s.id} ${title(s)}`, [
      { key: "brutto", label: "Gewicht auf der Waage (g, mit Spule)", type: "text", value: "" },
      { key: "leer", label: "Leergewicht der Spule (g)", type: "text", value: s.spool_weight ?? f(s).spool_weight ?? "" },
    ], "Speichern");
    if (!r || r.brutto === "" || r.leer === "") { rfid(`#${s.id}: nichts gespeichert.`); return; }
    const rest = Math.max(0, Math.round(zahl(r.brutto) - zahl(r.leer)));
    await patch(s, { spool_weight: zahl(r.leer), remaining_weight: rest }, `#${s.id}: ${rest} g Rest`);
    rfid(`#${s.id}: ${rest} g gespeichert. Nächste Spule an den Leser halten.`);
  }

  // Falsch gebuchte Chips: beim neuen Scannen ziehen sie einfach um.
  const frisch = new Map();   // gerade gebuchte Chips, damit Doppelablesungen nichts verschieben
  let loest = false;
  async function loesen(spule, uids) {
    loest = true;
    try {
    for (const u of uids) await api(`/api/spoolman/spool/${spule.id}/tag/${encodeURIComponent(u)}`, { method: "DELETE" });
    // Handy-Feld leeren, sonst holt der Abgleich die Chips zurück
    await api(`/api/spoolman/spool/${spule.id}`, { method: "PATCH", body: { extra: { spooltag_tag: JSON.stringify("") } } });
    } finally { loest = false; }
  }
  async function chipsLoeschen(s) {
    if (!tagZahl(s) || !confirm(`#${s.id} ${title(s)}: ${tagZahl(s)} Chip(s) löschen? Die Spule bleibt.`)) return;
    if (lernId === s.id) lernId = null;
    await guard(async () => { await loesen(s, s.tags.map(t => t.uid)); await load(); }, `Chips von #${s.id} gelöscht`);
  }
  async function buchen(uid, id, vorher) {
    if (vorher) await loesen(vorher, vorher.tags.filter(t => norm(t.uid) === uid).map(t => t.uid));
    await api(`/api/spoolman/spool/${id}/tag`, { method: "POST", body: { uid, format: "ntag" } });
    await api("/api/spool-sync", { method: "POST" });
    frisch.set(uid, Date.now());
    await load();
    const spule = spools.find(s => s.id === id);
    return [spule, tagZahl(spule), vorher ? ` (von #${vorher.id} umgebucht)` : ""];
  }

  async function gescannt(uid) {
    uid = norm(uid);
    await load();
    const treffer = spools.find(s => s.tags?.some(t => norm(t.uid) === uid));
    if (pruefen) {   // nur nachsehen, nichts buchen
      nummer(treffer?.id); piep(1, treffer ? 880 : 300);
      rfid(treffer ? `Das ist #${treffer.id}: ${vendor(treffer)} ${title(treffer)} · ${Math.round(remaining(treffer) ?? 0)} g` : "Dieser Chip gehört zu keiner Spule.");
      return;
    }
    if (refill) {
      if (!treffer) { rfid(`Chip ${uid} gehört zu keiner Spule. Den Chip der leeren Spule halten.`); return; }
      refill = false;
      await refillSpule(treffer);
    } else if (wiegen && treffer) {
      nummer(treffer.id);
      await wiege(treffer);
    } else if (lernId && treffer?.id !== lernId) {
      const [spule, n, um] = await buchen(uid, lernId, treffer);
      nummer(lernId); piep(n >= 2 ? 2 : 1);
      rfid(`Tag ${uid} gespeichert bei #${lernId}${um} (${n}/2).` + (n >= 2 ? " Fertig – nächste Karte antippen." : " Jetzt den zweiten Tag."));
      if (n >= 2) { lernId = null; await druckFrage(spule); }
    } else if (treffer) {
      nummer(treffer.id); piep(1);
      rfid(`Erkannt: #${treffer.id} ${title(treffer)} (${tagZahl(treffer)}/2)` + (lernId && lernId !== treffer.id ? " – Tag ist schon vergeben, nichts geändert." : ""));
      $("smRows").querySelector(`tr[data-id="${treffer.id}"]`)?.scrollIntoView({ block: "center" });
    } else piep(1, 300), rfid(`Unbekannter Tag ${uid}. Bei der passenden Spule auf 📡 klicken, dann nochmal halten.`);
  }

  async function lauschen() {
    try {
      const l = await api("/api/spoolman/tag/reader");
      const neu = l.sort((a, b) => b.last_seen.localeCompare(a.last_seen))[0];
      const jetzt = neu ? neu.reader_id + neu.last_seen : "";
      if (stempel !== null && neu && jetzt !== stempel) await gescannt(neu.last_uid);
      stempel = jetzt;
    } catch (e) { rfid(`RFID: ${e.message}`); }
    setTimeout(lauschen, 1000);
  }

  async function leserStatus() {
    try {
      const s = await api("/api/leser");
      $("smLeser").textContent = Object.entries(s).map(([k, an]) => `${k.replace("rfid-", "")} ${an ? "🟢" : "🔴"}`).join("  ");
    } catch {}
    setTimeout(leserStatus, 10000);
  }

  // ---------- Selbst abgleichen: alle 10 s nachsehen, nur bei Änderungen neu zeichnen ----------
  let abbild = "";
  async function nachsehen() {
    try {
      if (!$("dialog").open && !loest) await api("/api/spool-sync", { method: "POST" });   // Scans vom Handy übernehmen
      if (!$("tab-spoolman").hidden && !$("dialog").open) {
        const [sp, fil] = await Promise.all([api("/api/spoolman/spool?allow_archived=true"), api("/api/spoolman/filament")]);
        sp.sort((a, b) => a.id - b.id);
        if (JSON.stringify([sp, fil]) !== abbild) await load(true);
      }
    } catch {}
    setTimeout(nachsehen, 10000);
  }

  // ---------- Pflegen ----------
  const zahl = (v) => String(v).trim() === "" ? undefined : Number(String(v).replace(",", "."));
  const filFelder = (x) => [
    { key: "vendor", label: "Hersteller", value: x.vendor?.name ?? "", list: [...new Set(filaments.map(y => y.vendor?.name).filter(Boolean))] },
    { key: "name", label: "Name / Farbe", value: x.name ?? "" },
    { key: "material", label: "Material", value: x.material ?? "PLA", list: [...new Set(filaments.map(y => y.material).filter(Boolean))] },
    { key: "color", label: "Farbcode (z. B. FF0000)", value: x.color_hex ?? "" },
    { key: "density", label: "Dichte g/cm³", value: x.density ?? 1.24 },
    { key: "weight", label: "Netto-Gewicht g", value: x.weight ?? 1000 },
    { key: "spool_weight", label: "Leerspule g", value: x.spool_weight ?? "" },
    { key: "et", label: "Düse °C", value: x.settings_extruder_temp ?? "" },
    { key: "bt", label: "Bett °C", value: x.settings_bed_temp ?? "" },
  ];

  async function filamentDaten(r, alt) {
    let vendor_id;
    const vn = r.vendor.trim();
    if (vn) vendor_id = ((await api("/api/spoolman/vendor")).find(v => v.name.toLowerCase() === vn.toLowerCase())
      ?? await api("/api/spoolman/vendor", { method: "POST", body: { name: vn } })).id;
    const body = {
      vendor_id, name: r.name.trim() || undefined, material: r.material.trim() || undefined,
      color_hex: r.color.trim().replace("#", "") || undefined, density: zahl(r.density), diameter: alt?.diameter ?? 1.75,
      weight: zahl(r.weight), spool_weight: zahl(r.spool_weight),
      settings_extruder_temp: zahl(r.et), settings_bed_temp: zahl(r.bt),
    };
    return body;
  }

  async function newFilament() {
    const r = await dialog("Neues Filament", filFelder({}), "Anlegen");
    if (!r) return;
    await guard(async () => {
      await api("/api/spoolman/filament", { method: "POST", body: await filamentDaten(r) });
      await load();
    }, "Filament angelegt – jetzt „Neue Spule“");
  }

  async function editFilament(s) {
    const x = f(s);
    const r = await dialog(`Filament von #${s.id} (gilt für alle Spulen davon)`, filFelder(x), "Speichern");
    if (!r) return;
    await guard(async () => {
      await api(`/api/spoolman/filament/${x.id}`, { method: "PATCH", body: await filamentDaten(r, x) });
      await load();
    }, "Filament gespeichert");
  }

  async function editSpool(s) {
    const r = await dialog(`Spule #${s.id} – ${title(s)}`, [
      { key: "filament", label: "Filament", type: "select", value: f(s).id, options: filaments.map(x => ({ value: x.id, label: `${x.vendor?.name ?? ""} ${x.name ?? ""} (${x.material ?? ""})`.trim() })) },
      { key: "weight", label: "Restgewicht g", value: remaining(s) == null ? "" : Math.round(remaining(s)) },
      { key: "location", label: "Lagerort", value: s.location ?? "", list: locations },
      { key: "lot", label: "Chargen-Nr.", value: s.lot_nr ?? "" },
      { key: "comment", label: "Bemerkung", type: "textarea", value: s.comment ?? "" },
      { key: "was", label: "Außerdem", type: "select", value: "", options: [
        { value: "", label: "nur speichern" }, { value: "fil", label: "Filament-Daten bearbeiten" },
        { value: "arch", label: s.archived ? "aus dem Archiv holen" : "archivieren" }, { value: "del", label: "Spule löschen" }] },
    ], "Speichern");
    if (!r) return;
    if (r.was === "del") {
      if (!confirm(`Spule #${s.id} endgültig löschen? Das lässt sich nicht rückgängig machen.`)) return;
      await guard(async () => { await api(`/api/spoolman/spool/${s.id}`, { method: "DELETE" }); await load(); }, "Spule gelöscht");
      return;
    }
    const body = { filament_id: Number(r.filament), location: r.location || null, lot_nr: r.lot || null, comment: r.comment || null };
    const g = zahl(r.weight);
    if (g >= 0 && g !== Math.round(remaining(s) ?? NaN)) body.remaining_weight = g;
    if (r.was === "arch") body.archived = !s.archived;
    await patch(s, body, "Gespeichert");
    await load(true);
    if (r.was === "fil") await editFilament(spools.find(x => x.id === s.id));
  }

  async function load(still) {
    if (still !== true) $("smRows").innerHTML = `<tr><td colspan="8" class="hint">Lade Spulen…</td></tr>`;
    try {
      const [settings, sp, fil] = await Promise.all([api("/api/settings"), api("/api/spoolman/spool?allow_archived=true"), api("/api/spoolman/filament")]);
      url = settings.spoolman.url.replace(/\/$/, "");
      spools = sp.sort((a, b) => a.id - b.id);
      abbild = JSON.stringify([sp, fil]);
      filaments = fil.sort((a, b) => `${a.vendor?.name} ${a.name}`.localeCompare(`${b.vendor?.name} ${b.name}`, "de"));
      locations = [...new Set(spools.map(s => s.location).filter(Boolean))].sort((a, b) => a.localeCompare(b, "de"));
      try { (await api("/api/spoolman/location")).forEach(l => { if (!locations.includes(l)) locations.push(l); }); } catch {}
      const cur = $("smLocation").value;
      $("smLocation").innerHTML = `<option value="">Alle Lagerorte</option><option value="-">ohne Lagerort</option>` + locations.map(l => `<option>${esc(l)}</option>`).join("");
      $("smLocation").value = cur;
      render(); zaehler();
    } catch (e) {
      $("smRows").innerHTML = `<tr><td colspan="8" class="hint err">Spoolman nicht erreichbar: ${esc(e.message)}</td></tr>`;
    }
  }

  function passtStand(s) {
    const w = $("smStand").value;
    if (!w) return true;
    if (w === "ohne") return remaining(s) == null;
    return remaining(s) != null && (s.used_weight > 0) === (w === "offen");
  }

  function visible() {
    const q = $("smSearch").value.toLowerCase().trim(), loc = $("smLocation").value, arch = $("smArchived").checked;
    return spools.filter(s =>
      (arch || !s.archived) &&
      (!loc || (loc === "-" ? !s.location : s.location === loc)) &&
      (!$("smOffen").checked || tagZahl(s) < 2) && passtStand(s) &&
      (!q || `${s.id} ${title(s)} ${vendor(s)} ${f(s).material} ${s.location ?? ""} ${s.comment ?? ""}`.toLowerCase().includes(q)));
  }

  function render() {
    const list = visible();
    if (!list.length) { $("smRows").innerHTML = `<tr><td colspan="8" class="hint">Keine Spulen gefunden.</td></tr>`; return; }
    $("smRows").innerHTML = list.map(s => {
      const pct = percent(s), color = f(s).color_hex ? `#${f(s).color_hex.slice(0, 6)}` : "transparent";
      return `<tr data-id="${s.id}"${s.archived ? ' class="archived"' : ""}>
        <td><input type="checkbox" class="sel" title="In die Etiketten-Warteschlange"${Queue.has(`spool:${s.id}`) ? " checked" : ""}></td>
        <td><span class="swatch" style="background:${color}"></span></td>
        <td><div class="name">${esc(title(s))} <span class="muted small">#${s.id}</span></div><div class="sub">${esc([vendor(s), f(s).material].filter(Boolean).join(" · "))}</div></td>
        <td class="weight"><button class="amount" title="Restgewicht setzen">${remaining(s) == null ? "?" : `${Math.round(remaining(s))} g`}</button>
          ${pct == null ? "" : `<div class="bar"><div style="width:${pct}%"></div></div>`}</td>
        <td><button class="link loc" title="Lagerort ändern">${esc(s.location || "–")}</button></td>
        <td class="ok small">${Queue.isPrinted(`spool:${s.id}`) ? "✓" : ""}</td>
        <td class="small">${tagZahl(s) >= 2 ? "✅ 2/2" : `⚠ ${tagZahl(s)}/2`}</td>
        <td class="small">${[!tagZahl(s) && spools.some(x => x.id > s.id && tagZahl(x)) ? "⏭ übersprungen" : "", zu(s) ? "📦 verschlossen" : ""].filter(Boolean).join(" · ")}</td>
        <td class="actions"><button class="mini edit" title="Bearbeiten">✏</button><button class="mini learn" title="Chips dieser Spule einlesen">📡 Einlesen</button><button class="mini use" title="Verbrauch buchen">− g</button><button class="mini label" title="In die Etiketten-Warteschlange">🏷</button><button class="mini print" title="Etikett jetzt drucken">🖨 Drucken</button><button class="mini unchip" title="Chips löschen (Spule bleibt)"${tagZahl(s) ? "" : " disabled"}>✖ Chips</button></td>
      </tr>`;
    }).join("");
  }

  async function patch(s, body, okText) {
    await guard(async () => {
      Object.assign(s, await api(`/api/spoolman/spool/${s.id}`, { method: "PATCH", body }));
      render();
    }, okText);
  }

  async function newSpool() {
    if (!filaments.length) { toast("Keine Filamente in Spoolman", true); return; }
    const r = await dialog("Neue Spule", [
      { key: "filament", label: "Filament", type: "select", value: filaments[0].id, options: filaments.map(x => ({ value: x.id, label: `${x.vendor?.name ?? ""} ${x.name ?? ""} (${x.material ?? ""})`.trim() })) },
      { key: "weight", label: "Restgewicht in g (leer = voll)", type: "text", value: "" },
      { key: "location", label: "Lagerort", value: $("smLocation").value.replace(/^-$/, ""), list: locations },
      { key: "count", label: "Anzahl Spulen", type: "number", value: 1 },
    ], "Anlegen");
    if (!r) return;
    await guard(async () => {
      const created = [];
      for (let i = 0; i < Math.max(1, r.count || 1); i++) {
        const body = { filament_id: Number(r.filament), location: r.location || undefined };
        if (r.weight.trim()) body.remaining_weight = Number(r.weight.replace(",", "."));
        created.push(await api("/api/spoolman/spool", { method: "POST", body }));
      }
      await load();
      if (confirm(`${created.length} Spule(n) angelegt. Etiketten in die Warteschlange?`)) Queue.add(created.map(spoolLabel));
    });
  }

  function init() {
    for (const id of ["smSearch", "smLocation", "smArchived", "smStand"]) $(id).addEventListener("input", render);
    $("smReload").onclick = () => api("/api/spool-sync", { method: "POST" }).then(() => load(), () => load());
    $("smNewFil").onclick = newFilament;
    nachsehen();
    $("smOffen").addEventListener("input", render);
    api("/api/spool-sync", { method: "POST" }).catch(() => {});
    lauschen(); leserStatus();
    $("smNew").onclick = newSpool;
    $("smPruef").onclick = () => {
      pruefen = !pruefen; einlesen = false;
      lernId = null; nummer(""); refill = wiegen = false; $("smWiegen").textContent = "⚖ Wiegen";
      $("smPruef").textContent = pruefen ? "⏹ Prüfen beenden" : "🔍 Welche Spule ist das?";
      rfid(pruefen ? "Chip an den Leser halten – es wird nichts gebucht." : "");
    };
    $("smWiegen").onclick = () => {
      pruefen = false; wiegen = !wiegen; refill = false;
      $("smWiegen").textContent = wiegen ? "⚖ Wiegen beenden" : "⚖ Wiegen";
      rfid(wiegen ? "Wiegen: Spule auf die Waage, dann ihren Chip an den Leser halten." : "");
    };
    $("smRefill").onclick = () => { pruefen = false; refill = true; nummer(""); rfid("Refill: Chip der leeren Spule an den Leser halten."); };
    $("smSelAll").onclick = () => { visible().forEach(s => Queue.put(spoolLabel(s))); render(); };
    $("smBox").onclick = boxEtikett;
    $("aiGo").onclick = assistent;
    $("aiMik").onclick = mikro;
    $("aiText").onkeydown = (e) => { if (e.key === "Enter") assistent(); };
    $("smSelNone").onclick = () => { Queue.remove(visible().map(s => `spool:${s.id}`)); render(); };
    $("smRows").onclick = async (e) => {
      const tr = e.target.closest("tr[data-id]"); if (!tr) return;
      const s = spools.find(x => x.id === Number(tr.dataset.id)), t = e.target;
      if (t.classList.contains("sel")) t.checked ? Queue.put(spoolLabel(s)) : Queue.remove([`spool:${s.id}`]);
      else if (t.classList.contains("edit")) await editSpool(s);
      else if (t.classList.contains("learn")) {
        pruefen = false; $("smPruef").textContent = "🔍 Welche Spule ist das?";
        if (tagZahl(s) && confirm(`#${s.id} hat schon ${tagZahl(s)} Chip(s). Löschen und neu einlesen?`)) {
          await guard(async () => { await loesen(s, s.tags.map(t => t.uid)); await load(); });
        }
        einlesen = true; lernId = s.id; nummer(s.id); rfid(`Anlernen #${s.id} ${title(s)}: beide Tags nacheinander an den Leser halten.`); }
      else if (t.classList.contains("label")) { Queue.add([spoolLabel(s)]); render(); }
      else if (t.classList.contains("print")) await druckFrage(s, "Etikett");
      else if (t.classList.contains("unchip")) await chipsLoeschen(s);
      else if (t.classList.contains("use")) {
        const r = await dialog(`Verbrauch – ${title(s)}`, [{ key: "g", label: "Verbraucht (g)", type: "number", value: 10 }]);
        if (r?.g > 0) await guard(async () => { Object.assign(s, await api(`/api/spoolman/spool/${s.id}/use`, { method: "PUT", body: { use_weight: r.g } })); render(); }, `${r.g} g gebucht`);
      } else if (t.classList.contains("amount")) {
        const r = await dialog(`Restgewicht – ${title(s)}`, [{ key: "g", label: "Restgewicht (g)", type: "number", value: Math.round(remaining(s) ?? 0), hint: "Tipp: Spule wiegen und Leergewicht abziehen" }]);
        if (r && r.g >= 0) await patch(s, { remaining_weight: r.g }, "Gewicht gespeichert");
      } else if (t.classList.contains("loc")) {
        const r = await dialog(`Lagerort – ${title(s)}`, [{ key: "loc", label: "Lagerort", value: s.location ?? "", list: locations }]);
        if (r) await patch(s, { location: r.loc || null }, "Lagerort gespeichert");
      }
    };
    // Nur ein Klick wählt eine Spule (Vorschau + Rahmen); Mausbewegen ändert nichts.
    const wahl = document.head.appendChild(document.createElement("style"));
    $("smRows").addEventListener("click", (e) => {
      const tr = e.target.closest("tr[data-id]"), x = tr && spools.find(y => y.id === Number(tr.dataset.id));
      if (!x) return;
      wahl.textContent = `#smRows tr[data-id="${x.id}"] { outline: 3px solid #f59e0b; }`;
      updatePreview(spoolLabel(x).label);
      auswahl = { name: `#${x.id}`, drucken: () => druckFrage(x, "Etikett") };
      updateSummary();
      if (!einlesen || pruefen || e.target.closest("button, input")) return;
      lernId = tagZahl(x) < 2 ? x.id : null; nummer(x.id);
      rfid(lernId ? `Einlesen #${x.id} ${title(x)}: beide Chips dranhalten.` : `#${x.id} ist schon fertig eingelesen.`);
    });
    for (const ev of ["printed", "queuechanged"]) document.addEventListener(ev, render);
  }

  return { init, load };
})();
