// Windows-Tasten in allen Reitern. In Textfeldern gelten die normalen Windows-Tasten der Eingabe.
(() => {
  const HAKEN = "input[type=checkbox].sel, input[type=checkbox].d3-mark";
  const tab = () => document.querySelector("section.tab:not([hidden])");
  const sichtbar = (x) => x.offsetParent !== null;
  const haken = () => [...tab()?.querySelectorAll(HAKEN) ?? []].filter(sichtbar);
  let ablage = null; // { art: "ausschneiden" | "kopieren", pfade: ["Kategorie/Produkt"] }

  // Markierte Produkte im STL-Reiter, sonst die angeklickte Kachel.
  function produkte() {
    const marke = haken().filter(h => h.checked).map(h => h.closest(".d3-karte"));
    const karten = marke.length ? marke : [...tab().querySelectorAll(".d3-karte.gewaehlt")];
    return karten.filter(k => k?.dataset.prod).map(k => `${k.dataset.kat}/${k.dataset.prod}`);
  }

  addEventListener("keydown", (e) => {
    const name = tab()?.id.slice(4), t = e.key.toLowerCase(), strg = e.ctrlKey || e.metaKey;
    if (e.key === "F5" || (strg && t === "r")) { // neu laden statt ganze Seite neu starten
      e.preventDefault();
      [...tab().querySelectorAll("#pdReload, #grReload, #smReload, #d3Neu, #gcNeu, .neu")].find(sichtbar)?.click();
      return;
    }
    if (document.querySelector("dialog[open]") || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) && document.activeElement.type !== "checkbox") return;
    if (name === "etiketten") return; // eigene Tasten im Studio
    if (strg && t === "a") { e.preventDefault(); haken().forEach(h => { if (!h.checked) h.click(); }); }
    else if (e.key === "Escape") haken().forEach(h => { if (h.checked) h.click(); });
    else if (e.key === "Delete") [...tab().querySelectorAll("button.gefahr, #d3AlleWeg"), ...document.querySelectorAll("#iWahl [data-iweg]")].find(sichtbar)?.click();
    else if (name !== "dateien") return;
    else if (e.key === "F2") {
      const [p] = produkte();
      if (!p) return toast("Erst ein Produkt anklicken", true);
      e.preventDefault(); guard(() => Dateien.umbenennen(p));
    } else if (strg && (t === "x" || t === "c")) {
      const pfade = produkte();
      if (!pfade.length) return toast("Erst Produkte markieren", true);
      ablage = { art: t === "x" ? "ausschneiden" : "kopieren", pfade };
      toast(`${pfade.length} ${t === "x" ? "ausgeschnitten" : "kopiert"} – Zielordner öffnen und Strg+V`);
    } else if (strg && t === "v") {
      if (!ablage) return;
      e.preventDefault();
      const ziel = Dateien.offen()[0];
      if (!ziel) return toast("Erst den Zielordner öffnen", true);
      const was = ablage;
      if (was.art === "ausschneiden") ablage = null;
      guard(() => Dateien.einfuegen(was.pfade, ziel, was.art), "Eingefügt");
    }
  });
})();

// Neue Version da: Knopf oben anzeigen, ein Klick startet neu (auch auf der Werkbank).
(() => {
  let knopf;
  async function pruefen() {
    try {
      if ((await api("/api/neu")).neu && !knopf) {
        knopf = document.createElement("button");
        knopf.className = "primary"; knopf.textContent = "Neue Version – neu starten";
        knopf.onclick = () => guard(() => api("/api/neustart", { method: "POST", body: {} }));
        document.getElementById("ort").after(knopf);
      }
    } catch {}
    setTimeout(pruefen, 15000);
  }
  setTimeout(pruefen, 5000);
})();
