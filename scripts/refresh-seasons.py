#!/usr/bin/env python3
"""
Refresh offered seasons (`offered` / `offeredSource` / `offeredYear`) from
PUBLIC UCLA sources. Companion to refresh-catalog-data.py, which cannot do
this: the General Catalog does not list term offerings.

Two confidence levels, encoded per course (see docs/DATA_SCHEMA.md):
- "tentative-schedule": department/OASA tentative term-offerings pages for
  one academic year (Samueli departments + Engineering school-wide via
  seasoasa.ucla.edu, plus Chemistry and Mathematics department pages).
  One bulk page per department — never per-course fetches.
- "historical-pattern": for subjects with no tentative page (Physics, Life
  Sciences, Statistics, EPS SCI, Environment, MIMG, Neuroscience), the union
  of seasons in which the course actually appears in the public Schedule of
  Classes over a recent term window. A pattern, NOT a guarantee.

Rules that keep this honest:
- A course listed with no seasons (explicitly "not offered" that year), or
  absent from its department's tentative page, does NOT get invented
  seasons: previously known seasons are kept but downgraded to
  "historical-pattern"; otherwise `offered` stays null (unknown, no warning).
- Schedule of Classes subject pages paginate at 25 courses and only the
  first page is parsed. Absence is only treated as evidence for courses
  whose catalog number sorts within that first page; a season is only
  ruled out when the course is absent-within-range in every term of that
  season in the window. Otherwise the course stays unknown.
- Struck-through (<del>) seasons on tentative pages are cancellations and
  do not count.

This script is UNOFFICIAL and not affiliated with UCLA. Be a good citizen:
- cache-first: pages are cached in .catalog-cache/seasons/ (gitignored) and
  only fetched when missing (use --refetch to force);
- throttled: one request at a time with --delay seconds between fetches
  (default 1.5s); a full cold run is ~45 bulk pages;
- stops immediately on HTTP 429/529 (rate limit) instead of retrying, and
  applies nothing unless every source page was fetched and parsed;
- respects UCLA site terms — do not lower the delay or parallelize.

Usage:
  python3 scripts/refresh-seasons.py             # dry-run report
  python3 scripts/refresh-seasons.py --apply     # update data files
  python3 scripts/refresh-seasons.py --apply --tentative-year 2027-2028 \
      --soc-terms 26F,27W,27S,27F,28W            # next academic year

After applying, run: npm run validate-data && npm test
"""
import argparse
import datetime
import glob
import gzip
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

SEASON_ORDER = ["Fall", "Winter", "Spring", "Summer"]

# (cache key, planner subject, url, source label)
TENTATIVE_PAGES = [
    ("oasa-engr", "ENGR", "https://www.seasoasa.ucla.edu/engr-courses/",
     "SEAS OASA Engineering school-wide course term offerings"),
    ("oasa-bioengr", "BIOENGR", "https://www.seasoasa.ucla.edu/be-term-offerings/",
     "SEAS OASA Bioengineering course term offerings"),
    ("oasa-chengr", "CH ENGR", "https://www.seasoasa.ucla.edu/course-term-offerings/",
     "SEAS OASA Chemical Engineering course term offerings"),
    ("oasa-cee", "C&EE", "https://www.seasoasa.ucla.edu/civil-term-offerings/",
     "SEAS OASA Civil and Environmental Engineering course term offerings"),
    ("oasa-cs", "CS", "https://www.seasoasa.ucla.edu/cs-tentative-offerings/",
     "SEAS OASA Computer Science tentative course offerings"),
    ("oasa-ece", "ECE", "https://www.seasoasa.ucla.edu/ee-course-term-offerings/",
     "SEAS OASA Electrical and Computer Engineering course term offerings"),
    ("oasa-matsci", "MAT SCI",
     "https://www.seasoasa.ucla.edu/materials-science-and-engineering-course-offerings/",
     "SEAS OASA Materials Science and Engineering course term offerings"),
    ("oasa-mae", "MECH&AE", "https://www.seasoasa.ucla.edu/mae-course-term-offerings/",
     "SEAS OASA Mechanical and Aerospace Engineering course term offerings"),
    ("chem", "CHEM",
     "https://www.chemistry.ucla.edu/undergraduate/student-resources/tentative-course-offerings/",
     "UCLA Chemistry tentative course offerings"),
    ("math", "MATH", "https://www.math.ucla.edu/ugrad/courses",
     "UCLA Mathematics undergraduate tentative schedule"),
]

# Subjects with no department tentative page: Schedule of Classes history.
# Planner subject -> Schedule of Classes subject-area code.
HISTORICAL_SUBJECTS = {
    "PHYSICS": "PHYSICS",
    "LIFESCI": "LIFESCI",
    "STATS": "STATS",
    "EPS SCI": "EPS SCI",
    "ENVIRON": "ENVIRON",
    "MIMG": "MIMG",
    "NEUROSC": "NEUROSC",
}
SOC_SOURCE = {
    "label": "UCLA Schedule of Classes (public, recent terms; historical pattern only)",
    "url": "https://sa.ucla.edu/ro/Public/SOC",
}

# Explicitly cross-listed identical courses whose seasons are the union of
# both listings (C&EE M20 is cross-listed with MECH&AE M20; each department
# page only shows its own enrollment terms).
ALIASES = {"C&EE M20": "MECH&AE M20", "MECH&AE M20": "C&EE M20"}

COURSE_NUM = r"[A-Z]{0,2}\d+[A-Z]{0,3}"


def fetch(url, cache_file, delay, refetch):
    """Cache-first throttled GET. Aborts the whole run on rate limiting."""
    if os.path.exists(cache_file) and not refetch:
        return open(cache_file, encoding="utf-8", errors="replace").read()
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "ucla-course-planner data refresh "
                          "(open-source student tool; throttled, cache-first)",
            "Accept-Encoding": "gzip",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read()
            if resp.headers.get("Content-Encoding") == "gzip":
                raw = gzip.decompress(raw)
    except urllib.error.HTTPError as e:
        if e.code in (429, 529):
            print(f"HTTP {e.code} rate-limited fetching {url} — stopping, "
                  "nothing applied. Wait and re-run; cached pages are kept.",
                  file=sys.stderr)
            sys.exit(2)
        print(f"HTTP {e.code} fetching {url} — stopping, nothing applied.",
              file=sys.stderr)
        sys.exit(2)
    time.sleep(delay)
    text = raw.decode("utf-8", "replace")
    os.makedirs(os.path.dirname(cache_file), exist_ok=True)
    open(cache_file, "w", encoding="utf-8").write(text)
    return text


def clean_cell(cell_html):
    """Cell HTML -> text, with struck-through (cancelled) spans removed."""
    s = re.sub(r"<(del|s|strike)(?:\s[^>]*)?>.*?</\1>", " ", cell_html,
               flags=re.S | re.I)
    s = re.sub(r"<br[^>]*>", " ", s, flags=re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def season_of_cell(cell_text):
    """A season counts only if the cell starts with it ('— Fall' in a merged
    two-course row belongs to the other course; 'MAE' means enroll via the
    cross-listed department and is handled by ALIASES)."""
    m = re.match(r"(Fall|Winter|Spring|Summer)\b", cell_text)
    return m.group(1) if m else None


def table_rows(page_html):
    rows = []
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", page_html, re.S | re.I):
        cells = [clean_cell(c) for c in
                 re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", tr, re.S | re.I)]
        if any(cells):
            rows.append(cells)
    return rows


def parse_table_page(page_html, subject):
    """Department table -> {course_id: [seasons]} (empty list = not offered).

    Handles the observed layouts: [dept, course, F, W, S],
    [course, F, W, S], and MAE's ['', course, note, F, W, S, Summer].
    """
    out = {}
    for cells in table_rows(page_html):
        if len(cells) == 5 and re.fullmatch(r"[A-Z& ]{2,10}", cells[0]):
            dept, course_cell, season_cells = cells[0], cells[1], cells[2:5]
        elif len(cells) == 4:
            dept, course_cell, season_cells = subject, cells[0], cells[1:4]
        elif len(cells) == 7:
            dept, course_cell, season_cells = subject, cells[1], cells[3:7]
        else:
            continue
        # Course cells vary: "31A – …", "CM 114 – …", "C105/CM205A – …"
        # (cross-listed graduate number), "M20 (same as C&EE M20) – …",
        # occasionally no dash at all ("C183 Transportation …").
        m = re.match(
            rf"^(?:{re.escape(dept)}\s+)?([A-Z]{{0,2}}\s?\d+[A-Z]{{0,3}})"
            rf"(?:\s*/\s*{COURSE_NUM})?(?:\s*\([^)]*\))?"
            rf"\s*(?:[–—-]\s*|\s+(?=[A-Z])|$)", course_cell)
        if not m:
            continue
        seasons = [s for s in (season_of_cell(c) for c in season_cells) if s]
        out[f"{dept} {m.group(1).replace(' ', '')}"] = sorted(
            set(seasons), key=SEASON_ORDER.index)
    return out


def text_lines(page_html):
    s = re.sub(r"<script.*?</script>", " ", page_html, flags=re.S | re.I)
    s = re.sub(r"<style.*?</style>", " ", s, flags=re.S | re.I)
    # Keep cancellations visible so struck seasons can be excluded.
    s = re.sub(r"<(del|s|strike)(?:\s[^>]*)?>", " [[DEL]] ", s, flags=re.I)
    s = re.sub(r"</(del|s|strike)>", " [[/DEL]] ", s, flags=re.I)
    s = re.sub(r"</(tr|p|h\d|li|div)>", "\n", s, flags=re.I)
    s = re.sub(r"<br[^>]*>", "\n", s, flags=re.I)
    s = html.unescape(re.sub(r"<[^>]+>", " ", s))
    return [x for x in (re.sub(r"\s+", " ", line).strip()
                        for line in s.splitlines()) if x]


def parse_cs_page(page_html):
    """CS page is div rows, not a table: a course line, then season lines."""
    out, current = {}, None
    for line in text_lines(page_html):
        m = re.match(rf"^({COURSE_NUM})\s*[–—-]\s", line)
        if m:
            current = f"CS {m.group(1)}"
            out.setdefault(current, [])
            continue
        if current is None:
            continue
        if line.startswith("[[DEL]]"):
            continue  # cancelled season
        m = re.match(r"(Fall|Winter|Spring|Summer)\b", line)
        if m and m.group(1) not in out[current]:
            out[current].append(m.group(1))
    for seasons in out.values():
        seasons.sort(key=SEASON_ORDER.index)
    return out


def parse_math_page(page_html):
    """Math page: 'Math 31A -- title', then term codes ('26F') each followed
    by section lines. A term whose only entry is 'Cancelled' does not count."""
    out, current, term, term_has_section = {}, None, None, False

    def flush():
        if current and term and term_has_section:
            season = {"F": "Fall", "W": "Winter", "S": "Spring"}[term]
            if season not in out[current]:
                out[current].append(season)

    for line in text_lines(page_html):
        m = re.match(rf"^Math\s+({COURSE_NUM})\s*--", line)
        if m:
            flush()
            current, term, term_has_section = f"MATH {m.group(1)}", None, False
            out.setdefault(current, [])
            continue
        m = re.fullmatch(r"\d{2}([FWS])", line)
        if m and current:
            flush()
            term, term_has_section = m.group(1), False
            continue
        if current and term and line.startswith("Sec."):
            term_has_section = True
    flush()
    for seasons in out.values():
        seasons.sort(key=SEASON_ORDER.index)
    return out


def catalog_sort_key(number):
    """'31A' -> '0031A', matching Schedule of Classes title-id padding."""
    m = re.fullmatch(r"([A-Z]*)(\d+)([A-Z]*)", number)
    if not m:
        return number
    return f"{m.group(1)}{int(m.group(2)):04d}{m.group(3)}"


def parse_soc_page(page_html, soc_subject):
    """Return (set of catalog numbers present, max sort key on page, page_count)."""
    prefix = soc_subject.replace(" ", "").replace("&", "")
    numbers = []
    for title_id in re.findall(
            r'class="row-fluid class-title" id="([^"]+)"', page_html):
        if not title_id.startswith(prefix):
            continue
        padded = title_id[len(prefix):]
        m = re.fullmatch(r"([A-Z]*)(\d{4})([A-Z]*)", padded)
        if m:  # skips odd ids like MATH0019001 (course 19, section-suffixed)
            numbers.append((padded, f"{m.group(1)}{int(m.group(2))}{m.group(3)}"))
    m = re.search(r'name="pageCount"[^>]*value="(\d+)"', page_html)
    page_count = int(m.group(1)) if m else 1
    max_key = max((p for p, _ in numbers), default="")
    return {n for _, n in numbers}, max_key, page_count


def soc_url(term, soc_subject):
    params = {"t": term, "sBy": "subject", "subj": soc_subject,
              "crsCatlg": "", "catlg": "", "cls_no": "",
              "btnIsInIndex": "btn_inIndex"}
    return "https://sa.ucla.edu/ro/Public/SOC/Results?" + urllib.parse.urlencode(params)


def historical_seasons(course_id, soc_by_subject_term, terms):
    """Union of seasons the course ran in, or None if not resolvable.

    A season is ruled out only if the course was absent-within-first-page
    in every term of that season; if any season is unresolved, return None
    (unknown) rather than risk a false seasonal warning.
    """
    subject, number = course_id.rsplit(" ", 1)
    key = catalog_sort_key(number)
    found, ruled_out = set(), set()
    for season in ["Fall", "Winter", "Spring"]:
        season_terms = [t for t in terms
                        if {"F": "Fall", "W": "Winter", "S": "Spring"}[t[-1]] == season]
        if not season_terms:
            continue
        absent_everywhere = True
        for term in season_terms:
            present, max_key, page_count = soc_by_subject_term[(subject, term)]
            if number in present:
                found.add(season)
                absent_everywhere = False
            elif page_count > 1 and key > max_key:
                absent_everywhere = False  # may be on a later page: unknown
        if absent_everywhere and season not in found:
            ruled_out.add(season)
    if not found:
        return None
    if found | ruled_out != {"Fall", "Winter", "Spring"}:
        return None  # some season unresolved
    return sorted(found, key=SEASON_ORDER.index)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--apply", action="store_true", help="write data files")
    ap.add_argument("--cache", default=".catalog-cache/seasons")
    ap.add_argument("--delay", type=float, default=1.5,
                    help="seconds between fetches (do not lower)")
    ap.add_argument("--refetch", action="store_true", help="ignore cache")
    ap.add_argument("--tentative-year", default="2026-2027",
                    help="academic year the tentative pages describe")
    ap.add_argument("--soc-terms", default="25F,26W,26S,26F,27W",
                    help="Schedule of Classes terms for historical patterns "
                         "(completed/current terms only, not tentative rollovers)")
    ap.add_argument("--today", default=datetime.date.today().isoformat())
    args = ap.parse_args()
    terms = [t.strip() for t in args.soc_terms.split(",") if t.strip()]
    window = f"{terms[0]}-{terms[-1]}"
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    cache_dir = os.path.join(root, args.cache)

    # 1. Fetch + parse everything before touching any data file.
    tentative = {}   # course_id -> [seasons] (empty = explicitly not offered)
    subject_source = {}
    for key, subject, url, label in TENTATIVE_PAGES:
        page = fetch(url, os.path.join(cache_dir, key + ".html"),
                     args.delay, args.refetch)
        if key == "oasa-cs":
            parsed = parse_cs_page(page)
        elif key == "math":
            parsed = parse_math_page(page)
        else:
            parsed = parse_table_page(page, subject)
        if len(parsed) < 10:
            print(f"{key}: only {len(parsed)} courses parsed from {url} — "
                  "page layout may have changed; stopping, nothing applied.",
                  file=sys.stderr)
            sys.exit(2)
        print(f"{key}: {len(parsed)} courses on tentative page "
              f"({sum(1 for v in parsed.values() if v)} with seasons)")
        tentative.update(parsed)
        subject_source[subject] = {"label": f"{label} {args.tentative_year}",
                                   "url": url}
    for course_id, alias in ALIASES.items():
        if course_id in tentative and alias in tentative:
            tentative[course_id] = sorted(
                set(tentative[course_id]) | set(tentative[alias]),
                key=SEASON_ORDER.index)

    soc = {}
    for subject, soc_subject in HISTORICAL_SUBJECTS.items():
        for term in terms:
            cache_file = os.path.join(
                cache_dir, f"soc-{soc_subject.replace(' ', '_')}-{term}.html")
            page = fetch(soc_url(term, soc_subject), cache_file,
                         args.delay, args.refetch)
            present, max_key, page_count = parse_soc_page(page, soc_subject)
            if not present:
                print(f"WARNING: no courses parsed for {soc_subject} {term} "
                      "(subject code changed?); treating as unknown",
                      file=sys.stderr)
            soc[(subject, term)] = (present, max_key, page_count)
        print(f"soc {subject}: " + ", ".join(
            f"{t}={len(soc[(subject, t)][0])}" for t in terms))

    # 2. Apply per major.
    for path in sorted(glob.glob(os.path.join(root, "data/ucla/samueli/*.json"))):
        data = json.load(open(path))
        before = sum(1 for c in data["courses"] if c.get("offered"))
        used_subjects = set()
        for course in data["courses"]:
            cid = course["id"]
            subject = cid.rsplit(" ", 1)[0]
            seasons = source = year = None
            if cid in tentative and tentative[cid]:
                seasons, source, year = (tentative[cid],
                                         "tentative-schedule",
                                         args.tentative_year)
                used_subjects.add(subject)
            elif subject in HISTORICAL_SUBJECTS:
                seasons = historical_seasons(cid, soc, terms)
                if seasons:
                    source, year = "historical-pattern", window
            elif cid in tentative or subject in subject_source:
                # Explicitly not offered this year, or absent from the
                # department page: keep prior seasons only as a pattern.
                if course.get("offered") and not (
                        course.get("offeredSource") == "tentative-schedule"
                        and course.get("offeredYear") == args.tentative_year):
                    seasons = course["offered"]
                    source = "historical-pattern"
                    year = course.get("offeredYear") or "2025-2026"
                if cid in tentative and not tentative[cid]:
                    note = (f"Not offered {args.tentative_year} per tentative "
                            f"schedule (checked {args.today}); offered "
                            "seasons in other years are unknown."
                            if not seasons else
                            f"Not offered {args.tentative_year} per tentative "
                            f"schedule (checked {args.today}); seasons shown "
                            "are the prior pattern.")
                    old = re.sub(
                        r"\s*Not offered \d{4}-\d{4} per tentative schedule "
                        r"\(checked [^)]*\);[^.]*\.", "", course.get("notes") or "")
                    course["notes"] = (old.rstrip() + " " + note).strip()
            # Rebuild dict so offeredSource/offeredYear sit after `offered`.
            rebuilt = {}
            for k, v in course.items():
                if k in ("offeredSource", "offeredYear"):
                    continue
                rebuilt[k] = seasons if k == "offered" else v
                if k == "offered":
                    rebuilt["offeredSource"] = source
                    rebuilt["offeredYear"] = year
            course.clear()
            course.update(rebuilt)

        after = sum(1 for c in data["courses"] if c.get("offered"))
        n_tent = sum(1 for c in data["courses"]
                     if c.get("offeredSource") == "tentative-schedule")
        n_hist = sum(1 for c in data["courses"]
                     if c.get("offeredSource") == "historical-pattern")
        print(f"{data['id']}: seasons known {before} -> {after} "
              f"of {len(data['courses'])} "
              f"(tentative {n_tent}, historical {n_hist}, "
              f"unknown {len(data['courses']) - after})")

        if args.apply:
            for subject in sorted(used_subjects):
                src = subject_source[subject]
                if src not in data["sources"]:
                    data["sources"].append(src)
            if n_hist and SOC_SOURCE not in data["sources"]:
                data["sources"].append(SOC_SOURCE)
            summary = (
                f"Offered seasons (checked {args.today}): {after}/"
                f"{len(data['courses'])} courses known — {n_tent} from "
                f"{args.tentative_year} department tentative schedules, "
                f"{n_hist} historical-pattern (Schedule of Classes {window} "
                "or a prior year; a pattern, not a guarantee), "
                f"{len(data['courses']) - after} unknown (offered=null, no "
                "seasonal warning). Tentative schedules change; verify in "
                "the department tentative schedule / Schedule of Classes. "
                "Refresh with scripts/refresh-seasons.py.")
            data["notes"] = [n for n in data["notes"]
                             if not re.match(r"(?i)offered seasons|offered is null", n)]
            data["notes"].append(summary)
            todo = (f"Offered seasons: {len(data['courses']) - after} courses "
                    "still unknown (offered=null) — verify from department "
                    "tentative schedules; re-run scripts/refresh-seasons.py "
                    "each academic year.")
            data["todos"] = [t for t in data["todos"]
                             if not t.startswith("Offered seasons")]
            if len(data["courses"]) - after > 0:
                data["todos"].append(todo)
            json.dump(data, open(path, "w"), indent=2)
            open(path, "a").write("\n")
            print(f"wrote {path}")
    if not args.apply:
        print("\nDry run only — re-run with --apply to write data files.")


if __name__ == "__main__":
    main()
