export type AutoAssignBlockerReason =
  "subject-preference" | "load-capacity" | "prep-capacity" | null;

export function getAutoAssignBlockerReason(
  candidateCount: number,
  loadEligibleCandidateCount: number,
  prepEligibleCandidateCount: number,
): AutoAssignBlockerReason {
  if (candidateCount === 0) return "subject-preference";
  if (loadEligibleCandidateCount === 0) return "load-capacity";
  if (prepEligibleCandidateCount === 0) return "prep-capacity";
  return null;
}
