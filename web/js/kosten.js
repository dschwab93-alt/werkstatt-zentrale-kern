// Reiter „Kosten“: eine Zeile je Druck (Daten: druckkosten.py)
(() => {
  const esc = (t) => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const zahl = (x, n = 2) => x == null ? "–" : x.toLocaleString("de-DE", { minimumFractionDigits: n, maximumFractionDigits: n });
  const dauer = (s) => `${Math.floor(Math.round(s / 60) / 60)}:${String(Math.round(s / 60) % 60).padStart(2, "0")}`;
  const seite = document.getElementById("tab-kosten");
  async function zeigen() {
    try {
      const d = await (await fetch("/api/druckkosten")).json();
      const zeilen = d.druecke.map(x => `<tr><td>${new Date(x.start * 1000).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}</td>
        <td>${esc(x.drucker)}</td><td>${esc(x.druck)}${x.status === "completed" ? "" : ` <span class="muted">(${esc(x.status)})</span>`}</td>
        <td>${dauer(x.dauer)}</td><td>${zahl(x.kwh, 3)}</td><td>${esc(x.filament)}</td><td>${zahl(x.gramm, 1)}</td>
        <td>${zahl(x.strom_eur)}</td><td>${zahl(x.filament_eur)}</td><td><b>${zahl(x.gesamt_eur)}</b></td></tr>`).join("");
      // Summen je Drucker als Karten, darunter die Drucke (Spaltenkopf sortiert).
      const summe = (liste, k) => liste.reduce((s, x) => s + (x[k] ?? 0), 0);
      const karten = ["Drucker1", "Drucker2", "Gesamt"].map(n => {
        const l = n === "Gesamt" ? d.druecke : d.druecke.filter(x => x.drucker === n);
        return `<div class="karte panel"><h3>${n.toUpperCase()}</h3><div style="font-size:22px;font-weight:600">${zahl(summe(l, "gesamt_eur"))} €</div>
          <small class="muted">${l.length} ${l.length === 1 ? "Druck" : "Drucke"} · Strom ${zahl(summe(l, "strom_eur"))} € · Filament ${zahl(summe(l, "filament_eur"))} €</small></div>`;
      }).join("");
      seite.innerHTML = `<div class="kacheln" style="display:grid;padding:12px">${karten}</div>
        <p class="muted small" style="padding:0 12px">Strom ${zahl(d.strompreis)} €/kWh. „–“ heißt: Wert fehlt (z. B. Filamentpreis in Spoolman). Datei: ${esc(d.datei)}</p>
        <table><thead><tr><th>Start</th><th>Drucker</th><th>Druck</th><th>Dauer</th><th>kWh</th><th>Filament</th><th>g</th><th>Strom €</th><th>Filament €</th><th>Gesamt €</th></tr></thead><tbody>${zeilen}</tbody></table>`;
    } catch (e) {
      seite.innerHTML = `<p class="muted">Kosten konnten nicht geladen werden: ${esc(e.message)}</p>`;
    }
  }
  document.querySelector('nav.tabs [data-tab="kosten"]').addEventListener("click", zeigen);
})();
