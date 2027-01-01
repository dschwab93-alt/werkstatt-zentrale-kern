"""Sprachassistent: aus einem Satz wird „welche Spulen in welche Box“ (Anthropic Messages API)."""
import json
import re
import urllib.error
import urllib.request

MODELL = "claude-haiku-5-5"


def verstehen(schluessel, spoolman, text):
    with urllib.request.urlopen(spoolman.rstrip("/") + "/api/v1/spool", timeout=10) as r:
        spulen = json.loads(r.read())
    liste = "\n".join(
        f"{s['id']}: {s['filament'].get('vendor', {}).get('name', '')} {s['filament'].get('material', '')} {s['filament'].get('name', '')}"
        for s in sorted(spulen, key=lambda s: s["id"]))
    auftrag = ("Du ordnest Filamentspulen einer Box zu. Antworte nur mit JSON: "
               '{"box": "<Nummer oder Name>", "spulen": [<Nummern>], "frage": "<nur wenn etwas unklar ist, sonst leer>"}. '
               "Nimm ausschließlich Nummern aus der Liste. Der Satz ist diktiert, lies Hörfehler sinngemäß.\nSpulen:\n" + liste)
    daten = {"model": MODELL, "max_tokens": 1000, "system": auftrag, "messages": [{"role": "user", "content": text[:1000]}]}
    req = urllib.request.Request("https://api.anthropic.com/v1/messages", data=json.dumps(daten).encode(), headers={
        "x-api-key": schluessel, "anthropic-version": "2023-06-01", "content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            antwort = json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise ValueError(f"Claude antwortet mit Fehler {e.code}: {e.read().decode(errors='replace')[:200]}")
    roh = "".join(b.get("text", "") for b in antwort.get("content", []) if b.get("type") == "text")
    treffer = re.search(r"\{.*\}", roh, re.S)
    if not treffer:
        raise ValueError("Keine verwertbare Antwort: " + roh[:200])
    d = json.loads(treffer[0])
    gibt = {s["id"] for s in spulen}
    return {"box": str(d.get("box") or ""), "spulen": [i for i in d.get("spulen", []) if i in gibt], "frage": d.get("frage") or ""}
