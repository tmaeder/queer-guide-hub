"""Offline tests: python3 -B -m unittest discover -s scraper/scripts -p 'test_gaycities_archive_audit.py'."""
import copy
from datetime import date, datetime
import hashlib
import json
import unittest
from zoneinfo import ZoneInfo

import gaycities_archive_audit as audit

METROS = [{"subdomain": "sanfrancisco", "city": "San Francisco", "timezone": "America/Los_Angeles"}]
ORIGINAL = "http://sanfrancisco.gaycities.com/events/123-synthetic"
TS = "20150919165517"
TS2 = "20150919165518"
DIGEST = "JFCB4C7XFRA6YNESN3DYM6WP2TPEUAG7"
TITLE = "Synthetic Public Reading"
ZONE = ZoneInfo("America/Los_Angeles")
ROBOTS = "User-agent: *\nAllow: /\n"
CDX = lambda ts=TS, original=ORIGINAL: [ts, original, "200", "text/html", DIGEST]


def row(start="2011-10-14T18:00:00Z", end="2011-10-14T21:00:00Z", **changes):
    state = dict(event_id="a1234567-ab12-4abc-8abc-a123456789ab", numeric_id="123", original=ORIGINAL,
                 source_sha256="a"*64, source_count=1, title=TITLE, city="San Francisco",
                 region="California", timezone="America/Los_Angeles",
                 start_utc=start, end_utc=end, start_precision="minute", end_precision="minute",
                 public=True, restricted=False, sensitive=False, canonical=True, completed=True, seo_indexable=False,
                 human_edited=False, other_conflicts=False)
    state.update(changes)
    return dict(current=state, expected_fingerprint=audit.fingerprint(state), **{"from":"2011-10-01","to":"2015-12-31"})


def html(schedule="Friday Oct 14, 2011 6:00pm-9:00pm in San Francisco, California", *, title=TITLE,
         canonical=ORIGINAL, structured=None):
    s = f'<html><head><title>Event: {title}</title><link rel="canonical" href="{canonical}">'
    if structured is not None:
        s += '<script type="application/ld+json">' + json.dumps(structured) + '</script>'
    s += f'</head><body><div id="event-header"><div class="profile-top-L">{title}<div class="subinfo">{schedule}</div></div></div>'
    s += '<div class="attendance">DO-NOT-EMIT-PROFILE</div></body></html>'
    return s.encode()


class Fake:
    def __init__(self, rows=None, bodies=None, robots=ROBOTS, overrides=None):
        self.rows = [CDX()] if rows is None else rows
        self.bodies = {TS: html()} if bodies is None else bodies
        self.robots = robots
        self.overrides = list(overrides or [])
        self.urls = []
        self.sleeps = []

    def request(self, url):
        self.urls.append(url)
        if url.endswith("/robots.txt"):
            return 200, url, {}, self.robots.encode()
        if self.overrides:
            status, headers, data = self.overrides.pop(0)
            return status, url, headers, data
        if "/cdx/" in url:
            return 200, url, {}, json.dumps([audit.CDX_FIELDS]+self.rows).encode()
        for ts, body in self.bodies.items():
            if f"/{ts}id_/" in url:
                if isinstance(body, tuple):
                    status, final = body
                    return status, final, {}, b""
                return 200, url, {}, body
        raise AssertionError("unexpected request")

    def client(self):
        return audit.ArchiveClient(self.request, self.sleeps.append)


class AuditTests(unittest.TestCase):
    def run_row(self, fixture=None, **kwargs):
        fake = Fake(**kwargs)
        report = audit.audit({"version": 1, "rows": [fixture or row()]}, METROS, fake.client())
        return report["rows"][0], fake

    def test_confirmed_candidate_has_exact_proof_no_html(self):
        result, fake = self.run_row()
        self.assertEqual(result["status"], "confirmed-candidate")
        self.assertEqual(result["proposed"]["start_utc"], "2011-10-15T01:00:00Z")
        self.assertEqual(result["proposed"]["end_utc"], "2011-10-15T04:00:00Z")
        self.assertEqual(result["captures"][0]["body_sha256"], hashlib.sha256(html()).hexdigest())
        self.assertEqual(result["captures"][0]["final_replay_url"], audit.ARCHIVE+f"/web/{TS}id_/{ORIGINAL}")
        self.assertNotIn("DO-NOT-EMIT", str(result))
        self.assertNotIn("collapse", fake.urls[1])
        self.assertIn("matchType=exact", fake.urls[1])
        self.assertTrue(all(s >= audit.MIN_DELAY for s in fake.sleeps))

    def test_all_captures_compared_even_equal_digest(self):
        result, fake = self.run_row(rows=[CDX(TS2), CDX()], bodies={TS:html(), TS2:html()})
        self.assertEqual(result["status"], "confirmed-candidate")
        self.assertEqual([c["timestamp"] for c in result["captures"]], [TS, TS2])
        self.assertEqual(len(fake.urls), 4)

    def test_disagreement(self):
        result, _ = self.run_row(rows=[CDX(), CDX(TS2)], bodies={
            TS:html(), TS2:html("Oct 14, 2011 6:30pm-9:00pm in San Francisco, California")})
        self.assertEqual(result["status"], "ambiguous")
        self.assertEqual(result["reason"], "capture-schedule-disagreement")
        self.assertNotIn("proposed", result)

    def test_replay_redirect(self):
        result, _ = self.run_row(bodies={TS:(302, audit.ARCHIVE+"/web/other")})
        self.assertEqual(result["status"], "ambiguous")
        self.assertIn("redirect", result["reason"])

    def test_wrong_identity(self):
        result, _ = self.run_row(bodies={TS:html(canonical=ORIGINAL.replace("123-", "124-"))})
        self.assertEqual(result["status"], "ambiguous")

    def test_wrong_title(self):
        result, _ = self.run_row(bodies={TS:html(title="Other Public Reading")})
        self.assertEqual(result["status"], "ambiguous")

    def test_wrong_city(self):
        result, _ = self.run_row(bodies={TS:html("Oct 14, 2011 6pm-9pm in Oakland, California")})
        self.assertEqual(result["status"], "ambiguous")

    def test_encoded_path_and_url_size_hold_without_network(self):
        for original in (ORIGINAL+"%2fother", ORIGINAL+"%2e%2e", ORIGINAL+"%255c",
                         ORIGINAL+"%3fother", ORIGINAL+"a"*2048, ORIGINAL+"%zz"):
            with self.subTest(original=original[:80]):
                result, fake = self.run_row(row(original=original))
                self.assertEqual(result["status"], "ambiguous")
                self.assertEqual(fake.urls, [])

    def test_no_capture(self):
        result, _ = self.run_row(rows=[])
        self.assertEqual(result["status"], "no-capture")

    def test_non_html_capture(self):
        r = CDX()
        r[3] = "warc/revisit"
        result, _ = self.run_row(rows=[r])
        self.assertEqual(result["status"], "ambiguous")
        self.assertEqual(result["captures"][0]["mimetype"], "warc/revisit")
        self.assertNotIn("body_sha256", result["captures"][0])

    def test_exact_original_mismatch(self):
        result, _ = self.run_row(rows=[CDX(original=ORIGINAL.replace("http:", "https:"))])
        self.assertEqual(result["status"], "ambiguous")

    def test_precision_date_only_missing_end(self):
        for schedule in ("Oct 14, 2011 in San Francisco, California",
                         "Oct 14, 2011 6:00pm in San Francisco, California",
                         "Oct 14, 2011 6:00pm-12:00am in San Francisco, California"):
            with self.subTest(schedule=schedule):
                result, _ = self.run_row(bodies={TS:html(schedule)})
                self.assertEqual(result["status"], "ambiguous")

    def test_explicit_midnight_next_day(self):
        result, _ = self.run_row(bodies={TS:html("Oct 14, 2011 11:00pm-Oct 15, 2011 12:00am in San Francisco, California")})
        self.assertEqual(result["status"], "confirmed-candidate")
        self.assertEqual(result["proposed"]["end_utc"], "2011-10-15T07:00:00Z")

    def test_offset_structured_agrees_or_conflicts(self):
        obj = {"@type":"Event","name":TITLE,"url":ORIGINAL,
               "startDate":"2011-10-14T18:00:00-07:00","endDate":"2011-10-15T04:00:00Z"}
        result, _ = self.run_row(bodies={TS:html(structured=obj)})
        self.assertEqual(result["status"], "confirmed-candidate")
        obj["startDate"] = "2011-10-14T18:00:00-08:00"
        result, _ = self.run_row(bodies={TS:html(structured=obj)})
        self.assertEqual(result["status"], "ambiguous")
        obj["startDate"] = "2011-10-14"
        result, _ = self.run_row(bodies={TS:html(structured=obj)})
        self.assertEqual(result["status"], "ambiguous")

    def test_dst_folds_gaps_and_midnight(self):
        for wall in (datetime(2011,3,13,2,30), datetime(2011,11,6,1,30), datetime(2011,3,12,12)):
            with self.assertRaises(audit.Hold):
                audit.utc_local(wall, ZONE)
        self.assertEqual(audit.stamp(audit.utc_local(datetime(2011,10,14), ZONE)), "2011-10-14T07:00:00Z")

    def test_fingerprint_and_human_edit(self):
        fixture = row()
        fixture["current"]["title"] = "edited"
        result, fake = self.run_row(fixture)
        self.assertEqual(result["status"], "stale/human-edit")
        self.assertEqual(fake.urls, [])
        result, _ = self.run_row(row(human_edited=True))
        self.assertEqual(result["status"], "stale/human-edit")

    def test_no_network_for_nonpublic_restricted_conflicts(self):
        for changes in ({"public":False}, {"restricted":True}, {"sensitive":True}, {"canonical":False},
                        {"other_conflicts":True}, {"source_count":2}, {"seo_indexable":True},
                        {"original":"https://not-gaycities.example/events/123-synthetic"},
                        {"original":"https://sanfrancisco.gaycities.com/events/124-synthetic"}):
            with self.subTest(changes=changes):
                result, fake = self.run_row(row(**changes))
                self.assertNotEqual(result["status"], "confirmed-candidate")
                self.assertEqual(fake.urls, [])

    def test_ten_control_clock_windows_noop(self):
        # Synthetic city/title/source identity with the ten pilot's verified local bounds.
        # Never assert a real archive result without a fresh staff-export + exact replay.
        controls = [
            ("2011-02-19","3:00pm","4:00pm","2011-02-19T23:00:00Z","2011-02-20T00:00:00Z"),
            ("2011-03-29","6:30pm","7:30pm","2011-03-30T01:30:00Z","2011-03-30T02:30:00Z"),
            ("2011-02-08","7:30pm","8:30pm","2011-02-09T03:30:00Z","2011-02-09T04:30:00Z"),
            ("2011-03-05","3:00pm","4:00pm","2011-03-05T23:00:00Z","2011-03-06T00:00:00Z"),
            ("2011-10-14","6:00pm","9:00pm","2011-10-15T01:00:00Z","2011-10-15T04:00:00Z"),
            ("2012-07-09","5:00pm","8:00pm","2012-07-10T00:00:00Z","2012-07-10T03:00:00Z"),
            ("2012-08-01","9:00am","11:00am","2012-08-01T16:00:00Z","2012-08-01T18:00:00Z"),
            ("2012-09-05","7:30pm","10:30pm","2012-09-06T02:30:00Z","2012-09-06T05:30:00Z"),
            ("2012-10-30","7:30pm","9:00pm","2012-10-31T02:30:00Z","2012-10-31T04:00:00Z"),
            ("2013-01-17","7:30pm","10:30pm","2013-01-18T03:30:00Z","2013-01-18T06:30:00Z"),
        ]
        for day, start, end, start_utc, end_utc in controls:
            d=date.fromisoformat(day)
            schedule=f"{d.strftime('%b')} {d.day}, {d.year} {start}-{end} in San Francisco, California"
            fixture=row(start=start_utc,end=end_utc,human_edited=True)
            fixture["from"]=day
            result, _ = self.run_row(fixture, bodies={TS:html(schedule)})
            self.assertEqual(result["status"], "already-correct", day)

    def test_limits(self):
        result, fake = self.run_row(rows=[CDX(str(20150919165500+i)) for i in range(audit.MAX_CAPTURES+1)])
        self.assertEqual(result["reason"], "capture-bound-exceeded")
        self.assertEqual(len(fake.urls), 2)
        with self.assertRaises(ValueError):
            audit.audit({"version":1,"rows":[row()]*(audit.MAX_ROWS+1)}, METROS, Fake().client())
        fixture=row()
        fixture["to"]="2025-01-01"
        result, fake=self.run_row(fixture)
        self.assertEqual(fake.urls, [])

    def test_duplicate_publisher_ids_fail_manifest_before_network(self):
        fake=Fake()
        second=row(event_id="b1234567-ab12-4abc-8abc-a123456789ab")
        with self.assertRaises(ValueError):
            audit.audit({"version":1,"rows":[row(),second]}, METROS, fake.client())
        self.assertEqual(fake.urls, [])

    def test_partial_capture_failure_holds_even_with_good_capture(self):
        r=CDX(TS2)
        r[2]="302"
        result, _=self.run_row(rows=[CDX(),r])
        self.assertEqual(result["status"],"ambiguous")
        self.assertEqual(len(result["captures"]),2)
        self.assertEqual(result["captures"][0]["status"],"verified")
        self.assertEqual(result["captures"][1]["status"],"ambiguous")
        self.assertNotIn("proposed",result)

    def test_wrong_weekday_and_global_request_budget(self):
        result, _ = self.run_row(bodies={TS:html("Monday Oct 14, 2011 6pm-9pm in San Francisco, California")})
        self.assertEqual(result["status"], "ambiguous")
        fake = Fake()
        client = fake.client()
        client.attempts["archive"] = audit.MAX_REQUESTS
        result = audit.audit_row(row(), METROS, client)
        self.assertEqual(result["status"], "retryable")
        self.assertEqual(fake.urls, [])

    def test_rate_limit_retry_and_robots(self):
        result, fake=self.run_row(overrides=[(429,{"Retry-After":"7"},b"")])
        self.assertEqual(result["status"],"confirmed-candidate")
        self.assertIn(7,fake.sleeps)
        result, _=self.run_row(overrides=[(429,{"Retry-After":"9999"},b"")])
        self.assertEqual(result["status"],"retryable")
        result, fake=self.run_row(robots="User-agent: *\nDisallow: /\n")
        self.assertEqual(result["status"],"retryable")
        self.assertEqual(len(fake.urls),1)

    def test_cache_only_evidence_and_deterministic(self):
        fake=Fake()
        client=fake.client()
        manifest={"version":1,"rows":[row()]}
        a=audit.audit(manifest,METROS,client)
        b=audit.audit(manifest,METROS,client)
        self.assertEqual(a,b)
        self.assertEqual(len([u for u in fake.urls if "id_/" in u]),1)
        self.assertNotIn("DO-NOT-EMIT", str(client.cache))


if __name__ == "__main__":
    unittest.main()
