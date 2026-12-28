import type {
  Course,
  GroupProgress,
  Major,
  MinorRules,
  PlanEntry,
  PrereqExpr,
  Scenario,
  Term,
  Warning,
} from "./types";

/** Samueli undergraduates generally need approval above this many units/quarter. */
export const UNIT_CAP = 21;
export const OVERLOAD_UNITS = 19;
export const MIN_FULL_TIME_UNITS = 12;
/**
 * Default minor rules when the specific minor is unknown. Catalog check
 * (2026-12-27): 20 units unique to the minor is universal for the minors in
 * data/ucla/shared/minors.json, but "upper-division" and a 16-unit residence
 * rule are per-minor (e.g. Environmental Engineering states both; Accounting
 * requires all upper-division minor courses at UCLA; several minors state no
 * residence rule). Pass per-minor MinorRules where known.
 */
export const MINOR_UNIQUE_UNITS = 20;
export const MINOR_RESIDENCE_UNITS = 16;
export const DEFAULT_MINOR_RULES: MinorRules = {
  uniqueUnits: MINOR_UNIQUE_UNITS,
  residenceUnits: MINOR_RESIDENCE_UNITS,
};

export function courseMap(major: Major): Map<string, Course> {
  return new Map(major.courses.map((c) => [c.id, c]));
}

export function termUnits(term: Term): number {
  return term.entries.reduce((sum, e) => sum + e.units, 0);
}

export function termLabel(term: Term): string {
  return `${term.season} ${term.year}`;
}

/** Evaluate a prerequisite expression against a set of completed course ids. */
export function prereqSatisfied(expr: PrereqExpr | null, done: Set<string>): boolean {
  if (expr === null) return true;
  if (typeof expr === "string") return done.has(expr);
  if ("all" in expr) return expr.all.every((e) => prereqSatisfied(e, done));
  return expr.any.some((e) => prereqSatisfied(e, done));
}

/** Human-readable list of the leaf courses still missing for an expression. */
export function missingPrereqs(expr: PrereqExpr | null, done: Set<string>): string[] {
  if (expr === null || prereqSatisfied(expr, done)) return [];
  if (typeof expr === "string") return [expr];
  if ("all" in expr) return expr.all.flatMap((e) => missingPrereqs(e, done));
  // OR: report the cheapest branch's missing leaves as alternatives.
  const branches = expr.any.map((e) => missingPrereqs(e, done));
  branches.sort((a, b) => a.length - b.length);
  return branches[0] ?? [];
}

function entriesBefore(scenario: Scenario, termIndex: number): PlanEntry[] {
  return scenario.terms.slice(0, termIndex).flatMap((t) => t.entries);
}

export interface ValidateOptions {
  unitCap?: number;
  /** Course ids that count toward Technical Breadth areas (for double-count check). */
  technicalBreadthCourseIds?: Set<string>;
}

export function validateScenario(
  scenario: Scenario,
  major: Major,
  options: ValidateOptions = {},
): Warning[] {
  const warnings: Warning[] = [];
  const courses = courseMap(major);
  const cap = options.unitCap ?? UNIT_CAP;
  const seen = new Map<string, string>(); // courseId -> first term label

  scenario.terms.forEach((term, termIndex) => {
    const units = termUnits(term);
    const label = termLabel(term);
    // Prior-credit buckets (transfer/AP) are not a real term load.
    const isPriorCredit = term.note === "prior-credit";
    if (!isPriorCredit && units > cap) {
      warnings.push({
        severity: "error",
        code: "unit-cap",
        message: `${label} has ${units} units — above the ${cap}-unit cap (excess units need approval).`,
        termId: term.id,
      });
    } else if (!isPriorCredit && units >= OVERLOAD_UNITS) {
      warnings.push({
        severity: "warning",
        code: "overload",
        message: `${label} is a heavy load at ${units} units.`,
        termId: term.id,
      });
    }
    if (!isPriorCredit && units > 0 && units < MIN_FULL_TIME_UNITS && term.season !== "Summer") {
      warnings.push({
        severity: "info",
        code: "part-time",
        message: `${label} is ${units} units — below the ${MIN_FULL_TIME_UNITS}-unit full-time minimum (can affect aid/visa status).`,
        termId: term.id,
      });
    }

    const doneBefore = new Set(
      entriesBefore(scenario, termIndex)
        .map((e) => e.courseId)
        .filter((id): id is string => id !== null),
    );
    const inTerm = new Set(
      term.entries.map((e) => e.courseId).filter((id): id is string => id !== null),
    );

    for (const entry of term.entries) {
      if (!entry.courseId) continue;
      const course = courses.get(entry.courseId);

      if (seen.has(entry.courseId)) {
        warnings.push({
          severity: "warning",
          code: "duplicate",
          message: `${entry.courseId} appears in both ${seen.get(entry.courseId)} and ${label}. Only keep duplicates for intentional retakes.`,
          termId: term.id,
          courseId: entry.courseId,
        });
      } else {
        seen.set(entry.courseId, label);
      }

      if (!course) continue;

      const missing = missingPrereqs(course.prerequisites, doneBefore);
      if (missing.length > 0 && entry.creditType === "ucla") {
        warnings.push({
          severity: "error",
          code: "prerequisite",
          message: `${course.id} in ${label} is missing prerequisite(s): ${missing.join(", ")} (must be in an earlier term).`,
          termId: term.id,
          courseId: course.id,
        });
      }
      for (const coreq of course.corequisites) {
        if (!doneBefore.has(coreq) && !inTerm.has(coreq)) {
          warnings.push({
            severity: "warning",
            code: "corequisite",
            message: `${course.id} in ${label} lists ${coreq} as a corequisite — schedule it in the same or an earlier term.`,
            termId: term.id,
            courseId: course.id,
          });
        }
      }
      if (course.offered && !course.offered.includes(term.season) && entry.creditType === "ucla") {
        const seasons = course.offered.join("/");
        const only = course.offered.length === 1 ? `${seasons}-only` : seasons;
        // Confidence wording follows provenance: a tentative schedule is a
        // department plan for a named year; a historical pattern only says
        // the course ran in those seasons recently — not a guarantee.
        const message =
          course.offeredSource === "tentative-schedule"
            ? `${course.id} is ${only} on the ${course.offeredYear ?? "current"} tentative schedule — not ${term.season}. Tentative schedules change; verify before relying on this.`
            : course.offeredSource === "historical-pattern"
              ? `${course.id} historically ran in ${only} (recent Schedule of Classes${course.offeredYear ? `, ${course.offeredYear}` : ""}) — not ${term.season}. That is a pattern, not a guarantee; verify in the tentative schedule.`
              : `${course.id} is typically offered in ${seasons} — not ${term.season}. Check the tentative schedule.`;
        warnings.push({
          severity: "warning",
          code: "seasonal-offering",
          message,
          termId: term.id,
          courseId: course.id,
        });
      }
      if (entry.creditType === "abroad") {
        warnings.push({
          severity: "info",
          code: "abroad-approval",
          message: `${course.id} via study abroad needs department pre-approval to count toward a specific requirement; UCEAP grades count in your UCLA GPA.`,
          termId: term.id,
          courseId: course.id,
        });
      }
      if (entry.creditType === "cc" && term.season !== "Summer" && entry.status === "planned") {
        warnings.push({
          severity: "warning",
          code: "cc-concurrent",
          message: `${course.id} at a community college in ${label}: Samueli generally allows concurrent enrollment elsewhere only in summer. Verify with OASA.`,
          termId: term.id,
          courseId: course.id,
        });
      }
    }
  });

  // Technical Breadth double-counting: a course tagged for TBA must not also
  // be one of the major's own required/choose-group courses.
  const majorCourseIds = new Set(
    major.requirementGroups
      .filter((g) => g.id !== "technical-breadth" && g.id !== "general-education")
      .flatMap((g) => g.courseIds),
  );
  for (const term of scenario.terms) {
    for (const entry of term.entries) {
      if (
        entry.courseId &&
        entry.groupId === "technical-breadth" &&
        majorCourseIds.has(entry.courseId)
      ) {
        warnings.push({
          severity: "error",
          code: "tba-double-count",
          message: `${entry.courseId} is tagged Technical Breadth but also counts toward a major requirement — Technical Breadth courses cannot double-count.`,
          termId: term.id,
          courseId: entry.courseId,
        });
      }
    }
  }

  // Mutually exclusive alternative pathways (options/tracks): entries tagged
  // to groups from two different options in the same set cannot both count.
  const altOptions = new Map<string, Set<string>>();
  for (const group of major.requirementGroups) {
    if (!group.alternativeSet) continue;
    const tagged = scenario.terms.some((t) =>
      t.entries.some((e) => e.groupId === group.id),
    );
    if (tagged) {
      if (!altOptions.has(group.alternativeSet)) altOptions.set(group.alternativeSet, new Set());
      altOptions.get(group.alternativeSet)!.add(group.alternativeOption ?? group.id);
    }
  }
  for (const [set, options] of altOptions) {
    if (options.size > 1) {
      warnings.push({
        severity: "warning",
        code: "alternative-conflict",
        message: `Entries are tagged to mutually exclusive alternatives (${[...options].join(" vs ")} in ${set}). Only one option/track counts toward the degree — pick one pathway.`,
      });
    }
  }

  return warnings;
}

export function groupProgress(scenario: Scenario, major: Major): GroupProgress[] {
  const courses = courseMap(major);
  const allEntries = scenario.terms.flatMap((t) => t.entries);
  const takenIds = new Set(
    allEntries.map((e) => e.courseId).filter((id): id is string => id !== null),
  );

  // An alternative group counts only if the student tagged entries to it.
  const selectedAltOptions = new Set(
    major.requirementGroups
      .filter(
        (g) =>
          g.alternativeSet &&
          allEntries.some((e) => e.groupId === g.id),
      )
      .map((g) => `${g.alternativeSet}:${g.alternativeOption ?? g.id}`),
  );

  return major.requirementGroups.map((group) => {
    const tagged = allEntries.filter((e) => e.groupId === group.id);
    const inGroup = allEntries.filter(
      (e) => e.courseId !== null && group.courseIds.includes(e.courseId),
    );
    // Unique entries counting toward this group (tagged placeholders + listed courses).
    const counting = new Map<string, PlanEntry>();
    for (const e of [...tagged, ...inGroup]) counting.set(e.uid, e);
    const countingList = [...counting.values()];
    const units = countingList.reduce((s, e) => s + e.units, 0);

    let required: number;
    let satisfied: number;
    let unit: "courses" | "units";
    if (group.kind === "required") {
      required = group.courseIds.length;
      satisfied = group.courseIds.filter((id) => takenIds.has(id)).length;
      unit = "courses";
    } else if (group.chooseUnits !== null) {
      required = group.chooseUnits;
      satisfied = Math.min(units, required);
      unit = "units";
    } else {
      required = group.chooseCount ?? 0;
      satisfied = Math.min(countingList.length, required);
      unit = "courses";
    }

    return {
      groupId: group.id,
      name: group.name,
      satisfied,
      required,
      unit,
      complete: required > 0 && satisfied >= required,
      missingCourseIds:
        group.kind === "required"
          ? group.courseIds.filter((id) => !takenIds.has(id) && courses.has(id))
          : [],
      unverified: group.unverified ?? false,
      alternativeSet: group.alternativeSet ?? null,
      countsTowardDegree:
        !group.alternativeSet ||
        selectedAltOptions.has(
          `${group.alternativeSet}:${group.alternativeOption ?? group.id}`,
        ),
    };
  });
}

/**
 * Generic minor check: entries tagged groupId "minor" must total at least
 * MINOR_UNIQUE_UNITS that do not also count toward major requirement groups,
 * with at least MINOR_RESIDENCE_UNITS taken at UCLA.
 */
export function minorProgress(
  scenario: Scenario,
  major: Major,
  rules: MinorRules = DEFAULT_MINOR_RULES,
): { uniqueUnits: number; residenceUnits: number; totalUnits: number; warnings: Warning[] } {
  const majorCourseIds = new Set(
    major.requirementGroups.flatMap((g) => g.courseIds),
  );
  const minorEntries = scenario.terms
    .flatMap((t) => t.entries)
    .filter((e) => e.groupId === "minor");
  const uniqueUnits = minorEntries
    .filter((e) => !e.courseId || !majorCourseIds.has(e.courseId))
    .reduce((s, e) => s + e.units, 0);
  const residenceUnits = minorEntries
    .filter((e) => e.creditType === "ucla")
    .reduce((s, e) => s + e.units, 0);
  const totalUnits = minorEntries.reduce((s, e) => s + e.units, 0);
  const warnings: Warning[] = [];
  if (minorEntries.length > 0 && uniqueUnits < rules.uniqueUnits) {
    warnings.push({
      severity: "warning",
      code: "minor-unique-units",
      message: `Minor has ${uniqueUnits} unique units — this minor needs at least ${rules.uniqueUnits}${rules.uniqueUpperDivision ? " upper-division" : ""} units that don't count toward your major or another minor.`,
    });
  }
  if (
    rules.residenceUnits !== null &&
    minorEntries.length > 0 &&
    residenceUnits < rules.residenceUnits
  ) {
    warnings.push({
      severity: "warning",
      code: "minor-residence",
      message: `Minor has ${residenceUnits} units in residence at UCLA — at least ${rules.residenceUnits} are required for this minor.`,
    });
  }
  return { uniqueUnits, residenceUnits, totalUnits, warnings };
}

export interface ScenarioStats {
  totalUnits: number;
  completedUnits: number;
  termsUsed: number;
  quartersToGraduation: number; // non-summer terms with entries
  lastTermLabel: string | null;
  maxTermUnits: number;
  avgUnitsPerQuarter: number;
  estimatedCost: number;
}

export interface CostAssumptions {
  /** Rough per-quarter cost of attendance (tuition/fees/housing/food), resident. */
  costPerQuarter: number;
  costPerSummerUnit: number;
}

export const DEFAULT_COST_ASSUMPTIONS: CostAssumptions = {
  costPerQuarter: 15000,
  costPerSummerUnit: 400,
};

export function scenarioStats(
  scenario: Scenario,
  assumptions: CostAssumptions = DEFAULT_COST_ASSUMPTIONS,
): ScenarioStats {
  const nonEmpty = scenario.terms.filter((t) => t.entries.length > 0);
  const quarters = nonEmpty.filter((t) => t.season !== "Summer");
  const totalUnits = scenario.terms.reduce((s, t) => s + termUnits(t), 0);
  const completedUnits = scenario.terms
    .flatMap((t) => t.entries)
    .filter((e) => e.status === "completed")
    .reduce((s, e) => s + e.units, 0);
  const summerUnits = nonEmpty
    .filter((t) => t.season === "Summer")
    .reduce((s, t) => s + termUnits(t), 0);
  const last = nonEmpty[nonEmpty.length - 1];
  return {
    totalUnits,
    completedUnits,
    termsUsed: nonEmpty.length,
    quartersToGraduation: quarters.length,
    lastTermLabel: last ? termLabel(last) : null,
    maxTermUnits: Math.max(0, ...scenario.terms.map(termUnits)),
    avgUnitsPerQuarter:
      quarters.length === 0
        ? 0
        : quarters.reduce((s, t) => s + termUnits(t), 0) / quarters.length,
    estimatedCost:
      quarters.length * assumptions.costPerQuarter +
      summerUnits * assumptions.costPerSummerUnit,
  };
}

/** Lower-division transfer credit cap (subject credit may continue past it). */
export const LOWER_DIV_TRANSFER_CAP = 105;
/** Residency: units of the last 48 that must be taken at UCLA (Samueli). */
export const RESIDENCE_LAST_UNITS = 48;
export const RESIDENCE_REQUIRED = 36;

export function transferWarnings(
  scenario: Scenario,
  unitsEarnedBefore: number,
): Warning[] {
  const warnings: Warning[] = [];
  const entries = scenario.terms.flatMap((t) => t.entries);
  const transferUnits = entries
    .filter((e) => e.creditType === "transfer" || e.creditType === "cc")
    .reduce((s, e) => s + e.units, 0);
  const prior = Math.max(unitsEarnedBefore, transferUnits);
  if (prior > LOWER_DIV_TRANSFER_CAP) {
    warnings.push({
      severity: "info",
      code: "transfer-unit-cap",
      message: `You have ${prior} pre-UCLA units. Lower-division transfer credit generally caps at ${LOWER_DIV_TRANSFER_CAP} units toward the degree total, though approved courses can still give subject credit past the cap. Confirm your exact posting in DARS.`,
    });
  }
  // Residency: in the final RESIDENCE_LAST_UNITS units of the plan, at least
  // RESIDENCE_REQUIRED should be UCLA credit.
  const chronological = scenario.terms.flatMap((t) => t.entries);
  let remaining = RESIDENCE_LAST_UNITS;
  let uclaInLast = 0;
  for (let i = chronological.length - 1; i >= 0 && remaining > 0; i--) {
    const take = Math.min(remaining, chronological[i].units);
    if (chronological[i].creditType === "ucla" || chronological[i].creditType === "abroad") {
      uclaInLast += take;
    }
    remaining -= take;
  }
  const totalPlanned = chronological.reduce((s, e) => s + e.units, 0);
  if (totalPlanned >= RESIDENCE_LAST_UNITS && uclaInLast < RESIDENCE_REQUIRED) {
    warnings.push({
      severity: "warning",
      code: "residency",
      message: `Only ${uclaInLast} of your last ${RESIDENCE_LAST_UNITS} planned units are UCLA credit — Samueli residency generally requires ${RESIDENCE_REQUIRED} of the last ${RESIDENCE_LAST_UNITS} at UCLA. Move transfer/CC/abroad credit earlier.`,
    });
  }
  return warnings;
}

/**
 * Rough earliest-graduation estimate: longest prerequisite chain among
 * remaining required courses (in quarters), vs. unit-load bound.
 */
export function earliestGraduation(
  scenario: Scenario,
  major: Major,
  maxUnitsPerQuarter = 17,
): { quartersByChain: number; quartersByUnits: number; quarters: number; criticalPath: string[] } {
  const courses = courseMap(major);
  const done = new Set(
    scenario.terms
      .flatMap((t) => t.entries)
      .filter((e) => e.status === "completed" || e.status === "in-progress")
      .map((e) => e.courseId)
      .filter((id): id is string => id !== null),
  );
  const required = major.requirementGroups
    .filter((g) => g.kind === "required")
    .flatMap((g) => g.courseIds)
    .filter((id) => !done.has(id) && courses.has(id));

  const memo = new Map<string, { depth: number; path: string[] }>();
  const depthOf = (id: string, visiting: Set<string>): { depth: number; path: string[] } => {
    if (done.has(id) || !courses.has(id)) return { depth: 0, path: [] };
    if (memo.has(id)) return memo.get(id)!;
    if (visiting.has(id)) return { depth: 0, path: [] }; // cycle guard
    visiting.add(id);
    const expr = courses.get(id)!.prerequisites;
    const leaves: string[] = [];
    const collect = (e: PrereqExpr | null) => {
      if (!e) return;
      if (typeof e === "string") leaves.push(e);
      else if ("all" in e) e.all.forEach(collect);
      else e.any.forEach(collect);
    };
    collect(expr);
    let best = { depth: 0, path: [] as string[] };
    for (const leaf of leaves) {
      const d = depthOf(leaf, visiting);
      if (d.depth > best.depth) best = d;
    }
    visiting.delete(id);
    const result = { depth: best.depth + 1, path: [...best.path, id] };
    memo.set(id, result);
    return result;
  };

  let critical = { depth: 0, path: [] as string[] };
  for (const id of required) {
    const d = depthOf(id, new Set());
    if (d.depth > critical.depth) critical = d;
  }
  const remainingUnits = required.reduce((s, id) => s + (courses.get(id)?.units ?? 4), 0);
  const quartersByUnits = Math.ceil(remainingUnits / maxUnitsPerQuarter);
  return {
    quartersByChain: critical.depth,
    quartersByUnits,
    quarters: Math.max(critical.depth, quartersByUnits),
    criticalPath: critical.path,
  };
}

export const MAX_ABROAD_MAJOR_COURSES = 5;

/**
 * Which UCLA quarters a semester abroad overlaps: a fall semester covers
 * Fall quarter; a spring semester covers Winter + Spring quarters.
 */
export function abroadOverlapQuarters(
  programType: string,
  season: string,
): string[] {
  if (programType === "uceap-semester" || programType === "non-uceap") {
    if (season === "Fall") return ["Fall"];
    if (season === "Spring" || season === "Winter") return ["Winter", "Spring"];
    return [season];
  }
  return [season];
}

export function abroadWarnings(scenario: Scenario, major: Major): Warning[] {
  const warnings: Warning[] = [];
  const courses = courseMap(major);
  const abroadTerms = scenario.terms.filter((t) => t.abroad);
  if (abroadTerms.length === 0) return warnings;

  let majorAbroadCount = 0;
  let minorAbroadUnits = 0;
  for (const term of abroadTerms) {
    const label = termLabel(term);
    const overlap = abroadOverlapQuarters(term.abroad!.programType, term.season);
    if (overlap.length > 1) {
      warnings.push({
        severity: "info",
        code: "abroad-overlap",
        message: `A spring semester abroad (${label}) spans both Winter and Spring quarters — plan ${overlap.join(" + ")} around it, not just one quarter.`,
        termId: term.id,
      });
    }
    for (const entry of term.entries) {
      if (entry.abroadSlotType === "major") majorAbroadCount += 1;
      if (entry.abroadSlotType === "minor") minorAbroadUnits += entry.units;
      if (
        entry.abroadApproval &&
        ["idea", "needs-pre-approval"].includes(entry.abroadApproval) &&
        entry.abroadSlotType &&
        entry.abroadSlotType !== "free-elective"
      ) {
        warnings.push({
          severity: "warning",
          code: "abroad-pre-approval",
          message: `“${entry.hostCourseTitle || entry.placeholderLabel || entry.courseId}” (${label}) needs Samueli pre-approval / a course evaluation request before you go, or it may only count as elective units.`,
          termId: term.id,
        });
      }
      if (entry.abroadApproval === "denied" && entry.abroadSlotType !== "free-elective") {
        warnings.push({
          severity: "error",
          code: "abroad-denied",
          message: `“${entry.hostCourseTitle || entry.placeholderLabel || entry.courseId}” was denied for requirement credit — re-slot it as a free elective or pick another host course.`,
          termId: term.id,
        });
      }
    }
    // Seasonal-only required courses scheduled in overlapped quarters nearby:
    // flag required courses offered only in a season this abroad term covers
    // that are not yet placed anywhere in the plan.
    const placed = new Set(
      scenario.terms.flatMap((t) => t.entries.map((e) => e.courseId)),
    );
    const seasonalRisk = major.requirementGroups
      .filter((g) => g.kind === "required")
      .flatMap((g) => g.courseIds)
      .filter((id) => !placed.has(id))
      .map((id) => courses.get(id))
      .filter(
        (c) =>
          c &&
          c.offered &&
          c.offered.length === 1 &&
          overlap.includes(c.offered[0]),
      )
      .map((c) => c!);
    if (seasonalRisk.length > 0) {
      const ids = seasonalRisk.map((c) => c.id);
      const historical = seasonalRisk.some(
        (c) => c.offeredSource === "historical-pattern",
      );
      warnings.push({
        severity: "warning",
        code: "abroad-seasonal-collision",
        message: `Going abroad in ${label} covers ${overlap.join("/")}. These required courses are only offered then and aren't placed yet: ${ids.slice(0, 6).join(", ")}${ids.length > 6 ? "…" : ""}. Place them in another year or shift the abroad term.${historical ? " Some of these seasons are historical patterns, not guarantees — verify in the tentative schedule." : ""}`,
        termId: term.id,
      });
    }
  }

  if (majorAbroadCount > MAX_ABROAD_MAJOR_COURSES) {
    warnings.push({
      severity: "error",
      code: "abroad-major-cap",
      message: `You have ${majorAbroadCount} abroad courses slotted toward major requirements — Samueli allows at most ${MAX_ABROAD_MAJOR_COURSES}. Re-slot the extras as GE/TBA/free electives.`,
    });
  }
  if (minorAbroadUnits > 4) {
    warnings.push({
      severity: "warning",
      code: "abroad-minor-residence",
      message: `${minorAbroadUnits} minor units abroad — at least ${MINOR_RESIDENCE_UNITS} minor units must be in residence at UCLA, so plan on about one minor course abroad at most.`,
    });
  }
  warnings.push({
    severity: "info",
    code: "abroad-gpa",
    message:
      "UCEAP is UC credit: grades post to your UCLA transcript and count in your GPA (often 2–3 months late). Major/minor/TBA courses must be letter-graded. Non-UCEAP programs are transfer credit instead — different rules, confirm with OASA.",
  });
  return warnings;
}
