// Grundfunktionen, die alle Bereiche nutzen.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const fmtNum = (n) => Number.isInteger(n) ? String(n) : Number(n).toLocaleString("de-DE", { maximumFractionDigits: 2 });
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (iso) => iso && iso < "2999" ? new Date(iso + "T00:00").toLocaleDateString("de-DE") : "";

/** Nur dieser PC; kann in privaten Fenstern fehlen. */
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

/** JSON-Aufruf an den lokalen Server; wirft mit lesbarer Meldung. */
async function api(path, { method = "GET", body, contentType = "application/json" } = {}) {
  const send = () => fetch(path, {
    method,
    headers: body !== undefined ? { "Content-Type": contentType } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // Lesen bei Verbindungsabbruch wiederholen; Schreiben nicht (sonst doppelt gebucht).
  let r;
  for (let i = 0; ; i++) {
    try { r = await send(); break; }
    catch (e) {
      if (method !== "GET" || i >= 3) throw new Error("Verbindung zur Zentrale unterbrochen – bitte erneut versuchen");
      await sleep(300 * (i + 1));
    }
  }
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!r.ok) {
    const msg = data?.error ?? data?.error_message ?? data?.detail ?? data?.["hydra:description"] ?? data?.message ?? text;
    throw new Error(typeof msg === "string" ? msg.slice(0, 300) : `HTTP ${r.status}`);
  }
  return data;
}

function toast(text, isError = false) {
  const t = document.createElement("div");
  t.className = "toast" + (isError ? " err" : "");
  t.textContent = text;
  $("toasts").appendChild(t);
  setTimeout(() => t.remove(), isError ? 6000 : 2500);
}

/** Führt eine Aktion aus und meldet Fehler als Hinweis statt still zu scheitern. */
async function guard(fn, okText) {
  try { const r = await fn(); if (okText) toast(okText); return r; }
  catch (e) { console.error(e); toast(e.message ?? String(e), true); }
}

/** Einfacher Eingabedialog. fields: [{key, label, type, value, options:[{value,label}]}] */
function dialog(title, fields, okLabel = "OK") {
  return new Promise((resolve) => {
    const dlg = $("dialog");
    $("dlgTitle").textContent = title;
    $("dlgBody").innerHTML = fields.map(f => {
      const id = `dlg_${f.key}`;
      let input;
      if (f.type === "select") input = `<select id="${id}">${f.options.map(o => `<option value="${esc(o.value)}"${String(o.value) === String(f.value) ? " selected" : ""}>${esc(o.label)}</option>`).join("")}</select>`;
      else if (f.type === "textarea") input = `<textarea id="${id}" rows="3">${esc(f.value)}</textarea>`;
      else input = `<input id="${id}" type="${f.type || "text"}" value="${esc(f.value)}"${f.step ? ` step="${f.step}"` : ""}${f.list ? ` list="${id}_list"` : ""}>` +
        (f.list ? `<datalist id="${id}_list">${f.list.map(o => `<option value="${esc(o)}">`).join("")}</datalist>` : "");
      return `<label class="dlg-field"><span>${esc(f.label)}</span>${input}</label>${f.hint ? `<p class="hint">${esc(f.hint)}</p>` : ""}`;
    }).join("");
    $("dlgOk").textContent = okLabel;
    const finish = (ok) => {
      dlg.close();
      $("dlgOk").onclick = $("dlgCancel").onclick = null;
      if (!ok) return resolve(null);
      const out = {};
      for (const f of fields) {
        const el = $(`dlg_${f.key}`);
        out[f.key] = f.type === "number" ? Number(String(el.value).replace(",", ".")) : el.value;
      }
      resolve(out);
    };
    $("dlgOk").onclick = () => finish(true);
    $("dlgCancel").onclick = () => finish(false);
    dlg.onkeydown = (e) => { if (e.key === "Enter" && e.target.tagName !== "TEXTAREA") { e.preventDefault(); finish(true); } };
    dlg.oncancel = (e) => { e.preventDefault(); finish(false); };
    dlg.showModal();
    dlg.querySelector("input,select,textarea")?.focus();
    dlg.querySelector("input")?.select?.();
  });
}

// ---------- Protokoll nach druck.log ----------
let logBuf = [];
function log(text) { logBuf.push(`${new Date().toISOString().slice(11, 23)} ${text}`); }
setInterval(() => {
  if (!logBuf.length) return;
  const lines = logBuf; logBuf = [];
  fetch("/api/log", { method: "POST", body: JSON.stringify(lines) }).catch(() => {});
}, 500);
window.addEventListener("error", (e) => log(`JS-FEHLER ${e.message}`));
window.addEventListener("unhandledrejection", (e) => log(`PROMISE-FEHLER ${e.reason?.message ?? e.reason}`));

// ---------- Reiter ----------
const tabs = {};   // name -> { onShow }
function registerTab(name, onShow) { tabs[name] = { onShow, loaded: false }; }
function showTab(name) {
  document.querySelectorAll("nav.tabs button").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
  document.querySelectorAll("section.tab").forEach(s => s.hidden = s.id !== `tab-${name}`);
  store.set("tab", name);
  document.querySelector("main").classList.toggle("breit", name === "etiketten" || name === "editor" || name === "esphome" || name === "ha" || name === "drucker" || name === "werkzeuge" || name === "dateien" || name === "dreimf" || name === "settings" || ["browser", "funde", "gcodes", "cad", "pcb", "code", "drucker1", "drucker2", "kosten"].includes(name) || name.startsWith("esp-") || name.startsWith("g-"));
  const t = tabs[name];
  if (t && !t.loaded) { t.loaded = true; t.onShow?.(); }
}

/** Unterreiter innerhalb eines Bereichs (Buttons mit data-sub, Container mit data-subpage). */
function initSubtabs(root, onChange) {
  const btns = root.querySelectorAll("[data-sub]");
  const show = (name) => {
    btns.forEach(b => b.classList.toggle("active", b.dataset.sub === name));
    root.querySelectorAll("[data-subpage]").forEach(p => p.hidden = p.dataset.subpage !== name);
    onChange?.(name);
  };
  btns.forEach(b => b.onclick = () => show(b.dataset.sub));
  show(btns[0].dataset.sub);
  return show;
}

// F5 lädt die Zentrale neu (im Programmfenster sind die Browser-Tasten sonst aus); der Reiter bleibt.
document.addEventListener("keydown", (e) => { if (e.key === "F5") { e.preventDefault(); location.reload(); } });
