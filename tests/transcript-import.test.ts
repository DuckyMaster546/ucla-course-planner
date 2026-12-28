import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseTranscriptTermHeading, parseUnofficialTranscript } from "@ucla-course-planner/core";

// Synthetic fixture only — invented student, no real records.
const catalog = new Set([
  "CS 31", "CS 32", "CS 33", "MATH 31A", "MATH 31B", "MATH 32A", "PHYSICS 1A", "PHYSICS 1B",
  "ECE 3", "MECH&AE 101", "ENG COMP 3",
]);
const text = readFileSync(join(__dirname, "fixtures/sample-unofficial-transcript.txt"), "utf8");

describe("unofficial transcript parser (synthetic fixture)", () => {
  const result = parseUnofficialTranscript(text, catalog);
  const byId = new Map(result.courses.map((c) => [c.courseId, c]));

  it("normalizes registrar subject abbreviations", () => {
    expect(byId.has("CS 31")).toBe(true);
    expect(byId.has("ECE 3")).toBe(true);
    expect(byId.has("MECH&AE 101")).toBe(true);
    expect(byId.get("CS 31")?.title).toBe("INTRO TO COMPUTER SCIENCE I");
    expect(byId.get("CS 31")?.units).toBe(4);
    expect(byId.get("CS 31")?.grade).toBe("A-");
    expect(byId.get("CS 31")?.term).toBe("Fall 2025");
    expect(byId.get("ECE 3")?.term).toBe("Winter 2026");
  });

  it("marks blank-grade current-term rows as in progress", () => {
    for (const id of ["CS 33", "C&EE 110", "CH ENGR 10", "MAT SCI 104", "BIOENGR 100"]) {
      expect(byId.get(id)?.transcriptStatus, id).toBe("in-progress");
      expect(byId.get(id)?.status, id).toBe("in-progress");
      expect(byId.get(id)?.term, id).toBe("Spring 2026");
    }
  });

  it("records P grades as completed", () => {
    expect(byId.get("ENG COMP 3")?.grade).toBe("P");
    expect(byId.get("ENG COMP 3")?.status).toBe("completed");
  });

  it("keeps the best attempt of a retake and warns", () => {
    const physics = byId.get("PHYSICS 1B");
    expect(physics?.grade).toBe("A-");
    expect(physics?.term).toBe("Winter 2026");
    expect(physics?.status).toBe("completed");
    expect(physics?.mentions).toBe(2);
    expect(result.warnings.some((w) => /Retakes/.test(w) && /PHYSICS 1B/.test(w))).toBe(true);
  });

  it("flags NP so it does not count as completed and is not credit", () => {
    const cs32 = byId.get("CS 32");
    expect(cs32?.grade).toBe("NP");
    expect(cs32?.status).not.toBe("completed");
    expect(cs32?.earnsCredit).toBe(false);
  });

  it("detects AP and transfer credit blocks", () => {
    expect(byId.get("MATH 31A")?.transcriptStatus).toBe("ap");
    expect(byId.get("MATH 31A")?.creditType).toBe("ap");
    expect(byId.get("PHYSICS 1A")?.creditType).toBe("ap");
    expect(byId.get("MATH 32A")?.transcriptStatus).toBe("transfer");
    expect(byId.get("MATH 32A")?.creditType).toBe("transfer");
  });

  it("extracts cumulative GPA and graded units", () => {
    expect(result.cumulativeGpa).toBeCloseTo(3.661);
    expect(result.gradedUnits).toBe(41);
  });

  it("ignores personal info and never echoes it", () => {
    expect(result.ignoredPersonalInfoLines).toBeGreaterThanOrEqual(4);
    const dump = JSON.stringify(result);
    for (const secret of ["Sample Student", "000000000", "01/01/2000", "Example Street"]) {
      expect(dump).not.toContain(secret);
    }
  });

  it("lists terms in order", () => {
    expect(result.terms).toEqual(["Fall 2025", "Winter 2026", "Spring 2026"]);
  });
});

describe("unofficial transcript parser edge cases", () => {
  it("parses term heading variants", () => {
    expect(parseTranscriptTermHeading("FALL 2025")).toBe("Fall 2025");
    expect(parseTranscriptTermHeading("Fall Quarter 2025")).toBe("Fall 2025");
    expect(parseTranscriptTermHeading("25F")).toBe("Fall 2025");
    expect(parseTranscriptTermHeading("WINTER QUARTER 2026")).toBe("Winter 2026");
    expect(parseTranscriptTermHeading("Summer Session A 2026")).toBe("Summer 2026");
    expect(parseTranscriptTermHeading("COM SCI 31 INTRO")).toBeNull();
  });

  it("handles IN PROGRESS text and withdrawn-only courses", () => {
    const r = parseUnofficialTranscript(
      [
        "UNOFFICIAL TRANSCRIPT",
        "Fall Quarter 2025",
        "COM SCI 35L  SOFTWARE CONSTRUCTION   4.0  0.0  W",
        "Spring 2026",
        "COM SCI 111 OPERATING SYSTEMS        5.0  IN PROGRESS",
      ].join("\n"),
      catalog,
    );
    const byId = new Map(r.courses.map((c) => [c.courseId, c]));
    expect(byId.get("CS 35L")?.transcriptStatus).toBe("withdrawn");
    expect(byId.get("CS 35L")?.status).toBe("planned");
    expect(byId.get("CS 111")?.transcriptStatus).toBe("in-progress");
  });

  it("warns on unrecognized lines", () => {
    const r = parseUnofficialTranscript("UNOFFICIAL TRANSCRIPT\nFALL 2025\nsome random scribble here\nCOM SCI 31 INTRO 4.0 A", catalog);
    expect(r.courses.map((c) => c.courseId)).toContain("CS 31");
    expect(r.warnings.some((w) => /weren't recognized/.test(w))).toBe(true);
  });

  it("handles empty and garbage input", () => {
    const empty = parseUnofficialTranscript("");
    expect(empty.courses).toEqual([]);
    expect(empty.warnings.length).toBeGreaterThan(0);
    const garbage = parseUnofficialTranscript("lorem ipsum dolor sit amet\n??? ###");
    expect(garbage.courses).toEqual([]);
    expect(garbage.warnings.some((w) => /No transcript course rows/.test(w))).toBe(true);
    expect(garbage.cumulativeGpa).toBeNull();
  });

  it("strips leading zeros from course numbers", () => {
    const r = parseUnofficialTranscript("FALL 2025\nCOM SCI 0031 INTRO 4.0 A");
    expect(r.courses[0]?.courseId).toBe("CS 31");
  });
});
