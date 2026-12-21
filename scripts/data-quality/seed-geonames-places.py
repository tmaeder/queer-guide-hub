"""GeoNames cities1000 (CC BY 4.0). Write a review CSV before importing."""
import argparse
import csv
import io
import json
import os
import re
import subprocess
import zipfile
from itertools import batched
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener
from pathlib import Path

COLUMNS = ("id", "name", "ascii_name", "alternate_names", "country_code",
           "admin1", "latitude", "longitude", "population", "name_en")


def english_names(source):
    preferred = {}
    with zipfile.ZipFile(source) as archive, archive.open("alternateNamesV2.txt") as data:
        for line in io.TextIOWrapper(data, encoding="utf-8"):
            fields = line.rstrip("\r\n").split("\t")
            if len(fields) < 8 or fields[2] != "en" or "1" in fields[5:8] or not fields[3]:
                continue
            place_id = fields[1]
            rank = (fields[4] != "1", int(fields[0]))
            if place_id not in preferred or rank < preferred[place_id][0]:
                preferred[place_id] = (rank, fields[3])
    return {place_id: name for place_id, (_, name) in preferred.items()}


def write_report(source, report, names=None):
    names = names or {}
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
                                 fields[10], float(fields[4]), float(fields[5]), population, names.get(fields[0])))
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


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def apply_supabase(report):
    base = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not key or not re.fullmatch(r"https://[a-z0-9]+\.supabase\.co", base):
        raise SystemExit("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for the hosted project")
    headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }
    opener = build_opener(NoRedirect)
    imported = 0
    with report.open(encoding="utf-8", newline="") as data:
        for batch in batched(csv.DictReader(data), 500):
            for row in batch:
                for column in ("id", "population"):
                    row[column] = int(row[column])
                for column in ("latitude", "longitude"):
                    row[column] = float(row[column])
                row["alternate_names"] = json.loads(row["alternate_names"])
                row["name_en"] = row["name_en"] or None
            request = Request(base + "/rest/v1/geonames_places?on_conflict=id",
                              data=json.dumps(batch).encode("utf-8"), headers=headers)
            try:
                with opener.open(request, timeout=30):
                    imported += len(batch)
            except HTTPError as error:
                raise SystemExit(f"Seed stopped after {imported} rows with HTTP {error.code}") from None
    return imported


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--report", required=True, type=Path)
    parser.add_argument("--alternate-names", type=Path)
    apply_mode = parser.add_mutually_exclusive_group()
    apply_mode.add_argument("--apply", action="store_true")
    apply_mode.add_argument("--apply-supabase", action="store_true")
    args = parser.parse_args()
    names = english_names(args.alternate_names) if args.alternate_names else None
    print(f"{write_report(args.archive, args.report, names)} eligible GeoNames places")
    if args.apply:
        apply(args.report)
    if args.apply_supabase:
        print(f"{apply_supabase(args.report)} GeoNames places upserted")
