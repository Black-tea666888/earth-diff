"""Download the official debris-flow potential streams (農業部農村發展及水土保持署, data.gov.tw)
and write a compact WGS84 GeoJSON for the map: data/debris-streams.geojson.

Usage: python tools/debris.py [dataset_id]   (default 172537 = 114年度 1745 條)
"""
import io, json, sys, zipfile, urllib.request
import shapefile
from pyproj import Transformer
from shapely.geometry import shape, mapping

DATASET = sys.argv[1] if len(sys.argv) > 1 else "172537"
UA = {"User-Agent": "earth-diff (github.com/Black-tea666888/earth-diff)"}

def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
        return r.read()

meta = json.loads(get(f"https://data.gov.tw/api/v2/rest/dataset/{DATASET}"))
res = meta.get("result", meta)
dists = res.get("distribution", [])
urls = [d.get("resourceDownloadUrl") for d in dists if d.get("resourceDownloadUrl")]
print("title:", res.get("title"))
print("resources:", urls)
blob = None
for u in urls:
    try:
        b = get(u)
        if b[:2] == b"PK":
            blob = b; print("using", u); break
        print("not a zip:", u, b[:80])
    except Exception as e:
        print("failed", u, e)
if blob is None:
    sys.exit("no zip found")

z = zipfile.ZipFile(io.BytesIO(blob))
names = z.namelist(); print(names)
base = next(n[:-4] for n in names if n.lower().endswith(".shp"))
def part(ext):
    return io.BytesIO(z.read(next(n for n in names if n.lower() == (base + ext).lower())))
enc = "utf-8"
cpg = [n for n in names if n.lower() == (base + ".cpg").lower()]
if cpg:
    c = z.read(cpg[0]).decode("ascii", "ignore").strip().lower()
    enc = "cp950" if c in ("950", "big5", "cp950") else (c or "utf-8")
prj = ""
prjn = [n for n in names if n.lower() == (base + ".prj").lower()]
if prjn: prj = z.read(prjn[0]).decode("ascii", "ignore")
print("encoding", enc, "| prj", prj[:120])

def read(encoding):
    r = shapefile.Reader(shp=part(".shp"), dbf=part(".dbf"), shx=part(".shx"), encoding=encoding)
    return r, [f[0] for f in r.fields[1:]], list(r.iterShapeRecords())
try:
    r, fields, recs = read(enc)
except UnicodeDecodeError:
    r, fields, recs = read("cp950")
print("fields", fields, "count", len(recs))

# Projection: TWD97 TM2 121 (EPSG:3826) unless coordinates already look like degrees.
bbox = r.bbox
deg = -180 <= bbox[0] <= 180 and -90 <= bbox[1] <= 90
tr = None if deg else Transformer.from_crs("EPSG:3826" if "TWD_1997" in prj or "TWD97" in prj or not prj else prj, "EPSG:4326", always_xy=True)

def pick(rec, *keys):
    d = rec.as_dict()
    low = {k.lower(): v for k, v in d.items()}
    for k in keys:
        v = low.get(k.lower())
        if v not in (None, ""):
            return str(v).strip()
    return ""

feats = []
for sr in recs:
    g = sr.shape.__geo_interface__
    if tr:
        def conv(coords):
            if isinstance(coords[0], (int, float)):
                x, y = tr.transform(coords[0], coords[1]); return (x, y)
            return [conv(c) for c in coords]
        g = {"type": g["type"], "coordinates": conv(g["coordinates"])}
    geom = shape(g).simplify(0.00015, preserve_topology=False)
    if geom.is_empty:
        continue
    def rnd(c):
        if isinstance(c[0], (int, float)): return [round(c[0], 5), round(c[1], 5)]
        return [rnd(x) for x in c]
    m = mapping(geom)
    rec = sr.record
    feats.append({"type": "Feature", "geometry": {"type": m["type"], "coordinates": rnd(m["coordinates"])},
        "properties": {
            "id": pick(rec, "Debrisno", "DEBRISNO"),
            "n": pick(rec, "Name"),
            "k": pick(rec, "County01").replace("台", "臺"),
            "t": pick(rec, "Town01"),
            "v": pick(rec, "Vill01"),
            "r": pick(rec, "Risk", "Potential"),
            "h": pick(rec, "TRes_Class", "DW_number"),
            "m": pick(rec, "Mark"),
            "rd": pick(rec, "Roadname"),
        }})
out = {"type": "FeatureCollection", "source": f"農業部農村發展及水土保持署，土石流潛勢溪流圖（data.gov.tw 資料集 {DATASET}）",
       "title": res.get("title", ""), "features": feats}
json.dump(out, open("data/debris-streams.geojson", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("wrote", len(feats), "features")
