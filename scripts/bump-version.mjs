#!/usr/bin/env node
/**
 * One-click version bump for the whole monorepo.
 *
 *   npm run bump -- <semver>        e.g. npm run bump -- 2.0.1
 *   npm run bump -- <semver> --dry-run   (show what would change, write nothing)
 *
 * Updates, in one go:
 *   - "version" in root package.json, packages/planner-core, packages/cli,
 *     packages/mcp-server, apps/web
 *   - the 6 workspace version entries in package-lock.json (top-level,
 *     packages[""], apps/web, packages/*) — dependency versions untouched,
 *     formatting preserved (no re-serialization, so "peer": true stays)
 *   - serverInfo.version in packages/mcp-server/src/server.ts
 *   - CHANGELOG.md: moves ## [Unreleased] into ## [<version>] - YYYY-MM-DD,
 *     leaves a fresh empty ## [Unreleased], updates the compare links
 *
 * Does not commit, tag, or push. After bumping: run the checks, commit,
 * push, then run the Release workflow (see docs/releasing.md).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2).filter((a) => a !== "--");
const dryRun = args.includes("--dry-run");
const positional = args.filter((a) => !a.startsWith("--"));

function fail(msg) {
  console.error("bump-version: " + msg);
  process.exit(1);
}

if (positional.length !== 1) {
  fail("usage: npm run bump -- <semver> [--dry-run]   (e.g. npm run bump -- 2.0.1)");
}
const version = positional[0];
// SemVer 2.0.0 grammar (https://semver.org), no leading "v".
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
if (!SEMVER.test(version)) {
  fail(`"${version}" is not a valid semver version (expected e.g. 2.0.1 or 2.1.0-beta.1, no "v" prefix)`);
}

const PACKAGE_FILES = [
  "package.json",
  "packages/planner-core/package.json",
  "packages/cli/package.json",
  "packages/mcp-server/package.json",
  "apps/web/package.json",
];
const LOCK_KEYS = ["", "apps/web", "packages/cli", "packages/mcp-server", "packages/planner-core"];

const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const writes = new Map(); // rel -> new contents

// --- current version -------------------------------------------------------
const current = JSON.parse(read("package.json")).version;
if (current === version) fail(`already at ${version}`);

// --- package.json files ----------------------------------------------------
for (const rel of PACKAGE_FILES) {
  const text = read(rel);
  const re = /^(\s*"version":\s*")([^"]+)(")/m;
  if (!re.test(text)) fail(`no "version" field found in ${rel}`);
  const next = text.replace(re, `$1${version}$3`);
  if (JSON.parse(next).version !== version) fail(`failed to update ${rel}`);
  writes.set(rel, next);
}

// --- package-lock.json (text edits scoped to workspace entries) -------------
{
  const rel = "package-lock.json";
  const lock = JSON.parse(read(rel));
  let text = read(rel);
  let edits = 0;

  // Top-level "version" (before "packages").
  const topRe = /^(\s{2}"version":\s*")([^"]+)(",?)$/m;
  const pkgsIdx = text.search(/^\s{2}"packages":\s*\{/m);
  if (pkgsIdx < 0) fail("package-lock.json: no \"packages\" object");
  const head = text.slice(0, pkgsIdx);
  if (!topRe.test(head)) fail("package-lock.json: no top-level version");
  text = head.replace(topRe, `$1${version}$3`) + text.slice(pkgsIdx);
  edits++;

  for (const key of LOCK_KEYS) {
    if (!lock.packages?.[key]) fail(`package-lock.json: missing packages[${JSON.stringify(key)}]`);
    // Find the entry header line: 4-space indent, "<key>": {
    const header = `\n    ${JSON.stringify(key)}: {`;
    const start = text.indexOf(header, text.search(/^\s{2}"packages":\s*\{/m));
    if (start < 0) fail(`package-lock.json: could not locate entry ${JSON.stringify(key)}`);
    // Entry ends at the next line indented with exactly 4 spaces + "}".
    const bodyStart = start + header.length;
    const endMatch = /\n    \}/.exec(text.slice(bodyStart));
    const end = endMatch ? bodyStart + endMatch.index : text.length;
    const body = text.slice(bodyStart, end);
    const vre = /(\n      "version":\s*")([^"]+)(")/;
    if (!vre.test(body)) fail(`package-lock.json: no version in entry ${JSON.stringify(key)}`);
    const old = vre.exec(body)[2];
    if (old !== lock.packages[key].version) fail(`package-lock.json: version mismatch in ${JSON.stringify(key)}`);
    text = text.slice(0, bodyStart) + body.replace(vre, `$1${version}$3`) + text.slice(end);
    edits++;
  }

  // Verify: exactly the 6 workspace entries changed, nothing else.
  const after = JSON.parse(text);
  const before = JSON.parse(read(rel));
  const diffs = [];
  const walk = (a, b, p) => {
    if (a === b) return;
    if (typeof a !== "object" || typeof b !== "object" || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) {
      diffs.push(p);
      return;
    }
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) walk(a[k], b[k], p + "/" + k);
  };
  walk(before, after, "");
  const expected = new Set(["/version", ...LOCK_KEYS.map((k) => `/packages/${k}/version`)]);
  const unexpected = diffs.filter((d) => !expected.has(d));
  if (unexpected.length) fail(`package-lock.json: unexpected changes at ${unexpected.join(", ")}`);
  if (edits !== 6) fail(`package-lock.json: expected 6 edits, made ${edits}`);
  writes.set(rel, text);
  console.log(`package-lock.json: ${diffs.length} workspace version entries -> ${version}`);
}

// --- MCP serverInfo.version ------------------------------------------------
{
  const rel = "packages/mcp-server/src/server.ts";
  const text = read(rel);
  const re = /(new McpServer\(\{\s*name:\s*"[^"]+",\s*version:\s*")([^"]+)(")/;
  if (!re.test(text)) fail(`${rel}: could not find McpServer({ name, version })`);
  writes.set(rel, text.replace(re, `$1${version}$3`));
}

// --- CHANGELOG.md ----------------------------------------------------------
{
  const rel = "CHANGELOG.md";
  const text = read(rel);
  if (new RegExp(`^## \\\[${version.replace(/[.+-]/g, "\\$&")}\\]`, "m").test(text)) {
    fail(`CHANGELOG.md already has a ## [${version}] section`);
  }
  const unrelRe = /^## \[Unreleased\][^\n]*\n/m;
  const m = unrelRe.exec(text);
  if (!m) fail("CHANGELOG.md: no ## [Unreleased] heading");
  const bodyStart = m.index + m[0].length;
  const nextHeading = /^## \[/m.exec(text.slice(bodyStart));
  const bodyEnd = nextHeading ? bodyStart + nextHeading.index : text.length;
  const body = text.slice(bodyStart, bodyEnd).replace(/^\n+/, "").replace(/\n+$/, "");
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  let next =
    text.slice(0, m.index) +
    "## [Unreleased]\n\n" +
    `## [${version}] - ${date}\n` +
    (body ? "\n" + body + "\n\n" : "\n") +
    text.slice(bodyEnd).replace(/^\n+/, "");

  // Compare links at the bottom.
  const linkRe = /^\[Unreleased\]:\s*(\S+?)\/compare\/v([^/\s]+)\.\.\.HEAD\s*$/m;
  const lm = linkRe.exec(next);
  if (lm) {
    const base = lm[1];
    next = next.replace(linkRe, `[Unreleased]: ${base}/compare/v${version}...HEAD`);
    const newLink = `[${version}]: ${base}/compare/v${lm[2]}...v${version}`;
    const anchor = `[Unreleased]: ${base}/compare/v${version}...HEAD`;
    next = next.replace(anchor, anchor + "\n" + newLink);
  } else {
    console.warn("bump-version: warning — no [Unreleased] compare link found; links left unchanged");
  }
  writes.set(rel, next);
  if (!body) console.log("CHANGELOG.md: [Unreleased] was empty — new section will have no entries yet");
}

// --- write -----------------------------------------------------------------
for (const [rel, contents] of writes) {
  if (!dryRun) fs.writeFileSync(path.join(root, rel), contents);
  console.log(`${dryRun ? "would update" : "updated"} ${rel}`);
}
console.log(`\n${dryRun ? "[dry run] " : ""}${current} -> ${version}`);
if (!dryRun) {
  console.log("Next: npm run validate-data && npm test && npm run typecheck && npm run build, then commit and push, then run the Release workflow.");
}
