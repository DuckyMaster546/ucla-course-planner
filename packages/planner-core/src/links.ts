/**
 * Outbound link helpers. Link-out only — no scraping of third-party data.
 * Bruinwalk pattern verified against live bruinwalk.com class pages
 * (2026-12-27): /classes/<subject-slug>-<number>/ using the official subject
 * abbreviation lowercased, spaces/& -> hyphens (e.g. com-sci-31, c-ee-110).
 * Internal data aliases: CS = COM SCI, ECE = EC ENGR. Unknown subjects fall
 * back to Bruinwalk search rather than guessing a 404.
 */
const SUBJECT_ALIASES: Record<string, string> = {
  CS: "COM SCI",
  ECE: "EC ENGR",
};

const KNOWN_SUBJECTS = new Set([
  "BIOENGR", "C&EE", "CH ENGR", "CHEM", "COM SCI", "EC ENGR", "ENGR",
  "EPS SCI", "LIFESCI", "MAT SCI", "MATH", "MECH&AE", "MIMG", "NEUROSC",
  "PHYSICS", "STATS", "ENVIRON",
]);

export function bruinwalkUrl(courseId: string): string {
  const match = courseId.trim().toUpperCase().match(/^(.+?)\s+([A-Z]?\d+[A-Z]*)$/);
  if (!match) {
    return `https://www.bruinwalk.com/search/?q=${encodeURIComponent(courseId)}`;
  }
  const subject = SUBJECT_ALIASES[match[1]] ?? match[1];
  if (!KNOWN_SUBJECTS.has(subject)) {
    return `https://www.bruinwalk.com/search/?q=${encodeURIComponent(courseId)}`;
  }
  const slug = subject.toLowerCase().replace(/[\s&]+/g, "-");
  return `https://www.bruinwalk.com/classes/${slug}-${match[2].toLowerCase()}/`;
}
