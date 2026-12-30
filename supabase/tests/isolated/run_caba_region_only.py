#!/usr/bin/env python3
"""Local candidate concurrency smoke on a disposable native PG cluster only.
Uses only a disposable local cluster. Never accepts external DB URLs.
"""
import json
import os
from pathlib import Path
import select
import shutil
import subprocess
import tempfile
import time
import random

ROOT = Path(__file__).resolve().parents[3]
M = ROOT / "supabase" / "migrations"
FIXTURE = ROOT / "src/lib/__tests__/fixtures/cabaRegionOnlySchema.sql"
REVIEW = "f4c27d17-5b35-4bc3-88a2-24ce9e9bef29"
VENUE = "4283d2cc-b34b-4219-bf14-d6b0f58660b2"
CASE = "6436b021-9f92-4364-d1e1-bf1901cee7a8"
RECEIPT = "d32dcb2e-3fe0-4dff-9705-947ba5f996f5"
CITY = "43a4c403-3b16-4356-856a-9f9c0d3eaced"
COUNTRY = "41333f33-91c3-4e82-b9c7-29d0a7a20e61"
AUTH = "select set_config('test.uid','ff000000-0000-0000-0000-000000000900',false);select set_config('test.role','admin',false);"
def literal(text):
    return "'" + text.replace("'", "''") + "'"

def main():
    for command in ("initdb", "pg_ctl", "psql"):
        if not shutil.which(command):
            raise SystemExit(f"Native PostgreSQL executable missing: {command}")
    if os.geteuid() == 0:
        raise SystemExit("Run with a non-root disposable test account")
    env = {k:v for k,v in os.environ.items() if not k.startswith("PG")}
    with tempfile.TemporaryDirectory(prefix="caba-review-native-") as work:
        base = Path(work); sock = base/"socket"; sock.mkdir(); data=base/"db"
        port=random.randint(16000,49000)
        loopback = os.environ.get("CABA_TEST_LOOPBACK") == "1"
        # Local-only TCP alternative for environments that forbid AF_UNIX sockets.
        server_options = f"-h 127.0.0.1 -k '' -p {port}" if loopback else f"-h '' -k {sock} -p {port}"
        host = "127.0.0.1" if loopback else str(sock)
        subprocess.run(["initdb","-D",str(data),"-U","postgres","-A","trust","--no-locale"],env=env,check=True,stdout=subprocess.DEVNULL)
        subprocess.run(["pg_ctl","-D",str(data),"-o",server_options,"-l",str(base/"server.log"),"-w","start"],env=env,check=True,stdout=subprocess.DEVNULL)
        args=["psql","-X","-qAt","-v","ON_ERROR_STOP=1","-h",host,"-p",str(port),"-U","postgres","-d","postgres"]
        def call(sql,name="caba-controller",ok=True):
            p=subprocess.run(args,input=sql,text=True,capture_output=True,env={**env,"PGAPPNAME":name},timeout=10)
            if ok and p.returncode: raise AssertionError(p.stderr)
            if not ok:
                assert p.returncode!=0 and "Record is busy. Reload before saving." in p.stderr,p.stderr
            return p.stdout.strip()
        def hold(sql,name):
            p=subprocess.Popen(args,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,bufsize=1,env={**env,"PGAPPNAME":name})
            p.stdin.write("begin;set local statement_timeout='4s';"+sql+"\n\\echo LOCKED\n");p.stdin.flush()
            # psql emits no command tags with -qAt; the sentinel is after the query.
            deadline=time.monotonic()+5
            buffer=b""
            while time.monotonic()<deadline:
                ready,_,_=select.select([p.stdout],[],[],max(0,deadline-time.monotonic()))
                if not ready:break
                chunk=os.read(p.stdout.fileno(),4096)
                if not chunk:break
                buffer+=chunk
                if b"LOCKED\n" in buffer:return p
            p.kill(); _,err=p.communicate(); raise AssertionError("Missing lock sentinel: "+err)
        def finish(p,sql="commit;"):
            p.stdin.write(sql+"\n\\q\n");p.stdin.flush()
            _,err=p.communicate(timeout=5)
            assert p.returncode==0,err
        try:
            call(FIXTURE.read_text())
            call("alter table events add foreign key(venue_id) references venues(id),add foreign key(organizer_id) references venues(id);alter table organizations add foreign key(primary_venue_id) references venues(id);")
            for name in ("99991798486100_review_venue_location_only.sql","99991798550772_nearby_review_cities.sql","99991798550773_review_location_duplicate.sql","99991798570371_review_venue_region_location_only.sql"):
                call((M/name).read_text())
            call((M/"99991798482100_city_link_preserve_conflicting_source_state.sql").read_text().split("-- Patch the current mapping-groups reconciler")[0])
            call((M/"99991798616272_review_caba_region_only.sql").read_text())
            call(f"""insert into countries values('{COUNTRY}','AR');
insert into cities(id,name,country_id,region_name,region_code,latitude,longitude) values('{CITY}','Buenos Aires','{COUNTRY}','Autonomous City of Buenos Aires','AR-C',-34.6,-58.4);
insert into venues(id,name,slug,city_id,country_id,city,country,state,postal_code,address,category,seo_indexable,data_source,external_id)
select venue_id,venue_name,'synthetic', '{CITY}','{COUNTRY}','Buenos Aires','AR','Buenos Aires','1089',current_address,'other',false,'unknown',source_entity from api_private.caba_region_review_scope('{REVIEW}');
insert into venue_sources(id,venue_id,payload,source_slug,source_entity_id,payload_hash) select receipt_id,venue_id,'{{}}','unknown',source_entity,source_hash from api_private.caba_region_review_scope('{REVIEW}');
insert into review_queue select '{REVIEW}',v.id,'venue','city_link_conflict','pending',jsonb_build_object('reason','region conflict','restricted',false,'hard_blocker',true,'expected_region','AR-B','evidence',md5(concat_ws('|',v.city_id,v.country_id,'region conflict',v.state,v.city,c.region_code,'AR-B',v.latitude::float8,v.longitude::float8,v.safety_gated))) from venues v join cities c on c.id=v.city_id;
insert into admin_review_cases values('{CASE}','record','ready','admin',true,1,'general-review',jsonb_build_array(jsonb_build_object('id','{REVIEW}','entity_id','{VENUE}','queue_type','general-review')),'fixture');""")
            def context():
                out=call(AUTH+f"set role authenticated;select public.get_caba_region_review_context('{REVIEW}')::text;")
                return json.loads(out.splitlines()[-1])
            def save_sql():
                c=context()
                return AUTH+"set role authenticated;select public.save_caba_region_review("+",".join([literal(REVIEW),literal(c["fingerprint"]),literal(c["official_url"]),literal("Verified exact public operator and city locality from official source.")])+",true);"
            correction=save_sql()
            for tab,key in [("admin_review_cases",CASE),("review_queue",REVIEW),("venues",VENUE),("cities",CITY),("countries",COUNTRY),("venue_sources",RECEIPT)]:
                holder=hold(f"select 1 from {tab} where id='{key}' for update;","caba-writer")
                try:call(correction,"caba-contender",ok=False)
                finally:
                    # A source writer can proceed to acquire venue lock after contender
                    # failed. No inverse-order deadlock or write from correction.
                    finish(holder,f"select 1 from venues where id='{VENUE}' for update;commit;")
                assert call("select count(*) from admin_review_repairs;")=="0"
                assert call(f"select state from venues where id='{VENUE}';")=="Buenos Aires"
            # Exact correction holds venue FOR UPDATE while a new FK reference
            # attempts to attach; observe actual wait before commit.
            owner=hold(correction,"caba-correction")
            contender=subprocess.Popen(args,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,env={**env,"PGAPPNAME":"caba-reference"})
            contender.stdin.write(f"set statement_timeout='6s';insert into events(id,venue_id) values('ff000000-0000-0000-0000-000000000334','{VENUE}');\n\\q\n");contender.stdin.flush()
            seen=False
            for _ in range(100):
                if call("select count(*) from pg_stat_activity where application_name='caba-reference' and wait_event_type='Lock' and cardinality(pg_blocking_pids(pid))>0;")!="0":
                    seen=True;break
                time.sleep(.03)
            try:assert seen,"No native FK lock wait observed"
            finally:finish(owner)
            _,err=contender.communicate(timeout=6);assert contender.returncode==0,err
            assert call(f"select state||':'||postal_code from venues where id='{VENUE}';")=="Autonomous City of Buenos Aires:1089"
            assert call(f"select status from review_queue where id='{REVIEW}';")=="pending"
            assert call("select count(*) from admin_review_repairs;")=="1"
            assert call("select count(*) from events;")=="1"
            print("Native NOWAIT and FK concurrency smoke passed")
        finally:
            subprocess.run(["pg_ctl","-D",str(data),"-m","immediate","-w","stop"],env=env,check=False,stdout=subprocess.DEVNULL)

if __name__=="__main__":
    main()
