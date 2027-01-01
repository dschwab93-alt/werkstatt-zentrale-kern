// Drehbare G-Code-Ansicht: Druckbahnen als Linien (WebGL), Schichtregler, Zoom, Verschieben.
const GcodeAnsicht = (() => {
  // Liest die Bahnen mit Extrusion. Ergebnis: Punktpaare (x,y,z) und je Schicht das Ende im Puffer.
  function lese(text) {
    let x = 0, y = 0, z = 0, e = 0, absolut = true, eAbsolut = true, zSchicht = null;
    let puffer = new Float32Array(1 << 20), n = 0;
    const schichten = [], min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
    const punkt = (a, b, c) => {
      if (n + 3 > puffer.length) { const g = new Float32Array(puffer.length * 2); g.set(puffer); puffer = g; }
      puffer[n++] = a; puffer[n++] = b; puffer[n++] = c;
      [a, b, c].forEach((v, i) => { if (v < min[i]) min[i] = v; if (v > max[i]) max[i] = v; });
    };
    let druckt = false;   // erst ab der ersten Schicht, damit die Spüllinie nicht den Bildausschnitt bestimmt
    for (let start = 0; start < text.length;) {
      let ende = text.indexOf("\n", start); if (ende < 0) ende = text.length;
      const zeile = text.slice(start, ende); start = ende + 1;
      if (zeile[0] === ";") { if (/^;\s*(LAYER_CHANGE|LAYER:)/.test(zeile)) druckt = true; continue; }
      const befehl = /^(G0|G1|G2|G3|G90|G91|G92|M82|M83)(?![\d.])/.exec(zeile)?.[1];
      if (!befehl) continue;
      if (befehl === "G90") { absolut = eAbsolut = true; continue; }
      if (befehl === "G91") { absolut = eAbsolut = false; continue; }
      if (befehl === "M82") { eAbsolut = true; continue; }
      if (befehl === "M83") { eAbsolut = false; continue; }
      const w = {};
      for (const t of zeile.split(";")[0].split(/\s+/).slice(1)) if (t) w[t[0]] = Number(t.slice(1));
      if (befehl === "G92") { if ("E" in w) e = w.E; continue; }
      const nx = "X" in w ? (absolut ? w.X : x + w.X) : x;
      const ny = "Y" in w ? (absolut ? w.Y : y + w.Y) : y;
      const nz = "Z" in w ? (absolut ? w.Z : z + w.Z) : z;
      let de = 0;
      if ("E" in w) { de = eAbsolut ? w.E - e : w.E; e = eAbsolut ? w.E : e + w.E; }
      if (de > 0 && (nx !== x || ny !== y)) {
        if (zSchicht === null || Math.abs(nz - zSchicht) > 0.001) {
          if (n) schichten.push({ z: zSchicht, ende: n / 3 });
          zSchicht = nz;
        }
        if (befehl === "G2" || befehl === "G3") {   // Bogen in Sehnen zerlegen
          const cx = x + (w.I || 0), cy = y + (w.J || 0), r = Math.hypot(x - cx, y - cy);
          const a0 = Math.atan2(y - cy, x - cx);
          let d = Math.atan2(ny - cy, nx - cx) - a0;
          if (befehl === "G2" && d >= 0) d -= 2 * Math.PI;
          if (befehl === "G3" && d <= 0) d += 2 * Math.PI;
          const teile = Math.max(2, Math.ceil(Math.abs(d) * r / 1));
          let px = x, py = y;
          for (let i = 1; i <= teile; i++) {
            const qx = cx + r * Math.cos(a0 + d * i / teile), qy = cy + r * Math.sin(a0 + d * i / teile);
            punkt(px, py, nz); punkt(qx, qy, nz); px = qx; py = qy;
          }
        } else { punkt(x, y, z === nz ? nz : z); punkt(nx, ny, nz); }
      }
      x = nx; y = ny; z = nz;
    }
    if (n) schichten.push({ z: zSchicht, ende: n / 3 });
    return { punkte: puffer.subarray(0, n), schichten, min, max, druckt };
  }

  function zeichner(canvas, modell) {
    const gl = canvas.getContext("webgl");
    if (!gl) throw new Error("WebGL ist nicht verfügbar");
    const shader = (art, quelle) => { const s = gl.createShader(art); gl.shaderSource(s, quelle); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, `attribute vec3 p; uniform vec3 mitte; uniform vec2 dreh, schieb, mass; uniform float hoch; varying float h;
      void main(){ vec3 v=p-mitte; float a=dreh.x, b=dreh.y;
        float x=v.x*cos(a)-v.y*sin(a), y=v.x*sin(a)+v.y*cos(a);
        float oben=y*sin(b)+v.z*cos(b), tief=y*cos(b)-v.z*sin(b);
        h=p.z/hoch; gl_Position=vec4(x*mass.x+schieb.x, oben*mass.y+schieb.y, tief*0.001, 1.0); }`));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, `precision mediump float; uniform float oben; varying float h;
      void main(){ vec3 c=mix(vec3(0.10,0.45,0.85), vec3(0.20,0.85,0.70), h); if(h>=oben) c=vec3(1.0,0.62,0.15); gl_FragColor=vec4(c,1.0); }`));
    gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, modell.punkte, gl.STATIC_DRAW);
    const p = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 3, gl.FLOAT, false, 0, 0);
    const u = (name) => gl.getUniformLocation(prog, name);
    const { min, max, schichten } = modell;
    const mitte = [0, 1, 2].map(i => (min[i] + max[i]) / 2);
    const breite = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 10);
    const blick = { a: 0.6, b: 1.0, zoom: 1, x: 0, y: 0, schicht: schichten.length };
    function male() {
      canvas.width = canvas.clientWidth * devicePixelRatio; canvas.height = canvas.clientHeight * devicePixelRatio;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.enable(gl.DEPTH_TEST);
      gl.clearColor(0.09, 0.10, 0.12, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const f = 1.5 * blick.zoom / breite * Math.min(canvas.width, canvas.height);
      gl.uniform3fv(u("mitte"), mitte);
      gl.uniform2f(u("dreh"), blick.a, blick.b);
      gl.uniform2f(u("schieb"), blick.x, blick.y);
      gl.uniform2f(u("mass"), f / canvas.width, f / canvas.height);
      gl.uniform1f(u("hoch"), max[2] || 1);
      const s = schichten[blick.schicht - 1];
      gl.uniform1f(u("oben"), blick.schicht < schichten.length ? (s.z - 0.001) / (max[2] || 1) : 2);
      gl.drawArrays(gl.LINES, 0, s.ende);
    }
    canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId);
    canvas.onpointermove = (e) => {
      if (!e.buttons) return;
      if (e.buttons === 2 || e.shiftKey) { blick.x += 2 * e.movementX / canvas.clientWidth; blick.y -= 2 * e.movementY / canvas.clientHeight; }
      else { blick.a += e.movementX * 0.01; blick.b = Math.min(Math.PI / 2, Math.max(0, blick.b - e.movementY * 0.01)); }
      male();
    };
    canvas.onwheel = (e) => { e.preventDefault(); blick.zoom *= e.deltaY < 0 ? 1.15 : 1 / 1.15; male(); };
    canvas.oncontextmenu = (e) => e.preventDefault();
    return { male, blick };
  }

  /** Lädt die Datei und baut Ansicht samt Schichtregler in das Element. */
  async function zeige(ziel, adresse) {
    ziel.innerHTML = `<p class="hint">G-Code wird geladen …</p>`;
    try {
      const antwort = await fetch(adresse);
      if (!antwort.ok) throw new Error(`Datei nicht lesbar (${antwort.status})`);
      const modell = lese(await antwort.text());
      if (!modell.schichten.length) throw new Error("Keine Druckbahnen in der Datei");
      const anzahl = modell.schichten.length;
      ziel.innerHTML = `<canvas style="display:block;width:100%;height:60vh;border-radius:4px;touch-action:none;cursor:grab"></canvas>
        <div style="display:flex;gap:8px;align-items:center;margin-top:6px"><input type="range" min="1" max="${anzahl}" value="${anzahl}" style="flex:1" title="Schicht"><span style="min-width:170px;text-align:right"></span></div>
        <small class="muted">Ziehen dreht · Mausrad zoomt · rechte Maustaste verschiebt</small>`;
      const z = zeichner(ziel.querySelector("canvas"), modell);
      const regler = ziel.querySelector("input"), text = ziel.querySelector("span");
      const stelle = () => {
        z.blick.schicht = Number(regler.value);
        text.textContent = `Schicht ${regler.value}/${anzahl} · ${fmtNum(Math.round(modell.schichten[regler.value - 1].z * 100) / 100)} mm`;
        z.male();
      };
      regler.oninput = stelle; stelle();
    } catch (e) {
      ziel.innerHTML = `<p class="hint err">${esc(e.message)}</p>`;
    }
  }

  return { zeige, lese };
})();
