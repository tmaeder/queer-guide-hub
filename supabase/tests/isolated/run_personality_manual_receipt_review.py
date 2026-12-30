#!/usr/bin/env python3
"""Stage A private receipt concurrency fixture; creates its own empty PostgreSQL 17 cluster.
No DSN, remote hosts, inherited PG credentials, production data, or HTTP requests are accepted.
Requires non-root Unix runner with PostgreSQL 17 initdb, pg_ctl, psql and private Unix sockets.
The prior dot environment denied Unix socket creation; do not bypass that restriction.
"""
import json
import os
from pathlib import Path
import queue
import subprocess
import tempfile
import threading
import uuid

HERE = Path(__file__).resolve().parent
MIGRATIONS = HERE.parent.parent / 'migrations'

def migration(slug):
    matches = sorted(p for p in MIGRATIONS.glob(f'*_{slug}.sql')
                     if len(p.name.split('_', 1)[0]) == 14 and p.name.split('_', 1)[0].isdigit())
    if len(matches) != 1:
        raise SystemExit(f'Expected exactly one repository migration: {slug}')
    return matches[0]

BIN = Path(os.environ.get("PG_BIN", "/usr/lib/postgresql/17/bin")).resolve()
ENV = {k: v for k, v in os.environ.items() if not k.startswith("PG")}
OWNER = "stage_a_fixture_owner"
ADMIN = "00000000-0000-4000-8000-000000000001"
REVIEWER = "00000000-0000-4000-8000-000000000004"
OTHER = "00000000-0000-4000-8000-000000000005"
PERSON = "00000000-0000-4000-8000-000000000011"
CASE = "00000000-0000-4000-8000-000000000021"
CFP = "native-case-fingerprint"

def binary(name):
    path = BIN / name
    if not path.is_file():
        raise SystemExit("PostgreSQL 17 binaries unavailable; run on an isolated native CI runner.")
    return str(path)

def literal(value):
    return "'" + str(value).replace("'", "''") + "'"

def checked(args, **kwargs):
    return subprocess.run(args, env=ENV, text=True, check=True, timeout=60, **kwargs)

class Session:
    def __init__(self, args):
        self.proc = subprocess.Popen(args, env=ENV, stdin=subprocess.PIPE,
                                     stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                     text=True, bufsize=1)
        self.lines = queue.Queue()
        self.thread = threading.Thread(target=self._read, daemon=True)
        self.thread.start()

    def _read(self):
        for line in self.proc.stdout:
            self.lines.put(line.rstrip("\n"))
        self.lines.put(None)

    def sql(self, statement, expected="00000"):
        # The only inputs are controlled fixture SQL and synthetic UUIDs/fingerprints.
        marker = "MARK_" + uuid.uuid4().hex
        self.proc.stdin.write(statement.rstrip().rstrip(";") + ";\n" + "\\echo " + marker + " :SQLSTATE\n")
        self.proc.stdin.flush()
        output = []
        while True:
            line = self.lines.get(timeout=15)
            if line is None:
                raise RuntimeError("Isolated psql session ended")
            if line.startswith(marker + " "):
                state = line.split()[-1]
                if state != expected:
                    # Never print source-text contents even for a test failure.
                    raise AssertionError(f"SQLSTATE {state}, expected {expected}")
                return [row for row in output if row and not row.startswith(("ERROR:", "WARNING:", "NOTICE:"))]
            output.append(line)

    def close(self):
        if self.proc.poll() is None:
            self.proc.stdin.write("\\q\n")
            self.proc.stdin.flush()
            self.proc.wait(timeout=10)

def set_actor(s, actor):
    s.sql("set role authenticated")
    claims = json.dumps({"role": "authenticated", "sub": actor, "is_anonymous": False})
    s.sql("select set_config('request.jwt.claims'," + literal(claims) + ",false)")

def read(s, receipt, expected="00000"):
    rows = s.sql("select public.get_personality_manual_receipt_review(" +
                 ",".join(map(literal, [CASE, receipt, CFP])) + ")", expected)
    return json.loads(rows[-1]) if expected == "00000" else None

def decide(s, receipt, fp, outcome="accept_for_promotion", reason="public_first_person", expected="00000"):
    rows = s.sql("select public.decide_personality_manual_receipt_review(" +
                 ",".join(map(literal, [CASE, receipt, CFP, fp, outcome, reason])) + ",true)", expected)
    return json.loads(rows[-1]) if expected == "00000" else None

def main():
    if os.getuid() == 0:
        raise SystemExit("Run as unprivileged user on a disposable CI runner.")
    if "17." not in checked([binary("postgres"), "--version"], capture_output=True).stdout:
        raise SystemExit("Expected PostgreSQL 17.x.")
    with tempfile.TemporaryDirectory(prefix="receipt-stage-a-pg-") as directory:
        root = Path(directory)
        socket = root / "sock"
        socket.mkdir(mode=0o700)
        data = root / "data"
        checked([binary("initdb"), "-D", str(data), "-U", OWNER, "-A", "trust", "-E", "UTF8", "--no-locale"],
                stdout=subprocess.DEVNULL)
        # No TCP listener, no existing cluster, no network. Private socket directory, unique per run.
        opts = f"-k {socket} -h '' -c unix_socket_permissions=0700 -c log_statement=none"
        try:
            checked([binary("pg_ctl"), "-D", str(data), "-l", str(root / "postgres.log"),
                     "-o", opts, "-w", "start"], stdout=subprocess.DEVNULL)
        except subprocess.CalledProcessError:
            raise SystemExit("Isolated PostgreSQL startup failed; do not connect to another server.")
        args = [binary("psql"), "-X", "-q", "-A", "-t", "-h", str(socket), "-p", "5432",
                "-U", OWNER, "-d", "postgres"]
        sessions = []
        try:
            for file in (HERE / 'personality_manual_receipt_review_fixture.sql',
                         migration('personality_manual_receipts'),
                         migration('personality_publication_review_request'),
                         migration('personality_manual_receipt_review')):
                checked(args + ["-v", "ON_ERROR_STOP=1", "-1", "-f", str(file)],
                        stdout=subprocess.DEVNULL)
            for _ in range(3):
                sessions.append(Session(args))
            owner, a, b = sessions
            owner.sql("insert into auth.users values (" + literal(OTHER) + ") on conflict do nothing")
            def reset():
                a.sql("reset role")
                b.sql("reset role")
                # No real data: all rows exist only in this freshly created fixture cluster.
                for statement in ("delete from public.cms_audit_log", "delete from public.admin_review_decisions",
                                  "delete from public.entity_review_queue", "delete from public.personality_review_queue", "delete from public.admin_review_cases",
                                  "delete from public.personalities"):
                    owner.sql(statement)
                owner.sql("insert into public.user_roles values (" + literal(REVIEWER) + ",'admin'),(" +
                          literal(OTHER) + ",'admin') on conflict do nothing")
                owner.sql("update public.admin_review_sources set active=true where queue_key='personality-publication'")
                owner.sql("insert into public.personalities(id,name,wikidata_qid,description,bio,profession,lgbti_connection,lgbti_details,needs_attention,enrichment_status,is_living,birth_date) values (" +
                          literal(PERSON) + ",'Synthetic artist','Q123456','Synthetic description','Synthetic biography','Musician','community_member','Synthetic public disclosure',true,'{\"personhood\":{\"verdict\":\"person\"}}',true,'1980-01-01')")
                set_actor(b, ADMIN)
                fp = json.loads(b.sql("select public.get_personality_manual_receipts(" + literal(PERSON) + ",'lgbti_connection')")[-1])["snapshot"]["fingerprint"]
                receipt = json.loads(b.sql("select public.submit_personality_manual_receipt(" + literal(PERSON) +
                              ",'lgbti_connection'," + literal(fp) +
                              ",'https://music-foundation.org/synthetic','Synthetic source','en',array['Synthetic statement.'],'identity')")[-1])["id"]
                owner.sql("insert into public.admin_review_cases(id,active,item,members,fingerprint,family,stage,required_role) select " +
                          literal(CASE) + ",true,to_jsonb(v),jsonb_build_array(to_jsonb(v))," + literal(CFP) +
                          ",'record','ready','admin' from public.admin_review_src_personality_publication v where id=" +
                          literal(PERSON))
                set_actor(a, REVIEWER)
                b.sql("reset role")
                set_actor(b, OTHER)
                return receipt
            def counts(expected):
                row = owner.sql("select (select count(*) from api_private.personality_manual_receipt_decisions)::text || ':' || (select count(*) from public.cms_audit_log where action='personality_manual_receipt_review_decided')::text || ':' || (select count(*) from public.personality_claim_sources)::text || ':' || (select count(*) from public.personality_sources)::text")[-1]
                assert row == expected, "Unexpected private audit/decision or source/claim mutation"
            receipt = reset()
            fa = read(a, receipt)["review_fingerprint"]
            fb = read(b, receipt)["review_fingerprint"]
            assert fa == fb
            a.sql("begin")
            assert not decide(a, receipt, fa)["already_decided"]
            b.sql("begin")
            decide(b, receipt, fb, "reject", "not_public", "55P03")
            b.sql("rollback")
            a.sql("commit")
            decide(b, receipt, fb, "reject", "not_public", "PT409")
            assert decide(a, receipt, fa)["already_decided"]
            counts("1:1:0:0")
            print("PASS native competing decision lock, conflict and exact replay")
            owner.sql("update public.personalities set visibility='public' where id=" + literal(PERSON), "23514")
            assert owner.sql("select visibility from public.personalities where id=" + literal(PERSON))[-1] == "private"
            counts("1:1:0:0")
            print("PASS native ordinary editorial publication guard after private decision")
            receipt = reset()
            f = read(a, receipt)["review_fingerprint"]
            owner.sql("begin")
            owner.sql("delete from public.user_roles where user_id=" + literal(REVIEWER))
            decide(a, receipt, f, expected="55P03")
            owner.sql("commit")
            decide(a, receipt, f, expected="42501")
            counts("0:0:0:0")
            print("PASS native live role removal lock and stale JWT denial")
            receipt = reset()
            f = read(a, receipt)["review_fingerprint"]
            a.sql("begin")
            decide(a, receipt, f)
            owner.sql("begin")
            owner.sql("set local lock_timeout='150ms'")
            owner.sql("delete from public.user_roles where user_id=" + literal(REVIEWER), "55P03")
            owner.sql("rollback")
            a.sql("commit")
            owner.sql("delete from public.user_roles where user_id=" + literal(REVIEWER))
            decide(a, receipt, f, expected="42501")
            counts("1:1:0:0")
            print("PASS native decision role lock serializes concurrent revocation")
            receipt = reset()
            f = read(a, receipt)["review_fingerprint"]
            owner.sql("begin")
            owner.sql("update public.admin_review_cases set active=false")
            decide(a, receipt, f, expected="55P03")
            owner.sql("update public.admin_review_cases set active=true")
            owner.sql("commit")
            decide(a, receipt, f, expected="PT409")
            counts("0:0:0:0")
            print("PASS native case ABA invalidates snapshot and lock conflict")
            receipt = reset()
            f = read(a, receipt)["review_fingerprint"]
            owner.sql("begin")
            owner.sql("update public.admin_review_cases set fingerprint='other',members='[]'::jsonb")
            decide(a, receipt, f, expected="55P03")
            owner.sql("update public.admin_review_cases set fingerprint=" + literal(CFP) + ",members=jsonb_build_array(item)")
            owner.sql("commit")
            decide(a, receipt, f, expected="PT409")
            counts("0:0:0:0")
            print("PASS native case member/fingerprint ABA invalidates prior selection")
            receipt = reset()
            f = read(a, receipt)["review_fingerprint"]
            owner.sql("begin")
            owner.sql("update public.personalities set profession='Composer' where id=" + literal(PERSON))
            decide(a, receipt, f, expected="55P03")
            owner.sql("update public.personalities set profession='Musician' where id=" + literal(PERSON))
            owner.sql("commit")
            decide(a, receipt, f, expected="PT409")
            counts("0:0:0:0")
            print("PASS native profile ABA invalidates snapshot and opposite lock order fails cleanly")
            receipt = reset()
            f = read(a, receipt)["review_fingerprint"]
            owner.sql("begin")
            owner.sql("update public.admin_review_sources set active=false where queue_key='personality-publication'")
            decide(a, receipt, f, expected="55P03")
            owner.sql("commit")
            decide(a, receipt, f, expected="PT409")
            counts("0:0:0:0")
            print("PASS native source visibility revocation serialized")
            receipt = reset()
            f = read(a, receipt)["review_fingerprint"]
            owner.sql("begin")
            owner.sql("update api_private.personality_manual_receipts set source_title='Fixture alteration'")
            decide(a, receipt, f, expected="55P03")
            owner.sql("commit")
            decide(a, receipt, f, expected="PT409")
            counts("0:0:0:0")
            print("PASS native original receipt lock and content mismatch")
            receipt = reset()
            fa = read(a, receipt)["review_fingerprint"]
            fb = read(b, receipt)["review_fingerprint"]
            a.sql("begin")
            decide(a, receipt, fa)
            a.sql("rollback")
            assert not decide(b, receipt, fb, "reject", "not_public")["already_decided"]
            counts("1:1:0:0")
            print("PASS native rolled-back decision remains undecided")
            receipt = reset()
            f = read(a, receipt)["review_fingerprint"]
            owner.sql("update public.admin_review_cases set updated_at=updated_at+interval '1 second'")
            assert read(a, receipt)["review_fingerprint"] == f
            decide(a, receipt, f)
            owner.sql("update public.admin_review_cases set updated_at=updated_at+interval '1 second'")
            assert read(a, receipt)["decision_current"]
            counts("1:1:0:0")
            print("PASS native harmless refresh does not invalidate transaction evidence")
            receipt = reset()
            a.sql("begin isolation level repeatable read")
            read(a, receipt, "42501")
            a.sql("rollback")
            counts("0:0:0:0")
            print("PASS native non-read-committed deny")
            print("12 isolated native concurrency/transaction checks passed; no real data.")
        finally:
            for s in sessions:
                s.close()
            checked([binary("pg_ctl"), "-D", str(data), "-m", "immediate", "-w", "stop"],
                    stdout=subprocess.DEVNULL)

if __name__ == "__main__":
    main()

