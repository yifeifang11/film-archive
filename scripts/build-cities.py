"""Run with GeoNames cities1000.zip and admin1CodesASCII.txt as arguments."""
import gzip
import json
from pathlib import Path
import sys
import zipfile

regions = {}
for line in Path(sys.argv[2]).read_text().splitlines():
    code, name, *_ = line.split('\t')
    regions[code] = name

# Preserve population order for autocomplete. Omit coordinates and alternate names.
cities = []
with zipfile.ZipFile(sys.argv[1]) as archive, archive.open('cities1000.txt') as rows:
    for line in rows:
        fields = line.decode().split('\t')
        country, zone = fields[8], fields[17]
        if not zone or not country:
            continue
        region = regions.get(country + '.' + fields[10], '')
        cities.append((int(fields[14]), [fields[1], fields[2] if fields[2] != fields[1] else '',
                                         region, country, zone]))
cities.sort(reverse=True)
data = json.dumps([row for _, row in cities], ensure_ascii=False, separators=(',', ':'))
Path('src/components/admin/cities.bin').write_bytes(gzip.compress(data.encode(), mtime=0))
