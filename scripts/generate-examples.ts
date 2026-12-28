/**
 * Generate anonymized demo plans into examples/:
 * freshman demo for every Samueli major, transfer 2yr/3yr demos for CSE + EE.
 * Run: npx tsx scripts/generate-examples.ts
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPlan,
  entryForCourse,
  uid,
  type Major,
  type Plan,
  type Term,
} from "../packages/planner-core/src/index";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const majors = readdirSync(join(root, "data/ucla/samueli"))
  .filter((f) => f.endsWith(".json"))
  .map(
    (f) =>
      JSON.parse(
        readFileSync(join(root, "data/ucla/samueli", f), "utf8"),
      ) as Major,
  );

mkdirSync(join(root, "examples"), { recursive: true });

function isLowerDivision(courseId: string): boolean {
  const num = courseId.match(/(\d+)/);
  return num ? Number(num[1]) < 100 : false;
}

function transferDemo(major: Major, years: 2 | 3): Plan {
  const plan = createPlan(major, 2026);
  plan.entryType = "transfer";
  plan.catalogYear = major.catalogYear;
  plan.scenarios[0].name = `Transfer ${years}-year demo`;
  const sc = plan.scenarios[0];
  const bucket: Term = {
    id: uid(),
    season: "Summer",
    year: 2026,
    entries: [],
    note: "prior-credit",
  };
  let priorUnits = 0;
  for (const term of sc.terms) {
    const keep = [];
    for (const entry of term.entries) {
      if (entry.courseId && isLowerDivision(entry.courseId)) {
        const done = entryForCourse(major, entry.courseId);
        done.status = "completed";
        done.creditType = "transfer";
        bucket.entries.push(done);
        priorUnits += done.units;
      } else {
        keep.push(entry);
      }
    }
    term.entries = keep;
  }
  plan.unitsEarnedBefore = priorUnits;
  sc.terms.unshift(bucket);
  return plan;
}

for (const major of majors) {
  const plan = createPlan(major, 2026);
  plan.entryType = "freshman";
  plan.catalogYear = major.catalogYear;
  plan.scenarios[0].name = "Freshman demo";
  writeFileSync(
    join(root, "examples", `${major.id}-freshman.json`),
    JSON.stringify(plan, null, 2),
  );
  console.log(`examples/${major.id}-freshman.json`);
}

for (const id of ["computer-science-and-engineering", "electrical-engineering"]) {
  const major = majors.find((m) => m.id === id)!;
  for (const years of [2, 3] as const) {
    writeFileSync(
      join(root, "examples", `${id}-transfer-${years}yr.json`),
      JSON.stringify(transferDemo(major, years), null, 2),
    );
    console.log(`examples/${id}-transfer-${years}yr.json`);
  }
}
