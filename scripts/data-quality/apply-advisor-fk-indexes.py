#!/usr/bin/env python3
"""Build the reviewed FK migration concurrently through the linked Supabase DB.

Uses the CLI's temporary login-role settings only in process memory. psql runs
with autocommit so CREATE INDEX CONCURRENTLY never executes in a transaction.
Only indexes named in the supplied migration are touched.
"""
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PSQL = os.environ.get("ADVISOR_PSQL", "/opt/homebrew/opt/libpq/bin/psql")

def main():
    migration = Path(sys.argv[1]).resolve()
    statements = [
        line.replace("CREATE INDEX IF NOT EXISTS", "CREATE INDEX CONCURRENTLY IF NOT EXISTS", 1)
        for line in migration.read_text().splitlines()
        if line.startswith("CREATE INDEX IF NOT EXISTS ")
    ]
    if not statements:
        raise SystemExit("No reviewed CREATE INDEX statements found")
    setup = subprocess.run(
        ["supabase", "db", "dump", "--linked", "--dry-run"],
        cwd=ROOT, capture_output=True, text=True, timeout=60,
    )
    if setup.returncode:
        raise SystemExit("Supabase temporary login setup failed; credentials were not logged")
    settings = {
        match.group(1): match.group(2)
        for match in re.finditer(r'^export (PG\w+)="([^"\n]*)"', setup.stdout, re.M)
    }
    if not all(key in settings for key in ("PGHOST", "PGUSER", "PGPASSWORD")):
        raise SystemExit("CLI output did not contain the expected connection settings")
    env = os.environ.copy()
    env.update(settings)
    env["PGCONNECT_TIMEOUT"] = "15"
    env["PGSSLMODE"] = "require"
    script = [
        "\\set ON_ERROR_STOP on",
        "SET ROLE postgres;",
        "SET lock_timeout = '30s';",
        "SET statement_timeout = '120s';",
        "SET maintenance_work_mem = '64MB';",
    ]
    targets = []
    for statement in statements:
        match = re.match(r'CREATE INDEX CONCURRENTLY IF NOT EXISTS "([^"]+)" ON "([^"]+)"\.', statement)
        if not match:
            raise SystemExit("Unexpected index statement format")
        targets.append("'" + match.group(2) + '.' + match.group(1) + "'")
    # A canceled concurrent build can leave an invalid index. Retry only our
    # reviewed names; valid indexes and unrelated indexes are never removed.
    script.append(
        "SELECT format('DROP INDEX CONCURRENTLY %s;', i.indexrelid::regclass) "
        "FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid "
        "JOIN pg_namespace n ON n.oid=c.relnamespace "
        "WHERE NOT i.indisvalid AND n.nspname||'.'||c.relname IN ("
        + ",".join(targets) + ")\\gexec"
    )
    for number, statement in enumerate(statements, 1):
        script.append(statement)
        if number % 10 == 0 or number == len(statements):
            script.append(f"\\echo Built or verified {number}/{len(statements)} FK indexes")
    print(f"Building {len(statements)} FK indexes concurrently", flush=True)
    result = subprocess.run(
        [PSQL, "-X", "-q", "-v", "ON_ERROR_STOP=1"],
        input="\n".join(script) + "\n", text=True, env=env, cwd=ROOT,
    )
    if result.returncode:
        raise SystemExit(
            "Index build stopped. Inspect pg_index for an invalid reviewed index; "
            "remove only that invalid index CONCURRENTLY before retrying."
        )
    print("Concurrent FK index build completed", flush=True)

if __name__ == "__main__":
    main()
