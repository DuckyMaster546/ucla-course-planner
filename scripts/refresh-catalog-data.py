#!/usr/bin/env python3
"""
Refresh course-level data (title / units / prerequisites / corequisites)
from PUBLIC UCLA General Catalog course pages.

Why not the official UCLA API? The Courses/Classes products on
developer.api.ucla.edu (base https://api.ucla.edu/sis) are staff-gated:
access requires a UCLA logon plus Registrar's Service Request (RSR)
approval, with no self-service key. Students cannot apply. This project
therefore deliberately uses public sources only — General Catalog public
course pages plus OASA/catalog requirement pages — shipped as versioned
JSON snapshots in data/. If a UCLA staff/faculty sponsor later provides
API access, an adapter could replace this script; nothing depends on it.

This script is UNOFFICIAL and not affiliated with UCLA. Be a good citizen:
- cache-first: pages are cached in .catalog-cache/ (gitignored) and only
  fetched when missing (use --refetch to force);
- throttled: one request at a time with --delay seconds between fetches
  (default 1.0s);
- stops immediately on HTTP 429 (rate limit) instead of retrying;
- respects UCLA site terms — do not lower the delay or parallelize.

Catalog pages are server-rendered with an embedded __NEXT_DATA__ JSON blob:
  https://catalog.registrar.ucla.edu/course/{year}/{SUBJECTCODE}{NUMBER}
e.g. /course/2025/COMSCI111 for COM SCI 111 in the 2025-26 catalog.
Requisites are stated in prose in the description ("Enforced requisites:
courses 32, 33, 35L.") and parsed into the planner's AND/OR/corequisite
schema; anything unparsable (consent of instructor, grade minima, standing
requirements) is preserved in the course notes, never invented as structure.
Offered seasons are NOT in the catalog and are left untouched (null =
unknown; verify from department tentative schedules).

Usage:
  python3 scripts/refresh-catalog-data.py            # dry-run report
  python3 scripts/refresh-catalog-data.py --apply    # update data files
  python3 scripts/refresh-catalog-data.py --year 2026 --apply
  python3 scripts/refresh-catalog-data.py --all --apply   # incl. verified

By default only courses flagged "unverified": true are refreshed.
After applying, run: npm run validate-data && npm test
"""
import argparse
import datetime
import glob
import gzip
import json
import os
import sys
import time
import urllib.error
import urllib.request

import re, html

SUBJECTS = {
    "mathematics": "MATH", "math": "MATH",
    "physics": "PHYSICS",
    "chemistry": "CHEM", "chemistry and biochemistry": "CHEM",
    "computer science": "CS",
    "electrical and computer engineering": "ECE", "electrical engineering": "ECE",
    "civil and environmental engineering": "C&EE", "civil engineering": "C&EE",
    "mechanical and aerospace engineering": "MECH&AE",
    "chemical and biomolecular engineering": "CH ENGR", "chemical engineering": "CH ENGR",
    "materials science and engineering": "MAT SCI", "materials science": "MAT SCI",
    "bioengineering": "BIOENGR", "biomedical engineering": "BIOENGR",
    "life sciences": "LIFESCI", "life science": "LIFESCI",
    "statistics": "STATS", "statistics and data science": "STATS",
    "engineering": "ENGR",
    "earth, planetary, and space sciences": "EPS SCI", "earth and space sciences": "EPS SCI",
    "microbiology, immunology, and molecular genetics": "MIMG",
    "environment": "ENVIRON", "neuroscience": "NEUROSC",
    "molecular, cell, and developmental biology": "MCDB",
    "ecology and evolutionary biology": "EE BIOL",
    "atmospheric and oceanic sciences": "ATMOS",
    "management": "MGMT", "economics": "ECON",
    "english composition": "ENG COMP",
    "biostatistics": "BIOSTAT",
    "public health": "PUB HLT", "environmental health sciences": "ENV HLT",
    "urban planning": "URBN PL", "public affairs": "PUB AFF",
    "computer science and engineering": "CS",
    "computational and systems biology": "CS BIO",
    "cs": "CS", "ece": "ECE", "bioengr": "BIOENGR", "lifesci": "LIFESCI",
    "stats": "STATS", "engr": "ENGR", "mat sci": "MAT SCI", "ch engr": "CH ENGR",
    "c&ee": "C&EE", "mech&ae": "MECH&AE", "chem": "CHEM", "eps sci": "EPS SCI",
}
# longest first for matching
SUBJ_RE = re.compile(
    r"^(" + "|".join(re.escape(s) for s in sorted(SUBJECTS, key=len, reverse=True)) + r")\s+([A-Z]{0,2}\d+[A-Z]{0,3})\b",
    re.I,
)
BARE_RE = re.compile(r"^(?:courses?\s+)?([A-Z]{0,2}\d+[A-Z]{0,3})\b")
OWN_SUBJ = {}  # filled by caller: course id subject

def clean_desc(desc):
    t = re.sub(r"<[^>]+>", " ", desc or "")
    t = html.unescape(t)
    return re.sub(r"\s+", " ", t).strip()

def extract_requisite_sentences(desc):
    """Return list of (kind, text) kind in prereq/coreq/either/preparation."""
    t = clean_desc(desc)
    out = []
    # sentence-ish chunks ending with period; requisite labels start chunks
    pat = re.compile(
        r"(Enforced requisites?|Enforced corequisites?|Requisites?|Corequisites?|"
        r"Requisite or corequisite|Corequisite or requisite|Preparation|Recommended|"
        r"Enforced requisite or corequisite)\s*:\s*([^.]*)\.",
        re.I,
    )
    for m in pat.finditer(t):
        label = m.group(1).lower()
        if "preparation" in label or "recommended" in label:
            kind = "preparation"
        elif "or corequisite" in label or "corequisite or" in label:
            kind = "either"
        elif "corequisite" in label:
            kind = "coreq"
        else:
            kind = "prereq"
        out.append((kind, m.group(2).strip()))
    return out

NOTE_PATTERNS = [
    (re.compile(r"consent of (the )?instructor", re.I), "or consent of instructor"),
    (re.compile(r"consent of (the )?department", re.I), "or consent of department"),
    (re.compile(r"grades? of ([A-F][+\-–]?) or better", re.I), None),  # filled dynamically
    (re.compile(r"minimum grade of ([A-F][+-]?)", re.I), None),
    (re.compile(r"diagnostic test", re.I), "diagnostic test / placement requirement"),
    (re.compile(r"equivalent", re.I), "or equivalent"),
    (re.compile(r"senior standing", re.I), "senior standing"),
    (re.compile(r"junior standing", re.I), "junior standing"),
    (re.compile(r"upper[- ]division standing", re.I), "upper-division standing"),
    (re.compile(r"graduate standing", re.I), "graduate standing"),
    (re.compile(r"major[s]? (only|standing)", re.I), "major restriction"),
    (re.compile(r"GPA", re.I), "GPA requirement"),
    (re.compile(r"taken concurrently", re.I), "may be taken concurrently"),
]

def parse_segment(seg, own_subject, last_subject):
    """Parse one comma/semicolon segment -> (expr|None, last_subject, leftover_text)"""
    seg = seg.strip(" .")
    seg = re.sub(r"^(and|or)\s+", "", seg, flags=re.I)
    if not seg:
        return None, last_subject, ""
    # OR alternatives within segment
    if re.search(r"\bor\b", seg, re.I):
        parts = re.split(r"\s+or\s+", seg, flags=re.I)
        exprs, leftovers = [], []
        ls_before = last_subject
        first_explicit = None
        for i, p in enumerate(parts):
            e, last_subject, lo = parse_segment(p, own_subject, last_subject)
            if i == 0 and SUBJ_RE.match(p.strip()):
                first_explicit = last_subject
            if e: exprs.append(e)
            if lo: leftovers.append(lo)
        # A following bare number inherits the subject governing the list
        # ("courses M20 (or Computer Science 31), 108" -> C&EE 108), not the
        # last alternative's subject.
        last_subject = first_explicit or ls_before or own_subject
        if len(exprs) > 1:
            return {"any": exprs}, last_subject, "; ".join(leftovers)
        if exprs:
            return exprs[0], last_subject, "; ".join(leftovers)
        return None, last_subject, seg
    m = SUBJ_RE.match(seg)
    if m:
        subj = SUBJECTS[m.group(1).lower()]
        return f"{subj} {m.group(2).upper()}", subj, seg[m.end():].strip(" ,")
    m = BARE_RE.match(seg)
    if m and re.search(r"\d", m.group(1)):
        subj = last_subject or own_subject
        return f"{subj} {m.group(1).upper()}", subj, seg[m.end():].strip(" ,")
    return None, last_subject, seg

def parse_requisite_text(text, own_subject):
    """Return (expr|None, notes[list], unparsed[list])"""
    notes, unparsed = [], []
    t = text
    for pat, note in NOTE_PATTERNS:
        m = pat.search(t)
        if m:
            notes.append(note or f"grade of {m.group(1)} or better required")
    # strip note phrases that would confuse segment parsing
    t = re.sub(r",?\s*or consent of (the )?(instructor|department)\b", "", t, flags=re.I)
    t = re.sub(r"\s*or equivalent\b", "", t, flags=re.I)
    t = re.sub(r",?\s*with (a )?grades? of [A-F][+\-–]? or better\b", "", t, flags=re.I)
    if re.search(r"diagnostic test|placement test", t, re.I):
        # e.g. MATH 31A: diagnostic test OR course 1 — placement, not a
        # course prerequisite for most students; note only.
        return None, notes, unparsed
    t = re.sub(r"\s*\(or\s+([^)]+)\)", r" or \1", t, flags=re.I)  # "(or 20BH)" alternatives
    t = re.sub(r"\s*\(.*?\)", "", t)  # other parentheticals
    # Semicolon alternatives: "A, B; or C, D" = any[all(A,B), all(C,D)]
    if ";" in t:
        parts = [p.strip() for p in t.split(";") if p.strip()]
        if len(parts) > 1 and any(p.lower().startswith("or ") for p in parts[1:]):
            alts, allnotes, allunp = [], list(notes), []
            for p in parts:
                e, n, u = parse_requisite_text(re.sub(r"^or\s+", "", p, flags=re.I), own_subject)
                if e: alts.append(e)
                allnotes.extend(x for x in n if x not in allnotes); allunp.extend(u)
            if len(alts) > 1:
                return {"any": alts}, allnotes, allunp
        if len(parts) > 1 and parts[1].lower().startswith("and "):
            e, n, u = parse_requisite_text(parts[0], own_subject)
            notes.extend(x for x in n if x not in notes)
            notes.append("Additional requirement: " + "; ".join(parts[1:]))
            return e, notes, unparsed + u
    # "one course from 121, 141, 142" = any of the listed courses
    m_one = re.match(r"^one course from\s+(.+)$", t.strip(), re.I)
    if m_one:
        exprs, ls = [], None
        for seg in re.split(r"[,]", m_one.group(1)):
            e, ls, lo = parse_segment(seg, own_subject, ls)
            if e:
                exprs.append(e)
        if exprs:
            return ({"any": exprs} if len(exprs) > 1 else exprs[0]), notes, unparsed
    # split on commas (keep 'X or Y' segments together)
    segments = re.split(r"[,]", t)
    exprs = []
    last_subject = None
    # "A, B, and C, or D" / "A and B, or C and D, or E and F": top-level OR of AND-groups
    or_idx = [i for i, seg in enumerate(segments) if seg.strip().lower().startswith("or ")]
    # Only restructure when an or-segment is a group ("or C and D") or names a
    # different explicit subject; "Mathematics 3C, 32A, or 32T" is a flat OR list.
    def _is_group_or(seg):
        body = re.sub(r"^\s*or\s+", "", seg, flags=re.I)
        if re.search(r"\band\b", body, re.I):
            return True
        m = SUBJ_RE.match(body)
        return bool(m)
    if or_idx and or_idx[0] > 0 and any(_is_group_or(segments[i]) for i in or_idx):
        groups = [",".join(segments[:or_idx[0]])]
        bounds = or_idx + [len(segments)]
        for a, b in zip(bounds, bounds[1:]):
            groups.append(",".join([re.sub(r"^\s*or\s+", "", segments[a], flags=re.I)] + segments[a+1:b]))
        alts, allunp = [], []
        for gi, g in enumerate(groups):
            # bare-number group inherits last explicit subject from earlier groups
            if gi > 0 and BARE_RE.match(g.strip()):
                prev = " ".join(groups[:gi])
                found = [name for name in SUBJECTS if re.search(r"\b" + re.escape(name) + r"\b", prev, re.I)]
                if found:
                    g = max(found, key=lambda name: prev.lower().rfind(name)) + " " + g.strip()
            e, n, u = parse_requisite_text(g, own_subject)
            if e: alts.append(e)
            notes.extend(x for x in n if x not in notes); allunp.extend(u)
        if len(alts) > 1:
            return {"any": alts}, notes, allunp
    if or_idx and or_idx[0] > 0:
        # flat list with final "or": A, B, or C  ==  any[A,B,C]
        cleaned = [re.sub(r"^\s*or\s+", "", seg, flags=re.I) for seg in segments]
        exprs2, ls, ok = [], None, True
        for seg in cleaned:
            e, ls, lo = parse_segment(seg, own_subject, ls)
            if e and not lo:
                exprs2.append(e)
            else:
                ok = False; break
        if ok and len(exprs2) > 1:
            return {"any": exprs2}, notes, unparsed
    for seg in segments:
        seg = seg.strip()
        if not seg:
            continue
        # 'and' joining two full courses in one segment: "MATH 31A and PHYSICS 1A"
        # Only split if both sides look like course refs.
        if re.search(r"\band\b", seg, re.I) and not re.search(r"\bor\b", seg, re.I):
            parts = re.split(r"\s+and\s+", seg, flags=re.I)
            sub = []
            ok = True
            for p in parts:
                e, ls, lo = parse_segment(p, own_subject, last_subject)
                if e and not lo:
                    sub.append(e); last_subject = ls
                else:
                    ok = False; break
            if ok and len(sub) > 1:
                exprs.extend(sub); continue
        e, last_subject, lo = parse_segment(seg, own_subject, last_subject)
        if e:
            exprs.append(e)
            if lo and not re.fullmatch(r"(and|or|with.*|grade.*)", lo, re.I):
                # leftover might contain another course e.g. "31A and 31B" handled above; record
                if re.search(r"\d", lo):
                    unparsed.append(f"{seg} [leftover: {lo}]")
        else:
            if seg.lower() not in ("and", "or"):
                unparsed.append(seg)
    if not exprs:
        return None, notes, unparsed
    if len(exprs) == 1:
        return exprs[0], notes, unparsed
    return {"all": exprs}, notes, unparsed

def parse_course(course_id, description):
    own = re.match(r"^(.+?) ([A-Z]*\d+[A-Z]*)$", course_id).group(1)
    prereq_exprs, coreqs, notes, unparsed, raw = [], [], [], [], []
    for kind, text in extract_requisite_sentences(description):
        raw.append(f"{kind}: {text}")
        if kind == "preparation":
            notes.append(f"Preparation (not enforced): {text}")
            continue
        expr, n, u = parse_requisite_text(text, own)
        notes.extend(n); unparsed.extend(u)
        if kind == "coreq":
            # corequisites are a flat list in schema; flatten leaves
            def leaves(e):
                if isinstance(e, str): return [e]
                if e and "all" in e: return [x for s in e["all"] for x in leaves(s)]
                if e and "any" in e: return [x for s in e["any"] for x in leaves(s)]
                return []
            if expr and isinstance(expr, dict) and "any" in expr and "all" not in expr:
                notes.append(f"Corequisite (one of): {text}")
            else:
                coreqs.extend(leaves(expr))
        elif kind == "either":
            # requisite-or-corequisite: encode as corequisite (same-or-earlier) + note
            def leaves(e):
                if isinstance(e, str): return [e]
                if e and "all" in e: return [x for s in e["all"] for x in leaves(s)]
                if e and "any" in e: return [x for s in e["any"] for x in leaves(s)]
                return []
            if expr and isinstance(expr, dict) and "any" in expr and "all" not in expr:
                notes.append(f"Requisite or corequisite (one of): {text}")
            else:
                coreqs.extend(leaves(expr))
                notes.append(f"Requisite or corequisite (encoded as corequisite): {text}")
        else:
            if expr:
                prereq_exprs.append(expr)
    if not prereq_exprs:
        prereq = None
    elif len(prereq_exprs) == 1:
        prereq = prereq_exprs[0]
    else:
        prereq = {"all": prereq_exprs}
    # normalize single-string prereq to {all:[...]} to match existing data style
    if isinstance(prereq, str):
        prereq = {"all": [prereq]}
    return {
        "prerequisites": prereq,
        "corequisites": sorted(set(coreqs)),
        "notes": notes,
        "unparsed": unparsed,
        "raw": raw,
    }


SUBJECT_CODE = {"CS": "COMSCI", "ECE": "ECENGR"}


def course_slug(course_id):
    m = re.match(r"^(.+?) ([A-Z]*\d+[A-Z]*)$", course_id)
    subj, num = m.group(1), m.group(2)
    code = SUBJECT_CODE.get(subj, subj.replace(" ", "").replace("&", ""))
    return code + num


def fetch_course(course_id, year, cache_dir, delay, refetch):
    """Return extracted catalog fields dict, or None if page has no course."""
    slug = course_slug(course_id)
    cache_file = os.path.join(cache_dir, str(year), slug + ".json")
    if os.path.exists(cache_file) and not refetch:
        return json.load(open(cache_file))
    url = f"https://catalog.registrar.ucla.edu/course/{year}/{slug}"
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "ucla-course-planner data refresh (open-source student tool; throttled, cache-first)",
            "Accept-Encoding": "gzip",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read()
            if resp.headers.get("Content-Encoding") == "gzip":
                raw = gzip.decompress(raw)
    except urllib.error.HTTPError as e:
        if e.code == 429:
            print("HTTP 429 rate-limited by catalog site — stopping. "
                  "Wait and re-run; cached pages are kept.", file=sys.stderr)
            sys.exit(2)
        print(f"HTTP {e.code} for {course_id} ({url})", file=sys.stderr)
        return None
    time.sleep(delay)
    html_text = raw.decode("utf-8", "replace")
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html_text, re.S)
    page_content = {}
    if m:
        try:
            page_content = (
                json.loads(m.group(1))["props"]["pageProps"].get("pageContent") or {}
            )
        except Exception:
            page_content = {}
    keep = {
        k: page_content.get(k)
        for k in ["code", "title", "credit_points_header", "description",
                  "exclusions", "special_requirements", "grading_schema",
                  "course_level", "repeatable", "implementation_year"]
    }
    keep["_requested_id"] = course_id
    keep["_url"] = url
    os.makedirs(os.path.dirname(cache_file), exist_ok=True)
    json.dump(keep, open(cache_file, "w"), indent=1)
    return keep


def parse_units(header):
    """'4 units' -> (4, None); '2 to 8 units' -> (2, '2 to 8 units (variable)')."""
    if not header:
        return None, None
    m = re.match(r"^(\d+(?:\.\d+)?)\s+to\s+(\d+(?:\.\d+)?)\s+units?$", header.strip())
    if m:
        lo = float(m.group(1))
        return (int(lo) if lo.is_integer() else lo), f"Variable units: {header.strip()} (units field = minimum)"
    m = re.match(r"^(\d+(?:\.\d+)?)\s+units?$", header.strip())
    if m:
        v = float(m.group(1))
        return (int(v) if v.is_integer() else v), None
    return None, f"Unparsed unit header: {header!r}"


DROP_NOTE = re.compile(
    r"unverified|verify|placeholder|not verified|search snippet|unknown, not none",
    re.I,
)


def preserved_notes(old_notes):
    """Keep informative fragments of the old note; drop verification TODOs."""
    if not old_notes:
        return []
    keep = []
    for frag in re.split(r"(?<=\.)\s+", old_notes):
        frag = frag.strip()
        if frag and not DROP_NOTE.search(frag):
            keep.append(frag)
    return keep


def refresh_course(course, catalog, year_label, today):
    """Mutate course dict from catalog fields. Return list of change strings."""
    changes = []
    if not catalog or not catalog.get("code"):
        return ["NO CATALOG PAGE — left unverified"]
    if catalog.get("title") and catalog["title"] != course["title"]:
        changes.append(f"title {course['title']!r} -> {catalog['title']!r}")
        course["title"] = catalog["title"]
    units, unit_note = parse_units(catalog.get("credit_points_header"))
    if units is not None and units != course["units"]:
        changes.append(f"units {course['units']} -> {units}")
        course["units"] = units
    parsed = parse_course(course["id"], catalog.get("description"))
    if parsed["prerequisites"] != course.get("prerequisites"):
        changes.append(f"prerequisites {course.get('prerequisites')} -> {parsed['prerequisites']}")
        course["prerequisites"] = parsed["prerequisites"]
    if parsed["corequisites"] != course.get("corequisites"):
        changes.append(f"corequisites {course.get('corequisites')} -> {parsed['corequisites']}")
        course["corequisites"] = parsed["corequisites"]

    notes = preserved_notes(course.get("notes"))
    if unit_note:
        notes.append(unit_note + ".")
    for n in parsed["notes"]:
        notes.append(n.rstrip(".") + ".")
    if parsed["raw"]:
        notes.append("Catalog requisites: " + "; ".join(parsed["raw"]) + ".")
    else:
        notes.append("No requisites listed in catalog description.")
    if parsed["unparsed"]:
        notes.append(
            "Unparsed catalog requisite text (verify manually): "
            + "; ".join(parsed["unparsed"]) + "."
        )
    notes.append(
        f"Title/units/requisites verified against UCLA General Catalog "
        f"{year_label} course page {today}; offered seasons are not in the "
        f"catalog and remain unknown."
    )
    course["notes"] = " ".join(dict.fromkeys(notes))
    # Still unverified if units unknown/variable-without-note or requisite
    # prose could not be fully parsed.
    course["unverified"] = bool(parsed["unparsed"]) or units is None
    if course["unverified"]:
        changes.append("STILL UNVERIFIED (unparsed requisite text or unknown units)")
    return changes


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--year", type=int, default=2025,
                    help="catalog year start (2025 = 2025-26 catalog)")
    ap.add_argument("--cache", default=".catalog-cache")
    ap.add_argument("--delay", type=float, default=1.0,
                    help="seconds between fetches (do not lower)")
    ap.add_argument("--apply", action="store_true", help="write data files")
    ap.add_argument("--all", action="store_true",
                    help="refresh verified courses too (default: unverified only)")
    ap.add_argument("--refetch", action="store_true", help="ignore cache")
    args = ap.parse_args()

    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    year_label = f"{args.year}-{str(args.year + 1)[-2:]}"
    today = datetime.date.today().isoformat()
    catalog_cache = {}

    for path in sorted(glob.glob(os.path.join(root, "data/ucla/samueli/*.json"))):
        data = json.load(open(path))
        changed = False
        for course in data["courses"]:
            if not args.all and not course.get("unverified"):
                continue
            cid = course["id"]
            if cid not in catalog_cache:
                catalog_cache[cid] = fetch_course(
                    cid, args.year, os.path.join(root, args.cache),
                    args.delay, args.refetch,
                )
            before = json.dumps(course, sort_keys=True)
            changes = refresh_course(course, catalog_cache[cid], year_label, today)
            if changes:
                print(f"{data['id']} :: {cid}: " + " | ".join(changes))
            if json.dumps(course, sort_keys=True) != before:
                changed = True
        if changed and args.apply:
            data["lastVerified"] = today
            source = {
                "label": f"UCLA General Catalog {year_label} course pages",
                "url": "https://catalog.registrar.ucla.edu/",
            }
            if source not in data["sources"]:
                data["sources"].append(source)
            json.dump(data, open(path, "w"), indent=2)
            open(path, "a").write("\n")
            print(f"wrote {path}")
    if not args.apply:
        print("\nDry run only — re-run with --apply to write data files.")


if __name__ == "__main__":
    main()
