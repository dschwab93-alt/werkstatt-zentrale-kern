// Bereich Part-DB: Bauteile durchsuchen, Bestand buchen, Bauteil- und Kistenetiketten.
const PartDB = (() => {
  let url = "", parts = [], locations = [], mappe = null;
  const oberordner = (p) => p.category.split(" → ")[0] || "Ohne Kategorie";
  const root = () => $("tab-partdb");

  const partUrl = (p) => `${url}/de/part/${p.id}`;
  const locationUrl = (l) => `${url}/de/store_location/${l.id}/parts`;
  const stock = (p) => p.lots.reduce((a, l) => a + (l.unknown ? 0 : l.amount), 0);
  const stockUnknown = (p) => p.lots.some(l => l.unknown);

  function partLabel(p) {
    const label = { lines: [{ text: $("pdShorten").checked ? shortName(p.name) : p.name }] };
    if ($("pdQr").checked) label.code = { type: "qr", value: partUrl(p) };
    return { key: `part:${p.id}`, kind: "Bauteil", label };
  }

  function boxLabel(l) {
    const count = parts.filter(p => p.lots.some(x => x.location_id === l.id)).length;
    return {
      key: `box:${l.id}`, kind: "Kiste",
      label: { lines: [{ text: l.name }, { text: `${count} Bauteil${count === 1 ? "" : "e"}` }], code: { type: "qr", value: locationUrl(l) } },
    };
  }

  async function load() {
    $("pdRows").innerHTML = `<tr><td colspan="7" class="hint">Lade Bauteile aus Part-DB…</td></tr>`;
    try {
      const [data, locs] = await Promise.all([api("/api/partdb-parts"), api("/api/partdb/storage_locations?itemsPerPage=500")]);
      url = data.url.replace(/\/$/, "");
      parts = data.parts.sort((a, b) => a.category.localeCompare(b.category, "de") || a.name.localeCompare(b.name, "de", { numeric: true }));
      locations = locs.map(l => ({ id: l.id, name: l.name, path: l.full_path ?? l.name })).sort((a, b) => a.path.localeCompare(b.path, "de"));
      const cats = [...new Set(parts.map(p => p.category))].sort((a, b) => a.localeCompare(b, "de"));
      const cur = $("pdCategory").value;
      $("pdCategory").innerHTML = `<option value="">Alle Kategorien (${parts.length})</option>` +
        cats.map(c => `<option value="${esc(c)}">${esc(c)} (${parts.filter(p => p.category === c).length})</option>`).join("");
      $("pdCategory").value = cats.includes(cur) ? cur : "";
      renderParts(); renderLocations();
    } catch (e) {
      $("pdRows").innerHTML = `<tr><td colspan="7" class="hint err">Part-DB nicht erreichbar: ${esc(e.message)}</td></tr>`;
    }
  }

  function visible() {
    const q = $("pdSearch").value.toLowerCase().trim(), cat = $("pdCategory").value, hide = $("pdHidePrinted").checked;
    return parts.filter(p =>
      (!cat || p.category === cat || p.category.startsWith(cat + " → ")) &&
      (!mappe?.gewaehlt || cat || q || oberordner(p) === mappe.gewaehlt) &&
      (!hide || !Queue.isPrinted(`part:${p.id}`)) &&
      (!q || `${p.name} ${p.description} ${p.category} ${p.tags} ${p.lots.map(l => l.location).join(" ")}`.toLowerCase().includes(q)));
  }

  function renderParts() {
    const list = visible(), tbody = $("pdRows");
    mappe.zeige(list.map(p => ({ ordner: oberordner(p), bild: p.bild })), list.length > 0 && !$("pdSearch").value.trim() && !$("pdCategory").value && document.body.classList.contains("pd-raster"));
    if (!list.length) { tbody.innerHTML = `<tr><td colspan="7" class="hint">Keine Bauteile gefunden.</td></tr>`; return; }
    tbody.innerHTML = list.map(p => `
      <tr data-id="${p.id}">
        <td><input type="checkbox" class="sel" title="In die Etiketten-Warteschlange"${Queue.has(`part:${p.id}`) ? " checked" : ""}></td>
        <td>${p.bild ? `<img class="foto" alt="" loading="lazy" src="${esc(p.bild)}">` : `<div class="foto"></div>`}<div class="name">${esc(p.name)}</div>${p.description ? `<div class="sub">${esc(p.description.replace(/<[^>]+>/g, "").slice(0, 120))}</div>` : ""}</td>
        <td class="muted small">${esc(p.category)}</td>
        <td class="muted small">${esc([...new Set(p.lots.map(l => l.location).filter(Boolean))].join(", "))}</td>
        <td class="stock"><button class="mini minus" title="1 entnehmen">−</button><button class="amount" title="Bestand setzen">${stockUnknown(p) ? "?" : fmtNum(stock(p))}</button><button class="mini plus" title="1 hinzufügen">+</button></td>
        <td class="ok small">${Queue.isPrinted(`part:${p.id}`) ? "✓" : ""}</td>
        <td><button class="mini label" title="Etikett in die Warteschlange">🏷</button></td>
      </tr>`).join("");
  }

  function renderLocations() {
    $("pdLocRows").innerHTML = locations.map(l => {
      const count = parts.filter(p => p.lots.some(x => x.location_id === l.id)).length;
      return `<tr data-id="${l.id}"><td><div class="name">${esc(l.path)}</div></td><td class="muted small">${count} Bauteile</td>
        <td class="ok small">${Queue.isPrinted(`box:${l.id}`) ? "✓" : ""}</td>
        <td><button class="mini label">🏷 Kisten-Etikett</button></td></tr>`;
    }).join("") || `<tr><td class="hint">Keine Lagerorte.</td></tr>`;
  }

  /** Bestand ändern: delta (±n) oder absolut. Bucht auf den passenden Posten (Lot). */
  async function changeStock(p, { delta, absolute }) {
    let lot = p.lots.find(l => !l.unknown) ?? null;
    if (p.lots.length > 1) {
      const pick = await dialog(`Posten wählen – ${p.name}`, [{
        key: "lot", label: "Lagerort/Posten", type: "select", value: p.lots[0].id,
        options: p.lots.map(l => ({ value: l.id, label: `${l.location || "ohne Lagerort"} · ${l.unknown ? "?" : fmtNum(l.amount)} Stk.` })),
      }]);
      if (!pick) return;
      lot = p.lots.find(l => String(l.id) === pick.lot);
    }
    const current = lot && !lot.unknown ? lot.amount : 0;
    const next = absolute ?? current + delta;
    if (next < 0) { toast("Bestand kann nicht negativ werden", true); return; }
    await guard(async () => {
      if (lot) {
        await api(`/api/partdb/part_lots/${lot.id}`, { method: "PATCH", contentType: "application/merge-patch+json", body: { amount: next, instock_unknown: false } });
        lot.amount = next; lot.unknown = false;
      } else {
        const created = await api("/api/partdb/part_lots", { method: "POST", body: { part: `/api/parts/${p.id}`, amount: next } });
        p.lots.push({ id: created.id, amount: next, unknown: false, location: "", location_id: null });
      }
      renderParts();
    }, `${shortName(p.name)}: ${fmtNum(next)} Stk.`);
  }

  function init() {
    initSubtabs(root());
    mappe = Kacheln.ordner($("pdRows").closest(".list"), "pd", ["Bauteil", "Bauteile"], renderParts);
    document.addEventListener("ansicht", renderParts);
    for (const id of ["pdSearch", "pdCategory", "pdHidePrinted"]) $(id).addEventListener("input", renderParts);
    for (const id of ["pdShorten", "pdQr"]) {
      const saved = store.get(id, null); if (saved !== null) $(id).checked = saved;
      $(id).onchange = () => store.set(id, $(id).checked);
    }
    $("pdReload").onclick = load;
    $("pdSelAll").onclick = () => { visible().forEach(p => Queue.put(partLabel(p))); renderParts(); };
    $("pdSelNone").onclick = () => { Queue.remove(visible().map(p => `part:${p.id}`)); renderParts(); };
    $("pdRows").onclick = (e) => {
      const tr = e.target.closest("tr[data-id]"); if (!tr) return;
      const p = parts.find(x => x.id === Number(tr.dataset.id));
      const t = e.target;
      if (t.classList.contains("sel")) t.checked ? Queue.put(partLabel(p)) : Queue.remove([`part:${p.id}`]);
      else if (t.classList.contains("minus")) changeStock(p, { delta: -1 });
      else if (t.classList.contains("plus")) changeStock(p, { delta: 1 });
      else if (t.classList.contains("amount")) dialog(`Bestand – ${p.name}`, [{ key: "n", label: "Neuer Bestand", type: "number", value: stock(p) }])
        .then(r => r && changeStock(p, { absolute: r.n }));
      else if (t.classList.contains("label")) { Queue.add([partLabel(p)]); renderParts(); }
    };
    $("pdRows").onmouseover = (e) => {
      const tr = e.target.closest("tr[data-id]"); if (!tr || tr === $("pdRows")._hover) return;
      $("pdRows")._hover = tr;
      const p = parts.find(x => x.id === Number(tr.dataset.id));
      if (p) updatePreview(partLabel(p).label);
    };
    $("pdLocRows").onclick = (e) => {
      const tr = e.target.closest("tr[data-id]"); if (!tr || !e.target.classList.contains("label")) return;
      Queue.add([boxLabel(locations.find(l => l.id === Number(tr.dataset.id)))]);
    };
    for (const ev of ["printed", "queuechanged"]) document.addEventListener(ev, () => { renderParts(); renderLocations(); });
  }

  return { init, load };
})();
