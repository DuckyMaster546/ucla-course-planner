# Changelog

All notable changes to this project are documented here. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning follows
[Semantic Versioning](https://semver.org/) (see CONTRIBUTING.md: data-only
updates are patch releases, new majors/features are minor).

## [Unreleased]

### Added
- 100% client-side unofficial UCLA transcript import: upload or drag a
  transcript PDF (parsed in the browser with pdf.js) or .txt, or paste the
  text. Personal-info lines are ignored, retakes keep the best attempt,
  W/NP/U/F are flagged as no credit, cumulative GPA is shown for reference,
  and a review table lets students include/exclude courses before applying.
  New core export `parseUnofficialTranscript`.

## [2.0.0] - 2026-12-27

### Added
- AI-agent skill (`skills/ucla-course-planner/`, Claude Code format) that
  drives the CLI/MCP tools conversationally with anti-invention guardrails.
- MCP server (`packages/mcp-server`, stdio + Streamable HTTP) so Claude,
  ChatGPT, Gemini, Grok, Muse, and other MCP clients can connect as a custom
  connector — see `docs/connect-your-ai.md`. Stateless, no student-data
  retention.
- GPA planner (required-average math, per-quarter trajectory, abroad/repeat
  notes) in core, CLI (`gpa`), and MCP (`gpa_plan`).
- Graduation-check report (audit-style markdown) in core, CLI (`report`),
  and MCP (`graduation_report`).
- v2: offered-seasons data with confidence flags (538/620 course entries
  known, zero required/core unknown; `scripts/refresh-seasons.py`), DARS
  import hardening (31 parser tests), Bruinwalk per-course link-out,
  shareable scenario-comparison links, enrollment planning (appointment
  countdown, checklist, backup slots — no live seat counts, deferred to
  v2.1/future), PWA/offline.
- Release automation: GitHub Releases + GitHub Packages publishing via
  `.github/workflows/release.yml`; CI workflow.

## [1.1.0] - 2026-12-27

### Added
- Data completeness pass against the UCLA General Catalog: all 10 Samueli
  majors on the 2025-2026 catalog, course-level units/titles/prerequisites
  verified (204 courses), unverified flags ~0, contributor refresh script
  (`scripts/refresh-catalog-data.py`, throttled/cache-first, stops on 429).
- 8 minors as data with per-minor unique-units/residence rules; all 16
  Technical Breadth areas; Samueli GE structure; AP credit chart (25 exams).
- Mutually exclusive option/track alternatives (ChemE options, Materials
  Electronic, BioE tracks, Aerospace Aeronautics vs Space).
- Demo plan for every major; transfer 2yr/3yr demos for CSE + EE.
- Mobile/accessibility pass.

## [1.0.0] - 2026-12-27

### Added
- Interactive web planner + CLI over one shared TypeScript engine
  (`packages/planner-core`), identical plan JSON both ways.
- All 10 UCLA Samueli majors from official OASA/catalog sources, cited in
  data files with catalog year and known gaps.
- Transfer students first-class (105-unit cap, residency, IGETC, ASSIST /
  course-evaluation guidance); study abroad as a first-class term with
  approval workflow and UCEAP rules.
- Data import: DARS paste (review-before-apply), course list, CSV/JSON
  drag-drop, AP picker, transfer mapper, checklist wizard — all client-side.
- Scenario duplicate/compare and what-ifs (minor, abroad, internship
  quarter, fail/retake, major switch); placeholders for undecided slots.
- Apache-2.0 license.

[Unreleased]: https://github.com/DuckyMaster546/ucla-course-planner/compare/v2.0.0...HEAD
[2.0.0]: https://github.com/DuckyMaster546/ucla-course-planner/releases/tag/v2.0.0
[1.1.0]: https://github.com/DuckyMaster546/ucla-course-planner/releases/tag/v1.1.0
[1.0.0]: https://github.com/DuckyMaster546/ucla-course-planner/releases/tag/v1.0.0
