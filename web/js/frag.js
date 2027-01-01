// Assistent: fragen oder ansagen; er sucht im Bestand und im Netz und öffnet, was gebraucht wird.
(() => {
  const verlauf = [];
  const blase = (klasse, html) => {
    const d = document.createElement("div");
    d.className = `karte frag-${klasse}`;
    d.innerHTML = html;
    $("fragVerlauf").append(d);
    d.scrollIntoView({ block: "nearest" });
    return d;
  };
  const link = (q) => /^https?:\/\//.test(q.url) ? `<a href="${esc(q.url)}" target="_blank" rel="noreferrer">${esc(q.titel)}</a>` : "";

  function ausfuehren(a) {
    if (a.typ === "reiter") showTab(a.name);
    if (a.typ === "bauteil") {
      showTab("partdb");
      const k = $("pdNeu");
      k.dataset.name = a.name; k.dataset.beschreibung = a.beschreibung;
      k.click();
    }
    if (a.typ === "kiste") guard(() => Kiste.einlagern(a.kiste, a.inhalt));
    if (a.typ === "spulenbox") { showTab("spoolman"); $("aiText").value = a.satz; $("aiGo").click(); }
  }

  async function senden() {
    const text = $("fragText").value.trim();
    if (!text || $("fragGo").disabled) return;
    $("fragText").value = "";
    blase("ich", esc(text));
    const warte = blase("ki", "…");
    $("fragGo").disabled = true;
    verlauf.push({ role: "user", content: text });
    try {
      const a = await api("/api/frage", { method: "POST", body: { verlauf } });
      verlauf.push({ role: "assistant", content: a.antwort });
      warte.innerHTML = esc(a.antwort).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>") +
        (a.quellen.length ? `<small>${a.quellen.map(link).join(" · ")}</small>` : "");
      a.aktionen.forEach(ausfuehren);
    } catch (e) {
      verlauf.pop();
      warte.textContent = `⚠️ ${e.message}`;
    } finally {
      $("fragGo").disabled = false;
    }
  }

  $("fragJarvis").onclick = () => guard(() => api("/api/jarvis", { method: "POST" }));
  $("fragGo").onclick = senden;
  $("fragText").onkeydown = (e) => { if (e.key === "Enter") senden(); };
  // Windows-Diktat (Win+H) ins Eingabefeld, Enter schickt ab.
  $("fragMik").onclick = () => { $("fragText").focus(); guard(() => api("/api/diktat", { method: "POST" })); };
})();
