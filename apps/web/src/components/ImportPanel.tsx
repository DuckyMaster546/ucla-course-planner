"use client";

import { useMemo, useState } from "react";
import {
  parseCourseList,
  parseCsv,
  parseDarsText,
  type DetectedCourse,
  type ImportResult,
  type Major,
} from "@ucla-course-planner/core";
import { TRANSFER_DATA } from "@/lib/data";

type Tab = "dars" | "list" | "file" | "ap" | "transfer";

export default function ImportPanel({
  major,
  onApply,
  onClose,
}: {
  major: Major;
  onApply: (courses: DetectedCourse[]) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>("dars");
  const [text, setText] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [apScores, setApScores] = useState<Record<string, number>>({});
  const [transferForm, setTransferForm] = useState({
    school: "",
    course: "",
    equivalent: "",
    status: "unknown",
  });

  const catalogIds = useMemo(
    () => new Set(major.courses.map((c) => c.id)),
    [major],
  );

  const runParse = (kind: "dars" | "list" | "csv", input: string) => {
    const parsed =
      kind === "dars"
        ? parseDarsText(input, catalogIds)
        : kind === "csv"
          ? parseCsv(input, catalogIds)
          : parseCourseList(input, catalogIds);
    setResult(parsed);
    setSelected(new Set(parsed.courses.map((_, i) => i)));
  };

  const applySelected = () => {
    if (!result) return;
    onApply(result.courses.filter((_, i) => selected.has(i)));
    onClose();
  };

  const applyAp = () => {
    const detected: DetectedCourse[] = [];
    for (const ap of TRANSFER_DATA.apCredit) {
      const score = apScores[ap.exam];
      if (!score) continue;
      const best = [...ap.scores]
        .filter((s) => score >= s.minScore)
        .sort((a, b) => b.minScore - a.minScore)[0];
      if (!best) continue;
      for (const courseId of best.creditCourseIds) {
        detected.push({
          courseId,
          units: undefined,
          status: "completed",
          creditType: "ap",
          sourceLine: `AP ${ap.exam} score ${score}`,
          matched: catalogIds.has(courseId),
        });
      }
    }
    onApply(detected);
    onClose();
  };

  const applyTransfer = () => {
    if (!transferForm.equivalent.trim()) return;
    onApply([
      {
        courseId: transferForm.equivalent.trim().toUpperCase(),
        status: "completed",
        creditType: "transfer",
        sourceLine: `${transferForm.school} ${transferForm.course} (${transferForm.status})`,
        matched: catalogIds.has(transferForm.equivalent.trim().toUpperCase()),
      },
    ]);
    onClose();
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: "dars", label: "Paste DARS audit" },
    { id: "list", label: "Paste course list" },
    { id: "file", label: "Upload CSV/JSON" },
    { id: "ap", label: "AP credit" },
    { id: "transfer", label: "Transfer credit" },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4">
      <div className="w-full max-w-3xl rounded-2xl bg-white p-5 shadow-xl">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-lg font-bold text-[#003b5c]">Import your courses</h2>
          <button onClick={onClose} className="rounded px-2 py-1 text-gray-500 hover:bg-gray-100" aria-label="Close import">
            ✕
          </button>
        </div>
        <p className="mb-3 text-sm text-gray-600">
          Everything is parsed <strong>in your browser</strong> — nothing is uploaded anywhere.
          If you paste your DARS audit, delete your name/UID lines first. We never ask for your
          UCLA login.
        </p>

        <div className="mb-4 flex flex-wrap gap-2">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setTab(t.id);
                setResult(null);
              }}
              className={`rounded-full px-3 py-1.5 text-sm font-medium ${
                tab === t.id ? "bg-[#2774ae] text-white" : "bg-gray-100 text-gray-700"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "dars" && (
          <div>
            <ol className="mb-2 list-decimal space-y-0.5 pl-5 text-sm text-gray-700">
              {(TRANSFER_DATA.darsAccess.steps.length > 0
                ? TRANSFER_DATA.darsAccess.steps
                : [
                    "Log in to MyUCLA and open Academics → Degree Audit (DARS).",
                    "Select all text on the audit page and copy it.",
                    "Paste it below (remove your name/UID first).",
                  ]
              ).map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={8}
              placeholder="Paste your DARS audit text here…"
              className="w-full rounded-lg border border-gray-300 p-3 font-mono text-xs"
            />
            <button
              onClick={() => runParse("dars", text)}
              className="mt-2 rounded-lg bg-[#2774ae] px-4 py-2 font-medium text-white"
            >
              Detect courses
            </button>
          </div>
        )}

        {tab === "list" && (
          <div>
            <p className="mb-2 text-sm text-gray-700">
              One per line or comma-separated, e.g. <code>CS 31 A</code>, <code>MATH 32B</code>,{" "}
              <code>PHYSICS 1A (in progress)</code>.
            </p>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={8}
              placeholder={"CS 31 A\nMATH 31A\nPHYSICS 1A"}
              className="w-full rounded-lg border border-gray-300 p-3 font-mono text-xs"
            />
            <button
              onClick={() => runParse("list", text)}
              className="mt-2 rounded-lg bg-[#2774ae] px-4 py-2 font-medium text-white"
            >
              Detect courses
            </button>
          </div>
        )}

        {tab === "file" && (
          <div>
            <p className="mb-2 text-sm text-gray-700">
              Upload a plan JSON exported from this tool, or a CSV with header{" "}
              <code>course,units,status,creditType</code>. You can also drag a file anywhere on
              the page.
            </p>
            <input
              type="file"
              accept=".csv,.json,.txt"
              className="text-sm"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const content = await file.text();
                runParse(file.name.endsWith(".csv") ? "csv" : "list", content);
              }}
            />
          </div>
        )}

        {tab === "ap" && (
          <div>
            {TRANSFER_DATA.apCredit.length === 0 ? (
              <p className="text-sm text-gray-700">
                AP credit chart data is still being verified — use the course-list tab for now
                (e.g. <code>MATH 31A AP</code>).
              </p>
            ) : (
              <>
                <div className="grid gap-2 sm:grid-cols-2">
                  {TRANSFER_DATA.apCredit.map((ap) => (
                    <label key={ap.exam} className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 py-2 text-sm">
                      <span>
                        AP {ap.exam}
                        {ap.unverified && <span className="ml-1 text-xs text-amber-600">(unverified)</span>}
                      </span>
                      <select
                        value={apScores[ap.exam] ?? 0}
                        onChange={(e) =>
                          setApScores({ ...apScores, [ap.exam]: Number(e.target.value) })
                        }
                        className="rounded border border-gray-300 px-1 py-0.5"
                      >
                        <option value={0}>—</option>
                        {[3, 4, 5].map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                <button onClick={applyAp} className="mt-3 rounded-lg bg-[#2774ae] px-4 py-2 font-medium text-white">
                  Add AP credit
                </button>
              </>
            )}
          </div>
        )}

        {tab === "transfer" && (
          <div className="space-y-2 text-sm">
            <p className="text-gray-700">
              Map a course from another school to its UCLA equivalent. Check articulation on{" "}
              <a className="text-[#2774ae] underline" href="https://assist.org" target="_blank" rel="noreferrer">
                ASSIST
              </a>{" "}
              or Transferology; if it isn&apos;t articulated, Samueli requires a course evaluation
              request with a syllabus before it can count.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                placeholder="Sending school (e.g. De Anza College)"
                value={transferForm.school}
                onChange={(e) => setTransferForm({ ...transferForm, school: e.target.value })}
                className="rounded-lg border border-gray-300 px-3 py-2"
              />
              <input
                placeholder="Their course (e.g. MATH 1B)"
                value={transferForm.course}
                onChange={(e) => setTransferForm({ ...transferForm, course: e.target.value })}
                className="rounded-lg border border-gray-300 px-3 py-2"
              />
              <input
                placeholder="UCLA equivalent (e.g. MATH 31B)"
                value={transferForm.equivalent}
                onChange={(e) => setTransferForm({ ...transferForm, equivalent: e.target.value })}
                className="rounded-lg border border-gray-300 px-3 py-2"
              />
              <select
                value={transferForm.status}
                onChange={(e) => setTransferForm({ ...transferForm, status: e.target.value })}
                className="rounded-lg border border-gray-300 px-3 py-2"
              >
                <option value="articulated">Articulated (ASSIST)</option>
                <option value="needs-evaluation">Needs course evaluation</option>
                <option value="unknown">Unknown</option>
              </select>
            </div>
            <button onClick={applyTransfer} className="rounded-lg bg-[#2774ae] px-4 py-2 font-medium text-white">
              Add transfer course
            </button>
          </div>
        )}

        {result && (
          <div className="mt-4 rounded-xl border border-gray-200 p-3">
            <h3 className="mb-1 font-semibold">
              Review before applying — {result.courses.length} course(s) detected
              {result.totalUnitsEarned !== null &&
                `, ~${result.totalUnitsEarned} total units mentioned`}
            </h3>
            {result.warnings.map((w, i) => (
              <p key={i} className="text-sm text-amber-700">
                ⚠ {w}
              </p>
            ))}
            <div className="mt-2 max-h-64 space-y-1 overflow-y-auto">
              {result.courses.map((c, i) => (
                <label key={i} className="flex items-start gap-2 rounded bg-gray-50 px-2 py-1.5 text-sm">
                  <input
                    type="checkbox"
                    checked={selected.has(i)}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(i);
                      else next.delete(i);
                      setSelected(next);
                    }}
                    className="mt-1"
                  />
                  <span>
                    <strong>{c.courseId}</strong>
                    {c.grade && ` · grade ${c.grade}`}
                    {c.units !== undefined && ` · ${c.units} units`}
                    {` · ${c.status} · ${c.creditType}`}
                    {!c.matched && <span className="text-amber-600"> · not in major catalog</span>}
                    <span className="block truncate text-xs text-gray-500">{c.sourceLine}</span>
                  </span>
                </label>
              ))}
            </div>
            <button
              onClick={applySelected}
              disabled={selected.size === 0}
              className="mt-3 rounded-lg bg-[#003b5c] px-4 py-2 font-medium text-white disabled:opacity-40"
            >
              Add {selected.size} course(s) to my plan
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
