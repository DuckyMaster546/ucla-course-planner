# Plan format & data map (reference for the ucla-course-planner skill)

The plan JSON is identical between the web app and the CLI. Authoritative
types: `packages/planner-core/src/types.ts`. Worked examples: `examples/*.json`
(freshman demo per major; transfer 2yr/3yr for CSE + EE).

## Plan

```jsonc
{
  "version": 1,                       // required, must be 1
  "majorId": "computer-science-and-engineering",
  "startFallYear": 2026,
  "minorName": null,                  // or exact name from data/ucla/shared/minors.json
  "entryType": "transfer",            // "freshman" | "transfer"
  "catalogYear": "2025-2026",
  "unitsEarnedBefore": 69,            // transfer/AP units before UCLA (cap/residency checks)
  "activeScenarioId": "<scenario id>",// CLI validates/checks/exports this scenario
  "scenarios": [ /* Scenario[] */ ]
}
```

## Scenario / Term

```jsonc
{ "id": "unique", "name": "Transfer 2-year", "terms": [ /* Term[] */ ] }

// Term
{
  "id": "unique",
  "season": "Fall",          // Fall | Winter | Spring | Summer
  "year": 2026,              // calendar year the term starts
  "note": "prior-credit",    // optional; "prior-credit" = completed credit bucket,
                             // also e.g. "internship", "leave", "part-time"
  "abroad": null,            // or AbroadTermInfo (below)
  "entries": [ /* PlanEntry[] */ ]
}
```

## PlanEntry

```jsonc
{
  "uid": "unique",
  "courseId": "CS 111",            // null for placeholder slots
  "placeholderLabel": null,        // e.g. "CS elective" when courseId is null
  "units": 4,
  "status": "planned",             // completed | in-progress | planned
  "creditType": "ucla",            // ucla | ap | transfer | cc | abroad
  "groupId": null,                 // requirement group id it satisfies, if specific
  // abroad-term slots only:
  "abroadSlotType": "major",       // major | technical-breadth | ge | minor | free-elective
  "abroadApproval": "idea",        // idea | needs-pre-approval | evaluation-submitted |
                                   // approved | denied | elective-credit-only
  "hostCourseTitle": "…"           // optional host-institution course name
}
```

## AbroadTermInfo

```jsonc
{
  "programType": "uceap-semester", // uceap-semester | uceap-quarter | uceap-summer | non-uceap
  "hostInstitution": "Lund University",
  "country": "Sweden",
  "language": "English",
  "estimatedUnits": 24,            // quarter units (1 semester unit = 1.5 quarter units)
  "estimatedCost": null,           // rough estimate only, label it as such
  "checklistDone": ["research-programs-courses"]  // ids from study-abroad.json checklist
}
```

## Editing rules

- Preserve existing `id`/`uid` values; new objects get fresh unique ids.
- To compare scenarios, duplicate a scenario with a new `id`/`name`, edit the
  copy, then set `activeScenarioId` to whichever scenario the CLI should
  `check`/`validate`/`export`/`abroad` next.
- After any edit, run `npm run cli -- validate plan.json` — the engine, not
  eyeballing, decides whether prerequisites/caps/rules hold.

## Data-file map (source of truth; cite catalog year + sources)

| File | Contents |
|---|---|
| `data/ucla/samueli/<major>.json` | Per-major courses (units, prereq AND/OR/coreq, offered seasons or `null`=unknown, `unverified` flags), requirement groups incl. mutually exclusive option/track alternatives, `sources`, `catalogYear`, `todos` |
| `data/ucla/shared/ge.json` | Samueli GE structure |
| `data/ucla/shared/technical-breadth.json` | 16 Technical Breadth areas + course lists |
| `data/ucla/shared/minors.json` | 8 minors with per-minor unique-units/residence `rules` |
| `data/ucla/shared/transfer-and-credit.json` | Transfer rules (105 cap, residency, CC, repeats), AP credit chart (25 exams), DARS access steps |
| `data/ucla/shared/study-abroad.json` | Abroad rules, 10-item approval checklist with lead times, term types/overlap, cost estimates, 12-program UCEAP shortlist |

Anything flagged `unverified` or listed in a file's `todos` is a known gap:
surface it to the student, never paper over it.
