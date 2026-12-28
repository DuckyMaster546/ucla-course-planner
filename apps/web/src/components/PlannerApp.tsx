"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  abroadWarnings,
  createPlan,
  duplicateScenario,
  earliestGraduation,
  entryForCourse,
  groupProgress,
  minorProgress,
  parseCourseList,
  placeholderEntry,
  scenarioStats,
  searchCourses,
  seedScenario,
  termLabel,
  termUnits,
  transferWarnings,
  uid,
  validateScenario,
  type AbroadTermInfo,
  type CreditType,
  type DetectedCourse,
  type EntryStatus,
  type Major,
  type Plan,
  type PlanEntry,
  type Scenario,
  type Term,
} from "@ucla-course-planner/core";
import { GE_DATA, MAJORS, MINORS_DATA, STUDY_ABROAD, TECHNICAL_BREADTH, TRANSFER_DATA, majorById } from "@/lib/data";
import { parseShareLink, planShareHash } from "@/lib/share";
import BruinwalkLink from "./BruinwalkLink";
import CompareView from "./CompareView";
import EnrollmentPanel from "./EnrollmentPanel";
import ConnectAiModal from "./ConnectAiModal";
import ImportPanel, { looksLikeTranscript, type PendingImportFile } from "./ImportPanel";
import GpaPlannerPanel from "./GpaPlannerPanel";
import OnboardingTour, { TOUR_SEEN_KEY } from "./OnboardingTour";
import PresetBrowserModal, { type PresetTab } from "./PresetBrowserModal";
import StudyAbroadPicker from "./StudyAbroadPicker";

const STORAGE_KEY = "ucla-course-planner-plan-v1";
const CURRENT_YEAR = 2026;

const STATUS_STYLES: Record<EntryStatus, string> = {
  completed: "border-green-300 bg-green-50",
  "in-progress": "border-amber-300 bg-amber-50",
  planned: "border-gray-200 bg-white",
};

function clonePlan(plan: Plan): Plan {
  return JSON.parse(JSON.stringify(plan)) as Plan;
}

export default function PlannerApp() {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [pendingImportFile, setPendingImportFile] = useState<PendingImportFile | null>(null);
  const [showCompare, setShowCompare] = useState(false);
  const [comparePair, setComparePair] = useState<[string, string] | null>(null);
  const [showEnrollment, setShowEnrollment] = useState(false);
  const [showTour, setShowTour] = useState(false);
  const [showConnectAi, setShowConnectAi] = useState(false);
  const [showAbroadPicker, setShowAbroadPicker] = useState(false);
  const [presetTab, setPresetTab] = useState<PresetTab | null>(null);
  const [showGpa, setShowGpa] = useState(false);
  const tourCheckedRef = useRef(false);
  const [search, setSearch] = useState("");
  const [targetTermId, setTargetTermId] = useState<string | null>(null);
  const [selected, setSelected] = useState<{ termId: string; uid: string } | null>(null);
  const [dragOverTerm, setDragOverTerm] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ---- load: URL hash > localStorage > onboarding
  useEffect(() => {
    const shared = parseShareLink(window.location.hash, window.location.search);
    if (shared.plan) {
      setPlan(shared.plan);
      if (shared.compare) {
        // Shareable comparison link: land on the side-by-side view.
        setComparePair(shared.compare);
        setShowCompare(true);
      }
      return;
    }
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        setPlan(JSON.parse(saved) as Plan);
        return;
      } catch {
        /* fall through */
      }
    }
    setPlan(createPlan(majorById("computer-science-and-engineering"), CURRENT_YEAR));
    setShowOnboarding(true);
  }, []);

  useEffect(() => {
    if (plan) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(plan));
  }, [plan]);

  // Auto-dismiss confirmation notices after 4.5s
  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(t);
  }, [notice]);

  // ---- first-visit quick-start tour (localStorage only)
  useEffect(() => {
    if (!plan || showOnboarding || tourCheckedRef.current) return;
    tourCheckedRef.current = true;
    try {
      if (window.localStorage.getItem(TOUR_SEEN_KEY) !== "1") setShowTour(true);
    } catch {
      /* storage unavailable: skip auto tour */
    }
  }, [plan, showOnboarding]);

  const closeTour = useCallback(() => {
    setShowTour(false);
    try {
      window.localStorage.setItem(TOUR_SEEN_KEY, "1");
    } catch {
      /* ignore */
    }
  }, []);

  const major: Major = useMemo(
    () => (plan ? majorById(plan.majorId) : MAJORS[0]),
    [plan],
  );
  const scenario: Scenario | null = useMemo(
    () =>
      plan
        ? (plan.scenarios.find((s) => s.id === plan.activeScenarioId) ?? plan.scenarios[0])
        : null,
    [plan],
  );

  const warnings = useMemo(() => {
    if (!scenario || !plan) return [];
    return [
      ...validateScenario(scenario, major),
      ...minorProgress(
        scenario,
        major,
        MINORS_DATA.minors.find((m) => m.name === plan.minorName)?.rules,
      ).warnings,
      ...transferWarnings(scenario, plan.unitsEarnedBefore ?? 0),
      ...abroadWarnings(scenario, major),
    ];
  }, [scenario, major, plan]);

  const progress = useMemo(
    () => (scenario ? groupProgress(scenario, major) : []),
    [scenario, major],
  );
  const stats = useMemo(() => (scenario ? scenarioStats(scenario) : null), [scenario]);
  const earliest = useMemo(
    () => (scenario ? earliestGraduation(scenario, major) : null),
    [scenario, major],
  );

  const update = useCallback((fn: (draft: Plan) => void) => {
    setPlan((prev) => {
      if (!prev) return prev;
      const draft = clonePlan(prev);
      fn(draft);
      return draft;
    });
  }, []);

  const activeScenario = (draft: Plan): Scenario =>
    draft.scenarios.find((s) => s.id === draft.activeScenarioId) ?? draft.scenarios[0];

  // ---- entry operations
  const moveEntry = (fromTermId: string, entryUid: string, toTermId: string) =>
    update((draft) => {
      const sc = activeScenario(draft);
      const from = sc.terms.find((t) => t.id === fromTermId);
      const to = sc.terms.find((t) => t.id === toTermId);
      if (!from || !to || from === to) return;
      const idx = from.entries.findIndex((e) => e.uid === entryUid);
      if (idx < 0) return;
      const [entry] = from.entries.splice(idx, 1);
      to.entries.push(entry);
    });

  const removeEntry = (termId: string, entryUid: string) =>
    update((draft) => {
      const term = activeScenario(draft).terms.find((t) => t.id === termId);
      if (term) term.entries = term.entries.filter((e) => e.uid !== entryUid);
    });

  const patchEntry = (termId: string, entryUid: string, patch: Partial<PlanEntry>) =>
    update((draft) => {
      const entry = activeScenario(draft)
        .terms.find((t) => t.id === termId)
        ?.entries.find((e) => e.uid === entryUid);
      if (entry) Object.assign(entry, patch);
    });

  const addToTerm = (entry: PlanEntry, overrideTermId?: string | null) => {
    if (!scenario) return;
    const chosenId = overrideTermId !== undefined ? overrideTermId : targetTermId;
    const dest =
      (chosenId ? scenario.terms.find((t) => t.id === chosenId) : null) ??
      scenario.terms.find((t) => t.season !== "Summer" && t.note !== "prior-credit" && termUnits(t) < 17) ??
      scenario.terms[0];
    if (!dest) return;
    update((draft) => {
      activeScenario(draft).terms.find((t) => t.id === dest.id)?.entries.push(entry);
    });
    const destLabel = dest.note === "prior-credit" ? "Prior credit" : termLabel(dest);
    setNotice(`Added ${entry.courseId ?? entry.placeholderLabel} to ${destLabel}.`);
  };

  const applyAbroadProgram = (args: {
    termId: string;
    abroad: AbroadTermInfo;
    slots: PlanEntry[];
    programName: string;
  }) => {
    if (!scenario) return;
    const target = scenario.terms.find((t) => t.id === args.termId);
    update((draft) => {
      const t = activeScenario(draft).terms.find((x) => x.id === args.termId);
      if (!t) return;
      t.abroad = args.abroad;
      t.entries.push(...args.slots);
    });
    setNotice(
      `Added ${args.programName} to ${target ? termLabel(target) : "your plan"} with ${args.slots.length} pre-filled abroad course slots.`,
    );
  };

  const addMinorPreset = (minorName: string, courses: { id: string; units: number }[]) => {
    if (!scenario) return;
    if (courses.length === 0) {
      update((draft) => {
        draft.minorName = minorName;
      });
      setNotice(`Selected ${minorName} minor — its required courses are already in your plan.`);
      return;
    }
    let placed = 0;
    let skipped = 0;
    update((draft) => {
      draft.minorName = minorName;
      const sc = activeScenario(draft);
      const m = majorById(draft.majorId);
      const eligible = sc.terms.filter((t) => t.season !== "Summer" && t.note !== "prior-credit");
      for (const c of courses) {
        // Prefer quarters <= 17u, fall back to any quarter staying <= 21u cap
        const dest =
          eligible.find((t) => termUnits(t) + c.units <= 17) ??
          eligible.find((t) => termUnits(t) + c.units <= 21);
        if (!dest) {
          skipped += 1;
          continue;
        }
        const entry = entryForCourse(m, c.id, "minor");
        entry.units = c.units;
        dest.entries.push(entry);
        placed += 1;
      }
    });
    setNotice(
      skipped > 0
        ? `Added ${placed} ${minorName} minor course(s) under the 21-unit cap (${skipped} didn't fit — add another quarter or adjust loads).`
        : `Added ${placed} ${minorName} minor course(s) into open quarters (all within the 21-unit cap).`,
    );
  };

  const applyImported = (detected: DetectedCourse[]) => {
    update((draft) => {
      const sc = activeScenario(draft);
      const m = majorById(draft.majorId);
      // Completed/in-progress credit goes in a "prior credit" bucket at the
      // front so prerequisites see it; remove planned duplicates.
      let bucket = sc.terms.find((t) => t.note === "prior-credit");
      if (!bucket) {
        bucket = {
          id: uid(),
          season: "Summer",
          year: draft.startFallYear,
          entries: [],
          note: "prior-credit",
        };
        sc.terms.unshift(bucket);
      }
      // Only credit already recorded as completed/in-progress counts as
      // "already imported"; planned copies (e.g. from a sample plan or
      // template) are replaced by the imported record below.
      const existing = new Set(
        sc.terms.flatMap((t) =>
          t.entries.filter((e) => e.status !== "planned").map((e) => e.courseId),
        ),
      );
      for (const d of detected) {
        if (d.status === "planned") continue; // remaining-requirement mentions
        if (existing.has(d.courseId)) continue;
        // Remove the planned copy elsewhere; the imported record wins.
        for (const term of sc.terms) {
          if (term === bucket) continue;
          term.entries = term.entries.filter((e) => e.courseId !== d.courseId);
        }
        const entry = entryForCourse(m, d.courseId);
        entry.status = d.status;
        entry.creditType = d.creditType;
        if (d.units !== undefined) entry.units = d.units;
        bucket.entries.push(entry);
      }
    });
    setNotice(`Imported ${detected.length} course(s) as prior credit. Review the board — drag anything that's wrong.`);
  };

  // ---- plan-level actions
  const startFresh = (
    majorId: string,
    entryType: "freshman" | "transfer",
    startFallYear: number,
    unitsBefore: number,
    completedIds: string[],
  ) => {
    const m = majorById(majorId);
    const fresh = createPlan(m, startFallYear);
    fresh.entryType = entryType;
    fresh.unitsEarnedBefore = unitsBefore;
    fresh.catalogYear = m.catalogYear;
    if (entryType === "transfer") {
      fresh.scenarios[0].name = "Transfer plan";
    }
    setPlan(fresh);
    if (completedIds.length > 0) {
      // Apply after state settles via direct construction:
      const sc = fresh.scenarios[0];
      const bucket: Term = {
        id: uid(),
        season: "Summer",
        year: startFallYear,
        entries: [],
        note: "prior-credit",
      };
      for (const id of completedIds) {
        for (const term of sc.terms) {
          term.entries = term.entries.filter((e) => e.courseId !== id);
        }
        const entry = entryForCourse(m, id);
        entry.status = "completed";
        entry.creditType = entryType === "transfer" ? "transfer" : "ucla";
        bucket.entries.push(entry);
      }
      sc.terms.unshift(bucket);
      setPlan({ ...fresh });
    }
    setShowOnboarding(false);
  };

  // Backup-course slots: 0-unit placeholders, so they never inflate unit
  // counts or requirement progress (no schema change).
  const addBackup = (termId: string, label: string) => {
    update((draft) => {
      activeScenario(draft)
        .terms.find((t) => t.id === termId)
        ?.entries.push(placeholderEntry(`Backup: ${label}`, null, 0));
    });
    setNotice(`Backup slot added: Backup: ${label} (0 units — swap the real course in if you need it).`);
  };

  const shareLink = async () => {
    if (!plan) return;
    const url = `${window.location.origin}${window.location.pathname}${planShareHash(plan)}`;
    window.history.replaceState(null, "", planShareHash(plan));
    try {
      await navigator.clipboard.writeText(url);
      setNotice("Share link copied — anyone with it sees this exact plan.");
    } catch {
      setNotice("Share link is in the address bar — copy it to share.");
    }
  };

  const exportJson = () => {
    if (!plan) return;
    const blob = new Blob([JSON.stringify(plan, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `ucla-plan-${plan.majorId}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importFile = async (file: File) => {
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    if (isPdf) {
      // Transcript PDFs are parsed in the browser inside the Import panel,
      // which always shows a review table before anything is applied.
      setPendingImportFile({ file, nonce: Date.now() });
      setShowImport(true);
      return;
    }
    const content = await file.text();
    if (file.name.endsWith(".json")) {
      try {
        const parsed = JSON.parse(content) as Plan;
        if (parsed.version === 1 && Array.isArray(parsed.scenarios)) {
          setPlan(parsed);
          setNotice("Plan imported.");
          return;
        }
      } catch {
        /* fall through to course-list parse */
      }
    }
    if (/\.txt$/i.test(file.name) && looksLikeTranscript(content)) {
      setPendingImportFile({ file, nonce: Date.now() });
      setShowImport(true);
      return;
    }
    const detected = parseCourseList(content, new Set(major.courses.map((c) => c.id)));
    if (detected.courses.length > 0) applyImported(detected.courses);
    else setNotice("Couldn't read that file — try the Import button for guided options.");
  };

  if (!plan || !scenario || !stats) {
    return <main className="p-8 text-center text-gray-600">Loading planner…</main>;
  }

  const selectedEntry = selected
    ? scenario.terms
        .find((t) => t.id === selected.termId)
        ?.entries.find((e) => e.uid === selected.uid)
    : null;
  const selectedTerm = selected
    ? scenario.terms.find((t) => t.id === selected.termId)
    : null;

  const academicYears: Term[][] = [];
  for (let i = 0; i < scenario.terms.length; i += 4) {
    academicYears.push(scenario.terms.slice(i, i + 4));
  }

  return (
    <main
      className="mx-auto max-w-[1500px] px-3 pb-16 sm:px-5"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        const file = e.dataTransfer.files?.[0];
        if (file) {
          e.preventDefault();
          void importFile(file);
        }
      }}
    >
      {/* Header */}
      <header className="no-print -mx-3 mb-4 bg-[#003b5c] px-5 py-4 text-white sm:-mx-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight">
              UCLA Course Planner{" "}
              <span className="text-[#ffd100]">Samueli Engineering</span>
            </h1>
            <p className="text-sm text-blue-100">
              Free &amp; open source · all 10 Samueli majors · freshman + transfer · study abroad ·
              no account, your data never leaves this browser
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-sm">
            <button onClick={() => setShowImport(true)} className="rounded-lg bg-[#ffd100] px-3 py-2 font-semibold text-[#003b5c]">
              ⬆ Import my courses
            </button>
            <button onClick={shareLink} className="rounded-lg bg-white/15 px-3 py-2 font-medium hover:bg-white/25">
              Share link
            </button>
            <button onClick={exportJson} className="rounded-lg bg-white/15 px-3 py-2 font-medium hover:bg-white/25">
              Export JSON
            </button>
            <button onClick={() => fileInputRef.current?.click()} className="rounded-lg bg-white/15 px-3 py-2 font-medium hover:bg-white/25">
              Open plan file
            </button>
            <button onClick={() => window.print()} className="rounded-lg bg-white/15 px-3 py-2 font-medium hover:bg-white/25">
              Print
            </button>
            <button
              type="button"
              onClick={() => setShowConnectAi(true)}
              aria-haspopup="dialog"
              className="rounded-lg bg-white/15 px-3 py-2 font-medium hover:bg-white/25"
            >
              🔌 Connect AI
            </button>
            <button
              type="button"
              onClick={() => setShowTour(true)}
              aria-label="Open quick-start tour"
              className="rounded-lg bg-white/15 px-3 py-2 font-medium hover:bg-white/25"
            >
              ? Tour
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.csv,.txt,.pdf"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importFile(f);
              }}
            />
          </div>
        </div>
      </header>

      {/* Controls */}
      <section className="no-print mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-white p-4 shadow-sm">
        <label className="text-sm font-medium">
          Major{" "}
          <select
            value={plan.majorId}
            onChange={(e) => {
              const m = majorById(e.target.value);
              if (
                window.confirm(
                  `Switch to ${m.name}? Your completed courses carry over; the rest re-seeds from ${m.name} requirements.`,
                )
              ) {
                const completed = scenario.terms
                  .flatMap((t) => t.entries)
                  .filter((en) => en.status === "completed" && en.courseId)
                  .map((en) => en.courseId as string);
                startFresh(m.id, plan.entryType ?? "freshman", plan.startFallYear, plan.unitsEarnedBefore ?? 0, completed);
              }
            }}
            className="ml-1 rounded-lg border border-gray-300 px-2 py-1.5"
          >
            {MAJORS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium">
          Entry{" "}
          <select
            value={plan.entryType ?? "freshman"}
            onChange={(e) =>
              update((d) => {
                d.entryType = e.target.value as "freshman" | "transfer";
              })
            }
            className="ml-1 rounded-lg border border-gray-300 px-2 py-1.5"
          >
            <option value="freshman">Freshman admit</option>
            <option value="transfer">Transfer admit</option>
          </select>
        </label>
        <label className="text-sm font-medium">
          Start Fall{" "}
          <input
            type="number"
            value={plan.startFallYear}
            min={2018}
            max={2035}
            onChange={(e) =>
              update((d) => {
                d.startFallYear = Number(e.target.value) || CURRENT_YEAR;
              })
            }
            className="ml-1 w-20 rounded-lg border border-gray-300 px-2 py-1.5"
          />
        </label>
        <label className="text-sm font-medium">
          Minor (optional){" "}
          <input
            value={plan.minorName ?? ""}
            placeholder="e.g. Data Science Engineering"
            list="minor-options"
            onChange={(e) =>
              update((d) => {
                d.minorName = e.target.value || null;
              })
            }
            className="ml-1 w-52 rounded-lg border border-gray-300 px-2 py-1.5"
          />
          <datalist id="minor-options">
            {MINORS_DATA.minors.map((m) => (
              <option key={m.id} value={m.name} />
            ))}
          </datalist>
        </label>
        <button
          onClick={() => setShowOnboarding(true)}
          className="rounded-lg bg-gray-100 px-3 py-2 text-sm font-medium hover:bg-gray-200"
        >
          ↺ Start over / setup wizard
        </button>
        <span className="ml-auto text-sm text-gray-600">
          Catalog {major.catalogYear} · data verified {major.lastVerified}
          {major.todos.length > 0 && (
            <span className="text-amber-600"> · {major.todos.length} data TODO(s)</span>
          )}
        </span>
      </section>

      {/* Scenario tabs + what-ifs */}
      <section className="no-print mb-4 flex flex-wrap items-center gap-2">
        {plan.scenarios.map((s) => (
          <button
            key={s.id}
            onClick={() => update((d) => (d.activeScenarioId = s.id))}
            className={`rounded-full px-3 py-1.5 text-sm font-medium ${
              s.id === scenario.id ? "bg-[#2774ae] text-white" : "bg-white text-gray-700 shadow-sm"
            }`}
          >
            {s.name}
          </button>
        ))}
        <button
          onClick={() => setPlan(duplicateScenario(plan, scenario.id))}
          className="rounded-full bg-white px-3 py-1.5 text-sm font-medium shadow-sm hover:bg-gray-50"
        >
          + Duplicate as what-if
        </button>
        <button
          onClick={() => setShowCompare(!showCompare)}
          className="rounded-full bg-white px-3 py-1.5 text-sm font-medium shadow-sm hover:bg-gray-50"
        >
          {showCompare ? "Hide comparison" : "Compare scenarios"}
        </button>
        <button
          type="button"
          onClick={() => setShowEnrollment(!showEnrollment)}
          aria-expanded={showEnrollment}
          className="rounded-full bg-white px-3 py-1.5 text-sm font-medium shadow-sm hover:bg-gray-50"
        >
          {showEnrollment ? "Hide enrollment planning" : "🗓 Enrollment planning"}
        </button>
        <button
          type="button"
          onClick={() => setShowGpa(!showGpa)}
          aria-expanded={showGpa}
          className={`rounded-full px-3 py-1.5 text-sm font-medium shadow-sm ${
            showGpa ? "bg-[#003b5c] text-white" : "bg-white text-gray-800 hover:bg-gray-50"
          }`}
        >
          {showGpa ? "Hide GPA planner" : "📊 GPA planner"}
        </button>
        <button
          type="button"
          onClick={() => setPresetTab("technical-breadth")}
          aria-haspopup="dialog"
          className="rounded-full bg-blue-50 px-3 py-1.5 text-sm font-semibold text-[#003b5c] shadow-sm ring-1 ring-blue-200 hover:bg-blue-100"
        >
          📚 Browse presets
        </button>
        <button
          type="button"
          onClick={() => setShowAbroadPicker(true)}
          aria-haspopup="dialog"
          className="rounded-full bg-sky-50 px-3 py-1.5 text-sm font-semibold text-sky-900 shadow-sm ring-1 ring-sky-200 hover:bg-sky-100"
        >
          ✈ Study abroad picker
        </button>
        <span className="mx-1 hidden h-5 w-px bg-gray-300 sm:block" />
        <WhatIfButtons
          plan={plan}
          major={major}
          onUpdate={update}
          activeScenario={activeScenario}
          setNotice={setNotice}
        />
      </section>

      {showCompare && (
        <CompareView
          plan={plan}
          major={major}
          pair={comparePair}
          onPairChange={setComparePair}
          setNotice={setNotice}
        />
      )}

      {showEnrollment && (
        <EnrollmentPanel scenario={scenario} onAddBackup={addBackup} onRemoveBackup={removeEntry} />
      )}

      {showGpa && (
        <GpaPlannerPanel plan={plan} scenario={scenario} onClose={() => setShowGpa(false)} />
      )}

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        {/* Sidebar */}
        <aside className="no-print space-y-4">
          <section className="rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="mb-2 font-bold text-[#003b5c]">Add a course</h2>
            <label className="mb-2 block text-xs font-medium text-gray-600">
              Add to quarter
              <select
                value={targetTermId ?? ""}
                onChange={(e) => setTargetTermId(e.target.value || null)}
                className="mt-1 w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
              >
                <option value="">First quarter with room</option>
                {scenario.terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.note === "prior-credit" ? "Prior credit" : termLabel(t)}
                  </option>
                ))}
              </select>
            </label>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search CS 111, thermodynamics…"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
            <div className="mt-2 flex flex-wrap gap-1">
              {(
                [
                  ["Tech Breadth", "technical-breadth"],
                  ["GE", "ge"],
                  ["Minors", "minors"],
                  ["Electives", "electives"],
                ] as const
              ).map(([label, t]) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setPresetTab(t)}
                  className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-[#003b5c] hover:bg-blue-100"
                >
                  {label} ↗
                </button>
              ))}
              <button
                type="button"
                onClick={() => setShowAbroadPicker(true)}
                className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-900 hover:bg-sky-100"
              >
                ✈ Abroad ↗
              </button>
            </div>
            {(() => {
              const matches = searchCourses(major.courses, search);
              if (matches.length === 0) {
                return (
                  <div className="mt-2 rounded-lg border border-dashed border-gray-200 p-3 text-center text-xs text-gray-500">
                    No matching courses in {major.name}.
                    <button
                      type="button"
                      onClick={() => setPresetTab("technical-breadth")}
                      className="mt-1.5 block w-full font-semibold text-[#2774ae] underline"
                    >
                      Browse Tech Breadth, GE &amp; Minors instead
                    </button>
                  </div>
                );
              }
              return (
                <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto">
                  {matches.map((c) => (
                    <li key={c.id} className="flex items-start gap-1">
                      <button
                        type="button"
                        onClick={() => addToTerm(entryForCourse(major, c.id))}
                        aria-label={`Add ${c.id} to your plan`}
                        className="min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-blue-50"
                      >
                        <strong>{c.id}</strong> · {c.units}u
                        <span className="block truncate text-xs text-gray-500">
                          {c.title}
                          {c.offered ? ` · ${c.offered.join("/")}` : ""}
                          {c.unverified ? " · unverified data" : ""}
                        </span>
                      </button>
                      <BruinwalkLink courseId={c.id} className="mt-1.5" />
                    </li>
                  ))}
                </ul>
              );
            })()}
            <h3 className="mb-1 mt-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
              Placeholder slots
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {[
                ["Major elective", null],
                ["Technical Breadth", "technical-breadth"],
                ["GE course", "general-education"],
                ["Minor course", "minor"],
                ["Free elective", null],
              ].map(([label, groupId]) => (
                <button
                  key={label as string}
                  onClick={() =>
                    addToTerm(placeholderEntry(label as string, groupId as string | null))
                  }
                  className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium hover:bg-gray-200"
                >
                  + {label}
                </button>
              ))}
            </div>
          </section>

          <section className="rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="mb-2 font-bold text-[#003b5c]">Requirements</h2>
            <ul className="space-y-2">
              {progress.map((g) => (
                <li key={g.groupId} className="text-sm">
                  <div className="flex justify-between gap-2">
                    <span>
                      {g.complete ? "✅" : "⬜"} {g.name}
                      {g.unverified && <span className="text-xs text-amber-600"> (unverified)</span>}
                      {!g.countsTowardDegree && (
                        <span className="text-xs text-gray-400"> (alternative — not counted unless selected)</span>
                      )}
                    </span>
                    <span className="text-gray-500">
                      {g.satisfied}/{g.required} {g.unit}
                    </span>
                  </div>
                  <div className="mt-0.5 h-1.5 rounded bg-gray-100">
                    <div
                      className={`h-1.5 rounded ${g.complete ? "bg-green-500" : "bg-[#2774ae]"}`}
                      style={{
                        width: `${g.required ? Math.min(100, (g.satisfied / g.required) * 100) : 0}%`,
                      }}
                    />
                  </div>
                  {g.missingCourseIds.length > 0 && g.missingCourseIds.length <= 8 && (
                    <p className="mt-0.5 text-xs text-gray-500">
                      Missing:{" "}
                      {g.missingCourseIds.map((id, i) => (
                        <span key={id}>
                          {i > 0 && ", "}
                          {id}
                          <BruinwalkLink courseId={id} />
                        </span>
                      ))}
                    </p>
                  )}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-gray-700">
              <strong>{stats.totalUnits}</strong> units planned
              {major.totalUnits ? ` of ${major.totalUnits} for the degree` : ""} ·{" "}
              {stats.quartersToGraduation} quarters · last term {stats.lastTermLabel ?? "—"}
            </p>
            {earliest && earliest.quarters > 0 && (
              <p className="mt-1 text-sm text-gray-700">
                Earliest finish ≈ <strong>{earliest.quarters} more quarters</strong>
                {earliest.criticalPath.length > 1 &&
                  ` (prereq chain: ${earliest.criticalPath.join(" → ")})`}
              </p>
            )}
          </section>

          <section className="rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="mb-2 font-bold text-[#003b5c]">
              Checks {warnings.length > 0 && `(${warnings.length})`}
            </h2>
            {warnings.length === 0 ? (
              <p className="text-sm text-green-700">✅ No problems found. Still verify in DARS.</p>
            ) : (
              <ul className="max-h-96 space-y-2 overflow-y-auto text-sm">
                {warnings.map((w, i) => (
                  <li
                    key={i}
                    className={`rounded-lg px-3 py-2 ${
                      w.severity === "error"
                        ? "bg-red-50 text-red-800"
                        : w.severity === "warning"
                          ? "bg-amber-50 text-amber-800"
                          : "bg-blue-50 text-blue-800"
                    }`}
                  >
                    {w.severity === "error" ? "⛔" : w.severity === "warning" ? "⚠" : "ℹ"} {w.message}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <ReferencePanel major={major} plan={plan} />
        </aside>

        {/* Board */}
        <section>
          {selectedEntry && selectedTerm && (
            <EntryEditor
              entry={selectedEntry}
              term={selectedTerm}
              major={major}
              onPatch={(patch) => patchEntry(selectedTerm.id, selectedEntry.uid, patch)}
              onRemove={() => {
                removeEntry(selectedTerm.id, selectedEntry.uid);
                setSelected(null);
              }}
              onClose={() => setSelected(null)}
              terms={scenario.terms}
              onMove={(toTermId) => {
                moveEntry(selectedTerm.id, selectedEntry.uid, toTermId);
                setSelected({ termId: toTermId, uid: selectedEntry.uid });
              }}
            />
          )}
          <div className="space-y-4">
            {academicYears.map((yearTerms, yi) => (
              <div key={yi} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {yearTerms.map((term) => (
                  <TermCard
                    key={term.id}
                    term={term}
                    major={major}
                    dragOver={dragOverTerm === term.id}
                    setDragOver={setDragOverTerm}
                    onDropEntry={(fromTermId, entryUid) => moveEntry(fromTermId, entryUid, term.id)}
                    onSelect={(entryUid) => setSelected({ termId: term.id, uid: entryUid })}
                    selectedUid={selected?.termId === term.id ? selected.uid : null}
                    onToggleAbroad={() =>
                      update((d) => {
                        const t = activeScenario(d).terms.find((x) => x.id === term.id);
                        if (!t) return;
                        t.abroad = t.abroad
                          ? null
                          : {
                              programType: "uceap-semester",
                              hostInstitution: "",
                              country: "",
                              language: "English",
                              estimatedUnits: 24,
                              estimatedCost: null,
                              checklistDone: [],
                            };
                      })
                    }
                    onPatchTerm={(patch) =>
                      update((d) => {
                        const t = activeScenario(d).terms.find((x) => x.id === term.id);
                        if (t) Object.assign(t, patch);
                      })
                    }
                    onAddAbroadSlot={(slotType) =>
                      update((d) => {
                        const t = activeScenario(d).terms.find((x) => x.id === term.id);
                        if (!t) return;
                        const entry = placeholderEntry(
                          `Abroad: ${slotType.replace("-", " ")}`,
                          slotType === "technical-breadth"
                            ? "technical-breadth"
                            : slotType === "ge"
                              ? "general-education"
                              : slotType === "minor"
                                ? "minor"
                                : null,
                        );
                        entry.creditType = "abroad";
                        entry.abroadSlotType = slotType;
                        entry.abroadApproval = "idea";
                        t.entries.push(entry);
                      })
                    }
                  />
                ))}
              </div>
            ))}
          </div>
          <button
            onClick={() =>
              update((d) => {
                const sc = activeScenario(d);
                const last = sc.terms[sc.terms.length - 1];
                const seasons = ["Fall", "Winter", "Spring", "Summer"] as const;
                const nextSeason = seasons[(seasons.indexOf(last.season) + 1) % 4];
                sc.terms.push({
                  id: uid(),
                  season: nextSeason,
                  year: nextSeason === "Fall" ? last.year + 1 : last.year,
                  entries: [],
                });
              })
            }
            className="no-print mt-4 rounded-lg bg-white px-4 py-2 text-sm font-medium shadow-sm hover:bg-gray-50"
          >
            + Add another quarter
          </button>
        </section>
      </div>

      <footer className="mt-10 border-t border-gray-200 pt-4 text-xs text-gray-500">
        Unofficial student tool — not affiliated with UCLA. Requirements change by catalog year;
        always verify your plan in DARS and with your Samueli adviser before enrolling. Data
        sources are listed in each major&apos;s data file in the open-source repo. Installable as
        an app and works offline after first load. Live seat counts are coming in a future
        version — check the UCLA Schedule of Classes for current availability. Professor
        reviews/grade distributions:{" "}
        <a href="https://www.bruinwalk.com" target="_blank" rel="noreferrer" className="text-[#2774ae] underline">
          Bruinwalk
        </a>
        .
      </footer>

      {showImport && (
        <ImportPanel
          major={major}
          pendingFile={pendingImportFile}
          onApply={applyImported}
          onClose={() => {
            setShowImport(false);
            setPendingImportFile(null);
          }}
        />
      )}
      {showOnboarding && (
        <Onboarding
          onDone={startFresh}
          onImport={() => {
            setShowOnboarding(false);
            setShowImport(true);
          }}
          onClose={() => setShowOnboarding(false)}
          onSample={(majorId, entryType) => startFresh(majorId, entryType, CURRENT_YEAR, 0, [])}
        />
      )}
      {showTour && !showOnboarding && (
        <OnboardingTour
          onClose={closeTour}
          onConnectAi={() => setShowConnectAi(true)}
          escapeDisabled={showConnectAi || showAbroadPicker || presetTab !== null}
        />
      )}
      {showConnectAi && <ConnectAiModal onClose={() => setShowConnectAi(false)} />}
      {showAbroadPicker && (
        <StudyAbroadPicker
          scenario={scenario}
          major={major}
          onApplyProgram={applyAbroadProgram}
          onClose={() => setShowAbroadPicker(false)}
        />
      )}
      {presetTab && (
        <PresetBrowserModal
          initialTab={presetTab}
          major={major}
          scenario={scenario}
          defaultTargetTermId={targetTermId}
          onAddEntry={addToTerm}
          onAddMinorPreset={addMinorPreset}
          onClose={() => setPresetTab(null)}
        />
      )}
      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-4 right-4 z-40 flex max-w-sm items-center gap-3 rounded-xl bg-[#003b5c] px-4 py-3 text-sm text-white shadow-lg"
        >
          <span className="min-w-0 flex-1">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notification"
            className="shrink-0 rounded px-1 text-blue-100 hover:bg-white/15"
          >
            ✕
          </button>
        </div>
      )}
    </main>
  );
}

/* ---------------- subcomponents ---------------- */

function WhatIfButtons({
  plan,
  major,
  onUpdate,
  activeScenario,
  setNotice,
}: {
  plan: Plan;
  major: Major;
  onUpdate: (fn: (draft: Plan) => void) => void;
  activeScenario: (draft: Plan) => Scenario;
  setNotice: (s: string) => void;
}) {
  const btn = "rounded-full bg-white px-3 py-1.5 text-sm font-medium shadow-sm hover:bg-gray-50";
  return (
    <>
      <button
        className={btn}
        onClick={() =>
          onUpdate((d) => {
            const sc = activeScenario(d);
            let added = 0;
            for (const term of sc.terms) {
              if (added >= 5) break;
              if (term.season === "Summer" || term.note === "prior-credit") continue;
              if (termUnits(term) <= 13) {
                term.entries.push(placeholderEntry("Minor course", "minor"));
                added += 1;
              }
            }
            if (!d.minorName) d.minorName = "Undecided minor";
          })
        }
      >
        + Add a minor
      </button>
      <button
        className={btn}
        onClick={() => {
          onUpdate((d) => {
            const sc = activeScenario(d);
            const fall = sc.terms.find(
              (t) => t.season === "Fall" && !t.abroad && t.year >= d.startFallYear + 2,
            );
            if (fall) {
              fall.abroad = {
                programType: "uceap-semester",
                hostInstitution: "",
                country: "",
                language: "English",
                estimatedUnits: 24,
                estimatedCost: null,
                checklistDone: [],
              };
            }
          });
          setNotice("Marked a Fall term as study abroad — edit its details on the board, then add abroad course slots.");
        }}
      >
        ✈ Study abroad term
      </button>
      <button
        className={btn}
        onClick={() =>
          onUpdate((d) => {
            const sc = activeScenario(d);
            const term = sc.terms.find(
              (t) => t.season !== "Summer" && t.note !== "prior-credit" && t.entries.length > 0 && t.year >= d.startFallYear + 2,
            );
            if (term) {
              term.note = "internship";
              term.entries = [];
            }
          })
        }
      >
        💼 Internship quarter off
      </button>
      <button
        className={btn}
        onClick={() =>
          onUpdate((d) => {
            const sc = activeScenario(d);
            // Fail/retake what-if: duplicate the first planned required course
            // into the following term and mark the original completed-failed
            // by moving it to prior credit as a retake marker.
            for (let i = 0; i < sc.terms.length - 1; i++) {
              const entry = sc.terms[i].entries.find(
                (e) => e.courseId && e.status === "planned",
              );
              if (entry) {
                const retake = { ...entry, uid: uid() };
                sc.terms[i + 1].entries.push(retake);
                entry.placeholderLabel = null;
                break;
              }
            }
          })
        }
      >
        ↩ Fail &amp; retake what-if
      </button>
      <span className="text-xs text-gray-500">
        Tip: duplicate the plan first, then apply a what-if to the copy.
      </span>
      <span className="hidden">{major.name}{plan.majorId}</span>
    </>
  );
}

function TermCard({
  term,
  major,
  dragOver,
  setDragOver,
  onDropEntry,
  onSelect,
  selectedUid,
  onToggleAbroad,
  onPatchTerm,
  onAddAbroadSlot,
}: {
  term: Term;
  major: Major;
  dragOver: boolean;
  setDragOver: (id: string | null) => void;
  onDropEntry: (fromTermId: string, entryUid: string) => void;
  onSelect: (entryUid: string) => void;
  selectedUid: string | null;
  onToggleAbroad: () => void;
  onPatchTerm: (patch: Partial<Term>) => void;
  onAddAbroadSlot: (slotType: NonNullable<PlanEntry["abroadSlotType"]>) => void;
}) {
  const units = termUnits(term);
  const isPrior = term.note === "prior-credit";
  const title = isPrior
    ? "Prior credit (AP / transfer / completed)"
    : term.note === "internship"
      ? `${termLabel(term)} · internship / leave`
      : termLabel(term);
  return (
    <div
      className={`term-card rounded-2xl bg-white p-3 shadow-sm ${dragOver ? "drag-over" : ""} ${
        term.abroad ? "ring-2 ring-sky-300" : ""
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(term.id);
      }}
      onDragLeave={() => setDragOver(null)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(null);
        const data = e.dataTransfer.getData("text/plain");
        const [fromTermId, entryUid] = data.split(":");
        if (fromTermId && entryUid) onDropEntry(fromTermId, entryUid);
      }}
      aria-label={`${title}, ${units} units`}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-[#003b5c]">
          {term.abroad ? "✈ " : ""}
          {title}
        </h3>
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
            units > 21
              ? "bg-red-100 text-red-700"
              : units >= 19
                ? "bg-amber-100 text-amber-700"
                : "bg-gray-100 text-gray-600"
          }`}
        >
          {units}u
        </span>
      </div>

      {!isPrior && (
        <button
          onClick={onToggleAbroad}
          className="no-print mb-2 text-xs font-medium text-[#2774ae] hover:underline"
        >
          {term.abroad ? "Remove study-abroad marking" : "Mark as study abroad"}
        </button>
      )}

      {term.abroad && (
        <AbroadTermPanel term={term} onPatchTerm={onPatchTerm} onAddAbroadSlot={onAddAbroadSlot} />
      )}

      <ul className="space-y-1.5">
        {term.entries.map((entry) => {
          const course = entry.courseId
            ? major.courses.find((c) => c.id === entry.courseId)
            : null;
          const isBackup = entry.placeholderLabel?.startsWith("Backup:");
          return (
            <li key={entry.uid} className="flex items-start gap-0.5">
              <button
                draggable
                onDragStart={(e) =>
                  e.dataTransfer.setData("text/plain", `${term.id}:${entry.uid}`)
                }
                onClick={() => onSelect(entry.uid)}
                aria-label={`${entry.courseId ?? entry.placeholderLabel}, ${entry.units} units, ${entry.status}. Activate to edit or move.`}
                className={`min-w-0 flex-1 cursor-grab rounded-lg border px-2 py-1.5 text-left text-sm active:cursor-grabbing focus:outline-none focus:ring-2 focus:ring-[#2774ae] ${
                  isBackup ? "border-dashed border-amber-300 bg-amber-50" : STATUS_STYLES[entry.status]
                } ${selectedUid === entry.uid ? "ring-2 ring-[#2774ae]" : ""}`}
              >
                <span className="flex items-center justify-between gap-2">
                  <strong>{entry.courseId ?? entry.placeholderLabel}</strong>
                  <span className="text-xs text-gray-500">{entry.units}u</span>
                </span>
                <span className="block truncate text-xs text-gray-500">
                  {isBackup
                    ? "backup slot — swap in if your first choice fills"
                    : (course?.title ?? entry.hostCourseTitle ?? "")}
                  {entry.creditType !== "ucla" ? ` · ${entry.creditType}` : ""}
                  {entry.status !== "planned" ? ` · ${entry.status}` : ""}
                  {entry.abroadApproval ? ` · ${entry.abroadApproval}` : ""}
                </span>
              </button>
              {entry.courseId && <BruinwalkLink courseId={entry.courseId} className="no-print mt-1.5" />}
            </li>
          );
        })}
        {term.entries.length === 0 && (
          <li className="rounded-lg border border-dashed border-gray-200 px-2 py-3 text-center text-xs text-gray-400">
            Drop courses here
          </li>
        )}
      </ul>
    </div>
  );
}

function AbroadTermPanel({
  term,
  onPatchTerm,
  onAddAbroadSlot,
}: {
  term: Term;
  onPatchTerm: (patch: Partial<Term>) => void;
  onAddAbroadSlot: (slotType: NonNullable<PlanEntry["abroadSlotType"]>) => void;
}) {
  const abroad = term.abroad!;
  const patch = (p: Partial<NonNullable<Term["abroad"]>>) =>
    onPatchTerm({ abroad: { ...abroad, ...p } });
  const checklist = STUDY_ABROAD.checklist.length
    ? STUDY_ABROAD.checklist
    : [
        { id: "apf", label: "Academic Planning Form", leadTime: "", detail: "" },
        { id: "eval", label: "Samueli course evaluation requests", leadTime: "", detail: "" },
        { id: "uceap", label: "UCEAP application", leadTime: "", detail: "" },
        { id: "visa", label: "Visa / passport check", leadTime: "", detail: "" },
        { id: "dashew", label: "International students: Dashew Center check", leadTime: "", detail: "" },
        { id: "transcript", label: "Transcript / DARS posting follow-up", leadTime: "", detail: "" },
      ];
  return (
    <div className="mb-2 space-y-2 rounded-xl bg-sky-50 p-2.5 text-xs">
      <div className="grid grid-cols-2 gap-1.5">
        <select
          value={abroad.programType}
          onChange={(e) =>
            patch({ programType: e.target.value as NonNullable<Term["abroad"]>["programType"] })
          }
          className="rounded border border-sky-200 bg-white px-1.5 py-1"
          aria-label="Program type"
        >
          <option value="uceap-semester">UCEAP semester</option>
          <option value="uceap-quarter">UCEAP quarter</option>
          <option value="uceap-summer">UCEAP summer</option>
          <option value="non-uceap">Non-UCEAP program</option>
        </select>
        <input
          value={abroad.country}
          placeholder="Country"
          onChange={(e) => patch({ country: e.target.value })}
          className="rounded border border-sky-200 bg-white px-1.5 py-1"
          aria-label="Country"
        />
        <input
          value={abroad.hostInstitution}
          placeholder="Host institution"
          onChange={(e) => patch({ hostInstitution: e.target.value })}
          className="col-span-2 rounded border border-sky-200 bg-white px-1.5 py-1"
          aria-label="Host institution"
        />
        <label className="flex items-center gap-1">
          Est. units
          <input
            type="number"
            value={abroad.estimatedUnits}
            onChange={(e) => patch({ estimatedUnits: Number(e.target.value) || 0 })}
            className="w-14 rounded border border-sky-200 bg-white px-1.5 py-1"
          />
        </label>
        <label className="flex items-center gap-1">
          Est. cost $
          <input
            type="number"
            value={abroad.estimatedCost ?? ""}
            placeholder="—"
            onChange={(e) =>
              patch({ estimatedCost: e.target.value ? Number(e.target.value) : null })
            }
            className="w-20 rounded border border-sky-200 bg-white px-1.5 py-1"
          />
        </label>
      </div>
      <p className="text-sky-900">
        A full-time semester abroad is typically ~24 quarter units. A fall semester covers Fall
        quarter; a spring semester covers Winter + Spring. Apply ~2–3 quarters ahead (UCEAP
        deadlines vary by program).
      </p>
      <div className="flex flex-wrap gap-1">
        {(["major", "technical-breadth", "ge", "minor", "free-elective"] as const).map((s) => (
          <button
            key={s}
            onClick={() => onAddAbroadSlot(s)}
            className="rounded-full bg-white px-2 py-0.5 font-medium text-sky-800 shadow-sm hover:bg-sky-100"
          >
            + {s.replace("-", " ")} slot
          </button>
        ))}
      </div>
      <details>
        <summary className="cursor-pointer font-semibold text-sky-900">
          Abroad checklist ({abroad.checklistDone.length}/{checklist.length})
        </summary>
        <ul className="mt-1 space-y-1">
          {checklist.map((item) => (
            <li key={item.id}>
              <label className="flex items-start gap-1.5">
                <input
                  type="checkbox"
                  checked={abroad.checklistDone.includes(item.id)}
                  onChange={(e) =>
                    patch({
                      checklistDone: e.target.checked
                        ? [...abroad.checklistDone, item.id]
                        : abroad.checklistDone.filter((x) => x !== item.id),
                    })
                  }
                  className="mt-0.5"
                />
                <span>
                  {item.label}
                  {item.leadTime ? <span className="text-sky-700"> · {item.leadTime}</span> : null}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </details>
      {STUDY_ABROAD.programs.length > 0 && (
        <details>
          <summary className="cursor-pointer font-semibold text-sky-900">
            Engineering-friendly UCEAP programs (shortlist)
          </summary>
          <ul className="mt-1 space-y-1">
            {STUDY_ABROAD.programs.slice(0, 12).map((p) => (
              <li key={p.id}>
                <a href={p.url} target="_blank" rel="noreferrer" className="text-[#2774ae] underline">
                  {p.name}
                </a>{" "}
                · {p.country}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function EntryEditor({
  entry,
  term,
  major,
  onPatch,
  onRemove,
  onClose,
  terms,
  onMove,
}: {
  entry: PlanEntry;
  term: Term;
  major: Major;
  onPatch: (patch: Partial<PlanEntry>) => void;
  onRemove: () => void;
  onClose: () => void;
  terms: Term[];
  onMove: (toTermId: string) => void;
}) {
  const course = entry.courseId ? major.courses.find((c) => c.id === entry.courseId) : null;
  const selectCls = "rounded-lg border border-gray-300 px-2 py-1.5 text-sm";
  return (
    <section className="no-print mb-4 rounded-2xl border-2 border-[#2774ae] bg-white p-4 shadow-sm" aria-label="Edit course">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold text-[#003b5c]">
          {entry.courseId ?? entry.placeholderLabel}
          {course && <span className="font-normal text-gray-600"> — {course.title}</span>}
          <span className="ml-2 text-sm font-normal text-gray-500">in {termLabel(term)}</span>
          {entry.courseId && <BruinwalkLink courseId={entry.courseId} className="ml-1 text-xs" />}
        </h2>
        <button onClick={onClose} className="rounded px-2 py-1 text-gray-500 hover:bg-gray-100" aria-label="Close editor">
          ✕
        </button>
      </div>
      {course?.prerequisites && (
        <p className="mb-2 text-xs text-gray-600">
          Prerequisites: {JSON.stringify(course.prerequisites).replace(/[{"}]/g, "").replace(/all:/g, "").replace(/any:/g, "one of: ")}
          {course.offered ? ` · typically ${course.offered.join("/")}` : ""}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium text-gray-600">
          Status
          <select
            value={entry.status}
            onChange={(e) => onPatch({ status: e.target.value as EntryStatus })}
            className={`${selectCls} mt-1 block`}
          >
            <option value="planned">Planned</option>
            <option value="in-progress">In progress</option>
            <option value="completed">Completed</option>
          </select>
        </label>
        <label className="text-xs font-medium text-gray-600">
          Credit type
          <select
            value={entry.creditType}
            onChange={(e) => onPatch({ creditType: e.target.value as CreditType })}
            className={`${selectCls} mt-1 block`}
          >
            <option value="ucla">UCLA</option>
            <option value="ap">AP/IB</option>
            <option value="transfer">Transfer</option>
            <option value="cc">Community college</option>
            <option value="abroad">Study abroad</option>
          </select>
        </label>
        <label className="text-xs font-medium text-gray-600">
          Counts toward
          <select
            value={entry.groupId ?? ""}
            onChange={(e) => onPatch({ groupId: e.target.value || null })}
            className={`${selectCls} mt-1 block`}
          >
            <option value="">Major requirement (auto)</option>
            <option value="technical-breadth">Technical Breadth</option>
            <option value="general-education">GE</option>
            <option value="minor">Minor</option>
          </select>
        </label>
        <label className="text-xs font-medium text-gray-600">
          Units
          <input
            type="number"
            value={entry.units}
            min={0}
            max={12}
            onChange={(e) => onPatch({ units: Number(e.target.value) || 0 })}
            className={`${selectCls} mt-1 block w-20`}
          />
        </label>
        {entry.creditType === "abroad" && (
          <label className="text-xs font-medium text-gray-600">
            Pre-approval
            <select
              value={entry.abroadApproval ?? "idea"}
              onChange={(e) =>
                onPatch({ abroadApproval: e.target.value as PlanEntry["abroadApproval"] })
              }
              className={`${selectCls} mt-1 block`}
            >
              <option value="idea">Idea</option>
              <option value="needs-pre-approval">Needs pre-approval</option>
              <option value="evaluation-submitted">Evaluation submitted</option>
              <option value="approved">Approved</option>
              <option value="denied">Denied</option>
              <option value="elective-credit-only">Elective credit only</option>
            </select>
          </label>
        )}
        <button onClick={onRemove} className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-100">
          Remove
        </button>
        <label className="text-xs font-medium text-gray-600">
          Move to quarter
          <select
            value={term.id}
            onChange={(e) => onMove(e.target.value)}
            className={`${selectCls} mt-1 block`}
            aria-label="Move course to quarter"
          >
            {terms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.note === "prior-credit" ? "Prior credit" : termLabel(t)}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  );
}

function ReferencePanel({ major, plan }: { major: Major; plan: Plan }) {
  return (
    <section className="rounded-2xl bg-white p-4 text-sm shadow-sm">
      <h2 className="mb-2 font-bold text-[#003b5c]">Good to know</h2>
      <details className="mb-2">
        <summary className="cursor-pointer font-medium">Technical Breadth areas ({TECHNICAL_BREADTH.areas.length})</summary>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-gray-700">
          {TECHNICAL_BREADTH.areas.map((a) => (
            <li key={a.id}>
              {a.name}
              {a.courseIds.length > 0 && (
                <span className="text-xs text-gray-500"> · {a.courseIds.length} courses listed</span>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs text-gray-500">
          {TECHNICAL_BREADTH.coursesRequired} courses / {TECHNICAL_BREADTH.unitsRequired} units,
          one area, no double-counting with major requirements.
        </p>
      </details>
      <details className="mb-2">
        <summary className="cursor-pointer font-medium">Samueli GE</summary>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-gray-700">
          {GE_DATA.requirementGroups.map((g) => (
            <li key={g.id}>
              {g.name}
              {g.chooseCount ? ` — ${g.chooseCount} course(s)` : ""}
            </li>
          ))}
        </ul>
      </details>
      {plan.entryType === "transfer" && TRANSFER_DATA.transferRules.length > 0 && (
        <details className="mb-2" open>
          <summary className="cursor-pointer font-medium">Transfer rules</summary>
          <ul className="mt-1 space-y-1.5 text-gray-700">
            {TRANSFER_DATA.transferRules.map((r) => (
              <li key={r.id}>
                <strong>{r.title}.</strong> {r.detail}
                {r.unverified && <span className="text-amber-600"> (unverified)</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
      <details>
        <summary className="cursor-pointer font-medium">Data sources &amp; gaps</summary>
        <ul className="mt-1 space-y-1 text-gray-700">
          {major.sources.map((s) => (
            <li key={s.url}>
              <a href={s.url} target="_blank" rel="noreferrer" className="text-[#2774ae] underline">
                {s.label}
              </a>
            </li>
          ))}
        </ul>
        {major.todos.length > 0 && (
          <>
            <p className="mt-2 font-medium text-amber-700">Known data gaps (help fix these!):</p>
            <ul className="list-disc pl-5 text-gray-700">
              {major.todos.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </>
        )}
      </details>
    </section>
  );
}

function Onboarding({
  onDone,
  onImport,
  onClose,
  onSample,
}: {
  onDone: (
    majorId: string,
    entryType: "freshman" | "transfer",
    startFallYear: number,
    unitsBefore: number,
    completedIds: string[],
  ) => void;
  onImport: () => void;
  onClose: () => void;
  onSample: (majorId: string, entryType: "freshman" | "transfer") => void;
}) {
  const [step, setStep] = useState(1);
  const [majorId, setMajorId] = useState("computer-science-and-engineering");
  const [entryType, setEntryType] = useState<"freshman" | "transfer">("freshman");
  const [startFallYear, setStartFallYear] = useState(CURRENT_YEAR);
  const [unitsBefore, setUnitsBefore] = useState(0);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const major = majorById(majorId);
  const lowerGroups = major.requirementGroups.filter((g) => g.kind === "required");

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-xl font-extrabold text-[#003b5c]">
            Plan your UCLA engineering degree in under a minute
          </h2>
          <button onClick={onClose} className="rounded px-2 py-1 text-gray-500 hover:bg-gray-100" aria-label="Close setup">
            ✕
          </button>
        </div>
        <p className="mb-4 text-sm text-gray-600">
          Step {step} of 3 · no account · everything stays in your browser
        </p>

        {step === 1 && (
          <div className="space-y-3">
            <label className="block text-sm font-medium">
              Your major
              <select
                value={majorId}
                onChange={(e) => setMajorId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
              >
                {MAJORS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.degree})
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(["freshman", "transfer"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setEntryType(t)}
                  className={`rounded-xl border-2 px-3 py-3 text-left ${
                    entryType === t ? "border-[#2774ae] bg-blue-50" : "border-gray-200"
                  }`}
                >
                  <strong className="block">{t === "freshman" ? "Freshman admit" : "Transfer admit"}</strong>
                  <span className="text-xs text-gray-600">
                    {t === "freshman"
                      ? "Starting at UCLA from year one (AP credit welcome)."
                      : "Coming from a CC or another college with units done."}
                  </span>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm font-medium">
                First Fall at UCLA
                <input
                  type="number"
                  value={startFallYear}
                  min={2018}
                  max={2035}
                  onChange={(e) => setStartFallYear(Number(e.target.value) || CURRENT_YEAR)}
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                Units already earned
                <input
                  type="number"
                  value={unitsBefore}
                  min={0}
                  max={200}
                  onChange={(e) => setUnitsBefore(Number(e.target.value) || 0)}
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
                />
              </label>
            </div>
            <button onClick={() => setStep(2)} className="w-full rounded-lg bg-[#2774ae] py-2.5 font-semibold text-white">
              Continue
            </button>
            <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-3">
              <p id="sample-plans-label" className="mb-2 text-sm font-medium text-gray-700">
                Just exploring? Jump into a sample plan:
              </p>
              <div role="group" aria-labelledby="sample-plans-label" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => onSample("computer-science-and-engineering", "freshman")}
                  className="rounded-lg border-2 border-gray-200 bg-white px-3 py-2 text-left text-sm hover:border-[#2774ae]"
                >
                  <strong className="block text-[#003b5c]">CSE Freshman (4-yr)</strong>
                  <span className="text-xs text-gray-600">Sample 4-year Computer Science &amp; Engineering sequence.</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSample("electrical-engineering", "transfer")}
                  className="rounded-lg border-2 border-gray-200 bg-white px-3 py-2 text-left text-sm hover:border-[#2774ae]"
                >
                  <strong className="block text-[#003b5c]">EE Transfer (2-yr)</strong>
                  <span className="text-xs text-gray-600">Sample Electrical Engineering transfer plan.</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-2">
            <p className="text-sm text-gray-700">How do you want to bring in what you&apos;ve already done?</p>
            <button
              onClick={() => {
                onDone(majorId, entryType, startFallYear, unitsBefore, []);
                onImport();
              }}
              className="w-full rounded-xl border-2 border-gray-200 px-4 py-3 text-left hover:border-[#2774ae]"
            >
              <strong className="block">Paste my DARS audit / course list</strong>
              <span className="text-xs text-gray-600">Fastest if you&apos;re already at UCLA. Parsed locally, you review before anything applies.</span>
            </button>
            <button
              onClick={() => setStep(3)}
              className="w-full rounded-xl border-2 border-gray-200 px-4 py-3 text-left hover:border-[#2774ae]"
            >
              <strong className="block">Check off completed courses</strong>
              <span className="text-xs text-gray-600">Grouped checklist of {major.name} requirements — about 30 seconds.</span>
            </button>
            <button
              onClick={() => onDone(majorId, entryType, startFallYear, unitsBefore, [])}
              className="w-full rounded-xl border-2 border-gray-200 px-4 py-3 text-left hover:border-[#2774ae]"
            >
              <strong className="block">Just show me the sample plan</strong>
              <span className="text-xs text-gray-600">
                {entryType === "transfer" ? "A transfer-paced sequence" : "A standard 4-year sequence"} you can drag around.
              </span>
            </button>
          </div>
        )}

        {step === 3 && (
          <div>
            <p className="mb-2 text-sm text-gray-700">
              Check everything you&apos;ve completed or have credit for:
            </p>
            <div className="max-h-80 space-y-3 overflow-y-auto pr-1">
              {lowerGroups.map((g) => (
                <fieldset key={g.id}>
                  <legend className="text-sm font-semibold text-[#003b5c]">{g.name}</legend>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {g.courseIds.map((id) => (
                      <button
                        key={id}
                        onClick={() => {
                          const next = new Set(checked);
                          if (next.has(id)) next.delete(id);
                          else next.add(id);
                          setChecked(next);
                        }}
                        aria-pressed={checked.has(id)}
                        className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                          checked.has(id)
                            ? "bg-green-600 text-white"
                            : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                        }`}
                      >
                        {checked.has(id) ? "✓ " : ""}
                        {id}
                      </button>
                    ))}
                  </div>
                </fieldset>
              ))}
            </div>
            <button
              onClick={() => onDone(majorId, entryType, startFallYear, unitsBefore, [...checked])}
              className="mt-4 w-full rounded-lg bg-[#2774ae] py-2.5 font-semibold text-white"
            >
              Build my plan ({checked.size} completed)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
