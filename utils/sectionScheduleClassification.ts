export interface ScheduleSectionAssignmentLike {
  sectionCode: string;
  subjects: readonly { year_term?: string | null }[];
}

export function isShsScheduleSection(
  assignment: ScheduleSectionAssignmentLike,
): boolean {
  return assignment.subjects.some(
    (subject) => /^(?:SHS|Grade)\s*(?:11|12)\b/i.test(subject.year_term ?? ""),
  );
}