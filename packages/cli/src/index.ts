#!/usr/bin/env tsx
/**
 * ucla-planner CLI — same plan JSON format as the web app.
 * Usage: npm run cli -- <command> [args]
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  abroadWarnings,
  bruinwalkUrl,
  createPlan,
  entryForCourse,
  gpaPlanNotes,
  gpaTrajectory,
  graduationReport,
  letterForAverage,
  projectGpa,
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
  type Term,
} from "@ucla-course-planner/core";

const here = dirname(fileURLToPath(import.meta.url));
// Repo layout, bundled-data layout (published package), or explicit override.
const DATA_DIR =
  process.env.UCLA_PLANNER_DATA_DIR ??
  (existsSync(resolve(here, "../data/ucla/samueli"))
    ? resolve(here, "../data/ucla")
    : resolve(here, "../../../data/ucla"));

function loadMajors(): Major[] {
  const dir = join(DATA_DIR, "samueli");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as Major)
    .sort((a, b) => a.name.localeCompare(b.name));
}

function minorRulesFor(minorName: string | null) {
  if (!minorName) return undefined;
  try {
    const data = JSON.parse(
      readFileSync(join(DATA_DIR, "shared", "minors.json"), "utf8"),
    ) as { minors: { name: string; rules?: unknown }[] };
    return data.minors.find((m) => m.name === minorName)?.rules as
      | Parameters<typeof minorProgress>[2]
      | undefined;
  } catch {
    return undefined;
  }
}

function findMajor(majors: Major[], query: string): Major {
  const q = query.toLowerCase();
  const aliases: Record<string, string> = {
    cse: "computer-science-and-engineering",
    cs: "computer-science",
    ce: "computer-engineering",
    ee: "electrical-engineering",
    me: "mechanical-engineering",
    ae: "aerospace-engineering",
    aero: "aerospace-engineering",
    bioe: "bioengineering",
    cheme: "chemical-engineering",
    chem: "chemical-engineering",
    civil: "civil-engineering",
    materials: "materials-engineering",
    mse: "materials-engineering",
  };
  const id = aliases[q] ?? q;
  const major =
    majors.find((m) => m.id === id) ??
    majors.find((m) => m.name.toLowerCase().includes(q));
  if (!major) {
    console.error(`Unknown major "${query}". Run: ucla-planner majors`);
    process.exit(2);
  }
  return major;
}

function readInput(file?: string): string {
  if (!file || file === "-") return readFileSync(0, "utf8");
  return readFileSync(file, "utf8");
}

function loadPlan(file: string): Plan {
  const plan = JSON.parse(readFileSync(file, "utf8")) as Plan;
  if (plan.version !== 1 || !Array.isArray(plan.scenarios)) {
    console.error("Not a valid plan file (expected version 1 plan JSON).");
    process.exit(2);
  }
  return plan;
}

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

const HELP = `ucla-planner — UCLA Samueli course planner CLI

Commands:
  majors                                   List Samueli majors + data status
  plan new --major cse [--entry transfer] [--start 2026] [--out plan.json]
  import dars <file|-> --major cse [--out plan.json]
  import courses <file|-> --major cse [--out plan.json]
  validate <plan.json> [--json]            Exit 1 if errors found
  check <plan.json>                        Requirement progress table
  export <plan.json> --format md|csv|json
  abroad <plan.json>                       Check study-abroad terms vs rules
  report <plan.json>                       Graduation-check report (markdown)
  gpa <plan.json> --current-gpa 3.2 --current-units 90 [--target 3.5] [--assumed 3.7]

Major aliases: cse, cs, ce, ee, me, ae, bioe, cheme, civil, materials.
Plan JSON is identical to the web app's export format.`;

function main(): void {
  const [cmd, sub, ...rest] = process.argv.slice(2);
  const majors = loadMajors();

  if (!cmd || cmd === "help" || cmd === "--help") {
    console.log(HELP);
    return;
  }

  if (cmd === "majors") {
    for (const m of majors) {
      console.log(
        `${m.id.padEnd(36)} ${m.name} — ${m.courses.length} courses, ${m.requirementGroups.length} requirement groups, catalog ${m.catalogYear}, ${m.todos.length} data TODO(s)`,
      );
    }
    return;
  }

  if (cmd === "plan" && sub === "new") {
    const major = findMajor(majors, flag(rest, "--major") ?? "cse");
    const entry = flag(rest, "--entry") === "transfer" ? "transfer" : "freshman";
    const start = Number(flag(rest, "--start") ?? new Date().getFullYear());
    const plan = createPlan(major, start);
    plan.entryType = entry;
    plan.catalogYear = major.catalogYear;
    if (entry === "transfer") plan.scenarios[0].name = "Transfer plan";
    const out = flag(rest, "--out");
    const json = JSON.stringify(plan, null, 2);
    if (out) {
      writeFileSync(out, json);
      console.log(`Wrote ${out} (${major.name}, ${entry}, Fall ${start} start)`);
    } else {
      console.log(json);
    }
    return;
  }

  if (cmd === "import" && (sub === "dars" || sub === "courses")) {
    const major = findMajor(majors, flag(rest, "--major") ?? "cse");
    const file = rest.find((a) => !a.startsWith("--") && a !== flag(rest, "--major") && a !== flag(rest, "--out"));
    const text = readInput(file);
    const catalogIds = new Set(major.courses.map((c) => c.id));
    const result =
      sub === "dars" ? parseDarsText(text, catalogIds) : parseCourseList(text, catalogIds);
    console.error(
      `Detected ${result.courses.length} course(s)` +
        (result.totalUnitsEarned !== null ? `, ~${result.totalUnitsEarned} total units mentioned` : ""),
    );
    for (const c of result.courses) {
      console.error(
        `  ${c.courseId}${c.grade ? ` (${c.grade})` : ""} — ${c.status}, ${c.creditType}${c.matched ? "" : " [not in major catalog]"}`,
      );
    }
    for (const w of result.warnings) console.error(`  warning: ${w}`);

    const plan = createPlan(major, new Date().getFullYear());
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
      const entry = entryForCourse(major, d.courseId);
      entry.status = d.status;
      entry.creditType = d.creditType;
      if (d.units !== undefined) entry.units = d.units;
      bucket.entries.push(entry);
    }
    sc.terms.unshift(bucket);
    const out = flag(rest, "--out");
    const json = JSON.stringify(plan, null, 2);
    if (out) {
      writeFileSync(out, json);
      console.error(`Wrote ${out}`);
    } else {
      console.log(json);
    }
    return;
  }

  if (cmd === "validate" || cmd === "check" || cmd === "export" || cmd === "abroad" || cmd === "report" || cmd === "gpa") {
    const file = sub;
    if (!file || !existsSync(file)) {
      console.error(`Usage: ucla-planner ${cmd} <plan.json>`);
      process.exit(2);
    }
    const plan = loadPlan(file);
    const major = findMajor(majors, plan.majorId);
    const scenario =
      plan.scenarios.find((s) => s.id === plan.activeScenarioId) ?? plan.scenarios[0];

    if (cmd === "validate") {
      const warnings = [
        ...validateScenario(scenario, major),
        ...minorProgress(scenario, major, minorRulesFor(plan.minorName)).warnings,
        ...transferWarnings(scenario, plan.unitsEarnedBefore ?? 0),
        ...abroadWarnings(scenario, major),
      ];
      if (rest.includes("--json")) {
        console.log(JSON.stringify(warnings, null, 2));
      } else if (warnings.length === 0) {
        console.log("✅ No problems found. Still verify in DARS.");
      } else {
        for (const w of warnings) {
          const icon = w.severity === "error" ? "⛔" : w.severity === "warning" ? "⚠" : "ℹ";
          console.log(`${icon} [${w.code}] ${w.message}`);
        }
      }
      process.exit(warnings.some((w) => w.severity === "error") ? 1 : 0);
    }

    if (cmd === "check") {
      console.log(`${major.name} — ${scenario.name}`);
      for (const g of groupProgress(scenario, major)) {
        console.log(
          `${g.complete ? "✅" : "⬜"} ${g.name.padEnd(44)} ${g.satisfied}/${g.required} ${g.unit}` +
            (g.countsTowardDegree ? "" : " (alternative — not counted)") +
            (g.missingCourseIds.length && g.missingCourseIds.length <= 8
              ? `  missing: ${g.missingCourseIds.join(", ")}`
              : ""),
        );
      }
      const stats = scenarioStats(scenario);
      console.log(
        `\n${stats.totalUnits} units planned · ${stats.quartersToGraduation} quarters · graduates ${stats.lastTermLabel ?? "—"} · est. cost $${stats.estimatedCost.toLocaleString()} (rough)`,
      );
      return;
    }

    if (cmd === "abroad") {
      const abroadTerms = scenario.terms.filter((t) => t.abroad);
      if (abroadTerms.length === 0) {
        console.log("No study-abroad terms in this plan.");
        return;
      }
      for (const t of abroadTerms) {
        console.log(
          `✈ ${termLabel(t)} — ${t.abroad!.programType}, ${t.abroad!.hostInstitution || "host TBD"}, ${t.abroad!.country || "country TBD"}, ~${t.abroad!.estimatedUnits} units, checklist ${t.abroad!.checklistDone.length} done`,
        );
        for (const e of t.entries) {
          console.log(
            `    ${e.courseId ?? e.placeholderLabel} [${e.abroadSlotType ?? "slot"} · ${e.abroadApproval ?? "idea"}]`,
          );
        }
      }
      for (const w of abroadWarnings(scenario, major)) {
        console.log(`${w.severity === "error" ? "⛔" : w.severity === "warning" ? "⚠" : "ℹ"} ${w.message}`);
      }
      return;
    }

    if (cmd === "report") {
      const report = graduationReport(plan, scenario, major, minorRulesFor(plan.minorName));
      console.log(report.markdown);
      return;
    }

    if (cmd === "gpa") {
      const currentGpa = Number(flag(rest, "--current-gpa"));
      const currentUnits = Number(flag(rest, "--current-units"));
      if (!Number.isFinite(currentGpa) || !Number.isFinite(currentUnits)) {
        console.error("Usage: ucla-planner gpa <plan.json> --current-gpa 3.2 --current-units 90 [--target 3.5] [--assumed 3.7]");
        process.exit(2);
      }
      const plannedUnits = scenario.terms
        .filter((t) => t.note !== "prior-credit")
        .flatMap((t) => t.entries)
        .filter((e) => e.status !== "completed" && (e.creditType === "ucla" || e.creditType === "abroad"))
        .reduce((sum, e) => sum + e.units, 0);
      const target = flag(rest, "--target") ? Number(flag(rest, "--target")) : undefined;
      const assumed = flag(rest, "--assumed") ? Number(flag(rest, "--assumed")) : undefined;
      const proj = projectGpa({ currentGpa, currentUnits, plannedUnits, targetGpa: target, assumedAverage: assumed });
      console.log(`Current: ${currentGpa.toFixed(2)} GPA over ${currentUnits} units · ${plannedUnits} graded units planned`);
      if (proj.requiredAverage !== null) {
        console.log(`To reach ${target?.toFixed(2)}: average ${proj.requiredAverage.toFixed(2)} (${letterForAverage(proj.requiredAverage)}) over planned units${proj.targetUnreachable ? " — unreachable in these units" : ""}`);
      }
      if (proj.projectedGpa !== null) {
        console.log(`At a ${assumed?.toFixed(2)} average: projected cumulative GPA ${proj.projectedGpa.toFixed(2)}`);
        for (const q of gpaTrajectory(scenario, currentGpa, currentUnits, assumed!)) {
          console.log(`  ${q.termLabel}: ${q.units}u -> cumulative ${q.cumulativeGpa.toFixed(2)}`);
        }
      }
      for (const n of [...proj.notes, ...gpaPlanNotes(plan, scenario)]) console.log(`ℹ ${n}`);
      return;
    }

    if (cmd === "export") {
      const format = flag(rest, "--format") ?? "md";
      if (format === "json") {
        console.log(JSON.stringify(plan, null, 2));
      } else if (format === "csv") {
        console.log("term,course,units,status,creditType,group");
        for (const term of scenario.terms) {
          for (const e of term.entries) {
            console.log(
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
      } else {
        console.log(`# ${major.name} plan — ${scenario.name}\n`);
        for (const term of scenario.terms) {
          if (term.entries.length === 0) continue;
          const title =
            term.note === "prior-credit"
              ? "Prior credit"
              : `${termLabel(term)}${term.abroad ? " ✈ study abroad" : ""}`;
          console.log(`## ${title} (${termUnits(term)} units)\n`);
          for (const e of term.entries) {
            console.log(
              `- ${e.courseId ?? e.placeholderLabel} (${e.units}u, ${e.status}${e.creditType !== "ucla" ? `, ${e.creditType}` : ""})${e.courseId ? ` — [Bruinwalk](${bruinwalkUrl(e.courseId)})` : ""}`,
            );
          }
          console.log("");
        }
      }
      return;
    }
  }

  console.error(`Unknown command "${cmd}".\n\n${HELP}`);
  process.exit(2);
}

main();
