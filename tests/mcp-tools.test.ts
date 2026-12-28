import { describe, expect, it } from "vitest";
import {
  abroadCheck,
  checkProgress,
  compareScenarios,
  exportPlan,
  getMajorRequirements,
  importCourses,
  importDars,
  listMajors,
  newPlan,
  validatePlan,
} from "../packages/mcp-server/src/tools";

describe("mcp tools", () => {
  it("lists all 10 Samueli majors with disclaimer + catalog year", () => {
    const out = listMajors();
    expect(out.majors).toHaveLength(10);
    expect(out.disclaimer).toContain("Unofficial");
    expect(out.catalogYear).toBeTruthy();
  });

  it("returns requirements for an alias", () => {
    const out = getMajorRequirements("cse");
    expect(out.major.id).toBe("computer-science-and-engineering");
    expect(out.major.requirementGroups.length).toBeGreaterThan(0);
    expect(out.sources?.length).toBeGreaterThan(0);
  });

  it("rejects unknown majors with a plain-language error", () => {
    expect(() => getMajorRequirements("astrophysics")).toThrow(/Unknown major/);
  });

  it("new_plan -> validate/check/export round-trip", () => {
    const { plan } = newPlan({ major: "ee", entry: "transfer", startFallYear: 2026 });
    expect(plan.entryType).toBe("transfer");
    const v = validatePlan({ plan });
    expect(typeof v.ok).toBe("boolean");
    const c = checkProgress({ plan });
    expect(c.groups.length).toBeGreaterThan(0);
    expect(c.stats.totalUnits).toBeGreaterThan(0);
    expect(exportPlan({ plan, format: "md" }).content).toContain("# Electrical Engineering plan");
    expect(exportPlan({ plan, format: "csv" }).content).toContain("term,course,units");
    // plan as JSON string also accepted
    expect(validatePlan({ plan: JSON.stringify(plan) }).scenario).toBeTruthy();
  });

  it("imports a course list and a DARS paste", () => {
    const courses = importCourses({
      text: "CS 31 A\nMATH 31A A\nPHYSICS 1A (in progress)",
      major: "cse",
      entry: "transfer",
    });
    expect(courses.detected.map((d) => d.courseId)).toContain("CS 31");
    expect(courses.plan.scenarios[0].terms[0].note).toBe("prior-credit");

    const dars = importDars({
      text: "DEGREE AUDIT\nCS 31 INTRO TO CS 4.0 A\nMATH 31A 4.0 B\nTOTAL UNITS EARNED 8",
      major: "cse",
    });
    expect(dars.detected.length).toBeGreaterThan(0);
  });

  it("compares scenarios and checks abroad terms", () => {
    const { plan } = newPlan({ major: "cse", startFallYear: 2026 });
    const copy = JSON.parse(JSON.stringify(plan.scenarios[0]));
    copy.id = "scenario-2";
    copy.name = "Alt";
    plan.scenarios.push(copy);
    const cmp = compareScenarios({ plan });
    expect(cmp.scenarios).toHaveLength(2);
    const abroad = abroadCheck({ plan });
    expect(abroad.abroadTerms).toHaveLength(0);
    expect(abroad.checklist).toBeTruthy();
  });

  it("rejects malformed plans plainly", () => {
    expect(() => validatePlan({ plan: { nope: true } })).toThrow(/Not a valid plan/);
    expect(() => validatePlan({ plan: "{not json" })).toThrow(/not valid JSON/);
  });
});
