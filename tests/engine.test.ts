import { describe, expect, it } from "vitest";
import {
  abroadWarnings,
  createPlan,
  decodePlan,
  encodePlan,
  entryForCourse,
  groupProgress,
  minorProgress,
  missingPrereqs,
  placeholderEntry,
  prereqSatisfied,
  scenarioStats,
  transferWarnings,
  uid,
  validateScenario,
  type Major,
  type Scenario,
  type Term,
} from "@ucla-course-planner/core";

const major: Major = {
  id: "test-major",
  name: "Test Major",
  degree: "B.S.",
  department: "Test",
  catalogYear: "2026-2027",
  totalUnits: 180,
  sources: [{ label: "test", url: "https://example.edu" }],
  lastVerified: "2026-12-27",
  notes: [],
  todos: [],
  courses: [
    { id: "CS 31", title: "Intro I", units: 4, prerequisites: null, corequisites: [], offered: ["Fall", "Winter", "Spring"] },
    { id: "CS 32", title: "Intro II", units: 4, prerequisites: { all: ["CS 31"] }, corequisites: [], offered: ["Fall", "Winter", "Spring"] },
    { id: "CS 111", title: "Operating Systems", units: 4, prerequisites: { all: ["CS 32", { any: ["CS 33", "ECE M51A"] }] }, corequisites: [], offered: ["Fall", "Spring"] },
    { id: "CS 33", title: "Organization", units: 4, prerequisites: { all: ["CS 32"] }, corequisites: [], offered: null },
  ],
  requirementGroups: [
    { id: "core", name: "Core", kind: "required", chooseCount: null, chooseUnits: null, courseIds: ["CS 31", "CS 32", "CS 111"], placeholderLabel: null },
    { id: "technical-breadth", name: "Technical Breadth", kind: "choose", chooseCount: null, chooseUnits: 12, courseIds: [], placeholderLabel: "Technical Breadth" },
  ],
};

function term(season: Term["season"], year: number, entries: Term["entries"]): Term {
  return { id: uid(), season, year, entries };
}

describe("prerequisite expressions", () => {
  it("handles AND/OR", () => {
    const expr = { all: ["CS 32", { any: ["CS 33", "ECE M51A"] }] } as const;
    expect(prereqSatisfied(expr, new Set(["CS 32", "ECE M51A"]))).toBe(true);
    expect(prereqSatisfied(expr, new Set(["CS 32"]))).toBe(false);
    expect(missingPrereqs(expr, new Set(["CS 32"]))).toEqual(["CS 33"]);
  });
});

describe("validateScenario", () => {
  it("flags missing prerequisites and seasonal offerings", () => {
    const scenario: Scenario = {
      id: uid(),
      name: "bad",
      terms: [
        term("Fall", 2026, [entryForCourse(major, "CS 31")]),
        term("Winter", 2027, [entryForCourse(major, "CS 111")]),
      ],
    };
    const warnings = validateScenario(scenario, major);
    expect(warnings.some((w) => w.code === "prerequisite")).toBe(true);
    expect(warnings.some((w) => w.code === "seasonal-offering")).toBe(true);
  });

  it("accepts a valid sequence", () => {
    const scenario: Scenario = {
      id: uid(),
      name: "good",
      terms: [
        term("Fall", 2026, [entryForCourse(major, "CS 31")]),
        term("Winter", 2027, [entryForCourse(major, "CS 32")]),
        term("Spring", 2027, [entryForCourse(major, "CS 33")]),
        term("Fall", 2027, [entryForCourse(major, "CS 111")]),
      ],
    };
    const errors = validateScenario(scenario, major).filter((w) => w.severity === "error");
    expect(errors).toEqual([]);
  });

  it("flags unit cap and TBA double-counting", () => {
    const heavy = Array.from({ length: 6 }, () => placeholderEntry("Elective", null, 4));
    const tba = entryForCourse(major, "CS 111", "technical-breadth");
    const scenario: Scenario = {
      id: uid(),
      name: "heavy",
      terms: [term("Fall", 2026, [...heavy, tba])],
    };
    const warnings = validateScenario(scenario, major);
    expect(warnings.some((w) => w.code === "unit-cap")).toBe(true);
    expect(warnings.some((w) => w.code === "tba-double-count")).toBe(true);
  });
});

describe("groupProgress + minorProgress", () => {
  it("tracks required and choose groups", () => {
    const scenario: Scenario = {
      id: uid(),
      name: "p",
      terms: [
        term("Fall", 2026, [
          entryForCourse(major, "CS 31"),
          placeholderEntry("Technical Breadth", "technical-breadth"),
          placeholderEntry("Technical Breadth", "technical-breadth"),
          placeholderEntry("Technical Breadth", "technical-breadth"),
        ]),
      ],
    };
    const progress = groupProgress(scenario, major);
    expect(progress.find((g) => g.groupId === "core")?.satisfied).toBe(1);
    expect(progress.find((g) => g.groupId === "technical-breadth")?.complete).toBe(true);
  });

  it("enforces minor unique/residence units", () => {
    const scenario: Scenario = {
      id: uid(),
      name: "m",
      terms: [term("Fall", 2026, [placeholderEntry("Minor course", "minor")])],
    };
    const result = minorProgress(scenario, major);
    expect(result.warnings.some((w) => w.code === "minor-unique-units")).toBe(true);
    expect(result.warnings.some((w) => w.code === "minor-residence")).toBe(true);
  });
});

describe("transfer + abroad rules", () => {
  it("flags transfer cap and residency", () => {
    const entries = Array.from({ length: 12 }, () => {
      const e = placeholderEntry("Transfer", null, 4);
      e.creditType = "transfer";
      return e;
    });
    const scenario: Scenario = { id: uid(), name: "t", terms: [term("Fall", 2026, entries)] };
    const warnings = transferWarnings(scenario, 120);
    expect(warnings.some((w) => w.code === "transfer-unit-cap")).toBe(true);
    expect(warnings.some((w) => w.code === "residency")).toBe(true);
  });

  it("flags abroad major cap and pre-approval", () => {
    const slots = Array.from({ length: 6 }, (_, i) => {
      const e = placeholderEntry(`Abroad major ${i}`, null);
      e.creditType = "abroad";
      e.abroadSlotType = "major";
      e.abroadApproval = "idea";
      return e;
    });
    const t = term("Fall", 2028, slots);
    t.abroad = {
      programType: "uceap-semester",
      hostInstitution: "Example U",
      country: "Exampleland",
      language: "English",
      estimatedUnits: 24,
      estimatedCost: null,
      checklistDone: [],
    };
    const warnings = abroadWarnings({ id: uid(), name: "a", terms: [t] }, major);
    expect(warnings.some((w) => w.code === "abroad-major-cap")).toBe(true);
    expect(warnings.some((w) => w.code === "abroad-pre-approval")).toBe(true);
  });
});

describe("plan encode/decode + stats", () => {
  it("round-trips a plan through share encoding", () => {
    const plan = createPlan(major, 2026);
    const decoded = decodePlan(encodePlan(plan));
    expect(decoded?.majorId).toBe("test-major");
    expect(decoded?.scenarios[0].terms.length).toBe(plan.scenarios[0].terms.length);
  });

  it("computes scenario stats", () => {
    const scenario: Scenario = {
      id: uid(),
      name: "s",
      terms: [
        term("Fall", 2026, [entryForCourse(major, "CS 31"), entryForCourse(major, "CS 32")]),
        term("Summer", 2027, [placeholderEntry("Summer course", null)]),
      ],
    };
    const stats = scenarioStats(scenario);
    expect(stats.totalUnits).toBe(12);
    expect(stats.quartersToGraduation).toBe(1);
    expect(stats.estimatedCost).toBe(15000 + 4 * 400);
  });
});

describe("alternative pathways (options/tracks)", () => {
  const altMajor: Major = {
    ...major,
    requirementGroups: [
      { id: "core", name: "Core", kind: "required", chooseCount: null, chooseUnits: null, courseIds: ["CS 31"], placeholderLabel: null },
      { id: "opt-a-required", name: "Option A required", kind: "required", chooseCount: null, chooseUnits: null, courseIds: ["CS 32"], placeholderLabel: null, alternativeSet: "option", alternativeOption: "a" },
      { id: "opt-a-elective", name: "Option A elective", kind: "choose", chooseCount: 1, chooseUnits: null, courseIds: ["CS 33"], placeholderLabel: null, alternativeSet: "option", alternativeOption: "a" },
      { id: "opt-b-required", name: "Option B required", kind: "required", chooseCount: null, chooseUnits: null, courseIds: ["CS 111"], placeholderLabel: null, alternativeSet: "option", alternativeOption: "b" },
    ],
  };

  it("does not count unselected alternatives and does not seed them", () => {
    const scenario: Scenario = { id: uid(), name: "x", terms: [term("Fall", 2026, [entryForCourse(altMajor, "CS 31")])] };
    const progress = groupProgress(scenario, altMajor);
    expect(progress.find((g) => g.groupId === "core")?.countsTowardDegree).toBe(true);
    expect(progress.find((g) => g.groupId === "opt-a-required")?.countsTowardDegree).toBe(false);
    const plan = createPlan(altMajor, 2026);
    const seeded = plan.scenarios[0].terms.flatMap((t) => t.entries.map((e) => e.courseId));
    expect(seeded).toContain("CS 31");
    expect(seeded).not.toContain("CS 32");
    expect(seeded).not.toContain("CS 111");
  });

  it("counts the selected option (all its groups) and warns on mixing options", () => {
    const scenario: Scenario = {
      id: uid(), name: "y",
      terms: [term("Fall", 2026, [
        entryForCourse(altMajor, "CS 32", "opt-a-required"),
        entryForCourse(altMajor, "CS 111", "opt-b-required"),
      ])],
    };
    const progress = groupProgress(scenario, altMajor);
    expect(progress.find((g) => g.groupId === "opt-a-required")?.countsTowardDegree).toBe(true);
    expect(progress.find((g) => g.groupId === "opt-a-elective")?.countsTowardDegree).toBe(true);
    expect(validateScenario(scenario, altMajor).some((w) => w.code === "alternative-conflict")).toBe(true);
  });
});

describe("per-minor rules", () => {
  it("applies residence rule only when the minor states one", () => {
    const entries = Array.from({ length: 5 }, () => {
      const e = placeholderEntry("Minor course", "minor");
      e.creditType = "transfer";
      return e;
    });
    const scenario: Scenario = { id: uid(), name: "m", terms: [term("Fall", 2026, entries)] };
    const noResidence = minorProgress(scenario, major, { uniqueUnits: 20, residenceUnits: null });
    expect(noResidence.warnings.some((w) => w.code === "minor-residence")).toBe(false);
    expect(noResidence.warnings.some((w) => w.code === "minor-unique-units")).toBe(false);
    const withResidence = minorProgress(scenario, major, { uniqueUnits: 20, uniqueUpperDivision: true, residenceUnits: 16 });
    expect(withResidence.warnings.some((w) => w.code === "minor-residence")).toBe(true);
  });
});

describe("prior-credit bucket", () => {
  it("does not flag unit cap for transfer/AP prior credit", () => {
    const entries = Array.from({ length: 10 }, () => {
      const e = placeholderEntry("Transfer", null, 4);
      e.creditType = "transfer";
      e.status = "completed";
      return e;
    });
    const t = term("Summer", 2026, entries);
    t.note = "prior-credit";
    const warnings = validateScenario({ id: uid(), name: "t", terms: [t] }, major);
    expect(warnings.some((w) => w.code === "unit-cap")).toBe(false);
  });
});
