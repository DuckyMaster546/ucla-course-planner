import type { Major, Plan, PlanEntry, Scenario, Season, Term } from "./types";
import { courseMap } from "./engine";

let counter = 0;
export function uid(): string {
  counter += 1;
  return `${Date.now().toString(36)}-${counter}-${Math.random().toString(36).slice(2, 8)}`;
}

const TERM_ORDER: Season[] = ["Fall", "Winter", "Spring", "Summer"];

/** Build `years` academic years of terms starting Fall of startFallYear. */
export function buildTerms(startFallYear: number, years = 4): Term[] {
  const terms: Term[] = [];
  for (let y = 0; y < years; y++) {
    for (const season of TERM_ORDER) {
      const year = season === "Fall" ? startFallYear + y : startFallYear + y + 1;
      terms.push({ id: uid(), season, year, entries: [] });
    }
  }
  return terms;
}

export function entryForCourse(
  major: Major,
  courseId: string,
  groupId: string | null = null,
): PlanEntry {
  const course = courseMap(major).get(courseId);
  return {
    uid: uid(),
    courseId,
    placeholderLabel: null,
    units: course?.units ?? 4,
    status: "planned",
    creditType: "ucla",
    groupId,
  };
}

export function placeholderEntry(label: string, groupId: string | null, units = 4): PlanEntry {
  return {
    uid: uid(),
    courseId: null,
    placeholderLabel: label,
    units,
    status: "planned",
    creditType: "ucla",
    groupId,
  };
}

/**
 * Seed a scenario from the major's official suggested plan when available;
 * otherwise lay required courses out in listed order, ~16 units per quarter.
 * Elective/placeholder groups become placeholder slots in later terms.
 */
export function seedScenario(major: Major, startFallYear: number, name = "Plan A"): Scenario {
  const terms = buildTerms(startFallYear, 5);
  const findTerm = (yearIdx: number, season: Season) =>
    terms.find(
      (t) =>
        t.season === season &&
        t.year === (season === "Fall" ? startFallYear + yearIdx : startFallYear + yearIdx + 1),
    );

  if (major.suggestedPlan && major.suggestedPlan.length > 0) {
    for (const slot of major.suggestedPlan) {
      const term = findTerm(slot.year - 1, slot.term);
      if (!term) continue;
      for (const courseId of slot.courseIds) {
        term.entries.push(entryForCourse(major, courseId));
      }
    }
  } else {
    const requiredRaw = [
      ...new Set(
        major.requirementGroups
          .filter((g) => g.kind === "required" && !g.alternativeSet)
          .flatMap((g) => g.courseIds),
      ),
    ];
    // Order by prerequisite depth so chains land in sequence.
    const cmap = courseMap(major);
    const depthMemo = new Map<string, number>();
    const depthOf = (id: string, visiting = new Set<string>()): number => {
      if (depthMemo.has(id)) return depthMemo.get(id)!;
      const course = cmap.get(id);
      if (!course || visiting.has(id)) return 0;
      visiting.add(id);
      const leaves: string[] = [];
      const collect = (e: unknown): void => {
        if (!e) return;
        if (typeof e === "string") leaves.push(e);
        else if (typeof e === "object" && e !== null && "all" in e)
          (e as { all: unknown[] }).all.forEach(collect);
        else if (typeof e === "object" && e !== null && "any" in e)
          (e as { any: unknown[] }).any.forEach(collect);
      };
      collect(course.prerequisites);
      const prereqDepth = leaves.length
        ? Math.max(...leaves.map((l) => depthOf(l, visiting))) + 1
        : 0;
      // Corequisites may be same-term, but should not be ordered after.
      const coreqDepth = course.corequisites.length
        ? Math.max(...course.corequisites.map((l) => depthOf(l, visiting)))
        : 0;
      const depth = Math.max(prereqDepth, coreqDepth);
      visiting.delete(id);
      depthMemo.set(id, depth);
      return depth;
    };
    const required = requiredRaw.sort((a, b) => depthOf(a) - depthOf(b));
    // Include catalog prerequisites that aren't themselves required-group
    // courses (e.g. PHYSICS 1A feeding PHYSICS 1B) so chains are complete.
    const withPrereqs = new Set(required);
    const addPrereqs = (id: string) => {
      const course = cmap.get(id);
      if (!course) return;
      const leaves: string[] = [];
      const collect = (e: unknown): void => {
        if (!e) return;
        if (typeof e === "string") leaves.push(e);
        else if (typeof e === "object" && e !== null && "all" in e)
          (e as { all: unknown[] }).all.forEach(collect);
        else if (typeof e === "object" && e !== null && "any" in e)
          (e as { any: unknown[] }).any.slice(0, 1).forEach(collect);
      };
      collect(course.prerequisites);
      for (const leaf of leaves) {
        if (cmap.has(leaf) && !withPrereqs.has(leaf)) {
          withPrereqs.add(leaf);
          addPrereqs(leaf);
        }
      }
    };
    required.forEach(addPrereqs);
    const ordered = [...withPrereqs].sort((a, b) => depthOf(a) - depthOf(b));

    const quarterTerms = terms.filter((t) => t.season !== "Summer");
    const placedTermIdx = new Map<string, number>();
    for (const courseId of ordered) {
      const entry = entryForCourse(major, courseId);
      // Earliest quarter: after every placed prerequisite, and no earlier
      // than its chain depth.
      let earliest = depthOf(courseId);
      const course = cmap.get(courseId);
      const leaves: string[] = [];
      const collect = (e: unknown): void => {
        if (!e) return;
        if (typeof e === "string") leaves.push(e);
        else if (typeof e === "object" && e !== null && "all" in e)
          (e as { all: unknown[] }).all.forEach(collect);
        else if (typeof e === "object" && e !== null && "any" in e)
          (e as { any: unknown[] }).any.forEach(collect);
      };
      collect(course?.prerequisites);
      for (const leaf of leaves) {
        const idx = placedTermIdx.get(leaf);
        if (idx !== undefined) earliest = Math.max(earliest, idx + 1);
      }
      for (const coreq of course?.corequisites ?? []) {
        const idx = placedTermIdx.get(coreq);
        if (idx !== undefined) earliest = Math.max(earliest, idx);
      }
      let idx = Math.min(earliest, quarterTerms.length - 1);
      while (
        idx < quarterTerms.length - 1 &&
        quarterTerms[idx].entries.reduce((sum, e) => sum + e.units, 0) + entry.units > 17
      ) {
        idx += 1;
      }
      quarterTerms[idx].entries.push(entry);
      placedTermIdx.set(courseId, idx);
    }
  }

  // Placeholder slots for choose-groups (electives, TBA, GE) in years 2-4.
  let placeholderTermIdx = terms.findIndex(
    (t) => t.season === "Fall" && t.year === startFallYear + 1,
  );
  for (const group of major.requirementGroups) {
    if (group.kind !== "choose" || !group.placeholderLabel || group.alternativeSet) continue;
    const slots =
      group.chooseCount ??
      (group.chooseUnits ? Math.ceil(group.chooseUnits / 4) : 1);
    for (let i = 0; i < slots; i++) {
      while (
        placeholderTermIdx < terms.length - 1 &&
        (terms[placeholderTermIdx].season === "Summer" ||
          terms[placeholderTermIdx].entries.reduce((s, e) => s + e.units, 0) > 13)
      ) {
        placeholderTermIdx += 1;
      }
      terms[placeholderTermIdx].entries.push(
        placeholderEntry(group.placeholderLabel, group.id),
      );
    }
  }

  return { id: uid(), name, terms };
}

export function createPlan(major: Major, startFallYear: number): Plan {
  const scenario = seedScenario(major, startFallYear);
  return {
    version: 1,
    majorId: major.id,
    startFallYear,
    minorName: null,
    scenarios: [scenario],
    activeScenarioId: scenario.id,
  };
}

export function duplicateScenario(plan: Plan, scenarioId: string): Plan {
  const source = plan.scenarios.find((s) => s.id === scenarioId);
  if (!source) return plan;
  const copy: Scenario = JSON.parse(JSON.stringify(source));
  copy.id = uid();
  copy.name = `${source.name} (copy)`;
  for (const term of copy.terms) {
    term.id = uid();
    for (const entry of term.entries) entry.uid = uid();
  }
  return { ...plan, scenarios: [...plan.scenarios, copy], activeScenarioId: copy.id };
}

/** Encode a plan for a shareable URL hash (base64url of UTF-8 JSON). */
export function encodePlan(plan: Plan): string {
  const json = JSON.stringify(plan);
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodePlan(encoded: string): Plan | null {
  try {
    const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const plan = JSON.parse(new TextDecoder().decode(bytes)) as Plan;
    if (plan.version !== 1 || !Array.isArray(plan.scenarios)) return null;
    return plan;
  } catch {
    return null;
  }
}
