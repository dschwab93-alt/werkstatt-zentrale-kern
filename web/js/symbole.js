// Einheitliche Strich-Icons (Stil Lucide) und Ersetzen aller Emojis in der Oberfläche.
const Symbole = (() => {
  const P = {
    etikett: "M3 3h8l10 10-8 8L3 11zM7.5 7.5h.01",
    chip: "M6 6h12v12H6zM9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4",
    glas: "M7 3h10M8 3v3l-2 3v12h12V9l-2-3V3M6 13h12",
    spule: "M12 3a9 9 0 100 18 9 9 0 000-18M12 9a3 3 0 100 6 3 3 0 000-6",
    wagen: "M3 4h2l2.5 11h10l2.5-8H6M9 19h.01M17 19h.01",
    drucker3d: "M4 3h16v18H4zM4 8h16M10 8v4l2 2 2-2V8M7 18h10",
    wuerfel: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9",
    schluessel: "M15 6a4 4 0 005 5l-9 9a2 2 0 01-3-3l9-9M15 6l3-3a5 5 0 00-6 7",
    regler: "M4 7h3M11 7h9M4 17h9M17 17h3M9 5v4M15 15v4",
    ordner: "M3 6h6l2 2h10v11H3z",
    neu: "M20 12a8 8 0 11-2.5-6M20 4v4h-4",
    plus: "M12 5v14M5 12h14",
    x: "M6 6l12 12M18 6L6 18",
    muell: "M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14",
    mikro: "M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3M5 11a7 7 0 0014 0M12 18v3",
    lupe: "M11 4a7 7 0 100 14 7 7 0 000-14M20 20l-4-4",
    welt: "M12 3a9 9 0 100 18 9 9 0 000-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18",
    funk: "M12 12h.01M8.5 8.5a5 5 0 000 7M15.5 8.5a5 5 0 010 7M5.6 5.6a9 9 0 000 12.8M18.4 5.6a9 9 0 010 12.8",
    drucken: "M7 9V3h10v6M5 9h14v8h-2M7 17H5V9M7 14h10v7H7z",
    waage: "M12 4v16M8 20h8M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z",
    paket: "M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9M8 6l8 4",
    haus: "M4 11l8-7 8 7v9H4zM10 20v-6h4v6",
    stift: "M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3",
    pause: "M9 5v14M15 5v14",
    start: "M7 5l12 7-12 7z",
    stopp: "M8 3h8l5 5v8l-5 5H8l-5-5V8zM8 12h8",
    ein: "M12 3v9M7 6a8 8 0 1010 0",
    log: "M6 3h9l4 4v14H6zM9 9h6M9 13h6M9 17h4",
    hammer: "M14 4l6 6-3 3-6-6zM12.5 8.5L4 17l3 3 8.5-8.5",
    blitz: "M13 2L4 14h6l-1 8 9-12h-6z",
    warn: "M12 4l9 16H3zM12 10v4M12 17h.01",
    haken: "M5 13l4 4L19 7",
    kasten: "M4 4h16v16H4zM8 12l3 3 5-6",
    weiter: "M5 12h14M13 6l6 6-6 6",
    info: "M12 3a9 9 0 100 18 9 9 0 000-18M12 11v6M12 7h.01",
  };
  const icon = (n) => `<svg class="i" viewBox="0 0 24 24"><path d="${P[n] || P.info}"/></svg>`;

  const EMOJI = {
    "🏷": "etikett", "🔩": "chip", "🥫": "glas", "🧵": "spule", "🛒": "wagen", "🖨": "drucken", "📦": "paket", "🧰": "schluessel",
    "⚙": "regler", "📁": "ordner", "📂": "ordner", "⟳": "neu", "♻": "neu", "＋": "plus", "✕": "x", "✖": "x", "❌": "x", "🗑": "muell",
    "🎤": "mikro", "🎙": "mikro", "🔍": "lupe", "🔎": "lupe", "🌐": "welt", "📡": "funk", "⚖": "waage", "🏠": "haus", "✏": "stift",
    "⏸": "pause", "▶": "start", "⛔": "stopp", "⏻": "ein", "📜": "log", "🔨": "hammer", "⚡": "blitz", "⚠": "warn", "✅": "haken",
    "✔": "haken", "☑": "kasten", "⏭": "weiter", "📱": "info", "📍": "ordner", "🖊": "stift", "📝": "log", "🔧": "schluessel",
    "🛠": "schluessel", "💻": "chip", "🖥": "chip", "📶": "funk", "🧊": "wuerfel", "📘": "log", "📖": "log", "📐": "wuerfel", "🔌": "blitz", "💾": "log",
    "🗂": "ordner", "📋": "log", "🔒": "warn", "ℹ": "info", "📷": "lupe", "🤖": "info", "✨": "info", "⬇": "weiter",
  };
  const PUNKT = { "🟢": "an", "🔴": "aus", "⚪": "", "🟡": "aus" };
  // Zeichen wie ★ ✓ ➜ ● bleiben: sie werden aufs Etikett gedruckt.
  const re = new RegExp(`(${[...Object.keys(EMOJI), ...Object.keys(PUNKT)].join("|")}|\\p{Extended_Pictographic})\\uFE0F?`, "gu");
  const TABU = "textarea,pre,canvas,script,style,svg,input,#etiSymbole";

  function knoten(t) {
    const p = t.parentElement, text = t.nodeValue;
    if (!p || p.closest(TABU) || text.search(re) < 0) return;
    if (p.tagName === "OPTION") {   // in Auswahllisten sind keine Grafiken möglich
      const neu = text.replace(re, "").trim();
      if (!p.hasAttribute("value")) p.value = p.value;
      t.nodeValue = neu;
      return;
    }
    const teile = document.createDocumentFragment();
    let ab = 0;
    for (const m of text.matchAll(re)) {
      teile.append(text.slice(ab, m.index));
      const z = m[1], huelle = document.createElement("span");
      if (z in PUNKT) huelle.innerHTML = `<i class="punkt ${PUNKT[z]}"></i>`;
      else if (EMOJI[z]) huelle.innerHTML = icon(EMOJI[z]);
      teile.append(...huelle.childNodes);
      ab = m.index + m[0].length;
    }
    teile.append(text.slice(ab));
    t.replaceWith(teile);
  }

  function ersetze(wurzel) {
    if (wurzel.nodeType === 3) return knoten(wurzel);
    if (wurzel.nodeType !== 1) return;
    const w = document.createTreeWalker(wurzel, NodeFilter.SHOW_TEXT), alle = [];
    while (w.nextNode()) alle.push(w.currentNode);
    alle.forEach(knoten);
  }

  return { icon, ersetze };
})();
