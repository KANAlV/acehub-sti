import {
  getShsSubjectMergeKey,
  type ShsSubjectMergeCandidate,
} from "./shsSubjectAggregation.ts";

export type AutoAssignBlockerReason =
  "subject-preference" | "load-capacity" | "prep-capacity" | null;

export type AutoAssignableSubject = ShsSubjectMergeCandidate & {
  subject_id: string;
};

export function getSubjectsForAutoAssignment<T extends AutoAssignableSubject>(
  candidateSubjects: T[],
  allSubjects: AutoAssignableSubject[],
  assignedSubjectIds: ReadonlySet<string>,
): T[] {
  const assignedShsMergeKeys = new Set(
    allSubjects
      .filter((subject) => assignedSubjectIds.has(subject.subject_id))
      .map(getShsSubjectMergeKey)
      .filter((mergeKey): mergeKey is string => Boolean(mergeKey)),
  );
  const seenSubjectIds = new Set<string>();
  const seenShsMergeKeys = new Set<string>();

  return candidateSubjects.filter((subject) => {
    if (
      !subject.subject_id ||
      assignedSubjectIds.has(subject.subject_id) ||
      seenSubjectIds.has(subject.subject_id)
    ) {
      return false;
    }
    seenSubjectIds.add(subject.subject_id);

    const mergeKey = getShsSubjectMergeKey(subject);
    if (!mergeKey) return true;
    if (assignedShsMergeKeys.has(mergeKey) || seenShsMergeKeys.has(mergeKey)) {
      return false;
    }

    seenShsMergeKeys.add(mergeKey);
    return true;
  });
}

export function getEffectivePrepLimits(
  limits: Partial<{
    full_time: number;
    part_time_full_load: number;
    part_time: number;
  }>,
) {
  return {
    full_time: Number(limits.full_time) > 0 ? Number(limits.full_time) : 7,
    part_time_full_load:
      Number(limits.part_time_full_load) > 0
        ? Number(limits.part_time_full_load)
        : 6,
    part_time: Number(limits.part_time) > 0 ? Number(limits.part_time) : 4,
  };
}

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
