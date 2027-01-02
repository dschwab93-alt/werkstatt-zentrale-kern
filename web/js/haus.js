// Reiter Home Assistant, Steuerung: Räume links, Kacheln in der Mitte, Auswahl mit Reglern rechts.
(() => {
  let daten = { raeume: [], geraete: [] };
  let raum = store.get("hausRaum", "an"), wahl = null;
  const favoriten = new Set(store.get("hausFavoriten", []));
  const GRUPPEN = [["light", "Licht"], ["switch input_boolean", "Schalter"], ["cover", "Rollläden & Tore"], ["climate", "Heizung & Klima"],
    ["fan", "Lüfter"], ["media_player", "Medien"], ["lock", "Schlösser"], ["vacuum", "Saugroboter"], ["scene script button input_button", "Szenen & Knöpfe"],
    ["automation", "Automationen"], ["number input_number select input_select", "Werte"], ["sensor binary_sensor person weather", "Anzeigen"]];
  const SCHALTBAR = ["light", "switch", "input_boolean", "fan", "media_player", "automation"];
  const WORTE = { on: "An", off: "Aus", open: "Offen", closed: "Zu", opening: "Öffnet", closing: "Schließt", locked: "Verriegelt",
    unlocked: "Offen", playing: "Spielt", paused: "Pause", idle: "Bereit", standby: "Standby", home: "Zuhause", not_home: "Unterwegs",
    unavailable: "nicht erreichbar", unknown: "unbekannt", heat: "Heizen", cool: "Kühlen", auto: "Automatik", docked: "In der Station", cleaning: "Saugt" };
  const OFFEN = { door: ["Offen", "Zu"], window: ["Offen", "Zu"], garage_door: ["Offen", "Zu"], opening: ["Offen", "Zu"], motion: ["Bewegung", "Ruhe"],
    occupancy: ["Belegt", "Frei"], presence: ["Anwesend", "Weg"] };
  const an = (g) => ["on", "open", "opening", "unlocked", "playing", "heat", "cool", "heat_cool", "cleaning"].includes(g.zustand);
  // „An“ zählt nur, was man ausschalten oder schließen kann.
  const aktiv = (g) => ["light", "switch", "fan", "media_player", "cover"].includes(g.art) && ["on", "open", "playing"].includes(g.zustand);

  function text(g) {
    const m = g.m;
    if (["scene", "button", "input_button"].includes(g.art)) return g.zustand === "unavailable" ? "nicht erreichbar" : "Bereit";
    if (g.art === "binary_sensor" && OFFEN[m.device_class]) return OFFEN[m.device_class][g.zustand === "on" ? 0 : 1];
    if (g.art === "climate") return `${m.current_temperature ?? "–"}° → ${m.temperature ?? "–"}° · ${WORTE[g.zustand] ?? g.zustand}`;
    if (g.art === "light" && g.zustand === "on" && m.brightness) return `An · ${Math.round(m.brightness / 2.55)} %`;
    if (g.art === "cover" && m.current_position != null) return `${WORTE[g.zustand] ?? g.zustand} · ${m.current_position} %`;
    if (g.art === "media_player" && m.media_title) return `${WORTE[g.zustand] ?? g.zustand} · ${m.media_title}`;
    const zahl = g.zustand !== "" && !isNaN(g.zustand) ? fmtNum(Number(g.zustand)) : null;
    return zahl != null ? `${zahl} ${m.unit_of_measurement ?? ""}` : WORTE[g.zustand] ?? g.zustand;
  }

  // Schlösser und Tore erst nach Rückfrage.
  const heikel = (g, dienst) => (g.art === "lock" && dienst === "unlock") ||
    (g.art === "cover" && ["garage", "gate", "door"].includes(g.m.device_class) && dienst !== "stop_cover");

  async function tue(g, dienst, werte) {
    if (heikel(g, dienst) && !await dialog(`${g.name} wirklich öffnen/bewegen?`, [], "Ja")) return;
    // Steckdosen der Drucker nie aus Versehen ausschalten: ein laufender Druck wäre verloren.
    if (g.art === "switch" && g.zustand === "on" && /drucker1|drucker2|drucker/i.test(`${g.id} ${g.name}`) &&
      !await dialog(`${g.name} wirklich ausschalten? Ein laufender Druck kann dabei abbrechen.`, [], "Ausschalten")) return;
    await guard(() => api("/api/haus", { method: "POST", body: { id: g.id, dienst, daten: werte } }));
    setTimeout(hole, 600);
  }

  function knopf(g) {
    if (g.zustand === "unavailable") return "";
    if (SCHALTBAR.includes(g.art)) return `<button data-dienst="toggle" title="Ein/Aus">⏻</button>`;
    if (["scene", "script"].includes(g.art)) return `<button data-dienst="turn_on" title="Starten">▶</button>`;
    if (["button", "input_button"].includes(g.art)) return `<button data-dienst="press" title="Drücken">▶</button>`;
    if (g.art === "cover") return `<button data-dienst="open_cover" title="Auf">▲</button><button data-dienst="stop_cover" title="Stopp">■</button><button data-dienst="close_cover" title="Zu">▼</button>`;
    return "";
  }

  const passt = (g, r) => r === "alle" ? true : r === "an" ? aktiv(g) : r === "fav" ? favoriten.has(g.id) : r === "ohne" ? !g.raum : g.raum === r;
  const nurNeu = (el, h) => { if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; } };

  function zeichne() {
    const zeile = (id, name) => {
      const n = daten.geraete.filter(g => passt(g, id)).length;
      return `<button data-raum="${esc(id)}" class="${raum === id ? "active" : ""}"><span>${esc(name)}</span><small>${n}</small></button>`;
    };
    let etage = null;
    nurNeu($("hausRaeume"), zeile("fav", "Favoriten") + zeile("an", "Gerade an") + zeile("alle", "Alle") +
      daten.raeume.filter(r => daten.geraete.some(g => g.raum === r.id)).map(r => {
        const kopf = r.etage !== etage ? `<h3>${esc(r.etage || "Räume")}</h3>` : "";
        etage = r.etage;
        return kopf + zeile(r.id, r.name);
      }).join("") + zeile("ohne", "Ohne Raum"));
    const such = $("hausSuche").value.trim().toLowerCase();
    // „Alle“ ohne die vielen Messwerte (die stehen in den Räumen und in der Suche).
    const liste = daten.geraete.filter(g => such ? `${g.name} ${g.id}`.toLowerCase().includes(such)
      : passt(g, raum) && !(raum === "alle" && ["sensor", "binary_sensor"].includes(g.art)))
      .sort((a, b) => a.name.localeCompare(b.name, "de")).slice(0, 400);
    nurNeu($("hausListe"), GRUPPEN.map(([arten, titel]) => {
      const teil = liste.filter(g => arten.split(" ").includes(g.art));
      return teil.length ? `<h2>${titel}</h2><div class="hk-reihe">${teil.map(g => `<div class="hk${an(g) ? " an" : ""}${g.zustand === "unavailable" ? " weg" : ""}${wahl === g.id ? " gewaehlt" : ""}" data-id="${esc(g.id)}">
        <div><b title="${esc(g.name)}">${esc(g.name)}</b><small>${esc(text(g))}</small></div>${knopf(g)}</div>`).join("")}</div>` : "";
    }).join("") || `<p class="hint">Hier ist nichts.</p>`);
  }

  function auswahl() {
    const g = daten.geraete.find(x => x.id === wahl);
    if (!g) return zeigeProjekt("");
    const m = g.m, regler = [];
    const schieber = (titel, dienst, feld, wert, min = 0, max = 100, schritt = 1, faktor = 1) =>
      regler.push(`<label class="hs-regler">${titel}: <output>${wert}</output><input type="range" min="${min}" max="${max}" step="${schritt}" value="${wert}" data-dienst="${dienst}" data-feld="${feld}" data-faktor="${faktor}"></label>`);
    const liste = (titel, dienst, feld, werte) => regler.push(`<label class="hs-regler">${titel}<select data-dienst="${dienst}" data-feld="${feld}">${werte.map(w =>
      `<option value="${esc(w)}"${w === g.zustand ? " selected" : ""}>${esc(WORTE[w] ?? w)}</option>`).join("")}</select></label>`);
    const taste = (dienst, name) => regler.push(`<button data-dienst="${dienst}">${name}</button> `);
    if (g.art === "light" && (m.supported_color_modes ?? []).some(x => x !== "onoff")) schieber("Helligkeit %", "turn_on", "brightness_pct", Math.round((m.brightness ?? 0) / 2.55), 1);
    if (g.art === "fan" && m.percentage != null) schieber("Stufe %", "set_percentage", "percentage", m.percentage);
    if (g.art === "cover" && m.current_position != null) schieber("Position %", "set_cover_position", "position", m.current_position);
    if (g.art === "climate") {
      if (m.temperature != null) schieber("Soll °C", "set_temperature", "temperature", m.temperature, m.min_temp ?? 7, m.max_temp ?? 30, m.target_temp_step ?? 0.5);
      if (m.hvac_modes) liste("Betriebsart", "set_hvac_mode", "hvac_mode", m.hvac_modes);
    }
    if (g.art === "media_player") {
      taste("media_previous_track", "⏮"); taste("media_play_pause", "⏯"); taste("media_next_track", "⏭");
      if (m.volume_level != null) schieber("Lautstärke %", "volume_set", "volume_level", Math.round(m.volume_level * 100), 0, 100, 1, 0.01);
    }
    if (["number", "input_number"].includes(g.art)) schieber(m.unit_of_measurement ?? "Wert", "set_value", "value", g.zustand, m.min, m.max, m.step ?? 1);
    if (["select", "input_select"].includes(g.art)) liste("Auswahl", "select_option", "option", m.options ?? []);
    if (g.art === "lock") { taste("lock", "Verriegeln"); taste("unlock", "Entriegeln"); }
    if (g.art === "vacuum") { taste("start", "Start"); taste("pause", "Pause"); taste("return_to_base", "Zur Station"); }
    if (g.art === "automation") taste("trigger", "Jetzt ausführen");
    zeigeProjekt(`<h2>Auswahl</h2><p><b>${esc(g.name)}</b></p><p class="muted">${esc(text(g))}</p><div class="row">${knopf(g)}</div>${regler.join("")}
      <p><button data-fav>${favoriten.has(g.id) ? "★ Favorit entfernen" : "☆ Als Favorit"}</button></p>
      <dl class="werte"><dt>Kennung</dt><dd>${esc(g.id)}</dd><dt>Raum</dt><dd>${esc(daten.raeume.find(r => r.id === g.raum)?.name ?? "–")}</dd></dl>`);
  }

  const sichtbar = () => !$("tab-ha").hidden && !$("hausListe").closest("[data-subpage]").hidden && !document.hidden;
  let laeuft = false;
  async function hole() {
    if (!sichtbar() || laeuft) return;
    laeuft = true;
    try {
      daten = await api("/api/haus");
      $("hausInfo").textContent = "";
      zeichne();
      // Nicht unter der Hand neu aufbauen, solange ein Regler bedient wird.
      if (wahl && !$("iProj").contains(document.activeElement)) auswahl();
    } catch (e) { $("hausInfo").textContent = e.message; }
    finally { laeuft = false; }
  }

  $("hausRaeume").onclick = (e) => {
    const b = e.target.closest("[data-raum]");
    if (!b) return;
    raum = b.dataset.raum;
    store.set("hausRaum", raum);
    $("hausSuche").value = "";
    zeichne();
  };
  $("hausSuche").oninput = zeichne;
  $("hausListe").onclick = (e) => {
    const kachel = e.target.closest("[data-id]");
    if (!kachel) return;
    const g = daten.geraete.find(x => x.id === kachel.dataset.id);
    const b = e.target.closest("[data-dienst]");
    if (b) return tue(g, b.dataset.dienst);
    wahl = g.id;
    zeichne();
    auswahl();
  };
  // Die rechte Leiste teilen sich mehrere Reiter: hier nur reagieren, solange Home Assistant offen ist.
  const meins = () => sichtbar() && daten.geraete.find(x => x.id === wahl);
  $("inspektor").addEventListener("click", (e) => {
    const g = meins();
    if (!g) return;
    const b = e.target.closest("button[data-dienst]");
    if (b) tue(g, b.dataset.dienst);
    else if (e.target.closest("[data-fav]")) {
      favoriten.has(g.id) ? favoriten.delete(g.id) : favoriten.add(g.id);
      store.set("hausFavoriten", [...favoriten]);
      zeichne(); auswahl();
    }
  });
  $("inspektor").addEventListener("input", (e) => {
    if (meins() && e.target.type === "range") e.target.previousElementSibling.textContent = e.target.value;
  });
  $("inspektor").addEventListener("change", (e) => {
    const g = meins(), r = e.target;
    if (!g || !r.dataset.dienst) return;
    const wert = r.type === "range" ? Number(r.value) * Number(r.dataset.faktor) : r.value;
    r.blur();
    tue(g, r.dataset.dienst, { [r.dataset.feld]: wert });
  });

  initSubtabs($("tab-ha"), (name) => {
    if (name === "web") { wahl = null; window.zeigeProjekt?.(""); }
    else setTimeout(hole);
  });
  setInterval(hole, 3000);
  document.querySelector("nav.tabs [data-tab=ha]").addEventListener("click", () => { wahl = null; setTimeout(hole); });
  if (!$("tab-ha").hidden) hole();
})();
