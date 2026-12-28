"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export const TOUR_SEEN_KEY = "ucla-planner-tour-seen-v1";

type TourStep = {
  title: string;
  body: ReactNode;
};

export default function OnboardingTour({
  onClose,
  onConnectAi,
  escapeDisabled = false,
}: {
  onClose: () => void;
  onConnectAi: () => void;
  /** True while another modal (e.g. Connect your AI) is open on top. */
  escapeDisabled?: boolean;
}) {
  const [step, setStep] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  const steps: TourStep[] = [
    {
      title: "Build & move quarters",
      body: (
        <p>
          Drag courses between quarters — or use the <strong>Move to quarter</strong> menu on each
          course on mobile or with a keyboard. Prereq, unit-cap, and seasonal checks update live as
          you go, with plain-language warnings and suggested fixes.
        </p>
      ),
    },
    {
      title: "Import your progress",
      body: (
        <p>
          Click <strong>⬆ Import my courses</strong> to paste a DARS audit, a freeform course list,
          AP scores, or transfer courses. Everything is parsed 100% in your browser, and it never
          asks for your UCLA login.
        </p>
      ),
    },
    {
      title: "Compare what-if scenarios",
      body: (
        <p>
          Use <strong>+ Duplicate as what-if</strong> or a 1-click what-if (add a minor, study
          abroad, internship quarter, switch major), then <strong>Compare scenarios</strong> to see
          graduation terms side-by-side.
        </p>
      ),
    },
    {
      title: "Share, export, or connect your AI",
      body: (
        <div className="space-y-3">
          <p>
            Use <strong>Share link</strong> to copy a shareable URL, <strong>Export JSON</strong> or{" "}
            <strong>Print</strong> to save your plan, or connect Claude, ChatGPT, Gemini, or Grok
            directly through the live MCP endpoint.
          </p>
          <button
            type="button"
            onClick={onConnectAi}
            className="rounded-lg bg-[#ffd100] px-3 py-2 text-sm font-semibold text-[#003b5c] hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2774ae]"
          >
            🔌 Connect your AI
          </button>
        </div>
      ),
    },
  ];

  const last = step === steps.length - 1;

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !escapeDisabled) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, escapeDisabled]);

  return (
    <div className="no-print pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center p-3 sm:justify-end sm:p-5">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        tabIndex={-1}
        className="pointer-events-auto w-full max-w-md rounded-2xl border border-gray-200 bg-white p-5 shadow-2xl outline-none"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#2774ae]">
            Quick-start tour · Step {step + 1} of {steps.length}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tour"
            className="rounded px-2 py-1 text-gray-500 hover:bg-gray-100"
          >
            ✕
          </button>
        </div>
        <h2 id="tour-title" className="text-lg font-extrabold text-[#003b5c]">
          {steps[step].title}
        </h2>
        <div id="tour-body" className="mt-1 text-sm text-gray-700" aria-live="polite">
          {steps[step].body}
        </div>

        <div className="mt-4 flex items-center gap-1.5" aria-hidden="true">
          {steps.map((s, i) => (
            <span
              key={s.title}
              className={`h-1.5 rounded-full transition-all ${
                i === step ? "w-6 bg-[#2774ae]" : "w-1.5 bg-gray-300"
              }`}
            />
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1.5 text-sm font-medium text-gray-500 hover:bg-gray-100"
          >
            Skip tour
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              disabled={step === 0}
              className="rounded-lg bg-gray-100 px-3 py-1.5 text-sm font-medium hover:bg-gray-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Back
            </button>
            <button
              ref={nextRef}
              type="button"
              onClick={() => (last ? onClose() : setStep((s) => s + 1))}
              className="rounded-lg bg-[#2774ae] px-4 py-1.5 text-sm font-semibold text-white hover:bg-[#1f5f8f]"
            >
              {last ? "Done" : "Next"}
            </button>
          </div>
        </div>
        <p className="mt-3 text-[11px] text-gray-400">
          Unofficial tool — verify in DARS and with a Samueli adviser. Reopen anytime with “? Tour”.
        </p>
      </div>
    </div>
  );
}
