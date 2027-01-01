// Drucker1 und Drucker2 mit ihrer Weboberfläche, je ESP-Gerät eine eigene Seite unter System.
(() => {
  const DRUCKER = { drucker1: "http://192.0.2.33", drucker2: "http://192.0.2.24" };
  for (const [name, adresse] of Object.entries(DRUCKER)) {
    registerTab(name, () => {
      const s = $(`tab-${name}`);
      s.innerHTML = `<div class="strom row"><button class="primary">⏻ Drucker einschalten</button><span class="muted"></span></div>
        <iframe class="drucker-web" title="${name}" src="${adresse}"></iframe>`;
      const [knopf, info] = [s.querySelector(".strom button"), s.querySelector(".strom span")];
      const zeige = (r) => {
        knopf.disabled = !r.bereit || r.an;
        info.textContent = !r.bereit ? "Home-Assistant-Token fehlt (Einstellungen)" : r.an ? "🟢 Strom ist an" : "⚪ Strom ist aus";
      };
      const frage = () => guard(async () => zeige(await api(`/api/drucker/strom?drucker=${name}`)));
      knopf.onclick = () => guard(async () => {
        zeige(await api("/api/drucker/strom", { method: "POST", body: { drucker: name } }));
        setTimeout(() => { s.querySelector("iframe").src = adresse; frage(); }, 30000);   // Klipper braucht zum Hochfahren
      });
      document.querySelector(`nav.tabs [data-tab="${name}"]`)?.addEventListener("click", frage);
      frage();
    });
  }

  function seite(g) {
    const id = `esp-${g.name}`;
    const s = document.createElement("section");
    s.className = "tab panel"; s.id = `tab-${id}`; s.hidden = true;
    s.innerHTML = `<div class="page scroll pad">
      <h2>${esc(g.titel)}</h2>
      <p class="hint">${g.online ? "🟢 online" : "🔴 nicht im Netz"} · ${esc(g.name)}</p>
      <p>${esc(g.zweck)}</p>
      <div class="row"><button data-was="log">📜 Protokoll</button><button data-was="kompilieren">🔨 Kompilieren</button>
        ${g.gesperrt ? "<span class=\"muted\">Flashen gesperrt</span>" : "<button data-was=\"flashen\">⚡ Flashen</button>"}</div>
      <div class="esp-ausgabe"></div>
      <h3>Konfiguration</h3><pre class="esp-yaml">Lade…</pre></div>`;
    $(`tab-werkzeuge`).after(s);
    s.querySelector(".row").onclick = (e) => {
      const was = e.target.closest("[data-was]")?.dataset.was;
      if (was === "log") Werkzeuge.zeigeLog(g.name);
      else if (was) Werkzeuge.auftrag(g.id, was);
    };
    registerTab(id, () => guard(async () => {
      s.querySelector(".esp-yaml").textContent = (await api(`/api/esphome/yaml/${g.name}`)).text;
    }));
    return id;
  }

  // Protokoll- und Auftragskarte wandern auf die Seite, die gerade offen ist.
  function hole(id) {
    const ziel = id.startsWith("esp-") ? $(`tab-${id}`).querySelector(".esp-ausgabe") : $("wzProjekte").parentElement;
    ziel.append($("wzBauKarte"), $("wzLogKarte"));
  }

  async function geraete() {
    const liste = await api("/api/esphome");
    const nav = document.querySelector("nav.tabs");
    const kopf = document.createElement("h6");
    kopf.textContent = "ESP-Geräte";
    nav.append(kopf);
    for (const g of liste) {
      const id = seite(g), b = document.createElement("button");
      b.dataset.tab = id;
      b.innerHTML = `<i class="punkt ${g.online ? "an" : "aus"}"></i><span>${esc(g.titel)}</span>`;
      b.onclick = () => { showTab(id); hole(id); };
      nav.append(b);
    }
    const offen = store.get("tab", "");
    if (offen.startsWith("esp-") && $(`tab-${offen}`)) { showTab(offen); hole(offen); }
  }
  document.querySelector('nav.tabs [data-tab="werkzeuge"]').addEventListener("click", () => hole("werkzeuge"));
  guard(geraete);
  const offen = store.get("tab", "");
  if (DRUCKER[offen]) showTab(offen);
})();
