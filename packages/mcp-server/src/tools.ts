/**
 * Pure tool handlers for the MCP server — no transport code, unit-testable.
 * Stateless by design: plan data is passed in and out per call, never stored.
 */
import {
  abroadWarnings,
  bruinwalkUrl,
  createPlan,
  entryForCourse,
  groupProgress,
  minorProgress,
  parseCourseList,
  parseDarsText,
  scenarioStats,
  termLabel,
  termUnits,
  transferWarnings,
  uid,
  validateScenario,
  type Major,
  type Plan,
  type Scenario,
  type Term,
} from "@ucla-course-planner/core";
import { findMajor, loadMajors, loadShared, minorRulesFor } from "./data.js";

export const DISCLAIMER =
  "Unofficial tool, not affiliated with UCLA. Requirements follow the student's entry catalog year — always verify in DARS and with a Samueli adviser before enrolling.";

function meta(major?: Major) {
  return {
    disclaimer: DISCLAIMER,
    ...(major ? { catalogYear: major.catalogYear, sources: major.sources } : {}),
  };
}

/** Accept a plan as an object or a JSON string (AI clients vary). */
export function coercePlan(input: unknown): Plan {
  let plan: unknown = input;
  if (typeof input === "string") {
    try {
      plan = JSON.parse(input);
    } catch {
      throw new Error("Plan was passed as a string but is not valid JSON.");
    }
  }
  const p = plan as Plan;
  if (!p || p.version !== 1 || !Array.isArray(p.scenarios) || p.scenarios.length === 0) {
    throw new Error(
      "Not a valid plan (expected version 1 plan JSON with at least one scenario). Use new_plan or import_dars/import_courses to create one.",
    );
  }
  return p;
}

function pickScenario(plan: Plan, scenarioId?: string): Scenario {
  const scenario = scenarioId
    ? plan.scenarios.find((s) => s.id === scenarioId)
    : (plan.scenarios.find((s) => s.id === plan.activeScenarioId) ?? plan.scenarios[0]);
  if (!scenario) {
    throw new Error(
      `Scenario "${scenarioId}" not found. Available: ${plan.scenarios.map((s) => `${s.id} (${s.name})`).join(", ")}`,
    );
  }
  return scenario;
}

function allWarnings(plan: Plan, scenario: Scenario, major: Major) {
  return [
    ...validateScenario(scenario, major),
    ...minorProgress(scenario, major, minorRulesFor(plan.minorName)).warnings,
    ...transferWarnings(scenario, plan.unitsEarnedBefore ?? 0),
    ...abroadWarnings(scenario, major),
  ];
}

export function listMajors() {
  const majors = loadMajors();
  return {
    ...meta(majors[0]),
    majors: majors.map((m) => ({
      id: m.id,
      name: m.name,
      degree: m.degree,
      department: m.department,
      catalogYear: m.catalogYear,
      totalUnits: m.totalUnits,
      courseCount: m.courses.length,
      requirementGroupCount: m.requirementGroups.length,
      dataTodos: m.todos,
      lastVerified: m.lastVerified,
    })),
  };
}

export function getMajorRequirements(majorQuery: string) {
  const major = findMajor(majorQuery);
  return {
    ...meta(major),
    major: {
      id: major.id,
      name: major.name,
      degree: major.degree,
      department: major.department,
      totalUnits: major.totalUnits,
      notes: major.notes,
      todos: major.todos,
      requirementGroups: major.requirementGroups,
      courses: major.courses.map((c) => ({ ...c, bruinwalkUrl: bruinwalkUrl(c.id) })),
    },
    shared: {
      technicalBreadth: loadShared("technical-breadth.json"),
      ge: loadShared("ge.json"),
      minors: loadShared("minors.json"),
    },
  };
}

export function newPlan(args: {
  major: string;
  entry?: "freshman" | "transfer";
  startFallYear?: number;
}) {
  const major = findMajor(args.major);
  const start = args.startFallYear ?? new Date().getFullYear();
  const plan = createPlan(major, start);
  plan.entryType = args.entry ?? "freshman";
  plan.catalogYear = major.catalogYear;
  if (plan.entryType === "transfer") plan.scenarios[0].name = "Transfer plan";
  return { ...meta(major), plan };
}

function importToPlan(
  kind: "dars" | "courses",
  text: string,
  majorQuery: string,
  entry?: "freshman" | "transfer",
) {
  const major = findMajor(majorQuery);
  if (!text.trim()) throw new Error("No text provided to import.");
  const catalogIds = new Set(major.courses.map((c) => c.id));
  const result = kind === "dars" ? parseDarsText(text, catalogIds) : parseCourseList(text, catalogIds);

  const plan = createPlan(major, new Date().getFullYear());
  plan.entryType = entry ?? "freshman";
  plan.catalogYear = major.catalogYear;
  const sc = plan.scenarios[0];
  const bucket: Term = {
    id: uid(),
    season: "Summer",
    year: plan.startFallYear,
    entries: [],
    note: "prior-credit",
  };
  for (const d of result.courses) {
    if (d.status === "planned") continue;
    for (const term of sc.terms) {
      term.entries = term.entries.filter((e) => e.courseId !== d.courseId);
    }
    const entryObj = entryForCourse(major, d.courseId);
    entryObj.status = d.status;
    entryObj.creditType = d.creditType;
    if (d.units !== undefined) entryObj.units = d.units;
    bucket.entries.push(entryObj);
  }
  sc.terms.unshift(bucket);

  return {
    ...meta(major),
    detected: result.courses,
    totalUnitsEarnedMentioned: result.totalUnitsEarned,
    parseWarnings: result.warnings,
    note: "Show the detected list to the student and confirm before treating it as truth — audit layouts vary. Strip name/UID from DARS pastes; nothing here is stored server-side.",
    plan,
  };
}

export function importDars(args: { text: string; major: string; entry?: "freshman" | "transfer" }) {
  return importToPlan("dars", args.text, args.major, args.entry);
}

export function importCourses(args: {
  text: string;
  major: string;
  entry?: "freshman" | "transfer";
}) {
  return importToPlan("courses", args.text, args.major, args.entry);
}

export function validatePlan(args: { plan: unknown; scenarioId?: string }) {
  const plan = coercePlan(args.plan);
  const major = findMajor(plan.majorId);
  const scenario = pickScenario(plan, args.scenarioId);
  const warnings = allWarnings(plan, scenario, major);
  return {
    ...meta(major),
    scenario: scenario.name,
    ok: !warnings.some((w) => w.severity === "error"),
    errorCount: warnings.filter((w) => w.severity === "error").length,
    warningCount: warnings.filter((w) => w.severity === "warning").length,
    warnings,
  };
}

export function checkProgress(args: { plan: unknown; scenarioId?: string }) {
  const plan = coercePlan(args.plan);
  const major = findMajor(plan.majorId);
  const scenario = pickScenario(plan, args.scenarioId);
  const stats = scenarioStats(scenario);
  return {
    ...meta(major),
    major: major.name,
    scenario: scenario.name,
    groups: groupProgress(scenario, major),
    minor: plan.minorName
      ? { name: plan.minorName, ...minorProgress(scenario, major, minorRulesFor(plan.minorName)) }
      : null,
    stats: { ...stats, costNote: "Rough estimate only; depends on residency, housing, and aid." },
  };
}

export function compareScenarios(args: { plan: unknown }) {
  const plan = coercePlan(args.plan);
  const major = findMajor(plan.majorId);
  return {
    ...meta(major),
    major: major.name,
    minorName: plan.minorName,
    scenarios: plan.scenarios.map((scenario) => {
      const warnings = allWarnings(plan, scenario, major);
      const groups = groupProgress(scenario, major).filter((g) => g.countsTowardDegree);
      return {
        id: scenario.id,
        name: scenario.name,
        stats: scenarioStats(scenario),
        requirementGroupsComplete: groups.filter((g) => g.complete).length,
        requirementGroupsTotal: groups.length,
        errorCount: warnings.filter((w) => w.severity === "error").length,
        warningCount: warnings.filter((w) => w.severity === "warning").length,
        topIssues: warnings.slice(0, 5).map((w) => `[${w.severity}] ${w.message}`),
      };
    }),
    costNote: "Cost figures are rough estimates; depends on residency, housing, and aid.",
  };
}

export function abroadCheck(args: { plan: unknown; scenarioId?: string }) {
  const plan = coercePlan(args.plan);
  const major = findMajor(plan.majorId);
  const scenario = pickScenario(plan, args.scenarioId);
  const abroadTerms = scenario.terms.filter((t) => t.abroad);
  const shared = loadShared("study-abroad.json") as {
    checklist: unknown;
    rules: unknown;
    programs: unknown;
    catalogYear?: string;
  };
  return {
    ...meta(major),
    scenario: scenario.name,
    abroadTerms: abroadTerms.map((t) => ({
      term: termLabel(t),
      ...t.abroad,
      slots: t.entries.map((e) => ({
        label: e.courseId ?? e.placeholderLabel,
        units: e.units,
        slotType: e.abroadSlotType ?? null,
        approval: e.abroadApproval ?? "idea",
      })),
    })),
    warnings: abroadWarnings(scenario, major),
    checklist: shared.checklist,
    rules: shared.rules,
    programShortlist: shared.programs,
  };
}

export function exportPlan(args: {
  plan: unknown;
  format?: "md" | "csv" | "json";
  scenarioId?: string;
}) {
  const plan = coercePlan(args.plan);
  const major = findMajor(plan.majorId);
  const scenario = pickScenario(plan, args.scenarioId);
  const format = args.format ?? "md";
  let content: string;
  if (format === "json") {
    content = JSON.stringify(plan, null, 2);
  } else if (format === "csv") {
    const rows = ["term,course,units,status,creditType,group"];
    for (const term of scenario.terms) {
      for (const e of term.entries) {
        rows.push(
          [
            term.note === "prior-credit" ? "Prior credit" : termLabel(term),
            e.courseId ?? e.placeholderLabel ?? "",
            e.units,
            e.status,
            e.creditType,
            e.groupId ?? "",
          ].join(","),
        );
      }
    }
    content = rows.join("\n");
  } else {
    const lines = [`# ${major.name} plan — ${scenario.name}`, ""];
    for (const term of scenario.terms) {
      if (term.entries.length === 0) continue;
      const title =
        term.note === "prior-credit"
          ? "Prior credit"
          : `${termLabel(term)}${term.abroad ? " ✈ study abroad" : ""}`;
      lines.push(`## ${title} (${termUnits(term)} units)`, "");
      for (const e of term.entries) {
        lines.push(
          `- ${e.courseId ?? e.placeholderLabel} (${e.units}u, ${e.status}${e.creditType !== "ucla" ? `, ${e.creditType}` : ""})${e.courseId ? ` — [Bruinwalk](${bruinwalkUrl(e.courseId)})` : ""}`,
        );
      }
      lines.push("");
    }
    content = lines.join("\n");
  }
  return { ...meta(major), format, scenario: scenario.name, content };
}

import {
  gpaPlanNotes,
  gpaTrajectory,
  graduationReport,
  letterForAverage,
  projectGpa,
} from "@ucla-course-planner/core";

export function gpaPlan(args: {
  plan: unknown;
  currentGpa: number;
  currentUnits: number;
  targetGpa?: number;
  assumedAverage?: number;
  scenarioId?: string;
}) {
  const plan = coercePlan(args.plan);
  const major = findMajor(plan.majorId);
  const scenario = pickScenario(plan, args.scenarioId);
  const plannedUnits = scenario.terms
    .filter((t) => t.note !== "prior-credit")
    .flatMap((t) => t.entries)
    .filter((e) => e.status !== "completed" && (e.creditType === "ucla" || e.creditType === "abroad"))
    .reduce((s, e) => s + e.units, 0);
  const projection = projectGpa({
    currentGpa: args.currentGpa,
    currentUnits: args.currentUnits,
    plannedUnits,
    targetGpa: args.targetGpa,
    assumedAverage: args.assumedAverage,
  });
  return {
    ...meta(major),
    scenario: scenario.name,
    plannedGradedUnits: plannedUnits,
    projection: {
      ...projection,
      requiredLetter:
        projection.requiredAverage !== null ? letterForAverage(projection.requiredAverage) : null,
    },
    trajectory:
      args.assumedAverage !== undefined
        ? gpaTrajectory(scenario, args.currentGpa, args.currentUnits, args.assumedAverage)
        : [],
    notes: [...projection.notes, ...gpaPlanNotes(plan, scenario)],
  };
}

export function graduationReportTool(args: { plan: unknown; scenarioId?: string }) {
  const plan = coercePlan(args.plan);
  const major = findMajor(plan.majorId);
  const scenario = pickScenario(plan, args.scenarioId);
  const report = graduationReport(plan, scenario, major, minorRulesFor(plan.minorName));
  return { ...meta(major), scenario: scenario.name, ...report };
}
