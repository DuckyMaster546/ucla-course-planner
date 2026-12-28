"use client";

import { useEffect, useRef, useState } from "react";

export const MCP_URL = "https://ucla-course-planner.vercel.app/mcp";

export const STARTER_PROMPT =
  "Plan my UCLA CSE degree starting Fall 2026 with AP Calc BC and CS 31 done, and compare adding a Data Science Engineering minor.";

type AppId = "claude" | "chatgpt" | "gemini" | "grok" | "cursor";

const APPS: { id: AppId; label: string; eligibility: string; steps: string[] }[] = [
  {
    id: "claude",
    label: "Claude",
    eligibility: "claude.ai and Claude Desktop, all plans.",
    steps: [
      "Open Customize → Connectors → Add custom connector.",
      "Paste the MCP URL above and save.",
      "Enable the connector from a chat's connector menu.",
    ],
  },
  {
    id: "chatgpt",
    label: "ChatGPT",
    eligibility:
      "Paid plans (Plus/Pro/Business/Enterprise/Education). Custom MCP servers may need Developer Mode or a workspace admin to enable them.",
    steps: [
      "Open Settings → Connectors (or Plugins) → Add custom MCP server.",
      "Paste the MCP URL above and save.",
      "Turn the connector on in a chat.",
    ],
  },
  {
    id: "gemini",
    label: "Gemini",
    eligibility: "US, personal accounts, 18+ (as of Dec 2026).",
    steps: [
      "Open Settings → Connected Apps → add custom app / MCP server.",
      "Paste the MCP URL above and save.",
    ],
  },
  {
    id: "grok",
    label: "Grok",
    eligibility: "grok.com.",
    steps: ["Go to grok.com/connectors → Custom.", "Add the MCP URL above and save."],
  },
  {
    id: "cursor",
    label: "Cursor",
    eligibility: "Cursor can connect to the remote URL directly, or run the local stdio server.",
    steps: [
      "Open Cursor's MCP settings and add a server with the URL above, e.g. { \"mcpServers\": { \"ucla-course-planner\": { \"url\": \"" +
        MCP_URL +
        "\" } } }.",
      "Or, for the local stdio server: clone the repo, run npm install, and point the command at packages/mcp-server/src/stdio.ts with npx tsx.",
    ],
  },
];

function CopyButton({ text, label, idle }: { text: string; label: string; idle: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
  }, []);

  const copy = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      // Fallback for browsers without async clipboard access.
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      document.body.removeChild(ta);
    }
    if (ok) {
      setCopied(true);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={label}
      className="shrink-0 rounded-lg bg-[#2774ae] px-3 py-2 text-sm font-semibold text-white hover:bg-[#1f5f8f]"
    >
      <span aria-live="polite">{copied ? "Copied!" : idle}</span>
    </button>
  );
}

export default function ConnectAiModal({ onClose }: { onClose: () => void }) {
  const [app, setApp] = useState<AppId>("claude");
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const current = APPS.find((a) => a.id === app) ?? APPS[0];

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => prev?.focus?.();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const lastEl = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          lastEl.focus();
        } else if (!e.shiftKey && document.activeElement === lastEl) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="no-print fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/50 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-ai-title"
        className="my-4 w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="mb-1 flex items-start justify-between gap-3">
          <h2 id="connect-ai-title" className="text-xl font-extrabold text-[#003b5c]">
            Connect your AI
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close Connect your AI"
            className="rounded px-2 py-1 text-gray-500 hover:bg-gray-100"
          >
            ✕
          </button>
        </div>
        <p className="mb-4 text-sm text-gray-600">
          Plan your Samueli degree inside Claude, ChatGPT, Gemini, Grok, or Cursor. No login and no
          API key needed — the server is stateless, so your plan is passed per request and never
          stored.
        </p>

        <label htmlFor="mcp-url" className="text-sm font-semibold text-[#003b5c]">
          MCP server URL
        </label>
        <div className="mt-1 flex flex-col gap-2 sm:flex-row">
          <input
            id="mcp-url"
            readOnly
            value={MCP_URL}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 font-mono text-sm"
          />
          <CopyButton text={MCP_URL} label="Copy MCP URL" idle="Copy URL" />
        </div>

        <div className="mt-5">
          <div role="tablist" aria-label="AI app setup instructions" className="flex flex-wrap gap-1.5">
            {APPS.map((a) => (
              <button
                key={a.id}
                type="button"
                role="tab"
                id={`ai-tab-${a.id}`}
                aria-selected={app === a.id}
                aria-controls="ai-tab-panel"
                tabIndex={app === a.id ? 0 : -1}
                onClick={() => setApp(a.id)}
                onKeyDown={(e) => {
                  const idx = APPS.findIndex((x) => x.id === app);
                  let next = idx;
                  if (e.key === "ArrowRight") next = (idx + 1) % APPS.length;
                  else if (e.key === "ArrowLeft") next = (idx - 1 + APPS.length) % APPS.length;
                  else if (e.key === "Home") next = 0;
                  else if (e.key === "End") next = APPS.length - 1;
                  else return;
                  e.preventDefault();
                  setApp(APPS[next].id);
                  document.getElementById(`ai-tab-${APPS[next].id}`)?.focus();
                }}
                className={`rounded-full px-3 py-1.5 text-sm font-medium ${
                  app === a.id ? "bg-[#003b5c] text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                {a.label}
              </button>
            ))}
          </div>
          <div
            role="tabpanel"
            id="ai-tab-panel"
            aria-labelledby={`ai-tab-${current.id}`}
            className="mt-3 rounded-xl border border-gray-200 bg-gray-50 p-4 text-sm"
          >
            <p className="mb-2 text-gray-600">{current.eligibility}</p>
            <ol className="list-decimal space-y-1 pl-5 text-gray-800">
              {current.steps.map((s) => (
                <li key={s} className="break-words">
                  {s}
                </li>
              ))}
            </ol>
          </div>
          <p className="mt-2 text-xs text-gray-500">
            Connector menus change often (steps current as of Dec 2026). See the{" "}
            <a
              href="https://github.com/DuckyMaster546/ucla-course-planner/blob/main/docs/connect-your-ai.md"
              target="_blank"
              rel="noreferrer"
              className="text-[#2774ae] underline"
            >
              full connection guide
            </a>
            .
          </p>
        </div>

        <div className="mt-5">
          <p className="text-sm font-semibold text-[#003b5c]">Try this starter prompt</p>
          <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:items-start">
            <p className="w-full rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 text-sm text-gray-800">
              “{STARTER_PROMPT}”
            </p>
            <CopyButton text={STARTER_PROMPT} label="Copy starter prompt" idle="Copy prompt" />
          </div>
        </div>

        <p className="mt-5 text-xs text-gray-500">
          Remove your name and UID from any DARS paste before sharing it with an AI app. Unofficial
          tool — not affiliated with UCLA; verify plans in DARS and with a Samueli adviser.
        </p>
      </div>
    </div>
  );
}
