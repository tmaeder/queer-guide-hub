#!/usr/bin/env python3
"""Exercise real contact-center migration, triggers, RPCs and RLS in isolated PG."""
import os
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BIN', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATION = ROOT / 'supabase/migrations/20261212122326_contact_center.sql'
with tempfile.TemporaryDirectory(prefix='contact-center-pg-') as temporary:
    data, sock = Path(temporary) / 'data', Path(temporary) / 'sock'
    sock.mkdir()
    subprocess.run([str(PG / 'initdb'), '-D', str(data), '-A', 'trust', '--no-locale', '-E', 'UTF8'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG / 'pg_ctl'), '-D', str(data), '-l', str(Path(temporary) / 'pg.log'), '-o', f'-k {sock} -p 55439 -h ""', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    try:
        command = [str(PG / 'psql'), '-h', str(sock), '-p', '55439', '-d', 'postgres', '-X', '-v', 'ON_ERROR_STOP=1']
        sql = (ROOT / 'supabase/tests/isolated/contact_center_fixture.sql').read_text()
        sql += MIGRATION.read_text()
        sql += (ROOT / 'supabase/migrations/20261212153614_contact_center_search_assistance.sql').read_text() + (ROOT / 'supabase/migrations/20261212154434_contact_center_reply_reset_guard.sql').read_text()
        crm_migration, = (ROOT / 'supabase/migrations').glob('*_backend_crm.sql')
        sql += crm_migration.read_text()
        queue_migration, = (ROOT / 'supabase/migrations').glob('*_unified_crm_queue.sql')
        sql += queue_migration.read_text()
        history_migration, = (ROOT / 'supabase/migrations').glob('*_crm_recipient_history.sql')
        sql += history_migration.read_text()
        sql += next((ROOT / 'supabase/migrations').glob('*_inbox_contact_timeline.sql')).read_text()
        sql += (ROOT / 'supabase/migrations/20261217085252_contact_center_spam.sql').read_text()
        sql += (ROOT / 'supabase/migrations/20261217101611_contact_center_auto_spam.sql').read_text()
        sql += (ROOT / 'supabase/tests/contact_center.sql').read_text()
        sql += (ROOT / 'supabase/tests/contact_center_search.sql').read_text()
        sql += (ROOT / 'supabase/tests/backend_crm.sql').read_text()
        # Failed delivery must not fulfill the response target. Only accepted delivery does.
        sql += """
        do $$declare source uuid:=gen_random_uuid(); outbox uuid:=gen_random_uuid(); t public.contact_center_tickets;
        begin
         insert into public.contact_submissions(id,name,email,category,message) values(source,'Delivery test','test@example.invalid','general','Test');
         select * into t from public.contact_center_tickets where source_id=source;
         insert into public.email_outbox(id,status) values(outbox,'queued');
         insert into public.staff_message_replies(id,source_type,source_id,sender_id,outbox_id) values(gen_random_uuid(),'contact',source,'00000000-0000-0000-0000-000000000001',outbox);
         update public.email_outbox set status='failed' where id=outbox;
         assert (select first_response_at from public.contact_center_tickets where id=t.id) is null,'Failed delivery cannot count as a response';
         update public.email_outbox set status='accepted' where id=outbox;
         assert (select status from public.contact_center_tickets where id=t.id)='pending','Accepted reply moves ticket to waiting';
         assert (select first_response_at from public.contact_center_tickets where id=t.id) is not null,'Accepted reply fulfills target';
         update public.email_outbox set status='delivered' where id=outbox;
         assert (select count(*) from public.contact_center_events where ticket_id=t.id and kind='reply')=1,'Delivered webhook cannot duplicate accepted event';
        end $$;
        """
        result = subprocess.run(command, input=sql, text=True, capture_output=True)
        if result.returncode:
            raise AssertionError(result.stderr)
        print('PASS: intake, routing, target, replay, assignment, stale writes, archive/restore, spam, notes, search, rules, erasure, authorization, RLS, delivery transitions, CRM relationships and ticket links')
    finally:
        subprocess.run([str(PG / 'pg_ctl'), '-D', str(data), '-m', 'immediate', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
