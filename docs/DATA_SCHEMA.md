# Data schema (v1)

All major data lives in `data/ucla/samueli/<major-id>.json`. Shared school-wide
data (GE, Technical Breadth) lives in `data/ucla/shared/`. Files are validated
against the Zod schemas in `src/lib/planner/schema.ts` via `npm run validate-data`.

## Major file

```jsonc
{
  "id": "computer-science",            // kebab-case, matches filename
  "name": "Computer Science",
  "degree": "B.S.",
  "department": "Computer Science",
  "catalogYear": "2025-2026",
  "totalUnits": 180,                    // number, or null if unverified
  "sources": [                          // official UCLA sources only
    { "label": "SEAS OASA curriculum", "url": "https://www.seasoasa.ucla.edu/..." }
  ],
  "lastVerified": "2026-12-27",
  "notes": ["Free-text caveats"],
  "todos": ["Requirement details that could not be verified — never invent them"],
  "courses": [
    {
      "id": "CS 31",                    // canonical UCLA course id, e.g. "MATH 31A", "ECE M51A"
      "title": "Introduction to Computer Science I",
      "units": 4,
      "prerequisites": { "all": ["CS 1"] },   // expr | null (null = none/unknown, see unverified)
      "corequisites": [],
      "offered": ["Fall", "Winter", "Spring"], // or null if unknown (see below)
      "offeredSource": "tentative-schedule",   // | "historical-pattern" | null
      "offeredYear": "2026-2027",              // tentative year, or historical window e.g. "25F-27W"
      "unverified": false,              // true if any field above is a best-effort placeholder
      "notes": "optional"
    }
  ],
  "requirementGroups": [
    {
      "id": "lower-division",
      "name": "Lower-Division Preparation",
      "kind": "required",               // "required" = all courseIds; "choose" = pick chooseCount/chooseUnits
      "chooseCount": null,
      "chooseUnits": null,
      "courseIds": ["CS 1", "CS 31"],
      "placeholderLabel": null,         // e.g. "CS elective" for open elective slots
      "notes": "optional",
      "unverified": false
    }
  ],
  "suggestedPlan": [                    // optional; official sample 4-year plan if published
    { "year": 1, "term": "Fall", "courseIds": ["CS 1", "MATH 31A"] }
  ]
}
```

### Prerequisite expressions

Recursive: a course-id string, `{ "all": [expr, ...] }` (AND), or
`{ "any": [expr, ...] }` (OR). Example: MATH 32A requires
`{ "all": ["MATH 31B"] }`; a course accepting either of two sequences uses `any`.

### Rules for data contributors

1. Official UCLA sources only (seasoasa.ucla.edu, catalog.registrar.ucla.edu,
   department sites). Put every source URL in `sources`.
2. Never invent a requirement. If you cannot verify a detail, set
   `"unverified": true` on the item and add a `todos` entry explaining the gap.
3. `offered: null` means unknown — the planner shows no seasonal warning.
   Only list seasons you verified, and always pair them with
   `offeredSource`/`offeredYear` (see "Offered seasons" below). A course
   explicitly not offered in the tentative year keeps `offered: null`
   (with a note), never `[]`.
4. Every `courseIds` entry in a requirement group must exist in `courses`
   (the validator enforces this), except placeholder slots which use
   `placeholderLabel` with an empty `courseIds` list.
5. No personal data. Demo plans must be anonymized/generic.

## Shared files

- `data/ucla/shared/ge.json` — Samueli GE requirement groups (same group shape,
  plus `sources`, `catalogYear`, `lastVerified`, `notes`, `todos`).
- `data/ucla/shared/technical-breadth.json` — Technical Breadth areas:
  `{ areas: [{ id, name, courseIds: [...], notes }], unitsRequired: 12,
     coursesRequired: 3, sources, catalogYear, lastVerified, notes, todos }`.
  Technical Breadth courses may not double-count toward other major requirements.

## Alternative pathways (options/tracks)

Groups that are mutually exclusive alternatives to the default pathway
(e.g. Chemical Engineering options, Materials Electronic Materials option,
Bioengineering tracks, Aerospace Aeronautics/Space tracks) carry
`"alternativeSet": "<set-id>"` and `"alternativeOption": "<option-id>"`
(one option may span several groups, e.g. required + elective). Semantics:

- An alternative group counts toward the degree only when the student tags
  plan entries to a group of that option; otherwise the default
  (non-alternative) groups count.
- Tagging entries to two different options in one set raises an
  `alternative-conflict` warning.
- Seed/demo plans include only the default pathway.

## Offered seasons

The General Catalog does not list term offerings, so `offered` carries its
own provenance and confidence:

- `"offeredSource": "tentative-schedule"`, `"offeredYear": "2026-2027"` —
  the course is listed for exactly those terms on a department/OASA
  tentative term-offerings page for that academic year. Strongest signal
  available, but tentative schedules change (and a course offered only in
  Fall one year may rotate).
- `"offeredSource": "historical-pattern"`, `"offeredYear": "25F-27W"` (or a
  prior academic year) — the course actually ran in those seasons in the
  public Schedule of Classes over that window (union across terms), or was
  listed for them in a prior year. A pattern, **not a guarantee** it will
  run in that season again.
- `"offered": null` (source/year also null) — unknown, including courses
  explicitly not offered in the tentative year. No seasonal warning.

The engine's seasonal-warning wording follows the source ("…on the
2026-2027 tentative schedule…" vs "historically ran in Winter-only … not a
guarantee; verify in the tentative schedule"). Legacy entries without
`offeredSource` are treated as unverified provenance. `offered` must be
non-empty when present; Summer counts as a season where a department
lists it.

## Refreshing course data

`python3 scripts/refresh-catalog-data.py [--apply]` verifies title, units,
prerequisites, and corequisites against public UCLA General Catalog course
pages (throttled, cache-first, stops on HTTP 429). The official UCLA
Courses/Classes API is staff-gated via Registrar's Service Request, so the
project uses public sources only; see the script header and README.

`python3 scripts/refresh-seasons.py [--apply]` refreshes `offered` /
`offeredSource` / `offeredYear` from department tentative term-offerings
pages (Samueli departments + school-wide ENGR via seasoasa.ucla.edu, plus
Chemistry and Mathematics) and, for subjects without a tentative page
(Physics, Life Sciences, Statistics, EPS SCI, Environment, MIMG,
Neuroscience), from recent public Schedule of Classes terms as a
historical pattern. Throttled, cache-first (`.catalog-cache/seasons/`),
stops on HTTP 429/529 and applies nothing unless every page parsed.
Re-run each academic year with `--tentative-year`/`--soc-terms` updated;
see the script header for the exact rules (struck-through cancellations,
explicit not-offered courses, Schedule of Classes pagination limits).
