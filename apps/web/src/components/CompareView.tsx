"use client";

import { useMemo, useState } from "react";
import {
  groupProgress,
  scenarioStats,
  validateScenario,
  type Major,
  type Plan,
  type Scenario,
} from "@ucla-course-planner/core";
import { compareShareHash } from "@/lib/share";

interface ScenarioSummary {
  scenario: Scenario;
  stats: ReturnType<typeof scenarioStats>;
  progress: ReturnType<typeof groupProgress>;
  groupsComplete: number;
  groupsCounted: number;
  errors: string[];
  warnings: string[];
  abroadTerms: number;
}

function summarize(scenario: Scenario, major: Major): ScenarioSummary {
  const progress = groupProgress(scenario, major);
  const counted = progress.filter((g) => g.countsTowardDegree);
  const all = validateScenario(scenario, major);
  return {
    scenario,
    stats: scenarioStats(scenario),
    progress,
    groupsComplete: counted.filter((g) => g.complete).length,
    groupsCounted: counted.length,
    errors: all.filter((w) => w.severity === "error").map((w) => w.message),
    warnings: all.filter((w) => w.severity === "warning").map((w) => w.message),
    abroadTerms: scenario.terms.filter((t) => t.abroad).length,
  };
}

const money = (n: number) => `$${n.toLocaleString()}`;

/**
 * Side-by-side comparison of two scenarios in the same plan.
 * Shareable: "Copy comparison link" encodes plan + both scenario ids in
 * the URL hash; opening that link lands back on this view. Print-friendly
 * (see .compare-view rules in globals.css).
 */
export default function CompareView({
  plan,
  major,
  pair,
  onPairChange,
  setNotice,
}: {
  plan: Plan;
  major: Major;
  pair: [string, string] | null;
  onPairChange: (pair: [string, string]) => void;
  setNotice: (s: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  const fallbackPair: [string, string] | null =
    plan.scenarios.length >= 2
      ? [
          plan.scenarios.find((s) => s.id === plan.activeScenarioId)?.id ?? plan.scenarios[0].id,
          plan.scenarios.find((s) => s.id !== plan.activeScenarioId)?.id ?? plan.scenarios[1].id,
        ]
      : null;
  const effective =
    pair && plan.scenarios.some((s) => s.id === pair[0]) && plan.scenarios.some((s) => s.id === pair[1])
      ? pair
      : fallbackPair;

  const summaries = useMemo(() => {
    if (!effective) return null;
    const a = plan.scenarios.find((s) => s.id === effective[0]);
    const b = plan.scenarios.find((s) => s.id === effective[1]);
    if (!a || !b) return null;
    return [summarize(a, major), summarize(b, major)] as const;
  }, [plan, major, effective]);

  if (!effective || !summaries) {
    return (
      <section className="mb-4 rounded-2xl bg-white p-4 shadow-sm" aria-label="Scenario comparison">
        <h2 className="mb-1 font-bold text-[#003b5c]">Scenario comparison</h2>
        <p className="text-sm text-gray-600">
          You need at least two scenarios to compare. Use “+ Duplicate as what-if” above, change
          the copy (e.g. add a study-abroad term or a lighter load), then come back here.
        </p>
      </section>
    );
  }

  const [a, b] = summaries;
  const selectCls = "rounded-lg border border-gray-300 px-2 py-1.5 text-sm";

  const copyLink = async () => {
    const hash = compareShareHash(plan, effective[0], effective[1]);
    const url = `${window.location.origin}${window.location.pathname}${hash}`;
    window.history.replaceState(null, "", hash);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setNotice("Comparison link copied — anyone with it sees this exact side-by-side.");
    } catch {
      setNotice("Comparison link is in the address bar — copy it to share.");
    }
  };

  const rows: { label: string; values: [string, string]; delta?: string }[] = [
    { label: "Graduation term (last term with courses)", values: [a.stats.lastTermLabel ?? "—", b.stats.lastTermLabel ?? "—"] },
    {
      label: "Quarters to graduation",
      values: [String(a.stats.quartersToGraduation), String(b.stats.quartersToGraduation)],
      delta: signed(b.stats.quartersToGraduation - a.stats.quartersToGraduation),
    },
    {
      label: "Total units planned",
      values: [String(a.stats.totalUnits), String(b.stats.totalUnits)],
      delta: signed(b.stats.totalUnits - a.stats.totalUnits),
    },
    {
      label: "Units already completed",
      values: [String(a.stats.completedUnits), String(b.stats.completedUnits)],
    },
    {
      label: "Average load (units / quarter)",
      values: [a.stats.avgUnitsPerQuarter.toFixed(1), b.stats.avgUnitsPerQuarter.toFixed(1)],
      delta: signed(Number((b.stats.avgUnitsPerQuarter - a.stats.avgUnitsPerQuarter).toFixed(1))),
    },
    {
      label: "Heaviest quarter (units)",
      values: [String(a.stats.maxTermUnits), String(b.stats.maxTermUnits)],
      delta: signed(b.stats.maxTermUnits - a.stats.maxTermUnits),
    },
    { label: "Study-abroad terms", values: [String(a.abroadTerms), String(b.abroadTerms)] },
    {
      label: "Requirement groups complete",
      values: [
        `${a.groupsComplete} / ${a.groupsCounted}`,
        `${b.groupsComplete} / ${b.groupsCounted}`,
      ],
    },
    {
      label: "Errors / warnings",
      values: [`${a.errors.length} / ${a.warnings.length}`, `${b.errors.length} / ${b.warnings.length}`],
    },
    {
      label: "Rough total cost*",
      values: [money(a.stats.estimatedCost), money(b.stats.estimatedCost)],
      delta: signedMoney(b.stats.estimatedCost - a.stats.estimatedCost),
    },
  ];

  return (
    <section
      className="compare-view mb-4 rounded-2xl bg-white p-4 shadow-sm"
      aria-label={`Comparing ${a.scenario.name} and ${b.scenario.name}`}
    >
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-bold text-[#003b5c]">Scenario comparison</h2>
          <p className="text-sm text-gray-600">
            {major.name} · {a.scenario.name} vs {b.scenario.name}
          </p>
        </div>
        <div className="no-print flex flex-wrap items-end gap-2">
          <label className="text-xs font-medium text-gray-600">
            Scenario A
            <select
              value={effective[0]}
              onChange={(e) => onPairChange([e.target.value, effective[1]])}
              className={`${selectCls} mt-1 block`}
              aria-label="First scenario to compare"
            >
              {plan.scenarios.map((s) => (
                <option key={s.id} value={s.id} disabled={s.id === effective[1]}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-gray-600">
            Scenario B
            <select
              value={effective[1]}
              onChange={(e) => onPairChange([effective[0], e.target.value])}
              className={`${selectCls} mt-1 block`}
              aria-label="Second scenario to compare"
            >
              {plan.scenarios.map((s) => (
                <option key={s.id} value={s.id} disabled={s.id === effective[0]}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <button
            onClick={copyLink}
            className="rounded-lg bg-[#2774ae] px-3 py-2 text-sm font-semibold text-white hover:bg-[#003b5c]"
          >
            {copied ? "Link copied ✓" : "Copy comparison link"}
          </button>
          <button
            onClick={() => window.print()}
            className="rounded-lg bg-gray-100 px-3 py-2 text-sm font-medium hover:bg-gray-200"
          >
            Print comparison
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead>
            <tr className="border-b-2 border-[#2774ae] text-gray-600">
              <th scope="col" className="py-1.5 pr-3 font-medium">Metric</th>
              <th scope="col" className="py-1.5 pr-3 font-semibold text-[#003b5c]">{a.scenario.name}</th>
              <th scope="col" className="py-1.5 pr-3 font-semibold text-[#003b5c]">{b.scenario.name}</th>
              <th scope="col" className="py-1.5 font-medium">B − A</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-b last:border-0">
                <th scope="row" className="py-1.5 pr-3 font-normal text-gray-600">{r.label}</th>
                <td className="py-1.5 pr-3 font-medium">{r.values[0]}</td>
                <td className="py-1.5 pr-3 font-medium">{r.values[1]}</td>
                <td className="py-1.5 text-gray-500">{r.delta ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {[a, b].map((s) => (
          <div key={s.scenario.id} className="compare-card rounded-xl border border-gray-200 p-3">
            <h3 className="mb-2 font-semibold text-[#003b5c]">{s.scenario.name} — requirements</h3>
            <ul className="space-y-1.5 text-sm">
              {s.progress
                .filter((g) => g.countsTowardDegree)
                .map((g) => (
                  <li key={g.groupId}>
                    <div className="flex justify-between gap-2">
                      <span>{g.complete ? "✅" : "⬜"} {g.name}</span>
                      <span className="text-gray-500">{g.satisfied}/{g.required} {g.unit}</span>
                    </div>
                    <div className="mt-0.5 h-1.5 rounded bg-gray-100" aria-hidden="true">
                      <div
                        className={`h-1.5 rounded ${g.complete ? "bg-green-500" : "bg-[#2774ae]"}`}
                        style={{ width: `${g.required ? Math.min(100, (g.satisfied / g.required) * 100) : 0}%` }}
                      />
                    </div>
                  </li>
                ))}
            </ul>
            <h3 className="mb-1 mt-3 font-semibold text-[#003b5c]">Warnings</h3>
            {s.errors.length === 0 && s.warnings.length === 0 ? (
              <p className="text-sm text-green-700">✅ No errors or warnings.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {s.errors.map((m, i) => (
                  <li key={`e${i}`} className="rounded bg-red-50 px-2 py-1 text-red-800">⛔ {m}</li>
                ))}
                {s.warnings.map((m, i) => (
                  <li key={`w${i}`} className="rounded bg-amber-50 px-2 py-1 text-amber-800">⚠ {m}</li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>

      <p className="mt-3 text-xs text-gray-500">
        *Rough estimate assuming $15,000 per quarter (resident tuition/fees/housing/food) +
        $400/summer unit; study-abroad terms vary by program. Unofficial — verify in DARS and with
        your Samueli adviser.
      </p>
    </section>
  );
}

function signed(n: number): string {
  return n === 0 ? "0" : n > 0 ? `+${n}` : String(n);
}
function signedMoney(n: number): string {
  return n === 0 ? "$0" : n > 0 ? `+${money(n)}` : `−${money(-n)}`;
}
