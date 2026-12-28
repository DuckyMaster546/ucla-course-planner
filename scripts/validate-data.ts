/**
 * Validate every data file against the Zod schemas + cross-reference checks.
 * Run: npm run validate-data
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  geSchema,
  majorSchema,
  technicalBreadthSchema,
} from "../packages/planner-core/src/schema";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
let failures = 0;

function check(label: string, fn: () => string[]) {
  try {
    const problems = fn();
    if (problems.length === 0) {
      console.log(`✅ ${label}`);
    } else {
      failures += problems.length;
      console.log(`❌ ${label}`);
      for (const p of problems) console.log(`   - ${p}`);
    }
  } catch (err) {
    failures += 1;
    console.log(`❌ ${label}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

const samueliDir = join(root, "data/ucla/samueli");
for (const file of readdirSync(samueliDir).filter((f) => f.endsWith(".json"))) {
  check(file, () => {
    const data = JSON.parse(readFileSync(join(samueliDir, file), "utf8"));
    const parsed = majorSchema.safeParse(data);
    if (!parsed.success) {
      return parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    }
    const major = parsed.data as typeof data;
    const problems: string[] = [];
    if (major.id !== file.replace(".json", "")) problems.push(`id ${major.id} != filename`);
    const courseIds = new Set<string>();
    for (const c of major.courses) {
      if (courseIds.has(c.id)) problems.push(`duplicate course ${c.id}`);
      courseIds.add(c.id);
    }
    for (const g of major.requirementGroups) {
      for (const id of g.courseIds) {
        if (!courseIds.has(id)) problems.push(`group ${g.id} references unknown course ${id}`);
      }
    }
    for (const slot of major.suggestedPlan ?? []) {
      for (const id of slot.courseIds) {
        if (!courseIds.has(id)) problems.push(`suggestedPlan references unknown course ${id}`);
      }
    }
    return problems;
  });
}

check("shared/ge.json", () => {
  const data = JSON.parse(readFileSync(join(root, "data/ucla/shared/ge.json"), "utf8"));
  const parsed = geSchema.safeParse(data);
  return parsed.success
    ? []
    : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
});

check("shared/technical-breadth.json", () => {
  const data = JSON.parse(
    readFileSync(join(root, "data/ucla/shared/technical-breadth.json"), "utf8"),
  );
  const parsed = technicalBreadthSchema.safeParse(data);
  return parsed.success
    ? []
    : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
});

for (const file of ["transfer-and-credit.json", "study-abroad.json", "minors.json"]) {
  check(`shared/${file}`, () => {
    const data = JSON.parse(readFileSync(join(root, "data/ucla/shared", file), "utf8"));
    const problems: string[] = [];
    if (!data.catalogYear) problems.push("missing catalogYear");
    if (!Array.isArray(data.sources)) problems.push("missing sources[]");
    if (!Array.isArray(data.todos)) problems.push("missing todos[]");
    return problems;
  });
}

if (failures > 0) {
  console.log(`\n${failures} problem(s) found.`);
  process.exit(1);
}
console.log("\nAll data files valid.");
