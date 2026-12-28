import type { CreditType, EntryStatus } from "./types";

export interface DetectedCourse {
  courseId: string;
  title?: string;
  units?: number;
  grade?: string;
  status: EntryStatus;
  creditType: CreditType;
  /** Raw source line, shown in the review screen. */
  sourceLine: string;
  matched: boolean; // matched against the major catalog
  /** Requirement/section header this course was found under, when captured. */
  group?: string;
  /** Other cross-listed ids for the same mention, e.g. ["ECE M51A"]. */
  alternateIds?: string[];
  /** How many times the audit mentioned this course (retakes/duplicates merged). */
  mentions?: number;
}

export interface ImportResult {
  courses: DetectedCourse[];
  totalUnitsEarned: number | null;
  warnings: string[];
}

/**
 * UCLA course id pattern: subject area (letters, may include & and spaces)
 * + number with optional M/C prefix and suffix letters, e.g. "CS 31",
 * "MATH 32B", "CS M51A", "ECE M16", "C&EE 110", "ENGR 182EW", "COM SCI 111".
 *
 * The subject part deliberately over-captures (up to three words) so that
 * prose before a course ("UPPER DIVISION CS 111") can be resolved by
 * trimming leading words down to a real subject — see resolveSubject.
 */
// Subject words are at least two letters so the M/C course-number prefix
// ("ECE M16", "cs m51a") is never swallowed as a subject word.
const MENTION_RE =
  /\b([A-Za-z][A-Za-z&]+(?:\/[A-Za-z][A-Za-z&]+)+|[A-Za-z][A-Za-z&]+(?:[ \t]+[A-Za-z][A-Za-z&]+){0,2})([ \t]*[-–—]?[ \t]*)((?:[Cc][Mm]|[MmCc])?\d{1,3}[A-Za-z]{0,2})(?![A-Za-z0-9]|\.\d)/g;

const SUBJECT_ALIASES: Record<string, string> = {
  "COM SCI": "CS",
  "COMP SCI": "CS",
  "COMPUTER SCIENCE": "CS",
  "EL ENGR": "ECE",
  "EC ENGR": "ECE",
  "ELEC ENGR": "ECE",
  "CIVIL ENGR": "C&EE",
  "LIFE SCI": "LIFESCI",
  MATHEMATICS: "MATH",
  CHEMISTRY: "CHEM",
  HISTORY: "HIST",
  ENGLISH: "ENGL",
  PSYCHOLOGY: "PSYCH",
  ECONOMICS: "ECON",
  STATISTICS: "STATS",
  SOCIOLOGY: "SOCIOL",
  PHILOSOPHY: "PHIL",
  GEOGRAPHY: "GEOG",
  LINGUISTICS: "LING",
  ANTHROPOLOGY: "ANTHRO",
};

/** Subject areas we recognize even in lowercase / outside the major catalog. */
const KNOWN_SUBJECTS = new Set([
  // Samueli + catalog subjects
  "CS", "ECE", "MATH", "PHYSICS", "CHEM", "LIFESCI", "ENGR", "BIOENGR",
  "C&EE", "MECH&AE", "CH ENGR", "MAT SCI", "COMPTNG", "DGT HUM", "EE BIOL",
  "EPS SCI", "HUM GEN", "MCD BIO", "POL SCI", "PUB AFF", "URBN PL",
  // Common GE / elective subjects
  "ANTHRO", "CLASSIC", "ENGL", "HIST", "ECON", "PSYCH", "STATS", "SOCIOL",
  "COMM", "DANCE", "EPS", "ENVIRON", "NEUROSC", "PHYSCI", "MIMG", "MGMT",
  "PHIL", "GEOG", "LING", "ART", "MUSIC", "THEATER", "FILM", "RELIGN",
  "GERMAN", "FRENCH", "SPANISH", "ITALIAN", "CHINESE", "JAPANESE", "KOREAN",
  "RUSSIAN", "ARABIC", "HEBREW", "GREEK", "LATIN", "ASIA AM", "AF AMER",
  "CHICANO", "GENDER", "PUB HLT", "EDUC", "NURSING", "ASTR", "EPSS",
  "GEOL", "MICROBIO", "MOL BIO", "BIOCHEM", "BIOSTAT", "DESMA", "ETHNOMU",
  "WORLD ART", "SCAND", "SLAVIC", "PORTGSE", "VIETMSE", "THAI", "HINDI",
  "PERSIAN", "TURKIC", "YIDDISH", "ARMENIAN", "FILIPINO", "INDONESIAN",
]);

/** Words that look like subjects to a regex but never are one. */
const NON_SUBJECT_WORDS = new Set([
  "TOTAL", "EARNED", "GPA", "CUMULATIVE", "TERM", "YEAR", "FALL", "WINTER",
  "SPRING", "SUMMER", "SECTION", "GROUP", "OPTION", "AREA", "PART", "STEP",
  "PAGE", "VERSION", "CATALOG", "PROGRAM", "DEGREE", "MAJOR", "STUDENT",
  "REQUIREMENT", "REQUIREMENTS", "REQ", "SELECT", "CHOOSE", "PICK",
  "COMPLETE", "COMPLETED", "REMAINING", "NEEDED", "UNITS", "UNIT", "CREDIT",
  "CREDITS", "GRADE", "LEVEL", "DIVISION", "CORE", "FOUNDATION", "ELECTIVE",
  "ELECTIVES", "LECTURE", "LAB", "DISCUSSION", "ROOM", "BUILDING",
  "INSTRUCTOR", "PROFESSOR", "SCORE", "EXAM", "TEST", "FROM", "THE", "AND",
  "OR", "OF", "IN", "ON", "AT", "TO", "FOR", "WITH", "UPPER", "LOWER",
  "GENERAL", "EDUCATION", "BREADTH", "AP", "IB", "SAT", "ACT", "UCLA", "UC",
  "GE", "ONE", "TWO", "THREE", "FOUR", "FIVE", "FOLLOWING", "COURSE",
  "COURSES", "CLASS", "CLASSES", "TRANSFER", "ADVANCED", "PLACEMENT",
  "CURRENT", "CURRENTLY", "ENROLLED", "PROGRESS", "STILL", "NOT", "YET",
  "TAKEN", "SATISFIED", "OUTSTANDING", "FUTURE", "PLANNED", "MINIMUM",
  "OVERALL", "SUMMARY", "AUDIT", "REPORT", "NAME", "DATE", "ADVISOR",
  "COLLEGE", "SCHOOL", "UNIVERSITY", "QUARTER", "SEMESTER", "WEEK",
  "CHAPTER", "TABLE", "FIGURE", "RULE", "VERSION", "CATEGORY", "TRACK",
]);

export function normalizeCourseId(subject: string, number: string): string {
  const subj = SUBJECT_ALIASES[subject.trim().toUpperCase()] ?? subject.trim().toUpperCase();
  return `${subj} ${number.toUpperCase()}`;
}

/**
 * Clean pasted audit text: strip HTML tags (table cells/rows become
 * separators), decode entities (&nbsp;, &amp;, numeric, …), and normalize
 * unicode whitespace. Plain-text pastes pass through essentially unchanged.
 */
function cleanPastedText(text: unknown): string {
  if (typeof text !== "string") return "";
  let out = text.replace(/^\uFEFF/, "");
  out = out.replace(/<!--[\s\S]*?-->/g, " ");
  out = out.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
  out = out.replace(/<br\b[^>]*>/gi, "\n");
  out = out.replace(/<\/(tr|p|div|li|h[1-6]|table|section|article|header|footer)\s*>/gi, "\n");
  out = out.replace(/<\/(td|th)\s*>/gi, " ");
  out = out.replace(/<[^>]+>/g, " ");
  out = out.replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
    String.fromCodePoint(parseInt(hex, 16)),
  );
  out = out.replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)));
  out = out
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&ndash;|&mdash;/gi, "-")
    .replace(/&middot;/gi, "·")
    .replace(/&check;/gi, "✓")
    .replace(/&cross;/gi, "✗")
    .replace(/&[a-zA-Z][a-zA-Z0-9]*;/g, " ");
  out = out.replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, " ");
  out = out.replace(/[\u200B-\u200D\uFEFF]/g, "");
  out = out.replace(/[\u2010-\u2015\u2212]/g, "-");
  out = out.replace(/\t/g, " ");
  // Subject split from its number by a line break (HTML cell paste):
  // "CS\n31" -> "CS 31" for recognized subjects only.
  out = out.replace(
    /\b(CS|ECE|MATH|PHYSICS|CHEM|ENGR|BIOENGR|LIFESCI|ANTHRO|CLASSIC|HIST|ECON|PSYCH|STATS|ENGL)\s*\n\s*(?=(?:[MmCc])?\d)/g,
    "$1 ",
  );
  return out;
}

interface Mention {
  courseId: string;
  alternateIds: string[];
  start: number;
  /** Where the resolved subject starts (after over-captured prose words). */
  subjectStart: number;
  end: number;
  /** catalog = exact id in catalog; known = recognized subject; unknown = plausible uppercase subject. */
  quality: "catalog" | "known" | "unknown";
}

interface ResolvedSubject {
  subject: string; // normalized
  quality: Mention["quality"];
  score: number;
  wordsUsed: number;
}

function catalogSubjects(catalogIds: Set<string>): Set<string> {
  const subjects = new Set<string>();
  for (const id of catalogIds) {
    const cut = id.lastIndexOf(" ");
    if (cut > 0) subjects.add(id.slice(0, cut).toUpperCase());
  }
  return subjects;
}

/**
 * Resolve an over-captured subject phrase ("UPPER DIVISION CS", "CH ENGR",
 * "physics") to a real subject by trying suffixes, longest first in
 * preference order: exact catalog id > catalog/known subject > plausible
 * unknown uppercase subject. Lowercase/titlecase subjects must be known —
 * that keeps prose ("select 2 courses", "complete 4 units") from parsing
 * as courses while still accepting "cs 31" / "Physics 1A".
 */
function resolveSubject(
  rawSubject: string,
  number: string,
  separator: string,
  catalogIds: Set<string>,
  subjectsInCatalog: Set<string>,
  allowUnknownLowercase: boolean,
): ResolvedSubject | null {
  const words = rawSubject.trim().split(/\s+/);
  let best: ResolvedSubject | null = null;
  for (let take = words.length; take >= 1; take--) {
    const candidateWords = words.slice(words.length - take);
    const candidate = candidateWords.join(" ").toUpperCase();
    const normalized = SUBJECT_ALIASES[candidate] ?? candidate;
    const isAlias = candidate in SUBJECT_ALIASES;
    const inCatalog = catalogIds.has(`${normalized} ${number.toUpperCase()}`);
    const subjectKnown =
      isAlias || KNOWN_SUBJECTS.has(candidate) || subjectsInCatalog.has(normalized);
    const hasNonSubjectWord = candidateWords.some((w) =>
      NON_SUBJECT_WORDS.has(w.toUpperCase()),
    );
    if (hasNonSubjectWord && !subjectKnown && !inCatalog) continue;
    if (candidateWords.some((w) => w.length < 2)) continue;

    let quality: Mention["quality"] | null = null;
    let base = 0;
    if (inCatalog) {
      quality = "catalog";
      base = 100;
    } else if (subjectKnown) {
      quality = "known";
      base = 70;
    } else {
      const original = candidateWords.join(" ");
      const allUpper = original === original.toUpperCase() && /[A-Z]/.test(original);
      const plausibleShape =
        take === 1
          ? candidateWords[0].length <= 8
          : take === 2 && candidateWords.every((w) => w.length <= 6);
      // Glued ids ("CS31") and lowercase ids need a recognized subject.
      if (plausibleShape && separator !== "") {
        if (allUpper) {
          quality = "unknown";
          base = 30;
        } else if (allowUnknownLowercase) {
          quality = "unknown";
          base = 25;
        }
      }
    }
    if (!quality) continue;
    const score = base + take * 15;
    if (!best || score > best.score)
      best = { subject: normalized, quality, score, wordsUsed: take };
  }
  return best;
}

interface FindOptions {
  /** Course-list parser: the user typed ids explicitly, accept unknown lowercase subjects. */
  allowUnknownLowercase?: boolean;
  /**
   * DARS lines: an unknown subject after another course on the same line,
   * with no list punctuation between, is almost always title words
   * ("CS 180 ALGORITHMS AND COMPLEXITY 4") rather than a second course.
   */
  strictSubsequent?: boolean;
}

/** Find course-id mentions in one line, expanding cross-listed/shorthand forms. */
function findMentions(
  line: string,
  catalogIds: Set<string>,
  subjectsInCatalog: Set<string>,
  opts: FindOptions = {},
): Mention[] {
  const mentions: Mention[] = [];
  MENTION_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MENTION_RE.exec(line)) !== null) {
    const [raw, rawSubject, separator, rawNumber] = match;
    const start = match.index;
    const end = start + raw.length;
    const reject = () => {
      // Advance one char so a shorter subject inside this match can still win.
      MENTION_RE.lastIndex = start + 1;
    };

    let courseId: string | null = null;
    let alternateIds: string[] = [];
    let quality: Mention["quality"] = "unknown";
    let subjectStart = start;

    if (rawSubject.includes("/")) {
      // Cross-listed subject: "CS/ECE M51A" — one course, two ids.
      const parts = rawSubject.split("/");
      const resolvedParts: { id: string; quality: Mention["quality"] }[] = [];
      for (const part of parts) {
        const r = resolveSubject(
          part, rawNumber, separator, catalogIds, subjectsInCatalog,
          opts.allowUnknownLowercase ?? false,
        );
        if (r) resolvedParts.push({ id: `${r.subject} ${rawNumber.toUpperCase()}`, quality: r.quality });
      }
      if (resolvedParts.length === 0) {
        reject();
        continue;
      }
      const chosen =
        resolvedParts.find((p) => catalogIds.has(p.id)) ?? resolvedParts[0];
      courseId = chosen.id;
      quality = chosen.quality;
      alternateIds = resolvedParts.filter((p) => p.id !== courseId).map((p) => p.id);
    } else {
      let subject = rawSubject;
      let number = rawNumber;
      let resolved = resolveSubject(
        subject, number, separator, catalogIds, subjectsInCatalog,
        opts.allowUnknownLowercase ?? false,
      );
      if (!resolved && separator === "" && /^[A-Za-z]+$/.test(subject)) {
        // Glued M/C prefix: "CSM51A" = CS M51A, "ECEM16" = ECE M16.
        const last = subject.slice(-1).toUpperCase();
        if ((last === "M" || last === "C") && !/^(CM|M|C)\d/i.test(number)) {
          const trimmed = subject.slice(0, -1);
          const retry = resolveSubject(
            trimmed, last + number, " ", catalogIds, subjectsInCatalog, false,
          );
          if (retry && retry.quality !== "unknown") {
            subject = trimmed;
            number = last + number;
            resolved = retry;
          }
        }
      }
      if (!resolved) {
        reject();
        continue;
      }
      courseId = `${resolved.subject} ${number.toUpperCase()}`;
      quality = resolved.quality;
      const wordPositions = [...rawSubject.matchAll(/\S+/g)];
      const suffixWord = wordPositions[wordPositions.length - resolved.wordsUsed];
      if (suffixWord) subjectStart = start + (suffixWord.index ?? 0);
    }

    if (opts.strictSubsequent && mentions.length > 0 && quality === "unknown") {
      const between = line.slice(mentions[mentions.length - 1].end, start);
      if (!/[,;:|/]/.test(between)) {
        reject();
        continue;
      }
    }

    // Full cross-listed form: "CS M51A/ECE M16" — second id is an alternate
    // of the first, not a second course.
    const prev = mentions[mentions.length - 1];
    if (prev && start === prev.end + 1 && line[prev.end] === "/") {
      if (catalogIds.has(courseId) && !catalogIds.has(prev.courseId)) {
        prev.alternateIds = [prev.courseId, ...prev.alternateIds.filter((a) => a !== courseId)];
        prev.courseId = courseId;
        prev.quality = quality;
      } else if (courseId !== prev.courseId) {
        prev.alternateIds.push(courseId);
      }
      prev.end = end;
      continue;
    }

    mentions.push({ courseId, alternateIds, start, subjectStart, end, quality });

    // Shorthand additional courses sharing the subject:
    // "MATH 31A/B", "CS 111/118", "CS 31, 32, 33", "MATH 31A & 31B".
    // Comma/ampersand forms need a letter suffix or a 2+ digit number so
    // "CS 31, 4 units" doesn't invent a "CS 4".
    let shorthandEnd = end;
    for (;;) {
      const rest = line.slice(shorthandEnd);
      const slash = rest.match(/^\/([A-Za-z]|\d{1,3}[A-Za-z]{0,2})(?![A-Za-z0-9]|\.\d)/);
      const comma = slash
        ? null
        : rest.match(
            /^\s*(?:,|&)\s*(\d{1,3}[A-Za-z]{1,2}|\d{2,3})(?![A-Za-z0-9]|\.\d)(?!\s*(?:units?|credits?)\b)/i,
          );
      const shorthand = slash ?? comma;
      if (!shorthand) break;
      const subjectPart: string = courseId.slice(0, courseId.lastIndexOf(" "));
      const numberPart: string = courseId.slice(courseId.lastIndexOf(" ") + 1);
      const secondNumber: string = /^[A-Za-z]$/.test(shorthand[1])
        ? numberPart.replace(/[A-Za-z]+$/, "") + shorthand[1].toUpperCase()
        : (numberPart.match(/^(CM|M|C)/)?.[1] ?? "") + shorthand[1].toUpperCase();
      const secondId: string = `${subjectPart} ${secondNumber}`;
      if (secondId === courseId) break;
      mentions.push({
        courseId: secondId,
        alternateIds: [],
        start: shorthandEnd,
        subjectStart: shorthandEnd,
        end: shorthandEnd + shorthand[0].length,
        quality,
      });
      shorthandEnd += shorthand[0].length;
      MENTION_RE.lastIndex = shorthandEnd;
    }
  }
  return mentions;
}

const PASSING_GRADES = new Set([
  "A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "P", "S",
]);
const NO_CREDIT_GRADES = new Set(["F", "NP", "U", "W"]);
const GRADE_POINTS: Record<string, number> = {
  "A+": 12, A: 11, "A-": 10, "B+": 9, B: 8, "B-": 7, "C+": 6, C: 5, "C-": 4,
  "D+": 3, D: 2, "D-": 1, P: 0, S: 0,
};

interface Candidate {
  value: string;
  start: number;
  end: number;
  score: number;
}

/**
 * Extract grade + units from the text segment belonging to one course
 * (between its id and the next course id), falling back to the line prefix
 * for column-reversed layouts ("A- 4.0 CS 31"). Candidates are scored by
 * context so title words ("A Survey of…", "Section 2", "P/NP basis",
 * "grade of C or better required") don't become grades/units.
 */
function extractGradeUnits(
  segment: string,
  prefix: string | null,
): { grade?: string; units?: number; title?: string } {
  const fromSegment = scanGradeUnits(segment, false);
  let { grade, units } = fromSegment;
  if ((grade === undefined || units === undefined) && prefix) {
    const fromPrefix = scanGradeUnits(prefix, true);
    grade = grade ?? fromPrefix.grade;
    units = units ?? fromPrefix.units;
  }

  let title: string | undefined;
  const cutAt = Math.min(
    fromSegment.gradeStart ?? Infinity,
    fromSegment.unitsStart ?? Infinity,
    ...["(", "[", ":", ";", "|"].map((ch) => {
      const i = segment.indexOf(ch);
      return i === -1 ? Infinity : i;
    }),
  );
  const titleText = (cutAt === Infinity ? segment : segment.slice(0, cutAt))
    .replace(/\b(still needed|not yet taken|in[- ]progress|transfer|articulated|ap credit|remaining|planned|enrolled|section|lecture|discussion|grade)\b.*$/i, "")
    .replace(/^[\s\-–—:,.]+|[\s\-–—:,.]+$/g, "")
    .replace(/\s+/g, " ");
  if (
    titleText.length >= 2 &&
    titleText.length <= 70 &&
    /^[A-Za-z][A-Za-z0-9 &/'-]*$/.test(titleText) &&
    !/^(transfer|ap|ucla|abroad|completed|remaining|planned)$/i.test(titleText)
  ) {
    title = titleText;
  }
  return { grade, units, title };
}

function scanGradeUnits(
  text: string,
  strict: boolean,
): { grade?: string; units?: number; gradeStart?: number; unitsStart?: number } {
  // Mask grading-basis notations so "P/NP" / "A-F" aren't read as grades.
  const masked = text.replace(/\b(?:P\/NP|NP\/P|S\/U|U\/S|A-F|A\/F)\b/g, (m) =>
    " ".repeat(m.length),
  );

  const unitCandidates: Candidate[] = [];
  const unitRe = /(?<![\d.])(\d{1,2}(?:\.\d{1,2})?)(?![\d]|\.\d)/g;
  let um: RegExpExecArray | null;
  while ((um = unitRe.exec(masked)) !== null) {
    const value = parseFloat(um[1]);
    const start = um.index;
    const end = start + um[0].length;
    if (value <= 0 || value > 16) continue;
    const before = masked.slice(Math.max(0, start - 24), start);
    const after = masked.slice(end, end + 16);
    if (/^\s*%/.test(after) || /\$\s*$/.test(before)) continue;
    if (/^\s*(courses?|classes|requirements?|terms?|quarters?|years?|or better)\b/i.test(after)) continue;
    if (
      /\b(select|choose|pick|complete|take|earn|minimum|at least|gpa)\s*$/i.test(before)
    ) continue;
    // "Section 2" / "Lab 1" are not units, but a decimal after a title word
    // ("Logic Design Lab 2.0 A") is.
    if (
      !/\.\d/.test(um[1]) &&
      /\b(section|lecture|lab|discussion|room|group|option|term|year|fall|winter|spring|summer)\s*$/i.test(before)
    ) continue;
    let score = 20;
    if (/^\s*(units?|credits?|hrs?)\b/i.test(after) || /\b(units?|credits?)\s*[:=]?\s*$/i.test(before)) score = 100;
    else if (/\.\d/.test(um[1])) score = 80;
    else if (/\(\s*$/.test(before) && /^\s*\)/.test(after)) score = 75;
    else if (masked.slice(end).trim() === "") score = 50;
    unitCandidates.push({ value: um[1], start, end, score });
  }

  const gradeCandidates: Candidate[] = [];
  const gradeRe = /(?<![A-Za-z])(A\+|A-|A|B\+|B-|B|C\+|C-|C|D\+|D-|D|F|NP|IP|P|S|U|W|I)(?![A-Za-z])/g;
  const considerGrade = (value: string, start: number, end: number, lowercase: boolean) => {
    const before = masked.slice(Math.max(0, start - 28), start);
    const after = masked.slice(end, end + 24);
    if (/\b(group|option|section|area|part|level|term|category)\s+$/i.test(before)) return;
    if (/^\s+or better\b/i.test(after)) return;
    if (/\b(minimum|at least|no less than|grade of)\s+$/i.test(before) && /or better|required/i.test(after)) return;

    const explicit = /\b(grade|gr)\s*[:=]?\s*\(?\s*$/i.test(before);
    const parenthesized = /\(\s*$/.test(before) && /^\s*\)/.test(after);
    const adjacentAfterUnits = unitCandidates.some(
      (u) => Math.abs(start - u.end) <= 3 && /^[\s,|/-]*$/.test(masked.slice(u.end, start)),
    );
    const adjacentBeforeUnits = unitCandidates.some(
      (u) => Math.abs(u.start - end) <= 3 && /^[\s,|/-]*$/.test(masked.slice(end, u.start)),
    );
    const adjacentUnits = adjacentAfterUnits || adjacentBeforeUnits;
    const atEnd = masked.slice(end).replace(/[\s).,;|]+$/, "") === "";
    const firstToken = masked.slice(0, start).replace(/[\s\-–—:,.|]+/g, "") === "";
    const moreWordsAfter = /[A-Za-z]{2,}/.test(after);

    let score = 30;
    if (explicit) score = 100;
    else if (parenthesized) score = 90;
    // Grade after units ("4.0 A-") beats a title token before units
    // ("Computer Science I 4.0 A-" — the I is a roman numeral).
    else if (adjacentAfterUnits) score = 87;
    else if (adjacentBeforeUnits) score = 85;
    else if (atEnd) score = 70;
    else if (/[,:;|/-]\s*$/.test(before)) score = 55;

    if (lowercase && score < 70) return;
    // A lone letter at the start of a title ("A Survey of…") is not a grade.
    if (firstToken && moreWordsAfter && score < 85) return;
    // Ambiguous one-letter marks need real grade context.
    if (["P", "S", "U", "W"].includes(value) && score < 70) return;
    // Incomplete "I" only after units / explicit / parenthesized / alone —
    // before units it's usually a roman numeral in the title.
    if (
      value === "I" &&
      !explicit &&
      !parenthesized &&
      !adjacentAfterUnits &&
      masked.trim() !== "I"
    ) return;
    if (score < 55) return;
    gradeCandidates.push({ value, start, end, score });
  };
  let gm: RegExpExecArray | null;
  while ((gm = gradeRe.exec(masked)) !== null) {
    considerGrade(gm[1], gm.index, gm.index + gm[0].length, false);
  }
  // Lowercase grades only in unambiguous positions ("cs 31 4.0 a", "grade: b+").
  const lowerGradeRe =
    /(?:\bgrade\s*[:=]?\s*\(?\s*|(?<=\d(?:\.\d+)?\s+)|^[\s\-–—:,.|]*)(a\+|a-|a|b\+|b-|b|c\+|c-|c|d\+|d-|d|f|np|ip|p|s|u|w)(?=\s*\)?\s*$)/gi;
  while ((gm = lowerGradeRe.exec(masked)) !== null) {
    const value = gm[1].toUpperCase();
    const start = gm.index + gm[0].length - gm[1].length;
    if (!gradeCandidates.some((c) => c.start === start)) {
      considerGrade(value, start, start + gm[1].length, true);
    }
  }

  // Units next to an accepted grade get a boost ("CS 31 4 A", "CS 31 A 4").
  for (const u of unitCandidates) {
    const adjacentGrade = gradeCandidates.some(
      (g) =>
        (Math.abs(g.start - u.end) <= 3 && /^[\s,|/-]*$/.test(masked.slice(u.end, g.start))) ||
        (Math.abs(u.start - g.end) <= 3 && /^[\s,|/-]*$/.test(masked.slice(g.end, u.start))),
    );
    if (adjacentGrade && u.score < 70) u.score = 70;
  }

  const pick = (candidates: Candidate[], minScore: number) =>
    candidates
      .filter((c) => c.score >= minScore)
      .sort((a, b) => b.score - a.score || a.start - b.start)[0];

  const grade = pick(gradeCandidates, 55);
  const units = pick(unitCandidates, strict ? 75 : 50);
  return {
    grade: grade?.value,
    units: units ? parseFloat(units.value) : undefined,
    gradeStart: grade?.start,
    unitsStart: units?.start,
  };
}

interface SectionSignals {
  status: EntryStatus | null;
  credit: CreditType | null;
  choose: boolean;
}

const REMAINING_RE =
  /\b(requirements?|courses?|classes)\s+(still\s+)?(remaining|needed|outstanding)\b|\bremaining\s+(requirements?|courses?|classes)\b|\bstill\s+(needed|required|outstanding|to be taken)\b|\bnot yet\s+(taken|completed|satisfied|met)\b|\b(requirements?\s+)?(not satisfied|unsatisfied|unmet)\b|\b(incomplete|outstanding|pending|unmet)\s+requirements?\b|\bcourses?\s+needed\b|\bto be taken\b|\byet to take\b|\bfuture\s+(courses?|enrollment)\b|\bplanned\s+courses?\b|\bdeficienc(y|ies)\b|^remaining\b|^needs?\b/;
const IN_PROGRESS_RE =
  /\bin[- ]progress\b|\bcurrently\s+(enrolled|taking)\b|\benrolled\s+(courses?|classes)\b|\bcurrent\s+(enrollment|courses?|classes|term|quarter)\b|\btaking\s+(now|this\s+(term|quarter))\b/;
const COMPLETED_RE =
  /\bcompleted\s+(courses?|classes|requirements?|work)\b|\bcourses?\s+(completed|taken|passed)\b|\bcourse history\b|\bacademic history\b|\b(requirements?\s+)?(satisfied|met)\b|\bapplied to\s+(the\s+)?(degree|major)\b|\b(earned credit|credits earned|degree credit)\b|\bpassed\s+courses?\b|^completed\b|^satisfied\b/;
const CHOOSE_RE =
  /\b(select|choose|pick)\b|\b(one|two|three|four|any|\d+)\s+of\s+(the\s+)?(following|these)\b|^one of\b/;

/** Detect section signals in a header zone (text before the first course, or a whole header line). */
function sectionSignals(zone: string): SectionSignals {
  const lower = zone.toLowerCase();
  let status: EntryStatus | null = null;
  if (REMAINING_RE.test(lower)) status = "planned";
  else if (IN_PROGRESS_RE.test(lower)) status = "in-progress";
  else if (COMPLETED_RE.test(lower)) status = "completed";

  let credit: CreditType | null = null;
  if (/\badvanced placement\b|\bap\s+(credit|exams?|scores?)\b|\bexam credit\b|\bcredit by examination\b|\btest credit\b/.test(lower) || /^\s*ap\s*$/.test(lower))
    credit = "ap";
  else if (/\btransfer\s+(credit|courses?|work|units?|from)\b|^transfer\b|\barticulated\b|\bcredit from\s+(other|another)\b|\bexternal credit\b|\bcommunity college\s+(credit|courses?)\b/.test(lower))
    credit = "transfer";
  else if (/\bstudy abroad\b|\buceap\b|\beducation abroad\b/.test(lower)) credit = "abroad";

  return { status, credit, choose: CHOOSE_RE.test(lower) };
}

const METADATA_RE =
  /^(program|catalog year|catalog|student|degree|major|name|uid|student id|date|prepared|advisor|college|school|term|gpa|overall gpa|cumulative gpa|total units|total credits|units earned|credits earned)\s*[:=]/i;

/** True when a header is only section vocabulary ("REQUIREMENTS REMAINING", "Needs:"). */
function isPureSectionLabel(label: string): boolean {
  const vocabulary = new Set([
    "requirements", "requirement", "remaining", "still", "needed", "needs",
    "need", "in", "progress", "courses", "course", "classes", "class",
    "completed", "complete", "transfer", "credit", "credits", "advanced",
    "placement", "ap", "currently", "enrolled", "enrollment", "current",
    "history", "satisfied", "met", "outstanding", "incomplete", "pending",
    "deficiencies", "deficiency", "future", "planned", "study", "abroad",
    "uceap", "exam", "articulated", "external", "applied", "degree",
    "earned", "not", "yet", "taken", "unsatisfied", "unmet", "to", "be",
    "academic", "work", "passed", "term", "quarter", "by",
  ]);
  const words = label.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  return words.length === 0 || words.every((w) => vocabulary.has(w));
}

function cleanLabel(text: string): string {
  return text
    .replace(/^[\s\-*+>#•·]+/, "")
    .replace(/^\d+\s*[.)]\s*/, "")
    .replace(/^[✓✔✗✘○●]\s*/, "")
    .replace(/^\[[ xX]?\]\s*/, "")
    .replace(/[\s:–—-]+$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

/** Is a course-less line a requirement-group header (vs prose/metadata/summary)? */
function isGroupHeader(line: string): boolean {
  if (line.length < 3 || line.length > 90) return false;
  if (METADATA_RE.test(line)) return false;
  if (/\b(total|gpa|percent|%)\b/i.test(line) && /\d/.test(line)) return false;
  if (/^\d{4}[-/]\d{2,4}$/.test(line)) return false;
  const label = cleanLabel(line);
  if (label.length < 3) return false;
  const letters = label.replace(/[^A-Za-z]/g, "");
  const upperRatio = letters ? label.replace(/[^A-Z]/g, "").length / letters.length : 0;
  const words = label.split(/\s+/);
  const titleRatio =
    words.filter((w) => /^[A-Z]/.test(w)).length / Math.max(words.length, 1);
  const keyword =
    /\b(requirement|requirements|core|elective|electives|foundation|breadth|group|option|area|sequence|series|preparation|major|minor|general education|writing|quantitative)\b/i.test(label);
  if (line.endsWith(":")) return titleRatio >= 0.4 || upperRatio >= 0.6 || keyword;
  if (line.endsWith(".")) return false; // prose sentence
  return upperRatio >= 0.7 || (titleRatio >= 0.7 && words.length <= 8) || keyword;
}

function extractTotalUnits(cleaned: string): number | null {
  const lines = cleaned.split(/\r?\n/);
  const patterns = [
    /(?:total\s+)?(?:units|credits)\s+(?:earned|applied|completed)\s*[:=]?\s*(\d+(?:\.\d+)?)/i,
    /(?:total\s+)?(?:earned|applied|completed|cumulative)\s+(?:units|credits)\s*[:=]?\s*(\d+(?:\.\d+)?)/i,
    /(\d+(?:\.\d+)?)\s+(?:units|credits)\s+(?:earned|applied|completed)\b/i,
    /total\s+(?:degree\s+)?(?:units|credits)\s*[:=]\s*(\d+(?:\.\d+)?)/i,
  ];
  for (const pattern of patterns) {
    for (const line of lines) {
      if (/\b(required|remaining|needed|outstanding)\b/i.test(line)) continue;
      const m = line.match(pattern);
      if (m) {
        const value = parseFloat(m[1]);
        if (value > 0 && value <= 300) return value;
      }
    }
  }
  return null;
}

/**
 * Tolerant parser for text pasted from a MyUCLA DARS degree audit.
 *
 * Status and credit type follow section headers wherever they appear
 * (remaining-first, in-progress-first, transfer/AP blocks, interleaved
 * requirement-group headers), never document position alone. Courses in a
 * remaining/still-needed section are "planned", never "completed";
 * choose-one option lists are planned with a warning. Retakes and repeated
 * mentions merge into one entry (completed > in-progress > planned, best
 * passing grade kept); courses whose only mention earned no credit
 * (F/NP/U/W) are excluded with a warning. Anything unrecognized is ignored
 * and surfaced via warnings — the UI always shows a review screen before
 * applying; this parser never applies anything itself.
 */
export function parseDarsText(text: string, catalogIds: Set<string>): ImportResult {
  const cleaned = cleanPastedText(text);
  const warnings: string[] = [];
  const subjectsInCatalog = catalogSubjects(catalogIds);
  const totalUnitsEarned = extractTotalUnits(cleaned);

  interface Merged {
    course: DetectedCourse;
    rank: number;
    order: number;
    noCreditOnly: boolean;
  }
  const merged = new Map<string, Merged>();
  let order = 0;
  let apExamMentions = 0;
  let choosePlanned = 0;

  // Section state, driven by headers only.
  let sectionStatus: EntryStatus | null = null;
  let sectionCredit: CreditType | null = null;
  let group: string | null = null;
  let chooseContext = false;

  const applySignals = (signals: SectionSignals) => {
    if (signals.credit) {
      sectionCredit = signals.credit;
      if (!signals.status) sectionStatus = "completed";
    }
    if (signals.status) {
      sectionStatus = signals.status;
      if (!signals.credit) sectionCredit = null; // generic section resets credit context
    }
    if (signals.status || signals.credit) {
      group = null;
      chooseContext = signals.choose;
    }
  };

  for (const rawLine of cleaned.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+/g, " ").trim();
    if (!line) continue;
    const mentions = findMentions(line, catalogIds, subjectsInCatalog, {
      strictSubsequent: true,
    });

    const lineMarker = line.match(/^\s*(✓|✔|\[[xX]\]|✗|✘|○|\[\s*\])/)?.[1];
    const markerStatus: EntryStatus | null = lineMarker
      ? /✓|✔|\[x/i.test(lineMarker)
        ? "completed"
        : "planned"
      : null;

    if (mentions.length === 0) {
      const headerLike =
        line.length <= 90 &&
        (!line.endsWith(".") || sectionSignals(line).status !== null);
      const signals = headerLike ? sectionSignals(line) : { status: null, credit: null, choose: false };
      if (signals.status || signals.credit) {
        applySignals(signals);
        // A header with extra words ("Upper Division Core — remaining:")
        // still names the group for the courses under it; a pure section
        // header ("REQUIREMENTS REMAINING") does not.
        const label = cleanLabel(line);
        if (label.length >= 3 && !isPureSectionLabel(label)) group = label;
      } else if (signals.choose && line.length <= 90) {
        chooseContext = true;
      } else if (isGroupHeader(line)) {
        group = cleanLabel(line);
        chooseContext = CHOOSE_RE.test(line.toLowerCase());
        if (markerStatus) sectionStatus = markerStatus;
      }
      continue;
    }

    // Header zone: text before the first course's subject on the line
    // (including prose words the subject matcher over-captured).
    const prefix = line.slice(0, mentions[0].subjectStart);
    let lineGroup = group;
    let lineChoose = chooseContext;
    if (prefix.trim().length > 0 && prefix.length <= 120) {
      const signals = sectionSignals(prefix);
      if (signals.status || signals.credit) applySignals(signals);
      if (signals.choose) lineChoose = true;
      const label = cleanLabel(prefix);
      const labelIsGroup =
        /[:\-–—]\s*$/.test(prefix.trim()) || (signals.status !== null && label.length >= 3);
      if (
        labelIsGroup &&
        label.length >= 2 &&
        !isPureSectionLabel(label) &&
        !METADATA_RE.test(prefix.trim()) &&
        !CHOOSE_RE.test(label.toLowerCase())
      ) {
        const trimmedLabel = label.replace(
          /\s+(satisfied by|met by|still needed|remaining|in[- ]progress)$/i,
          "",
        );
        lineGroup = trimmedLabel;
        group = trimmedLabel;
      }
      if (signals.choose) chooseContext = true;
    }
    // Trailing header: "CS 111, CS 118 — still needed" flips the section too.
    const suffix = line.slice(mentions[mentions.length - 1].end);
    if (suffix.length <= 60) {
      const signals = sectionSignals(suffix);
      if (signals.status === "planned" || signals.status === "in-progress") {
        sectionStatus = signals.status;
        sectionCredit = null;
      }
      if (signals.choose) lineChoose = true;
    }

    for (let i = 0; i < mentions.length; i++) {
      const mention = mentions[i];
      const segmentEnd =
        i + 1 < mentions.length ? mentions[i + 1].start : line.length;
      const segment = line.slice(mention.end, segmentEnd);
      const mentionPrefix = i === 0 ? prefix : null;

      // "AP Physics 1 exam score 4" names an exam, not a UCLA course.
      // (Subject over-capture means the mention may start at "AP" itself.)
      const numberPart = mention.courseId.slice(mention.courseId.lastIndexOf(" ") + 1);
      if (
        /\bAP\s+(?:[A-Za-z&]+\s+){0,2}\d$/i.test(line.slice(0, mention.end)) &&
        /^\d$/.test(numberPart) &&
        /^\s*(exam|score|:)/i.test(segment)
      ) {
        apExamMentions++;
        continue;
      }

      const { grade, units, title } = extractGradeUnits(segment, mentionPrefix);
      const contextText = `${mentionPrefix ?? ""} ${segment}`;
      const lowerSegment = segment.toLowerCase();

      let status: EntryStatus;
      if (grade === "IP" || grade === "I" || /\bin[- ]progress\b|\bcurrently (enrolled|taking)\b|\benrolled\b/.test(lowerSegment) || /\bIP\b/.test(segment)) {
        status = "in-progress";
      } else if (/\bstill (needed|required)\b|\bnot yet (taken|completed)\b|\bto be taken\b/.test(lowerSegment)) {
        status = "planned";
      } else if (grade && PASSING_GRADES.has(grade)) {
        status = "completed";
      } else if (/\bcompleted\b|\bpassed\b/.test(lowerSegment)) {
        status = "completed";
      } else if (markerStatus) {
        status = markerStatus;
      } else if (lineChoose && sectionStatus !== "in-progress") {
        status = "planned";
        choosePlanned++;
      } else {
        status = sectionStatus ?? "completed";
      }
      let creditType: CreditType;
      if (/\bAP\b/.test(contextText) || /advanced placement|exam credit|credit by examination/i.test(contextText)) {
        creditType = "ap";
      } else if (/transfer|articulated|community college/i.test(contextText) || /\bCC\b/.test(contextText)) {
        creditType = "transfer";
      } else if (/study abroad|uceap|education abroad|\babroad\b/i.test(contextText)) {
        creditType = "abroad";
      } else if (/\bUCLA\b|in residence/i.test(contextText)) {
        creditType = "ucla";
      } else {
        creditType = sectionCredit ?? "ucla";
      }

      const noCredit = grade !== undefined && NO_CREDIT_GRADES.has(grade);
      const rank = noCredit
        ? 50
        : (status === "completed" ? 300 : status === "in-progress" ? 200 : 100) +
          (grade && PASSING_GRADES.has(grade) ? 50 + (GRADE_POINTS[grade] ?? 0) : 0);

      const detected: DetectedCourse = {
        courseId: mention.courseId,
        title,
        units,
        grade,
        status,
        creditType,
        sourceLine: line.slice(0, 160),
        matched: catalogIds.has(mention.courseId),
        group: lineGroup ?? undefined,
        alternateIds: mention.alternateIds.length ? mention.alternateIds : undefined,
        mentions: 1,
      };

      const existing = merged.get(mention.courseId);
      if (!existing) {
        merged.set(mention.courseId, {
          course: detected,
          rank,
          order: order++,
          noCreditOnly: noCredit,
        });
      } else {
        existing.course.mentions = (existing.course.mentions ?? 1) + 1;
        if (rank > existing.rank) {
          const mentionsCount = existing.course.mentions;
          const alternates = new Set([
            ...(existing.course.alternateIds ?? []),
            ...(detected.alternateIds ?? []),
          ]);
          existing.course = {
            ...detected,
            title: detected.title ?? existing.course.title,
            units: detected.units ?? existing.course.units,
            group: detected.group ?? existing.course.group,
            alternateIds: alternates.size ? [...alternates] : undefined,
            mentions: mentionsCount,
          };
          existing.rank = rank;
          existing.noCreditOnly = noCredit;
        } else {
          existing.course.title = existing.course.title ?? detected.title;
          existing.course.units = existing.course.units ?? detected.units;
          if (detected.alternateIds) {
            const alternates = new Set([
              ...(existing.course.alternateIds ?? []),
              ...detected.alternateIds,
            ]);
            existing.course.alternateIds = [...alternates];
          }
          if (!noCredit) existing.noCreditOnly = false;
        }
      }
    }
  }

  const all = [...merged.values()].sort((a, b) => a.order - b.order);
  const excluded = all.filter((m) => m.noCreditOnly);
  const courses = all.filter((m) => !m.noCreditOnly).map((m) => m.course);

  if (excluded.length > 0) {
    warnings.push(
      `Skipped ${excluded.length} course(s) with no credit earned (${excluded
        .map((m) => `${m.course.courseId} ${m.course.grade ?? ""}`.trim())
        .join(", ")}) — add them manually if you are retaking them.`,
    );
  }
  const duplicated = courses.filter((c) => (c.mentions ?? 1) > 1);
  if (duplicated.length > 0) {
    warnings.push(
      `${duplicated.map((c) => c.courseId).join(", ")} appear(s) more than once in the audit (retake or repeated requirement mention) — merged into one entry each; check the grade/status in review.`,
    );
  }
  const planned = courses.filter((c) => c.status === "planned");
  if (planned.length > 0) {
    warnings.push(
      `${planned.length} course(s) came from a remaining/still-needed section and are marked planned, not completed — deselect any you don't intend to take.`,
    );
  }
  if (choosePlanned > 0) {
    warnings.push(
      "Some courses came from a select/choose-one list — those are options, not courses you have taken. Keep only the one(s) you will actually take.",
    );
  }
  const crossListed = courses.filter((c) => c.alternateIds?.length);
  if (crossListed.length > 0) {
    warnings.push(
      `Cross-listed course(s) imported under one id: ${crossListed
        .map((c) => `${c.courseId} (also ${c.alternateIds!.join(", ")})`)
        .join("; ")}.`,
    );
  }
  if (apExamMentions > 0) {
    warnings.push(
      `Ignored ${apExamMentions} AP exam name(s) with no UCLA course equivalent listed — use the AP credit tab to add exam credit.`,
    );
  }
  if (courses.length === 0) {
    warnings.push(
      cleaned.trim()
        ? "No course codes found. Make sure you copied the full audit text, including course lines like “CS 31”."
        : "No text provided. Paste your DARS audit text, including course lines like “CS 31”.",
    );
  }
  const unmatched = courses.filter((c) => !c.matched);
  if (unmatched.length > 0) {
    warnings.push(
      `${unmatched.length} detected course(s) aren't in this major's catalog — they may be GE/elective credit. You can still import them as completed units.`,
    );
  }
  return { courses, totalUnitsEarned, warnings };
}

/**
 * Freeform course list: lines or comma-separated items like
 * "CS 31 A", "MATH 32B", "physics 1a (completed)", "CS 118 planned".
 * Explicitly typed entries are kept as given (including duplicates).
 */
export function parseCourseList(text: string, catalogIds: Set<string>): ImportResult {
  const cleaned = cleanPastedText(text);
  const items = cleaned
    // Commas before a digit are shorthand ("CS 31, 32"), not item separators.
    .split(/[\n;]+|,\s*(?=[A-Za-z])/)
    .map((s) => s.trim())
    .filter(Boolean);
  const courses: DetectedCourse[] = [];
  const warnings: string[] = [];
  const subjectsInCatalog = catalogSubjects(catalogIds);

  for (const item of items) {
    const mentions = findMentions(item, catalogIds, subjectsInCatalog, {
      allowUnknownLowercase: true,
    });
    if (mentions.length === 0) {
      warnings.push(`Couldn't read “${item.slice(0, 60)}” — expected something like “CS 31”.`);
      continue;
    }
    // A leading marker ("in-progress: CS 33 MATH 61", "AP: MATH 31A …")
    // applies to every course in the item; a trailing marker applies only
    // to the course it follows.
    const leading = item.slice(0, mentions[0].subjectStart);
    for (let i = 0; i < mentions.length; i++) {
      const mention = mentions[i];
      const segmentEnd =
        i + 1 < mentions.length ? mentions[i + 1].start : item.length;
      const segment = item.slice(mention.end, segmentEnd);
      const { grade, units, title } = extractGradeUnits(
        segment,
        i === 0 ? leading : null,
      );
      const context = `${leading} ${segment}`;
      const status: EntryStatus =
        grade === "IP" || /in[- ]progress|taking|enrolled/i.test(context)
          ? "in-progress"
          : /planned|remaining|still needed|will take|future/i.test(context)
            ? "planned"
            : "completed";
      courses.push({
        courseId: mention.courseId,
        title,
        units,
        grade,
        status,
        creditType:
          /\bAP\b/.test(context) || /advanced placement/i.test(context)
            ? "ap"
            : /transfer|community college/i.test(context) || /\bCC\b/.test(context)
              ? "transfer"
              : /abroad|uceap/i.test(context)
                ? "abroad"
                : "ucla",
        sourceLine: item.slice(0, 160),
        matched: catalogIds.has(mention.courseId),
        alternateIds: mention.alternateIds.length ? mention.alternateIds : undefined,
      });
    }
  }
  if (courses.length === 0 && warnings.length === 0) {
    warnings.push("No courses found — expected something like “CS 31”.");
  }
  return { courses, totalUnitsEarned: null, warnings };
}

/** Split one CSV row, honoring double-quoted cells. */
function splitCsvRow(row: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (inQuotes) {
      if (ch === '"' && row[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += ch;
    }
  }
  cells.push(cell.trim());
  return cells;
}

/**
 * Simple CSV template (documented in README):
 * course,units,status,creditType,term
 * CS 31,4,completed,ucla,Fall 2026
 * Header synonyms (course_id, credits, credit_type, grade) and status/credit
 * synonyms (done, IP, remaining, CC, UCEAP) are also accepted.
 */
export function parseCsv(text: string, catalogIds: Set<string>): ImportResult {
  const lines = (typeof text === "string" ? text : "")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim());
  const courses: DetectedCourse[] = [];
  const warnings: string[] = [];
  if (lines.length === 0) return { courses, totalUnitsEarned: null, warnings: ["Empty file."] };

  const header = splitCsvRow(lines[0]).map((h) =>
    h.toLowerCase().replace(/[\s_]+/g, ""),
  );
  const columnFor = (names: string[]) => header.findIndex((h) => names.includes(h));
  const courseCol = columnFor(["course", "courseid", "coursecode", "id", "class"]);
  const hasHeader = courseCol >= 0;
  const rows = hasHeader ? lines.slice(1) : lines;
  const col = (names: string[], fallback: number) => {
    if (!hasHeader) return fallback;
    const idx = columnFor(names);
    return idx >= 0 ? idx : -1;
  };
  const unitsCol = col(["units", "unit", "credits", "creditunits"], 1);
  const statusCol = col(["status", "state"], 2);
  const creditCol = col(["credittype", "credit", "source", "type"], 3);
  const gradeCol = col(["grade"], -1);

  const statusSynonyms: Record<string, EntryStatus> = {
    completed: "completed", complete: "completed", done: "completed",
    passed: "completed", earned: "completed",
    "in-progress": "in-progress", "in progress": "in-progress",
    inprogress: "in-progress", ip: "in-progress", enrolled: "in-progress",
    current: "in-progress", taking: "in-progress",
    planned: "planned", remaining: "planned", future: "planned",
    needed: "planned", "still needed": "planned",
  };
  const creditSynonyms: Record<string, CreditType> = {
    ucla: "ucla", residence: "ucla",
    ap: "ap", "advanced placement": "ap",
    transfer: "transfer", cc: "cc", "community college": "cc",
    abroad: "abroad", uceap: "abroad", "study abroad": "abroad",
  };

  for (const row of rows) {
    const cells = splitCsvRow(row);
    const courseCell = hasHeader ? cells[courseCol] : cells[0];
    if (!courseCell) continue;
    const parsed = parseCourseList(courseCell, catalogIds);
    if (parsed.courses.length === 0) {
      warnings.push(`Skipped row: ${row.slice(0, 80)}`);
      continue;
    }
    const course = parsed.courses[0];
    const unitsCell = unitsCol >= 0 ? cells[unitsCol] : undefined;
    if (unitsCell && !Number.isNaN(parseFloat(unitsCell))) course.units = parseFloat(unitsCell);
    const statusCell = (statusCol >= 0 ? cells[statusCol] : undefined)?.toLowerCase();
    if (statusCell && statusSynonyms[statusCell]) course.status = statusSynonyms[statusCell];
    const creditCell = (creditCol >= 0 ? cells[creditCol] : undefined)?.toLowerCase();
    if (creditCell && creditSynonyms[creditCell]) course.creditType = creditSynonyms[creditCell];
    const gradeCell = gradeCol >= 0 ? cells[gradeCol] : undefined;
    if (gradeCell) course.grade = gradeCell.toUpperCase();
    course.sourceLine = row.slice(0, 160);
    courses.push(course);
  }
  return { courses, totalUnitsEarned: null, warnings };
}

/** Fuzzy catalog search: exact prefix, then substring, then subsequence. */
export function searchCourses<T extends { id: string; title: string }>(
  catalog: T[],
  query: string,
  limit = 12,
): T[] {
  const q = query.trim().toUpperCase();
  if (!q) return catalog.slice(0, limit);
  const scored: { course: T; score: number }[] = [];
  for (const course of catalog) {
    const id = course.id.toUpperCase();
    const title = course.title.toUpperCase();
    let score = -1;
    if (id === q) score = 100;
    else if (id.startsWith(q)) score = 80;
    else if (id.replace(" ", "").startsWith(q.replace(" ", ""))) score = 75;
    else if (id.includes(q)) score = 60;
    else if (title.includes(q)) score = 40;
    if (score >= 0) scored.push({ course, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.course.id.localeCompare(b.course.id))
    .slice(0, limit)
    .map((s) => s.course);
}
