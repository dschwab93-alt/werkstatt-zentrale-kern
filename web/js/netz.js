// Eigene Oberflächen aus den Einstellungen (Proxmox, Zigbee2MQTT …): je Gerät ein Reiter, der die
// echte Weboberfläche direkt in der Zentrale zeigt (eigenes WebView2, Anmeldung bleibt gespeichert).
(async () => {
  const liste = Object.entries((await api("/api/settings")).oberflaechen ?? {});
  $("setNetz").value = liste.map(([n, u]) => `${n} = ${u}`).join("\n");
  if (!liste.length) return;
  const nav = document.querySelector("nav.tabs"), vorher = nav.querySelector('[data-tab="ha"]');
  const kopf = document.createElement("h6");
  kopf.textContent = "Netzwerk";
  nav.append(kopf);
  for (const [name] of liste) {
    const id = `g-${name.replace(/[^A-Za-z0-9]+/g, "-")}`;
    const s = document.createElement("section");
    s.className = "tab panel"; s.id = `tab-${id}`; s.hidden = true;
    s.innerHTML = `<div><p class="muted">${esc(name)} wird geladen … (nur im Programmfenster der Zentrale)</p></div>`;
    vorher.closest("body").querySelector("#tab-ha").after(s);
    const b = document.createElement("button");
    b.dataset.tab = id; b.textContent = name;
    b.onclick = () => showTab(id);
    nav.append(b);
    let offen = false, laeuft = false;
    const platz = s.firstElementChild;
    setInterval(async () => {
      if (laeuft) return;
      let wo = null;
      if (!s.hidden && !document.hidden && !document.querySelector("dialog[open]")) {
        const r = platz.getBoundingClientRect(), hoehe = innerHeight - r.top - 8;
        if (r.width >= 50 && hoehe >= 80) { platz.style.height = `${hoehe}px`; wo = [r.left, r.top, r.width, hoehe, innerWidth]; }
      }
      if (!wo && !offen) return;
      laeuft = true;
      try { await api("/api/browser", { method: "POST", body: { wer: `g:${name}`, rahmen: wo } }); offen = !!wo; }
      catch { /* Server kurz weg */ } finally { laeuft = false; }
    }, 400);
  }
  if (store.get("tab", "").startsWith("g-") && $(`tab-${store.get("tab")}`)) showTab(store.get("tab"));
})();
