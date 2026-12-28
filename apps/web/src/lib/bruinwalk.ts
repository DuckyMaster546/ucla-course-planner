/**
 * Bruinwalk link-out helper (link only — we never scrape or embed
 * Bruinwalk ratings / grade distributions).
 *
 * Verified public URL pattern (checked 2026-12-27 against live
 * bruinwalk.com pages found via web search):
 *   https://www.bruinwalk.com/classes/<subject-slug>-<course-number>/
 * Examples:
 *   COM SCI 31   -> /classes/com-sci-31/
 *   MECH&AE 105A -> /classes/mech-ae-105a/
 *   C&EE 110     -> /classes/c-ee-110/
 *   MAT SCI 104  -> /classes/mat-sci-104/
 *   CH ENGR 101A -> /classes/ch-engr-101a/
 *   BIOENGR C101 -> /classes/bioengr-c101/
 *   EC ENGR 101A -> /classes/ec-engr-101a/
 * i.e. the official UCLA subject abbreviation, lowercased, with spaces
 * and "&" turned into hyphens, followed by the course number.
 *
 * Our internal course ids use a few shortened subject names, so those
 * are mapped to the official subject abbreviation Bruinwalk uses.
 * Anything we cannot confidently map falls back to a Bruinwalk search
 * (https://www.bruinwalk.com/search/?q=... — also verified) instead of
 * guessing a class URL that might 404.
 */

/** Internal subject -> official UCLA subject abbreviation used by Bruinwalk. */
const SUBJECT_ALIASES: Record<string, string> = {
  CS: "COM SCI",
  ECE: "EC ENGR",
  // Subjects already stored under their official abbreviation:
  BIOENGR: "BIOENGR",
  "C&EE": "C&EE",
  "CH ENGR": "CH ENGR",
  CHEM: "CHEM",
  ENGR: "ENGR",
  ENVIRON: "ENVIRON",
  "EPS SCI": "EPS SCI",
  LIFESCI: "LIFESCI",
  "MAT SCI": "MAT SCI",
  MATH: "MATH",
  "MECH&AE": "MECH&AE",
  MIMG: "MIMG",
  NEUROSC: "NEUROSC",
  PHYSICS: "PHYSICS",
  STATS: "STATS",
};

/** Split "MECH&AE 105A" / "MAT SCI 104" into subject + number. */
export function splitCourseId(courseId: string): { subject: string; number: string } | null {
  const trimmed = courseId.trim().replace(/\s+/g, " ").toUpperCase();
  const match = trimmed.match(/^(.+?)\s+([A-Z]{0,2}\d+[A-Z]{0,3})$/);
  if (!match) return null;
  return { subject: match[1], number: match[2] };
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, "-")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Build the Bruinwalk class-page URL for a course id, or a Bruinwalk
 * search URL when the subject is not one we have verified.
 */
export function bruinwalkUrl(courseId: string): string {
  const parts = splitCourseId(courseId);
  if (parts) {
    const official = SUBJECT_ALIASES[parts.subject];
    if (official) {
      return `https://www.bruinwalk.com/classes/${slugify(official)}-${slugify(parts.number)}/`;
    }
  }
  return `https://www.bruinwalk.com/search/?q=${encodeURIComponent(courseId.trim())}`;
}
