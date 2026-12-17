#!/usr/bin/env python3
"""Run publisher identity and case reconciliation regressions in isolated PG."""
import os
import re
from pathlib import Path
import socket
import subprocess
import tempfile

PG = Path(os.environ.get('PG_BIN', '/opt/homebrew/opt/postgresql@17/bin'))
# Committed-index plan check runs last; this temporary cluster is then discarded.
FIXTURES = ['review_publisher_venue_references.sql', 'review_festival_occurrence_duplicates.sql', 'review_independent_organization_links.sql', 'review_worklist_refresh_isolation.sql', 'review_summary_shared_snapshot.sql', 'review_description_translation_fidelity.sql', 'review_inline_description_access.sql', 'review_translation_timeout_recovery.sql', 'review_business_quality_refresh_isolation.sql', 'review_canonical_business_links.sql', 'review_redundant_location_tags.sql', 'review_translation_autoapply.sql', 'review_nonfixed_venue_reconciliation.sql', 'review_independent_brand_links.sql', 'review_tag_evidence_automation.sql', 'review_tour_source_descriptions.sql', 'review_completed_source_cases.sql']
with tempfile.TemporaryDirectory(prefix='qg-publisher-venue-') as tmp:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    data = str(Path(tmp) / 'data')
    subprocess.run([str(PG / 'initdb'), '-D', data, '-A', 'trust', '--no-locale', '--encoding=UTF8'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG / 'pg_ctl'), '-D', data, '-l', str(Path(tmp) / 'postgres.log'), '-o', f'-k {tmp} -p {port} -c listen_addresses=', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    try:
        for fixture in FIXTURES:
            args = [str(PG / 'psql'), '-X', '-q', '-h', tmp, '-p', str(port), '-d', 'postgres', '-v', 'ON_ERROR_STOP=1']
            if fixture == 'review_worklist_refresh_isolation.sql':
                migrations = Path(__file__).parents[2] / 'migrations'
                source = (migrations / '99991797398016_review_archived_tag_proposals.sql').read_text()
                native = [source[source.index('-- Reopened archive proposals need fresh jobs'):]]
                for filename, names in [
                    ('99991793212707_jev_review_automation.sql', ['api_private.assert_jev_internal']),
                    ('99991794067507_share_review_case_leases.sql', ['api_private.try_lock_review_case', 'api_private.try_claim_review_case', 'public.claim_jev_review_jobs']),
                    ('99991797251404_review_backlog_flow.sql', ['api_private.review_job_needs_input']),
                ]:
                    source = (migrations / filename).read_text()
                    for name in names:
                        match = re.search(r'create(?: or replace)? function ' + re.escape(name) + r'\(.*?\bas\s+(\$\w*\$).*?\1\s*;', source, re.I | re.S)
                        if match is None:
                            raise AssertionError('Native lifecycle fixture function missing: ' + name)
                        native.append(match.group())
                source = (migrations / '99991797251404_review_backlog_flow.sql').read_text()
                start = source.index('do $patch$')
                native.append(source[start:source.index('end $patch$;', start) + len('end $patch$;')])
                source = (migrations / '99991797459685_review_native_snapshot_cost.sql').read_text()
                start = source.index('CREATE FUNCTION api_private.review_job_reason_needs_input')
                native.append(source[start:source.index(';', start) + 1])
                bootstrap = Path(tmp) / 'native_archived_tag_context.sql'
                bootstrap.write_text('\n'.join(native))
                args += ['-v', f'archived_tag_context_policy={bootstrap}']
            if fixture == 'review_tour_source_descriptions.sql':
                source = (Path(__file__).parents[2] / 'migrations/99991790271091_event_data_quality_programme.sql').read_text()
                native = []
                for name in ['event_quality_description_fingerprint', 'event_quality_url_is_safe', 'event_quality_findings']:
                    match = re.search(r'create or replace function public\.' + name + r'\([\s\S]*?\n\$\$;', source)
                    if match is None:
                        raise AssertionError(f'Native description detector missing: {name}')
                    native.append(match.group())
                bootstrap = Path(tmp) / 'native_tour_quality.sql'
                bootstrap.write_text('\n'.join(native))
                args += ['-v', f'native_tour_quality={bootstrap}']
            if fixture == 'review_tag_evidence_automation.sql':
                tests = Path(__file__).parents[1]
                baseline = (tests / 'entity_tagging_evidence.sql').read_text()
                if baseline.count('ROLLBACK;') != 1:
                    raise AssertionError('Native tag fixture transaction changed')
                baseline = baseline.replace('ROLLBACK;', '')
                baseline = baseline.replace("ENUM('admin','moderator')", "ENUM('admin','moderator','editor')")
                baseline = re.sub(r'^\\ir (.+)$', lambda m: '\\ir ' + str((tests / m.group(1)).resolve()), baseline, flags=re.M)
                bootstrap = Path(tmp) / 'native_tagging_fixture.sql'
                bootstrap.write_text(baseline)
                args += ['-v', f'native_tagging_fixture={bootstrap}']
                migrations = tests.parent / 'migrations'
                source = (migrations / '99991793212707_jev_review_automation.sql').read_text()
                native = []
                for name in ['api_private.assert_jev_internal', 'api_private.jev_public_record', 'api_private.jev_record',
                             'api_private.jev_context', 'api_private.jev_apply', 'api_private.jev_reconcile', 'public.finish_jev_review_job',
                             'public.get_jev_review_status']:
                    if name == 'api_private.jev_context':
                        current_context = (migrations / '99991793212905_jev_review_runtime_guards.sql').read_text()
                        start = current_context.index('create or replace function ' + name + '(')
                        native.append(current_context[start:current_context.index('$$;', start) + 3])
                        continue
                    start = source.index('create function ' + name + '(')
                    native.append(source[start:source.index('$$;', start) + 3])
                policy = (migrations / '99991797326129_review_approval_threshold_seventy.sql').read_text()
                start = policy.index('do $finish$')
                native.append(policy[start:policy.index('end $finish$;', start) + len('end $finish$;')])
                bootstrap = Path(tmp) / 'native_tag_review.sql'
                bootstrap.write_text('\n'.join(native))
                args += ['-v', f'native_tag_review_functions={bootstrap}']
                source = (migrations / '20261215170859_review_tag_evidence_automation.sql').read_text()
                retry = Path(tmp) / 'tag_evidence_retry.sql'
                retry.write_text(source[source.index('with eligible as ('):])
                args += ['-v', f'tag_evidence_retry_policy={retry}']
                copy_functions = []
                for filename, name in [
                    ('20261012090200_tag_prose_pass.sql', 'public.log_unified_tag_change'),
                    ('20261021175220_review_ready_cases_and_research.sql', 'public.reconcile_admin_review_cases'),
                ]:
                    source = (migrations / filename).read_text()
                    match = re.search(r'create(?: or replace)? function ' + re.escape(name) + r'\(.*?\bas\s+(\$\w*\$).*?\1\s*;', source, re.I | re.S)
                    if match is None:
                        raise AssertionError('Native copy approval fixture function missing: ' + name)
                    copy_functions.append(match.group())
                source = (migrations / '99991791728981_tag_image_apply_rpc.sql').read_text()
                start = source.index('do $patch$')
                copy_functions.append(source[start:source.index('$patch$;', start) + len('$patch$;')])
                source = (migrations / '99991796065256_review_autonomy_translations.sql').read_text()
                copy_functions.append(source[source.index('create or replace function public.tag_curated_change'):source.index('do $apply$')])
                bootstrap = Path(tmp) / 'native_tag_copy_functions.sql'
                bootstrap.write_text('\n'.join(copy_functions))
                args += ['-v', f'native_tag_copy_functions={bootstrap}']
            if fixture == 'review_redundant_location_tags.sql':
                source = (Path(__file__).parents[2] / 'migrations/20261214092351_evidence_backed_entity_tagging.sql').read_text()
                native = []
                for name in ['queue_entity_tag', 'entity_tag_review_changed']:
                    match = re.search(r'CREATE OR REPLACE FUNCTION api_private\.' + name + r'\([\s\S]*?\nEND \$\$;', source)
                    if match is None:
                        raise AssertionError(f'Native tag function missing: {name}')
                    native.append(match.group())
                bootstrap = Path(tmp) / 'native_entity_tag_functions.sql'
                bootstrap.write_text('\n'.join(native))
                args += ['-v', f'native_entity_tag_functions={bootstrap}']
            if fixture == 'review_description_translation_fidelity.sql':
                source = (Path(__file__).parents[2] / 'migrations/99991793212707_jev_review_automation.sql').read_text()
                native = []
                for name in ['api_private.jev_apply', 'api_private.jev_reconcile', 'public.finish_jev_review_job']:
                    match = re.search(r'create function ' + re.escape(name) + r'\([\s\S]*?\nend \$\$;', source)
                    if match is None:
                        raise AssertionError(f'Native Review function missing: {name}')
                    native.append(match.group())
                merge_source = (Path(__file__).parents[2] / 'migrations/99991797071187_i18n_translation_atomic_merge.sql').read_text()
                merge = re.search(r'create or replace function public\.merge_i18n_translation\([\s\S]*?\n\$fn\$;', merge_source)
                if merge is None:
                    raise AssertionError('Native atomic locale merge missing')
                native.append(merge.group())
                bootstrap = Path(tmp) / 'native_review.sql'
                bootstrap.write_text('\n'.join(native))
                args += ['-v', f'native_review_functions={bootstrap}']
                policy_source = (Path(__file__).parents[2] / 'migrations/99991797326129_review_approval_threshold_seventy.sql').read_text()
                retry = re.search(r'do \$retry_policy\$[\s\S]*?\$retry_policy\$;', policy_source)
                if retry is None:
                    raise AssertionError('Native approval policy retry missing')
                retry_file = Path(tmp) / 'threshold_retry_policy.sql'
                retry_file.write_text(retry.group())
                args += ['-v', f'threshold_retry_policy={retry_file}']
            if fixture in ['review_translation_timeout_recovery.sql', 'review_translation_autoapply.sql']:
                source = (Path(__file__).parents[2] / 'migrations/99991797071187_i18n_translation_atomic_merge.sql').read_text()
                merge = re.search(r'create or replace function public\.merge_i18n_translation\([\s\S]*?\n\$fn\$;', source)
                if merge is None:
                    raise AssertionError('Native atomic locale merge missing')
                bootstrap = Path(tmp) / 'native_translation_merge.sql'
                bootstrap.write_text(merge.group())
                args += ['-v', f'native_translation_merge={bootstrap}']
            if fixture == 'review_nonfixed_venue_reconciliation.sql':
                migrations = Path(__file__).parents[2] / 'migrations'
                native = []
                for filename, name in [
                    ('99991796153600_event_no_fixed_venue.sql', 'event_location_label_kind'),
                    ('99991796153600_event_no_fixed_venue.sql', 'reconcile_event_no_fixed_venue'),
                    ('99991797262009_review_completed_venue_cases.sql', 'reconcile_completed_venue_review_cases'),
                    ('99991797263000_review_completed_source_cases.sql', 'reconcile_completed_record_cases'),
                ]:
                    source = (migrations / filename).read_text()
                    function = source.index(f'function api_private.{name}(')
                    start = source.rfind('create ', 0, function)
                    end = source.index('$fn$;', function) + len('$fn$;')
                    native.append(source[start:end])
                bootstrap = Path(tmp) / 'native_nonfixed_venue.sql'
                bootstrap.write_text('\n'.join(native))
                args += ['-v', f'native_nonfixed_venue_functions={bootstrap}']
            if fixture == 'review_business_quality_refresh_isolation.sql':
                migrations = Path(__file__).parents[2] / 'migrations'
                args += ['-v', f'quality_refresh_alias_migration={migrations / "20261215091548_review_business_quality_refresh_isolation.sql"}']
                args += ['-v', f'quality_refresh_isolation_migration={migrations / "99991797325960_review_business_quality_refresh_isolation.sql"}']
            if fixture == 'review_canonical_business_links.sql':
                migrations = Path(__file__).parents[2] / 'migrations'
                native = []
                for filename, name in [
                    ('99991791810002_entity_location_website_sources.sql', 'inherit_primary_entity_location'),
                    ('99991791810004_entity_location_country_consistency.sql', 'sync_entity_location_to_organization'),
                ]:
                    source = (migrations / filename).read_text()
                    match = re.search(r'create or replace function public\.' + name + r'\(\)[\s\S]*?\nend \$\$;', source)
                    if match is None:
                        raise AssertionError(f'Native location trigger missing: {name}')
                    native.append(match.group())
                bootstrap = Path(tmp) / 'native_business_location.sql'
                bootstrap.write_text('\n'.join(native))
                args += ['-v', f'native_business_location_functions={bootstrap}']
            result = subprocess.run(args + ['-f', str(Path(__file__).with_name(fixture))], capture_output=True, text=True)
            if result.returncode:
                raise AssertionError(result.stderr)
            print(result.stderr.strip())
    finally:
        subprocess.run([str(PG / 'pg_ctl'), '-D', data, '-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
