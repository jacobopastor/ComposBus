"""Build the local Santiago search index from the DGC INSPIRE AD 15079 ZIP.
Usage: python scripts/build-addresses.py path/to/A.ES.SDGC.AD.15079.zip (requires pyproj).
Source and licence: https://www.catastro.hacienda.gob.es/webinspire/index.html
"""
from collections import defaultdict
from pathlib import Path
import json
import re
import sys
import xml.etree.ElementTree as ET
import zipfile

from pyproj import Transformer

with zipfile.ZipFile(sys.argv[1]) as archive:
    root = ET.fromstring(archive.read("A.ES.SDGC.AD.15079.gml"))
transform = Transformer.from_crs(25829, 4326, always_xy=True)
types = {"RU":"Rúa", "AV":"Avenida", "PZ":"Praza", "LG":"Lugar", "CL":"Calle",
         "TR":"Travesía", "CR":"Estrada", "CM":"Camiño", "PS":"Paseo"}
streets = {}
for street in root.iterfind(".//{*}ThoroughfareName"):
    raw = street.findtext(".//{*}text").strip()
    kind, _, name = raw.partition(" ")
    name = re.sub(r" (\(D[EAO]?S?\)|\([AO]S?\))$", "", name).title()
    streets[street.get("{http://www.opengis.net/gml/3.2}id")] = (types.get(kind, kind) + " " + name).strip()

index = defaultdict(dict)
for address in root.iterfind(".//{*}Address"):
    refs = [node.get("{http://www.w3.org/1999/xlink}href", "")[1:] for node in address.findall("{*}component")]
    street = next((streets[key] for key in refs if key in streets), None)
    if not street:
        continue
    number = address.findtext(".//{*}LocatorDesignator/{*}designator")
    point = address.find(".//{*}Point")
    assert point.get("srsName").endswith("25829")
    lon, lat = transform.transform(*map(float, point.findtext("{*}pos").split()))
    if -8.8 < lon < -8.2 and 42.7 < lat < 43.1:
        index[street].setdefault(number, [round(lon,5), round(lat,5)])

assert len(index) > 500
target = Path(__file__).resolve().parents[1] / "assets" / "santiago.json"
target.write_text(json.dumps(index, ensure_ascii=False, separators=(",",":")), encoding="utf-8")
print(len(index), sum(map(len, index.values())))
