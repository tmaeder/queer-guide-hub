#!/usr/bin/env python3
"""Read-only, bounded GayCities archive evidence audit. No database or crawler integration."""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import date, datetime, timedelta, timezone
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urlencode, urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request
from urllib.robotparser import RobotFileParser
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

ARCHIVE = "https://web.archive.org"
UA = "QueerGuideScraper/1.0 (+https://queer.guide/about; contact@queer.guide)"
MAX_ROWS = 20
MAX_CAPTURES = 12
MAX_REQUESTS = 80
MAX_BYTES = 2 * 1024 * 1024
MAX_MANIFEST = 512 * 1024
MAX_WINDOW_DAYS = 6 * 366
MIN_DELAY = 3
RETRIES = 3
UTC = timezone.utc
HEX = re.compile(r"[0-9a-f]{64}")
NUMERIC = re.compile(r"[1-9][0-9]{0,11}")
EVENT_PATH = re.compile(r"/events/([1-9][0-9]{0,11})(?:-[A-Za-z0-9%._~!()+,'-]+)?/?")
CDX_FIELDS = ["timestamp", "original", "statuscode", "mimetype", "digest"]
STATE_FIELDS = {
    "event_id", "numeric_id", "original", "source_sha256", "source_count", "title",
    "city", "region", "timezone", "start_utc", "end_utc", "start_precision",
    "end_precision", "public", "restricted", "sensitive", "canonical", "completed", "seo_indexable",
    "human_edited", "other_conflicts",
}


class Hold(Exception):
    def __init__(self, reason: str, status: str = "ambiguous"):
        super().__init__(reason)
        self.reason = reason
        self.status = status


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def fingerprint(value):
    return hashlib.sha256(canonical(value).encode("utf-8")).hexdigest()


def normalize(value):
    return " ".join(value.split()).casefold()


def parse_original(original, numeric_id, hosts):
    if (not isinstance(original, str) or len(original) > 2048 or any(ord(x) <= 32 or ord(x) >= 127 for x in original)
            or not isinstance(numeric_id, str) or not NUMERIC.fullmatch(numeric_id)):
        raise Hold("invalid-source-identity")
    try:
        url = urlsplit(original)
    except ValueError:
        raise Hold("invalid-source-identity") from None
    if (url.scheme not in ("http", "https") or url.netloc not in hosts
            or url.query or url.fragment or not url.hostname or url.username or url.password
            or "%" in url.netloc):
        raise Hold("source-host-or-url-not-allowlisted")
    m = EVENT_PATH.fullmatch(url.path)
    # Validate encoded slugs without rewriting the publisher original. Do not
    # admit encoded separators, delimiters, traversal or nested encoding.
    try:
        decoded = unquote(url.path, errors="strict")
    except UnicodeError:
        raise Hold("invalid-source-path") from None
    if (decoded.count("/") != url.path.count("/") or any(ch in decoded for ch in ("\\", "?", "#", "%", ".."))
            or any(ord(ch) < 32 or ord(ch) == 127 for ch in decoded)
            or not m or m.group(1) != numeric_id):
        raise Hold("invalid-source-identity")
    return url.netloc


def instant(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", value):
        raise Hold("invalid-current-instant")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if not 1900 <= parsed.year <= 2100:
            raise ValueError("outside historical clock bounds")
        return parsed
    except ValueError:
        raise Hold("invalid-current-instant") from None


def stamp(value):
    return value.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def date_only(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise Hold("invalid-window")
    try:
        parsed = date.fromisoformat(value)
        if not 1900 <= parsed.year <= 2100:
            raise ValueError("outside historical capture bounds")
        return parsed
    except ValueError:
        raise Hold("invalid-window") from None


def utc_local(wall, zone):
    """Reject ambiguous folds, gaps, and non-roundtripping wall times (even with explicit offsets)."""
    if wall.tzinfo is not None:
        raise Hold("non-naive-wall-time")
    candidates = set()
    for fold in (0, 1):
        local = wall.replace(tzinfo=zone, fold=fold)
        utc = local.astimezone(UTC)
        if utc.astimezone(zone).replace(tzinfo=None) == wall:
            candidates.add(utc)
    if len(candidates) != 1:
        raise Hold("dst-fold-or-gap")
    # Pilot policy: hold even valid clocks within one day of an offset transition.
    if (wall - timedelta(days=1)).replace(tzinfo=zone).utcoffset() != (wall + timedelta(days=1)).replace(tzinfo=zone).utcoffset():
        raise Hold("near-offset-transition")
    return next(iter(candidates))


def zone_for(current, host, metros):
    possible = [m for m in metros if normalize(m["city"]) == normalize(current["city"])
                and m["timezone"] == current["timezone"]]
    if host not in ("www.gaycities.com", "gaycities.com"):
        possible = [m for m in possible if f'{m.get("subdomain")}.gaycities.com' == host]
    if len(possible) != 1:
        raise Hold("unverified-metro-zone")
    try:
        return ZoneInfo(current["timezone"])
    except (ValueError, ZoneInfoNotFoundError):
        raise Hold("invalid-zone") from None


def validate_row(row, metros):
    if not isinstance(row, dict) or set(row) != {"expected_fingerprint", "current", "from", "to"}:
        raise Hold("invalid-manifest-row")
    current = row["current"]
    if not isinstance(current, dict) or set(current) != STATE_FIELDS:
        raise Hold("invalid-current-fields")
    if row["expected_fingerprint"] != fingerprint(current):
        raise Hold("current-fingerprint-mismatch", "stale/human-edit")
    if (current["public"] is not True or current["restricted"] is not False or current["sensitive"] is not False
            or current["canonical"] is not True or current["completed"] is not True
            or current["seo_indexable"] is not False):
        raise Hold("outside-public-historical-scope")
    if (type(current["source_count"]) is not int or current["source_count"] != 1
            or type(current["other_conflicts"]) is not bool or type(current["human_edited"]) is not bool
            or current["other_conflicts"]):
        raise Hold("preexisting-conflict", "stale/human-edit")
    for field in ("event_id", "title", "city", "region", "timezone"):
        if not isinstance(current[field], str) or not current[field].strip() or len(current[field]) > 500:
            raise Hold("invalid-current-fields")
    if not re.fullmatch(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", current["event_id"]):
        raise Hold("invalid-event-id")
    if not isinstance(current["source_sha256"], str) or not HEX.fullmatch(current["source_sha256"]):
        raise Hold("invalid-source-fingerprint")
    if current["start_precision"] != "minute" or current["end_precision"] != "minute":
        raise Hold("current-bound-precision-uncertain")
    start = instant(current["start_utc"])
    end = instant(current["end_utc"])
    if end <= start:
        raise Hold("current-bound-order")
    hosts = {"gaycities.com", "www.gaycities.com"} | {
        f'{m["subdomain"]}.gaycities.com' for m in metros if m.get("subdomain")
    }
    host = parse_original(current["original"], current["numeric_id"], hosts)
    zone = zone_for(current, host, metros)
    a, b = date_only(row["from"]), date_only(row["to"])
    event_day = start.astimezone(zone).date()
    if (not a <= b or (b - a).days > MAX_WINDOW_DAYS
            or a < event_day - timedelta(days=730) or b > event_day + timedelta(days=MAX_WINDOW_DAYS)
            or b < event_day):
        raise Hold("window-outside-event-era")
    return current, zone, a, b


class ArchivePage(HTMLParser):
    """Read only the known event title, .subinfo, canonical identity and Event JSON-LD."""
    VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.subinfo = []
        self.titles = []
        self.header_titles = []
        self.og_titles = []
        self.identities = []
        self.jsonld = []
        self.blocked = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        classes = set((a.get("class") or "").split())
        if tag == "meta" and a.get("property") == "og:title" and a.get("content"):
            self.og_titles.append(a["content"])
        if tag == "meta" and a.get("property") == "og:url" and a.get("content"):
            self.identities.append(a["content"])
        if tag == "link" and "canonical" in (a.get("rel") or "").split() and a.get("href"):
            self.identities.append(a["href"])
        if (a.get("id") in {"captcha", "challenge-form"} or
                "g-recaptcha" in classes or (tag == "form" and "login" in (a.get("action") or "").lower())):
            self.blocked = True
        if tag in self.VOID:
            return
        scope = self.stack[-1][1] if self.stack else None
        if a.get("id") == "event-header":
            scope = "event"
        elif scope == "event" and "profile-top-L" in classes:
            scope = "header"
        elif scope in ("event", "header") and "subinfo" in classes:
            scope = "subinfo"
            self.subinfo.append([])
        elif tag == "title":
            scope = "title"
            self.titles.append([])
        elif tag == "script" and a.get("type") == "application/ld+json":
            scope = "jsonld"
            self.jsonld.append([])
        elif tag in ("script", "style"):
            scope = None
        self.stack.append((tag, scope))

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in self.VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break

    def handle_data(self, data):
        if not self.stack:
            return
        tag, scope = self.stack[-1]
        if scope == "subinfo":
            self.subinfo[-1].append(data)
        elif scope == "title":
            self.titles[-1].append(data)
        elif scope == "jsonld":
            self.jsonld[-1].append(data)
        elif scope == "header" and tag in ("div", "h1") and data.strip():
            # Only direct header text, never descendants' attendee data.
            if len(self.stack) >= 2 and self.stack[-2][1] == "event":
                self.header_titles.append(data.strip())


MONTHS = {name: i for i, names in enumerate(
    ("jan january", "feb february", "mar march", "apr april", "may", "jun june",
     "jul july", "aug august", "sep sept september", "oct october", "nov november", "dec december"), 1)
    for name in names.split()}
WEEKDAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
WEEKDAY = r"(?:(?:Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?),?\s+)?"
DAY = r"([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})"
CLOCK = r"(\d{1,2})(?::(\d{2}))?\s*(am|pm)"
SCHEDULE = re.compile(r"^" + WEEKDAY + DAY + r"\s+" + CLOCK
                      + r"\s*[-–—]\s*(?:" + DAY + r"\s+)?"
                      + CLOCK + r"\s+in\s+([^,]+),\s*([^,]+)$", re.I)


def parse_day(parts):
    month, day, year = parts
    if month.lower() not in MONTHS:
        raise Hold("unrecognized-month")
    try:
        if not 1900 <= int(year) <= 2100:
            raise ValueError("outside historical capture bounds")
        return date(int(year), MONTHS[month.lower()], int(day))
    except ValueError:
        raise Hold("invalid-calendar-day") from None


def wall(day, parts):
    hour, minute, meridiem = parts
    if not 1 <= int(hour) <= 12 or minute is not None and int(minute) > 59:
        raise Hold("invalid-clock")
    return datetime(day.year, day.month, day.day, int(hour) % 12 + (12 if meridiem.lower() == "pm" else 0), int(minute or 0))


def visible_schedule(text, current, zone):
    text = " ".join(text.split())
    m = SCHEDULE.fullmatch(text)
    if not m:
        raise Hold("explicit-minute-bounds-or-city-missing")
    groups = m.groups()
    day1 = parse_day(groups[:3])
    weekday = re.match(r"^(Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?),?\s+", text, re.I)
    if weekday and weekday.group(1)[:3].lower() != WEEKDAYS[day1.weekday()]:
        raise Hold("weekday-calendar-disagreement")
    day2 = parse_day(groups[6:9]) if groups[6] else day1
    if normalize(groups[12]) != normalize(current["city"]) or normalize(groups[13]) != normalize(current["region"]):
        raise Hold("capture-city-region-mismatch")
    start, end = wall(day1, groups[3:6]), wall(day2, groups[9:12])
    start_utc, end_utc = utc_local(start, zone), utc_local(end, zone)
    if end_utc <= start_utc or end_utc - start_utc > timedelta(days=1):
        raise Hold("explicit-end-order-or-duration-uncertain")
    return (stamp(start_utc), stamp(end_utc))


def structured_bound(value, zone):
    if not isinstance(value, str) or not re.fullmatch(
            r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::00)?(?:Z|[+-]\d{2}:\d{2})?", value):
        raise Hold("structured-bound-precision-uncertain")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if not 1900 <= parsed.year <= 2100:
            raise ValueError("outside historical clock bounds")
    except ValueError:
        raise Hold("structured-bound-invalid") from None
    if parsed.tzinfo is None:
        return stamp(utc_local(parsed, zone))
    local = parsed.astimezone(zone)
    # Offset-bearing values are instants. Validate their actual local wall round-trip.
    if utc_local(local.replace(tzinfo=None), zone) != parsed.astimezone(UTC):
        raise Hold("structured-offset-zone-mismatch")
    return stamp(parsed)


def event_objects(value):
    if isinstance(value, list):
        for item in value:
            yield from event_objects(item)
    elif isinstance(value, dict):
        t = value.get("@type", [])
        if t == "Event" or isinstance(t, list) and "Event" in t:
            yield value
        if "@graph" in value:
            yield from event_objects(value["@graph"])


def event_title(value):
    value = re.sub(r"^Event:\s*", "", value, flags=re.I)
    value = re.sub(r"\s*\(Event in [^)]*\) on GayCities\s*$", "", value, flags=re.I)
    value = re.sub(r"\s*-\s*(?:Details and who's attending|dates, times, map).*$", "", value, flags=re.I)
    return normalize(value)


def extract_evidence(body, current, zone, hosts):
    try:
        page = ArchivePage()
        page.feed(body.decode("utf-8", errors="strict"))
        page.close()
    except (UnicodeError, ValueError, RecursionError):
        raise Hold("invalid-archive-html") from None
    if page.blocked or any(re.search(r"captcha|access denied|just a moment|log in", "".join(x), re.I) for x in page.titles):
        raise Hold("blocked-or-login-page", "retryable")
    titles = page.header_titles + page.og_titles + ["".join(x) for x in page.titles]
    titles = {event_title(x) for x in titles if x.strip()}
    if not titles or titles != {normalize(current["title"])}:
        raise Hold("exact-event-title-not-confirmed")
    for identity in page.identities:
        if parse_original(identity, current["numeric_id"], hosts) != urlsplit(current["original"]).netloc:
            raise Hold("capture-identity-changed")
    sub = {" ".join("".join(x).split()) for x in page.subinfo}
    if len(sub) != 1:
        raise Hold("visible-event-schedule-missing-or-conflicting")
    schedule = visible_schedule(next(iter(sub)), current, zone)
    for items in page.jsonld:
        try:
            objects = list(event_objects(json.loads("".join(items))))
        except (ValueError, RecursionError):
            raise Hold("structured-event-parse-uncertain") from None
        for obj in objects:
            if normalize(str(obj.get("name", ""))) != normalize(current["title"]):
                raise Hold("structured-event-identity-mismatch")
            if obj.get("url") and parse_original(obj["url"], current["numeric_id"], hosts) != urlsplit(current["original"]).netloc:
                raise Hold("structured-event-url-mismatch")
            if (structured_bound(obj.get("startDate"), zone), structured_bound(obj.get("endDate"), zone)) != schedule:
                raise Hold("visible-vs-structured-schedule-disagreement")
    return schedule


def cdx_url(original, a, b):
    return ARCHIVE + "/cdx/search/cdx?" + urlencode({
        "url": original, "matchType": "exact", "from": a.strftime("%Y%m%d"),
        "to": b.strftime("%Y%m%d"), "output": "json", "fl": ",".join(CDX_FIELDS),
        "limit": str(MAX_CAPTURES + 1),
    })


def captures(body, original, a, b):
    try:
        rows = json.loads(body)
    except (ValueError, UnicodeError):
        raise Hold("cdx-invalid-response", "retryable") from None
    if rows == [] or rows == [CDX_FIELDS]:
        return []
    if not isinstance(rows, list) or not rows or rows[0] != CDX_FIELDS:
        raise Hold("cdx-invalid-response", "retryable")
    if len(rows) - 1 > MAX_CAPTURES:
        raise Hold("capture-bound-exceeded")
    result = []
    for row in rows[1:]:
        if not isinstance(row, list) or len(row) != len(CDX_FIELDS) or not all(isinstance(x, str) for x in row):
            raise Hold("cdx-invalid-row", "retryable")
        ts, url, status, mime, digest = row
        if url != original:
            raise Hold("cdx-original-mismatch")
        try:
            d = datetime.strptime(ts, "%Y%m%d%H%M%S").date()
        except ValueError:
            raise Hold("cdx-invalid-timestamp") from None
        if len(ts) != 14 or not a <= d <= b:
            raise Hold("cdx-capture-outside-window")
        if (not re.fullmatch(r"(?:\d{3}|-)", status)
                or not re.fullmatch(r"[a-zA-Z0-9.+/-]{1,80}", mime)
                or not re.fullmatch(r"(?:[A-Z2-7]{32}|-)", digest)):
            raise Hold("cdx-malformed-capture-metadata")
        result.append(tuple(row))
    if len(set(result)) != len(result):
        raise Hold("cdx-duplicate-records")
    return sorted(result)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def transport(url):
    """Return status, final URL, headers, bounded bytes. Never follow redirects."""
    if not url.startswith(ARCHIVE + "/"):
        raise Hold("archive-host-not-allowlisted")
    try:
        with build_opener(NoRedirect()).open(Request(url, headers={"User-Agent": UA}), timeout=25) as res:
            data = res.read(MAX_BYTES + 1)
            return res.status, res.geturl(), res.headers, data
    except HTTPError as exc:
        status, final, headers = exc.code, exc.geturl(), exc.headers
        exc.close()
        return status, final, headers, b""
    except (URLError, TimeoutError, OSError):
        raise Hold("archive-network-error", "retryable") from None


class ArchiveClient:
    def __init__(self, request=transport, sleep=time.sleep):
        self.request = request
        self.sleep = sleep
        self.delay = MIN_DELAY
        self.robots = None
        self.stopped = False
        self.cache = {}
        self.attempts = Counter()

    def get(self, url, *, robots=False):
        if self.stopped:
            raise Hold("archive-session-blocked", "retryable")
        if not robots:
            if self.robots is None:
                data = self.get(ARCHIVE + "/robots.txt", robots=True)
                rp = RobotFileParser()
                try:
                    robots_text = data.decode("utf-8", errors="strict")
                    if "<html" in robots_text.lower() or "<!doctype" in robots_text.lower():
                        raise Hold("robots-not-plain-text", "retryable")
                    rp.parse(robots_text.splitlines())
                except UnicodeError:
                    raise Hold("robots-unreadable", "retryable") from None
                self.robots = rp
                self.delay = max(MIN_DELAY, rp.crawl_delay(UA) or rp.crawl_delay("*") or 0)
                if self.delay > 60:
                    self.stopped = True
                    raise Hold("robots-delay-exceeds-budget", "retryable")
            if not self.robots.can_fetch(UA, url):
                raise Hold("robots-disallow", "retryable")
        for attempt in range(RETRIES):
            if sum(self.attempts.values()) >= MAX_REQUESTS:
                self.stopped = True
                raise Hold("archive-request-budget-exhausted", "retryable")
            self.sleep(self.delay)
            self.attempts["robots" if robots else "archive"] += 1
            try:
                status, final, headers, data = self.request(url)
            except Hold as exc:
                if exc.status != "retryable" or attempt == RETRIES - 1:
                    raise
                self.sleep(2 ** (attempt + 1))
                continue
            if 300 <= status < 400 or final != url:
                raise Hold("archive-replay-redirect-or-final-url-changed")
            if status in (401, 403, 451):
                self.stopped = True
                raise Hold("archive-access-blocked", "retryable")
            if status == 429 or 500 <= status <= 599:
                retry_after = headers.get("Retry-After", "")
                if retry_after and not retry_after.isdigit():
                    # HTTP-date can be arbitrarily far away; do not guess a shorter delay.
                    self.stopped = True
                    raise Hold("archive-retry-after-needs-later-run", "retryable")
                delay = max(2 ** (attempt + 1), int(retry_after or 0))
                if delay > 60 or attempt == RETRIES - 1:
                    self.stopped = True
                    raise Hold("archive-rate-limit-or-service-unavailable", "retryable")
                self.sleep(delay)
                continue
            if status != 200:
                raise Hold("archive-http-not-200", "retryable" if robots else "ambiguous")
            if len(data) > MAX_BYTES:
                raise Hold("archive-body-too-large")
            return data
        raise Hold("archive-retry-budget-exhausted", "retryable")

    def capture_evidence(self, capture, current, zone, hosts):
        ts, original, status, mime, digest = capture
        if status != "200" or mime != "text/html" or digest == "-":
            raise Hold("capture-candidate-not-public-html")
        replay = ARCHIVE + f"/web/{ts}id_/{original}"
        key = (replay, digest, current["source_sha256"], current["title"],
               current["city"], current["region"], current["timezone"])
        if key not in self.cache:
            body = self.get(replay)
            schedule = extract_evidence(body, current, zone, hosts)
            # Cache only the event schedule and proof, never the page.
            self.cache[key] = {
                "timestamp": ts, "original": original, "http_status": status, "mimetype": mime,
                "archive_digest": digest, "final_replay_url": replay,
                "body_sha256": hashlib.sha256(body).hexdigest(),
                "start_utc": schedule[0], "end_utc": schedule[1],
                "start_local": instant(schedule[0]).astimezone(zone).isoformat(timespec="minutes"),
                "end_local": instant(schedule[1]).astimezone(zone).isoformat(timespec="minutes"),
                "title": current["title"], "city": current["city"], "region": current["region"],
                "timezone": current["timezone"], "precision": "minute", "status": "verified",
            }
        return self.cache[key]


def audit_row(row, metros, client):
    # Never echo arbitrary manifest contents. Emit only validated ID/fingerprints and event evidence.
    result = {"status": "ambiguous", "reason": "invalid-manifest-row"}
    if isinstance(row, dict) and isinstance(row.get("current"), dict):
        identity = row["current"].get("event_id")
        if isinstance(identity, str) and re.fullmatch(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", identity):
            result["event_id"] = identity
    try:
        current, zone, a, b = validate_row(row, metros)
        result.update(event_id=current["event_id"], source_sha256=current["source_sha256"],
                      current_fingerprint=row["expected_fingerprint"], captures=[])
        hosts = {"gaycities.com", "www.gaycities.com"} | {
            f'{m["subdomain"]}.gaycities.com' for m in metros if m.get("subdomain")
        }
        records = captures(client.get(cdx_url(current["original"], a, b)), current["original"], a, b)
        if not records:
            raise Hold("no-exact-cdx-capture-in-window", "no-capture")
        schedules, failures = set(), []
        for capture in records:
            try:
                evidence = client.capture_evidence(capture, current, zone, hosts)
                result["captures"].append(evidence)
                schedules.add((evidence["start_utc"], evidence["end_utc"]))
            except Hold as exc:
                failures.append(exc)
                ts, original, status, mime, digest = capture
                result["captures"].append({
                    "timestamp": ts, "original": original, "http_status": status,
                    "mimetype": mime, "archive_digest": digest,
                    "requested_replay_url": ARCHIVE + f"/web/{ts}id_/{original}",
                    "status": exc.status, "reason": exc.reason,
                })
        if failures:
            if any(e.status == "retryable" for e in failures):
                raise Hold("at-least-one-capture-retryable", "retryable")
            raise Hold("at-least-one-capture-ambiguous:" + ",".join(sorted({e.reason for e in failures})))
        if len(schedules) != 1:
            raise Hold("capture-schedule-disagreement")
        start, end = next(iter(schedules))
        if (start, end) == (current["start_utc"], current["end_utc"]):
            result.update(status="already-correct", reason="all-captures-agree-with-current")
        elif current["human_edited"]:
            raise Hold("human-edited-current-schedule", "stale/human-edit")
        else:
            current_day = instant(current["start_utc"]).astimezone(zone).date()
            proposed_day = instant(start).astimezone(zone).date()
            if current_day != proposed_day:
                raise Hold("proposed-local-date-changed")
            result.update(status="confirmed-candidate", reason="all-bounded-captures-agree",
                          proposed={"start_utc": start, "end_utc": end,
                                    "start_precision": "minute", "end_precision": "minute",
                                    "timezone": current["timezone"]})
        return result
    except Hold as exc:
        result.update(status=exc.status, reason=exc.reason)
        return result


def audit(manifest, metros, client):
    if not isinstance(manifest, dict) or set(manifest) != {"version", "rows"} or manifest["version"] != 1:
        raise ValueError("expected manifest version 1 and rows")
    rows = manifest["rows"]
    if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_ROWS:
        raise ValueError(f"manifest requires 1–{MAX_ROWS} rows")
    ids = [(r.get("current") or {}).get("event_id") for r in rows
           if isinstance(r, dict) and isinstance(r.get("current"), dict)]
    if len(set(x for x in ids if isinstance(x, str))) != len(ids):
        raise ValueError("duplicate or invalid event IDs")
    numeric_ids = [(r["current"].get("numeric_id")) for r in rows
                   if isinstance(r, dict) and isinstance(r.get("current"), dict)]
    if len(set(x for x in numeric_ids if isinstance(x, str))) != len(numeric_ids):
        raise ValueError("duplicate or invalid publisher numeric IDs")
    results = [audit_row(row, metros, client) for row in rows]
    counts = dict(sorted(Counter(row["status"] for row in results).items()))
    return {"version": 1, "read_only": True, "manifest_sha256": fingerprint(manifest),
            "counts": counts, "rows": results}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path, help="local bounded staff-export JSON; never committed")
    args = parser.parse_args()
    try:
        with args.manifest.open("rb") as file:
            data = file.read(MAX_MANIFEST + 1)
        if len(data) > MAX_MANIFEST:
            raise ValueError("manifest exceeds size limit")
        metros = json.loads((Path(__file__).resolve().parent.parent / "src/sources/gaycities/metros.json").read_text())
        report = audit(json.loads(data), metros, ArchiveClient())
    except (OSError, ValueError, TypeError):
        # Do not echo source URLs, malformed inputs, or request errors.
        print("Audit input failed validation; consult manifest specification.", file=sys.stderr)
        return 2
    print(json.dumps(report, ensure_ascii=False, sort_keys=True, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
