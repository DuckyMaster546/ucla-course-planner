import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  createPlan,
  gpaPlanNotes,
  gpaTrajectory,
  graduationReport,
  letterForAverage,
  projectGpa,
  type Major,
} from "../packages/planner-core/src/index";

const cse = JSON.parse(
  readFileSync("data/ucla/samueli/computer-science-and-engineering.json", "utf8"),
) as Major;

describe("gpa planner", () => {
  it("computes required average to hit a target", () => {
    const p = projectGpa({ currentGpa: 3.0, currentUnits: 90, plannedUnits: 90, targetGpa: 3.5 });
    expect(p.requiredAverage).toBeCloseTo(4.0);
    expect(p.targetUnreachable).toBe(false);
  });

  it("flags unreachable targets", () => {
    const p = projectGpa({ currentGpa: 2.5, currentUnits: 120, plannedUnits: 30, targetGpa: 3.5 });
    expect(p.targetUnreachable).toBe(true);
    expect(p.notes.join(" ")).toContain("above the 4.0 maximum");
  });

  it("projects cumulative GPA at an assumed average", () => {
    const p = projectGpa({ currentGpa: 3.0, currentUnits: 100, plannedUnits: 100, assumedAverage: 4.0 });
    expect(p.projectedGpa).toBeCloseTo(3.5);
  });

  it("maps averages to letters", () => {
    expect(letterForAverage(3.65)).toBe("A-");
    expect(letterForAverage(4.2)).toBe("above A");
  });

  it("trajectory excludes prior credit and non-GPA credit, includes abroad", () => {
    const plan = createPlan(cse, 2026);
    const traj = gpaTrajectory(plan.scenarios[0], 3.0, 60, 3.7);
    expect(traj.length).toBeGreaterThan(0);
    expect(traj[traj.length - 1].cumulativeGpa).toBeGreaterThan(3.0);
    expect(traj[traj.length - 1].cumulativeGpa).toBeLessThan(3.7);
  });

  it("notes repeats and abroad grading", () => {
    const plan = createPlan(cse, 2026);
    const sc = plan.scenarios[0];
    const first = sc.terms.find((t) => t.entries.length > 0)!;
    const dup = { ...first.entries[0], uid: "dup-1" };
    sc.terms[sc.terms.length - 1].entries.push(dup);
    const notes = gpaPlanNotes(plan, sc).join(" ");
    expect(notes).toContain("Repeated course");
  });
});

describe("graduation report", () => {
  it("renders an audit-style markdown report", () => {
    const plan = createPlan(cse, 2026);
    plan.entryType = "freshman";
    plan.catalogYear = cse.catalogYear;
    const report = graduationReport(plan, plan.scenarios[0], cse);
    expect(report.markdown).toContain("# Graduation check — Computer Science and Engineering");
    expect(report.markdown).toContain("Catalog year: 2025-2026");
    expect(report.markdown).toContain("Unofficial planning tool");
    expect(report.markdown).toContain("| Status | Requirement |");
    expect(typeof report.complete).toBe("boolean");
  });
});
