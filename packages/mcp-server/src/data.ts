import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Major, MinorRules } from "@ucla-course-planner/core";

const here = dirname(fileURLToPath(import.meta.url));
// packages/mcp-server/src -> repo root data dir. Override with UCLA_PLANNER_DATA_DIR
// when deploying the server outside the repo checkout.
import { existsSync } from "node:fs";
// Also probe from the working directory so bundled hosts (e.g. the Next.js
// /mcp route on Vercel, where import.meta.url points into .next/) still find it.
function resolveDataDir(): string {
  if (process.env.UCLA_PLANNER_DATA_DIR) return process.env.UCLA_PLANNER_DATA_DIR;
  const candidates = [
    resolve(here, "../data/ucla"),
    resolve(here, "../../../data/ucla"),
    resolve(process.cwd(), "data/ucla"),
    resolve(process.cwd(), "../../data/ucla"),
    resolve(process.cwd(), "../data/ucla"),
  ];
  return (
    candidates.find((dir) => existsSync(join(dir, "samueli"))) ??
    resolve(here, "../../../data/ucla")
  );
}
export const DATA_DIR = resolveDataDir();

let majorsCache: Major[] | null = null;

export function loadMajors(): Major[] {
  if (!majorsCache) {
    const dir = join(DATA_DIR, "samueli");
    majorsCache = readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as Major)
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  return majorsCache;
}

const ALIASES: Record<string, string> = {
  cse: "computer-science-and-engineering",
  cs: "computer-science",
  ce: "computer-engineering",
  ee: "electrical-engineering",
  me: "mechanical-engineering",
  ae: "aerospace-engineering",
  aero: "aerospace-engineering",
  bioe: "bioengineering",
  cheme: "chemical-engineering",
  chem: "chemical-engineering",
  civil: "civil-engineering",
  materials: "materials-engineering",
  mse: "materials-engineering",
};

export function findMajor(query: string): Major {
  const majors = loadMajors();
  const q = query.toLowerCase().trim();
  const id = ALIASES[q] ?? q;
  const major =
    majors.find((m) => m.id === id) ??
    majors.find((m) => m.name.toLowerCase().includes(q));
  if (!major) {
    throw new Error(
      `Unknown major "${query}". Valid majors: ${majors.map((m) => m.id).join(", ")} (aliases: cse, cs, ce, ee, me, ae, bioe, cheme, civil, materials).`,
    );
  }
  return major;
}

export function minorRulesFor(minorName: string | null | undefined): MinorRules | undefined {
  if (!minorName) return undefined;
  try {
    const data = JSON.parse(
      readFileSync(join(DATA_DIR, "shared", "minors.json"), "utf8"),
    ) as { minors: { name: string; rules?: MinorRules }[] };
    return data.minors.find((m) => m.name === minorName)?.rules;
  } catch {
    return undefined;
  }
}

export function loadShared(name: string): unknown {
  return JSON.parse(readFileSync(join(DATA_DIR, "shared", name), "utf8"));
}
