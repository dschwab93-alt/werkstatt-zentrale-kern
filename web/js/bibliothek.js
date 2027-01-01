// 3D-Dateien wie eine Fotobibliothek: Kachelgröße per Schieber, Großansicht mit Bildstreifen.
(() => {
  const liste = $("d3Liste");
  const reiter = () => document.body.classList.toggle("in-dateien",
    document.querySelector("nav.tabs button.active")?.dataset.tab === "dateien");
  new MutationObserver(reiter).observe(document.querySelector("nav.tabs"), { subtree: true, attributeFilter: ["class"] });
  reiter();

  const regler = document.createElement("label");
  regler.className = "groesse";
  regler.innerHTML = `Größe <input type="range" min="130" max="360" step="10">`;
  const eingang = regler.querySelector("input");
  eingang.value = store.get("d3Groesse", 200);
  const groesse = () => { liste.style.setProperty("--kachel", `${eingang.value}px`); store.set("d3Groesse", Number(eingang.value)); };
  eingang.oninput = groesse; groesse();
  $("d3Neu").after(regler);

  const v = document.createElement("dialog");
  v.id = "viewer";
  v.innerHTML = `<div class="vw-kopf"><b></b><span class="muted"></span><span class="d3-orca"></span><button data-v="zu">Schließen</button></div>
    <div class="vw-buehne"><button data-v="-1" title="Zurück">‹</button><img alt=""><button data-v="1" title="Weiter">›</button></div>
    <div class="vw-streifen"></div>`;
  document.body.append(v);
  const gross = v.querySelector(".vw-buehne img"), streifen = v.querySelector(".vw-streifen");
  let karten = [], nr = 0, uhr;

  const bildVon = (k) => k.querySelector("img.d3-bild");
  // Vorschaubilder entstehen erst, wenn die Karte sichtbar war: hinscrollen und warten.
  function zeige(n) {
    nr = (n + karten.length) % karten.length;
    const k = karten[nr], quelle = bildVon(k);
    if (!quelle.src) quelle.scrollIntoView({ block: "nearest" });
    v.querySelector("b").textContent = k.querySelector("b").textContent;
    v.querySelector(".muted").textContent = `${k.dataset.datei} · ${nr + 1} von ${karten.length}`;
    v.querySelector(".vw-kopf .d3-orca").innerHTML = [...k.querySelectorAll("[data-orca]")]
      .map(b => `<button data-v="orca" data-drucker="${esc(b.dataset.orca)}">Orca ${esc(b.dataset.orca)}</button>`).join("");
    [...streifen.children].forEach((b, i) => b.classList.toggle("active", i === nr));
    streifen.children[nr].scrollIntoView({ inline: "nearest", block: "nearest" });
    clearInterval(uhr);
    const setze = () => {
      karten.forEach((x, i) => { const s = bildVon(x).src, z = streifen.children[i].firstChild; if (s && z.src !== s) z.src = s; });
      if (quelle.src) { gross.src = quelle.src; clearInterval(uhr); } else gross.removeAttribute("src");
    };
    uhr = setInterval(setze, 300); setze();
  }
  function oeffne(karte) {
    karten = [...liste.querySelectorAll(".d3-karte[data-datei]")];
    streifen.innerHTML = karten.map((_, i) => `<button data-v="bild" data-nr="${i}"><img alt=""></button>`).join("");
    v.showModal();
    zeige(karten.indexOf(karte));
  }
  v.addEventListener("close", () => clearInterval(uhr));
  v.addEventListener("click", (e) => {
    const b = e.target.closest("[data-v]"); if (!b) return;
    if (b.dataset.v === "zu") v.close();
    else if (b.dataset.v === "bild") zeige(Number(b.dataset.nr));
    else if (b.dataset.v === "orca") { v.close(); karten[nr].querySelector(`[data-orca="${b.dataset.drucker}"]`)?.click(); }
    else zeige(nr + Number(b.dataset.v));
  });
  v.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") zeige(nr - 1);
    else if (e.key === "ArrowRight") zeige(nr + 1);
  });
})();
