"""GeoNames cities1000 (CC BY 4.0). Write a review CSV before importing."""
import argparse
import csv
import io
import json
import re
import subprocess
import zipfile
from pathlib import Path

COLUMNS = ("id", "name", "ascii_name", "alternate_names", "country_code",
           "admin1", "latitude", "longitude", "population")


def write_report(source, report):
    count = 0
    with zipfile.ZipFile(source) as archive, archive.open("cities1000.txt") as data:
        with report.open("w", encoding="utf-8", newline="") as output:
            writer = csv.writer(output)
            writer.writerow(COLUMNS)
            for line in io.TextIOWrapper(data, encoding="utf-8"):
                fields = line.rstrip("\r\n").split("\t")
                if len(fields) != 19:
                    raise ValueError("Invalid cities1000 row")
                population = int(fields[14])
                if population < 1000 or not re.fullmatch(r"[A-Z]{2}", fields[8]):
                    continue
                aliases = json.dumps(list(dict.fromkeys(filter(None, fields[3].split(",")))), ensure_ascii=False)
                writer.writerow((int(fields[0]), fields[1], fields[2], aliases, fields[8],
                                 fields[10], float(fields[4]), float(fields[5]), population))
                count += 1
    return count


def apply(report):
    cols = ",".join(COLUMNS)
    rows = csv.DictReader(report.open(encoding="utf-8", newline=""))
    data = io.StringIO()
    writer = csv.DictWriter(data, fieldnames=COLUMNS)
    writer.writeheader()
    for row in rows:
        aliases = json.loads(row["alternate_names"])
        row["alternate_names"] = "{" + ",".join(
            '"' + alias.replace("\\", "\\\\").replace('"', '\\"') + '"' for alias in aliases
        ) + "}"
        writer.writerow(row)
    updates = ",".join(f"{key}=excluded.{key}" for key in COLUMNS[1:])
    sql = f"""begin;
create temp table geonames_seed (like public.geonames_places including defaults);
copy geonames_seed ({cols}) from stdin with (format csv, header);
{data.getvalue()}\\.
insert into public.geonames_places ({cols}) select {cols} from geonames_seed
on conflict (id) do update set {updates};
commit;
"""
    subprocess.run(["psql", "-X", "-v", "ON_ERROR_STOP=1"], input=sql, text=True, check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--report", required=True, type=Path)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    print(f"{write_report(args.archive, args.report)} eligible GeoNames places")
    if args.apply:
        apply(args.report)
