# Gera os arquivos estáticos do Mapa ao vivo (apps/admin/public/mapa/).
#
#   municipios.json    [ibge, nome, UF, lat, lon] — onde a gota cai
#   brasil-malha.json  { pais: [anéis], ufs: {UF: [anéis]}, mun: {codigo: [anéis]} }
#                      cada anel = lista PLANA de inteiros (lon, lat em milésimos
#                      de grau), o 1º par absoluto e os seguintes como DIFERENÇA
#                      do anterior — o arquivo fica ~3× menor.
#
# Fontes (públicas, sem chave), baixadas para uma pasta <dl>:
#   municipios.csv  https://raw.githubusercontent.com/kelvins/municipios-brasileiros/main/csv/municipios.csv
#   ufs_meta.json   https://servicodados.ibge.gov.br/api/v1/localidades/estados
#   pais.json       …/api/v3/malhas/paises/BR?formato=application/vnd.geo+json&qualidade=intermediaria
#   ufs.json        o mesmo, com &intrarregiao=UF
#   mun.json        …/api/v3/malhas/paises/BR?formato=application/vnd.geo+json&qualidade=minima&intrarregiao=municipio
#
# Uso: python3 docs/mapa-ao-vivo/gerar.py <dl> apps/admin/public/mapa
import json, csv, sys, unicodedata, re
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

# ── a malha ──

def dp(pts, tol):
    if len(pts) < 4: return pts
    keep = [False] * len(pts); keep[0] = keep[-1] = True
    pilha = [(0, len(pts) - 1)]
    while pilha:
        a, b = pilha.pop()
        ax, ay = pts[a]; bx, by = pts[b]
        dx, dy = bx - ax, by - ay; L = (dx * dx + dy * dy) ** 0.5 or 1e-12
        mx, mi = -1.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            d = abs(dy * px - dx * py + bx * ay - by * ax) / L
            if d > mx: mx, mi = d, i
        if mx > tol:
            keep[mi] = True; pilha += [(a, mi), (mi, b)]
    return [p for p, k in zip(pts, keep) if k]

def anel(r, tol):
    # anel FECHADO (1º = último): o DP com as pontas iguais não acha reta e
    # apagaria tudo — simplifica as duas metades separadas.
    if len(r) > 3 and r[0] == r[-1]: r = r[:-1]
    m = len(r) // 2
    s = dp(r[:m + 1], tol)[:-1] + dp(r[m:] + [r[0]], tol)[:-1]
    if len(s) < 3: return None
    q = [(round(x * 1000), round(y * 1000)) for x, y in s]
    flat, px, py = [], 0, 0
    for i, (x, y) in enumerate(q):
        if i and x == px and y == py: continue
        flat += [x - px, y - py] if i else [x, y]
        px, py = x, y
    return flat if len(flat) >= 6 else None

def polys(g):
    return [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]

def aneis(g, tol, buracos=False):
    res = []
    for p in polys(g):
        for j, r in enumerate(p):
            if j and not buracos: continue
            a = anel(r, tol)
            if a: res.append(a)
    return res

pais = []
for f in json.load(open(f"{dl}/pais.json"))["features"]:
    pais += aneis(f["geometry"], 0.006)
ufs = {}
for f in json.load(open(f"{dl}/ufs.json"))["features"]:
    ufs[meta[str(f["properties"]["codarea"])]] = aneis(f["geometry"], 0.006)
mun = {}
for f in json.load(open(f"{dl}/mun.json"))["features"]:
    a = aneis(f["geometry"], 0.012)
    if a: mun[f["properties"]["codarea"]] = a
json.dump({"pais": pais, "ufs": ufs, "mun": mun}, open(f"{out}/brasil-malha.json", "w"), separators=(",", ":"))
print("municipios", len(mun), "pontos", sum(len(a) // 2 for v in mun.values() for a in v))
