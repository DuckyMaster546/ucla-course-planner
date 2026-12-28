# UCLA Course Planner — Samueli Engineering

[![CI](https://github.com/DuckyMaster546/ucla-course-planner/actions/workflows/ci.yml/badge.svg)](https://github.com/DuckyMaster546/ucla-course-planner/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/DuckyMaster546/ucla-course-planner)](https://github.com/DuckyMaster546/ucla-course-planner/releases)
[![GitHub Packages](https://img.shields.io/badge/packages-GitHub%20Packages-blue)](https://github.com/DuckyMaster546/ucla-course-planner/packages)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-green.svg)](LICENSE)

A free, open-source, interactive degree planner for UCLA Henry Samueli School of
Engineering students: **all 10 Samueli majors**, freshman and transfer paths,
study abroad, minors, and what-if scenarios. Four front doors over one shared
planning engine: web app for students, CLI for power users, an AI-agent skill,
and an MCP server so Claude/ChatGPT/Gemini/Grok/Muse can plan with you.

> **Unofficial tool.** Not affiliated with UCLA. Requirements change by catalog
> year — always verify your plan in DARS and with your Samueli adviser before
> enrolling. Data files carry source URLs, catalog year, and known gaps
> (`todos`) so you can see exactly what is verified and what is not.

<!-- Screenshot placeholder: add docs/screenshot.png before first release -->

## For students (web app)

```bash
npm install
npm run dev        # http://localhost:3000
```

First run takes under a minute: pick your major → freshman or transfer →
import your courses or check them off → a pre-filled plan appears that you
drag around. No account; your plan autosaves in your browser and can be
shared as a link, exported as JSON, or printed.

**Bring your data in** (all parsed locally in your browser — nothing is
uploaded, and we never ask for your UCLA login):

| Method | How |
|---|---|
| Paste DARS audit | MyUCLA → Academics → Degree Progress/Audit Report → run audit → Open All Sections → select all, copy, paste (delete name/UID lines first). You review detected courses before anything applies. |
| Paste course list | Lines like `CS 31 A`, `MATH 32B`, `PHYSICS 1A (in progress)` |
| File upload / drag-drop | Plan JSON from this tool, or CSV with header `course,units,status,creditType` |
| Unofficial transcript (PDF / text) | MyUCLA → Academics → Academic Profile → Transcript - Unofficial → Print / Save as PDF, then upload or drag the PDF (or a .txt / pasted text) onto the page. Parsed 100% in your browser with pdf.js; name/UID/birth-date lines are ignored and the raw text is never saved. Registrar abbreviations are normalized (`COM SCI` → `CS`, `EC ENGR` → `ECE`), retakes keep the best attempt, W/NP/F are flagged as no credit, and you review every detected course before applying. |
| AP credit picker | Checklist mapped from UCLA's published AP credit chart (unverified mappings flagged) |
| Transfer mapper | Enter sending school + course → UCLA equivalent, with ASSIST/Transferology guidance and articulation status |
| Checklist wizard | Grouped requirement checklist — the zero-data fallback |

**Planning features**

- Drag-and-drop quarter board (Fall/Winter/Spring/Summer) + keyboard move menu
- Live checks in plain language: prerequisites (AND/OR/corequisites), seasonal
  offerings, 21-unit cap/overload, part-time warnings, duplicates/retakes
- Requirement progress: lower/upper division, electives, capstone, ethics +
  Writing II, Samueli GE, Technical Breadth (16 areas, no double-counting),
  minors (20 unique units + 16 in residence enforced)
- Credit types: UCLA / AP-IB / transfer / community college / study abroad,
  each with its rules flagged (105-unit lower-division transfer cap, 36-of-last-48
  residency, summer-only concurrent CC enrollment, UCEAP GPA posting, …)
- Scenarios: duplicate a plan and compare graduation term, load, and rough cost;
  one-click what-ifs — add a minor, study-abroad term, internship quarter off,
  fail-and-retake, switch majors (completed courses carry over)
- Study abroad as a first-class term: program metadata, course slots typed by
  requirement with a pre-approval workflow (idea → evaluation submitted →
  approved/denied/elective-only), max-5-major-courses and minor-residence
  checks, semester-overlap logic (spring semester = Winter + Spring quarters),
  seasonal-collision warnings, checklist, and a curated UCEAP shortlist with
  outbound links
- Earliest-graduation estimate from prerequisite chains; demo plans in
  `examples/` (freshman for every major, transfer 2yr/3yr for CSE + EE)

## For developers (CLI)

```bash
npm run cli -- majors
npm run cli -- plan new --major cse --entry transfer --out plan.json
npm run cli -- import dars my-dars.txt --major cse --out plan.json
npm run cli -- validate plan.json          # exit 1 on errors; --json for machines
npm run cli -- check plan.json             # requirement progress table
npm run cli -- export plan.json --format md|csv|json
npm run cli -- abroad plan.json            # study-abroad rule check
```

Plan JSON is identical between web and CLI — a plan made in one opens in the other.

## For AI agents (Claude Code skill)

Prefer planning conversationally? [`skills/ucla-course-planner/`](skills/ucla-course-planner/SKILL.md)
is an agent skill (Claude Code format) that teaches an AI assistant to drive
this repo's CLI as the source of truth: import DARS/AP/transfer credit, build
and validate a quarter-by-quarter plan, compare minor/abroad/3yr-vs-4yr
scenarios, and export a table for your adviser — with guardrails against
inventing requirements. Install by symlinking it into your skills directory:

```bash
ln -s /path/to/ucla-course-planner/skills/ucla-course-planner ~/.claude/skills/ucla-course-planner
```

Then just ask, e.g. *"I'm a CSE transfer starting Fall 2026 — can I graduate
in 2 years?"* or *"Compare 3 years vs 4 years with a Statistics and Data
Science minor."*

## Releases & packages

Downloadable tarballs + data snapshots: [GitHub Releases](https://github.com/DuckyMaster546/ucla-course-planner/releases).
Installable npm packages via GitHub Packages (`@duckymaster546/ucla-planner-core`,
`-cli`, `-mcp`; needs a GitHub token with `read:packages` — see
[docs/releasing.md](docs/releasing.md) for install config and how maintainers
cut releases). Changelog: [CHANGELOG.md](CHANGELOG.md).

## Architecture

```
packages/planner-core   pure TypeScript engine: validation, requirement
                        progress, scenario stats, import parsers (incl. DARS
                        paste parser), Zod data schemas — fully unit-tested
apps/web                Next.js + Tailwind interactive app (primary UX)
packages/cli            command-line tool over the same engine + plan format
packages/mcp-server     MCP server (stdio + Streamable HTTP) for AI apps —
                        see docs/connect-your-ai.md
skills/                 Claude Code / agent skill driving the CLI or MCP tools
data/ucla/samueli/      one JSON file per major (requirements, courses,
                        sources, catalog year, last-verified, known gaps)
data/ucla/shared/       GE, Technical Breadth, minors, transfer/AP credit,
                        study abroad
examples/               anonymized demo plans
tests/                  engine + parser tests (synthetic DARS fixture)
```

```
             ┌──────────────┐
             │ planner-core │  engine + parsers + schemas
             └──────┬───────┘
        ┌──────┬────┴────┬──────────┐
    apps/web  packages/  packages/  skills/
              cli        mcp-server
```

```bash
npm test               # unit tests
npm run typecheck      # all packages
npm run validate-data  # schema + cross-reference check of every data file
npm run build          # production web build
```

## Data & honesty policy

- **Public sources only, by design.** UCLA does have an official API
  (Courses/Classes products on [developer.api.ucla.edu](https://developer.api.ucla.edu),
  base `https://api.ucla.edu/sis`), but it is staff-gated: access requires a
  UCLA logon plus Registrar's Service Request (RSR) approval, and students
  cannot apply. So this project deliberately uses public sources only —
  General Catalog public course pages plus OASA/catalog requirement pages —
  shipped as versioned JSON snapshots in `data/`. (If a UCLA staff/faculty
  sponsor later provides API access, an adapter could replace the refresh
  script; nothing in v1/v1.1 depends on it.)
- Refresh course-level data with the throttled, cache-first contributor
  script (unofficial; stops on HTTP 429; respect UCLA site terms):
  `python3 scripts/refresh-catalog-data.py --apply`
- Official UCLA sources only (SEAS OASA curriculum pages, UCLA General
  Catalog, department pages, UCEAP). Every data file lists its source URLs.
- **Catalog years:** each major file records the catalog year it reflects
  (currently 2025-2026 for all 10 Samueli majors; shared GE/minor/TBA data
  may be newer and says so). Students follow the requirements of their
  entry catalog year — if you entered in a different year, check DARS.
- Requirement groups are transcribed from official curriculum pages.
  Course-level details that could not be verified are flagged
  `"unverified": true` and listed in each file's `todos` — never invented.
  Offered seasons are not in the General Catalog, so they stay `null`
  (unknown) unless verified from a department tentative schedule.
  See [CONTRIBUTING.md](CONTRIBUTING.md) and
  [docs/DATA_SCHEMA.md](docs/DATA_SCHEMA.md) to help close the gaps.
- Cost figures are clearly-labeled rough estimates with sources/dates in the
  data files; your real cost depends on residency, housing, and aid.

## Roadmap

- **v1 + v1.1:** all 10 Samueli majors, web + CLI, transfer
  students, study abroad, data import (DARS paste, course list, CSV/JSON, AP
  picker, transfer mapper, checklist), scenarios/what-ifs, Samueli minors +
  starter campus minors as data, all 16 Technical Breadth areas, AP chart,
  demo plans per major, mobile/accessibility pass. Apache-2.0.
- **v2 depth (shipped in v2.0.0, this release):** MCP server (stdio + Streamable HTTP) so
  Claude/ChatGPT/Gemini/Grok/Muse can connect — see
  [docs/connect-your-ai.md](docs/connect-your-ai.md) — plus the Claude Code
  skill in `skills/`; offered-seasons data with confidence flags
  (tentative-schedule vs historical-pattern, 538/620 course entries known,
  zero required/core unknown); DARS import hardening (31 parser tests);
  Bruinwalk per-course link-out (no scraped ratings); GPA planner;
  graduation-check report; enrollment planning (appointment countdown,
  checklist, backup slots, finals link-out); shareable scenario-comparison
  links; PWA/offline.
- **v2.1 / future:** live seat counts / waitlist data (deferred — needs a
  careful, rate-limit-respecting Schedule of Classes integration or official
  data access; enrollment planning above deliberately ships without it),
  grade-distribution integration if an approved data source allows,
  hosted MCP deployment for one-URL connectors.
- **v3 breadth:** all UCLA majors (L&S etc.) via contributor data PRs, other UC
  campuses as data packs, public API / hosted plan sharing (opt-in,
  privacy-first), counselor/adviser view, ASSIST articulation data integration
  if licensing allows.
- **Ongoing:** catalog-year data updates each year; community data
  verification workflow (closing `todos` in data files).

## License

Apache License 2.0 — see [LICENSE](LICENSE) and [NOTICE](NOTICE).
