// Bestellen: je Filament ein Knopf wie ein Dash-Button. Öffnet nur die Shop-Seite, bestellt nichts selbst.
const Bestellen = (() => {
  const link = (f) => (store.get("shop", {}))[f.id]
    || `https://www.amazon.de/s?k=${encodeURIComponent([f.vendor?.name, f.material, f.name, "Filament 1,75"].filter(Boolean).join(" "))}`;

  async function load() {
    await guard(async () => {
      const [fil, sp] = await Promise.all([api("/api/spoolman/filament"), api("/api/spoolman/spool")]);
      const hersteller = {};
      for (const f of fil) (hersteller[f.vendor?.name || "Ohne Hersteller"] ??= []).push(f);
      $("beListe").innerHTML = Object.keys(hersteller).sort().map(h => `<h3>${esc(h)}</h3><div class="kacheln">${hersteller[h].map(f => {
        const da = sp.filter(s => s.filament.id === f.id), gramm = da.reduce((n, s) => n + (s.remaining_weight ?? 0), 0);
        return `<div class="karte"><h3><span style="display:inline-block;width:14px;height:14px;border-radius:50%;background:#${esc(f.color_hex || "888888")}"></span> ${esc(f.material || "")} ${esc(f.name || "")}</h3>
          <p class="small ${da.length ? "muted" : ""}">${da.length ? `${da.length} Spule(n) · ${Math.round(gramm)} g` : "⚠ keine Spule mehr da"}</p>
          <div class="reihe"><a href="${esc(link(f))}" target="_blank" rel="noopener"><button>🛒 Bestellen</button></a><button data-link="${f.id}" title="Feste Produktseite hinterlegen">✎</button></div></div>`;
      }).join("")}</div>`).join("") || "Keine Filamente in Spoolman.";
    });
  }

  function init() {
    $("beListe").onclick = async (e) => {
      const b = e.target.closest("[data-link]"); if (!b) return;
      const alle = store.get("shop", {});
      const r = await dialog("Produktseite hinterlegen", [{ key: "u", label: "Adresse (leer = Suche)", type: "text", value: alle[b.dataset.link] || "" }], "Speichern");
      if (!r) return;
      const u = r.u.trim();
      if (u && !/^https:\/\//i.test(u)) { toast("Die Adresse muss mit https:// beginnen", true); return; }
      u ? alle[b.dataset.link] = u : delete alle[b.dataset.link];
      store.set("shop", alle); load();
    };
  }
  return { init, load };
})();
