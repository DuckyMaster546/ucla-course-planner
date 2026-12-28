"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  parseCourseList,
  parseCsv,
  parseDarsText,
  parseUnofficialTranscript,
  type DetectedCourse,
  type ImportResult,
  type Major,
  type TranscriptCourse,
  type TranscriptImportResult,
} from "@ucla-course-planner/core";
import { extractPdfText, PdfReadError } from "@/lib/pdfText";
import { TRANSFER_DATA } from "@/lib/data";

type Tab = "dars" | "list" | "file" | "transcript" | "ap" | "transfer";

/** A file dropped on the page (or picked elsewhere) to open straight into review. */
export interface PendingImportFile {
  file: File;
  /** Changes every drop so the same file can be dropped twice. */
  nonce: number;
}

const SCANNED_PDF_MESSAGE =
  "This PDF has no selectable text — it looks like a scanned image. Download the text-based Unofficial Transcript PDF from MyUCLA (Academics → Academic Profile → Transcript - Unofficial → Print / Save as PDF), or copy the transcript text and paste it below.";

function isPdf(file: File): boolean {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

/** Does this text look like a UCLA transcript rather than a plain course list? */
export function looksLikeTranscript(text: string): boolean {
  if (/unofficial\s+transcript|\btranscript\b/i.test(text) && /\b(fall|winter|spring|summer)\b/i.test(text)) return true;
  const headings = text
    .split(/\r?\n/)
    .filter((l) => /^\s*((fall|winter|spring|summer)(\s+(quarter|session(\s+[a-d])?))?\s+\d{2,4}|\d{2}[fws])\s*$/i.test(l));
  return headings.length >= 1 && /\b\d\.\d{2,3}\b|\bGPA\b/.test(text);
}

export default function ImportPanel({
  major,
  onApply,
  onClose,
  pendingFile,
}: {
  major: Major;
  onApply: (courses: DetectedCourse[]) => void;
  onClose: () => void;
  pendingFile?: PendingImportFile | null;
}) {
  const [tab, setTab] = useState<Tab>(pendingFile ? "transcript" : "dars");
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

  // Transcript tab state. Raw transcript text lives only in component state —
  // never in localStorage, the URL, or any request.
  const [transcriptText, setTranscriptText] = useState("");
  const [transcriptResult, setTranscriptResult] = useState<TranscriptImportResult | null>(null);
  const [transcriptSelected, setTranscriptSelected] = useState<Set<number>>(new Set());
  const [transcriptMessage, setTranscriptMessage] = useState<string | null>(null);
  const [transcriptBusy, setTranscriptBusy] = useState(false);
  const [transcriptSource, setTranscriptSource] = useState<string | null>(null);
  const transcriptFileRef = useRef<HTMLInputElement>(null);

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

  const runTranscriptParse = (input: string, source: string | null) => {
    const parsed = parseUnofficialTranscript(input, catalogIds);
    setTranscriptResult(parsed);
    setTranscriptSource(source);
    // Leave no-credit attempts (W / NP / U / F) unchecked by default.
    setTranscriptSelected(
      new Set(
        parsed.courses
          .map((c, i) => (c.earnsCredit || c.transcriptStatus === "in-progress" ? i : -1))
          .filter((i) => i >= 0),
      ),
    );
  };

  const handleTranscriptFile = async (file: File) => {
    setTranscriptMessage(null);
    setTranscriptResult(null);
    setTranscriptBusy(true);
    try {
      if (isPdf(file)) {
        const extracted = await extractPdfText(file);
        if (!extracted.hasText) {
          setTranscriptMessage(SCANNED_PDF_MESSAGE);
          return;
        }
        setTranscriptText("");
        runTranscriptParse(extracted.text, `${file.name} (${extracted.pages} page${extracted.pages === 1 ? "" : "s"})`);
      } else {
        const content = await file.text();
        setTranscriptText(content);
        runTranscriptParse(content, file.name);
      }
    } catch (err) {
      setTranscriptMessage(
        err instanceof PdfReadError
          ? err.message
          : "Couldn't read that file in your browser. Try pasting the transcript text instead.",
      );
    } finally {
      setTranscriptBusy(false);
    }
  };

  useEffect(() => {
    if (!pendingFile) return;
    setTab("transcript");
    void handleTranscriptFile(pendingFile.file);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingFile?.nonce]);

  const applyTranscript = () => {
    if (!transcriptResult) return;
    const chosen: DetectedCourse[] = transcriptResult.courses
      .filter((_, i) => transcriptSelected.has(i))
      .map((c: TranscriptCourse) => ({
        ...c,
        // No-credit attempts never become completed credit, even if checked.
        status: c.earnsCredit || c.transcriptStatus === "in-progress" ? c.status : "planned",
      }))
      .filter((c) => c.status !== "planned");
    onApply(chosen);
    setTranscriptText("");
    setTranscriptResult(null);
    onClose();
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
    { id: "transcript", label: "Unofficial Transcript (PDF)" },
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

        {tab === "transcript" && (
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              const f = e.dataTransfer.files?.[0];
              if (f) {
                e.preventDefault();
                e.stopPropagation();
                void handleTranscriptFile(f);
              }
            }}
          >
            <div className="mb-3 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-900">
              🔒 Parsed <strong>100% in your browser</strong> — your transcript PDF never leaves your
              device. Name/UID lines are ignored, and the raw transcript text is never saved.
            </div>
            <ol className="mb-2 list-decimal space-y-0.5 pl-5 text-sm text-gray-700">
              <li>In MyUCLA, open Academics → Academic Profile → Transcript - Unofficial.</li>
              <li>Print / Save as PDF (a text PDF, not a screenshot), or copy the page text.</li>
              <li>Upload the PDF or .txt here, or paste the text below, then review before adding.</li>
            </ol>
            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={transcriptFileRef}
                type="file"
                accept=".pdf,.txt,application/pdf,text/plain"
                aria-label="Upload unofficial transcript PDF or text file"
                className="text-sm"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleTranscriptFile(f);
                  e.target.value = "";
                }}
              />
              {transcriptBusy && <span className="text-sm text-gray-600">Reading in your browser…</span>}
            </div>
            <textarea
              value={transcriptText}
              onChange={(e) => setTranscriptText(e.target.value)}
              rows={6}
              placeholder="…or paste your unofficial transcript text here"
              aria-label="Paste unofficial transcript text"
              className="mt-2 w-full rounded-lg border border-gray-300 p-3 font-mono text-xs"
            />
            <button
              onClick={() => {
                setTranscriptMessage(null);
                runTranscriptParse(transcriptText, null);
              }}
              disabled={!transcriptText.trim()}
              className="mt-2 rounded-lg bg-[#2774ae] px-4 py-2 font-medium text-white disabled:opacity-40"
            >
              Detect courses
            </button>
            {transcriptMessage && (
              <p role="alert" className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                {transcriptMessage}
              </p>
            )}

            {transcriptResult && (
              <div className="mt-4 rounded-xl border border-gray-200 p-3" data-testid="transcript-review">
                <h3 className="mb-1 font-semibold">
                  Review before applying — {transcriptResult.courses.length} course(s) detected
                  {transcriptSource && <span className="font-normal text-gray-500"> from {transcriptSource}</span>}
                </h3>
                <p className="mb-1 text-sm text-gray-600">
                  {transcriptResult.cumulativeGpa !== null && (
                    <>Transcript cumulative GPA: <strong>{transcriptResult.cumulativeGpa.toFixed(3)}</strong></>
                  )}
                  {transcriptResult.gradedUnits !== null && <> · graded units: {transcriptResult.gradedUnits}</>}
                  {transcriptResult.cumulativeGpa !== null && " · shown for reference only, not saved"}
                </p>
                {transcriptResult.warnings.map((w, i) => (
                  <p key={i} className="text-sm text-amber-700">
                    ⚠ {w}
                  </p>
                ))}
                <div className="mt-2 max-h-72 overflow-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="text-xs uppercase text-gray-500">
                      <tr>
                        <th className="px-2 py-1">Add</th>
                        <th className="px-2 py-1">Course</th>
                        <th className="px-2 py-1">Term</th>
                        <th className="px-2 py-1">Units</th>
                        <th className="px-2 py-1">Grade</th>
                        <th className="px-2 py-1">Status</th>
                        <th className="px-2 py-1">Notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {transcriptResult.courses.map((c, i) => (
                        <tr key={i} className="border-t border-gray-100 align-top">
                          <td className="px-2 py-1.5">
                            <input
                              type="checkbox"
                              aria-label={`Include ${c.courseId}`}
                              checked={transcriptSelected.has(i)}
                              onChange={(e) => {
                                const next = new Set(transcriptSelected);
                                if (e.target.checked) next.add(i);
                                else next.delete(i);
                                setTranscriptSelected(next);
                              }}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <strong>{c.courseId}</strong>
                            {c.title && <span className="block text-xs text-gray-500">{c.title}</span>}
                            {!c.matched && <span className="block text-xs text-amber-600">not in major catalog</span>}
                          </td>
                          <td className="px-2 py-1.5 whitespace-nowrap">{c.term ?? "—"}</td>
                          <td className="px-2 py-1.5">{c.units ?? "—"}</td>
                          <td className="px-2 py-1.5">{c.grade ?? "—"}</td>
                          <td className="px-2 py-1.5 whitespace-nowrap">
                            {!c.earnsCredit && c.transcriptStatus !== "in-progress"
                              ? c.transcriptStatus === "withdrawn"
                                ? "withdrawn"
                                : "no credit"
                              : c.transcriptStatus}
                          </td>
                          <td className="px-2 py-1.5 text-xs text-gray-600">{c.notes?.join("; ") ?? ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button
                  onClick={applyTranscript}
                  disabled={transcriptSelected.size === 0}
                  className="mt-3 rounded-lg bg-[#003b5c] px-4 py-2 font-medium text-white disabled:opacity-40"
                >
                  Add selected transcript course(s) to my plan
                </button>
              </div>
            )}
          </div>
        )}

        {result && tab !== "transcript" && (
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
