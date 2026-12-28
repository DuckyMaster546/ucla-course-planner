"use client";

import { useEffect, useMemo, useState } from "react";
import {
  placeholderEntry,
  termLabel,
  type AbroadTermInfo,
  type Major,
  type PlanEntry,
  type Scenario,
} from "@ucla-course-planner/core";
import { STUDY_ABROAD } from "@/lib/data";

type Region = "all" | "Europe" | "Asia" | "Oceania" | "North America";
type TermTypeFilter = "all" | "fall-semester" | "spring-semester" | "summer" | "year";

const COUNTRY_REGION: Record<string, Exclude<Region, "all">> = {
  Sweden: "Europe",
  "United Kingdom - Scotland": "Europe",
  Spain: "Europe",
  "Korea, South": "Asia",
  Singapore: "Asia",
  "Hong Kong": "Asia",
  Taiwan: "Asia",
  Japan: "Asia",
  "New Zealand": "Oceania",
  Canada: "North America",
};

function regionForCountry(country: string): Exclude<Region, "all"> {
  return COUNTRY_REGION[country] ?? "Europe";
}

function majorKeywords(major: Major): string[] {
  const id = major.id.toLowerCase();
  if (id.includes("computer-science")) return ["computer science", "computing", "data science", "ai"];
  if (id.includes("computer-engineering")) return ["computer", "electrical", "computing"];
  if (id.includes("electrical")) return ["electrical", "telematics"];
  if (id.includes("mechanical")) return ["mechanical", "energy"];
  if (id.includes("aerospace")) return ["aerospace", "mechanical"];
  if (id.includes("bioengineering")) return ["bio"];
  if (id.includes("chemical")) return ["chemical", "chemistry"];
  if (id.includes("civil")) return ["civil", "environmental"];
  if (id.includes("materials")) return ["materials"];
  return ["engineering"];
}

function matchesMajor(fields: string[], major: Major): boolean {
  const joined = fields.join(" ").toLowerCase();
  const keys = majorKeywords(major);
  if (keys.some((k) => joined.includes(k))) return true;
  // Generic "Engineering" (not restricted to a parenthetical subset) covers all Samueli majors.
  return fields.some((f) => f.trim().toLowerCase() === "engineering");
}

function mapProgramType(termTypeId: string): AbroadTermInfo["programType"] {
  if (termTypeId === "summer") return "uceap-summer";
  if (termTypeId === "quarter") return "uceap-quarter";
  return "uceap-semester";
}

function buildAbroadSlots(termTypeId: string, hostInstitution: string): PlanEntry[] {
  const makeSlot = (
    label: string,
    slotType: NonNullable<PlanEntry["abroadSlotType"]>,
    groupId: string | null,
    units: number,
  ): PlanEntry => {
    const entry = placeholderEntry(label, groupId, units);
    entry.creditType = "abroad";
    entry.abroadSlotType = slotType;
    entry.abroadApproval = "needs-pre-approval";
    entry.hostCourseTitle = `${hostInstitution} (TBD)`;
    return entry;
  };

  if (termTypeId === "summer") {
    return [
      makeSlot("Abroad: major / research", "major", null, 5),
      makeSlot("Abroad: major / elective", "free-elective", null, 4),
    ];
  }

  // Standard UCEAP full-time semester (~24 quarter units across 4 slots)
  return [
    makeSlot("Abroad: major course 1", "major", null, 6),
    makeSlot("Abroad: major course 2", "major", null, 6),
    makeSlot("Abroad: technical breadth", "technical-breadth", "technical-breadth", 6),
    makeSlot("Abroad: GE course", "ge", "general-education", 6),
  ];
}

export default function StudyAbroadPicker({
  scenario,
  major,
  onApplyProgram,
  onClose,
}: {
  scenario: Scenario;
  major: Major;
  onApplyProgram: (args: {
    termId: string;
    abroad: AbroadTermInfo;
    slots: PlanEntry[];
    programName: string;
  }) => void;
  onClose: () => void;
}) {
  const selectableTerms = useMemo(
    () => scenario.terms.filter((t) => t.note !== "prior-credit"),
    [scenario.terms],
  );

  // Default to Junior Fall (3rd Fall quarter) if present, else first Fall quarter, else first term.
  const defaultTermId = useMemo(() => {
    const falls = selectableTerms.filter((t) => t.season === "Fall");
    return (falls[2] ?? falls[1] ?? falls[0] ?? selectableTerms[0])?.id ?? "";
  }, [selectableTerms]);

  const [targetTermId, setTargetTermId] = useState(defaultTermId);
  const [search, setSearch] = useState("");
  const [region, setRegion] = useState<Region>("all");
  const [termTypeFilter, setTermTypeFilter] = useState<TermTypeFilter>("all");
  const [onlyMajorMatch, setOnlyMajorMatch] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const termTypeMap = useMemo(
    () => new Map(STUDY_ABROAD.termTypes.map((tt) => [tt.id, tt])),
    [],
  );

  const selectedTerm = useMemo(
    () => selectableTerms.find((t) => t.id === targetTermId) ?? selectableTerms[0],
    [selectableTerms, targetTermId],
  );

  const filteredPrograms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return STUDY_ABROAD.programs.filter((p) => {
      if (region !== "all" && regionForCountry(p.country) !== region) return false;
      if (termTypeFilter !== "all" && !p.termTypes.includes(termTypeFilter)) return false;
      if (onlyMajorMatch && !matchesMajor(p.fields, major)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.hostInstitution.toLowerCase().includes(q) ||
        p.country.toLowerCase().includes(q) ||
        p.fields.some((f) => f.toLowerCase().includes(q)) ||
        (p.notes ?? "").toLowerCase().includes(q)
      );
    });
  }, [search, region, termTypeFilter, onlyMajorMatch, major]);

  const costBand = STUDY_ABROAD.costEstimates.uceapSemesterRange;
  const estSemesterMid = costBand ? Math.round((costBand[0] + costBand[1]) / 2) : null;

  const pickBestTermType = (programTermTypes: string[]): string => {
    if (termTypeFilter !== "all" && programTermTypes.includes(termTypeFilter)) {
      return termTypeFilter;
    }
    if (selectedTerm?.season === "Summer" && programTermTypes.includes("summer")) {
      return "summer";
    }
    if (selectedTerm?.season === "Fall" && programTermTypes.includes("fall-semester")) {
      return "fall-semester";
    }
    if (
      (selectedTerm?.season === "Winter" || selectedTerm?.season === "Spring") &&
      programTermTypes.includes("spring-semester")
    ) {
      return "spring-semester";
    }
    return programTermTypes[0] ?? "fall-semester";
  };

  const handleAdd = (program: (typeof STUDY_ABROAD.programs)[number]) => {
    if (!selectedTerm) return;
    const chosenType = pickBestTermType(program.termTypes);
    const meta = termTypeMap.get(chosenType);
    const estimatedUnits = meta?.typicalQuarterUnits ?? 24;
    const estimatedCost = chosenType === "summer" ? null : estSemesterMid;

    const abroad: AbroadTermInfo = {
      programType: mapProgramType(chosenType),
      hostInstitution: program.hostInstitution,
      country: program.country,
      language: program.language,
      estimatedUnits,
      estimatedCost,
      checklistDone: [],
    };

    const slots = buildAbroadSlots(chosenType, program.hostInstitution);
    onApplyProgram({
      termId: selectedTerm.id,
      abroad,
      slots,
      programName: program.name,
    });
    onClose();
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="study-abroad-picker-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 bg-[#003b5c] px-5 py-4 text-white">
          <div>
            <h2 id="study-abroad-picker-title" className="text-lg font-extrabold">
              ✈ 1-Click Study Abroad Picker (UCEAP)
            </h2>
            <p className="mt-0.5 text-xs text-blue-100">
              {STUDY_ABROAD.programs.length} engineering-friendly UCEAP programs · verified{" "}
              {STUDY_ABROAD.lastVerified} · drops a pre-filled abroad term + course slots onto your board
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close study abroad picker"
            className="rounded-lg bg-white/15 px-2.5 py-1 text-sm font-medium hover:bg-white/25"
          >
            ✕
          </button>
        </div>

        {/* Target quarter + filters */}
        <div className="space-y-3 border-b border-gray-200 bg-gray-50 px-5 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs font-semibold text-gray-700">
              Place on quarter
              <select
                value={targetTermId}
                onChange={(e) => setTargetTermId(e.target.value)}
                className="ml-2 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm font-normal"
              >
                {selectableTerms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {termLabel(t)}
                    {t.abroad ? ` (currently: ${t.abroad.hostInstitution || "Abroad"})` : ""}
                  </option>
                ))}
              </select>
            </label>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search university, country, or field…"
              aria-label="Search study abroad programs"
              className="min-w-[200px] flex-1 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm"
            />
            <label className="flex items-center gap-1.5 text-xs font-medium text-gray-700">
              <input
                type="checkbox"
                checked={onlyMajorMatch}
                onChange={(e) => setOnlyMajorMatch(e.target.checked)}
              />
              Matches {major.name}
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-gray-500">Region:</span>
            {(["all", "Europe", "Asia", "Oceania", "North America"] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRegion(r)}
                className={`rounded-full px-2.5 py-1 font-medium ${
                  region === r
                    ? "bg-[#2774ae] text-white"
                    : "bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-gray-100"
                }`}
              >
                {r === "all" ? "All regions" : r}
              </button>
            ))}
            <span className="ml-2 font-semibold text-gray-500">Term:</span>
            {(
              [
                ["all", "Any term"],
                ["fall-semester", "Fall semester"],
                ["spring-semester", "Spring semester"],
                ["summer", "Summer"],
                ["year", "Year"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTermTypeFilter(id)}
                className={`rounded-full px-2.5 py-1 font-medium ${
                  termTypeFilter === id
                    ? "bg-[#003b5c] text-white"
                    : "bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-gray-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {costBand && (
            <p className="text-xs text-gray-600">
              <strong>Cost reference ({STUDY_ABROAD.costEstimates.sourceDate}):</strong> Typical UCEAP
              semester package est.{" "}
              <strong>
                ${costBand[0].toLocaleString()}–${costBand[1].toLocaleString()}
              </strong>{" "}
              (vs. UCLA quarter COA ~${STUDY_ABROAD.costEstimates.uclaQuarterResident?.toLocaleString()}{" "}
              resident / ~${STUDY_ABROAD.costEstimates.uclaQuarterNonresident?.toLocaleString()}{" "}
              nonresident). Estimates only — verify on each program&apos;s Cost tab.
            </p>
          )}
        </div>

        {/* Program list */}
        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {filteredPrograms.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-300 p-8 text-center text-sm text-gray-500">
              No programs match those filters. Try clearing your search or switching region/term.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {filteredPrograms.map((p) => {
                const isMatch = matchesMajor(p.fields, major);
                const chosenType = pickBestTermType(p.termTypes);
                const chosenMeta = termTypeMap.get(chosenType);
                return (
                  <article
                    key={p.id}
                    className="flex flex-col justify-between rounded-xl border border-gray-200 bg-white p-4 shadow-sm"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-bold text-[#003b5c]">{p.name}</h3>
                          <p className="text-xs text-gray-600">
                            {p.country} · {p.language}
                          </p>
                        </div>
                        {isMatch && (
                          <span className="shrink-0 rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-semibold text-green-800">
                            Fits {major.name.split(" ")[0]}
                          </span>
                        )}
                      </div>

                      {/* Term types + unit conversion */}
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {p.termTypes.map((ttId) => {
                          const meta = termTypeMap.get(ttId);
                          return (
                            <span
                              key={ttId}
                              className="rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-900"
                            >
                              {meta?.name ?? ttId}
                              {meta ? ` · ~${meta.typicalQuarterUnits}q units` : ""}
                            </span>
                          );
                        })}
                      </div>

                      <p className="mt-2 text-xs text-gray-700">
                        <strong className="text-gray-800">Fields:</strong> {p.fields.join(", ")}
                      </p>

                      {p.notes && (
                        <p className="mt-1.5 rounded-lg bg-amber-50/70 px-2.5 py-1.5 text-xs text-amber-950">
                          {p.notes}
                        </p>
                      )}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3">
                      <a
                        href={p.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-medium text-[#2774ae] underline hover:text-[#003b5c]"
                      >
                        Official UCEAP page ↗
                      </a>
                      <button
                        type="button"
                        disabled={!selectedTerm}
                        onClick={() => handleAdd(p)}
                        className="rounded-lg bg-[#2774ae] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#003b5c] disabled:opacity-50"
                      >
                        + Add to {selectedTerm ? termLabel(selectedTerm) : "plan"} (
                        {chosenMeta ? `~${chosenMeta.typicalQuarterUnits}u` : "abroad"})
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Rules reference */}
          <details className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-700">
            <summary className="cursor-pointer font-semibold text-[#003b5c]">
              Samueli Study Abroad rules &amp; pre-approval notes ({STUDY_ABROAD.rules.length})
            </summary>
            <ul className="mt-2 space-y-1.5">
              {STUDY_ABROAD.rules.slice(0, 8).map((r) => (
                <li key={r.id}>
                  <strong>{r.title}:</strong> {r.detail}
                </li>
              ))}
            </ul>
          </details>
        </div>

        {/* Footer disclaimer */}
        <div className="border-t border-gray-200 bg-gray-50 px-5 py-2.5 text-[11px] text-gray-500">
          Unofficial tool — verify program eligibility, course pre-approvals, and residency rules
          with UCLA Samueli OASA and UCEAP before applying.
        </div>
      </div>
    </div>
  );
}
