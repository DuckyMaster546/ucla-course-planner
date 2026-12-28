"use client";

import { useEffect, useMemo, useState } from "react";
import {
  entryForCourse,
  placeholderEntry,
  termLabel,
  termUnits,
  type Course,
  type Major,
  type PlanEntry,
  type PrereqExpr,
  type Scenario,
} from "@ucla-course-planner/core";
import { GE_DATA, MAJORS, MINORS_DATA, TECHNICAL_BREADTH } from "@/lib/data";
import BruinwalkLink from "./BruinwalkLink";

export type PresetTab = "technical-breadth" | "ge" | "minors" | "electives";

function formatPrereqs(expr: PrereqExpr | null | undefined): string {
  if (!expr) return "None listed";
  if (typeof expr === "string") return expr;
  if ("all" in expr) return expr.all.map((e) => formatPrereqs(e)).join(" AND ");
  if ("any" in expr) return `(${expr.any.map((e) => formatPrereqs(e)).join(" OR ")})`;
  return "None listed";
}

function offeredLabel(course: Course | undefined): string | null {
  if (!course?.offered || course.offered.length === 0) return null;
  const seasons = course.offered.join("/");
  if (course.offeredSource === "tentative-schedule") {
    return `${seasons} (tentative ${course.offeredYear ?? ""})`.trim();
  }
  if (course.offeredSource === "historical-pattern") {
    return `${seasons} (historical ${course.offeredYear ?? ""})`.trim();
  }
  return seasons;
}

/** Build a lookup across all 10 Samueli majors so TB & Minor courses show real catalog metadata when available. */
function buildCatalogLookup(activeMajor: Major): Map<string, Course> {
  const map = new Map<string, Course>();
  for (const m of MAJORS) {
    for (const c of m.courses) {
      if (!map.has(c.id)) map.set(c.id, c);
    }
  }
  // Prefer the active major's version if there is any overlap.
  for (const c of activeMajor.courses) {
    map.set(c.id, c);
  }
  return map;
}

export default function PresetBrowserModal({
  initialTab = "technical-breadth",
  major,
  scenario,
  defaultTargetTermId,
  onAddEntry,
  onAddMinorPreset,
  onClose,
}: {
  initialTab?: PresetTab;
  major: Major;
  scenario: Scenario;
  defaultTargetTermId: string | null;
  onAddEntry: (entry: PlanEntry, targetTermId: string | null) => void;
  onAddMinorPreset: (
    minorName: string,
    courses: { id: string; units: number }[],
  ) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<PresetTab>(initialTab);
  const [targetTermId, setTargetTermId] = useState<string>(defaultTargetTermId ?? "");
  const [search, setSearch] = useState("");
  const [selectedTbAreaId, setSelectedTbAreaId] = useState(
    TECHNICAL_BREADTH.areas[0]?.id ?? "",
  );
  const [selectedMinorId, setSelectedMinorId] = useState(
    MINORS_DATA.minors[0]?.id ?? "",
  );
  const [hideInPlan, setHideInPlan] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const catalog = useMemo(() => buildCatalogLookup(major), [major]);

  const plannedCourseIds = useMemo(() => {
    const set = new Set<string>();
    for (const t of scenario.terms) {
      for (const e of t.entries) {
        if (e.courseId) set.add(e.courseId);
      }
    }
    return set;
  }, [scenario.terms]);

  const resolvedTargetId = targetTermId || null;

  const makeCourseEntry = (courseId: string, groupId: string | null, unitsFallback = 4): PlanEntry => {
    const fromMajor = major.courses.find((c) => c.id === courseId);
    if (fromMajor) return entryForCourse(major, courseId, groupId);
    const fromCatalog = catalog.get(courseId);
    const entry = entryForCourse(major, courseId, groupId);
    entry.units = fromCatalog?.units ?? unitsFallback;
    return entry;
  };

  // --- Technical Breadth data
  const selectedTbArea = useMemo(
    () =>
      TECHNICAL_BREADTH.areas.find((a) => a.id === selectedTbAreaId) ??
      TECHNICAL_BREADTH.areas[0],
    [selectedTbAreaId],
  );

  // --- Minor data
  const selectedMinor = useMemo(
    () =>
      MINORS_DATA.minors.find((m) => m.id === selectedMinorId) ??
      MINORS_DATA.minors[0],
    [selectedMinorId],
  );

  const minorCourseLookup = useMemo(() => {
    const m = new Map<string, { id: string; title: string; units: number; unverified?: boolean }>();
    for (const c of selectedMinor?.courses ?? []) m.set(c.id, c);
    return m;
  }, [selectedMinor]);

  const handleAddMinorBundle = () => {
    if (!selectedMinor) return;
    const picked: { id: string; units: number }[] = [];
    const seen = new Set<string>(plannedCourseIds);

    for (const g of selectedMinor.requirementGroups) {
      if (g.alternativeSet) continue;
      if (g.kind === "required") {
        for (const id of g.courseIds) {
          if (seen.has(id)) continue;
          seen.add(id);
          const units = minorCourseLookup.get(id)?.units ?? catalog.get(id)?.units ?? 4;
          picked.push({ id, units });
        }
      } else if (g.chooseCount && g.courseIds.length > 0) {
        // Count how many from this group are already in the plan; fill remaining with first available real options.
        const already = g.courseIds.filter((id) => plannedCourseIds.has(id)).length;
        let need = Math.max(0, g.chooseCount - already);
        for (const id of g.courseIds) {
          if (need <= 0) break;
          if (seen.has(id)) continue;
          seen.add(id);
          const units = minorCourseLookup.get(id)?.units ?? catalog.get(id)?.units ?? 4;
          picked.push({ id, units });
          need -= 1;
        }
      }
    }
    onAddMinorPreset(selectedMinor.name, picked);
  };

  // --- Major electives data
  const electiveGroups = useMemo(
    () =>
      major.requirementGroups.filter(
        (g) => g.kind === "choose" && g.courseIds.length > 0,
      ),
    [major.requirementGroups],
  );

  const requiredCourseSet = useMemo(() => {
    const set = new Set<string>();
    for (const g of major.requirementGroups) {
      if (g.kind === "required" && !g.alternativeSet) {
        for (const id of g.courseIds) set.add(id);
      }
    }
    return set;
  }, [major.requirementGroups]);

  const ungroupedElectiveCourses = useMemo(() => {
    const inChooseGroup = new Set(electiveGroups.flatMap((g) => g.courseIds));
    return major.courses.filter(
      (c) => !requiredCourseSet.has(c.id) && !inChooseGroup.has(c.id),
    );
  }, [major.courses, requiredCourseSet, electiveGroups]);

  const ethicsGroupInMajor = useMemo(
    () => major.requirementGroups.find((g) => g.id === "ethics"),
    [major.requirementGroups],
  );

  const q = search.trim().toLowerCase();

  const renderCourseRow = (args: {
    id: string;
    title?: string;
    units?: number;
    courseMeta?: Course;
    groupId: string | null;
    unverified?: boolean;
  }) => {
    const inPlan = plannedCourseIds.has(args.id);
    if (hideInPlan && inPlan) return null;
    const title = args.title ?? args.courseMeta?.title;
    const units = args.units ?? args.courseMeta?.units ?? 4;
    if (
      q &&
      !args.id.toLowerCase().includes(q) &&
      !(title ?? "").toLowerCase().includes(q)
    ) {
      return null;
    }
    const offered = offeredLabel(args.courseMeta);
    const prereqStr = args.courseMeta?.prerequisites
      ? formatPrereqs(args.courseMeta.prerequisites)
      : null;

    return (
      <li
        key={args.id}
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <strong className="text-[#003b5c]">{args.id}</strong>
            <span className="text-xs text-gray-500">· {units}u</span>
            <BruinwalkLink courseId={args.id} />
            {inPlan && (
              <span className="rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-medium text-green-800">
                In plan
              </span>
            )}
            {(args.unverified || args.courseMeta?.unverified) && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                Unverified
              </span>
            )}
          </div>
          {title && <p className="truncate text-xs text-gray-700">{title}</p>}
          <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-gray-500">
            {offered && <span>Offered: {offered}</span>}
            {prereqStr && <span>Prereqs: {prereqStr}</span>}
          </div>
        </div>
        <button
          type="button"
          onClick={() => onAddEntry(makeCourseEntry(args.id, args.groupId, units), resolvedTargetId)}
          className="shrink-0 rounded-lg bg-[#2774ae] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#003b5c]"
        >
          + Add
        </button>
      </li>
    );
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preset-browser-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-[#003b5c] px-5 py-4 text-white">
          <div>
            <h2 id="preset-browser-title" className="text-lg font-extrabold">
              📚 Browse UCLA Course Presets
            </h2>
            <p className="text-xs text-blue-100">
              1-click add verified Technical Breadth, GE, Minor, and {major.name} elective courses
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close course preset browser"
            className="rounded-lg bg-white/15 px-2.5 py-1 text-sm font-medium hover:bg-white/25"
          >
            ✕
          </button>
        </div>

        {/* Tabs + target quarter bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-gray-50 px-5 py-3">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Preset categories">
            {(
              [
                ["technical-breadth", `Tech Breadth (${TECHNICAL_BREADTH.areas.length})`],
                ["ge", "GE & School Reqs"],
                ["minors", `Minors (${MINORS_DATA.minors.length})`],
                ["electives", "Major Electives"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => {
                  setTab(id);
                  setSearch("");
                }}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                  tab === id
                    ? "bg-[#2774ae] text-white"
                    : "bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-gray-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-medium text-gray-700">
              Target quarter{" "}
              <select
                value={targetTermId}
                onChange={(e) => setTargetTermId(e.target.value)}
                className="ml-1 rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs"
              >
                <option value="">First quarter with room (&lt;17u)</option>
                {scenario.terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.note === "prior-credit"
                      ? "Prior credit"
                      : `${termLabel(t)} (${termUnits(t)}u)`}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* Search + hide-in-plan filter */}
        {tab !== "ge" && (
          <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 px-5 py-2.5">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter courses by code or title…"
              aria-label="Filter courses"
              className="min-w-[200px] flex-1 rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
            />
            <label className="flex items-center gap-1.5 text-xs text-gray-700">
              <input
                type="checkbox"
                checked={hideInPlan}
                onChange={(e) => setHideInPlan(e.target.checked)}
              />
              Hide already in plan
            </label>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {/* TAB 1: TECHNICAL BREADTH */}
          {tab === "technical-breadth" && selectedTbArea && (
            <div className="grid gap-4 md:grid-cols-[240px_1fr]">
              <div className="space-y-1">
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
                  All {TECHNICAL_BREADTH.areas.length} Samueli Areas
                </p>
                <div className="flex max-h-[52vh] flex-row gap-1 overflow-x-auto pb-1 md:flex-col md:overflow-y-auto md:pb-0">
                  {TECHNICAL_BREADTH.areas.map((area) => (
                    <button
                      key={area.id}
                      type="button"
                      onClick={() => setSelectedTbAreaId(area.id)}
                      className={`shrink-0 rounded-lg px-2.5 py-2 text-left text-xs font-medium ${
                        area.id === selectedTbArea.id
                          ? "bg-blue-50 font-semibold text-[#003b5c] ring-1 ring-[#2774ae]"
                          : "text-gray-700 hover:bg-gray-100"
                      }`}
                    >
                      <span>{area.name}</span>
                      <span className="ml-1.5 text-[11px] text-gray-400">
                        {area.courseIds.length > 0 ? `(${area.courseIds.length})` : "(range)"}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <div className="rounded-xl bg-blue-50/70 p-3 text-xs text-[#003b5c]">
                  <p className="font-bold">
                    {selectedTbArea.name} — {TECHNICAL_BREADTH.coursesRequired} courses /{" "}
                    {TECHNICAL_BREADTH.unitsRequired} units minimum
                  </p>
                  {selectedTbArea.notes && <p className="mt-1 text-gray-700">{selectedTbArea.notes}</p>}
                </div>

                {selectedTbArea.courseIds.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-gray-300 p-4 text-sm text-gray-700">
                    <p className="text-xs text-gray-600">
                      This area allows an upper-division course range (see rule above) rather than a
                      short fixed list. Add a labeled placeholder slot now and replace it once you
                      pick your specific course in the Schedule of Classes:
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        onAddEntry(
                          placeholderEntry(`Tech Breadth: ${selectedTbArea.name}`, "technical-breadth", 4),
                          resolvedTargetId,
                        )
                      }
                      className="mt-3 rounded-lg bg-[#2774ae] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#003b5c]"
                    >
                      + Add {selectedTbArea.name} slot (4u)
                    </button>
                  </div>
                ) : (
                  (() => {
                    const rows = selectedTbArea.courseIds
                      .map((id) =>
                        renderCourseRow({
                          id,
                          courseMeta: catalog.get(id),
                          groupId: "technical-breadth",
                        }),
                      )
                      .filter(Boolean);
                    if (rows.length === 0) {
                      return (
                        <p className="rounded-xl border border-dashed border-gray-200 p-4 text-center text-xs text-gray-500">
                          No courses in {selectedTbArea.name} match your filter.
                        </p>
                      );
                    }
                    return <ul className="space-y-2">{rows}</ul>;
                  })()
                )}
              </div>
            </div>
          )}

          {/* TAB 2: GE & SCHOOL REQS */}
          {tab === "ge" && (
            <div className="space-y-3">
              <div className="rounded-xl bg-blue-50/70 p-3 text-xs text-[#003b5c]">
                <p className="font-bold">
                  Samueli GE Pattern: 5 courses (24 units minimum) + Writing I, Engineering Writing,
                  and Engineering Ethics
                </p>
                <p className="mt-1 text-gray-700">
                  UCLA offers hundreds of rotating GE courses each quarter. Add the exact Samueli GE
                  slot below, or pick from the verified Engineering Ethics courses in {major.name}.
                  Official GE lookup:{" "}
                  {GE_DATA.sources.slice(0, 2).map((s, i) => (
                    <span key={s.url}>
                      {i > 0 && " · "}
                      <a
                        href={s.url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-[#2774ae] underline"
                      >
                        {s.label} ↗
                      </a>
                    </span>
                  ))}
                </p>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                {GE_DATA.requirementGroups.map((g) => {
                  const defaultUnits = g.chooseUnits && g.chooseCount
                    ? Math.round(g.chooseUnits / g.chooseCount)
                    : 4;
                  const targetGroupId =
                    g.id === "writing-i"
                      ? "writing-i"
                      : g.id === "engineering-writing"
                        ? "engineering-writing"
                        : g.id === "engineering-ethics"
                          ? "ethics"
                          : "general-education";
                  return (
                    <article
                      key={g.id}
                      className="flex flex-col justify-between rounded-xl border border-gray-200 bg-white p-3.5 shadow-sm"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-bold text-[#003b5c]">{g.name}</h3>
                          <span className="shrink-0 rounded-md bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-700">
                            {g.chooseCount ? `${g.chooseCount} course${g.chooseCount > 1 ? "s" : ""}` : ""}
                            {g.chooseUnits ? ` · ${g.chooseUnits}u` : ""}
                          </span>
                        </div>
                        {g.notes && (
                          <p className="mt-1.5 text-xs text-gray-600">{g.notes}</p>
                        )}
                      </div>
                      <div className="mt-3 flex justify-end border-t border-gray-100 pt-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            onAddEntry(
                              placeholderEntry(
                                g.placeholderLabel ?? g.name,
                                targetGroupId,
                                defaultUnits,
                              ),
                              resolvedTargetId,
                            )
                          }
                          className="rounded-lg bg-[#2774ae] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#003b5c]"
                        >
                          + Add {g.placeholderLabel ?? g.name} ({defaultUnits}u)
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Verified Engineering Ethics courses from the active major */}
              {ethicsGroupInMajor && ethicsGroupInMajor.courseIds.length > 0 && (
                <div className="mt-4 space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-gray-600">
                    Verified Engineering Ethics courses in {major.name}
                  </h3>
                  <ul className="space-y-2">
                    {ethicsGroupInMajor.courseIds.map((id) =>
                      renderCourseRow({
                        id,
                        courseMeta: catalog.get(id),
                        groupId: "ethics",
                      }),
                    )}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: MINORS */}
          {tab === "minors" && selectedMinor && (
            <div className="grid gap-4 md:grid-cols-[240px_1fr]">
              <div className="space-y-1">
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
                  {MINORS_DATA.minors.length} Verified UCLA Minors
                </p>
                <div className="flex flex-row gap-1 overflow-x-auto pb-1 md:flex-col md:pb-0">
                  {MINORS_DATA.minors.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedMinorId(m.id)}
                      className={`shrink-0 rounded-lg px-2.5 py-2 text-left text-xs font-medium ${
                        m.id === selectedMinor.id
                          ? "bg-blue-50 font-semibold text-[#003b5c] ring-1 ring-[#2774ae]"
                          : "text-gray-700 hover:bg-gray-100"
                      }`}
                    >
                      <div>{m.name}</div>
                      <div className="text-[11px] text-gray-400">
                        {m.totalUnits ? `${m.totalUnits}u` : m.department}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl bg-blue-50/70 p-3.5">
                  <div className="min-w-0 flex-1 text-xs text-[#003b5c]">
                    <h3 className="text-sm font-bold">{selectedMinor.name} Minor</h3>
                    <p className="mt-0.5 text-gray-700">
                      {selectedMinor.department}
                      {selectedMinor.totalUnits ? ` · ${selectedMinor.totalUnits} units` : ""}
                      {selectedMinor.rules
                        ? ` · ${selectedMinor.rules.uniqueUnits} unique units required`
                        : ""}
                    </p>
                    {selectedMinor.gates.length > 0 && (
                      <p className="mt-1 text-amber-900">
                        <strong>Entry gate:</strong> {selectedMinor.gates[0]}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleAddMinorBundle}
                    className="shrink-0 rounded-lg bg-[#003b5c] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2774ae]"
                  >
                    ✨ Add minor courses to open quarters
                  </button>
                </div>

                {selectedMinor.requirementGroups.map((g) => (
                  <div key={g.id} className="space-y-1.5">
                    <h4 className="text-xs font-bold text-gray-700">
                      {g.name}
                      {g.chooseCount ? ` (choose ${g.chooseCount})` : ""}
                    </h4>
                    {g.courseIds.length === 0 ? (
                      <p className="text-xs text-gray-500">
                        {g.notes ?? "Elective group — add a minor placeholder slot if needed."}
                      </p>
                    ) : (
                      <ul className="space-y-1.5">
                        {g.courseIds.map((id) => {
                          const mc = minorCourseLookup.get(id);
                          return renderCourseRow({
                            id,
                            title: mc?.title,
                            units: mc?.units,
                            courseMeta: catalog.get(id),
                            groupId: "minor",
                            unverified: mc?.unverified,
                          });
                        })}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 4: MAJOR ELECTIVES */}
          {tab === "electives" && (
            <div className="space-y-4">
              {electiveGroups.map((g) => {
                const rows = g.courseIds
                  .map((id) =>
                    renderCourseRow({
                      id,
                      courseMeta: catalog.get(id),
                      groupId: g.id,
                    }),
                  )
                  .filter(Boolean);
                if (rows.length === 0) return null;
                return (
                  <div key={g.id} className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-[#003b5c]">
                      {g.name}
                      {g.chooseCount ? ` · choose ${g.chooseCount}` : ""}
                      {g.chooseUnits ? ` · ${g.chooseUnits}u` : ""}
                    </h3>
                    <ul className="space-y-1.5">{rows}</ul>
                  </div>
                );
              })}

              {ungroupedElectiveCourses.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#003b5c]">
                    Additional {major.name} catalog courses
                  </h3>
                  <ul className="space-y-1.5">
                    {ungroupedElectiveCourses.map((c) =>
                      renderCourseRow({
                        id: c.id,
                        courseMeta: c,
                        groupId: null,
                      }),
                    )}
                  </ul>
                </div>
              )}

              {electiveGroups.length === 0 && ungroupedElectiveCourses.length === 0 && (
                <p className="text-sm text-gray-500">
                  No additional elective courses listed in {major.name}&apos;s catalog file.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-gray-200 bg-gray-50 px-5 py-2.5 text-[11px] text-gray-500">
          Unofficial student tool — course eligibility, prerequisites, and double-counting rules
          must be verified in DARS and with your Samueli adviser.
        </div>
      </div>
    </div>
  );
}
