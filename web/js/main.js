// Start: Reiter, Einstellungen, Bereiche initialisieren.
// ---------- Einstellungen ----------
async function loadSettings() {
  const s = await api("/api/settings");
  $("setPdUrl").value = s.partdb.url; $("setGrUrl").value = s.grocy.url; $("setSmUrl").value = s.spoolman.url; $("setHaUrl").value = s.ha.url;
  $("setPdToken").placeholder = s.partdb.token ? "gespeichert – leer lassen zum Behalten" : "Bearer tcp_…";
  $("setGrKey").placeholder = s.grocy.key ? "gespeichert – leer lassen zum Behalten" : "Grocy → Zahnrad → API-Schlüssel verwalten";
  $("setAiKey").placeholder = s.anthropic.key ? "gespeichert – leer lassen zum Behalten" : "sk-ant-…";
  $("setHaToken").placeholder = s.ha.token ? "gespeichert – leer lassen zum Behalten" : "Home Assistant → Profil → Sicherheit → Langlebiges Zugriffstoken";
  return s;
}
$("setSave").onclick = () => guard(async () => {
  await api("/api/settings", { method: "POST", body: {
    partdb: { url: $("setPdUrl").value, token: $("setPdToken").value },
    grocy: { url: $("setGrUrl").value, key: $("setGrKey").value },
    spoolman: { url: $("setSmUrl").value },
    anthropic: { key: $("setAiKey").value },
    oberflaechen: Object.fromEntries($("setNetz").value.split("\n").filter(z => z.includes("=")).map(z => [z.slice(0, z.indexOf("=")).trim(), z.slice(z.indexOf("=") + 1).trim()])),
    ha: { url: $("setHaUrl").value, token: $("setHaToken").value },
  } });
  $("setPdToken").value = $("setGrKey").value = $("setAiKey").value = $("setHaToken").value = "";
  await loadSettings();
  // alle Bereiche beim nächsten Öffnen neu laden
  for (const t of Object.values(tabs)) t.loaded = false;
  tabs.settings.loaded = true;
  $("setMsg").textContent = "Gespeichert.";
}, "Einstellungen gespeichert");

$("setMobile").onclick = () => guard(async () => {
  const { code } = await api("/api/mobile-setup");
  const qr = qrcode(0, "M");
  qr.addData(code);
  qr.make();
  $("qrImg").src = qr.createDataURL(6, 2);
  $("qrDialog").showModal();
});
$("qrClose").onclick = () => { $("qrImg").src = ""; $("qrDialog").close(); };

registerTab("etiketten", Etiketten.load);
registerTab("partdb", PartDB.load);
registerTab("grocy", Grocy.load);
registerTab("spoolman", Spoolman.load);
registerTab("drucker", Drucker.load);
registerTab("bestellen", Bestellen.load);
registerTab("vorhaben", Vorhaben.load);
registerTab("werkzeuge", Werkzeuge.load);
// ESPHome: der Builder dieses PCs läuft direkt im Reiter, erst beim ersten Öffnen gestartet.
registerTab("esphome", () => guard(async () => {
  const { url } = await api("/api/esphome/builder", { method: "POST", body: {} });
  if (!$("espFrame").getAttribute("src")) $("espFrame").src = url;
}));
registerTab("dateien", Dateien.load);
registerTab("dreimf", () => guard(Dateien.dreimf));
document.querySelector('nav.tabs [data-tab="dreimf"]').addEventListener("click", () => guard(Dateien.dreimf));
registerTab("settings", loadSettings);
api("/api/rechner").then((r) => { const b = document.querySelector('nav.tabs [data-tab="fotos"]'); if (!r.fotos && b) { b.previousElementSibling?.matches("h6") && b.previousElementSibling.remove(); b.remove(); } }).catch(() => {});
$("fotosStart").onclick = () => guard(async () => { await api("/api/fotos", { method: "POST", body: {} }); toast("digiKam wird gestartet…"); });
// 3D-Editor (SketchForge) im Rahmen; Modelle werden ihm per Nachricht übergeben.
let editorBereit, editorMeldung;
const editorHerkunft = new Map();   // vereinfachter Name -> Pfad in der Bibliothek
const nurZeichen = (s) => s.replace(/\.[a-z0-9]+$/i, "").toLowerCase().replace(/[^a-z0-9äöüß]/g, "");
addEventListener("message", (e) => {
  if (e.source !== $("editorFrame").contentWindow) return;
  if (e.data?.wz === "bereit") editorMeldung?.();
  if (e.data?.wz === "export") guard(async () => {
    const zu = editorHerkunft.get(nurZeichen(e.data.name)) ?? "";
    const antwort = await fetch("/api/3d/editor-export?" + new URLSearchParams({ name: e.data.name, zu }), { method: "POST", body: e.data.daten });
    const r = await antwort.json();
    if (!antwort.ok) return toast(r.error ?? "Export nicht gespeichert", true);
    toast(`Gespeichert: ${r.datei}`);
  });
});
registerTab("editor", () => {
  editorBereit = new Promise((fertig) => { editorMeldung = fertig; });
  guard(async () => { $("editorFrame").src = (await api("/api/editor", { method: "POST", body: {} })).url; });
});
async function imEditorOeffnen(pfad) {
  showTab("editor");
  editorHerkunft.set(nurZeichen(pfad.split("/").pop()), pfad);
  await editorBereit;
  const antwort = await fetch("/api/3d/netz?pfad=" + encodeURIComponent(pfad));
  if (!antwort.ok) return toast("Diese Datei lässt sich nicht laden (nur STL/3MF bis 90 MB)", true);
  const daten = await antwort.arrayBuffer();
  const name = pfad.split("/").pop().replace(/\.3mf$/i, ".stl");
  $("editorFrame").contentWindow.postMessage({ wz: "import", name, daten }, new URL($("editorFrame").src).origin, [daten]);
}
document.querySelectorAll("nav.tabs button").forEach(b => b.onclick = () => { showTab(b.dataset.tab); updateSummary(); if (b.dataset.tab === "etiketten") Etiketten.load(); });
$("btnQuit").onclick = async () => {
  if (client) await client.disconnect();
  await fetch("/api/quit", { method: "POST" }).catch(() => {});
  window.close();
};

initPrinter();
PartDB.init(); Grocy.init(); Spoolman.init(); Etiketten.init(); Drucker.init(); Werkzeuge.init(); Bestellen.init(); Dateien.init(); Vorhaben.init();
showTab(store.get("tab", "partdb"));
