import { decodePlan, encodePlan, type Plan } from "@ucla-course-planner/core";

/**
 * Shareable links. The plan rides in the URL hash (never sent to a
 * server): `#plan=<base64url>`. A scenario comparison adds the two
 * scenario ids: `#plan=<base64url>&compare=<idA>,<idB>`.
 */

export function planShareHash(plan: Plan): string {
  return `#plan=${encodePlan(plan)}`;
}

export function compareShareHash(plan: Plan, scenarioIdA: string, scenarioIdB: string): string {
  return `${planShareHash(plan)}&compare=${encodeURIComponent(scenarioIdA)},${encodeURIComponent(scenarioIdB)}`;
}

export interface ParsedShareLink {
  plan: Plan | null;
  /** [scenarioIdA, scenarioIdB] when the link asks for a comparison. */
  compare: [string, string] | null;
}

export function parseShareLink(hash: string, search = ""): ParsedShareLink {
  const planMatch = hash.match(/#plan=([A-Za-z0-9_-]+)/);
  const plan = planMatch ? decodePlan(planMatch[1]) : null;

  let compare: [string, string] | null = null;
  const fromHash = hash.match(/[#&]compare=([^&]+)/);
  const fromSearch = new URLSearchParams(search).get("compare");
  const raw = fromHash ? decodeURIComponent(fromHash[1]) : fromSearch;
  if (raw) {
    const [a, b] = raw.split(",").map((s) => s.trim()).filter(Boolean);
    if (a && b && a !== b) compare = [a, b];
  }
  // Only honor a comparison the decoded plan actually contains.
  if (compare && plan) {
    const ids = new Set(plan.scenarios.map((s) => s.id));
    if (!ids.has(compare[0]) || !ids.has(compare[1])) compare = null;
  }
  return { plan, compare };
}
