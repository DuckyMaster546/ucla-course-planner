"use client";

import { useEffect, useMemo, useState } from "react";
import {
  GRADE_POINTS,
  gpaPlanNotes,
  letterForAverage,
  projectGpa,
  termLabel,
  type Plan,
  type Scenario,
} from "@ucla-course-planner/core";

const GPA_STORAGE_KEY = "ucla-course-planner-gpa-v1";

const GRADE_OPTIONS: { label: string; value: number }[] = [
  { label: "A (4.0)", value: 4.0 },
  { label: "A- (3.7)", value: 3.7 },
  { label: "B+ (3.3)", value: 3.3 },
  { label: "B (3.0)", value: 3.0 },
  { label: "B- (2.7)", value: 2.7 },
  { label: "C+ (2.3)", value: 2.3 },
  { label: "C (2.0)", value: 2.0 },
];

const TARGET_PRESETS: { label: string; value: number }[] = [
  { label: "3.0", value: 3.0 },
  { label: "3.5", value: 3.5 },
  { label: "3.7", value: 3.7 },
  { label: "3.85", value: 3.85 },
];

export default function GpaPlannerPanel({
  plan,
  scenario,
  onClose,
}: {
  plan: Plan;
  scenario: Scenario;
  onClose: () => void;
}) {
  // Infer completed UCLA/UCEAP graded units from the active scenario.
  const inferredCompletedUnits = useMemo(() => {
    let u = 0;
    for (const term of scenario.terms) {
      for (const e of term.entries) {
        if (
          e.status === "completed" &&
          (e.creditType === "ucla" || e.creditType === "abroad")
        ) {
          u += e.units;
        }
      }
    }
    return u;
  }, [scenario.terms]);

  // Planned upcoming UCLA/UCEAP graded quarters
  const upcomingTerms = useMemo(() => {
    const out: { id: string; label: string; units: number }[] = [];
    for (const term of scenario.terms) {
      if (term.note === "prior-credit") continue;
      const units = term.entries
        .filter(
          (e) =>
            e.status !== "completed" &&
            (e.creditType === "ucla" || e.creditType === "abroad"),
        )
        .reduce((sum, e) => sum + e.units, 0);
      if (units > 0) {
        out.push({ id: term.id, label: termLabel(term), units });
      }
    }
    return out;
  }, [scenario.terms]);

  const plannedUnits = useMemo(
    () => upcomingTerms.reduce((s, t) => s + t.units, 0),
    [upcomingTerms],
  );

  const [currentGpa, setCurrentGpa] = useState<number>(3.5);
  const [currentUnits, setCurrentUnits] = useState<number>(inferredCompletedUnits);
  const [unitsTouched, setUnitsTouched] = useState(false);
  const [targetGpa, setTargetGpa] = useState<number>(3.7);
  const [assumedAvg, setAssumedAvg] = useState<number>(3.7);
  const [perTermGrades, setPerTermGrades] = useState<Record<string, number>>({});

  // Load saved GPA preferences from localStorage (100% client-side)
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(GPA_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        currentGpa?: number;
        currentUnits?: number;
        targetGpa?: number;
        assumedAvg?: number;
      };
      if (typeof saved.currentGpa === "number") setCurrentGpa(saved.currentGpa);
      if (typeof saved.currentUnits === "number") {
        setCurrentUnits(saved.currentUnits);
        setUnitsTouched(true);
      }
      if (typeof saved.targetGpa === "number") setTargetGpa(saved.targetGpa);
      if (typeof saved.assumedAvg === "number") setAssumedAvg(saved.assumedAvg);
    } catch {
      /* ignore storage errors */
    }
  }, []);

  // Keep inferred units synced until the user manually edits them
  useEffect(() => {
    if (!unitsTouched) setCurrentUnits(inferredCompletedUnits);
  }, [inferredCompletedUnits, unitsTouched]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        GPA_STORAGE_KEY,
        JSON.stringify({ currentGpa, currentUnits, targetGpa, assumedAvg }),
      );
    } catch {
      /* ignore */
    }
  }, [currentGpa, currentUnits, targetGpa, assumedAvg]);

  const safeCurrentGpa = Math.min(4, Math.max(0, Number.isFinite(currentGpa) ? currentGpa : 0));
  const safeCurrentUnits = Math.max(0, Number.isFinite(currentUnits) ? currentUnits : 0);
  const safeTargetGpa = Math.min(4, Math.max(0, Number.isFinite(targetGpa) ? targetGpa : 0));

  // Weighted average across upcoming quarters (respecting per-quarter overrides)
  const effectiveAssumedAvg = useMemo(() => {
    if (plannedUnits === 0) return assumedAvg;
    let pts = 0;
    for (const t of upcomingTerms) {
      const g = perTermGrades[t.id] ?? assumedAvg;
      pts += g * t.units;
    }
    return pts / plannedUnits;
  }, [upcomingTerms, perTermGrades, assumedAvg, plannedUnits]);

  const projection = useMemo(
    () =>
      projectGpa({
        currentGpa: safeCurrentGpa,
        currentUnits: safeCurrentUnits,
        plannedUnits,
        targetGpa: safeTargetGpa,
        assumedAverage: effectiveAssumedAvg,
      }),
    [safeCurrentGpa, safeCurrentUnits, plannedUnits, safeTargetGpa, effectiveAssumedAvg],
  );

  // Per-quarter cumulative GPA trajectory incorporating individual quarter overrides
  const trajectory = useMemo(() => {
    let pts = safeCurrentGpa * safeCurrentUnits;
    let units = safeCurrentUnits;
    return upcomingTerms.map((t) => {
      const termGpa = perTermGrades[t.id] ?? assumedAvg;
      pts += termGpa * t.units;
      units += t.units;
      return {
        ...t,
        termGpa,
        cumulativeGpa: units > 0 ? pts / units : safeCurrentGpa,
      };
    });
  }, [upcomingTerms, perTermGrades, assumedAvg, safeCurrentGpa, safeCurrentUnits]);

  const planNotes = useMemo(() => gpaPlanNotes(plan, scenario), [plan, scenario]);

  // Feasibility badge
  const feasibility = useMemo(() => {
    if (projection.targetUnreachable) {
      return {
        label: "Mathematically capped (> 4.0)",
        style: "bg-red-100 text-red-800 border-red-200",
      };
    }
    if (projection.requiredAverage === null) {
      return {
        label: safeCurrentGpa >= safeTargetGpa ? "Target met" : "No planned graded units",
        style: "bg-gray-100 text-gray-700 border-gray-200",
      };
    }
    if (projection.requiredAverage <= 0) {
      return {
        label: "Already secured",
        style: "bg-green-100 text-green-800 border-green-200",
      };
    }
    if (projection.requiredAverage <= 3.3) {
      return {
        label: "Achievable",
        style: "bg-green-100 text-green-800 border-green-200",
      };
    }
    if (projection.requiredAverage <= 3.7) {
      return {
        label: "Solid effort",
        style: "bg-blue-100 text-blue-800 border-blue-200",
      };
    }
    return {
      label: "Stretch (mostly A-/A)",
      style: "bg-amber-100 text-amber-800 border-amber-200",
    };
  }, [projection, safeCurrentGpa, safeTargetGpa]);

  const hasOverrides = Object.keys(perTermGrades).length > 0;

  return (
    <section
      aria-label="GPA Planner"
      className="no-print mb-4 rounded-2xl border border-blue-100 bg-white p-4 shadow-sm"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-[#003b5c]">
            📊 GPA Planner — {scenario.name}
          </h2>
          <p className="text-xs text-gray-500">
            Standard UC 4.0 scale ({Object.keys(GRADE_POINTS).length} letter grades) · stays in your
            browser · verify official honors cutoffs in DARS &amp; Samueli OASA
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close GPA planner"
          className="rounded-lg bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-200"
        >
          Hide
        </button>
      </div>

      {/* Inputs + Summary cards */}
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        {/* Left: Controls */}
        <div className="space-y-3 rounded-xl bg-gray-50 p-3.5 text-sm">
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block text-xs font-medium text-gray-700">
              Current UCLA GPA
              <input
                type="number"
                step="0.01"
                min={0}
                max={4}
                value={currentGpa}
                onChange={(e) => setCurrentGpa(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm"
              />
            </label>
            <label className="block text-xs font-medium text-gray-700">
              Completed graded units
              <input
                type="number"
                step="1"
                min={0}
                max={300}
                value={currentUnits}
                onChange={(e) => {
                  setUnitsTouched(true);
                  setCurrentUnits(Number(e.target.value));
                }}
                className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm"
              />
            </label>
          </div>
          {unitsTouched && inferredCompletedUnits !== currentUnits && (
            <button
              type="button"
              onClick={() => {
                setUnitsTouched(false);
                setCurrentUnits(inferredCompletedUnits);
              }}
              className="text-xs font-medium text-[#2774ae] underline"
            >
              Use inferred completed UCLA units ({inferredCompletedUnits}u)
            </button>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-700">
              Target graduation GPA
              <input
                type="number"
                step="0.05"
                min={0}
                max={4}
                value={targetGpa}
                onChange={(e) => setTargetGpa(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm"
              />
            </label>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {TARGET_PRESETS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => setTargetGpa(p.value)}
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    Math.abs(targetGpa - p.value) < 0.005
                      ? "bg-[#2774ae] text-white"
                      : "bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-gray-100"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-medium text-gray-700">
              <span>What-if default grade</span>
              <span className="font-bold text-[#003b5c]">
                {assumedAvg.toFixed(2)} ({letterForAverage(assumedAvg)})
              </span>
            </div>
            <input
              type="range"
              min={2.0}
              max={4.0}
              step={0.05}
              value={assumedAvg}
              onChange={(e) => setAssumedAvg(Number(e.target.value))}
              aria-label="Assumed future average GPA"
              className="mt-1 w-full accent-[#2774ae]"
            />
            <div className="flex justify-between text-[11px] text-gray-400">
              <span>C (2.0)</span>
              <span>B (3.0)</span>
              <span>A- (3.7)</span>
              <span>A (4.0)</span>
            </div>
          </div>
        </div>

        {/* Right: KPI cards + Per-quarter simulator */}
        <div className="space-y-3">
          <div className="grid gap-2.5 sm:grid-cols-3">
            <div className="rounded-xl border border-gray-200 p-3">
              <div className="text-xs text-gray-500">Required avg ({plannedUnits}u left)</div>
              <div className="mt-1 text-xl font-extrabold text-[#003b5c]">
                {projection.requiredAverage !== null
                  ? projection.requiredAverage.toFixed(2)
                  : "—"}
                {projection.requiredAverage !== null && (
                  <span className="ml-1.5 text-sm font-semibold text-gray-600">
                    ({letterForAverage(projection.requiredAverage)})
                  </span>
                )}
              </div>
              <span
                className={`mt-1.5 inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${feasibility.style}`}
              >
                {feasibility.label}
              </span>
            </div>

            <div className="rounded-xl border border-gray-200 p-3">
              <div className="text-xs text-gray-500">Projected graduation GPA</div>
              <div className="mt-1 text-xl font-extrabold text-[#2774ae]">
                {projection.projectedGpa !== null ? projection.projectedGpa.toFixed(2) : "—"}
              </div>
              <div className="mt-1 text-xs text-gray-500">
                at {effectiveAssumedAvg.toFixed(2)} avg over {plannedUnits} planned units
              </div>
            </div>

            <div className="rounded-xl border border-gray-200 p-3">
              <div className="text-xs text-gray-500">Total graded units at grad</div>
              <div className="mt-1 text-xl font-extrabold text-gray-800">
                {safeCurrentUnits + plannedUnits}u
              </div>
              <div className="mt-1 text-xs text-gray-500">
                {safeCurrentUnits}u done + {plannedUnits}u planned
              </div>
            </div>
          </div>

          {/* Per-quarter what-if simulator */}
          {trajectory.length > 0 && (
            <div className="rounded-xl border border-gray-200 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-gray-600">
                  Per-quarter grade what-if
                </h3>
                {hasOverrides && (
                  <button
                    type="button"
                    onClick={() => setPerTermGrades({})}
                    className="text-xs font-medium text-[#2774ae] underline"
                  >
                    Reset quarter overrides
                  </button>
                )}
              </div>
              <div className="grid max-h-48 gap-2 overflow-y-auto sm:grid-cols-2 xl:grid-cols-3">
                {trajectory.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 px-2.5 py-1.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-gray-800">{t.label}</div>
                      <div className="text-[11px] text-gray-500">
                        {t.units}u · cum{" "}
                        <strong className="text-[#003b5c]">
                          {t.cumulativeGpa.toFixed(2)}
                        </strong>
                      </div>
                    </div>
                    <select
                      aria-label={`Expected grade for ${t.label}`}
                      value={perTermGrades[t.id] ?? ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPerTermGrades((prev) => {
                          const next = { ...prev };
                          if (!val) delete next[t.id];
                          else next[t.id] = Number(val);
                          return next;
                        });
                      }}
                      className="rounded border border-gray-300 bg-white px-1.5 py-1 text-xs"
                    >
                      <option value="">Default ({assumedAvg.toFixed(2)})</option>
                      {GRADE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Engine + plan-aware notes */}
          {(projection.notes.length > 0 || planNotes.length > 0) && (
            <ul className="space-y-1 text-xs text-gray-600">
              {projection.notes.map((n, i) => (
                <li key={`p-${i}`} className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-amber-900">
                  ⚠ {n}
                </li>
              ))}
              {planNotes.map((n, i) => (
                <li key={`n-${i}`} className="rounded-lg bg-blue-50/70 px-2.5 py-1.5 text-[#003b5c]">
                  ℹ {n}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
