import {
  getShsSubjectMergeKey,
  type ShsSubjectMergeCandidate,
} from "./shsSubjectAggregation.ts";
import { getTeacherPreferenceMatchScore } from "./autoSchedulePreferences.ts";

export type AutoAssignBlockerReason =
  "subject-preference" | "load-capacity" | "prep-capacity" | null;

export type AutoAssignableSubject = ShsSubjectMergeCandidate & {
  subject_id: string;
};

export interface PreassignmentAutoAssignOffering<
  TSubject extends AutoAssignableSubject,
> {
  subject: TSubject & { department?: string | null };
  sectionCode: string;
  requiredAqs: string[];
  units: number;
}

export interface PreassignmentAutoAssignTeacher {
  teacher_id: string;
  department: string | null;
  employment_type: string | null;
  currentLoad: number;
  loadLimit: number;
  overloadLimit?: number;
  prepLimit: number;
  preferences?: {
    preferred_subjects?: string[];
    preferred_year?: string[];
  } | null;
  aqs: { aq: string | null; approved: string | null }[];
  fcces: {
    course_name: string | null;
    pass: boolean | null;
    archived: boolean | null;
  }[];
}

export interface PreassignmentAutoAssignResult<TSubject> {
  assignments: {
    subject: TSubject;
    sectionCode: string;
    teacherId: string;
  }[];
  totalCount: number;
  unassignedCount: number;
}

function normalizeDepartment(department: string | null | undefined) {
  const normalized = department?.trim().toLowerCase().replace(/\s+/g, " ");
  return normalized || null;
}

export function matchesPreassignmentAutoAssignDepartment(
  candidateDepartment: string | null | undefined,
  selectedDepartment: string | null | undefined,
): boolean {
  const selected = normalizeDepartment(selectedDepartment);
  if (!selected || selected === "all departments") return true;
  return normalizeDepartment(candidateDepartment) === selected;
}

function haveSameDepartment(
  firstDepartment: string | null | undefined,
  secondDepartment: string | null | undefined,
): boolean {
  const first = normalizeDepartment(firstDepartment);
  return Boolean(first && first === normalizeDepartment(secondDepartment));
}

function normalizeText(value: string | null | undefined) {
  return value?.trim().toLowerCase().replace(/\s+/g, " ") || "";
}

function matchesPreferredSubject(
  teacher: PreassignmentAutoAssignTeacher,
  subject: AutoAssignableSubject,
) {
  const isPartTime = (teacher.employment_type || "")
    .toLowerCase()
    .includes("part");
  const preferredSubjects = teacher.preferences?.preferred_subjects ?? [];
  if (!isPartTime || preferredSubjects.length === 0) return true;

  const courseName = normalizeText(subject.course_name);
  const courseCode = normalizeText(subject.course_code);
  return preferredSubjects.some((preference) => {
    const normalizedPreference = normalizeText(preference);
    return (
      normalizedPreference === courseName || normalizedPreference === courseCode
    );
  });
}

function hasRequiredQualifications(
  teacher: PreassignmentAutoAssignTeacher,
  requiredAqs: string[],
) {
  const requirements = requiredAqs
    .map(normalizeText)
    .filter((requirement) => requirement && requirement !== "null");
  if (requirements.length === 0) return true;

  const approvedQualifications = teacher.aqs
    .filter((qualification) => qualification.approved === "Approved")
    .map((qualification) => normalizeText(qualification.aq))
    .filter(Boolean);
  return requirements.every((requirement) =>
    approvedQualifications.includes(requirement),
  );
}

function hasPassedFcce(
  teacher: PreassignmentAutoAssignTeacher,
  courseName: string,
) {
  const normalizedCourseName = normalizeText(courseName);
  if (!normalizedCourseName) return true;
  return teacher.fcces.some(
    (fcce) =>
      fcce.archived !== true &&
      fcce.pass === true &&
      normalizeText(fcce.course_name) === normalizedCourseName,
  );
}

export function assignPreassignmentOfferings<
  TSubject extends AutoAssignableSubject & { department?: string | null },
>(
  offerings: PreassignmentAutoAssignOffering<TSubject>[],
  teachers: PreassignmentAutoAssignTeacher[],
  existingPrepsByTeacher: ReadonlyMap<string, ReadonlySet<string>>,
  selectedDepartment?: string | null,
  allowOverload = false,
): PreassignmentAutoAssignResult<TSubject> {
  const eligibleOfferings = offerings.filter(({ subject }) =>
    matchesPreassignmentAutoAssignDepartment(
      subject.department,
      selectedDepartment,
    ),
  );
  const teacherLoads = new Map(
    teachers.map((teacher) => [teacher.teacher_id, teacher.currentLoad]),
  );
  const teacherPreps = new Map(
    teachers.map((teacher) => [
      teacher.teacher_id,
      new Set(
        Array.from(
          existingPrepsByTeacher.get(teacher.teacher_id) ?? [],
          normalizeText,
        ).filter(Boolean),
      ),
    ]),
  );

  const plans = eligibleOfferings
    .map((offering) => {
      const candidates = teachers
        .filter(
          (teacher) =>
            haveSameDepartment(
              offering.subject.department,
              teacher.department,
            ) && matchesPreferredSubject(teacher, offering.subject),
        )
        .map((teacher) => ({
          teacher,
          aqMatch: hasRequiredQualifications(teacher, offering.requiredAqs),
          fcceMatch: hasPassedFcce(teacher, offering.subject.course_name),
          preferenceScore: getTeacherPreferenceMatchScore(
            teacher.preferences ?? undefined,
            offering.subject.course_name,
            offering.subject.course_code,
            offering.subject.year_term,
          ),
        }));

      return {
        ...offering,
        candidates,
        fullMatchCount: candidates.filter(
          (candidate) => candidate.aqMatch && candidate.fcceMatch,
        ).length,
        aqMatchCount: candidates.filter((candidate) => candidate.aqMatch)
          .length,
      };
    })
    .sort(
      (first, second) =>
        first.fullMatchCount - second.fullMatchCount ||
        first.aqMatchCount - second.aqMatchCount ||
        first.candidates.length - second.candidates.length ||
        second.units - first.units,
    );

  const assignments: PreassignmentAutoAssignResult<TSubject>["assignments"] =
    [];

  for (const plan of plans) {
    const sortedCandidates = [...plan.candidates].sort((first, second) => {
      const preferenceDifference =
        second.preferenceScore - first.preferenceScore;
      if (preferenceDifference !== 0) return preferenceDifference;

      const firstLoad =
        (teacherLoads.get(first.teacher.teacher_id) || 0) /
        Math.max(1, first.teacher.loadLimit);
      const secondLoad =
        (teacherLoads.get(second.teacher.teacher_id) || 0) /
        Math.max(1, second.teacher.loadLimit);
      return (
        firstLoad - secondLoad ||
        first.teacher.teacher_id.localeCompare(second.teacher.teacher_id)
      );
    });

    const hasCapacity = (teacher: PreassignmentAutoAssignTeacher) =>
      (teacherLoads.get(teacher.teacher_id) || 0) + plan.units <=
      teacher.loadLimit + (allowOverload ? (teacher.overloadLimit ?? 0) : 0);
    const hasPrepCapacity = (teacher: PreassignmentAutoAssignTeacher) => {
      const prepName = normalizeText(plan.subject.course_name);
      if (!prepName) return true;

      const preps = teacherPreps.get(teacher.teacher_id) ?? new Set<string>();
      return preps.has(prepName) || preps.size < teacher.prepLimit;
    };
    const isEligible = (teacher: PreassignmentAutoAssignTeacher) =>
      hasCapacity(teacher) && hasPrepCapacity(teacher);
    const bestCandidate = sortedCandidates.find(
      (candidate) =>
        candidate.aqMatch &&
        candidate.fcceMatch &&
        isEligible(candidate.teacher),
    );

    if (!bestCandidate) continue;

    assignments.push({
      subject: plan.subject,
      sectionCode: plan.sectionCode,
      teacherId: bestCandidate.teacher.teacher_id,
    });
    teacherLoads.set(
      bestCandidate.teacher.teacher_id,
      (teacherLoads.get(bestCandidate.teacher.teacher_id) || 0) + plan.units,
    );
    const prepName = normalizeText(plan.subject.course_name);
    if (prepName) {
      const preps =
        teacherPreps.get(bestCandidate.teacher.teacher_id) ?? new Set<string>();
      preps.add(prepName);
      teacherPreps.set(bestCandidate.teacher.teacher_id, preps);
    }
  }

  return {
    assignments,
    totalCount: eligibleOfferings.length,
    unassignedCount: eligibleOfferings.length - assignments.length,
  };
}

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
