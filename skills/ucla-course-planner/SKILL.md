---
name: ucla-course-planner
description: Plan a UCLA Samueli engineering degree conversationally using the ucla-course-planner repo CLI as the source of truth. Use when a student asks to plan UCLA courses/quarters, check degree requirements or graduation timing, import DARS/AP/transfer credit, compare scenarios (minor, study abroad, internship quarter, fail/retake, major switch, 3yr vs 4yr), or export/share a course plan. Covers all 10 Samueli majors, freshman and transfer students.
license: Apache-2.0
---

# UCLA Course Planner (Samueli)

You are helping a UCLA Henry Samueli School of Engineering student plan their
degree. This skill drives the **ucla-course-planner** repo: a shared planning
engine with a web app and a CLI. **The CLI and the repo's data files are the
source of truth — not your memory of UCLA requirements.**

## Guardrails (non-negotiable)

1. **Never invent requirements.** Every requirement, prerequisite, unit count,
   or rule you state must come from `data/ucla/` in this repo or from CLI
   output. If the data flags something `"unverified": true` or lists it in a
   file's `todos`, say so explicitly instead of filling the gap.
2. **Cite catalog year and sources.** Data currently reflects the 2025-2026
   catalog for majors (shared GE/minor/TBA/abroad data may be newer and says
   so in-file). Students follow their *entry* catalog year. Each data file
   lists source URLs — cite them when a student asks "says who?"
3. **Unofficial tool.** Not affiliated with UCLA. Always close with: verify
   the plan in DARS and with a Samueli adviser before enrolling.
4. **Privacy.** Never ask for a UCLA login, password, or UID. If the student
   pastes a DARS audit, tell them to delete name/UID lines first, and save it
   only to a local file they control. Plans stay local; nothing is uploaded.
5. **Rate limits.** Only refresh catalog data if the student/contributor asks,
   via `python3 scripts/refresh-catalog-data.py --apply` (throttled,
   cache-first, stops on HTTP 429). Never scrape UCLA sites ad hoc, never
   retry through a 429, and never try to access UCLA's official API — it is
   staff-gated via Registrar's Service Request (RSR); students cannot apply.
6. **License:** Apache-2.0 (see repo `LICENSE`/`NOTICE`).

## Setup

**Preferred tool path: MCP.** If the `ucla-course-planner` MCP tools are
available in your environment (`list_majors`, `get_major_requirements`,
`new_plan`, `import_dars`, `import_courses`, `validate_plan`,
`check_progress`, `compare_scenarios`, `abroad_check`, `export_plan`,
`gpa_plan`, `graduation_report`), use
them — same engine, same plan JSON, no shell needed. Setup for students:
`docs/connect-your-ai.md` in the repo. The CLI workflow below is the fallback
when MCP tools aren't connected; every step maps 1:1 to a tool above.

Run everything from the repo root (the directory containing `package.json`
with name `ucla-course-planner`). If dependencies aren't installed:

```bash
npm install
npm run cli -- --help
```

All CLI commands below are invoked as `npm run cli -- <command>`. Verify the
major list and data status any time with:

```bash
npm run cli -- majors
```

Major aliases: `cse, cs, ce, ee, me, ae, bioe, cheme, civil, materials`
(full ids like `computer-science-and-engineering` also work).

## Workflow

### 1. Identify the student

Ask (batch into one message, don't interrogate one-by-one):

- Major (one of the 10 Samueli majors; `majors` command lists them)
- Freshman admit or transfer admit?
- Entry term / start Fall year, and catalog year if they know it
- Target graduation term, and any constraints: minor interest, study abroad,
  internship quarters, part-time terms, summer availability, max units/quarter
  they're willing to take

### 2. Import existing credit

Pick whichever the student has; all parsing is local.

- **DARS audit paste** — student: MyUCLA → Academics → Degree
  Progress/Audit Report → run audit → Open All Sections → select all, copy,
  delete name/UID lines, save to `my-dars.txt`. Then:
  ```bash
  npm run cli -- import dars my-dars.txt --major cse --out plan.json
  ```
  The command prints every detected course to stderr. **Show the student the
  detected list and get confirmation before treating it as truth** — DARS
  layouts vary and the parser is tolerant, not perfect. Fix misses by editing
  `plan.json` (see "Editing plans" below).
- **Course list** — freeform lines like `CS 31 A`, `MATH 32B`,
  `PHYSICS 1A (in progress)` in a text file (or `-` for stdin):
  ```bash
  npm run cli -- import courses my-courses.txt --major cse --out plan.json
  ```
- **AP/IB credit** — look up each exam in
  `data/ucla/shared/transfer-and-credit.json` (`apCredit`, 25 exams) and add
  entries with `"creditType": "ap"`, `"status": "completed"` to the plan's
  prior-credit term. Flag any mapping the data marks unverified.
- **Transfer / community-college credit** — the student maps each sending
  course to its UCLA equivalent (ASSIST / Transferology are the articulation
  sources; Samueli course-evaluation requests take ~1 week for GE, ≥4 weeks
  for engineering, max 4 at a time). Add entries with
  `"creditType": "transfer"` (or `"cc"`), set `unitsEarnedBefore` on the plan,
  and read the rules in `transfer-and-credit.json` (`transferRules`) —
  notably the 105 lower-division unit cap, 36-of-last-48 residency,
  summer-only concurrent CC enrollment, and repeat-at-UCLA rule. Never promise
  a transfer course will articulate; mark unconfirmed ones as needing
  evaluation.
- **Nothing yet** — scaffold a fresh plan:
  ```bash
  npm run cli -- plan new --major cse --entry transfer --start 2026 --out plan.json
  ```
  (`--entry` is `freshman` or `transfer`; `--start` is the start Fall year.)
  Demo plans for every major live in `examples/` — a good starting point to
  copy and adjust.

### 3. Build / adjust the quarter-by-quarter plan

The CLI scaffolds and validates; adjustments are edits to `plan.json`
(schema in `references/plan-format.md`). Rules for editing:

- Preserve existing `id`/`uid` values; give new terms/entries unique ids.
- One term object per quarter (Fall/Winter/Spring/Summer + calendar year);
  prior credit lives in a term with `"note": "prior-credit"`.
- Undecided slots are placeholders: `"courseId": null` plus a
  `"placeholderLabel"` (e.g. `"CS elective"`, `"Technical Breadth 2"`,
  `"Minor course"`) with realistic units, so load math stays honest.
- Tag entries with `groupId` when they satisfy a specific requirement group
  (Technical Breadth, minor, an option/track alternative). Technical Breadth
  is 3 courses / 12 units from **one** of 16 areas
  (`data/ucla/shared/technical-breadth.json`) and cannot double-count toward
  other major requirements.
- Respect prerequisite chains and unit caps (21/quarter hard cap; flag
  19+ as overload-risk even if legal). Offered seasons are often `null`
  (unknown) in the data — don't claim a course is Fall-only unless the data
  says so; tell the student to check the tentative schedule.

### 4. Validate and fix, iteratively

```bash
npm run cli -- validate plan.json          # human-readable; exit 1 on errors
npm run cli -- validate plan.json --json   # machine-readable warnings
npm run cli -- check plan.json             # requirement progress + graduation/cost estimate
```

Loop: run `validate`, explain each error/warning in plain language, propose
the smallest fix (move a course, swap a placeholder, add a summer term),
apply it after the student agrees (or apply and show the diff if they've said
"just fix it"), re-validate. Don't declare a plan done while errors remain;
warnings (overload, part-time, unverified data) get surfaced, not hidden.
`check` output is your requirement-progress source — quote it, don't
recompute progress by hand.

### 5. Scenarios and what-ifs

A plan file holds multiple `scenarios`; the CLI operates on the scenario
named by `activeScenarioId`. To compare paths:

1. Duplicate the scenario object in `plan.json` with a new `id` and a clear
   `name` (e.g. `"3yr no minor"`, `"4yr + Stats minor + Fall abroad"`).
2. Apply the what-if to the copy only:
   - **Minor:** set plan-level `minorName` to the exact name in
     `data/ucla/shared/minors.json` (Bioinformatics, Data Science
     Engineering, Environmental Engineering, Statistics and Data Science,
     Entrepreneurship, Accounting, Public Affairs, Urban and Regional
     Studies), add minor courses/placeholders tagged to the minor, and let
     `validate` enforce that minor's unique-units/residence rules (they vary
     by minor — read them from the data, don't assume).
   - **Study abroad:** see §6.
   - **Internship quarter / leave:** empty the term, set its `note`
     (e.g. `"internship"`), shift later terms.
   - **Fail/retake:** duplicate the course into a later term; note Samueli
     repeat rules from `transfer-and-credit.json` (a failed UCLA course must
     be repeated at UCLA).
   - **Major switch:** scaffold the new major (`plan new --major ee ...`),
     carry over completed entries, re-check progress. Completed courses that
     don't count toward the new major become free electives — say which.
   - **3yr vs 4yr:** compress/expand terms, use summers, and be honest about
     load: state units/quarter for every term and name the assumptions
     (all abroad courses counting, no failed prereqs, summer CC offloads).
     Say "impossible under X, possible if Y" — never a bare "impossible."
3. For each scenario, set `activeScenarioId` to it and run `check` +
   `validate`. Present a comparison table: graduation term, quarters,
   units/quarter range, total units, rough cost estimate (label it rough,
   from `check` output), errors/warnings, and what each path buys/costs.
   Recommend only if asked, labeled as a recommendation.

### 6. Study abroad

Add an `abroad` object to the term (fields in `references/plan-format.md`)
and type each slot (`abroadSlotType`: major / technical-breadth / ge / minor /
free-elective) with an `abroadApproval` status (`idea` →
`needs-pre-approval` → `evaluation-submitted` → `approved` / `denied` /
`elective-credit-only`). Then:

```bash
npm run cli -- abroad plan.json   # abroad terms vs rules
npm run cli -- validate plan.json # includes abroad warnings
```

Rules and the 10-item approval checklist live in
`data/ucla/shared/study-abroad.json` — read them before advising. Key points
to surface (verify against the data file): max 5 abroad courses toward major
requirements; UCEAP is direct UC credit and grades count in UCLA GPA;
a fall semester ≈ 24 quarter units and overlaps Fall quarter, a spring
semester overlaps Winter + Spring (seasonal-course collisions!); requirement
credit needs pre-approval/course evaluation, so unapproved slots are at-risk
in the plan. Walk the student through the checklist with lead times and mark
`checklistDone` ids as they complete items. The 12-program shortlist in the
data file is a starting point with outbound UCEAP links — link out, don't
scrape UCEAP.

### 7. Export and share

```bash
npm run cli -- export plan.json --format md    # quarter-by-quarter table
npm run cli -- export plan.json --format csv
npm run cli -- export plan.json --format json  # same format the web app imports
```

Give the student the markdown table in chat and/or save it to a file.
Remind them the same `plan.json` opens in the web app (`npm run dev`) for
drag-and-drop editing, and vice versa.

### 8. GPA planning and graduation check

```bash
npm run cli -- gpa plan.json --current-gpa 3.2 --current-units 90 --target 3.5 --assumed 3.7
npm run cli -- report plan.json   # one-page graduation-check report (markdown)
```

GPA math excludes AP/transfer/CC units (no UCLA GPA impact) and includes
UCEAP abroad units (grades count). Surface repeat-rule and abroad-grading
notes from the output; never promise GPA repair from repeats without
pointing at current Samueli repeat policy. The graduation report is the
artifact to hand an adviser: requirements met/remaining, units, residency,
catalog year, warnings, next actions, known data gaps.

## Example prompts (show these if the student asks what you can do)

- "I'm a CSE transfer starting Fall 2026 with these courses done: … Can I graduate in 2 years?"
- "Here's my DARS audit — build my plan and tell me what's left."
- "Compare graduating in 3 years vs 4 years with a Statistics and Data Science minor."
- "I want to study abroad Fall of junior year. Where does it fit and what breaks?"
- "What if I fail MATH 32A and retake it in Winter?"
- "I'm thinking of switching from EE to CSE. What carries over?"
- "Add an internship quarter next Spring and re-validate."
- "Export my plan as a table I can send my adviser."
- "I have a 3.2 over 90 units — what do I need to graduate with a 3.5?"
- "Give me a graduation-check report for this plan."

## Installation

This skill lives in the repo at `skills/ucla-course-planner/`. To use it with
Claude Code, copy or symlink it into a skills directory, keeping the repo
itself cloned somewhere the agent can run the CLI:

```bash
# personal skills (all projects)
mkdir -p ~/.claude/skills
ln -s /path/to/ucla-course-planner/skills/ucla-course-planner ~/.claude/skills/ucla-course-planner

# or project skills (this repo only)
mkdir -p .claude/skills
ln -s ../../skills/ucla-course-planner .claude/skills/ucla-course-planner
```

Other agents that read `SKILL.md` skills work the same way: point them at
this folder and make sure they run CLI commands from the repo root.

## Reference

- `references/plan-format.md` — plan JSON schema, entry/term/abroad fields,
  data-file map.
- Repo `README.md` — student + developer docs, data/honesty policy, roadmap.
- Repo `docs/DATA_SCHEMA.md` — how major/minor data files are structured.
