import {
  getShsSubjectMergeKey,
  type ShsSubjectMergeCandidate,
} from "./shsSubjectAggregation.ts";

export interface ShsSubjectOfferingGroup<T extends ShsSubjectMergeCandidate> {
  programCodes: string[];
  subjects: T[];
}

export function propagateShsTemplateTeacherAssignments<
  T extends ShsSubjectMergeCandidate & { subject_id: string },
>(subjects: T[], teacherBySubject: Map<string, string>): void {
  const subjectsById = new Map(
    subjects.map((subject) => [subject.subject_id, subject]),
  );
  const teacherByMergeKey = new Map<string, string>();

  for (const [subjectId, teacherId] of teacherBySubject) {
    const subject = subjectsById.get(subjectId);
    const mergeKey = subject && getShsSubjectMergeKey(subject);
    if (!mergeKey) continue;

    const existingTeacher = teacherByMergeKey.get(mergeKey);
    if (existingTeacher && existingTeacher !== teacherId) {
      throw new Error(
        `Equivalent SHS subjects for ${subject?.course_code} have conflicting template teachers.`,
      );
    }
    teacherByMergeKey.set(mergeKey, teacherId);
  }

  for (const subject of subjects) {
    const mergeKey = getShsSubjectMergeKey(subject);
    const teacherId = mergeKey ? teacherByMergeKey.get(mergeKey) : undefined;
    if (teacherId && !teacherBySubject.has(subject.subject_id)) {
      teacherBySubject.set(subject.subject_id, teacherId);
    }
  }
}

export function groupShsSubjectsByProgramMembership<
  T extends ShsSubjectMergeCandidate,
>(subjects: T[], selectedProgramCodes: string[]): ShsSubjectOfferingGroup<T>[] {
  const allProgramCodes = Array.from(
    new Set(selectedProgramCodes.map((code) => code.trim().toUpperCase())),
  ).sort((first, second) => first.localeCompare(second));
  const allProgramCodeSet = new Set(allProgramCodes);
  const subjectsByMergeKey = new Map<
    string,
    { subject: T; programCodes: Set<string> }
  >();

  for (const subject of subjects) {
    const mergeKey = getShsSubjectMergeKey(subject);
    if (!mergeKey) continue;

    let groupedSubject = subjectsByMergeKey.get(mergeKey);
    if (!groupedSubject) {
      groupedSubject = { subject, programCodes: new Set<string>() };
      subjectsByMergeKey.set(mergeKey, groupedSubject);
    }

    const programCode = subject.program_code?.trim().toUpperCase();
    if (!programCode) continue;

    if (["SHS", "GEN", "CORE"].includes(programCode)) {
      for (const selectedProgramCode of allProgramCodes) {
        groupedSubject.programCodes.add(selectedProgramCode);
      }
    } else if (allProgramCodeSet.has(programCode)) {
      groupedSubject.programCodes.add(programCode);
    }
  }

  const groupsByProgramMembership = new Map<
    string,
    ShsSubjectOfferingGroup<T>
  >();

  for (const { subject, programCodes } of subjectsByMergeKey.values()) {
    const normalizedProgramCodes = Array.from(programCodes).sort(
      (first, second) => first.localeCompare(second),
    );
    const membershipKey = normalizedProgramCodes.join("|");
    let group = groupsByProgramMembership.get(membershipKey);
    if (!group) {
      group = { programCodes: normalizedProgramCodes, subjects: [] };
      groupsByProgramMembership.set(membershipKey, group);
    }
    group.subjects.push(subject);
  }

  return Array.from(groupsByProgramMembership.values())
    .map((group) => ({
      ...group,
      subjects: group.subjects.sort((first, second) =>
        first.course_code.localeCompare(second.course_code),
      ),
    }))
    .sort(
      (first, second) =>
        first.programCodes.length - second.programCodes.length ||
        first.programCodes
          .join("|")
          .localeCompare(second.programCodes.join("|")),
    );
}

export function shsProgramGroupsOverlap(
  firstProgramCodes: readonly string[],
  secondProgramCodes: readonly string[],
): boolean {
  const secondPrograms = new Set(
    secondProgramCodes.map((programCode) => programCode.trim().toUpperCase()),
  );
  return firstProgramCodes.some((programCode) =>
    secondPrograms.has(programCode.trim().toUpperCase()),
  );
}
