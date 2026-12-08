import json, csv, sys, unicodedata, re, math
dl, out = sys.argv[1], sys.argv[2]
meta = {str(e["id"]): e["sigla"] for e in json.load(open(f"{dl}/ufs_meta.json"))}
def norm(s):
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    s = re.sub(r"['`´]", "", s).upper()
    return re.sub(r"\s+", " ", s).strip()
# municípios
mun = []
for r in csv.DictReader(open(f"{dl}/municipios.csv", encoding="utf-8")):
    mun.append([int(r["codigo_ibge"]), r["nome"], meta[r["codigo_uf"]], round(float(r["latitude"]), 3), round(float(r["longitude"]), 3)])
json.dump(mun, open(f"{out}/municipios.json", "w"), ensure_ascii=False, separators=(",", ":"))
# UFs: polígonos
def polys(geom):
    if geom["type"] == "Polygon": return [geom["coordinates"]]
    return geom["coordinates"]
ufs = {}
for f in json.load(open(f"{dl}/ufs.json"))["features"]:
    uf = meta[str(f["properties"]["codarea"])]
    ufs[uf] = polys(f["geometry"])
def dentro(x, y, ring):
    c = False; n = len(ring); j = n - 1
    for i in range(n):
        xi, yi = ring[i]; xj, yj = ring[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi: c = not c
        j = i
    return c
def em_poly(x, y, p):
    if not dentro(x, y, p[0]): return False
    return not any(dentro(x, y, h) for h in p[1:])
caixas = {}
for uf, ps in ufs.items():
    xs = [pt[0] for p in ps for pt in p[0]]; ys = [pt[1] for p in ps for pt in p[0]]
    caixas[uf] = (min(xs), min(ys), max(xs), max(ys))
ordem = sorted(ufs)
# grade de pontos: espaçamento igual na TELA (equiretangular com cos(-15°))
passo_lat = float(sys.argv[3]) if len(sys.argv) > 3 else 0.42
k = math.cos(math.radians(15))
passo_lon = passo_lat / k
pts = []
lat = 5.4
while lat > -34.0:
    lon = -74.2
    linha = round((5.4 - lat) / passo_lat)
    off = (passo_lon / 2) if linha % 2 else 0.0   # grade em quincôncio
    lon += off
    while lon < -32.3:
        for i, uf in enumerate(ordem):
            a = caixas[uf]
            if a[0] <= lon <= a[2] and a[1] <= lat <= a[3] and any(em_poly(lon, lat, p) for p in ufs[uf]):
                pts.append([round(lon, 2), round(lat, 2), i]); break
        lon += passo_lon
    lat -= passo_lat
# contornos simplificados (para traço fino)
def simplifica(ring, tol=0.02):
    outr = [ring[0]]
    for p in ring[1:]:
        if abs(p[0]-outr[-1][0]) + abs(p[1]-outr[-1][1]) >= tol: outr.append(p)
    return [[round(x, 2), round(y, 2)] for x, y in outr]
contornos = {uf: [simplifica(p[0]) for p in ufs[uf] if len(p[0]) > 8] for uf in ordem}
json.dump({"ufs": ordem, "pontos": pts, "contornos": contornos}, open(f"{out}/brasil.json", "w"), separators=(",", ":"))
print("pontos", len(pts), "municipios", len(mun))
