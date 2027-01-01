"""Netzzugriffe für vorhaben.py: AnythingMCP, Printables-Suche, Vorschaubilder."""
import html
import ipaddress
import json
import re
import socket
import urllib.parse
import urllib.request
import winreg

MCP = ""  # web_search, ask_freellmapi
AGENT = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Werkstatt-Zentrale"}


def _schluessel():
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as k:
        return winreg.QueryValueEx(k, "AMCP_API_KEY")[0]


class Mcp:
    def __init__(self):
        self.nr, self.sitzung = 0, None
        self.ruf("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                                "clientInfo": {"name": "werkstatt-zentrale", "version": "1"}})

    def ruf(self, methode, params):
        self.nr += 1
        kopf = {"X-API-Key": _schluessel(), "Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
        if self.sitzung:
            kopf["Mcp-Session-Id"] = self.sitzung
        daten = json.dumps({"jsonrpc": "2.0", "id": self.nr, "method": methode, "params": params}).encode()
        with urllib.request.urlopen(urllib.request.Request(MCP, data=daten, headers=kopf), timeout=90) as r:
            self.sitzung = r.headers.get("Mcp-Session-Id") or self.sitzung
            text = r.read().decode("utf-8", "replace")
        if text.lstrip().startswith(("event", "data")):
            text = [z[5:] for z in text.splitlines() if z.startswith("data:")][-1]
        antwort = json.loads(text)
        if "error" in antwort:
            raise ValueError(f"Suche: {antwort['error'].get('message', 'Fehler')}"[:200])
        return antwort["result"]

    def werkzeug(self, name, argumente):
        """Ergebnis als Objekt; die Brücke verschachtelt den JSON-Text teils doppelt."""
        wert = self.ruf("tools/call", {"name": name, "arguments": argumente})
        while isinstance(wert, dict) and isinstance(wert.get("content"), list):
            text = "".join(c.get("text", "") for c in wert["content"])
            try:
                wert = json.loads(text)
            except ValueError:
                raise ValueError(f"Suche: {text[:200]}")
        return wert


def websuche(mcp, frage, anzahl=8):
    return mcp.werkzeug("web_search", {"query": frage, "max_results": anzahl}).get("results", [])


def englisch(mcp, name):
    """Kurzer englischer Suchbegriff für die Modellsuche; ohne Antwort bleibt der Name."""
    try:
        a = mcp.werkzeug("ask_freellmapi", {"prompt": "Translate to a short generic English 3D-print model search term (product type and features only, "
                                            f"no brand, no colour, no size). Answer with the term only: {name}", "max_tokens": 200, "timeout_ms": 20000})
        wort = str(a.get("answer", "")).strip().strip('"').splitlines()[0]
        return wort[:60] if wort else name
    except (ValueError, OSError, IndexError):
        return name


def printables(frage, anzahl=9):
    q = ("query($q:String!,$n:Int){searchPrints2(query:$q,printType:print,limit:$n)"
         "{items{id name slug image{filePath} license{name} user{publicUsername}}}}")
    daten = json.dumps({"query": q, "variables": {"q": frage, "n": anzahl}}).encode()
    kopf = {"Content-Type": "application/json", "User-Agent": "Werkstatt-Zentrale"}
    with urllib.request.urlopen(urllib.request.Request("https://api.printables.com/graphql/", data=daten, headers=kopf), timeout=20) as r:
        antwort = json.loads(r.read())
    treffer = []
    for i in antwort["data"]["searchPrints2"]["items"]:
        bild = (i.get("image") or {}).get("filePath")
        treffer.append({"titel": i["name"], "url": f"https://www.printables.com/model/{i['id']}-{i['slug']}",
                        "quelle": "Printables", "ersteller": (i.get("user") or {}).get("publicUsername", ""),
                        "lizenz": (i.get("license") or {}).get("name", ""),
                        "bild": f"https://media.printables.com/{bild}" if bild else ""})
    return treffer


def oeffentlich(url):
    """Nur http(s) ins Internet – Suchtreffer dürfen nicht ins Heimnetz zeigen."""
    t = urllib.parse.urlsplit(url)
    if t.scheme not in ("http", "https") or not t.hostname:
        return False
    try:
        return all(ipaddress.ip_address(a[4][0]).is_global for a in socket.getaddrinfo(t.hostname, None))
    except (OSError, ValueError):
        return False


class _Geprueft(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not oeffentlich(newurl):
            return None
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def holen(url, grenze, zeit=8):
    if not oeffentlich(url):
        raise ValueError("Adresse nicht erlaubt")
    with urllib.request.build_opener(_Geprueft).open(urllib.request.Request(url, headers=AGENT), timeout=zeit) as r:
        daten = r.read(grenze + 1)
    return daten


def vorschaubild(url):
    try:
        seite = holen(url, 300_000, 6).decode("utf-8", "replace")
    except (OSError, ValueError):
        return ""
    for muster in (r'<meta[^>]+(?:property|name)=["\'](?:og:image|twitter:image)["\'][^>]+content=["\']([^"\']+)',
                   r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name)=["\']og:image["\']'):
        m = re.search(muster, seite, re.I)
        if m:
            bild = urllib.parse.urljoin(url, html.unescape(m[1]))
            return bild if bild.startswith(("http://", "https://")) else ""
    return ""


def angaben(url):
    """Bild (und bei Printables die Lizenz) zu einem gespeicherten Treffer."""
    m = re.search(r"printables\.com/(?:[a-z]{2}/)?model/(\d+)", url)
    if not m:
        return {"bild": vorschaubild(url)}
    q = "query($i:ID!){print(id:$i){image{filePath} license{name}}}"
    daten = json.dumps({"query": q, "variables": {"i": m[1]}}).encode()
    kopf = {"Content-Type": "application/json", "User-Agent": "Werkstatt-Zentrale"}
    try:
        with urllib.request.urlopen(urllib.request.Request("https://api.printables.com/graphql/", data=daten, headers=kopf), timeout=15) as r:
            p = json.loads(r.read())["data"]["print"]
        return {"bild": f"https://media.printables.com/{p['image']['filePath']}", "lizenz": p["license"]["name"]}
    except (OSError, ValueError, KeyError, TypeError):
        return {"bild": ""}
