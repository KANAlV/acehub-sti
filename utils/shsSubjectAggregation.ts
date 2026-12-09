import { parseSubjectYearTerm } from "./subjectYearTerm.ts";

export interface ShsEnrollmentProgram {
  program_code: string;
  year_level: string;
  students: unknown;
}

export interface ShsSubjectMergeCandidate {
  program_code?: string | null;
  course_code: string;
  course_name: string;
  lecture_units: number;
  lab_units: number;
  lab_type?: string | null;
  year_term?: string | null;
}

export function getMergedShsSubjectStudentCount(
  subject: ShsSubjectMergeCandidate,
  subjects: ShsSubjectMergeCandidate[],
  programs: ShsEnrollmentProgram[],
): number {
  const mergeKey = getShsSubjectMergeKey(subject);
  const parsedYearTerm = parseSubjectYearTerm(subject.year_term);
  if (!mergeKey || !parsedYearTerm) return 0;

  const matchingProgramCodes = new Set(
    subjects
      .filter((candidate) => getShsSubjectMergeKey(candidate) === mergeKey)
      .map((candidate) => candidate.program_code?.trim().toUpperCase())
      .filter((programCode): programCode is string => Boolean(programCode)),
  );
  if (matchingProgramCodes.size === 0 && subject.program_code?.trim()) {
    matchingProgramCodes.add(subject.program_code.trim().toUpperCase());
  }

  return programs.reduce((total, program) => {
    if (!matchingProgramCodes.has(program.program_code.trim().toUpperCase())) {
      return total;
    }

    try {
      const students =
        typeof program.students === "string"
          ? (JSON.parse(program.students) as Record<string, unknown>)
          : (program.students as Record<string, unknown>);
      return total + (Number(students?.[parsedYearTerm.yearLevel]) || 0);
    } catch {
      return total;
    }
  }, 0);
}

export function calculateSectionAdjustedUnits(
  baseUnits: number,
  studentCount: number,
  maxStudents: number,
): number {
  const sectionCapacity = Math.max(1, Number(maxStudents) || 40);
  const sectionCount = Math.max(1, Math.ceil(studentCount / sectionCapacity));
  return baseUnits * sectionCount;
}

export function generateMergedShsSectionCodes(
  programs: ShsEnrollmentProgram[],
  allowedProgramCodes?: Set<string> | null,
  maxStudents = 40,
): string[] {
  const allowedCodes = allowedProgramCodes
    ? new Set(Array.from(allowedProgramCodes, (code) => code.toUpperCase()))
    : null;
  const studentsByGrade = new Map<string, number>();

  for (const program of programs) {
    if (
      allowedCodes &&
      !allowedCodes.has(program.program_code.trim().toUpperCase())
    ) {
      continue;
    }

    let students: Record<string, unknown>;
    try {
      students =
        typeof program.students === "string"
          ? (JSON.parse(program.students) as Record<string, unknown>)
          : (program.students as Record<string, unknown>);
    } catch {
      continue;
    }

    for (const [grade, count] of Object.entries(students || {})) {
      const studentCount = Number(count) || 0;
      const isShs =
        program.year_level.trim().toLowerCase() === "shs" ||
        Number(grade) >= 11;
      if (!isShs || studentCount <= 0) continue;

      studentsByGrade.set(
        grade,
        (studentsByGrade.get(grade) || 0) + studentCount,
      );
    }
  }

  const sectionCapacity = Math.max(1, Number(maxStudents) || 40);
  return Array.from(studentsByGrade).flatMap(([grade, studentCount]) => {
    const gradeIndicator = grade === "12" ? "2" : "1";
    const sectionCount = Math.ceil(studentCount / sectionCapacity);
    return Array.from(
      { length: sectionCount },
      (_, index) => `SHS${gradeIndicator}${11 + index}`,
    );
  });
}

export function getShsSubjectMergeKey(
  subject: ShsSubjectMergeCandidate,
): string | null {
  const parsedYearTerm = parseSubjectYearTerm(subject.year_term);
  if (!parsedYearTerm?.isShs) return null;

  return JSON.stringify([
    subject.course_code.trim().toUpperCase(),
    subject.course_name.trim().replace(/\s+/g, " ").toUpperCase(),
    Number(subject.lecture_units) || 0,
    Number(subject.lab_units) || 0,
    subject.lab_type?.trim().toUpperCase() ?? "",
    parsedYearTerm.yearLevel,
    parsedYearTerm.term,
  ]);
}

export function mergeDuplicateShsSubjects<T extends ShsSubjectMergeCandidate>(
  subjects: T[],
): T[] {
  const seenShsSubjects = new Set<string>();

  return subjects.filter((subject) => {
    const mergeKey = getShsSubjectMergeKey(subject);
    if (!mergeKey) return true;
    if (seenShsSubjects.has(mergeKey)) return false;

    seenShsSubjects.add(mergeKey);
    return true;
  });
}
