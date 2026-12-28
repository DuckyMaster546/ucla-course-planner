#!/usr/bin/env node
/**
 * Stage publishable npm packages for GitHub Packages.
 *
 * Why staging instead of renaming workspace packages: GitHub Packages npm
 * requires the package scope to match the repo owner (@duckymaster546), while
 * the monorepo uses @ucla-course-planner/* internally. Staging compiles TS to
 * JS, renames scope + cross-deps, and bundles data/ into cli + mcp-server so
 * installed packages work standalone. Internal imports never change.
 *
 * Usage: node scripts/stage-packages.mjs <version> [outDir]
 * Output: <outDir>/{core,cli,mcp-server} ready for `npm publish`.
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const version = process.argv[2];
if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error("Usage: node scripts/stage-packages.mjs <semver> [outDir]");
  process.exit(2);
}
const root = resolve(import.meta.dirname, "..");
const out = resolve(process.argv[3] ?? join(root, ".release-stage"));
rmSync(out, { recursive: true, force: true });

const SCOPE = "@duckymaster546";
const NAMES = {
  core: `${SCOPE}/ucla-planner-core`,
  cli: `${SCOPE}/ucla-planner-cli`,
  "mcp-server": `${SCOPE}/ucla-planner-mcp`,
};
const REPO = {
  type: "git",
  url: "https://github.com/DuckyMaster546/ucla-course-planner.git",
};

function compile(srcDir, outDir) {
  execFileSync(
    "npx",
    [
      "tsc", join(srcDir, "*.ts"),
      "--outDir", outDir,
      "--module", "esnext", "--moduleResolution", "bundler", "--strict", "false",
      "--target", "es2022", "--declaration", "--skipLibCheck",
      "--esModuleInterop", "--resolveJsonModule",
    ],
    { cwd: root, stdio: "inherit", shell: true },
  );
}

function rewriteImports(dir) {
  for (const f of readdirSync(dir, { recursive: true })) {
    if (!String(f).endsWith(".js") && !String(f).endsWith(".d.ts")) continue;
    const path = join(dir, String(f));
    let text = readFileSync(path, "utf8");
    text = text
      .replaceAll("@ucla-course-planner/core", NAMES.core)
      // extensionless relative imports -> .js for Node ESM
      .replace(/(from\s+["'])(\.\.?\/[^"']*?)(["'])/g, (m, a, spec, b) =>
        spec.endsWith(".js") || spec.endsWith(".json") ? m : `${a}${spec}.js${b}`,
      )
      .replace(/^#!.*\n/, "#!/usr/bin/env node\n");
    writeFileSync(path, text);
  }
}

function stage(key, pkg) {
  const dir = join(out, key);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
  cpSync(join(root, "LICENSE"), join(dir, "LICENSE"));
  cpSync(join(root, "README.md"), join(dir, "README.md"));
  return dir;
}

const base = {
  version,
  license: "Apache-2.0",
  repository: REPO,
  publishConfig: { registry: "https://npm.pkg.github.com" },
  files: ["dist", "data", "LICENSE", "README.md"],
  type: "module",
  engines: { node: ">=20" },
};

// core
{
  const dir = stage("core", {
    ...base,
    name: NAMES.core,
    description: "UCLA Samueli course-planner engine: validation, requirement progress, GPA, import parsers, graduation reports.",
    main: "dist/index.js",
    types: "dist/index.d.ts",
    exports: { ".": { types: "./dist/index.d.ts", default: "./dist/index.js" } },
    dependencies: { zod: "^3.24.1" },
  });
  compile(join(root, "packages/planner-core/src"), join(dir, "dist"));
  rewriteImports(join(dir, "dist"));
}

// cli (bundles data/)
{
  const dir = stage("cli", {
    ...base,
    name: NAMES.cli,
    description: "CLI for the UCLA Samueli course planner (validate/check/export/GPA/report).",
    bin: { "ucla-planner": "dist/index.js" },
    dependencies: { [NAMES.core]: version },
  });
  compile(join(root, "packages/cli/src"), join(dir, "dist"));
  rewriteImports(join(dir, "dist"));
  cpSync(join(root, "data"), join(dir, "data"), { recursive: true });
}

// mcp-server (bundles data/)
{
  const dir = stage("mcp-server", {
    ...base,
    name: NAMES["mcp-server"],
    description: "MCP server for the UCLA Samueli course planner — connect Claude/ChatGPT/Gemini/Grok/Muse.",
    main: "dist/http.js",
    bin: { "ucla-planner-mcp": "dist/stdio.js" },
    dependencies: {
      [NAMES.core]: version,
      "@modelcontextprotocol/sdk": "^1.32.3",
      zod: "^3.24.1",
    },
  });
  compile(join(root, "packages/mcp-server/src"), join(dir, "dist"));
  rewriteImports(join(dir, "dist"));
  cpSync(join(root, "data"), join(dir, "data"), { recursive: true });
}

console.log(`Staged ${Object.values(NAMES).join(", ")} @ ${version} in ${out}`);
