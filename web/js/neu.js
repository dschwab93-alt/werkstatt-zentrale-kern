// Part-DB: neues Bauteil direkt eintragen.
(() => {
  const knopf = document.createElement("button");
  knopf.className = "primary";
  knopf.id = "pdNeu";
  knopf.textContent = "＋ Bauteil eintragen";
  $("pdReload").after(knopf);
  const alle = async (was) => {
    const r = await api(`/api/partdb/${was}?itemsPerPage=500`);
    const liste = r["hydra:member"] ?? r.member ?? r;
    return liste.map(x => ({ value: x["@id"] ?? `/api/${was}/${x.id}`, label: x.full_path ?? x.name }))
      .sort((a, b) => a.label.localeCompare(b.label, "de"));
  };
  knopf.onclick = () => guard(async () => {
    const [kategorien, orte] = await Promise.all([alle("categories"), alle("storage_locations")]);
    const e = await dialog("Bauteil eintragen", [
      { key: "name", label: "Was ist es?", value: knopf.dataset.name || "" },
      { key: "beschreibung", label: "Beschreibung", value: knopf.dataset.beschreibung || "" },
      { key: "kategorie", label: "Kategorie", type: "select", value: "", options: kategorien },
      { key: "ort", label: "Lagerort", type: "select", value: "", options: [{ value: "", label: "ohne" }, ...orte] },
      { key: "menge", label: "Anzahl", type: "number", value: 1 },
    ], "Eintragen");
    delete knopf.dataset.name;
    delete knopf.dataset.beschreibung;
    if (!e) return;
    if (!String(e.name).trim()) return toast("Ohne Namen wird nichts eingetragen.", true);
    const teil = await api("/api/partdb/parts", { method: "POST",
      body: { name: String(e.name).trim(), description: e.beschreibung, category: e.kategorie } });
    const posten = { part: teil["@id"] ?? `/api/parts/${teil.id}`, amount: Number(e.menge) || 0 };
    if (e.ort) posten.storage_location = e.ort;
    await api("/api/partdb/part_lots", { method: "POST", body: posten });
    $("pdReload").click();
    toast(`${e.name} eingetragen`);
  });
})();
