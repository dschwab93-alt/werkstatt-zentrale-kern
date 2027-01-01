// G-Codes beider Drucker und vom NAS: Bilder oder Liste, sortieren, herunterladen, in Orca öffnen, drucken.
(() => {
  let gruppen = {};   // Name -> Liste oder null (nicht erreichbar)

  const url = (art, quelle, datei) => `/api/gcode/${art}?quelle=${encodeURIComponent(quelle)}&datei=${encodeURIComponent(datei)}`;
  const tag = (z) => new Date(z * 1000).toLocaleDateString("de-DE");
  const [spalte, richtung] = [() => store.get("gcSort", "zeit"), () => Number(store.get("gcRichtung", -1))];
  const vergleich = { name: (a, b) => a.name.localeCompare(b.name, "de", { numeric: true }), zeit: (a, b) => a.zeit - b.zeit, mb: (a, b) => a.mb - b.mb };

  function zeigen() {
    const q = $("gcSuche").value.toLowerCase(), bilder = store.get("gcAnsicht", "raster") === "raster";
    const s = spalte(), r = richtung();
    $("gcSort").value = `${s}:${r}`;
    document.querySelectorAll("#tab-gcodes [data-a]").forEach(b => b.classList.toggle("active", (b.dataset.a === "raster") === bilder));
    const kopf = (k, text) => `<th data-gc="${k}" style="cursor:pointer">${text}${s === k ? (r > 0 ? " ▲" : " ▼") : ""}</th>`;
    $("gcListe").innerHTML = Object.entries(gruppen).map(([quelle, liste]) => {
      const t = (liste || []).filter(d => d.name.toLowerCase().includes(q)).sort((a, b) => r * vergleich[s](a, b));
      const titel = `<h3>${quelle === "NAS" ? "Vom NAS (Claude/GCodes)" : esc(quelle)} (${t.length})</h3>`;
      if (!liste) return titel + "<p class=\"hint\">nicht erreichbar oder leer</p>";
      const daten = (d) => `data-q="${esc(quelle)}" data-datei="${esc(d.name)}"`;
      const bild = (d, klasse) => `<div class="${klasse}"><img loading="lazy" alt="" src="${url("bild", quelle, d.name)}" onerror="this.remove()"></div>`;
      return titel + (bilder
        ? `<div class="gc-raster">${t.map(d => `<div class="gc-karte" ${daten(d)}>${bild(d, "gc-bild")}<b title="${esc(d.name)}">${esc(d.name)}</b><small>${tag(d.zeit)} · ${fmtNum(d.mb)} MB</small></div>`).join("")}</div>`
        : `<table><thead><tr><th style="width:56px"></th>${kopf("name", "Name")}${kopf("zeit", "Datum")}${kopf("mb", "Größe")}</tr></thead><tbody>${t.map(d => `<tr ${daten(d)}><td>${bild(d, "gc-mini")}</td><td style="overflow-wrap:anywhere">${esc(d.name)}</td><td>${tag(d.zeit)}</td><td>${fmtNum(d.mb)} MB</td></tr>`).join("")}</tbody></table>`);
    }).join("");
  }

  async function laden() {
    $("gcListe").textContent = "lädt …";
    const neu = {};
    await Promise.all(["Drucker1", "Drucker2", "NAS"].map(async (name) => {
      try {
        const d = name === "NAS" ? await api("/api/nas-gcodes") : (await api(`/api/drucker/${name}`)).dateien;
        neu[name] = d.length ? d : null;
      } catch { neu[name] = null; }
    }));
    gruppen = { Drucker1: neu.Drucker1, Drucker2: neu.Drucker2, NAS: neu.NAS };
    zeigen();
  }

  function waehle(quelle, datei) {
    const drucker = quelle === "NAS" ? ["Drucker1", "Drucker2"] : [quelle];
    const d = $("gcWahl");
    d.innerHTML = `<p style="overflow-wrap:anywhere;margin-top:0"><b>${esc(datei)}</b></p><div class="gc-ansicht"></div><div class="gc-knoepfe">
      <button data-tu="laden">Herunterladen</button><button data-tu="orca">In Orca öffnen</button>
      ${drucker.map(n => `<button data-tu="druck" data-n="${n}">Auf ${n} drucken</button>`).join("")}
      <button data-tu="zu">Schließen</button></div>`;
    d.onclick = async (e) => {
      const tu = e.target.dataset.tu;
      if (e.target === d || tu === "zu") return d.close();
      if (!tu) return;
      d.close();
      if (tu === "laden") {
        const a = document.createElement("a");
        a.href = url("datei", quelle, datei); a.download = datei.split("/").pop();
        document.body.append(a); a.click(); a.remove();
      } else if (tu === "orca") {
        await guard(() => api("/api/gcode/orca", { method: "POST", body: { quelle, datei } }), "OrcaSlicer wird geöffnet");
      } else {
        const n = e.target.dataset.n;
        if (!confirm(`${datei}\n\nauf ${n} drucken? Ist das Bett frei${quelle === "NAS" ? " und die Datei für diesen Drucker gesliced" : ""}?`)) return;
        await guard(() => quelle === "NAS"
          ? api("/api/nas-gcodes", { method: "POST", body: { drucker: n, datei } })
          : api(`/api/drucker/${n}`, { method: "POST", body: { was: "start", wert: datei } }), "Druck gestartet");
      }
    };
    d.showModal();
    GcodeAnsicht.zeige(d.querySelector(".gc-ansicht"), url("datei", quelle, datei));
  }

  document.head.insertAdjacentHTML("beforeend", `<style>
    .gc-raster{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:6px}
    .gc-karte{border:1px solid var(--line);border-radius:3px;cursor:pointer;display:flex;flex-direction:column;gap:2px;padding:6px;min-width:0}
    .gc-karte:hover,#gcListe tbody tr:hover{background:var(--hover);cursor:pointer}
    .gc-karte b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}
    .gc-bild{aspect-ratio:1;background:#dfe2e7;border-radius:3px}
    .gc-mini{width:48px;height:36px;background:#dfe2e7;border-radius:3px}
    .gc-bild img,.gc-mini img{width:100%;height:100%;object-fit:contain;display:block}
    #gcWahl{background:var(--panel);color:var(--text);border:1px solid var(--line);border-radius:6px;width:min(1100px,92vw);max-width:92vw}
    .gc-knoepfe{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.gc-knoepfe button{flex:1}
  </style>`);
  $("tab-gcodes").innerHTML = `<div class="page scroll pad"><div class="toolbar">
      <input id="gcSuche" type="search" placeholder="Suchen">
      <select id="gcSort" title="Sortieren">
        <option value="zeit:-1">Neueste zuerst</option><option value="zeit:1">Älteste zuerst</option>
        <option value="name:1">Name A–Z</option><option value="name:-1">Name Z–A</option>
        <option value="mb:-1">Größte zuerst</option><option value="mb:1">Kleinste zuerst</option></select>
      <span class="ansicht"><button type="button" data-a="liste">Liste</button><button type="button" data-a="raster">Bilder</button></span>
      <button id="gcNeu">⟳ Neu laden</button></div>
    <div id="gcListe"></div></div><dialog id="gcWahl"></dialog>`;

  const merke = (s, r) => { store.set("gcSort", s); store.set("gcRichtung", r); zeigen(); };
  $("gcSuche").oninput = zeigen;
  $("gcSort").onchange = (e) => { const [s, r] = e.target.value.split(":"); merke(s, Number(r)); };
  $("gcNeu").onclick = laden;
  $("tab-gcodes").querySelector(".ansicht").onclick = (e) => { if (e.target.dataset.a) { store.set("gcAnsicht", e.target.dataset.a); zeigen(); } };
  $("gcListe").onclick = (e) => {
    const th = e.target.closest("th[data-gc]");
    if (th) {
      e.stopPropagation();   // eigene Sortierung, nicht die allgemeine Tabellensortierung
      return merke(th.dataset.gc, spalte() === th.dataset.gc ? -richtung() : 1);
    }
    const k = e.target.closest("[data-datei]");
    if (k) waehle(k.dataset.q, k.dataset.datei);
  };
  tabs.gcodes = { onShow: laden };
})();
