import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseCourseList,
  parseCsv,
  parseDarsText,
  searchCourses,
} from "@ucla-course-planner/core";

const catalog = new Set([
  "CS 1", "CS 31", "CS 32", "CS 33", "CS 111", "MATH 31A", "MATH 31B",
  "MATH 32A", "MATH 61", "PHYSICS 1A", "PHYSICS 1B",
]);

describe("DARS paste parser (synthetic fixture)", () => {
  const text = readFileSync(join(__dirname, "fixtures/sample-dars.txt"), "utf8");
  const result = parseDarsText(text, catalog);

  it("detects completed, transfer, AP, and in-progress courses", () => {
    const byId = new Map(result.courses.map((c) => [c.courseId, c]));
    expect(byId.get("MATH 31A")?.creditType).toBe("transfer");
    expect(byId.get("PHYSICS 1A")?.creditType).toBe("ap");
    expect(byId.get("CS 31")?.status).toBe("completed");
    expect(byId.get("CS 31")?.grade).toBe("A-");
    expect(byId.get("CS 33")?.status).toBe("in-progress");
    expect(byId.get("MATH 61")?.status).toBe("in-progress");
  });

  it("extracts total units and flags unmatched courses", () => {
    expect(result.totalUnitsEarned).toBe(97);
    expect(result.courses.some((c) => !c.matched)).toBe(true); // ENGR 96 etc.
  });

  it("warns on empty/garbage input", () => {
    const empty = parseDarsText("hello world, no courses here", catalog);
    expect(empty.courses).toEqual([]);
    expect(empty.warnings.length).toBeGreaterThan(0);
  });
});

describe("course list + CSV parsers", () => {
  it("parses freeform lists with grades and statuses", () => {
    const result = parseCourseList("CS 31 A\nMATH 32B, PHYSICS 1A (in progress)", catalog);
    expect(result.courses.map((c) => c.courseId)).toEqual(["CS 31", "MATH 32B", "PHYSICS 1A"]);
    expect(result.courses[0].grade).toBe("A");
    expect(result.courses[2].status).toBe("in-progress");
  });

  it("parses the documented CSV template", () => {
    const csv = [
      "course,units,status,creditType",
      "CS 31,4,completed,ucla",
      "MATH 31A,4,completed,ap",
      "CS 33,4,in-progress,ucla",
    ].join("\n");
    const result = parseCsv(csv, catalog);
    expect(result.courses).toHaveLength(3);
    expect(result.courses[1].creditType).toBe("ap");
    expect(result.courses[2].status).toBe("in-progress");
  });

  it("normalizes subject aliases", () => {
    const result = parseCourseList("COM SCI 111\nLIFE SCI 7A", catalog);
    expect(result.courses[0].courseId).toBe("CS 111");
    expect(result.courses[1].courseId).toBe("LIFESCI 7A");
  });
});

describe("catalog search", () => {
  it("ranks exact/prefix matches first", () => {
    const courses = [
      { id: "CS 111", title: "Operating Systems" },
      { id: "CS 118", title: "Computer Networks" },
      { id: "MATH 111", title: "Algebra" },
    ];
    expect(searchCourses(courses, "CS 11")[0].id).toBe("CS 111");
    expect(searchCourses(courses, "operating")[0].id).toBe("CS 111");
  });
});

// ---------------------------------------------------------------------------
// Layout-variant hardening. All fixtures below are synthetic/invented.
// ---------------------------------------------------------------------------

const bigCatalog = new Set([
  ...catalog,
  "CS 118", "CS 131", "CS 180", "CS M51A", "ECE M16", "ECE 110", "C&EE 110",
  "ENGR 96", "ENGR 182EW", "CHEM 14A", "ANTHRO 1", "CLASSIC 52", "HIST 10",
  "MATH 32B", "CH ENGR 101A", "MAT SCI 104", "MECH&AE 105A", "LIFESCI 7A",
]);

function byId(text: string, ids: Set<string> = bigCatalog) {
  const result = parseDarsText(text, ids);
  return { result, map: new Map(result.courses.map((c) => [c.courseId, c])) };
}

describe("DARS section order variants", () => {
  it("handles remaining first, then in-progress, then completed", () => {
    const { result, map } = byId(`
      REQUIREMENTS REMAINING
      Upper division CS core: CS 111, CS 118
      CS 180 still needed
      IN-PROGRESS COURSES
      CS 33 Computer Organization 4.0 IP
      COMPLETED COURSES
      CS 31 Intro I 4.0 A-
      MATH 31A Calculus I 4.0 B+
    `);
    expect(map.get("CS 111")?.status).toBe("planned");
    expect(map.get("CS 118")?.status).toBe("planned");
    expect(map.get("CS 180")?.status).toBe("planned");
    expect(map.get("CS 111")?.group).toBe("Upper division CS core");
    expect(map.get("CS 33")?.status).toBe("in-progress");
    expect(map.get("CS 31")?.status).toBe("completed");
    expect(map.get("MATH 31A")?.status).toBe("completed");
    expect(result.warnings.some((w) => w.includes("marked planned"))).toBe(true);
  });

  it("handles in-progress first, course history, then still needed", () => {
    const { map } = byId(`
      Currently Enrolled
      MATH 61 4.0
      CS 33 4.0 IP
      Course History
      CS 31 4.0 A
      CS 32 4.0 B
      Still Needed
      CS 111, CS 131
    `);
    expect(map.get("MATH 61")?.status).toBe("in-progress");
    expect(map.get("CS 33")?.status).toBe("in-progress");
    expect(map.get("CS 31")?.status).toBe("completed");
    expect(map.get("CS 111")?.status).toBe("planned");
    expect(map.get("CS 131")?.status).toBe("planned");
  });

  it("follows trailing headers and DegreeWorks-style still-needed lines", () => {
    const { map } = byId(`
      CS 111, CS 118 — still needed
      CS 131
      Still needed: 1 Class in MATH 61
      Needs: ANTHRO 1
      Pending Requirements
      CLASSIC 52
    `);
    for (const id of ["CS 111", "CS 118", "CS 131", "MATH 61", "ANTHRO 1", "CLASSIC 52"]) {
      expect(map.get(id)?.status, id).toBe("planned");
    }
  });

  it("keeps in-progress and graded courses inside a remaining section honest", () => {
    const { result, map } = byId(`
      REQUIREMENTS REMAINING
      CS 111 Operating Systems (in progress)
      CS 118 Computer Networks - still needed
      Select one of the following:
      CS 131, CS 180
      MATH 61 Discrete Structures 4.0 A
    `);
    expect(map.get("CS 111")?.status).toBe("in-progress");
    expect(map.get("CS 118")?.status).toBe("planned");
    // Choose-one options are planned, never completed.
    expect(map.get("CS 131")?.status).toBe("planned");
    expect(map.get("CS 180")?.status).toBe("planned");
    expect(result.warnings.some((w) => w.includes("choose-one"))).toBe(true);
    // A passing grade is evidence of completion even under a remaining header.
    expect(map.get("MATH 61")?.status).toBe("completed");
  });

  it("does not mark choose-one options completed under a completed header", () => {
    const { map } = byId(`
      COMPLETED REQUIREMENTS
      Select one of the following:
      HIST 10, ANTHRO 1
      CS 31 Intro 4.0 A
    `);
    expect(map.get("HIST 10")?.status).toBe("planned");
    expect(map.get("ANTHRO 1")?.status).toBe("planned");
    expect(map.get("CS 31")?.status).toBe("completed");
  });
});

describe("DARS credit-type blocks", () => {
  it("applies transfer/AP/abroad block context and resets on generic sections", () => {
    const { map } = byId(`
      TRANSFER CREDIT
      MATH 31A Calculus I 4.0 A
      MATH 31B Calculus II 4.0 B+
      PHYSICS 1A Physics 5.0 P AP Credit
      ADVANCED PLACEMENT
      CHEM 14A General Chemistry 4.0
      COMPLETED COURSES
      CS 31 Intro 4.0 A-
      STUDY ABROAD
      HIST 10 World History 5.0 A
    `);
    expect(map.get("MATH 31A")?.creditType).toBe("transfer");
    expect(map.get("MATH 31B")?.creditType).toBe("transfer");
    // Per-line AP marker overrides the transfer block.
    expect(map.get("PHYSICS 1A")?.creditType).toBe("ap");
    expect(map.get("CHEM 14A")?.creditType).toBe("ap");
    expect(map.get("CHEM 14A")?.status).toBe("completed");
    // Generic completed section resets credit context back to UCLA.
    expect(map.get("CS 31")?.creditType).toBe("ucla");
    expect(map.get("HIST 10")?.creditType).toBe("abroad");
  });

  it("ignores AP exam names but keeps listed UCLA equivalents", () => {
    const { result, map } = byId(`
      ADVANCED PLACEMENT
      AP Physics 1 exam score 4
      AP Calculus BC score: 5
      PHYSICS 1A 5.0 AP Credit
      MATH 31A 4.0 AP Credit
    `);
    expect(map.has("PHYSICS 1")).toBe(false);
    expect(map.get("PHYSICS 1A")?.creditType).toBe("ap");
    expect(map.get("MATH 31A")?.creditType).toBe("ap");
    expect(result.warnings.some((w) => w.includes("AP exam"))).toBe(true);
  });
});

describe("DARS requirement headers and false positives", () => {
  it("captures group context and does not parse headers/prose as courses", () => {
    const { result, map } = byId(`
      Degree Audit Report
      Program: Computer Science and Engineering BS
      Catalog Year: 2026-2027
      Cumulative GPA 3.52
      TOTAL UNITS REQUIRED: 180 units
      Units earned: 97.0
      Select 2 courses from the list below to complete 8 units
      COMPLETED COURSES
      Mathematics Requirement
      MATH 31A Calculus I 4.0 A
      MATH 31B Calculus II 4.0 B+
      UPPER DIVISION CS CORE
      CS 111 Operating Systems 4.0 A
      Group A: CS 118 Computer Networks 4.0 B
      Section 2 Lecture 1 Room 101
    `);
    expect([...map.keys()].sort()).toEqual(["CS 111", "CS 118", "MATH 31A", "MATH 31B"]);
    expect(map.get("MATH 31A")?.group).toBe("Mathematics Requirement");
    expect(map.get("CS 111")?.group).toBe("UPPER DIVISION CS CORE");
    expect(map.get("CS 118")?.group).toBe("Group A");
    expect(map.get("CS 118")?.grade).toBe("B"); // not "Group A"
    expect(result.totalUnitsEarned).toBe(97); // earned, not the 180 required
  });

  it("uses checkmark group headers for satisfied vs remaining", () => {
    const { map } = byId(`
      ✓ Mathematics Requirement
      MATH 31A 4.0 A
      ✗ Upper Division Core
      CS 111
      CS 118
      [ ] Technical Breadth
      ANTHRO 1
      [x] Writing Requirement
      HIST 10 5.0 A
    `);
    expect(map.get("MATH 31A")?.status).toBe("completed");
    expect(map.get("CS 111")?.status).toBe("planned");
    expect(map.get("CS 118")?.status).toBe("planned");
    expect(map.get("ANTHRO 1")?.status).toBe("planned");
    expect(map.get("HIST 10")?.status).toBe("completed");
    expect(map.get("CS 111")?.group).toBe("Upper Division Core");
  });

  it("captures satisfied-by and GE group labels", () => {
    const { map } = byId(`
      Mathematics Requirement satisfied by MATH 31A 4.0 A
      GE Foundation: Scientific Inquiry - PHYSICS 1A 5.0 B
    `);
    expect(map.get("MATH 31A")?.group).toBe("Mathematics Requirement");
    expect(map.get("MATH 31A")?.status).toBe("completed");
    expect(map.get("PHYSICS 1A")?.group).toBe("GE Foundation: Scientific Inquiry");
  });
});

describe("DARS messy paste artifacts", () => {
  it("parses HTML table paste with entities", () => {
    const { map } = byId(`<table><tr><td>COMPLETED&nbsp;COURSES</td></tr>
      <tr><td>CS&nbsp;31</td><td>Intro to CS</td><td>4.0</td><td>A-</td></tr>
      <tr><td>math 32a</td><td>Calculus</td><td>4.0</td><td>B+</td></tr>
      <tr><td>C&amp;EE 110</td><td>Mechanics</td><td>4.0</td><td>A</td></tr></table>
      <p>IN-PROGRESS</p><p>cs33&nbsp;&nbsp;Computer Organization&nbsp;4.0&nbsp;IP</p>`);
    expect(map.get("CS 31")?.grade).toBe("A-");
    expect(map.get("MATH 32A")?.grade).toBe("B+");
    expect(map.get("C&EE 110")?.status).toBe("completed");
    expect(map.get("CS 33")?.status).toBe("in-progress");
  });

  it("handles tabs, extra spaces, lowercase, glued, hyphenated, and split ids", () => {
    const { map } = byId(
      "COMPLETED COURSES\n\tCS    31\tIntro\t4.0\tA-\nphysics 1a 5.0 a\n" +
        "CS-32 Intro II 4.0 B\nMATH61 Discrete 4.0 A\ncs m51a Logic Design 4.0 B+\n" +
        "ANTHRO\n1 Evolution 5.0 A",
    );
    expect(map.get("CS 31")?.grade).toBe("A-");
    expect(map.get("PHYSICS 1A")?.grade).toBe("A");
    expect(map.get("CS 32")?.grade).toBe("B");
    expect(map.get("MATH 61")?.grade).toBe("A");
    expect(map.get("CS M51A")?.grade).toBe("B+");
    expect(map.get("ANTHRO 1")?.grade).toBe("A");
  });

  it("resolves subject aliases and multi-word subjects", () => {
    const { map } = byId(`
      COMPLETED COURSES
      COM SCI 111 Operating Systems 4.0 A
      EL ENGR 110 Signals 4.0 B
      CH ENGR 101A Thermo 4.0 A-
      MAT SCI 104 Materials 4.0 B+
      MECH&AE 105A Dynamics 4.0 A
      LIFE SCI 7A Biology 5.0 A
      ENGR 182EW Ethics 4.0 P
      anthro 1 Evolution 5.0 A
      classic 52 Civilization 5.0 B
    `);
    for (const id of [
      "CS 111", "ECE 110", "CH ENGR 101A", "MAT SCI 104", "MECH&AE 105A",
      "LIFESCI 7A", "ENGR 182EW", "ANTHRO 1", "CLASSIC 52",
    ]) {
      expect(map.get(id)?.status, id).toBe("completed");
    }
  });
});

describe("DARS cross-listed and shorthand ids", () => {
  it("parses M-prefix ids and cross-listed slash subjects as one course", () => {
    const { result, map } = byId(`
      COMPLETED COURSES
      CS M51A Logic Design 4.0 B+
      ECE M16 Logic Design Lab 2.0 A
      CS/ECE M51A Logic Design 4.0 B+
    `);
    expect(map.get("CS M51A")?.grade).toBe("B+");
    expect(map.get("CS M51A")?.alternateIds).toContain("ECE M51A");
    expect(map.has("ECE M51A")).toBe(false);
    expect(map.get("ECE M16")?.units).toBe(2);
    expect(result.warnings.some((w) => w.includes("Cross-listed"))).toBe(true);
  });

  it("expands shorthand course lists sharing a subject", () => {
    const { map } = byId(`
      REQUIREMENTS REMAINING
      MATH 31A/B
      CS 111/118
      CS 31, 32, 33
      MATH 61 & 32B
      PHYSICS 1A, 1B
    `);
    for (const id of [
      "MATH 31A", "MATH 31B", "CS 111", "CS 118", "CS 31", "CS 32", "CS 33",
      "MATH 61", "MATH 32B", "PHYSICS 1A", "PHYSICS 1B",
    ]) {
      expect(map.get(id)?.status, id).toBe("planned");
    }
  });

  it("does not expand a units value after a comma into a course", () => {
    const { map } = byId("COMPLETED COURSES\nCS 111, 4 units, A");
    expect([...map.keys()]).toEqual(["CS 111"]);
    expect(map.get("CS 111")?.units).toBe(4);
    expect(map.get("CS 111")?.grade).toBe("A");
  });
});

describe("DARS grade/units positions", () => {
  it("reads grade and units in varying positions", () => {
    const { map } = byId(`
      COMPLETED COURSES
      CS 31 A 4.0
      MATH 31A (4 units, grade B+)
      MATH 32A | Grade: A- | Units: 4
      B+ 4.0 CS 32
      CS 111 Operating Systems Section 2 4.0 A
      ANTHRO 1 Human Evolution 5 A
      MATH 61 (4) B
    `);
    expect(map.get("CS 31")).toMatchObject({ grade: "A", units: 4 });
    expect(map.get("MATH 31A")).toMatchObject({ grade: "B+", units: 4 });
    expect(map.get("MATH 32A")).toMatchObject({ grade: "A-", units: 4 });
    expect(map.get("CS 32")).toMatchObject({ grade: "B+", units: 4 });
    expect(map.get("CS 111")).toMatchObject({ grade: "A", units: 4 });
    expect(map.get("ANTHRO 1")).toMatchObject({ grade: "A", units: 5 });
    expect(map.get("MATH 61")).toMatchObject({ grade: "B", units: 4 });
  });

  it("does not read title words, grading basis, or grade requirements as grades", () => {
    const { map } = byId(`
      COMPLETED COURSES
      HIST 10 A Survey of World History 5.0 B
      ENGR 96 Engineering Seminar 1.0 P (P/NP basis)
      CS 118 Computer Networks - grade of C or better required - 4.0
      CS 31 Intro to Computer Science I 4.0 A-
    `);
    expect(map.get("HIST 10")?.grade).toBe("B");
    expect(map.get("ENGR 96")?.grade).toBe("P");
    expect(map.get("CS 118")?.grade).toBeUndefined();
    expect(map.get("CS 118")?.units).toBe(4);
    // Roman numeral I in the title is not an Incomplete grade.
    expect(map.get("CS 31")?.grade).toBe("A-");
    expect(map.get("CS 31")?.title).toBe("Intro to Computer Science I");
  });
});

describe("DARS retakes, duplicates, and no-credit courses", () => {
  it("merges retakes keeping the passing grade and excludes no-credit-only courses", () => {
    const { result, map } = byId(`
      COMPLETED COURSES
      CS 31 Intro I 4.0 F
      CS 32 Intro II 4.0 W
      MATH 31A Calculus I 4.0 NP
      CS 31 Intro I 4.0 B
      REQUIREMENTS REMAINING
      CS 111, CS 31
      IN-PROGRESS
      CS 111 Operating Systems 4.0 IP
    `);
    expect(map.get("CS 31")).toMatchObject({ status: "completed", grade: "B", mentions: 3 });
    expect(map.has("CS 32")).toBe(false);
    expect(map.has("MATH 31A")).toBe(false);
    expect(map.get("CS 111")?.status).toBe("in-progress");
    expect(result.warnings.some((w) => w.includes("no credit earned"))).toBe(true);
    expect(result.warnings.some((w) => w.includes("more than once"))).toBe(true);
  });

  it("upgrades a planned mention when a completed mention appears later", () => {
    const { map } = byId(`
      STILL NEEDED
      CS 111
      COMPLETED COURSES
      CS 111 Operating Systems 4.0 A
    `);
    expect(map.get("CS 111")).toMatchObject({ status: "completed", grade: "A", mentions: 2 });
  });
});

describe("DARS garbage input and total units", () => {
  it("handles empty, HTML-only, prose, and non-string input gracefully", () => {
    for (const input of ["", "   \n\t ", "<div><p>&nbsp;</p></div>"]) {
      const result = parseDarsText(input, bigCatalog);
      expect(result.courses).toEqual([]);
      expect(result.warnings.length).toBeGreaterThan(0);
    }
    const prose = parseDarsText(
      "hello world. Select 2 courses and complete 8 units in Fall 2026. GPA 3.5",
      bigCatalog,
    );
    expect(prose.courses).toEqual([]);
    expect(prose.warnings.length).toBeGreaterThan(0);
    const nonString = parseDarsText(undefined as unknown as string, bigCatalog);
    expect(nonString.courses).toEqual([]);
    expect(nonString.warnings.length).toBeGreaterThan(0);
  });

  it("reads total-units variants and ignores required/remaining totals", () => {
    expect(byId("97 units earned\nCS 31 4.0 A").result.totalUnitsEarned).toBe(97);
    expect(byId("Cumulative units: 112.5\nCS 31 4.0 A").result.totalUnitsEarned).toBe(112.5);
    expect(
      byId("Total units required: 180\nRemaining units: 83\nCS 31 4.0 A").result
        .totalUnitsEarned,
    ).toBeNull();
  });
});

describe("course list + CSV hardening", () => {
  it("parses lowercase, planned, shorthand, and per-course in-progress markers", () => {
    const result = parseCourseList(
      "cs 31 a\nMATH 32B B+ physics 1a (in progress)\nCS 118 planned\nCS 111, 131",
      bigCatalog,
    );
    const map = new Map(result.courses.map((c) => [c.courseId, c]));
    expect(map.get("CS 31")).toMatchObject({ grade: "A", status: "completed" });
    expect(map.get("MATH 32B")?.status).toBe("completed");
    expect(map.get("PHYSICS 1A")?.status).toBe("in-progress");
    expect(map.get("CS 118")?.status).toBe("planned");
    expect(map.has("CS 131")).toBe(true);
  });

  it("parses CSV header/status/credit synonyms, quoted cells, and a grade column", () => {
    const csv = [
      "course_id,credits,status,credit_type,grade",
      '"CS 31",4,done,ucla,A-',
      "MATH 31A,4,complete,AP,",
      "CS 33,4,IP,ucla,",
      "CS 118,4,remaining,ucla,",
    ].join("\n");
    const result = parseCsv(csv, bigCatalog);
    const map = new Map(result.courses.map((c) => [c.courseId, c]));
    expect(map.get("CS 31")).toMatchObject({ units: 4, status: "completed", grade: "A-" });
    expect(map.get("MATH 31A")?.creditType).toBe("ap");
    expect(map.get("CS 33")?.status).toBe("in-progress");
    expect(map.get("CS 118")?.status).toBe("planned");
  });
});
