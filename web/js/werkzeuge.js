// Werkzeuge: ESPHome-Projekte und Weboberflächen in eigenen Fenstern.
const Werkzeuge = (() => {
  const ZIELE = [["esphome", "🔌", "ESPHome", "Protokolle, Flashen"], ["ha", "🏠", "Home Assistant", "Steuerung und Geräte"],
    ["spoolman", "🧵", "Spoolman", "Originaloberfläche"], ["partdb", "🔩", "Part-DB", "Originaloberfläche"],
    ["drucker2", "🖨", "Drucker2 Weboberfläche", "Mainsail / Fluidd"], ["drucker1", "🖨", "Drucker1 Weboberfläche", "Mainsail / Fluidd"],
    ["proxmox", "🖥", "Proxmox", "öffnet im Browser"], ["unifi", "📶", "UniFi", "öffnet im Browser"]];
  const auf = (ziel) => ziel === "ha" ? document.querySelector("nav.tabs [data-tab=ha]").click()  // eigene Ansicht statt Browser
    : guard(() => api("/api/fenster", { method: "POST", body: { ziel } }));

  let logName = null;
  async function logLauf() {
    if (!logName) return;
    if ($("wzLog").offsetParent) {
      try {
        const r = await api(`/api/esphome/log/${logName}`), pre = $("wzLog");
        const text = r.schluessel ? r.zeilen.join("\n") || "Verbinde…" : "Kein API-Schlüssel in der YAML (oder secrets.yaml) gefunden.";
        if (pre.textContent !== text) { pre.textContent = text; pre.scrollTop = pre.scrollHeight; }
      } catch (e) { $("wzLog").textContent = e.message; }
    }
    setTimeout(logLauf, 1500);
  }
  function zeigeLog(name) {
    const lief = logName; logName = name;
    $("wzLogKarte").hidden = false; $("wzLogTitel").textContent = `Protokoll ${name}`; $("wzLog").textContent = "Verbinde…";
    if (!lief) logLauf();
  }
  let auftragLief = false;
  async function auftragLauf() {
    try {
      const a = await api("/api/esphome/auftrag"), pre = $("wzBau");
      $("wzBauKarte").hidden = !a.titel; $("wzBauTitel").textContent = a.titel + (a.laeuft ? " … läuft" : a.ok ? " ✅" : " ❌");
      const text = a.zeilen.join("\n"), unten = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 30;
      if (pre.textContent !== text) { pre.textContent = text; if (unten) pre.scrollTop = pre.scrollHeight; }
      if (a.laeuft) setTimeout(auftragLauf, 1000); else auftragLief = false;
    } catch (e) { auftragLief = false; }
  }
  async function auftrag(id, aktion) {
    let ziel = "";
    if (aktion === "flashen") {
      const { ports } = await api("/api/esphome/auftrag");
      const wahl = await dialog(`${id} flashen`, [{ key: "ziel", label: "Weg", type: "select", value: ports[0] ?? "",
        options: [...ports.map(p => ({ value: p, label: `USB – ${p}` })), { value: "", label: "WLAN (Gerät läuft schon)" }] }], "⚡ Flashen");
      if (!wahl) return;
      ziel = wahl.ziel;
    }
    await guard(async () => {
      await api("/api/esphome/auftrag", { method: "POST", body: { id, aktion, ziel, bestaetigt: aktion === "flashen" } });
      $("wzBau").textContent = "Starte…"; if (!auftragLief) { auftragLief = true; auftragLauf(); }
    });
  }

  async function load() {
    $("wzProjekte").innerHTML = `<p class="hint">Suche Geräte…</p>`;
    await guard(async () => {
      const p = await api("/api/esphome");
      if (!auftragLief) { auftragLief = true; auftragLauf(); }
      $("wzProjekte").innerHTML = p.map(x => `<div class="karte"><h3>${x.online ? "🟢" : "🔴"} ${esc(x.titel)}</h3>
        <p class="small muted">${esc(x.zweck)}</p><p class="small">${x.online ? "online" : "nicht im Netz"} · ${esc(x.name)}</p>
        <div class="reihe"><button data-log="${esc(x.name)}">📜 Protokoll</button><button data-bau="${esc(x.id)}">🔨 Kompilieren</button>${x.gesperrt ? "<span class=\"small muted\">Flashen gesperrt</span>" : `<button data-flash="${esc(x.id)}">⚡ Flashen</button>`}</div></div>`).join("") || "Keine Projekte gefunden.";
    });
  }

  function init() {
    $("wzKacheln").innerHTML = ZIELE.map(([id, i, n, t]) => `<button class="kachel" data-ziel="${id}"><span>${i}</span><b>${n}</b><small>${t}</small></button>`).join("");
    $("tab-werkzeuge").onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.ziel) auf(b.dataset.ziel);
      else if (b.dataset.log) zeigeLog(b.dataset.log);
      else if (b.dataset.bau) auftrag(b.dataset.bau, "kompilieren");
      else if (b.dataset.flash) auftrag(b.dataset.flash, "flashen");
    };
    $("wzNeu").onclick = load;
  }
  return { init, load, zeigeLog, auftrag };
})();
