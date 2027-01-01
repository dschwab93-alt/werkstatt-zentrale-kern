"""Einfache STL-Bearbeitung: skalieren, drehen, spiegeln, aufs Bett legen, in Einzelteile trennen.

Das Original bleibt immer unverändert; Ergebnisse kommen als neue Dateien daneben."""
import math
import re
import struct

import dateien


def lesen(daten):
    """Dreiecke als Liste von drei Punkten (binäre oder Text-STL)."""
    n = struct.unpack_from("<I", daten, 80)[0] if len(daten) > 84 else 0
    if 84 + 50 * n == len(daten):
        return [tuple(struct.unpack_from("<3f", daten, 96 + 50 * i + 12 * k) for k in range(3)) for i in range(n)]
    p = [tuple(map(float, m)) for m in re.findall(rb"vertex\s+(\S+)\s+(\S+)\s+(\S+)", daten)]
    return [tuple(p[i:i + 3]) for i in range(0, len(p) - 2, 3)]


def schreiben(dreiecke):
    teile = [b"Werkstatt-Zentrale".ljust(80, b"\0"), struct.pack("<I", len(dreiecke))]
    for a, b, c in dreiecke:
        u, v = [b[i] - a[i] for i in range(3)], [c[i] - a[i] for i in range(3)]
        n = (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
        laenge = math.hypot(*n) or 1
        teile.append(struct.pack("<12fH", *(x / laenge for x in n), *a, *b, *c, 0))
    return b"".join(teile)


def masse(dreiecke):
    punkte = [p for d in dreiecke for p in d]
    return [round(max(p[i] for p in punkte) - min(p[i] for p in punkte), 2) for i in range(3)]


def aufs_bett(dreiecke):
    """Tiefster Punkt auf Z = 0, X/Y mittig um den Nullpunkt."""
    punkte = [p for d in dreiecke for p in d]
    lo = [min(p[i] for p in punkte) for i in range(3)]
    hi = [max(p[i] for p in punkte) for i in range(3)]
    weg = ((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2])
    return [tuple(tuple(p[i] - weg[i] for i in range(3)) for p in d) for d in dreiecke]


def formen(dreiecke, prozent=100.0, dreh=(0, 0, 0), spiegeln=""):
    if not 1 <= prozent <= 2000:
        raise ValueError("Größe zwischen 1 und 2000 %")
    f = prozent / 100

    def punkt(p):
        x = [p[0] * f, p[1] * f, p[2] * f]
        for achse, grad in enumerate(dreh):
            if grad:
                c, s = math.cos(math.radians(grad)), math.sin(math.radians(grad))
                i, j = (achse + 1) % 3, (achse + 2) % 3
                x[i], x[j] = x[i] * c - x[j] * s, x[i] * s + x[j] * c
        if spiegeln:
            x["xyz".index(spiegeln)] *= -1
        return tuple(x)

    neu = [tuple(punkt(p) for p in d) for d in dreiecke]
    # Spiegeln dreht die Flächen nach innen: Reihenfolge der Ecken tauschen.
    return [(a, c, b) for a, b, c in neu] if spiegeln else neu


def trennen(dreiecke):
    """Zusammenhängende Körper (gemeinsame Ecken) einzeln."""
    eltern = {}

    def wurzel(x):
        while eltern.setdefault(x, x) != x:
            eltern[x] = eltern[eltern[x]]
            x = eltern[x]
        return x

    ecken = [[tuple(round(v, 4) for v in p) for p in d] for d in dreiecke]
    for a, b, c in ecken:
        eltern[wurzel(b)] = wurzel(a)
        eltern[wurzel(c)] = wurzel(a)
    teile = {}
    for d, e in zip(dreiecke, ecken):
        teile.setdefault(wurzel(e[0]), []).append(d)
    return sorted(teile.values(), key=len, reverse=True)


def reparieren(dreiecke):
    """Ecken zusammenführen, entartete und doppelte Flächen entfernen, Löcher schließen."""
    nummer, punkte, flaechen, gesehen = {}, [], [], set()
    for d in dreiecke:
        f = []
        for p in d:
            k = tuple(round(v, 4) for v in p)
            if k not in nummer:
                nummer[k] = len(punkte)
                punkte.append(p)
            f.append(nummer[k])
        if len(set(f)) == 3 and frozenset(f) not in gesehen:
            gesehen.add(frozenset(f))
            flaechen.append(f)
    kanten = {(f[i], f[(i + 1) % 3]) for f in flaechen for i in range(3)}
    offen = {b: a for a, b in kanten if (b, a) not in kanten}  # Randkante rückwärts laufen
    while offen:
        start, weiter = offen.popitem()
        ring = [start, weiter]
        while ring[-1] in offen:
            ring.append(offen.pop(ring[-1]))
        if ring[-1] == ring[0] and len(ring) > 3:
            flaechen += [[ring[0], ring[i], ring[i + 1]] for i in range(1, len(ring) - 2)]
    return [tuple(punkte[i] for i in f) for f in flaechen]


def _koerper(dreiecke):
    """Geschlossener Körper für Schnitte; None, wenn das Netz dafür zu kaputt ist."""
    import manifold3d
    import numpy

    ecken = numpy.array(reparieren(dreiecke), dtype=numpy.float32).reshape(-1, 3)
    punkte, nummer = numpy.unique(ecken.round(4), axis=0, return_inverse=True)
    koerper = manifold3d.Manifold(manifold3d.Mesh(punkte.astype(numpy.float32), nummer.reshape(-1, 3).astype(numpy.uint32)))
    return koerper if koerper.status() == manifold3d.Error.NoError and not koerper.is_empty() else None


def _dreiecke(koerper):
    netz = koerper.to_mesh()
    punkte = [tuple(float(x) for x in p[:3]) for p in netz.vert_properties]
    return [tuple(punkte[i] for i in f) for f in netz.tri_verts]


def schneiden(dreiecke, achse="z", stelle=50.0):
    """An einer Ebene in zwei geschlossene Hälften; stelle in % der Ausdehnung."""
    if achse not in ("x", "y", "z") or not 0 < stelle < 100:
        raise ValueError("Achse x/y/z und Stelle zwischen 0 und 100 %")
    koerper = _koerper(dreiecke)
    if koerper is None:
        raise ValueError("Das Netz ist nicht dicht – erst „Netz reparieren“, sonst in OrcaSlicer schneiden")
    i = "xyz".index(achse)
    werte = [p[i] for d in dreiecke for p in d]
    ab = min(werte) + (max(werte) - min(werte)) * stelle / 100
    haelften = koerper.split_by_plane([1.0 if k == i else 0.0 for k in range(3)], ab)
    return [_dreiecke(h) for h in haelften if not h.is_empty()]


def _neuer_name(quelle, zusatz):
    ziel, i = quelle.with_name(f"{quelle.stem} {zusatz}.stl"), 2
    while ziel.exists():
        ziel, i = quelle.with_name(f"{quelle.stem} {zusatz} {i}.stl"), i + 1
    return ziel


def bearbeiten(rel, prozent=100, dreh=(0, 0, 0), spiegeln="", teilen=False, schnitt="", stelle=50, repariert=False):
    """rel: Kategorie/Produkt/Datei. Liefert die neu angelegten Dateinamen und die Maße."""
    quelle = dateien._pfad(rel)
    dreiecke = lesen(dateien.netz(quelle))
    if not dreiecke:
        raise ValueError("Kein Netz in der Datei")
    dreiecke = formen(dreiecke, float(prozent), dreh, spiegeln)
    if repariert:
        dreiecke = reparieren(dreiecke)
    if schnitt:
        ergebnisse = [(f"Hälfte {i}", aufs_bett(t)) for i, t in enumerate(schneiden(dreiecke, schnitt, float(stelle)), 1)]
    elif teilen:
        teile = trennen(dreiecke)
        if len(teile) == 1:
            raise ValueError("Das Modell ist ein einziger Körper, da gibt es nichts zu trennen")
        if len(teile) > 40:
            raise ValueError(f"{len(teile)} Einzelkörper – vermutlich ist das Netz offen, nicht getrennt")
        ergebnisse = [(f"Teil {i}", aufs_bett(t)) for i, t in enumerate(teile, 1)]
    else:
        ergebnisse = [("repariert" if repariert else "bearbeitet", aufs_bett(dreiecke))]
    neu = []
    for zusatz, netz in ergebnisse:
        ziel = _neuer_name(quelle, zusatz)
        ziel.write_bytes(schreiben(netz))
        neu.append(ziel.name)
    return {"neu": neu, "masse": masse(ergebnisse[0][1])}


if __name__ == "__main__":  # Selbsttest
    w = [((0, 0, 0), (10, 0, 0), (0, 10, 0)), ((50, 0, 0), (60, 0, 0), (50, 10, 0))]
    assert lesen(schreiben(w))[1][1] == (60, 0, 0)
    assert len(trennen(w)) == 2
    assert masse(formen(w, 200)) == [120, 20, 0]
    assert masse(formen(w, 100, (0, 0, 90))) == [10, 60, 0]
    assert min(p[2] for d in aufs_bett(formen(w, 100, (90, 0, 0))) for p in d) == 0
    q = [(0, 0, 0), (10, 0, 0), (10, 10, 0), (0, 10, 0), (0, 0, 10), (10, 0, 10), (10, 10, 10), (0, 10, 10)]
    f = [(0, 2, 1), (0, 3, 2), (4, 5, 6), (4, 6, 7), (0, 1, 5), (0, 5, 4), (1, 2, 6), (1, 6, 5), (2, 3, 7), (2, 7, 6), (3, 0, 4), (3, 4, 7)]
    wuerfel = [tuple(q[i] for i in t) for t in f]
    assert [masse(h)[2] for h in schneiden(wuerfel, "z", 30)] == [7, 3]
    loch = wuerfel[:-1]
    assert len(reparieren(loch)) == 12 and len(schneiden(loch, "x", 50)) == 2
    print("ok")
