import { bruinwalkUrl } from "@/lib/bruinwalk";

/**
 * Small outbound link to the course's Bruinwalk page (professor reviews /
 * grade distributions live there — link only, nothing is scraped).
 */
export default function BruinwalkLink({
  courseId,
  className = "",
}: {
  courseId: string;
  className?: string;
}) {
  return (
    <a
      href={bruinwalkUrl(courseId)}
      target="_blank"
      rel="noreferrer noopener"
      aria-label={`Bruinwalk reviews for ${courseId} (opens in a new tab)`}
      title={`Bruinwalk: ${courseId}`}
      className={`shrink-0 rounded px-1 text-[11px] font-medium text-[#2774ae] hover:bg-blue-50 hover:underline ${className}`}
      onClick={(e) => e.stopPropagation()}
    >
      Bruinwalk&nbsp;↗
    </a>
  );
}
