#!/usr/bin/env python3
"""Rebuild everything in data/ from official sources.

You only need this if boundaries change. Needs Python 3.9+, Node (for npx mapshaper)
and about 1 GB of free disk. Downloads are cached in .cache/, or in the folder
given as the first argument.

    python scripts/build_data.py [cache_folder]
"""
import collections, csv, io, json, re, shutil, subprocess, sys, urllib.error, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data"
CACHE = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / ".cache"
GEO = "https://www2.census.gov/geo"
REL = f"{GEO}/docs/maps-data/data/rel2020"
RDO = "https://www2.census.gov/programs-surveys/decennial/rdo/mapping-files"
MEMBERS = "https://unitedstates.github.io/congress-legislators/legislators-current.json"
SIMPLIFY_METERS = 250
MIN_SHARE = 0.001  # ignore ZIP/district overlaps under 0.1% of the ZIP's land

FIPS = dict(zip(
    "01 02 04 05 06 08 09 10 11 12 13 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 44 45 46 47 48 49 50 51 53 54 55 56 60 66 69 72 78".split(),
    "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY AS GU MP PR VI".split()))
# Census publishes no ZIP crosswalk for these; each has a single seat.
ISLANDS = {"AS": [96799], "GU": range(96910, 96933), "MP": range(96950, 96953), "VI": range(801, 852)}


def fetch(url, name=None):
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / (name or url.rsplit("/", 1)[1])
    if not path.exists():
        print("downloading", url)
        tmp = path.with_suffix(path.suffix + ".part")
        with urllib.request.urlopen(url) as r, open(tmp, "wb") as f:
            shutil.copyfileobj(r, f)
        tmp.replace(path)
    return path


def district_id(geoid):
    """Census GEOID to our id: '4834' -> 'TX-34'. At-large seats and delegates -> 'XX-0'."""
    geoid = geoid.zfill(4)
    if geoid[2:] == "ZZ":
        return None  # open water, not a district
    n = int(geoid[2:])
    return f"{FIPS[geoid[:2]]}-{0 if n == 98 else n}"


def rows(path):
    with open(path, encoding="utf-8-sig") as f:
        yield from csv.DictReader(f, delimiter="|")


def write(name, var, value):
    text = value if isinstance(value, str) else json.dumps(value, separators=(",", ":"), ensure_ascii=False)
    (OUT / name).write_text(f"window.{var}={text};\n", encoding="utf-8")
    print(f"wrote data/{name} ({len(text) / 1e6:.2f} MB)")


def mapshaper(*args):
    subprocess.run([shutil.which("npx"), "--yes", "mapshaper@0.6.102", *map(str, args)], check=True)


def ordered(overlaps):
    """{zip: {district: land}} to {zip: 'TX-34 TX-28'}, largest share first."""
    out = {}
    for z, parts in sorted(overlaps.items()):
        total = sum(parts.values())
        keep = [d for d, a in parts.most_common() if a >= total * MIN_SHARE]
        out[z] = " ".join(keep)
    return out


def zips_119():
    overlaps, land = collections.defaultdict(collections.Counter), {}
    for r in rows(fetch(f"{REL}/cd-sld/tab20_cd11920_zcta520_natl.txt", "z119.txt")):
        d = district_id(r["GEOID_CD119_20"])
        if not d:
            continue
        land[d] = int(r["AREALAND_CD119_20"])
        if r["GEOID_ZCTA5_20"]:
            overlaps[r["GEOID_ZCTA5_20"]][d] += int(r["AREALAND_PART"])
    for st, zs in ISLANDS.items():
        for z in zs:
            overlaps[f"{z:05d}"] = collections.Counter({f"{st}-0": 1})
    return ordered(overlaps), land


def block_zips():
    """Yield (block, zip, land). The source is 1 GB, so stream it and cache three columns."""
    slim = CACHE / "blkz.csv"
    if not slim.exists():
        url = f"{REL}/zcta520/tab20_zcta520_tabblock20_natl.txt"
        print("streaming", url, "(1 GB)")
        tmp = slim.with_suffix(".part")
        with urllib.request.urlopen(url) as r, open(tmp, "w") as f:
            for row in csv.DictReader(io.TextIOWrapper(r, "utf-8-sig"), delimiter="|"):
                if row["GEOID_ZCTA5_20"]:
                    f.write(f'{row["GEOID_TABBLOCK_20"]},{row["GEOID_ZCTA5_20"]},{row["AREALAND_PART"]}\n')
        tmp.replace(slim)
    with open(slim) as f:
        for line in f:
            yield line.rstrip("\n").split(",")


def zips_120():
    archive = zipfile.ZipFile(fetch(f"{RDO}/2027/120-congressional-district-befs/cd120.zip"))
    member = next(n for n in archive.namelist() if n.endswith("NationalCD120.txt"))
    block = {}
    with archive.open(member) as f:
        for r in csv.reader(io.TextIOWrapper(f, "utf-8-sig")):
            if r and r[0].isdigit():
                block[r[0]] = r[1] if len(r) == 2 else r[1] + r[5]
    overlaps = collections.defaultdict(collections.Counter)
    for b, z, land in block_zips():
        d = block.get(b) and district_id(block[b])
        if d:
            overlaps[z][d] += int(land or 0)
    return ordered(overlaps)


def tiger_120():
    """Unzip the 120th Congress shapefiles; return {district: land}."""
    index = fetch(f"{GEO}/tiger/TIGER2026/CD/", "tiger_index.html").read_text()
    names = sorted(set(re.findall(r"tl_2026_\d\d_cd120\.zip", index)))
    folder = CACHE / "tl"
    with ThreadPoolExecutor(6) as pool:
        for p in pool.map(lambda n: fetch(f"{GEO}/tiger/TIGER2026/CD/{n}"), names):
            zipfile.ZipFile(p).extractall(folder)
    table = CACHE / "tl.csv"
    mapshaper("-i", *[folder / n.replace(".zip", ".shp") for n in names], "combine-files",
              "-merge-layers", "force", "-filter-fields", "GEOID,ALAND", "-o", table, "format=csv", "force")
    with open(table) as f:
        return {d: int(r["ALAND"]) for r in csv.DictReader(f) if (d := district_id(r["GEOID"]))}


ID_JS = "id=ST[STATEFP]+'-'+(+CDFP==98?0:+CDFP)"


def geometry(changed):
    folder = CACHE / "cb"
    zipfile.ZipFile(fetch(f"{GEO}/tiger/GENZ2025/shp/cb_2025_us_cd119_500k.zip")).extractall(folder)
    base = folder / "cb_2025_us_cd119_500k.shp"
    define = f"ST={json.dumps(FIPS)}"
    finish = ["-simplify", f"interval={SIMPLIFY_METERS}", "keep-shapes", "-clean", "-filter-fields", "id",
              "-rename-layers", "districts"]
    mapshaper("-i", base, "-define", define, "-filter", "CD119FP!='ZZ'",
              "-each", ID_JS.replace("CDFP", "CD119FP"), *finish, "-o", CACHE / "d119.json", "format=topojson", "force")
    # New lines for redrawn states only, clipped to the shoreline of the base map.
    codes = [f for f, s in FIPS.items() if s in changed]
    land = CACHE / "land.shp"
    mapshaper("-i", base, "-filter", f"{json.dumps(codes)}.includes(STATEFP)", "-dissolve", "-o", land, "force")
    mapshaper("-i", *[CACHE / "tl" / f"tl_2026_{c}_cd120.shp" for c in codes], "combine-files",
              "-merge-layers", "force", "-define", define, "-filter", "CD120FP!='ZZ'", "-clip", land,
              "-each", ID_JS.replace("CDFP", "CD120FP"), *finish, "-o", CACHE / "d120.json", "format=topojson", "force")
    write("districts-119.js", "DISTRICTS_119", (CACHE / "d119.json").read_text().strip())
    write("districts-120.js", "DISTRICTS_120", (CACHE / "d120.json").read_text().strip())


def contact_pages(members):
    """House members rarely list a contact form in the dataset, so probe the usual address."""
    def probe(m):
        t = m["terms"][-1]
        if t.get("contact_form") or not t.get("url"):
            return None
        url = t["url"].rstrip("/") + "/contact"
        for _ in range(2):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (find-your-reps data build)"})
                with urllib.request.urlopen(req, timeout=20) as r:
                    return (m["id"]["bioguide"], url) if r.status == 200 else None
            except urllib.error.HTTPError:
                return None
            except OSError:
                continue
        return None
    with ThreadPoolExecutor(8) as pool:
        return dict(x for x in pool.map(probe, members) if x)


def members():
    raw = json.loads(fetch(MEMBERS).read_text(encoding="utf-8"))
    pages = contact_pages(raw)
    keep = "type start end state district party url phone contact_form".split()
    slim = [{"id": {"bioguide": m["id"]["bioguide"]},
             "name": {k: m["name"][k] for k in ("official_full", "first", "last") if k in m["name"]},
             "terms": [{k: m["terms"][-1][k] for k in keep if k in m["terms"][-1]}]} for m in raw]
    print(f"{len(slim)} members, {len(pages)} contact pages found by probing")
    write("members.js", "MEMBERS", {"members": slim, "contactPages": pages})


def main():
    OUT.mkdir(exist_ok=True)
    now, land_now = zips_119()
    new, land_new = zips_120(), tiger_120()
    # A state was redrawn if any district's land area moved by more than 0.5%.
    changed = sorted({d[:2] for d in land_new
                      if d in land_now and abs(land_new[d] / land_now[d] - 1) > 0.005})
    print("redrawn states:", *changed)
    # Outside redrawn states the 119th crosswalk still holds, so store differences only.
    diff = {z: ds for z, ds in new.items() if ds[:2] in changed and ds != now.get(z)}
    write("zips.js", "ZIPS", {"119": now, "120": diff, "redrawn": changed})
    geometry(changed)
    members()


if __name__ == "__main__":
    main()
