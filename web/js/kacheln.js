// Ordner-Kacheln wie bei STL: Kategorien mit vier Vorschaubildern, Größenregler, Pfadzeile.
const Kacheln = (() => {
  /** Liefert die Steuerung für eine Liste (.list mit Tabelle). neu() wird bei Ordnerwechsel gerufen. */
  function ordner(liste, schluessel, einheit, neu) {
    let gewaehlt = "";
    const pfad = document.createElement("div"), feld = document.createElement("div");
    pfad.className = "d3-pfad"; feld.className = "kachel-feld";
    pfad.innerHTML = `<button type="button">🏠 Alle Ordner</button><b></b><span class="grow"></span><label class="kachel-groesse">Größe <input type="range" min="120" max="360"></label>`;
    liste.before(pfad); liste.before(feld);
    const regler = pfad.querySelector("input");
    regler.value = store.get(schluessel + "Groesse", 180);
    const groesse = () => { liste.parentElement.style.setProperty("--kachel", `${regler.value}px`); store.set(schluessel + "Groesse", Number(regler.value)); };
    regler.oninput = groesse; groesse();
    pfad.querySelector("button").onclick = () => { gewaehlt = ""; neu(); };
    feld.onclick = (e) => { const k = e.target.closest("[data-ordner]"); if (k) { gewaehlt = k.dataset.ordner; neu(); } };

    return {
      get gewaehlt() { return gewaehlt; },
      /** eintraege: [{ordner, bild}]; offen: Ordnerkacheln statt Tabelle zeigen. */
      zeige(eintraege, offen) {
        const gruppen = new Map();
        for (const e of eintraege) (gruppen.get(e.ordner) ?? gruppen.set(e.ordner, []).get(e.ordner)).push(e);
        const zeigen = offen && !gewaehlt;
        feld.hidden = !zeigen; liste.hidden = zeigen;
        pfad.querySelector("b").textContent = gewaehlt ? `› ${gewaehlt}` : "";
        feld.innerHTML = !zeigen ? "" : [...gruppen].sort((a, b) => a[0].localeCompare(b[0], "de")).map(([name, t]) => {
          const bilder = t.map(e => e.bild).filter(Boolean).slice(0, 4);
          return `<div class="d3-karte panel" data-ordner="${esc(name)}"><div class="d3-mosaik">${[0, 1, 2, 3].map(i => bilder[i] ? `<img alt="" loading="lazy" src="${esc(bilder[i])}">` : "<span></span>").join("")}</div>
            <div class="d3-text"><b>📁 ${esc(name)}</b><small>${t.length} ${einheit[t.length === 1 ? 0 : 1]}</small></div></div>`;
        }).join("");
      },
    };
  }

  document.head.insertAdjacentHTML("beforeend", `<style>
    .kachel-feld{display:grid;grid-template-columns:repeat(auto-fill,minmax(var(--kachel,180px),1fr));gap:6px;align-content:start;overflow:auto;min-height:0;padding:8px 0}
    .kachel-feld[hidden]{display:none}
    .kachel-feld .d3-mosaik{aspect-ratio:1}
    .kachel-groesse{display:flex;gap:6px;align-items:center;font-size:12px;color:var(--muted)}
    body.pd-raster #pdRows,body.gr-raster #grRows{grid-template-columns:repeat(auto-fill,minmax(var(--kachel,180px),1fr))!important}
  </style>`);
  return { ordner };
})();
