import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  courseSchema,
  entryForCourse,
  uid,
  validateScenario,
  type Course,
  type Major,
  type Scenario,
} from "@ucla-course-planner/core";

function course(partial: Partial<Course> & { id: string }): Course {
  return {
    title: partial.id,
    units: 4,
    prerequisites: null,
    corequisites: [],
    offered: null,
    ...partial,
  };
}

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
    course({
      id: "CS 132",
      offered: ["Spring"],
      offeredSource: "tentative-schedule",
      offeredYear: "2026-2027",
    }),
    course({
      id: "PHYSICS 1A",
      offered: ["Fall"],
      offeredSource: "historical-pattern",
      offeredYear: "25F-27W",
    }),
    course({ id: "CS 111", offered: ["Fall", "Spring"] }), // legacy, no source
    course({ id: "CS 33", offered: null }),
  ],
  requirementGroups: [
    {
      id: "core",
      name: "Core",
      kind: "required",
      chooseCount: null,
      chooseUnits: null,
      courseIds: ["CS 132", "PHYSICS 1A", "CS 111", "CS 33"],
      placeholderLabel: null,
    },
  ],
};

function seasonalMessages(courseId: string): string[] {
  const scenario: Scenario = {
    id: uid(),
    name: "s",
    terms: [
      {
        id: uid(),
        season: "Winter",
        year: 2027,
        entries: [entryForCourse(major, courseId)],
      },
    ],
  };
  return validateScenario(scenario, major)
    .filter((w) => w.code === "seasonal-offering")
    .map((w) => w.message);
}

describe("seasonal warning confidence wording", () => {
  it("names the tentative schedule and year", () => {
    const [message] = seasonalMessages("CS 132");
    expect(message).toContain("Spring-only on the 2026-2027 tentative schedule");
    expect(message).toContain("Tentative schedules change");
  });

  it("hedges historical patterns as not a guarantee", () => {
    const [message] = seasonalMessages("PHYSICS 1A");
    expect(message).toContain("historically ran in Fall-only");
    expect(message).toContain("25F-27W");
    expect(message).toContain("not a guarantee");
    expect(message).toContain("verify in the tentative schedule");
  });

  it("keeps the legacy wording when provenance is unknown", () => {
    const [message] = seasonalMessages("CS 111");
    expect(message).toContain("typically offered in Fall/Spring");
  });

  it("stays silent when offered seasons are unknown", () => {
    expect(seasonalMessages("CS 33")).toEqual([]);
  });
});

describe("course schema offered provenance", () => {
  it("accepts offeredSource/offeredYear and legacy courses without them", () => {
    for (const c of major.courses) {
      expect(courseSchema.safeParse(c).success).toBe(true);
    }
  });

  it("rejects empty offered lists and unknown sources", () => {
    expect(
      courseSchema.safeParse(course({ id: "X 1", offered: [] })).success,
    ).toBe(false);
    expect(
      courseSchema.safeParse({
        ...course({ id: "X 1", offered: ["Fall"] }),
        offeredSource: "guessed",
      }).success,
    ).toBe(false);
  });
});

describe("shipped Samueli data", () => {
  it("pairs every known offered list with source + year, nulls with neither", () => {
    const dir = join(__dirname, "..", "data", "ucla", "samueli");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
      const data = JSON.parse(readFileSync(join(dir, file), "utf8")) as Major;
      for (const c of data.courses) {
        if (c.offered) {
          expect(c.offered.length, `${file} ${c.id}`).toBeGreaterThan(0);
          expect(
            ["tentative-schedule", "historical-pattern"],
            `${file} ${c.id}`,
          ).toContain(c.offeredSource);
          expect(c.offeredYear, `${file} ${c.id}`).toBeTruthy();
        } else {
          expect(c.offeredSource ?? null, `${file} ${c.id}`).toBeNull();
          expect(c.offeredYear ?? null, `${file} ${c.id}`).toBeNull();
        }
      }
    }
  });
});
