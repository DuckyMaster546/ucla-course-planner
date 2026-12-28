import type { CreditType, EntryStatus } from "./types";
import { normalizeCourseId, type DetectedCourse, type ImportResult } from "./import";

/**
 * 100% client-side parser for UCLA "Transcript - Unofficial" text (copied
 * from the PDF or extracted from it in the browser). Nothing here touches
 * the network or storage. Personal-info lines (name, UID, DOB, SSN,
 * address, email, phone) are dropped before any parsing and never appear
 * in results, source lines, or warnings.
 */

/** What the transcript says about one course attempt. */
export type TranscriptCourseStatus =
  | "completed"
  | "in-progress"
  | "transfer"
  | "ap"
  | "withdrawn";

export interface TranscriptCourse extends DetectedCourse {
  /** Term the course was taken, e.g. "Fall 2025". Absent for AP/transfer blocks without a term. */
  term?: string;
  /** Transcript-level outcome (richer than `status`, which follows the plan model). */
  transcriptStatus: TranscriptCourseStatus;
  /** False for W / NP / U / F / incomplete attempts — they earn no credit. */
  earnsCredit: boolean;
  /** Per-course notes shown in the review table (retakes, no credit, …). */
  notes?: string[];
}

export interface TranscriptImportResult extends ImportResult {
  courses: TranscriptCourse[];
  cumulativeGpa: number | null;
  /** Graded (GPA) units from the cumulative totals, when printed. */
  gradedUnits: number | null;
  /** How many personal-info lines were ignored (their content is never returned). */
  ignoredPersonalInfoLines: number;
  /** Terms seen on the transcript, in order. */
  terms: string[];
}

const SEASON_BY_LETTER: Record<string, string> = { F: "Fall", W: "Winter", S: "Spring", "1": "Winter", "2": "Spring", "3": "Summer" };
const SEASONS = ["Fall", "Winter", "Spring", "Summer"];

function fullYear(y: string): number {
  if (y.length === 4) return parseInt(y, 10);
  const n = parseInt(y, 10);
  return n >= 70 ? 1900 + n : 2000 + n;
}

/** Recognize a quarter heading; returns "Fall 2025" style label or null. */
export function parseTranscriptTermHeading(line: string): string | null {
  const t = line.trim().replace(/[:\-–—]+$/, "").trim();
  if (t.length > 60) return null;
  let m = t.match(/^(FALL|WINTER|SPRING|SUMMER)(?:\s+(?:QUARTER|SESSION(?:\s+[A-D])?|QTR))?\s*,?\s*(\d{4}|\d{2})$/i);
  if (m) return `${cap(m[1])} ${fullYear(m[2])}`;
  m = t.match(/^(\d{4}|\d{2})\s+(FALL|WINTER|SPRING|SUMMER)(?:\s+(?:QUARTER|SESSION(?:\s+[A-D])?))?$/i);
  if (m) return `${cap(m[2])} ${fullYear(m[1])}`;
  // UCLA term codes: 25F, 26W, 26S (also 251/252/253 numeric quarter codes).
  m = t.match(/^(?:TERM\s*:?\s*)?(\d{2})([FWS123])$/i);
  if (m) return `${SEASON_BY_LETTER[m[2].toUpperCase()]} ${fullYear(m[1])}`;
  m = t.match(/^(?:TERM\s*:?\s*)?([FWS])(\d{2})$/i);
  if (m) return `${SEASON_BY_LETTER[m[1].toUpperCase()]} ${fullYear(m[2])}`;
  m = t.match(/^(\d{4})\s+(FALL|WINTER|SPRING|SUMMER)$/i);
  if (m) return `${cap(m[2])} ${fullYear(m[1])}`;
  return null;
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

function termOrder(term: string | undefined): number {
  if (!term) return -1;
  const [season, year] = term.split(" ");
  return parseInt(year, 10) * 10 + SEASONS.indexOf(season);
}

/** Lines that carry personal information and must be ignored entirely. */
const PII_RE =
  /\b(student\s*name|name\s*:|prepared\s+for|uid\b|student\s*(id|identification|number|no\.?)|id\s*(number|no\.?)\s*:|date\s+of\s+birth|birth\s*date|dob\b|ssn\b|social\s+security|address\b|e-?mail|phone|telephone|birthdate)/i;
const SSN_SHAPE_RE = /\b\d{3}-\d{2}-\d{4}\b/;
const UID_SHAPE_RE = /\b\d{9}\b/;

function isPiiLine(line: string): boolean {
  if (PII_RE.test(line) || SSN_SHAPE_RE.test(line)) return true;
  // A bare 9-digit number on a line with no course-like token is a UID.
  if (UID_SHAPE_RE.test(line) && !/[A-Za-z&]{2,}\s+(?:[MC]{1,2})?\d{1,3}[A-Z]{0,2}\b/.test(line)) return true;
  return false;
}

type Block = "ucla" | "transfer" | "ap" | "in-progress";

const TRANSFER_HEADER_RE =
  /^(TRANSFER\s+CREDIT|TRANSFER\s+COURSES|CREDIT\s+FROM|OTHER\s+(UC|INSTITUTION)|COURSES\s+TRANSFERRED)/i;
const AP_HEADER_RE = /^(ADVANCED\s+PLACEMENT|AP\s+CREDIT|AP\s+EXAM|CREDIT\s+BY\s+EXAM(INATION)?|EXAMINATION\s+CREDIT|INTERNATIONAL\s+BACCALAUREATE|IB\s+CREDIT)/i;
const IN_PROGRESS_HEADER_RE = /^(COURSES\s+)?IN[\s-]+PROGRESS|^CURRENT(LY)?\s+(TERM|ENROLL|QUARTER|COURSES)|^ENROLLED/i;
const END_BLOCK_RE = /^(END\s+OF|UCLA\s+CREDIT|INSTITUTION\s+CREDIT|BEGINNING\s+OF)/i;

const SUMMARY_RE =
  /^(TERM|CUM(ULATIVE)?|TOTAL|OVERALL|QUARTER|SESSION|GPA|UNITS|ATTEMPTED|PASSED|EARNED|POINTS|GRADE\s+POINTS|UC\s+GPA|UCLA\s+GPA|TRANSFER\s+TOTALS?|CAREER)\b.*\b(GPA|UNITS|TOTALS?|POINTS|ATT|PSD|ERN)\b|^(TERM|CUM|CUMULATIVE)\s+(GPA|TOTALS?|UNITS)\b/i;

const BOILERPLATE_RE =
  /^(UNIVERSITY\s+OF\s+CALIFORNIA|UCLA\b|LOS\s+ANGELES|UNOFFICIAL|OFFICIAL\s+TRANSCRIPT|TRANSCRIPT|ACADEMIC\s+(RECORD|TRANSCRIPT|PROFILE)|OFFICE\s+OF\s+THE\s+REGISTRAR|REGISTRAR|PAGE\s+\d|\d+\s+OF\s+\d+$|PRINTED|DATE\s+(PRINTED|ISSUED)|ISSUED|COURSE\s+(TITLE|NUMBER)|SUBJECT\s+(COURSE|NO)|TITLE\s+UNITS|UNITS\s+(ATT|ATM)|GRD\s+PTS|ATT\s+ERN|UNDERGRADUATE|GRADUATE|COLLEGE|SCHOOL|MAJOR|MINOR|DEGREE|PROGRAM|LEVEL|ADMIT|ENTRY|CATALOG|CONTINUED|RECORD\s+OF|HENRY\s+SAMUELI|--- |=== |\*\*\*|END\s+OF\s+(TRANSCRIPT|RECORD|UNOFFICIAL)|NO\s+ENTRIES|THIS\s+IS\s+NOT|NOT\s+AN\s+OFFICIAL|WWW\.|HTTPS?:)/i;

const GRADES = new Set([
  "A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "F",
  "P", "NP", "S", "U", "W", "IP", "I", "DR", "NR",
]);
const PASSING = new Set(["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "P", "S"]);
const NO_CREDIT = new Set(["F", "NP", "U", "W", "I", "DR", "NR"]);
const GRADE_POINTS: Record<string, number> = {
  "A+": 4.0, A: 4.0, "A-": 3.7, "B+": 3.3, B: 3.0, "B-": 2.7, "C+": 2.3, C: 2.0,
  "C-": 1.7, "D+": 1.3, D: 1.0, "D-": 0.7, P: 0, S: 0,
};

/** Transcript subject spellings -> planner subject ids (on top of normalizeCourseId aliases). */
const TRANSCRIPT_SUBJECT_ALIASES: Record<string, string> = {
  "COM SCI": "CS",
  "COMP SCI": "CS",
  "EC ENGR": "ECE",
  "EL ENGR": "ECE",
  "EE": "ECE",
  "MECH & AE": "MECH&AE",
  "MECH AE": "MECH&AE",
  "MECHANICAL ENGR": "MECH&AE",
  MAE: "MECH&AE",
  "C & EE": "C&EE",
  CEE: "C&EE",
  "CIVIL & ENV ENGR": "C&EE",
  "CH ENGR": "CH ENGR",
  "CHEM ENGR": "CH ENGR",
  "MAT SCI": "MAT SCI",
  "MAT SCI & ENGR": "MAT SCI",
  "BIOENGR": "BIOENGR",
  "BIO ENGR": "BIOENGR",
  "ENG COMP": "ENG COMP",
  ENGCOMP: "ENG COMP",
  "ENGR COMP": "ENG COMP",
  "MATH": "MATH",
  "PHYSICS": "PHYSICS",
  "PHYS": "PHYSICS",
  "CHEM": "CHEM",
  "LIF SCI": "LIFESCI",
  "LFSCI": "LIFESCI",
};

function normalizeSubject(subject: string): string {
  const s = subject.trim().replace(/\s+/g, " ").toUpperCase();
  if (TRANSCRIPT_SUBJECT_ALIASES[s]) return TRANSCRIPT_SUBJECT_ALIASES[s];
  const compact = s.replace(/\s*&\s*/g, "&");
  if (TRANSCRIPT_SUBJECT_ALIASES[compact]) return TRANSCRIPT_SUBJECT_ALIASES[compact];
  return normalizeCourseId(s, "").trim();
}

// Subject: 1-3 words of letters/& (registrar abbreviations are uppercase),
// then a course number with optional M/C prefix and letter suffix.
const COURSE_LINE_RE =
  /^\s*(?:\d{1,2}\s+)?([A-Za-z][A-Za-z&]*(?:\s*&\s*[A-Za-z]+)?(?:\s+[A-Za-z][A-Za-z&]*){0,2})\s+((?:CM|MC|M|C)?\d{1,4}[A-Za-z]{0,2})(?=\s|$|\d\.\d)(.*)$/;

interface Attempt {
  course: TranscriptCourse;
  order: number;
}

function parseCourseLine(
  line: string,
): { subject: string; number: string; title?: string; units?: number; grade?: string; inProgressText: boolean } | null {
  const m = line.match(COURSE_LINE_RE);
  if (!m) return null;
  const subjectRaw = m[1];
  // Subject words must be uppercase on transcripts; reject prose.
  if (subjectRaw !== subjectRaw.toUpperCase()) return null;
  const words = subjectRaw.split(/\s+/);
  const stop = new Set(["TERM", "CUM", "TOTAL", "GPA", "UNITS", "PAGE", "FALL", "WINTER", "SPRING", "SUMMER", "QUARTER", "AP", "IB", "TRANSFER", "CREDIT", "GRADE", "COURSE", "ATTEMPTED", "PASSED", "POINTS"]);
  if (words.some((w) => stop.has(w.replace(/&/g, "")))) return null;
  let rest = m[3] ?? "";
  const inProgressText = /\bIN[\s-]+PROGRESS\b|\bIP\b|\bENROLLED\b/i.test(rest);
  rest = rest.replace(/\bIN[\s-]+PROGRESS\b/gi, "  ");

  // Tokenize the remainder; find units (decimal like 4.0 or 4.00) and grade.
  const tokens = rest.split(/\s+/).filter(Boolean);
  let grade: string | undefined;
  let units: number | undefined;
  const titleTokens: string[] = [];
  let seenUnits = false;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const up = tok.toUpperCase().replace(/[*,()]/g, "");
    if (/^\d{1,2}\.\d{1,2}$/.test(tok)) {
      const v = parseFloat(tok);
      if (!seenUnits) {
        units = v;
        seenUnits = true;
      }
      // second decimal after units = units earned / grade points; ignore
      continue;
    }
    const nextIsUnits = /^\d{1,2}\.\d{1,2}$/.test(tokens[i + 1] ?? "");
    // "I" before the units column is a roman numeral in the title ("CALCULUS I 4.0").
    const romanInTitle = up === "I" && !seenUnits && nextIsUnits;
    if (!romanInTitle && GRADES.has(up) && (seenUnits || i === tokens.length - 1 || /^\d/.test(tokens[i + 1] ?? ""))) {
      // Prefer a grade that follows units; a trailing grade also counts.
      if (grade === undefined || seenUnits) grade = up;
      continue;
    }
    if (!seenUnits) titleTokens.push(tok);
  }
  // Units printed as integers ("4") right before a grade.
  if (units === undefined) {
    const idx = titleTokens.findIndex((t, i) => /^\d{1,2}$/.test(t) && i > 0 && i === titleTokens.length - 1);
    if (idx >= 0) {
      units = parseFloat(titleTokens[idx]);
      titleTokens.splice(idx, 1);
    }
  }
  let title = titleTokens.join(" ").replace(/\s+/g, " ").trim();
  title = title.replace(/^[\-–—:.]+|[\-–—:.]+$/g, "").trim();
  return {
    subject: subjectRaw,
    number: m[2].toUpperCase().replace(/^((?:CM|MC|M|C)?)0+(?=\d)/, "$1"),
    title: title.length >= 2 ? title : undefined,
    units,
    grade,
    inProgressText,
  };
}

function classify(
  grade: string | undefined,
  block: Block,
  inProgressText: boolean,
  currentTermNoGrades: boolean,
): { transcriptStatus: TranscriptCourseStatus; status: EntryStatus; creditType: CreditType; earnsCredit: boolean } {
  const creditType: CreditType = block === "ap" ? "ap" : block === "transfer" ? "transfer" : "ucla";
  if (grade === "W") return { transcriptStatus: "withdrawn", status: "planned", creditType, earnsCredit: false };
  if (grade && NO_CREDIT.has(grade)) return { transcriptStatus: "completed", status: "planned", creditType, earnsCredit: false };
  if (grade === "IP" || inProgressText) return { transcriptStatus: "in-progress", status: "in-progress", creditType, earnsCredit: false };
  if (grade && PASSING.has(grade)) {
    if (block === "ap") return { transcriptStatus: "ap", status: "completed", creditType, earnsCredit: true };
    if (block === "transfer") return { transcriptStatus: "transfer", status: "completed", creditType, earnsCredit: true };
    return { transcriptStatus: "completed", status: "completed", creditType, earnsCredit: true };
  }
  // Blank grade.
  if (block === "ap") return { transcriptStatus: "ap", status: "completed", creditType, earnsCredit: true };
  if (block === "transfer") return { transcriptStatus: "transfer", status: "completed", creditType, earnsCredit: true };
  if (block === "in-progress" || currentTermNoGrades || grade === undefined) {
    return { transcriptStatus: "in-progress", status: "in-progress", creditType, earnsCredit: false };
  }
  return { transcriptStatus: "in-progress", status: "in-progress", creditType, earnsCredit: false };
}

function extractCumulative(text: string): { gpa: number | null; gradedUnits: number | null } {
  let gpa: number | null = null;
  let gradedUnits: number | null = null;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\s+/g, " ");
    // "GPA UNITS 41.0" / "Graded units: 41" may sit on its own line.
    const guAny = line.match(/\b(?:GPA|GRADED)\s+UNITS\s*[:=]?\s*(\d{1,3}(?:\.\d{1,2})?)\s*$/i);
    if (guAny && gradedUnits === null && !/\bTERM\b/i.test(line)) gradedUnits = parseFloat(guAny[1]);
    if (!/\bCUM(ULATIVE)?\b/i.test(line)) continue;
    const g = line.match(/\bCUM(?:ULATIVE)?\b[^\d]{0,30}?GPA\s*[:=]?\s*(\d\.\d{1,3})/i) ??
      line.match(/\bCUM(?:ULATIVE)?\s+GPA\s*[:=]?\s*(\d\.\d{1,3})/i) ??
      line.match(/GPA\s*[:=]?\s*(\d\.\d{1,3})[^\n]*\bCUM/i);
    if (g && gpa === null) gpa = parseFloat(g[1]);
    // "CUM TOTALS  45.0  45.0  40.0  150.0  3.750" — graded units often the
    // third units column; look for an explicit "GPA UNITS" label first.
    const gu = line.match(/\bGPA\s+UNITS\s*[:=]?\s*(\d{1,3}(?:\.\d{1,2})?)/i) ??
      line.match(/\bGRADED\s+UNITS\s*[:=]?\s*(\d{1,3}(?:\.\d{1,2})?)/i);
    if (gu && gradedUnits === null) gradedUnits = parseFloat(gu[1]);
    if (gpa === null) {
      // Cumulative line ending in a GPA value.
      const tail = line.match(/\bCUM(?:ULATIVE)?\b.*?(\d\.\d{2,3})\s*$/i);
      if (tail) gpa = parseFloat(tail[1]);
    }
  }
  // Column header form: "CUMULATIVE" on one line, values on the next.
  if (gpa === null) {
    const m = text.match(/CUMULATIVE\s+GPA[\s\S]{0,40}?(\d\.\d{2,3})/i);
    if (m) gpa = parseFloat(m[1]);
  }
  if (gpa !== null && (gpa < 0 || gpa > 4.5)) gpa = null;
  return { gpa, gradedUnits };
}

/**
 * Parse UCLA unofficial transcript text. Pure function; safe to run in the
 * browser. Personal-info lines are ignored and never echoed back.
 */
export function parseUnofficialTranscript(
  rawText: string,
  catalogIds: Set<string> = new Set(),
): TranscriptImportResult {
  const warnings: string[] = [];
  const text = typeof rawText === "string" ? rawText.replace(/^\uFEFF/, "").replace(/\u00A0/g, " ") : "";
  const attempts: Attempt[] = [];
  const terms: string[] = [];
  let ignoredPersonalInfoLines = 0;
  let unrecognized = 0;
  const unrecognizedSamples: string[] = [];
  let order = 0;

  let term: string | undefined;
  let block: Block = "ucla";
  let sawTranscriptMarker = false;

  const rawLines = text.split(/\r?\n|\f/);
  // Pre-scan: terms whose course rows all lack grades are "current" terms.
  interface Row { line: string; term?: string; block: Block }
  const rows: Row[] = [];

  for (const rawLine of rawLines) {
    const line = rawLine.replace(/\t/g, "  ").replace(/\s+$/g, "");
    const trimmed = line.trim().replace(/\s+/g, " ");
    if (!trimmed) continue;
    if (/UNOFFICIAL|TRANSCRIPT/i.test(trimmed)) sawTranscriptMarker = true;
    if (isPiiLine(trimmed)) {
      ignoredPersonalInfoLines++;
      continue;
    }
    const heading = parseTranscriptTermHeading(trimmed);
    if (heading) {
      term = heading;
      block = "ucla";
      if (!terms.includes(heading)) terms.push(heading);
      continue;
    }
    if (AP_HEADER_RE.test(trimmed)) { block = "ap"; continue; }
    if (TRANSFER_HEADER_RE.test(trimmed)) { block = "transfer"; continue; }
    if (IN_PROGRESS_HEADER_RE.test(trimmed)) { block = "in-progress"; continue; }
    if (END_BLOCK_RE.test(trimmed)) { block = "ucla"; continue; }
    if (SUMMARY_RE.test(trimmed)) continue;
    if (/\bCUM(ULATIVE)?\b.*\bGPA\b|\bGPA\b.*\bCUM/i.test(trimmed)) continue;

    const parsed = parseCourseLine(trimmed);
    if (parsed) {
      rows.push({ line: trimmed, term, block });
      continue;
    }
    if (BOILERPLATE_RE.test(trimmed)) continue;
    unrecognized++;
    if (unrecognizedSamples.length < 5) unrecognizedSamples.push(trimmed.slice(0, 60));
  }

  // A term is "current" (blank grades = in progress) when none of its UCLA rows have a grade.
  const termHasGrade = new Map<string, boolean>();
  for (const r of rows) {
    const p = parseCourseLine(r.line)!;
    const key = r.term ?? "";
    termHasGrade.set(key, (termHasGrade.get(key) ?? false) || (p.grade !== undefined && p.grade !== "IP"));
  }
  const latestTerm = terms.length ? terms[terms.length - 1] : undefined;

  for (const r of rows) {
    const p = parseCourseLine(r.line)!;
    const subject = normalizeSubject(p.subject);
    const courseId = `${subject} ${p.number}`;
    const key = r.term ?? "";
    const currentTermNoGrades =
      r.block === "ucla" && !(termHasGrade.get(key) ?? false) && (r.term === latestTerm || r.term === undefined);
    const c = classify(p.grade, r.block, p.inProgressText, currentTermNoGrades && p.grade === undefined);
    const notes: string[] = [];
    if (p.grade === "W") notes.push("Withdrawn (W) — earns no credit");
    else if (p.grade && NO_CREDIT.has(p.grade)) notes.push(`Grade ${p.grade} — earns no credit`);
    if (c.transcriptStatus === "in-progress") notes.push("In progress");
    if ((r.block === "ap" || r.block === "transfer") && p.grade === undefined) {
      notes.push(r.block === "ap" ? "AP/exam credit" : "Transfer credit");
    }
    const course: TranscriptCourse = {
      courseId,
      title: p.title,
      units: p.units,
      grade: p.grade && p.grade !== "IP" ? p.grade : undefined,
      status: c.status,
      creditType: c.creditType,
      sourceLine: r.line.slice(0, 160),
      matched: catalogIds.has(courseId),
      term: r.block === "ucla" || r.block === "in-progress" ? r.term : r.term,
      transcriptStatus: c.transcriptStatus,
      earnsCredit: c.earnsCredit,
      notes: notes.length ? notes : undefined,
      mentions: 1,
    };
    if (course.grade === undefined) delete course.grade;
    attempts.push({ course, order: order++ });
  }

  // Merge repeats/retakes: keep the best attempt (credit-earning beats
  // no-credit; higher grade beats lower; otherwise the latest term).
  const byId = new Map<string, Attempt[]>();
  for (const a of attempts) {
    const list = byId.get(a.course.courseId) ?? [];
    list.push(a);
    byId.set(a.course.courseId, list);
  }
  const score = (a: Attempt): number => {
    const c = a.course;
    if (c.earnsCredit) return 1000 + (GRADE_POINTS[c.grade ?? ""] ?? 0) * 10;
    if (c.transcriptStatus === "in-progress") return 500;
    return 100;
  };
  const merged: Attempt[] = [];
  const retakeNotes: string[] = [];
  for (const [id, list] of byId) {
    if (list.length === 1) {
      merged.push(list[0]);
      continue;
    }
    const sorted = [...list].sort(
      (a, b) => score(b) - score(a) || termOrder(b.course.term) - termOrder(a.course.term) || b.order - a.order,
    );
    const best = sorted[0];
    const others = sorted.slice(1).map((a) =>
      `${a.course.grade ?? (a.course.transcriptStatus === "in-progress" ? "in progress" : "no grade")}${a.course.term ? ` (${a.course.term})` : ""}`,
    );
    const note = `Repeated/retaken ${list.length}× — kept ${best.course.grade ?? best.course.transcriptStatus}${best.course.term ? ` (${best.course.term})` : ""}; other attempt(s): ${others.join(", ")}`;
    best.course = {
      ...best.course,
      mentions: list.length,
      notes: [...(best.course.notes ?? []), note],
    };
    retakeNotes.push(id);
    merged.push({ course: best.course, order: Math.min(...list.map((a) => a.order)) });
  }
  merged.sort((a, b) => a.order - b.order);
  const courses = merged.map((m) => m.course);

  const { gpa, gradedUnits } = extractCumulative(
    rawLines.filter((l) => !isPiiLine(l)).join("\n"),
  );

  if (ignoredPersonalInfoLines > 0) {
    warnings.push(`Ignored ${ignoredPersonalInfoLines} personal-info line(s) (name, UID, birth date, address, etc.). They are never stored.`);
  }
  if (retakeNotes.length > 0) {
    warnings.push(`Retakes/repeats merged, keeping the best attempt: ${retakeNotes.join(", ")}. Check the kept grade in review.`);
  }
  const noCredit = courses.filter((c) => !c.earnsCredit && c.transcriptStatus !== "in-progress");
  if (noCredit.length > 0) {
    warnings.push(
      `${noCredit.map((c) => `${c.courseId} (${c.grade ?? "no credit"})`).join(", ")} earned no credit (W/NP/U/F/incomplete) and won't be marked completed — left unchecked.`,
    );
  }
  const inProgress = courses.filter((c) => c.transcriptStatus === "in-progress");
  if (inProgress.length > 0) {
    warnings.push(`${inProgress.length} course(s) look in progress (no grade yet) and will be imported as in-progress.`);
  }
  if (unrecognized > 0) {
    warnings.push(
      `${unrecognized} line(s) weren't recognized and were skipped${unrecognizedSamples.length ? `, e.g. "${unrecognizedSamples[0]}"` : ""}.`,
    );
  }
  if (courses.length === 0) {
    warnings.push(
      text.trim()
        ? "No transcript course rows found. Use the text-based Unofficial Transcript PDF from MyUCLA (Academics → Academic Profile → Transcript - Unofficial), or paste the transcript text."
        : "No text found. Upload your Unofficial Transcript PDF or paste the transcript text.",
    );
  } else if (!sawTranscriptMarker && terms.length === 0) {
    warnings.push("This doesn't look like a UCLA transcript (no term headings found) — double-check the detected courses.");
  }
  const unmatched = courses.filter((c) => !c.matched);
  if (unmatched.length > 0 && catalogIds.size > 0) {
    warnings.push(`${unmatched.length} course(s) aren't in this major's catalog — they may be GE/elective credit and can still be imported.`);
  }

  const totalUnits = courses
    .filter((c) => c.earnsCredit)
    .reduce((sum, c) => sum + (c.units ?? 0), 0);

  return {
    courses,
    totalUnitsEarned: courses.length ? Math.round(totalUnits * 100) / 100 : null,
    warnings,
    cumulativeGpa: gpa,
    gradedUnits,
    ignoredPersonalInfoLines,
    terms,
  };
}
