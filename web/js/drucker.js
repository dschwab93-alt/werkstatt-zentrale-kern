// Drucker-Steuerung (Klipper über Moonraker).
const Drucker = (() => {
  const TEXT = { standby: "Bereit", printing: "Druckt", paused: "Pausiert", complete: "Fertig", cancelled: "Abgebrochen", error: "Fehler" };
  let aktiv = store.get("drucker", "Drucker1"), schritt = 10, letzte = {}, det = null, zaehler = 0;
  const zeit = (s) => `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min`;
  const pfad = () => `/api/drucker/${encodeURIComponent(aktiv)}`;

  async function tun(was, wert, achse) {
    await guard(() => api(pfad(), { method: "POST", body: { was, wert, achse } }), was === "notaus" ? "NOT-AUS gesendet" : "Gesendet");
  }

  const knopf = (was, text, extra = "") => `<button data-was="${was}" ${extra}>${text}</button>`;
  const eingabe = (was, titel, einheit) => `<div class="stell"><span>${titel}</span><strong id="ist-${was}">–</strong>
    <input id="in-${was}" type="number" placeholder="${einheit}">${knopf(was, "Setzen", `data-feld="in-${was}"`)}</div>`;

  function geruest() {
    $("drKarten").innerHTML = `
      <div class="dr-kopf"><div id="drWahl"></div>${knopf("notaus", "⛔ NOT-AUS", 'class="notaus"')}</div>
      <div class="dr-seite">
        <div class="spalte">
          <div class="karte"><h3>Kamera</h3><img id="drBild" alt="Kein Kamerabild"></div>
          <div class="karte"><h3>Status</h3><p id="drStatus">…</p><progress id="drBalken" max="1" value="0"></progress><p id="drInfo"></p>
            <div class="reihe">${knopf("pause", "⏸ Pause")}${knopf("resume", "▶ Fortsetzen")}${knopf("cancel", "✖ Abbrechen", 'class="gefahr"')}</div></div>
          <div class="karte"><h3>Konsole</h3><pre id="drKonsole"></pre>
            <div class="reihe"><input id="drBefehl" placeholder="G-Code eingeben, Enter sendet" style="flex:1">${knopf("neustart", "Klipper neu starten")}${knopf("firmware", "Firmware-Neustart")}</div></div>
          <div class="karte"><h3>Druckdateien</h3><div id="drDateien" class="liste"></div></div>
        </div>
        <div class="spalte">
          <div class="karte"><h3>Temperaturen</h3>${eingabe("duese", "Düse", "°C")}${eingabe("bett", "Bett", "°C")}<div id="drSensoren"></div></div>
          <div class="karte"><h3>Lüfter und Ausgänge</h3>${eingabe("luefter", "Bauteil", "%")}<div id="drLuefter"></div><div id="drAusgaenge"></div></div>
          <div class="karte"><h3>Bewegen</h3><p id="drPos"></p>
            <div class="reihe">Schritt ${[0.1, 1, 10, 50].map(s => `<button data-schritt="${s}">${s} mm</button>`).join("")}</div>
            <div class="kreuz">${["X", "Y", "Z"].map(a => `<div class="reihe"><b>${a}</b>${knopf("fahren", "−", `data-achse="${a}" data-richtung="-1"`)}${knopf("fahren", "+", `data-achse="${a}" data-richtung="1"`)}${knopf("home", `Home ${a}`, `data-achse="${a}"`)}</div>`).join("")}</div>
            <div class="reihe">${knopf("home", "🏠 Alle")}${knopf("extrudieren", "Filament rein", 'data-richtung="1"')}${knopf("extrudieren", "Filament raus", 'data-richtung="-1"')}${knopf("motoren_aus", "Motoren aus")}</div>
            ${eingabe("tempo", "Tempo", "%")}${eingabe("fluss", "Fluss", "%")}</div>
          <div class="karte"><h3>Spule</h3><p id="drSpule"></p><div class="reihe"><input id="in-spule" type="number" placeholder="Spulnummer">${knopf("spule", "Setzen", 'data-feld="in-spule"')}</div></div>
          <div class="karte"><h3>Makros</h3><div id="drMakros"></div></div>
        </div>
      </div>`;
    $("drWahl").onclick = (e) => { if (e.target.dataset.name) { aktiv = e.target.dataset.name; store.set("drucker", aktiv); det = null; zaehler = 0; zeigen(); } };
    $("drBefehl").onkeydown = (e) => { if (e.key === "Enter" && e.target.value.trim()) { tun("gcode", e.target.value.trim()); e.target.value = ""; zaehler = 0; } };
    $("drKarten").onclick = klick;
  }

  async function klick(e) {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.schritt) { schritt = Number(b.dataset.schritt); markiere(); return; }
    const was = b.dataset.was; if (!was) return;
    if (was === "pin" && !confirm(`${b.dataset.achse} auf ${aktiv} wirklich schalten?`)) return;
    if (was === "cancel" && !confirm(`Druck auf ${aktiv} wirklich abbrechen?`)) return;
    if ((was === "neustart" || was === "firmware") && !confirm(`${aktiv} wirklich neu starten?`)) return;
    if (was === "makro" && !confirm(`Makro ${b.dataset.wert} auf ${aktiv} ausführen?`)) return;
    if (was === "start" && !confirm(`${b.dataset.wert}\n\nauf ${aktiv} drucken? Ist das Bett frei?`)) return;
    let wert = b.dataset.wert;
    if (b.dataset.feld) { wert = $(b.dataset.feld).value; if (wert === "") return; }
    if (was === "luefter_x") wert = $(b.dataset.feld).value;
    if (was === "fahren") wert = schritt * Number(b.dataset.richtung);
    if (was === "extrudieren") wert = 10 * Number(b.dataset.richtung);
    await tun(was, wert, b.dataset.achse);
  }

  const markiere = () => document.querySelectorAll("[data-schritt]").forEach(b => b.classList.toggle("active", Number(b.dataset.schritt) === schritt));

  // nur bei Änderung neu schreiben, sonst gehen Klicks verloren
  const html = (id, h) => { const el = $(id); if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; } };

  function zeigen() {
    markiere();
    html("drWahl", Object.entries(letzte).map(([n, d]) => `<button data-name="${esc(n)}" class="${n === aktiv ? "active" : ""}">${d.online ? "🟢" : "🔴"} ${esc(n)}</button>`).join(""));
    const d = letzte[aktiv]; if (!d) return;
    if (!d.online) { $("drStatus").textContent = "Nicht erreichbar"; return; }
    $("drStatus").innerHTML = `<strong>${esc(d.klipper !== "ready" ? d.meldung : TEXT[d.status] ?? d.status)}</strong> ${esc(d.datei ?? "")}`;
    $("drBalken").value = d.fortschritt;
    const s = d.schicht.current_layer;
    $("drInfo").textContent = `${Math.round(d.fortschritt * 100)} % · ${zeit(d.dauer ?? 0)}${s ? ` · Schicht ${s}/${d.schicht.total_layer}` : ""}`;
    const t = (x) => `${Math.round(x.temperature ?? 0)}° → ${Math.round(x.target ?? 0)}°`;
    $("ist-duese").textContent = t(d.duese); $("ist-bett").textContent = t(d.bett);
    for (const [k, v] of [["tempo", d.tempo], ["fluss", d.fluss], ["luefter", d.luefter]]) $(`ist-${k}`).textContent = `${Math.round(v * 100)} %`;
    $("drPos").textContent = `X ${d.position[0].toFixed(1)} · Y ${d.position[1].toFixed(1)} · Z ${d.position[2].toFixed(2)} · referenziert: ${d.achsen.toUpperCase() || "nichts"}`;
    $("drSpule").textContent = d.spule ? `Aktiv: #${d.spule}` : "Keine Spule aktiv";
    $("drBild").src = d.kamera ? `${d.kamera}${d.kamera.includes("?") ? "&" : "?"}t=${Date.now()}` : "";
    zubehoer(d);
    if (det) {
      const m = (name) => knopf("makro", esc(name), `data-wert="${esc(name)}"`);
      const lage = d.status === "printing" ? "printing" : d.status === "paused" ? "paused" : "standby";
      const gr = det.gruppen.filter(g => !/ausgeblendet|intern/i.test(g.name));
      html("drMakros", gr.length
        ? gr.map(g => `<p class="small muted">${esc(g.name.replace(/^\d+_/, "").replace(/_/g, " "))}</p><div class="reihe">${g.makros.filter(x => x.bei.includes(lage)).map(x => m(x.name)).join("") || "–"}</div>`).join("")
          + `<details><summary>Alle Makros (${det.makros.length})</summary><div class="reihe">${det.makros.map(m).join("")}</div></details>`
        : `<div class="reihe">${det.makros.map(m).join("") || "keine"}</div>`);
      html("drDateien", det.dateien.map(f => `<div class="datei"><span>${esc(f.name)}<small>${f.mb} MB</small></span>${knopf("start", "▶", `data-wert="${esc(f.name)}"`)}</div>`).join("") || "keine");
      const k = $("drKonsole"), text = det.konsole.join("\n");
      if (k.textContent !== text) { k.textContent = text; k.scrollTop = k.scrollHeight; }
    }
  }

  const zeile = (name, wert) => `<div class="datei"><span>${esc(name.replace(/_/g, " "))}</span><span>${wert}</span></div>`;

  function zubehoer(d) {
    const x = d.extras ?? [], art = (...a) => x.filter(e => a.includes(e.art));
    html("drSensoren", art("temperature_sensor", "temperature_fan").map(e => zeile(e.name, `${Math.round(e.temperature ?? 0)}°`)).join(""));
    // Eingabefelder nur einmal bauen, die Ist-Werte einzeln nachführen
    html("drLuefter", art("fan_generic").map(e => `<div class="stell"><span>${esc(e.name.replace(/_/g, " "))}</span><strong id="f-${e.name}"></strong>
        <input id="fi-${e.name}" type="number" placeholder="%">${knopf("luefter_x", "Setzen", `data-feld="fi-${e.name}" data-achse="${e.name}"`)}</div>`).join("")
      + art("heater_fan", "controller_fan").map(e => zeile(e.name, `<span id="f-${e.name}"></span>`)).join(""));
    for (const e of art("fan_generic", "heater_fan", "controller_fan")) $(`f-${e.name}`).textContent = `${Math.round((e.speed ?? 0) * 100)} %`;
    html("drAusgaenge", art("output_pin").map(e => zeile(e.name, `<strong>${e.value ? "an" : "aus"}</strong> ${knopf("pin", e.value ? "Ausschalten" : "Einschalten", `data-achse="${e.name}" data-wert="${e.value ? 0 : 1}"`)}`)).join("")
      + art("filament_switch_sensor", "filament_motion_sensor").map(e => zeile(e.name, e.filament_detected ? "🟢 Filament" : "⚪ leer")).join(""));
  }

  async function lauf() {
    try {
      if (!$("tab-drucker").hidden) {
        letzte = await api("/api/drucker");
        const name = aktiv;
        if (zaehler++ % 3 === 0 && letzte[name]?.online) { const x = await api(pfad()); if (name === aktiv) det = x; }
        zeigen();
      }
    } catch (e) { log(`DRUCKER ${e.message}`); }
    setTimeout(lauf, 2000);
  }

  return { init: () => { geruest(); lauf(); }, load: () => {} };
})();
