// Etiketten-Layout: ein Etikett ist { lines: [{text}], code?: {type: "qr"|"barcode", value} }.
// Die erste Zeile ist der Haupttext (groß, darf umbrechen), weitere Zeilen sind klein.
// "|" im Haupttext erzwingt einen Zeilenumbruch.
const PX_PER_MM = 203 / 25.4;

const LabelSettings = {
  keys: ["lblSize", "lblLen", "lblWid", "lblMaxFont", "lblBold", "lblDensity", "lblOffX", "lblOffY"],
  load() {
    for (const [k, v] of Object.entries(store.get("labelSettings", {}))) {
      const el = $(k); if (!el) continue;
      if (el.type === "checkbox") el.checked = v; else el.value = v;
    }
    $("lblCustom").hidden = $("lblSize").value !== "custom";
  },
  save() {
    store.set("labelSettings", Object.fromEntries(this.keys.map(k => [k, $(k).type === "checkbox" ? $(k).checked : $(k).value])));
    $("lblCustom").hidden = $("lblSize").value !== "custom";
  },
  sizeMm() {
    if ($("lblSize").value === "custom") return [Number($("lblLen").value), Number($("lblWid").value)];
    return $("lblSize").value.split("x").map(Number);
  },
};

/** Alle Möglichkeiten, Wörter auf n Zeilen zu verteilen. */
function* wordSplits(words, n) {
  if (n === 1) { yield [words.join(" ")]; return; }
  for (let i = 1; i <= words.length - n + 1; i++)
    for (const rest of wordSplits(words.slice(i), n - 1)) yield [words.slice(0, i).join(" "), ...rest];
}

/** Größte Schrift, mit der text in die Box passt; liefert {size, lines}. */
function fitText(ctx, text, boxW, boxH, maxPx, maxLines, font) {
  const forced = text.includes("|") ? [text.split("|").map(s => s.trim())] : null;
  const words = text.split(/\s+/).filter(Boolean);
  let best = { size: 0, lines: [text] };
  for (let n = 1; n <= (forced ? 1 : Math.min(maxLines, words.length || 1)); n++) {
    for (const lines of forced ?? wordSplits(words, n)) {
      const k = lines.length;
      let size = Math.min(maxPx, boxH / (k * 1.12));
      ctx.font = font(size);
      const widest = Math.max(...lines.map(l => ctx.measureText(l).width));
      if (widest > boxW) size *= boxW / widest;
      // mehr Zeilen nur, wenn die Schrift dadurch spürbar größer wird
      if (size > best.size * 1.08 || (k === best.lines.length && size > best.size)) best = { size, lines };
    }
  }
  return best;
}

function drawQr(ctx, value, x, y, side) {
  const qr = qrcode(0, "M");
  qr.addData(value);
  qr.make();
  const n = qr.getModuleCount();
  const cell = side / n;
  ctx.fillStyle = "#000";
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (qr.isDark(r, c)) {
        // Kanten auf ganze Pixel runden, damit keine Lücken entstehen
        const x0 = Math.round(x + c * cell), y0 = Math.round(y + r * cell);
        ctx.fillRect(x0, y0, Math.round(x + (c + 1) * cell) - x0, Math.round(y + (r + 1) * cell) - y0);
      }
}

/** Strichcode mit ganzzahliger Strichbreite (sonst unlesbar), zentriert in der Box. */
function drawBarcode(ctx, value, x, y, w, h) {
  // EAN nur bei gültiger Prüfziffer, sonst CODE128
  const formats = /^\d{13}$/.test(value) ? ["EAN13", "CODE128"] : /^\d{8}$/.test(value) ? ["EAN8", "CODE128"] : ["CODE128"];
  for (const format of formats) {
    for (const bar of [3, 2, 1]) {
      const tmp = document.createElement("canvas");
      try {
        JsBarcode(tmp, value, { format, width: bar, height: Math.max(10, Math.round(h)), margin: 0, displayValue: false, flat: true });
      } catch { break; }
      if (tmp.width <= w || bar === 1) {
        ctx.drawImage(tmp, Math.round(x + (w - tmp.width) / 2), Math.round(y));
        return;
      }
    }
  }
}

/** Zeichnet das Etikett. Breite = Etikettlänge, Höhe = Etikettbreite (quer zum Druckkopf). */
function renderLabel(canvas, label) {
  const [lenMm, widMm] = LabelSettings.sizeMm();
  // Breitere Etiketten als der Druckkopf: nur die bedruckbare Breite zeichnen (Drucker zentriert).
  const head = (typeof client !== "undefined" && client?.getModelMetadata()?.printheadPixels) || 192;
  const w = Math.round(lenMm * PX_PER_MM), h = Math.min(Math.round(widMm * PX_PER_MM), head);
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(Number($("lblOffX").value) * PX_PER_MM, Number($("lblOffY").value) * PX_PER_MM);

  const pad = 1.2 * PX_PER_MM, gap = 1.2 * PX_PER_MM;
  let bx = pad, by = pad, bw = w - 2 * pad, bh = h - 2 * pad;
  const code = label.code?.value ? label.code : null;

  if (code?.type === "qr") {
    drawQr(ctx, code.value, bx, by, bh);
    bx += bh + gap; bw -= bh + gap;
  } else if (code?.type === "barcode") {
    const stripH = Math.round(bh * 0.36);
    drawBarcode(ctx, code.value, bx, by + bh - stripH, bw, stripH);
    bh -= stripH + gap * 0.6;
  }

  const lines = (label.lines || []).filter(l => l.text?.trim());
  const weight = $("lblBold").checked ? "700" : "400";
  // Schrift wächst mit dem Etikett (Grundwert gilt für 12 mm Höhe)
  const maxPx = Number($("lblMaxFont").value) * 203 / 72 * Math.max(1, h / 96);
  const font = (px, wt = weight) => `${wt} ${px}px "Segoe UI", Arial, sans-serif`;
  ctx.fillStyle = "#000";
  ctx.textBaseline = "middle";
  ctx.textAlign = code?.type === "qr" ? "left" : "center";
  const tx = code?.type === "qr" ? bx : bx + bw / 2;
  if (!lines.length || bw < 10) { ctx.restore(); return canvas; }

  const mainShare = lines.length === 1 ? 1 : 0.54;
  const main = fitText(ctx, lines[0].text, bw, bh * mainShare, maxPx, lines.length === 1 ? 3 : 2, font);
  const smalls = lines.slice(1).map(l => fitText(ctx, l.text, bw, bh * (1 - mainShare) / (lines.length - 1), maxPx * 0.7, 1, (px) => font(px, "400")));

  // Blöcke vertikal zentriert untereinander setzen
  const blocks = [{ fit: main, wt: weight }, ...smalls.map(f => ({ fit: f, wt: "400" }))];
  const totalH = blocks.reduce((a, b) => a + b.fit.lines.length * b.fit.size * 1.12, 0);
  let y = by + (bh - totalH) / 2;
  for (const b of blocks) {
    const size = Math.floor(b.fit.size);
    ctx.font = font(size, b.wt);
    for (const line of b.fit.lines) {
      y += b.fit.size * 0.56;
      ctx.fillText(line, tx, y);
      y += b.fit.size * 0.56;
    }
  }
  ctx.restore();
  return canvas;
}

/** Kurzname: Klammerzusatz am Ende weglassen. */
const shortName = (name) => name.replace(/\s*\([^)]*\)\s*$/, "").trim() || name;
