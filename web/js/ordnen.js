// Reiter selbst anordnen: mit der Maus ziehen. Die Reihenfolge bleibt gespeichert.
(() => {
  const LISTEN = [["nav.tabs", "seite"], [".vh-mappe", "mappe"], ["#vhListe", "projekte"]];
  const key = (e) => e.dataset.tab || e.dataset.blatt || e.dataset.p || (e.tagName === "H6" ? "h:" + e.textContent : "");
  // Gespeichert in ordnung.json neben dem Programm: der Browserspeicher ging beim Beenden verloren.
  const gemerkt = {};
  const stand = (n) => gemerkt[n] || [];
  const teile = (box) => [...box.children].filter(key);

  function anwenden(box, name) {
    const da = teile(box), rang = stand(name);
    for (const e of da) e.draggable = true;
    if (!rang.length) return;
    const soll = rang.map(k => da.find(e => key(e) === k)).filter(Boolean);
    // Neue Einträge bleiben hinter ihrem bisherigen Vorgänger.
    da.forEach((e, i) => { if (!soll.includes(e)) soll.splice(soll.indexOf(da[i - 1]) + 1, 0, e); });
    if (soll.some((e, i) => e !== da[i])) soll.forEach(e => box.appendChild(e));
  }
  const alle = () => LISTEN.forEach(([sel, name]) => { const box = document.querySelector(sel); if (box) anwenden(box, name); });

  // Eine Überschrift nimmt ihre Reiter mit.
  const block = (e) => {
    const l = [e];
    if (e.tagName === "H6") for (let n = e.nextElementSibling; n && n.tagName !== "H6"; n = n.nextElementSibling) l.push(n);
    return l;
  };

  let zug = null;
  document.addEventListener("dragstart", (ev) => {
    const e = ev.target.closest?.("[draggable=true]");
    if (!e || !LISTEN.some(([sel]) => e.parentElement.matches(sel))) return;
    zug = e; ev.dataTransfer.effectAllowed = "move"; ev.dataTransfer.setData("text/plain", key(e));
  });
  const ziel = (ev) => { const e = ev.target.closest?.("[draggable=true]"); return zug && e && e.parentElement === zug.parentElement ? e : null; };
  document.addEventListener("dragover", (ev) => { if (ziel(ev)) ev.preventDefault(); });
  document.addEventListener("dragend", () => { zug = null; });
  document.addEventListener("drop", (ev) => {
    let auf = ziel(ev);
    if (!auf) return;
    ev.preventDefault();
    const box = zug.parentElement, l = block(zug);
    if (!l.includes(auf)) {
      const vorher = [...box.children].indexOf(zug) > [...box.children].indexOf(auf);
      if (zug.tagName === "H6") while (auf.tagName !== "H6" && auf.previousElementSibling) auf = auf.previousElementSibling;
      const anker = vorher ? auf : block(auf).at(-1).nextElementSibling;
      l.forEach(e => box.insertBefore(e, anker));
      const name = LISTEN.find(([sel]) => box.matches(sel))[1];
      gemerkt[name] = teile(box).map(key);
      fetch("/api/ordnung", { method: "POST", body: JSON.stringify({ [name]: gemerkt[name] }) });
    }
    zug = null;
  });

  fetch("/api/ordnung").then(r => r.json()).then(d => { Object.assign(gemerkt, d); alle(); });
  alle();
  new MutationObserver(alle).observe(document.querySelector("#tab-vorhaben"), { childList: true, subtree: true });
})();

// Kacheln und Listenzeilen in allen Ansichten frei ziehen (29.12.2026). Je Ansicht gemerkt, ebenfalls in ordnung.json.
(() => {
  const KACHEL = ".d3-karte, .gc-karte, .vh-karte, .vh-zeile, .kachel, .karte:not(.d3-neu), tbody tr[data-id], tbody tr[data-i]";
  const EINGABE = "textarea, select, input:not([type=checkbox]):not([type=radio])";
  const gemerkt = {};
  const geht = (e) => e.matches(KACHEL) && !e.querySelector(EINGABE) && !e.closest("#inspektor, dialog, nav");
  const teile = (box) => [...box.children].filter(geht);
  const key = (e) => {
    const daten = Object.entries(e.dataset).filter(([k]) => k !== "i").map(p => p.join("=")).join("|");
    return daten || (e.querySelector("b, h2, h3, .name, td")?.textContent ?? e.textContent).trim().slice(0, 120);
  };
  // Ansicht = Reiter + Ordnerpfad
  const ansicht = (box) => {
    const tab = box.closest("[id^=tab-]");
    if (!tab) return "";
    const pfad = [...tab.querySelectorAll("[data-ebene], .d3-pfad b")].map(x => x.textContent.trim()).join("/");
    return `k:${tab.id}:${pfad}:${box.id || box.className}`;
  };
  // Bei „Erstellt“ oder „Größe“ gilt die gewählte Sortierung, nicht die gezogene.
  const gesperrt = (box) => box.closest("#tab-dateien") && ($("d3Sort")?.value ?? "name") !== "name";

  function anwenden(box) {
    const da = teile(box);
    if (da.length < 2) return;
    for (const e of da) { e.draggable = true; e.querySelectorAll("img, a").forEach(x => (x.draggable = false)); }
    const rang = gemerkt[ansicht(box)];
    if (!rang || gesperrt(box)) return;
    const platz = new Map(rang.map((k, i) => [k, i]));
    const soll = da.filter(e => platz.has(key(e))).sort((a, b) => platz.get(key(a)) - platz.get(key(b)));
    da.forEach((e, i) => { if (!soll.includes(e)) soll.splice(soll.indexOf(da[i - 1]) + 1, 0, e); });
    if (soll.every((e, i) => e === da[i])) return;
    const marken = da.map(e => { const m = document.createComment(""); e.before(m); return m; });
    marken.forEach((m, i) => m.replaceWith(soll[i]));
  }
  let geplant = 0;
  const alle = () => { geplant = 0; new Set([...document.querySelectorAll(KACHEL)].map(e => e.parentElement)).forEach(anwenden); };
  const planen = () => { geplant ||= setTimeout(alle, 30); };

  let zug = null;
  const ziel = (ev) => { const e = ev.target.closest?.("[draggable=true]"); return e && e.parentElement === zug.parentElement ? e : null; };
  document.addEventListener("dragstart", (ev) => {
    const e = ev.target.closest?.("[draggable=true]");
    if (!e || !geht(e) || !ansicht(e.parentElement)) return;
    zug = e; ev.dataTransfer.effectAllowed = "move"; ev.dataTransfer.setData("text/plain", key(e));
  }, true);
  // Beim internen Ziehen darf der Datei-Import der Reiter nicht anspringen.
  document.addEventListener("dragover", (ev) => { if (zug) { ev.stopPropagation(); if (ziel(ev)) ev.preventDefault(); } }, true);
  document.addEventListener("dragend", () => { zug = null; }, true);
  document.addEventListener("drop", (ev) => {
    if (!zug) return;
    ev.stopPropagation(); ev.preventDefault();
    const auf = ziel(ev), box = zug.parentElement;
    if (auf && auf !== zug && !gesperrt(box)) {
      const liste = [...box.children];
      auf[liste.indexOf(zug) > liste.indexOf(auf) ? "before" : "after"](zug);
      const name = ansicht(box), jetzt = teile(box).map(key);
      gemerkt[name] = [...jetzt, ...(gemerkt[name] || []).filter(k => !jetzt.includes(k))];
      fetch("/api/ordnung", { method: "POST", body: JSON.stringify({ [name]: gemerkt[name] }) });
    }
    zug = null;
  }, true);

  fetch("/api/ordnung").then(r => r.json()).then(d => { Object.assign(gemerkt, d); planen(); });
  new MutationObserver(planen).observe(document.querySelector("main"), { childList: true, subtree: true });
})();

// Rücktaste: eine Ebene zurück (nicht beim Tippen und nicht in Dialogen).
document.addEventListener("keydown", (e) => {
  if (e.key !== "Backspace" || e.target.closest?.("input, textarea, select, [contenteditable], dialog") || document.querySelector("dialog[open]")) return;
  const tab = [...document.querySelectorAll("[id^=tab-]")].find(t => t.offsetParent);
  if (!tab) return;
  const da = (x) => x.offsetParent;
  const ebenen = [...tab.querySelectorAll("[data-ebene]")].filter(da);
  // Mit Titel am Ende führt die letzte Ebene zurück, sonst ist sie die offene Ansicht.
  let knopf = tab.querySelector(".d3-pfad b")?.textContent.trim() ? ebenen.at(-1) : ebenen.at(-2);
  knopf ??= [...tab.querySelectorAll(".d3-pfad")].filter(p => p.querySelector("b")?.textContent.trim()).map(p => p.querySelector("button")).find(da);
  knopf ??= [...tab.querySelectorAll("button")].find(b => da(b) && /Alle Ordner|Zurück|^←/.test(b.textContent.trim()) && !b.dataset.ebene);
  if (knopf) { e.preventDefault(); knopf.click(); }
});
