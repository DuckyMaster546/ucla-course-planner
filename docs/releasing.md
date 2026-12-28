# Releasing (maintainer guide)

Releases ship three things from one trigger: a **GitHub Release** (tag +
notes + downloadable assets) and **GitHub Packages** (npm packages students/
developers can install). Nothing publishes on ordinary pushes.

## Cut a release in 3 steps

1. **Bump the version** — run `npm run bump -- <version>` (e.g.
   `npm run bump -- 2.0.1`; add `--dry-run` to preview). It moves items from
   `[Unreleased]` in `CHANGELOG.md` into a new `## [X.Y.Z] - YYYY-MM-DD`
   section (the release workflow uses that section as the GitHub Release
   notes), leaves a fresh `[Unreleased]` heading, updates the compare links,
   and bumps the aligned `version` in root + `packages/*/package.json` +
   `apps/web/package.json`, the workspace entries in `package-lock.json`,
   and the MCP `serverInfo.version` (single version scheme for the whole
   repo; see CONTRIBUTING.md). Add any missing changelog notes before
   committing.
2. **Push to `main`** and wait for CI (`.github/workflows/ci.yml`) to go green.
3. **Run the Release workflow** — GitHub → Actions → *Release* → *Run
   workflow* → enter the version (e.g. `1.2.0`). (Pushing a `v1.2.0` tag
   works too.) It re-runs tests/validate-data/typecheck/build, stages
   packages, creates the tag + GitHub Release with assets, and publishes
   packages. No local tokens needed: it uses the workflow `GITHUB_TOKEN`
   (`contents: write` + `packages: write`).

## What gets published

| Artifact | Where | Contents |
|---|---|---|
| `@duckymaster546/ucla-planner-core` | GitHub Packages (npm) | Engine: validation, progress, GPA, import parsers, reports (compiled JS + types) |
| `@duckymaster546/ucla-planner-cli` | GitHub Packages (npm) | `ucla-planner` CLI, data bundled |
| `@duckymaster546/ucla-planner-mcp` | GitHub Packages (npm) | MCP server (stdio bin + HTTP entry), data bundled |
| `*.tgz` tarballs | GitHub Release assets | Same three packages, direct download |
| `ucla-course-planner-data-vX.Y.Z.zip` | GitHub Release assets | `data/` + `examples/` snapshot |

**Naming/scope decision:** GitHub Packages npm requires the scope to match
the repo owner, so published packages are `@duckymaster546/ucla-planner-*`.
The monorepo keeps its internal `@ucla-course-planner/*` names;
`scripts/stage-packages.mjs` compiles, renames scope + cross-dependencies,
and bundles `data/` into CLI/MCP at release time. No internal imports change.

## Installing the packages (users)

GitHub Packages npm requires auth even for public packages. Users need a
GitHub personal access token with `read:packages`, then:

```bash
# .npmrc (project or ~/)
@duckymaster546:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=YOUR_GITHUB_TOKEN
```

```bash
npm install -g @duckymaster546/ucla-planner-cli   # ucla-planner command
npm install -g @duckymaster546/ucla-planner-mcp   # ucla-planner-mcp (stdio)
npm install @duckymaster546/ucla-planner-core     # engine as a library
```

That auth friction is the known downside of GitHub Packages; publishing to
public npmjs.com (no auth to install) is the future alternative once the
project wants a public registry presence — the staged packages publish there
unchanged apart from registry/scope.

## Versioning

SemVer, one version for the whole repo:

- **Patch** (1.1.x): data-only updates (catalog corrections, closing
  `todos`), bug fixes, docs.
- **Minor** (1.x.0): new features, new majors/minors data, new CLI/MCP tools.
- **Major** (x.0.0): breaking plan-format or API changes (with migration notes).
