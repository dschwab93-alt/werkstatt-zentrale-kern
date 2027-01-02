"""Eingebauter Modell-Browser: Downloads landen direkt in der 3D-Bibliothek, samt Herkunft."""
import json
import re
import shutil
import tempfile
import threading
import time
import urllib.parse
from pathlib import Path

import dateien

START = "https://three-drop.com/?w=b"
ENDUNGEN = (".zip",) + dateien.MODELL + dateien.CAD
DOKUMENTE = (".pdf",)

_haupt, _schluessel, _offen = None, None, []
_laeuft_schon = set()
_texte = {}  # Modell -> längster gesehener Seitentext (Downloads liegen oft auf einem Unterreiter ohne Beschreibung)

# Titel und Ersteller der Modellseite (MakerWorld, Printables, Thingiverse, …)
SEITE = """(() => {
  const m = s => document.querySelector(s)?.content || "";
  let autor = m('meta[name=author]');
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { for (const x of [JSON.parse(s.textContent)].flat()) {
      const a = [x.author, x.creator].flat().find(Boolean); if (a) autor = a.name || a; } } catch {}
  }
  if (!autor) autor = document.querySelector('a[href*="/@"]')?.getAttribute("href")?.split("/@")[1]?.split(/[/?]/)[0] || "";
  const titel = document.querySelector("h1")?.innerText || m('meta[property="og:title"]') || document.title;
  const text = (document.querySelector("main") || document.body)?.innerText || "";
  return { bild: m('meta[property="og:image"]'), titel: titel.trim().slice(0, 150), ersteller: String(autor).slice(0, 80), url: location.href, text: text.slice(0, 30000) };
})()"""


def _modell(url):
    """Gleicher Schlüssel für Beschreibungs-, Dateien- und Kommentar-Reiter eines Modells."""
    m = re.search(r"^.*?(?:/models?/|/thing:|/3d-model/[^/]*?/)[^/?#]*", url)
    return m[0] if m else url.split("?")[0].split("#")[0]


def _merken(seite):
    if seite and len(seite.get("text", "")) > len(_texte.get(_modell(seite["url"]), "")):
        _texte[_modell(seite["url"])] = seite["text"]


def _melden(erg):
    _haupt.evaluate_js(f"Dateien.download({json.dumps(erg)})")


def _uebernehmen(datei, url, seite, gelesen=None):
    """Nach dem Download: einsortieren und der Zentrale melden."""
    try:
        info = {"url": url}
        try:
            jetzt = gelesen or {}
            _merken(jetzt)
            info.update({k: jetzt[k] for k in ("titel", "ersteller", "bild") if jetzt.get(k)})
        except Exception:
            info.update({"titel": seite} if seite else {})
        info["text"] = _texte.get(_modell(url), "")
        erg = dateien.eingang(datei.name, datei.read_bytes(), _schluessel(), info)
    except Exception as e:
        erg = {"fehler": f"{datei.name}: {e}"}
    finally:
        shutil.rmtree(datei.parent, ignore_errors=True)
        _laeuft_schon.discard(datei.name)
    _melden(erg)


def _download(edge, args):
    from Microsoft.Web.WebView2.Core import CoreWebView2DownloadState as Stand
    name = Path(str(args.ResultFilePath)).name
    args.Handled = True
    # Alles, was kein 3D-Modell ist (Firmware .bin, PDF, CAD …), wie im normalen Browser nach „Downloads“.
    if name.lower().endswith(DOKUMENTE) or not name.lower().endswith(ENDUNGEN):
        frei, i = DOWNLOADS / name, 2
        while frei.exists():
            frei, i = DOWNLOADS / f"{Path(name).stem} ({i}){Path(name).suffix}", i + 1
        args.ResultFilePath = str(frei)
        args.Cancel = False
        threading.Thread(target=_melden, args=({"hinweis": f"{frei.name} liegt in „Downloads“"},), daemon=True).start()
        return
    if name in _laeuft_schon:  # Doppelklicks, während das Einlesen noch läuft
        args.Cancel = True
        return
    _laeuft_schon.add(name)
    if hasattr(edge, "zurueck"):
        edge.zurueck = True  # Browser zu, damit man die Rückmeldung und die Nachfrage sieht
    threading.Thread(target=_melden, args=({"hinweis": f"{name.replace('+', ' ')} wird eingelesen – dauert bis zu 30 Sekunden …"},), daemon=True).start()
    ziel = Path(tempfile.mkdtemp(prefix="werkstatt-dl-")) / name
    url, seite = str(edge.webview.Source), str(edge.webview.CoreWebView2.DocumentTitle)
    args.ResultFilePath = str(ziel)
    args.Cancel = False
    vorgang = args.DownloadOperation
    gelesen = dict(getattr(edge, "seite", None) or {})  # eingebetteter Browser liest selbst mit

    def fertig(sender, _):
        if vorgang.State == Stand.Completed:
            threading.Thread(target=_uebernehmen, args=(ziel, url, seite, gelesen), daemon=True).start()
        elif vorgang.State == Stand.Interrupted:
            _laeuft_schon.discard(name)
            threading.Thread(target=_melden, args=({"fehler": f"{name}: Download abgebrochen"},), daemon=True).start()

    vorgang.StateChanged += fertig
    _offen.append((vorgang, fertig))  # sonst räumt Python den Empfänger weg


DOWNLOADS = Path.home() / "Downloads"
_waechter = None


def vorbereiten():
    """Vor dem ersten Fenster: Jeder „neue Tab“ aus der Zentrale (auch aus eingebetteten Seiten) bleibt im Reiter."""
    from webview.platforms.edgechromium import EdgeChrome
    alt = EdgeChrome.on_new_window_request

    def neues_fenster(self, sender, args):
        adresse = str(args.get_Uri())
        if not adresse.lower().startswith(("http://", "https://", "file:///")):
            return alt(self, sender, args)
        args.set_Handled(True)
        self.webview.CoreWebView2.ExecuteScriptAsync(f"surfe({json.dumps(adresse)})")

    EdgeChrome.on_new_window_request = neues_fenster


def oeffnen(haupt, schluessel, suche="", seite=""):
    """Seite im Reiter „Browser“ zeigen. schluessel: Funktion, die den Anthropic-Schlüssel liefert."""
    global _haupt, _schluessel
    if not haupt:
        raise ValueError("Der Browser läuft nur im Programmfenster der Zentrale")
    _haupt, _schluessel = haupt, schluessel
    ziel = seite or (f"https://three-drop.com/3d-models/{urllib.parse.quote(suche)}" if suche else START)
    haupt.evaluate_js(f"surfe({json.dumps(ziel)})")
    return {"ok": True}


# Chromium (WebView2) direkt im Reiter „Browser“ der Zentrale.
_reiter = {}  # "browser" (nur 3D-Seiten) und "ha" (Home Assistant ohne Browser-Leiste)
HA = "http://192.0.2.3:8123"
# Nur diese eigenen Geräte mit selbst ausgestelltem Zertifikat: Warnung überspringen (02.01.2027).
OHNE_PRUEFUNG = set()  # z. B. {"192.0.2.10:8006"}
ADRESSEN = {}  # weitere Oberflächen aus den Einstellungen: "g:<Name>" -> Adresse
# Backspace in der Webseite (außerhalb von Eingabefeldern) führt zurück zur Zentrale.
ZURUECK_TASTE = """addEventListener("keydown", e => {
  const z = e.composedPath()[0];
  if (e.key === "Backspace" && window === top && !z.isContentEditable && !/^(INPUT|TEXTAREA|SELECT)$/.test(z.tagName)) {
    e.preventDefault(); chrome.webview.postMessage("zentrale");
  }
}, true);"""


class _Reiter:
    """Zweites WebView2 im Programmfenster; liegt über dem Platzhalter im Reiter."""

    def __init__(self, form, profil, wer="browser"):
        from Microsoft.Web.WebView2.WinForms import CoreWebView2CreationProperties, WebView2
        from System import Uri
        self.seite, self._gelesen, self.zurueck, self.wer = {}, 0.0, False, wer
        self.webview = WebView2()
        props = CoreWebView2CreationProperties()
        props.UserDataFolder = profil  # eigenes Profil, Anmeldungen bleiben erhalten
        self.webview.CreationProperties = props
        self.webview.Visible = False
        self.webview.CoreWebView2InitializationCompleted += self._bereit
        form.Controls.Add(self.webview)
        self.webview.Source = Uri(HA if wer == "ha" else ADRESSEN.get(wer, START))

    def _bereit(self, sender, args):
        if not args.IsSuccess:
            return
        kern = self.webview.CoreWebView2
        kern.NewWindowRequested += self._neues_fenster
        kern.DownloadStarting += lambda s, a: _download(self, a)
        kern.WebMessageReceived += self._nachricht
        if self.wer.startswith("g:"):
            kern.ServerCertificateErrorDetected += self._zertifikat
        kern.AddScriptToExecuteOnDocumentCreatedAsync(ZURUECK_TASTE)

    def _zertifikat(self, sender, args):
        from Microsoft.Web.WebView2.Core import CoreWebView2ServerCertificateErrorAction as Aktion
        if urllib.parse.urlsplit(str(args.RequestUri)).netloc in OHNE_PRUEFUNG:
            args.Action = Aktion.AlwaysAllow

    def _nachricht(self, sender, args):
        if "zentrale" in str(args.WebMessageAsJson):
            self.zurueck = True

    def _neues_fenster(self, sender, args):
        adresse = str(args.Uri)
        if re.search(r"accounts\.google|appleid\.apple|oauth|/auth|login|signin", adresse, re.I) or adresse == "about:blank":
            return  # Anmelde-Fenster brauchen ein echtes Popup
        args.Handled = True
        self.webview.CoreWebView2.Navigate(adresse)

    def lesen(self):
        """Titel und Text der offenen Seite alle 3 s merken (für das Einsortieren)."""
        if not self.webview.CoreWebView2 or time.time() - self._gelesen < 3:
            return
        self._gelesen = time.time()
        from System import Action, String
        from System.Threading.Tasks import Task

        def fertig(aufgabe):
            try:
                seite = json.loads(str(aufgabe.Result))
                if seite:
                    self.seite = {k: seite[k] for k in ("titel", "ersteller", "bild") if seite.get(k)}
                    _merken(seite)
            except Exception:
                pass

        self.webview.CoreWebView2.ExecuteScriptAsync(SEITE).ContinueWith(Action[Task[String]](fertig))


def einbetten(haupt, schluessel, profil, adresse="", aktion="", rahmen=None, wer="browser", frei=False):
    """rahmen = [x, y, breite, höhe, innerWidth] in CSS-Pixeln; None blendet den Browser aus."""
    global _haupt, _schluessel, _im_reiter
    if not haupt or not getattr(haupt, "native", None):
        return {"eingebettet": False}
    _haupt, _schluessel = haupt, schluessel
    from System import Action
    form, ergebnis = haupt.native, {"eingebettet": True, "url": ""}
    if form.IsDisposed or not form.IsHandleCreated:  # Programmfenster ist schon zu
        return {"eingebettet": False}

    def tun():
        try:
            reiter = _reiter.get(wer)
            if reiter is None:
                if not rahmen and not adresse:
                    return
                reiter = _reiter[wer] = _Reiter(form, profil, wer)
            w = reiter.webview
            if rahmen:
                k = form.ClientSize.Width / rahmen[4]
                w.SetBounds(*(int(round(v * k)) for v in rahmen[:4]))
                if not w.Visible:
                    w.Visible = True
                    w.BringToFront()
            else:
                w.Visible = False
            kern = w.CoreWebView2
            if kern:
                if adresse:
                    kern.Navigate(adresse)
                elif aktion == "zurueck" and kern.CanGoBack:
                    kern.GoBack()
                elif aktion == "vor" and kern.CanGoForward:
                    kern.GoForward()
                elif aktion == "neu":
                    kern.Reload()
                elif aktion == "start":
                    kern.Navigate(START)
                ergebnis["url"] = str(kern.Source)
                ergebnis["zurueck"], reiter.zurueck = reiter.zurueck, False
                if wer == "browser":
                    reiter.lesen()
            elif adresse:
                from System import Uri
                w.Source = Uri(adresse)
        except Exception as e:
            ergebnis["fehler"] = str(e)

    form.Invoke(Action(tun))  # Oberfläche nur im Fenster-Thread anfassen
    return ergebnis
