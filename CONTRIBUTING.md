# Contributing

Thanks for helping UCLA students plan better. The highest-value contributions
are **data fixes**: closing the `todos` and `unverified` flags in `data/`.

## Ground rules

1. **Official sources only** — SEAS OASA (seasoasa.ucla.edu), UCLA General
   Catalog (catalog.registrar.ucla.edu), department pages, UCEAP. Put every
   source URL in the file's `sources` array.
2. **Never invent a requirement.** If you cannot verify a detail, flag it
   `"unverified": true` and add a `todos` entry explaining the gap.
3. **No personal data** anywhere in the repo — no real student plans, names,
   UIDs, or DARS pastes. Demo plans must be anonymized/generic; parser test
   fixtures must be synthetic.
4. **Privacy is a feature.** Import parsing stays client-side. Nothing that
   requires a student's UCLA credentials or scrapes MyUCLA will be merged.

## Fix or add major data

Data lives in `data/ucla/samueli/<major-id>.json`; shared data (GE, Technical
Breadth, minors, transfer/AP, study abroad) in `data/ucla/shared/`. The full
schema is documented in [docs/DATA_SCHEMA.md](docs/DATA_SCHEMA.md).

Typical data PR:

1. Pick a `todos` item or `unverified` course in a data file.
2. Verify it against an official source; update the JSON, remove the flag/todo,
   add the source URL, and bump `lastVerified`.
3. Run `npm run validate-data` and `npm test`.

Course-level data (title/units/prerequisites/corequisites) can be refreshed
from public General Catalog course pages with
`python3 scripts/refresh-catalog-data.py --apply` — throttled and cache-first;
do not lower the delay or parallelize, and stop if the site rate-limits
(HTTP 429). The official UCLA Courses/Classes API is staff-gated via
Registrar's Service Request, so public sources only; see the script header.
Review the script's diff output before committing — requisite prose parsing
is heuristic and unparsable fragments stay flagged `unverified`.

Adding a new major (e.g. an L&S major for v3): copy an existing major file,
fill in requirement groups + courses from official sources, register it in
`apps/web/src/lib/data/index.ts`, and add a demo plan via
`npx tsx scripts/generate-examples.ts`.

## Code contributions

```bash
npm install
npm run dev          # web app
npm test             # engine + parser tests
npm run typecheck    # core + cli + web
npm run validate-data
npm run build
```

- Engine logic goes in `packages/planner-core` (pure TypeScript, no React/DOM)
  with unit tests in `tests/`.
- Web UI in `apps/web`, CLI commands in `packages/cli`. Both must keep reading
  and writing the same plan JSON format.
- Accessibility: keyboard alternatives for drag-and-drop, aria labels, focus
  states, `prefers-reduced-motion` respect. Plain-language warnings — say what
  is wrong and what to do about it.

## AI-agent skill

`skills/ucla-course-planner/SKILL.md` teaches AI agents (Claude Code format)
to plan with the CLI as source of truth. If you add/rename a CLI command or
flag, or change the plan JSON format, update the skill (and its
`references/plan-format.md`) in the same PR, and re-run the skill's workflow
end-to-end against the real CLI before merging. The skill must never document
a command that doesn't exist.

## Versioning & releases

One SemVer version for the whole repo (root + all `packages/*` + `apps/web`
package.json stay in sync): **patch** = data-only updates/bug fixes/docs,
**minor** = new features/majors/tools, **major** = breaking plan-format/API
changes. Note user-facing changes under `[Unreleased]` in
[CHANGELOG.md](CHANGELOG.md). Maintainers cut releases with the Release
workflow — see [docs/releasing.md](docs/releasing.md). Published packages are
`@duckymaster546/ucla-planner-*` on GitHub Packages (scope must match the repo
owner); internal workspace names stay `@ucla-course-planner/*` and
`scripts/stage-packages.mjs` handles the rename at release time.

## License

By contributing you agree your contributions are licensed under the Apache
License 2.0 (see [LICENSE](LICENSE)).
