import {
  generateMergedShsSectionCodes,
  getShsSubjectMergeKey,
  type ShsEnrollmentProgram,
  type ShsSubjectMergeCandidate,
} from "./shsSubjectAggregation.ts";
import { parseSubjectYearTerm } from "./subjectYearTerm.ts";

export interface ShsSubjectOfferingGroup<T extends ShsSubjectMergeCandidate> {
  programCodes: string[];
  subjects: T[];
}

export interface ShsGradeSubjectOfferingGroups<
  T extends ShsSubjectMergeCandidate,
> {
  yearLevel: string;
  allProgramCodes: string[];
  sharedGroup: ShsSubjectOfferingGroup<T> | null;
  specializedGroups: ShsSubjectOfferingGroup<T>[];
}

export interface ShsSectionOffering<T extends ShsSubjectMergeCandidate> {
  sectionCode: string;
  programCodes: string[];
  subjects: T[];
}

export interface ParsedShsSectionCode {
  yearLevel: string;
  specializedGroupNumber: number | null;
}

export function parseShsSectionCode(
  sectionCode: string,
): ParsedShsSectionCode | null {
  const match = sectionCode.trim().match(/^SHS([12])\d+(?:-SG(\d+))?$/i);
  if (!match) return null;

  return {
    yearLevel: match[1] === "1" ? "11" : "12",
    specializedGroupNumber: match[2] ? Number(match[2]) : null,
  };
}

export function getShsSectionDisplayName(
  sectionCode: string,
  programCodes?: readonly string[],
): string {
  const sectionMatch = sectionCode.match(/^SHS(\d+)-SG\d+$/i);
  const strandCodes = programCodes
    ?.map((programCode) => programCode.trim().toUpperCase())
    .filter(Boolean);

  if (!sectionMatch || !strandCodes?.length) return sectionCode;

  return strandCodes.length === 1
    ? `${strandCodes[0]}${sectionMatch[1]}`
    : `${strandCodes.join("/")}-${sectionMatch[1]}`;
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

export function getShsSubjectGroupsByProgramMembership<
  T extends ShsSubjectMergeCandidate,
>(subjects: T[]): ShsGradeSubjectOfferingGroups<T>[] {
  const subjectsByYearLevel = new Map<string, T[]>();
  for (const subject of subjects) {
    const parsedYearTerm = parseSubjectYearTerm(subject.year_term);
    if (!parsedYearTerm?.isShs) continue;

    const gradeSubjects =
      subjectsByYearLevel.get(parsedYearTerm.yearLevel) ?? [];
    gradeSubjects.push(subject);
    subjectsByYearLevel.set(parsedYearTerm.yearLevel, gradeSubjects);
  }

  return Array.from(subjectsByYearLevel.entries())
    .sort(([first], [second]) => Number(first) - Number(second))
    .map(([yearLevel, gradeSubjects]) => {
      const allProgramCodes = Array.from(
        new Set(
          gradeSubjects
            .map((subject) => subject.program_code?.trim().toUpperCase())
            .filter(
              (programCode): programCode is string =>
                typeof programCode === "string" &&
                programCode.length > 0 &&
                !["SHS", "GEN", "CORE"].includes(programCode),
            ),
        ),
      ).sort((first, second) => first.localeCompare(second));
      const groups = groupShsSubjectsByProgramMembership(
        gradeSubjects,
        allProgramCodes,
      );
      const sharedGroup =
        groups.find(
          (group) =>
            allProgramCodes.length !== 1 &&
            group.programCodes.length === allProgramCodes.length &&
            group.programCodes.every(
              (programCode, index) => programCode === allProgramCodes[index],
            ),
        ) ?? null;

      return {
        yearLevel,
        allProgramCodes,
        sharedGroup,
        specializedGroups: groups.filter(
          (group) => group !== sharedGroup && group.programCodes.length > 0,
        ),
      };
    });
}

export function generateShsSectionOfferings<T extends ShsSubjectMergeCandidate>(
  subjects: T[],
  programs: ShsEnrollmentProgram[],
  maxStudents = 40,
): ShsSectionOffering<T>[] {
  const offerings: ShsSectionOffering<T>[] = [];

  for (const gradeGroups of getShsSubjectGroupsByProgramMembership(subjects)) {
    const addGroupSections = (
      group: ShsSubjectOfferingGroup<T>,
      specializedGroupNumber: number | null,
    ) => {
      const sectionCodes = generateMergedShsSectionCodes(
        programs,
        new Set(group.programCodes),
        maxStudents,
      ).filter(
        (sectionCode) =>
          parseShsSectionCode(sectionCode)?.yearLevel === gradeGroups.yearLevel,
      );

      for (const sectionCode of sectionCodes) {
        offerings.push({
          sectionCode:
            specializedGroupNumber === null
              ? sectionCode
              : `${sectionCode}-SG${String(specializedGroupNumber).padStart(3, "0")}`,
          programCodes: group.programCodes,
          subjects: group.subjects,
        });
      }
    };

    if (gradeGroups.sharedGroup) {
      addGroupSections(gradeGroups.sharedGroup, null);
    }
    gradeGroups.specializedGroups.forEach((group, index) => {
      addGroupSections(group, index + 1);
    });
  }

  return offerings;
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
