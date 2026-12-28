/**
 * GPA planner — pure math, no UCLA policy invention.
 * Grade points follow the standard UC 4.0 scale. Policy notes (UCEAP grades
 * count in UCLA GPA; repeat rules) come from data/ucla/shared/*.json and are
 * surfaced as notes, not encoded as silent assumptions.
 */
import type { Plan, Scenario } from "./types";

export const GRADE_POINTS: Record<string, number> = {
  "A+": 4.0, A: 4.0, "A-": 3.7,
  "B+": 3.3, B: 3.0, "B-": 2.7,
  "C+": 2.3, C: 2.0, "C-": 1.7,
  "D+": 1.3, D: 1.0, "D-": 0.7,
  F: 0.0,
};

export interface GpaProjection {
  currentGpa: number;
  currentUnits: number;
  plannedUnits: number;
  /** Average grade points needed over plannedUnits to reach targetGpa; null if no target. */
  requiredAverage: number | null;
  /** True when requiredAverage > 4.0 (target unreachable in the planned units). */
  targetUnreachable: boolean;
  /** Projected cumulative GPA if the student averages `assumedAverage`. */
  projectedGpa: number | null;
  notes: string[];
}

export function projectGpa(args: {
  currentGpa: number;
  currentUnits: number;
  plannedUnits: number;
  targetGpa?: number;
  assumedAverage?: number;
}): GpaProjection {
  const { currentGpa, currentUnits, plannedUnits } = args;
  if (currentUnits < 0 || plannedUnits < 0) throw new Error("Units cannot be negative.");
  if (currentGpa < 0 || currentGpa > 4) throw new Error("Current GPA must be between 0 and 4.0.");
  const earnedPoints = currentGpa * currentUnits;
  const totalUnits = currentUnits + plannedUnits;

  let requiredAverage: number | null = null;
  let targetUnreachable = false;
  if (args.targetGpa !== undefined) {
    if (args.targetGpa < 0 || args.targetGpa > 4) throw new Error("Target GPA must be between 0 and 4.0.");
    if (plannedUnits === 0) {
      requiredAverage = null;
      targetUnreachable = currentGpa < args.targetGpa;
    } else {
      requiredAverage = (args.targetGpa * totalUnits - earnedPoints) / plannedUnits;
      targetUnreachable = requiredAverage > 4.0;
    }
  }

  const projectedGpa =
    args.assumedAverage !== undefined && totalUnits > 0
      ? (earnedPoints + args.assumedAverage * plannedUnits) / totalUnits
      : null;

  const notes: string[] = [];
  if (targetUnreachable && requiredAverage !== null) {
    notes.push(
      `Target needs a ${requiredAverage.toFixed(2)} average over the next ${plannedUnits} units — above the 4.0 maximum. More units at high grades, or a lower target, changes the math.`,
    );
  } else if (requiredAverage !== null && requiredAverage <= 0) {
    notes.push("Target already secured even with minimal grades in the planned units (still pass your courses).");
  }
  return {
    currentGpa,
    currentUnits,
    plannedUnits,
    requiredAverage,
    targetUnreachable,
    projectedGpa,
    notes,
  };
}

/** Letter grade whose points are closest to (and at least) the required average. */
export function letterForAverage(avg: number): string {
  const entries = Object.entries(GRADE_POINTS).sort((a, b) => a[1] - b[1]);
  for (const [letter, points] of entries) {
    if (points >= avg) return letter;
  }
  return "above A";
}

export interface QuarterGpaScenario {
  termLabel: string;
  units: number;
  /** Cumulative GPA after this term if every planned term averages assumedAverage. */
  cumulativeGpa: number;
}

/** Per-quarter cumulative GPA trajectory at a constant assumed average. */
export function gpaTrajectory(
  scenario: Scenario,
  currentGpa: number,
  currentUnits: number,
  assumedAverage: number,
  termLabelFn: (season: string, year: number) => string = (s, y) => `${s} ${y}`,
): QuarterGpaScenario[] {
  let points = currentGpa * currentUnits;
  let units = currentUnits;
  const out: QuarterGpaScenario[] = [];
  for (const term of scenario.terms) {
    if (term.note === "prior-credit") continue;
    const termUnits = term.entries
      .filter((e) => e.status !== "completed" && e.creditType === "ucla")
      .reduce((s, e) => s + e.units, 0);
    const abroadUnits = term.entries
      .filter((e) => e.status !== "completed" && e.creditType === "abroad")
      .reduce((s, e) => s + e.units, 0);
    const graded = termUnits + abroadUnits; // UCEAP grades count in UCLA GPA
    if (graded === 0) continue;
    points += assumedAverage * graded;
    units += graded;
    out.push({
      termLabel: termLabelFn(term.season, term.year),
      units: graded,
      cumulativeGpa: units > 0 ? points / units : currentGpa,
    });
  }
  return out;
}

/** GPA-relevant flags for a plan: abroad grading, repeats, non-GPA credit. */
export function gpaPlanNotes(plan: Plan, scenario: Scenario): string[] {
  const notes: string[] = [];
  const seen = new Map<string, number>();
  let hasAbroad = false;
  let hasNonGpaCredit = false;
  for (const term of scenario.terms) {
    if (term.abroad) hasAbroad = true;
    for (const e of term.entries) {
      if (e.courseId) seen.set(e.courseId, (seen.get(e.courseId) ?? 0) + 1);
      if (e.creditType === "abroad") hasAbroad = true;
      if (e.creditType === "transfer" || e.creditType === "cc" || e.creditType === "ap") {
        hasNonGpaCredit = true;
      }
    }
  }
  const repeats = [...seen.entries()].filter(([, n]) => n > 1).map(([id]) => id);
  if (repeats.length > 0) {
    notes.push(
      `Repeated course(s) in plan: ${repeats.join(", ")}. UCLA repeat rules limit how repeats affect GPA and units, and a failed UCLA course must be repeated at UCLA — verify current repeat policy with Samueli OASA before counting on GPA repair.`,
    );
  }
  if (hasAbroad) {
    notes.push(
      "Study abroad: UCEAP is direct UC credit — grades post to your UCLA transcript and count in cumulative GPA (often 2–3 months late). Non-UCEAP programs are transfer credit instead. Major/minor/TBA courses must be letter-graded.",
    );
  }
  if (hasNonGpaCredit) {
    notes.push(
      "AP/transfer/community-college credit adds units but does not affect UCLA GPA, so it is excluded from GPA projections.",
    );
  }
  return notes;
}
