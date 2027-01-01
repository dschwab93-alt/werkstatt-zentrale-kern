// Kiste einlagern: angesagten Inhalt prüfen, in Part-DB buchen, danach auf Wunsch das Kistenetikett drucken.
const Kiste = (() => {
  const alle = async (was) => {
    const r = await api(`/api/partdb/${was}?itemsPerPage=500`);
    return r["hydra:member"] ?? r.member ?? r;
  };
  const iri = (x, was) => x["@id"] ?? `/api/${was}/${x.id}`;
  const post = (was, body) => api(`/api/partdb/${was}`, { method: "POST", body });
  const gleich = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

  // Eine Zeile je Teil: "3 Wago 221" oder nur "Lötkolben" (dann 1).
  const zeilen = (text) => text.split(/\n|;/).map(z => z.trim()).filter(Boolean).map(z => {
    const m = z.match(/^(\d+)\s*(?:x|mal|stück|stk\.?)?\s+(.+)$/i);
    return m ? { menge: Number(m[1]), name: m[2].trim() } : { menge: 1, name: z };
  });

  async function einlagern(kiste, inhalt) {
    const kategorien = (await alle("categories")).map(k => ({ value: iri(k, "categories"), label: k.full_path ?? k.name }));
    const e = await dialog("Kiste einlagern", [
      { key: "kiste", label: "Kiste", value: kiste },
      { key: "inhalt", label: "Inhalt (eine Zeile je Teil: Anzahl Name)", type: "textarea", value: zeilen(inhalt).map(z => `${z.menge} ${z.name}`).join("\n") },
      { key: "kategorie", label: "Kategorie für neue Teile", type: "select", value: store.get("kisteKategorie", kategorien.find(k => /sonstig/i.test(k.label))?.value ?? ""), options: kategorien },
    ], "In Part-DB ablegen");
    if (!e) return;
    const teile = zeilen(e.inhalt), name = e.kiste.trim();
    if (!name || !teile.length) return toast("Kiste oder Inhalt fehlt, nichts gebucht.", true);
    store.set("kisteKategorie", e.kategorie);

    const orte = await alle("storage_locations");
    const ort = orte.find(o => gleich(o.name, name)) ?? await post("storage_locations", { name });
    const bestand = (await api("/api/partdb-parts")).parts;
    for (const t of teile) {
      const da = bestand.find(p => gleich(p.name, t.name));
      // Liegt das Teil schon in dieser Kiste, wird nichts doppelt gebucht.
      if (da && da.lots.some(l => l.location_id === ort.id)) { toast(`${t.name} liegt schon in ${name}, nicht doppelt gebucht.`); continue; }
      const teil = da ? `/api/parts/${da.id}` : iri(await post("parts", { name: t.name, category: e.kategorie }), "parts");
      await post("part_lots", { part: teil, amount: t.menge, storage_location: iri(ort, "storage_locations") });
    }
    $("pdReload").click();
    toast(`${name}: ${teile.length} Teil${teile.length === 1 ? "" : "e"} in Part-DB`);
    await etikett(name, ort.id, teile);
  }

  async function etikett(name, ortId, teile) {
    const url = (await api("/api/partdb-parts")).url.replace(/\/$/, "");
    const kurz = teile.slice(0, 3).map(t => ({ text: `${t.menge}× ${t.name}` }));
    if (teile.length > 3) kurz[2] = { text: `+ ${teile.length - 2} weitere` };
    const label = { lines: [{ text: name }, ...kurz], code: { type: "qr", value: `${url}/de/store_location/${ortId}/parts` } };
    const ja = await dialog("Kistenetikett drucken?", [
      { key: "menge", label: "Anzahl Etiketten", type: "number", value: 1, hint: label.lines.map(l => l.text).join(" · ") },
    ], "Drucken");
    if (!ja) return;
    const canvas = document.createElement("canvas");
    renderLabel(canvas, label);
    await api("/api/print", { method: "POST", body: { jobs: [{ png: canvas.toDataURL("image/png"), qty: Math.min(12, Math.max(1, ja.menge || 1)) }], density: Number($("lblDensity").value) } });
    log(`DRUCK Kistenetikett ${name}`);
    toast("Etikett gedruckt");
  }

  return { einlagern };
})();
