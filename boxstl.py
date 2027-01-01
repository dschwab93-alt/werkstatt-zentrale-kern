"""Offene Box nach Maß als STL – gleiche Bauweise wie „Box nach Maß“ in Werkstatt 5S (nur Außenflächen, wasserdicht)."""


def _kanten(laenge, faecher, wand):
    innen = (laenge - wand * (faecher + 1)) / faecher
    k, p = [0.0], 0.0
    for _ in range(faecher):
        p += wand
        k.append(p)
        p += innen
        k.append(p)
    k.append(float(laenge))
    return k, innen


def stl(breite, tiefe, hoehe, wand=1.2, boden=1.0, quer=1, laengs=1):
    xs, ix = _kanten(breite, quer, wand)
    ys, iy = _kanten(tiefe, laengs, wand)
    if not (wand > 0 and boden > 0 and hoehe > boden and ix > 1 and iy > 1):
        raise ValueError("Maße passen nicht (Wände größer als die Box?)")
    zs, nx, ny = [0.0, boden, hoehe], len(xs) - 1, len(ys) - 1

    def voll(i, j, k):
        return 0 <= i < nx and 0 <= j < ny and 0 <= k < 2 and (k == 0 or i % 2 == 0 or j % 2 == 0)

    aus = ["solid box"]

    def flaeche(a, b, c, d):
        for dreieck in ((a, b, c), (a, c, d)):
            aus.extend(["facet normal 0 0 0", "outer loop", *("vertex %.4f %.4f %.4f" % p for p in dreieck), "endloop", "endfacet"])

    for i in range(nx):
        for j in range(ny):
            for k in range(2):
                if not voll(i, j, k):
                    continue
                x0, x1, y0, y1, z0, z1 = xs[i], xs[i + 1], ys[j], ys[j + 1], zs[k], zs[k + 1]
                if not voll(i - 1, j, k):
                    flaeche((x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0))
                if not voll(i + 1, j, k):
                    flaeche((x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1))
                if not voll(i, j - 1, k):
                    flaeche((x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1))
                if not voll(i, j + 1, k):
                    flaeche((x0, y1, z0), (x0, y1, z1), (x1, y1, z1), (x1, y1, z0))
                if not voll(i, j, k - 1):
                    flaeche((x0, y0, z0), (x0, y1, z0), (x1, y1, z0), (x1, y0, z0))
                if not voll(i, j, k + 1):
                    flaeche((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1))
    aus.append("endsolid box")
    return "\n".join(aus).encode("ascii")
