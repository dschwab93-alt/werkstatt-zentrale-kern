"""Dateinamen aus Downloads auf Deutsch, aber nur wenn es sinnvoll ist (google_uebersetzen über AnythingMCP)."""
import json
import os
import urllib.request

URL = ""
REGEL = ("Deutsch. Die Eingabe ist ein JSON-Objekt mit Dateinamen von 3D-Druckteilen als Werten. Gib dasselbe Objekt mit "
         "denselben Schlüsseln zurück. Übersetze NUR verständliche englische (oder andere fremdsprachige) Beschreibungen "
         "in kurze deutsche Namen. Unverändert lassen: schon Deutsches, Markennamen, Produkt- und Modellbezeichnungen, "
         "Eigennamen, Abkürzungen, Versionen, Maße, Nummern, und alles bei dem eine Übersetzung nicht eindeutig besser ist")


def _schluessel():
    if os.environ.get("AMCP_API_KEY"):
        return os.environ["AMCP_API_KEY"]
    import winreg
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as k:
        return winreg.QueryValueEx(k, "AMCP_API_KEY")[0]


def _rpc(kopf, methode, params, nr=1):
    body = {"jsonrpc": "2.0", "method": methode, "params": params}
    if nr:
        body["id"] = nr
    with urllib.request.urlopen(urllib.request.Request(URL, json.dumps(body).encode(), kopf), timeout=60) as r:
        if r.headers.get("Mcp-Session-Id"):
            kopf["Mcp-Session-Id"] = r.headers["Mcp-Session-Id"]
        roh = r.read().decode("utf-8", "replace")
    if not nr:
        return None
    daten = [z[5:] for z in roh.splitlines() if z.startswith("data:")]
    return json.loads(daten[0] if daten else roh)


def deutsch(namen):
    """{alt: neu} nur für Namen, die sich ändern. Geht etwas schief, bleibt alles wie es ist."""
    if not namen:
        return {}
    try:
        kopf = {"Authorization": "Bearer " + _schluessel(), "Content-Type": "application/json",
                "Accept": "application/json, text/event-stream"}
        _rpc(kopf, "initialize", {"protocolVersion": "2025-03-26", "capabilities": {},
                                  "clientInfo": {"name": "werkstatt", "version": "1"}})
        _rpc(kopf, "notifications/initialized", {}, nr=0)
        frage = {str(i): n for i, n in enumerate(namen)}
        erg = _rpc(kopf, "tools/call", {"name": "google_uebersetzen", "arguments": {
            "text": json.dumps(frage, ensure_ascii=False), "nach": REGEL}}, 2)["result"]
        if erg.get("isError"):
            return {}
        text = " ".join(c.get("text", "") for c in erg["content"])
        if '"content"' in text[:40]:  # AnythingMCP verpackt die Antwort ein zweites Mal
            text = " ".join(c.get("text", "") for c in json.loads(text)["content"])
        neu = json.loads(text[text.index("{"):text.rindex("}") + 1])
        return {alt: str(neu[i]).strip() for i, alt in frage.items()
                if str(neu.get(i, "")).strip() not in ("", alt)}
    except Exception as e:
        print("Übersetzen:", e)
        return {}
