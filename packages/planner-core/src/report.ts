/**
 * Graduation-check report — one-page audit-style summary (markdown).
 * Pure function over plan + major data; CLI/MCP/web render the same text.
 */
import {
  abroadWarnings,
  groupProgress,
  minorProgress,
  scenarioStats,
  termLabel,
  transferWarnings,
  validateScenario,
} from "./engine";
import type { Major, MinorRules, Plan, Scenario, Warning } from "./types";

export interface GraduationReport {
  markdown: string;
  complete: boolean;
  errorCount: number;
  warningCount: number;
  remainingGroups: string[];
}

export function graduationReport(
  plan: Plan,
  scenario: Scenario,
  major: Major,
  minorRules?: MinorRules,
): GraduationReport {
  const groups = groupProgress(scenario, major);
  const counting = groups.filter((g) => g.countsTowardDegree);
  const remaining = counting.filter((g) => !g.complete);
  const stats = scenarioStats(scenario);
  const minor = plan.minorName ? minorProgress(scenario, major, minorRules) : null;
  const warnings: Warning[] = [
    ...validateScenario(scenario, major),
    ...(minor?.warnings ?? []),
    ...transferWarnings(scenario, plan.unitsEarnedBefore ?? 0),
    ...abroadWarnings(scenario, major),
  ];
  const errors = warnings.filter((w) => w.severity === "error");
  const warns = warnings.filter((w) => w.severity === "warning");

  const lines: string[] = [];
  lines.push(`# Graduation check — ${major.name}`);
  lines.push("");
  lines.push(
    `Scenario: **${scenario.name}** · Entry: ${plan.entryType ?? "freshman"} · ` +
      `Catalog year: ${plan.catalogYear ?? major.catalogYear} · ` +
      `Minor: ${plan.minorName ?? "none"} · Generated: ${new Date().toISOString().slice(0, 10)}`,
  );
  lines.push("");
  lines.push(
    `> Unofficial planning tool, not affiliated with UCLA. Verify in DARS and with a Samueli adviser. ` +
      `Data: ${major.catalogYear} catalog (${major.sources.map((s) => s.label).join("; ")}).`,
  );
  lines.push("");
  lines.push("## Bottom line");
  lines.push("");
  lines.push(
    remaining.length === 0 && errors.length === 0
      ? `- ✅ All counted requirement groups are satisfied in this plan, with no validation errors.`
      : `- ⬜ ${remaining.length} requirement group(s) remaining, ${errors.length} error(s), ${warns.length} warning(s).`,
  );
  lines.push(
    `- ${stats.totalUnits} units planned (${stats.completedUnits} completed) · ` +
      `${stats.quartersToGraduation} quarters · graduates ${stats.lastTermLabel ?? "—"} · ` +
      `max ${stats.maxTermUnits} units in a term · rough cost $${stats.estimatedCost.toLocaleString()} (estimate only)`,
  );
  if (plan.unitsEarnedBefore) {
    lines.push(
      `- Units earned before UCLA: ${plan.unitsEarnedBefore} (105 lower-division transfer cap and 36-of-last-48 residency checked below).`,
    );
  }
  lines.push("");
  lines.push("## Requirements");
  lines.push("");
  lines.push("| Status | Requirement | Progress | Missing |");
  lines.push("|---|---|---|---|");
  for (const g of groups) {
    const status = g.complete ? "✅" : "⬜";
    const alt = g.countsTowardDegree ? "" : " (alternative — not counted)";
    const missing =
      g.missingCourseIds.length > 0 && g.missingCourseIds.length <= 10
        ? g.missingCourseIds.join(", ")
        : g.missingCourseIds.length > 10
          ? `${g.missingCourseIds.length} options`
          : "—";
    lines.push(
      `| ${status} | ${g.name}${alt}${g.unverified ? " ⚠ unverified data" : ""} | ${g.satisfied}/${g.required} ${g.unit} | ${missing} |`,
    );
  }
  if (minor && plan.minorName) {
    lines.push("");
    lines.push(`## Minor — ${plan.minorName}`);
    lines.push("");
    const requiredUnique = minorRules?.uniqueUnits ?? 20;
    const requiredResidence = minorRules?.residenceUnits ?? null;
    lines.push(
      `- Unique units: ${minor.uniqueUnits}/${requiredUnique}` +
        (requiredResidence !== null
          ? ` · In residence at UCLA: ${minor.residenceUnits}/${requiredResidence}`
          : " · No residence-unit rule stated for this minor in the data"),
    );
  }
  const abroadTerms = scenario.terms.filter((t) => t.abroad);
  if (abroadTerms.length > 0) {
    lines.push("");
    lines.push("## Study abroad");
    lines.push("");
    for (const t of abroadTerms) {
      lines.push(
        `- ✈ ${termLabel(t)} — ${t.abroad!.programType}, ${t.abroad!.hostInstitution || "host TBD"}, ` +
          `${t.abroad!.country || "country TBD"}, ~${t.abroad!.estimatedUnits} units, ` +
          `checklist ${t.abroad!.checklistDone.length} item(s) done`,
      );
    }
  }
  lines.push("");
  lines.push("## Warnings & next actions");
  lines.push("");
  if (warnings.length === 0) {
    lines.push("- No validation warnings. Next: verify in DARS, confirm offered seasons in the tentative schedule, and check enrollment pass times.");
  } else {
    for (const w of warnings) {
      const icon = w.severity === "error" ? "⛔" : w.severity === "warning" ? "⚠" : "ℹ";
      lines.push(`- ${icon} ${w.message}`);
    }
    lines.push("- Next: fix errors first, then re-run this report; confirm seasonal offerings and any unverified data with OASA/DARS.");
  }
  if (major.todos.length > 0) {
    lines.push("");
    lines.push("## Known data gaps for this major");
    lines.push("");
    for (const todo of major.todos) lines.push(`- ${todo}`);
  }
  lines.push("");

  return {
    markdown: lines.join("\n"),
    complete: remaining.length === 0 && errors.length === 0,
    errorCount: errors.length,
    warningCount: warns.length,
    remainingGroups: remaining.map((g) => g.name),
  };
}
