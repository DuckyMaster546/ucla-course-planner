export type Season = "Fall" | "Winter" | "Spring" | "Summer";
export const SEASONS: Season[] = ["Fall", "Winter", "Spring", "Summer"];

/** Recursive prerequisite expression: course id, AND of exprs, or OR of exprs. */
export type PrereqExpr = string | { all: PrereqExpr[] } | { any: PrereqExpr[] };

/**
 * How `offered` seasons were verified — confidence differs:
 * - "tentative-schedule": listed for those terms on a department/OASA
 *   tentative term-offerings page for `offeredYear` (still subject to change).
 * - "historical-pattern": the course actually ran in those seasons in the
 *   public Schedule of Classes over the `offeredYear` window. A pattern,
 *   NOT a guarantee it will run in that season again.
 * Absent/null = provenance unknown (legacy data); treat like historical.
 */
export type OfferedSource = "tentative-schedule" | "historical-pattern";

export interface Course {
  id: string;
  title: string;
  units: number;
  prerequisites: PrereqExpr | null;
  corequisites: string[];
  offered: Season[] | null; // null = unknown (incl. not offered in the source year), no seasonal warning
  offeredSource?: OfferedSource | null;
  /** Academic year for tentative data ("2026-2027") or term window for historical ("2025F-2027W"). */
  offeredYear?: string | null;
  unverified?: boolean;
  notes?: string;
}

export interface RequirementGroup {
  id: string;
  name: string;
  kind: "required" | "choose";
  chooseCount: number | null;
  chooseUnits: number | null;
  courseIds: string[];
  placeholderLabel: string | null;
  notes?: string;
  unverified?: boolean;
  /**
   * Mutually exclusive alternative pathway (option/track). Groups sharing an
   * alternativeSet are alternatives to the default pathway (and to each
   * other): only one pathway counts toward the degree. An alternative group
   * counts only when the student tags entries to it; otherwise the default
   * (non-alternative) groups are the ones that count.
   */
  alternativeSet?: string | null;
  /** Which pathway within the set this group belongs to (an option may span several groups). */
  alternativeOption?: string | null;
}

/** Per-minor unique/residence rules (they vary by minor; see minors.json). */
export interface MinorRules {
  /** Units that must be unique to the minor (20 for UCLA minors checked). */
  uniqueUnits: number;
  /** True only where the minor explicitly requires upper-division unique units. */
  uniqueUpperDivision?: boolean;
  /** Units that must be taken in residence at UCLA, or null if the minor states no such rule. */
  residenceUnits: number | null;
}

export interface Source {
  label: string;
  url: string;
}

export interface Major {
  id: string;
  name: string;
  degree: string;
  department: string;
  catalogYear: string;
  totalUnits: number | null;
  sources: Source[];
  lastVerified: string;
  notes: string[];
  todos: string[];
  courses: Course[];
  requirementGroups: RequirementGroup[];
  suggestedPlan?: { year: number; term: Season; courseIds: string[] }[];
}

export type EntryStatus = "completed" | "in-progress" | "planned";
export type CreditType = "ucla" | "ap" | "transfer" | "cc" | "abroad";

export type AbroadApprovalStatus =
  | "idea"
  | "needs-pre-approval"
  | "evaluation-submitted"
  | "approved"
  | "denied"
  | "elective-credit-only";

export interface PlanEntry {
  uid: string;
  courseId: string | null; // null for placeholder slots
  placeholderLabel: string | null;
  units: number;
  status: EntryStatus;
  creditType: CreditType;
  /** Requirement group this entry is intended to satisfy (e.g. technical-breadth). */
  groupId: string | null;
  /** For abroad-term slots: what it must satisfy + pre-approval workflow state. */
  abroadSlotType?: "major" | "technical-breadth" | "ge" | "minor" | "free-elective";
  abroadApproval?: AbroadApprovalStatus;
  hostCourseTitle?: string;
}

export interface AbroadTermInfo {
  programType: "uceap-semester" | "uceap-quarter" | "uceap-summer" | "non-uceap";
  hostInstitution: string;
  country: string;
  language: string;
  estimatedUnits: number;
  estimatedCost: number | null;
  checklistDone: string[]; // checklist item ids completed
}

export interface Term {
  id: string;
  season: Season;
  year: number; // calendar year the term starts
  entries: PlanEntry[];
  abroad?: AbroadTermInfo | null;
  /** e.g. internship quarter, leave, part-time */
  note?: string;
}

export interface Scenario {
  id: string;
  name: string;
  terms: Term[];
}

export type EntryType = "freshman" | "transfer";

export interface Plan {
  version: 1;
  majorId: string;
  startFallYear: number;
  minorName: string | null;
  scenarios: Scenario[];
  activeScenarioId: string;
  entryType?: EntryType;
  catalogYear?: string;
  /** Units earned before UCLA (transfer/AP), for cap/residency checks. */
  unitsEarnedBefore?: number;
}

export interface Warning {
  severity: "error" | "warning" | "info";
  code: string;
  message: string;
  termId?: string;
  courseId?: string;
}

export interface GroupProgress {
  groupId: string;
  name: string;
  satisfied: number; // courses or units, per `unit`
  required: number;
  unit: "courses" | "units";
  complete: boolean;
  missingCourseIds: string[];
  unverified: boolean;
  /** Set when this group is an alternative pathway (option/track). */
  alternativeSet: string | null;
  /** False for alternative groups the student has not selected. */
  countsTowardDegree: boolean;
}
