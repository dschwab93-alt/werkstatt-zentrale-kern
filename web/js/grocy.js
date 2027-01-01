// Bereich Grocy: Bestand, Einkaufsliste, Scannen (USB-Scanner/Eingabe) und Vorrats-Etiketten.
const Grocy = (() => {
  let products = [], locations = {}, units = {}, barcodes = {}, shopping = [], groups = {}, mappe = null;

  const unitName = (p) => units[p.qu_id_stock] ?? "";

  function productLabel(p, { date, dateKind } = {}) {
    const lines = [{ text: p.name }];
    if (date) lines.push({ text: `${dateKind === "made" ? "Hergestellt" : dateKind === "frozen" ? "Eingefroren" : "MHD"} ${fmtDate(date)}` });
    const code = barcodes[p.id]?.[0];
    return { key: `grocy:${p.id}:${date ?? ""}`, kind: "Grocy", label: { lines, code: code && $("grBarcode").checked ? { type: "barcode", value: code } : undefined } };
  }

  async function askLabel(p) {
    const r = await dialog(`Etikett – ${p.name}`, [
      { key: "kind", label: "Datum", type: "select", value: store.get("grDateKind", "mhd"), options: [
        { value: "none", label: "kein Datum" }, { value: "mhd", label: "MHD" }, { value: "made", label: "Hergestellt am" }, { value: "frozen", label: "Eingefroren am" }] },
      { key: "date", label: "Datum", type: "date", value: p.best_before && p.best_before < "2999" ? p.best_before : today() },
      { key: "qty", label: "Anzahl Etiketten", type: "number", value: 1 },
    ], "In Warteschlange");
    if (!r) return;
    store.set("grDateKind", r.kind);
    const item = productLabel(p, r.kind === "none" ? {} : { date: r.date, dateKind: r.kind });
    Queue.add([{ ...item, qty: Math.max(1, r.qty || 1) }]);
  }

  async function load() {
    $("grRows").innerHTML = `<tr><td colspan="6" class="hint">Lade Grocy…</td></tr>`;
    try {
      const [prods, stock, locs, qus, codes, shop] = await Promise.all([
        api("/api/grocy/objects/products"), api("/api/grocy/stock"), api("/api/grocy/objects/locations"),
        api("/api/grocy/objects/quantity_units"), api("/api/grocy/objects/product_barcodes"), api("/api/grocy/objects/shopping_list"),
      ]);
      const sorten = await api("/api/grocy/objects/product_groups").catch(() => []);
      groups = Object.fromEntries(sorten.map(g => [g.id, g.name]));
      locations = Object.fromEntries(locs.map(l => [l.id, l.name]));
      units = Object.fromEntries(qus.map(u => [u.id, u.name]));
      barcodes = {};
      for (const b of codes) (barcodes[b.product_id] ??= []).push(b.barcode);
      const byId = Object.fromEntries(stock.map(s => [s.product_id, s]));
      products = prods.filter(p => p.active !== 0).map(p => ({
        ...p, amount: Number(byId[p.id]?.amount ?? 0), best_before: byId[p.id]?.best_before_date ?? null,
      })).sort((a, b) => (b.amount > 0) - (a.amount > 0) || a.name.localeCompare(b.name, "de"));
      shopping = shop;
      const cur = $("grLocation").value;
      $("grLocation").innerHTML = `<option value="">Alle Lagerorte</option>` + locs.map(l => `<option value="${l.id}">${esc(l.name)}</option>`).join("");
      $("grLocation").value = cur;
      renderStock(); renderShopping();
    } catch (e) {
      const notSet = /nicht eingerichtet/.test(e.message);
      $("grRows").innerHTML = `<tr><td colspan="6" class="hint err">${notSet ? "Grocy ist noch nicht eingerichtet – bitte unter ⚙️ Einstellungen Adresse und API-Schlüssel eintragen." : "Grocy nicht erreichbar: " + esc(e.message)}</td></tr>`;
    }
  }

  const bildUrl = (p) => p.picture_file_name ? `/api/grocy/files/productpictures/${btoa(unescape(encodeURIComponent(p.picture_file_name)))}` : "";

  function renderStock() {
    const q = $("grSearch").value.toLowerCase().trim(), loc = $("grLocation").value, onlyStock = $("grOnlyStock").checked;
    let list = products.filter(p => (!loc || String(p.location_id) === loc) && (!onlyStock || p.amount > 0) && ($("grFilament").checked || !p.name.startsWith("Filament ")) &&
      (!q || `${p.name} ${(barcodes[p.id] ?? []).join(" ")}`.toLowerCase().includes(q)));
    const mitSorten = list.some(p => groups[p.product_group_id]);
    const oberordner = (p) => (mitSorten ? groups[p.product_group_id] : locations[p.location_id]) || "Sonstiges";
    mappe.zeige(list.map(p => ({ ordner: oberordner(p), bild: bildUrl(p) })), list.length > 0 && !q && !loc && document.body.classList.contains("gr-raster"));
    if (mappe.gewaehlt && !q && !loc) list = list.filter(p => oberordner(p) === mappe.gewaehlt);
    $("grRows").innerHTML = list.map(p => {
      const expired = p.best_before && p.best_before < today();
      return `<tr data-id="${p.id}"${p.amount <= 0 ? ' class="empty"' : ""}>
        <td>${p.picture_file_name ? `<img class="foto" alt="" loading="lazy" src="${bildUrl(p)}">` : `<div class="foto"></div>`}<div class="name">${esc(p.name)}</div></td>
        <td class="muted small">${esc(locations[p.location_id] ?? "")}</td>
        <td class="stock"><button class="mini minus" title="1 verbrauchen">−</button><span class="amount-text">${fmtNum(p.amount)} ${esc(unitName(p))}</span><button class="mini plus" title="1 einkaufen">+</button></td>
        <td class="small ${expired ? "err" : "muted"}">${fmtDate(p.best_before)}</td>
        <td class="ok small">${Object.keys(printed).some(k => k.startsWith(`grocy:${p.id}:`)) ? "✓" : ""}</td>
        <td class="actions"><button class="mini shop" title="Auf die Einkaufsliste">🛒</button><button class="mini label" title="Etikett">🏷</button></td>
      </tr>`;
    }).join("") || `<tr><td colspan="6" class="hint">Keine Produkte gefunden.</td></tr>`;
  }

  function renderShopping() {
    const name = (it) => it.product_id ? products.find(p => p.id === it.product_id)?.name ?? `Produkt ${it.product_id}` : it.note;
    $("grShopRows").innerHTML = shopping.map(it => `
      <tr data-id="${it.id}"${it.done ? ' class="done"' : ""}>
        <td><input type="checkbox" class="done-box"${it.done ? " checked" : ""}></td>
        <td>${esc(name(it))}</td><td class="muted small">${it.amount ? fmtNum(Number(it.amount)) : ""}</td>
        <td><button class="del">✕</button></td></tr>`).join("") || `<tr><td class="hint">Einkaufsliste ist leer.</td></tr>`;
  }

  async function stockAction(p, action, amount = 1, extra = {}) {
    await guard(async () => {
      await api(`/api/grocy/stock/products/${p.id}/${action}`, { method: "POST", body: { amount, ...extra } });
      p.amount += action === "add" ? amount : -amount;
      renderStock();
    }, `${p.name}: ${action === "add" ? "+" : "−"}${fmtNum(amount)}`);
  }

  async function addShopping(text) {
    const t = text.trim(); if (!t) return;
    const match = products.find(p => p.name.toLowerCase() === t.toLowerCase());
    await guard(async () => {
      await api("/api/grocy/objects/shopping_list", { method: "POST", body: match ? { product_id: match.id, amount: 1 } : { note: t, amount: 1 } });
      shopping = await api("/api/grocy/objects/shopping_list"); renderShopping();
    });
  }

  // ---------- Scannen ----------
  async function scan(code) {
    code = code.trim(); if (!code) return;
    const out = $("grScanResult");
    out.innerHTML = `<p class="hint">Suche ${esc(code)}…</p>`;
    try {
      const r = await api(`/api/grocy-lookup/${encodeURIComponent(code)}`);
      if (r.known) {
        const p = products.find(x => x.id === r.product.product.id) ?? { ...r.product.product, amount: Number(r.product.stock_amount ?? 0) };
        const mode = $("grScanMode").value;
        if ($("grQuick").checked && mode !== "label") {
          await stockAction(p, mode === "consume" ? "consume" : "add");
          out.innerHTML = `<div class="card ok-card"><b>${esc(p.name)}</b> – ${mode === "consume" ? "verbraucht" : "eingekauft"} ✔</div>`;
        } else {
          out.innerHTML = `<div class="card"><b>${esc(p.name)}</b><p class="muted">${esc(locations[p.location_id] ?? "")} · Bestand ${fmtNum(p.amount)}</p>
            <div class="row"><button class="primary" data-a="add">+ Einkauf</button><button data-a="consume">− Verbrauch</button><button data-a="label">🏷 Etikett</button></div></div>`;
          out.querySelectorAll("button").forEach(b => b.onclick = () => b.dataset.a === "label" ? askLabel(p) : stockAction(p, b.dataset.a));
          if (mode === "label") askLabel(p);
        }
      } else {
        const o = r.online;
        out.innerHTML = `<div class="card"><b>Unbekannter Barcode ${esc(code)}</b>
          <p class="muted">${o ? `Gefunden bei ${esc(o.source)}: ${esc([o.brand, o.name, o.quantity].filter(Boolean).join(" · "))}` : "Online nichts gefunden."}</p>
          <div class="row"><button class="primary" id="grCreate">Neu in Grocy anlegen</button></div></div>`;
        $("grCreate").onclick = () => createProduct(code, o);
      }
    } catch (e) {
      out.innerHTML = `<p class="hint err">${esc(e.message)}</p>`;
    }
    $("grScanInput").value = ""; $("grScanInput").focus();
  }

  async function createProduct(code, online) {
    const locOpts = Object.entries(locations).map(([id, name]) => ({ value: id, label: name }));
    const quOpts = Object.entries(units).map(([id, name]) => ({ value: id, label: name }));
    if (!locOpts.length || !quOpts.length) { toast("In Grocy fehlen Lagerorte oder Mengeneinheiten", true); return; }
    const last = store.get("grLastCreate", {});
    const name = online ? [online.brand && !online.name.toLowerCase().includes(online.brand.toLowerCase()) ? online.brand : "", online.name].filter(Boolean).join(" ") : "";
    const r = await dialog("Neues Produkt", [
      { key: "name", label: "Name", value: name },
      { key: "location_id", label: "Lagerort", type: "select", value: last.location_id ?? locOpts[0].value, options: locOpts },
      { key: "qu_id", label: "Einheit", type: "select", value: last.qu_id ?? quOpts[0].value, options: quOpts },
      { key: "default_best_before_days", label: "Standard-MHD (Tage, 0 = keins)", type: "number", value: last.default_best_before_days ?? 0 },
      { key: "amount", label: "Gleich einbuchen (Menge, 0 = nein)", type: "number", value: 1 },
    ], "Anlegen");
    if (!r || !r.name.trim()) return;
    store.set("grLastCreate", { location_id: r.location_id, qu_id: r.qu_id, default_best_before_days: r.default_best_before_days });
    await guard(async () => {
      const { id } = await api("/api/grocy-create", { method: "POST", body: { ...r, barcode: code, description: online?.description ?? "" } });
      if (r.amount > 0) await api(`/api/grocy/stock/products/${id}/add`, { method: "POST", body: { amount: r.amount } });
      await load();
      $("grScanResult").innerHTML = `<div class="card ok-card"><b>${esc(r.name)}</b> angelegt ✔</div>`;
    }, "Produkt angelegt");
  }

  function init() {
    initSubtabs($("tab-grocy"), (name) => { if (name === "scan") setTimeout(() => $("grScanInput").focus(), 50); });
    mappe = Kacheln.ordner($("grRows").closest(".list"), "gr", ["Produkt", "Produkte"], renderStock);
    document.addEventListener("ansicht", renderStock);
    for (const id of ["grSearch", "grLocation", "grOnlyStock", "grFilament"]) $(id).addEventListener("input", renderStock);
    for (const id of ["grBarcode", "grQuick"]) {
      const saved = store.get(id, null); if (saved !== null) $(id).checked = saved;
      $(id).onchange = () => store.set(id, $(id).checked);
    }
    $("grScanMode").value = store.get("grScanMode", "add");
    $("grScanMode").onchange = () => store.set("grScanMode", $("grScanMode").value);
    $("grReload").onclick = load;
    $("grScanInput").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); scan(e.target.value); } };
    $("grScanBtn").onclick = () => scan($("grScanInput").value);
    $("grRows").onclick = (e) => {
      const tr = e.target.closest("tr[data-id]"); if (!tr) return;
      const p = products.find(x => x.id === Number(tr.dataset.id)), t = e.target;
      // Strg/Umschalt+Klick: Produkte für Etiketten markieren (in die Warteschlange)
      if ((e.ctrlKey || e.shiftKey) && !t.closest("button")) {
        const rows = [...$("grRows").querySelectorAll("tr[data-id]")], von = e.shiftKey ? rows.findIndex(x => x.dataset.id === $("grRows")._anker) : -1, bis = rows.indexOf(tr);
        const ziele = von >= 0 ? rows.slice(Math.min(von, bis), Math.max(von, bis) + 1) : [tr];
        const an = von >= 0 || !tr.classList.contains("mf-an");
        for (const z of ziele) {
          const item = productLabel(products.find(x => x.id === Number(z.dataset.id)), { date: today(), dateKind: store.get("grDateKind", "mhd") });
          if (an) Queue.put(item); else Queue.remove([item.key]);
          z.classList.toggle("mf-an", an);
        }
        $("grRows")._anker = tr.dataset.id; getSelection().removeAllRanges();
      }
      else if (t.classList.contains("minus")) { if (p.amount <= 0) toast("Nichts mehr da", true); else stockAction(p, "consume"); }
      else if (t.classList.contains("plus")) stockAction(p, "add");
      else if (t.classList.contains("label")) askLabel(p);
      else if (t.classList.contains("shop")) addShopping(p.name).then(() => toast(`${p.name} auf der Einkaufsliste`));
    };
    $("grRows").onmouseover = (e) => {
      const tr = e.target.closest("tr[data-id]"); if (!tr || tr === $("grRows")._hover) return;
      $("grRows")._hover = tr;
      const p = products.find(x => x.id === Number(tr.dataset.id));
      if (p) updatePreview(productLabel(p, { date: today(), dateKind: store.get("grDateKind", "mhd") }).label);
    };
    $("grShopAdd").onkeydown = (e) => { if (e.key === "Enter") { addShopping(e.target.value); e.target.value = ""; } };
    $("grShopRows").onclick = async (e) => {
      const tr = e.target.closest("tr[data-id]"); if (!tr) return;
      const it = shopping.find(x => x.id === Number(tr.dataset.id));
      if (e.target.classList.contains("done-box")) {
        await guard(() => api(`/api/grocy/objects/shopping_list/${it.id}`, { method: "PUT", body: { done: e.target.checked ? 1 : 0 } }));
        it.done = e.target.checked ? 1 : 0; renderShopping();
      } else if (e.target.classList.contains("del")) {
        await guard(() => api(`/api/grocy/objects/shopping_list/${it.id}`, { method: "DELETE" }));
        shopping = shopping.filter(x => x !== it); renderShopping();
      }
    };
    $("grShopClear").onclick = async () => {
      const done = shopping.filter(x => x.done);
      if (!done.length || !confirm(`${done.length} erledigte Einträge entfernen?`)) return;
      await guard(async () => { for (const it of done) await api(`/api/grocy/objects/shopping_list/${it.id}`, { method: "DELETE" }); });
      shopping = shopping.filter(x => !x.done); renderShopping();
    };
    document.addEventListener("printed", renderStock);
  }

  return { init, load };
})();
