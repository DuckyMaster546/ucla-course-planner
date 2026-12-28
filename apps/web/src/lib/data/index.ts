import type { Major } from "@ucla-course-planner/core";

import aerospace from "@data/ucla/samueli/aerospace-engineering.json";
import bioengineering from "@data/ucla/samueli/bioengineering.json";
import chemical from "@data/ucla/samueli/chemical-engineering.json";
import civil from "@data/ucla/samueli/civil-engineering.json";
import computerEngineering from "@data/ucla/samueli/computer-engineering.json";
import computerScience from "@data/ucla/samueli/computer-science.json";
import cse from "@data/ucla/samueli/computer-science-and-engineering.json";
import electrical from "@data/ucla/samueli/electrical-engineering.json";
import materials from "@data/ucla/samueli/materials-engineering.json";
import mechanical from "@data/ucla/samueli/mechanical-engineering.json";

import ge from "@data/ucla/shared/ge.json";
import technicalBreadth from "@data/ucla/shared/technical-breadth.json";
import transferAndCredit from "@data/ucla/shared/transfer-and-credit.json";
import studyAbroad from "@data/ucla/shared/study-abroad.json";
import minors from "@data/ucla/shared/minors.json";

export const MAJORS = [
  aerospace,
  bioengineering,
  chemical,
  civil,
  computerEngineering,
  computerScience,
  cse,
  electrical,
  materials,
  mechanical,
] as unknown as Major[];

export const GE_DATA = ge as unknown as {
  catalogYear: string;
  sources: { label: string; url: string }[];
  lastVerified: string;
  notes: string[];
  todos: string[];
  requirementGroups: Major["requirementGroups"];
};

export const TECHNICAL_BREADTH = technicalBreadth as unknown as {
  unitsRequired: number;
  coursesRequired: number;
  catalogYear: string;
  sources: { label: string; url: string }[];
  lastVerified: string;
  notes: string[];
  todos: string[];
  areas: { id: string; name: string; courseIds: string[]; notes?: string }[];
};

export const TRANSFER_DATA = transferAndCredit as unknown as {
  catalogYear: string;
  lastVerified: string;
  sources: { label: string; url: string }[];
  transferRules: { id: string; title: string; detail: string; unverified?: boolean }[];
  apCredit: {
    exam: string;
    scores: { minScore: number; creditCourseIds: string[]; units: number; notes?: string }[];
    unverified?: boolean;
  }[];
  darsAccess: { steps: string[]; exportOptions: string[]; notes: string[] };
  samueliMinors: {
    id: string;
    name: string;
    units: number | null;
    courseIds: string[];
    notes?: string;
    unverified?: boolean;
  }[];
  todos: string[];
};

export const STUDY_ABROAD = studyAbroad as unknown as {
  catalogYear: string;
  lastVerified: string;
  sources: { label: string; url: string }[];
  termTypes: {
    id: string;
    name: string;
    overlapsQuarters: string[];
    typicalQuarterUnits: number;
    notes?: string;
  }[];
  rules: { id: string; title: string; detail: string; unverified?: boolean }[];
  checklist: { id: string; label: string; leadTime?: string; detail?: string }[];
  programs: {
    id: string;
    name: string;
    country: string;
    hostInstitution: string;
    termTypes: string[];
    fields: string[];
    language: string;
    url: string;
    notes?: string;
  }[];
  costEstimates: {
    uceapSemesterRange: [number, number] | null;
    uclaQuarterResident: number | null;
    uclaQuarterNonresident: number | null;
    notes: string;
    sourceDate: string;
  };
  todos: string[];
};

export function majorById(id: string): Major {
  return MAJORS.find((m) => m.id === id) ?? MAJORS[0];
}

export const MINORS_DATA = minors as unknown as {
  catalogYear: string;
  lastVerified: string;
  sources: { label: string; url: string }[];
  generalRules: { id: string; title: string; detail: string; unverified?: boolean }[];
  minors: {
    id: string; name: string; department: string; totalUnits: number | null;
    gates: string[];
    courses: { id: string; title: string; units: number; unverified?: boolean }[];
    requirementGroups: Major["requirementGroups"];
    rules?: { uniqueUnits: number; uniqueUpperDivision?: boolean; residenceUnits: number | null };
    sources: { label: string; url: string }[];
    notes: string[]; todos: string[];
  }[];
  todos: string[];
};
