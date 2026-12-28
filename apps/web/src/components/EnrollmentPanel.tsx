"use client";

import { useEffect, useMemo, useState } from "react";
import { termLabel, type Scenario } from "@ucla-course-planner/core";

/**
 * Enrollment planning: appointment countdown, pass-time checklist, and
 * per-quarter backup-course slots.
 *
 * NOTE: live seat counts are explicitly deferred to a future version —
 * nothing here fetches or fakes seat availability. Students check seats
 * in the UCLA Schedule of Classes (linked below).
 */

const APPOINTMENT_KEY = "ucla-course-planner-enrollment-appointment-v1";
const CHECKLIST_KEY = "ucla-course-planner-enrollment-checklist-v1";

const SOC_URL = "https://sa.ucla.edu/ro/Public/SOC";

const CHECKLIST: { id: string; label: string; detail?: string }[] = [
  {
    id: "appointment",
    label: "Find your enrollment appointment in MyUCLA",
    detail: "Classes → Enrollment Appointments. Note both your first-pass and second-pass times.",
  },
  {
    id: "holds",
    label: "Clear any holds",
    detail: "A hold can block enrollment entirely — check MyUCLA before your pass opens.",
  },
  {
    id: "first-pass",
    label: "Pick your first-pass courses",
    detail:
      "First pass has a unit cap (check your limit in MyUCLA) — spend it on the classes that fill fastest or unlock prerequisite chains.",
  },
  {
    id: "second-pass",
    label: "Plan second pass + waitlists",
    detail: "Decide in advance what you'll add, swap, or waitlist so you're not improvising.",
  },
  {
    id: "restrictions",
    label: "Check requisites & enrollment restrictions",
    detail:
      "In the Schedule of Classes, open each lecture to confirm prerequisites, major restrictions, and discussion/lab pairing.",
  },
  {
    id: "finals",
    label: "Check final-exam times for conflicts",
    detail:
      "Two finals at the same time (or back-to-back marathons) are a classic trap — see the final-exam note below.",
  },
  {
    id: "backups",
    label: "Line up a backup for every must-have course",
    detail: "Add backup slots below so a full class doesn't wreck the quarter.",
  },
  {
    id: "fees",
    label: "Confirm fees / UCSHIP waiver deadlines",
    detail: "Enrollment isn't finished until billing is — check BruinBill for due dates.",
  },
];

function formatCountdown(ms: number): string {
  if (ms <= 0) return "Your appointment time has arrived (or passed) — good luck!";
  const minutes = Math.floor(ms / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return `${days} day${days === 1 ? "" : "s"}, ${hours}h ${mins}m to go`;
  if (hours > 0) return `${hours}h ${mins}m to go`;
  return `${mins} minute${mins === 1 ? "" : "s"} to go`;
}

export default function EnrollmentPanel({
  scenario,
  onAddBackup,
  onRemoveBackup,
}: {
  scenario: Scenario;
  onAddBackup: (termId: string, label: string) => void;
  onRemoveBackup: (termId: string, entryUid: string) => void;
}) {
  const [appointment, setAppointment] = useState("");
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [now, setNow] = useState(() => Date.now());
  const [backupTermId, setBackupTermId] = useState("");
  const [backupLabel, setBackupLabel] = useState("");

  useEffect(() => {
    setAppointment(window.localStorage.getItem(APPOINTMENT_KEY) ?? "");
    try {
      setDone(JSON.parse(window.localStorage.getItem(CHECKLIST_KEY) ?? "{}") as Record<string, boolean>);
    } catch {
      setDone({});
    }
  }, []);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);

  const plannableTerms = useMemo(
    () => scenario.terms.filter((t) => t.note !== "prior-credit"),
    [scenario],
  );
  const backups = useMemo(
    () =>
      plannableTerms.flatMap((term) =>
        term.entries
          .filter((e) => e.placeholderLabel?.startsWith("Backup:"))
          .map((entry) => ({ term, entry })),
      ),
    [plannableTerms],
  );

  const appointmentMs = appointment ? new Date(appointment).getTime() : NaN;
  const doneCount = CHECKLIST.filter((c) => done[c.id]).length;

  const saveAppointment = (value: string) => {
    setAppointment(value);
    if (value) window.localStorage.setItem(APPOINTMENT_KEY, value);
    else window.localStorage.removeItem(APPOINTMENT_KEY);
  };

  const toggle = (id: string, checked: boolean) => {
    const next = { ...done, [id]: checked };
    setDone(next);
    window.localStorage.setItem(CHECKLIST_KEY, JSON.stringify(next));
  };

  const addBackup = () => {
    const label = backupLabel.trim();
    const termId = backupTermId || plannableTerms[0]?.id;
    if (!label || !termId) return;
    onAddBackup(termId, label);
    setBackupLabel("");
  };

  return (
    <section
      className="no-print mb-4 rounded-2xl bg-white p-4 shadow-sm"
      aria-label="Enrollment planning"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-bold text-[#003b5c]">Enrollment planning</h2>
        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
          Live seat counts: coming in a future version
        </span>
      </div>
      <p className="mt-1 text-sm text-gray-600">
        Plan your pass times and backups here. For current seats, sections, and instructors, use
        the official{" "}
        <a href={SOC_URL} target="_blank" rel="noreferrer noopener" className="text-[#2774ae] underline">
          UCLA Schedule of Classes ↗
        </a>{" "}
        — this planner doesn&apos;t show live availability yet.
      </p>

      <div className="mt-4 grid gap-5 lg:grid-cols-3">
        {/* Appointment + countdown */}
        <div>
          <h3 className="mb-2 text-sm font-semibold text-[#003b5c]">Your appointment</h3>
          <label className="block text-xs font-medium text-gray-600">
            Enrollment appointment date &amp; time
            <input
              type="datetime-local"
              value={appointment}
              onChange={(e) => saveAppointment(e.target.value)}
              className="mt-1 w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
              aria-describedby="appointment-countdown"
            />
          </label>
          <p id="appointment-countdown" role="timer" className="mt-2 text-sm font-medium text-[#003b5c]">
            {Number.isNaN(appointmentMs)
              ? "Enter your first-pass time (from MyUCLA) to start the countdown. Saved only in this browser."
              : formatCountdown(appointmentMs - now)}
          </p>
          {appointment && (
            <button
              onClick={() => saveAppointment("")}
              className="mt-1 text-xs font-medium text-[#2774ae] hover:underline"
            >
              Clear appointment
            </button>
          )}
          <div className="mt-3 rounded-lg bg-blue-50 px-3 py-2 text-sm text-[#003b5c]">
            <strong>Final-exam conflicts:</strong> before you enroll, open each course in the{" "}
            <a href={SOC_URL} target="_blank" rel="noreferrer noopener" className="underline">
              Schedule of Classes ↗
            </a>{" "}
            and note its final-exam day/time. Overlapping finals usually can&apos;t both be taken,
            and three finals in one day is brutal even when allowed — swap a section or use a
            backup course instead.
          </div>
        </div>

        {/* Checklist */}
        <div>
          <h3 className="mb-2 text-sm font-semibold text-[#003b5c]">
            Pass-time checklist{" "}
            <span className="font-normal text-gray-500">
              ({doneCount}/{CHECKLIST.length})
            </span>
          </h3>
          <ul className="space-y-2">
            {CHECKLIST.map((item) => (
              <li key={item.id} className="text-sm">
                <label className="flex cursor-pointer items-start gap-2">
                  <input
                    type="checkbox"
                    checked={!!done[item.id]}
                    onChange={(e) => toggle(item.id, e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[#2774ae]"
                  />
                  <span>
                    <span className={done[item.id] ? "text-gray-400 line-through" : ""}>
                      {item.label}
                    </span>
                    {item.detail && (
                      <span className="block text-xs text-gray-500">{item.detail}</span>
                    )}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </div>

        {/* Backup slots */}
        <div>
          <h3 className="mb-2 text-sm font-semibold text-[#003b5c]">Backup courses</h3>
          <p className="mb-2 text-xs text-gray-500">
            Backups are 0-unit placeholder slots on your board (labeled “Backup: …”) so they
            don&apos;t inflate your unit count. If your first choice fills, swap the real course
            in.
          </p>
          <label className="mb-2 block text-xs font-medium text-gray-600">
            Quarter
            <select
              value={backupTermId || plannableTerms[0]?.id || ""}
              onChange={(e) => setBackupTermId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
              aria-label="Quarter for the backup course"
            >
              {plannableTerms.map((t) => (
                <option key={t.id} value={t.id}>
                  {termLabel(t)}
                </option>
              ))}
            </select>
          </label>
          <label className="mb-2 block text-xs font-medium text-gray-600">
            Backup course
            <input
              value={backupLabel}
              onChange={(e) => setBackupLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addBackup();
                }
              }}
              placeholder="e.g. CS 180"
              className="mt-1 w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
            />
          </label>
          <button
            onClick={addBackup}
            disabled={!backupLabel.trim()}
            className="rounded-lg bg-[#2774ae] px-3 py-2 text-sm font-semibold text-white hover:bg-[#003b5c] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Add backup slot
          </button>
          {backups.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm" aria-label="Your backup slots">
              {backups.map(({ term, entry }) => (
                <li
                  key={entry.uid}
                  className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 px-2 py-1.5"
                >
                  <span>
                    {entry.placeholderLabel}{" "}
                    <span className="text-xs text-gray-500">· {termLabel(term)}</span>
                  </span>
                  <button
                    onClick={() => onRemoveBackup(term.id, entry.uid)}
                    aria-label={`Remove ${entry.placeholderLabel} from ${termLabel(term)}`}
                    className="rounded px-1 text-gray-500 hover:bg-gray-200"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
