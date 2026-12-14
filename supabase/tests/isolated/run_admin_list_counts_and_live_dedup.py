#!/usr/bin/env python3
"""Check list predicates and stale-pair filtering in disposable PostgreSQL."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))


def run(binary, *args, **kwargs):
    command = str(PG / binary) if (PG / binary).exists() else shutil.which(binary)
    return subprocess.run([command, *args], check=True, **kwargs)


schema = """
CREATE TABLE venues(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), updated_at timestamptz,
  safety_gated boolean, duplicate_of_id uuid, review_status text);
CREATE TABLE events(LIKE venues INCLUDING ALL);
ALTER TABLE events RENAME review_status TO status;
CREATE TABLE organizations(LIKE events INCLUDING ALL);
CREATE TABLE dedup_review_queue(id uuid PRIMARY KEY, status text);
CREATE TABLE admin_review_cases(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), active boolean,
  review_queue_type text, item jsonb);
CREATE VIEW admin_review_case_worklist WITH (security_invoker=true) AS
  SELECT c.* FROM admin_review_cases c LEFT JOIN admin_review_cases other ON false
  WHERE c.active AND c.item IS NOT NULL;
INSERT INTO venues(updated_at,safety_gated,review_status) VALUES
 (now(),false,NULL),(now(),true,'approved'),(now(),false,'archived');
INSERT INTO events(updated_at,safety_gated,status) VALUES
 (now(),false,NULL),(now(),true,'active'),(now(),false,'cancelled');
INSERT INTO organizations(updated_at,safety_gated,status) VALUES
 (now(),false,NULL),(now(),true,'active'),(now(),false,'archived');
INSERT INTO dedup_review_queue VALUES
 ('00000000-0000-0000-0000-000000000001','open'),
 ('00000000-0000-0000-0000-000000000002','approved');
INSERT INTO admin_review_cases(active,review_queue_type,item)
 SELECT true,'dedup-review',jsonb_build_object('id',id) FROM dedup_review_queue;
INSERT INTO admin_review_cases(active,review_queue_type,item) VALUES
 (true,'feedback','{}'),(false,'feedback','{}');
"""
checks = """
DO $$BEGIN
 ASSERT (SELECT count(*)=2 FROM venues WHERE duplicate_of_id IS NULL AND
   (review_status IS NULL OR review_status <> 'archived'));
 ASSERT (SELECT count(*)=2 FROM events WHERE duplicate_of_id IS NULL AND
   (status IS NULL OR status <> 'cancelled'));
 ASSERT (SELECT count(*)=2 FROM organizations WHERE duplicate_of_id IS NULL AND
   (status IS NULL OR status <> 'archived'));
 ASSERT (SELECT count(*)=2 FROM admin_review_case_worklist);
 ASSERT (SELECT reloptions @> ARRAY['security_invoker=true'] FROM pg_class
   WHERE oid='admin_review_case_worklist'::regclass);
END$$;
UPDATE dedup_review_queue SET status='rejected' WHERE status='open';
DO $$BEGIN ASSERT (SELECT count(*)=1 FROM admin_review_case_worklist); END$$;
UPDATE dedup_review_queue SET status='open';
DO $$BEGIN ASSERT (SELECT count(*)=3 FROM admin_review_case_worklist); END$$;
"""
migration, = (ROOT / 'supabase/migrations').glob('*_admin_list_counts_and_live_dedup.sql')
with tempfile.TemporaryDirectory(prefix='qg-admin-speed-', dir='/tmp') as tmp:
    data = str(Path(tmp) / 'data')
    run('initdb', '-D', data, '-A', 'trust', '--no-locale', stdout=subprocess.DEVNULL)
    run('pg_ctl', '-D', data, '-l', str(Path(tmp) / 'postgres.log'), '-o',
        f'-k {tmp} -p 55519 -c listen_addresses=', '-w', 'start', stdout=subprocess.DEVNULL)
    try:
        run('psql', '-h', tmp, '-p', '55519', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1',
            input=schema + migration.read_text() + checks, text=True)
    finally:
        run('pg_ctl', '-D', data, '-m', 'fast', '-w', 'stop', stdout=subprocess.DEVNULL)
