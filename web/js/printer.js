// D101 über Web Bluetooth und die gemeinsame Druck-Warteschlange aller Bereiche.
const { instantiateClient, ImageEncoder, PageColorType } = niimbluelib;

let client = null, printing = false, cancelRequested = false;
let auswahl = null;   // angetippte Spule: {name, drucken} – druckbar, wenn die Warteschlange leer ist
const auswahlAktiv = () => !queue.length && auswahl && !$("tab-spoolman").hidden;

// ---------- Warteschlange ----------
// Eintrag: { qid, key, kind, label: {lines, code}, qty }. key markiert "gedruckt" (z. B. "part:12").
let queue = store.get("queue", []);
let printed = store.get("printed", {});
let previewQid = null;
const saveQueue = () => store.set("queue", queue);

const Queue = {
  /** Fügt Etiketten hinzu; gleicher key wird nicht doppelt eingereiht, sondern bleibt. */
  add(items) {
    let added = 0;
    for (const it of items) {
      if (it.key && queue.some(q => q.key === it.key)) continue;
      queue.push({ qid: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, qty: 1, ...it });
      added++;
    }
    saveQueue(); renderQueue();
    toast(added ? `${added} Etikett${added === 1 ? "" : "en"} in der Warteschlange` : "Schon in der Warteschlange");
    if (added) previewQid = queue[queue.length - 1].qid;
    updatePreview();
  },
  isPrinted: (key) => !!printed[key],
  has: (key) => queue.some(q => q.key === key),
  /** Ohne Hinweis hinzufügen (Häkchen in den Listen). */
  put(item) {
    if (!item.key || !this.has(item.key)) queue.push({ qid: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, qty: 1, ...item });
    previewQid = queue.find(q => q.key === item.key)?.qid ?? previewQid;
    saveQueue(); renderQueue(); updatePreview();
  },
  remove(keys) {
    const set = new Set(keys);
    queue = queue.filter(q => !set.has(q.key));
    saveQueue(); renderQueue(); updatePreview();
  },
};

function renderQueue() {
  const box = $("queueList");
  if (!queue.length) {
    box.innerHTML = `<p class="hint">Leer. In den Bereichen über „🏷“ Etiketten hinzufügen.</p>`;
  } else {
    box.innerHTML = "";
    for (const q of queue) {
      const row = document.createElement("div");
      row.className = "qrow" + (q.qid === previewQid ? " active" : "");
      row.innerHTML = `<span class="badge">${esc(q.kind)}</span><input class="qtext" value="${esc(q.label.lines[0]?.text)}">
        <input class="qqty" type="number" min="1" max="99" value="${q.qty}"><button class="del" title="Entfernen">✕</button>`;
      row.querySelector(".qtext").oninput = (e) => { q.label.lines[0].text = e.target.value; saveQueue(); previewQid = q.qid; updatePreview(); };
      row.querySelector(".qqty").oninput = (e) => { q.qty = Math.max(1, Number(e.target.value) || 1); saveQueue(); updateSummary(); };
      row.querySelector(".del").onclick = () => { queue = queue.filter(x => x !== q); saveQueue(); renderQueue(); updatePreview(); document.dispatchEvent(new Event("queuechanged")); };
      row.onclick = (e) => { if (e.target.tagName === "BUTTON") return; previewQid = q.qid; box.querySelectorAll(".qrow").forEach(r => r.classList.toggle("active", r === row)); updatePreview(); };
      box.appendChild(row);
    }
  }
  updateSummary();
}

function updatePreview(label) {
  const q = queue.find(x => x.qid === previewQid) ?? queue[0];
  renderLabel($("preview"), label ?? q?.label ?? { lines: [{ text: "Beispiel" }] });
  if (typeof Etiketten !== "undefined" && !$("tab-etiketten").hidden) Etiketten.load();
}

function updateSummary() {
  const n = queue.reduce((a, q) => a + q.qty, 0);
  $("btnPrint").textContent = n ? `${n} Etikett${n === 1 ? "" : "en"} drucken` : "Drucken";
  $("btnPrint").title = !n ? "Erst Etiketten anhaken oder über 🏷 hinzufügen" : !client ? "Erst Drucker verbinden" : "";
  $("btnPrint").disabled = !n || (!client && !nativ) || printing;
  $("queueCount").textContent = queue.length ? `(${n})` : "";
  if (auswahlAktiv()) { $("btnPrint").textContent = `${auswahl.name} drucken`; $("btnPrint").title = ""; $("btnPrint").disabled = printing; }
}

// ---------- Drucker ----------
function setPrinterStatus(text, ok = false) {
  $("printerStatus").textContent = text;
  $("printerStatus").classList.toggle("ok", ok);
}

/**
 * Windows' Bluetooth-Stack meldet "GATT operation already in progress", wenn Pakete zu dicht
 * aufeinander folgen; die Bibliothek bricht dann den ganzen Druck ab. Deshalb jeden einzelnen
 * Schreibvorgang kurz warten und wiederholen, und den Paketabstand etwas vergrößern.
 */
function hardenBluetooth(c) {
  c.setPacketInterval(20);
  const ch = c.channel;
  if (!ch?.writeValueWithoutResponse || ch.__hardened) return;
  const orig = ch.writeValueWithoutResponse.bind(ch);
  ch.writeValueWithoutResponse = async (buf) => {
    for (let i = 1; ; i++) {
      try { return await orig(buf); }
      catch (e) {
        if (i >= 20 || !/GATT operation|in progress/i.test(String(e?.message ?? e))) throw e;
        if (i === 1 || i % 5 === 0) log(`GATT belegt, Wiederholung ${i}`);
        await sleep(15 * i);
      }
    }
  };
  ch.__hardened = true;
}

/** Druckerfehler der Bibliothek ("Print error 2: LackPaper") verständlich machen. */
function printerError(e) {
  const msg = String(e?.message ?? e);
  const hints = {
    LackPaper: "Kein Papier erkannt – Rolle richtig einlegen, Deckel fest schließen, kurz warten und nochmal drucken.",
    CoverOpen: "Deckel ist offen – bitte schließen.",
    PaperJam: "Papierstau – Rolle herausnehmen und neu einlegen.",
    LowBattery: "Akku zu schwach – Drucker laden.",
    RfidReadFailed: "Etikettenrolle nicht lesbar – original Niimbot-Rolle einlegen.",
    Overheat: "Druckkopf zu heiß – kurz abkühlen lassen.",
    PrintHeadTooHot: "Druckkopf zu heiß – kurz abkühlen lassen.",
  };
  const key = Object.keys(hints).find(k => msg.includes(k));
  return key ? hints[key] : msg;
}

async function retryGatt(fn, tries = 5) {
  for (let i = 1; ; i++) {
    try { return await fn(); }
    catch (e) {
      if (i >= tries || !/GATT operation|in progress/i.test(String(e?.message ?? e))) throw e;
      await sleep(300 * i);
    }
  }
}

// ---------- Etikettenrolle (RFID) ----------
// Der Chip liefert nur Rollennummer und Zähler, nicht die Größe. Deshalb einmal fragen
// und die Größe zur Rollennummer merken – danach wird sie automatisch eingestellt.
let rollAsked = new Set();
let rolleJetzt = null;
async function onRoll(raw) {
  log(`RFID ${JSON.stringify(raw ?? null)}`);
  const info = raw?.labelRfidInfo ?? raw;   // Bibliothek liefert { labelRfidInfo, ribbonRfidInfo }
  if (!info?.tagPresent || !info.barCode) { $("rollInfo").textContent = info && !info.tagPresent ? "Keine Etikettenrolle erkannt" : ""; return; }
  const left = info.allPaper > 0 ? info.allPaper - info.usedPaper : null;
  // Bekannte Rollen zuerst: eine versehentlich gemerkte falsche Größe darf sie nicht überschreiben.
  const sizes = { ...store.get("rollSizes", {}), "01222281": "40x12", "08042122": "50x25", "09272173": "50x28" };
  rolleJetzt = info.barCode;
  let size = sizes[info.barCode];
  log(`ROLLE ${info.barCode} ${info.usedPaper}/${info.allPaper} groesse=${size ?? "?"}`);
  if (!size && !rollAsked.has(info.barCode)) {
    rollAsked.add(info.barCode);
    const opts = [...$("lblSize").options].filter(o => o.value !== "custom").map(o => ({ value: o.value, label: o.textContent }));
    const r = await dialog("Neue Etikettenrolle erkannt", [{
      key: "size", label: `Größe der Rolle ${info.barCode}`, type: "select", value: "", options: [{ value: "", label: "– Größe wählen –" }, ...opts],
      hint: `Wird gemerkt – beim nächsten Einlegen dieser Rolle stellt die Zentrale die Größe selbst ein.${left != null ? ` Noch ${left} Etiketten.` : ""}`,
    }], "Merken");
    if (r?.size) { size = r.size; sizes[info.barCode] = size; store.set("rollSizes", sizes); }
  }
  if (size && $("lblSize").value !== size) {
    $("lblSize").value = size; LabelSettings.save(); updatePreview();
    toast(`Etikettengröße ${size.replace("x", " × ")} mm eingestellt`);
  }
  $("rollInfo").textContent = `Rolle ${size ? size.replace("x", "×") + " mm" : info.barCode}${left != null ? ` · noch ${left} Etiketten` : ""}`;
}

// In der Programm-App druckt Python direkt über Bluetooth (kein Verbinden nötig).
let nativ = false;
// Eingelegte Rolle abfragen und das Format umstellen (beim Start, vor jedem Druck, Klick auf den Status).
async function rolleNativ() {
  try {
    const r = await api("/api/rolle");
    if (!r.rolle) { $("rollInfo").textContent = "Keine Etikettenrolle erkannt"; return; }
    await onRoll({ tagPresent: true, barCode: r.rolle, allPaper: r.uebrig ?? 0, usedPaper: 0 });
  } catch (e) { $("rollInfo").textContent = "D101 nicht erreichbar"; log(`ROLLE-FEHLER ${e.message}`); }
}

async function printNativ() {
  const jobs = [...queue];
  if (!jobs.length || printing) return;
  printing = true; updateSummary();
  $("printMsg").className = "hint"; $("printMsg").textContent = "Suche D101 und drucke…";
  const canvas = document.createElement("canvas");
  try {
    await rolleNativ();
    const daten = jobs.map(j => { renderLabel(canvas, j.label); return { png: canvas.toDataURL("image/png"), qty: j.qty }; });
    const r = await api("/api/print", { method: "POST", body: { jobs: daten, density: Number($("lblDensity").value) } });
    for (const j of jobs) if (j.key) printed[j.key] = new Date().toISOString();
    store.set("printed", printed);
    queue = queue.filter(q => !jobs.some(j => j.qid === q.qid)); saveQueue();
    $("printMsg").textContent = `Fertig: ${r.gedruckt} Etiketten gedruckt.`;
  } catch (e) {
    $("printMsg").className = "hint err"; $("printMsg").textContent = `Druckfehler: ${e.message}`;
  } finally {
    printing = false; renderQueue(); updatePreview(); document.dispatchEvent(new Event("printed"));
  }
}

async function connectPrinter() {
  if (!navigator.bluetooth) { alert("Kein Web Bluetooth – bitte die Zentrale über die Verknüpfung (Edge) starten."); return; }
  try {
    if (client) await client.disconnect();
    client = instantiateClient("bluetooth");
    client.on("disconnect", () => { log("GETRENNT"); client = null; setPrinterStatus("Drucker getrennt"); $("rollInfo").textContent = ""; $("btnConnect").hidden = false; $("btnDisconnect").hidden = true; updateSummary(); });
    client.on("printprogress", (e) => log(`PROGRESS ${e.page}/${e.pagesTotal} ${e.pagePrintProgress}% ${e.pageFeedProgress}%`));
    client.on("rfidinfofetched", (e) => onRoll(e.info));
    const { Utils, RequestCommandId, ResponseCommandId } = niimbluelib;
    client.on("packetsent", (e) => log(`>> ${RequestCommandId[e.packet.command] ?? e.packet.command} ${Utils.bufToHex(e.packet.toBytes()).slice(0, 60)}`));
    client.on("packetreceived", (e) => log(`<< ${ResponseCommandId[e.packet.command] ?? e.packet.command} ${Utils.bufToHex(e.packet.toBytes()).slice(0, 60)}`));
    client.on("heartbeatfailed", (e) => log(`HEARTBEAT-FEHLER ${e.failedAttempts ?? ""}`));
    setPrinterStatus("Verbinde…");
    await client.connect();
    hardenBluetooth(client);
    // Chip beim Verbinden ausdrücklich lesen; danach meldet die Bibliothek Deckel-/Rollenwechsel selbst.
    try { await client.fetchRfidInfo(); } catch (e) { log(`RFID-FEHLER ${e?.message ?? e}`); onRoll(client.getRfidInfo()); }
    const meta = client.getModelMetadata();
    log(`VERBUNDEN ${meta?.model} task=${client.getPrintTaskType()}`);
    setPrinterStatus(`🖨️ ${meta?.model ?? "Drucker"} verbunden`, true);
    const bat = client.getPrinterInfo()?.batteryPercents;
    if (bat) $("printerStatus").title = `Akku ${bat} %`;
    if (meta) $("lblDensity").value = String(Math.min(Number($("lblDensity").value), meta.densityMax));
    $("btnConnect").hidden = true; $("btnDisconnect").hidden = false;
  } catch (e) {
    client = null; setPrinterStatus("Nicht verbunden");
    if (!/cancel/i.test(String(e))) alert("Verbindung fehlgeschlagen: " + e);
  }
  updateSummary();
}

async function printQueue() {
  const jobs = [...queue];
  if (!jobs.length || !client) return;
  const meta = client.getModelMetadata();

  const total = jobs.reduce((a, j) => a + j.qty, 0);
  printing = true; cancelRequested = false; updateSummary();
  $("btnCancel").hidden = false; $("bar").style.width = "0"; $("printMsg").className = "hint";
  const direction = meta?.printDirection ?? "left";
  client.stopHeartbeat();   // Statusabfrage pausieren, sonst kollidieren Bluetooth-Zugriffe
  await sleep(500);
  const task = client.protocol.newPrintTask(client.getPrintTaskType() ?? "B1", {
    totalPages: total, density: Number($("lblDensity").value), pageColor: PageColorType.SingleColor,
    statusPollIntervalMs: 200, statusTimeoutMs: 15_000,
  });
  const canvas = document.createElement("canvas");
  let done = 0;
  log(`DRUCKSTART ${jobs.length} Einträge, ${total} Etiketten, ${LabelSettings.sizeMm().join("x")} mm`);
  try {
    await retryGatt(() => task.printInit());
    for (const job of jobs) {
      if (cancelRequested) break;
      $("printMsg").textContent = `Drucke ${done + 1}/${total}: ${job.label.lines[0]?.text ?? ""}`;
      renderLabel(canvas, job.label);
      await task.printPage(ImageEncoder.encodeCanvas(canvas, PageColorType.SingleColor, direction), job.qty);
      await task.waitForPageFinished();
      done += job.qty;
      if (job.key) printed[job.key] = new Date().toISOString();
      store.set("printed", printed);
      queue = queue.filter(q => q.qid !== job.qid); saveQueue(); renderQueue();
      $("bar").style.width = `${Math.round(done / total * 100)}%`;
    }
    if (!cancelRequested) await task.waitForFinished();
    $("printMsg").textContent = cancelRequested ? `Abgebrochen nach ${done} von ${total}.` : `Fertig: ${done} Etiketten gedruckt.`;
  } catch (e) {
    console.error(e);
    log(`FEHLER ${e?.stack ?? e}`);
    $("printMsg").className = "hint err";
    $("printMsg").textContent = `Fehler nach ${done} Etiketten: ${printerError(e)}`;
  } finally {
    try { await retryGatt(() => task.printEnd()); } catch {}
    if (client) client.startHeartbeat();
    printing = false; $("btnCancel").hidden = true;
    renderQueue(); updatePreview();
    document.dispatchEvent(new Event("printed"));   // Bereiche aktualisieren ihre ✓
  }
}

function initPrinter() {
  LabelSettings.load();
  // Größe von Hand geändert: für die eingelegte Rolle merken
  $("lblSize").addEventListener("change", () => {
    if (rolleJetzt && $("lblSize").value !== "custom") store.set("rollSizes", { ...store.get("rollSizes", {}), [rolleJetzt]: $("lblSize").value });
  });
  $("btnConnect").onclick = connectPrinter;
  $("btnDisconnect").onclick = async () => { if (client) await client.disconnect(); };
  $("btnPrint").onclick = () => auswahlAktiv() ? auswahl.drucken() : nativ ? printNativ() : printQueue();
  api("/api/app").then(a => {
    nativ = a.nativ;
    if (nativ) { $("btnConnect").hidden = true; setPrinterStatus("🖨️ D101: verbindet beim Drucken", true); updateSummary();
      $("printerStatus").style.cursor = "pointer"; $("printerStatus").title = "Klicken: eingelegte Rolle lesen";
      $("printerStatus").onclick = rolleNativ; rolleNativ();
    }
  });
  $("btnCancel").onclick = () => { cancelRequested = true; $("printMsg").textContent = "Breche nach dem aktuellen Etikett ab…"; };
  $("btnClearQueue").onclick = () => { if (queue.length && confirm("Warteschlange leeren?")) { queue = []; saveQueue(); renderQueue(); updatePreview(); document.dispatchEvent(new Event("queuechanged")); } };
  for (const k of LabelSettings.keys) $(k).addEventListener("input", () => { LabelSettings.save(); updatePreview(); });
  $("btnAddText").onclick = addCustomText;
  $("customText").onkeydown = (e) => { if (e.key === "Enter" && e.ctrlKey) { e.preventDefault(); addCustomText(); } };
  $("customText").oninput = () => {
    const line = $("customText").value.split("\n").map(s => s.trim()).filter(Boolean).pop();
    updatePreview(line ? { lines: [{ text: line }] } : undefined);
  };
  renderQueue(); updatePreview();
}

function addCustomText() {
  const lines = $("customText").value.split("\n").map(s => s.trim()).filter(Boolean);
  if (!lines.length) { $("customText").focus(); return; }
  Queue.add(lines.map(text => ({ kind: "Text", label: { lines: [{ text }] } })));
  $("customText").value = "";
}
