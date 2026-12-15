"use client";

import {
  Configuration,
  fetchBreakPeriods,
  fetchFacultyLoadConfig,
  fetchLecRoomID,
  fetchPrograms,
  fetchRoomTypeList,
  fetchSubjectRequirements,
  fetchSubjectRequirementsByDepartment,
  fetchTeachers,
  fetchUnitMultipliers,
  getRoomsForGeneration,
  getTeachersWithAqAndFcce,
  SubjectRequirementRecord,
  type UnitMultiplierRecord,
} from "@/app/actions/system";
import sql from "@/lib/database";
import {
  filterRoomsByTeacherPreference,
  findPreferredRoom,
  findPreferredRooms,
  getTeacherPreferenceMatchScore,
  matchesSelectedTeacherOfferingPreferences,
  matchesSelectedTeacherTimePreference,
  normalizeTeacherTimePreferences,
  type TeacherTimePreference,
} from "@/utils/autoSchedulePreferences";
import {
  formatGeneratedScheduleValidationError,
  hasBlockingGeneratedScheduleIssues,
  splitScheduleMeetingUnits,
  validateGeneratedSchedule,
} from "@/utils/autoScheduleValidation";
import {
  formatCpSatEntryDiagnostic,
  getCpSatTeacherCapacityShortfallLines,
} from "@/utils/scheduleGenerationErrors";
import { buildTemplateTeacherBySectionSubject } from "@/utils/preassignmentTemplate";
import {
  getFatigueRiskEntries,
  getRoomOptionsForPreference,
  hasFatigueRiskForEntry,
  hasSameSubjectConflict,
  type RepairScheduleOptions,
} from "@/utils/autoScheduleRepair";
import { repairGeneratedScheduleInWorker } from "@/utils/autoScheduleRepairInWorker";
import {
  getRepairPlacementPriority,
  isMondayToFriday,
} from "@/utils/autoScheduleRepairWorkerOptions";
import {
  getCrossTrackAssignmentsToInherit,
  getAssignmentsWithSharedCrossTrackSubjects,
  getParentSectionCode,
  getPrimarySectionAssignments,
  inheritCrossTrackScheduleEntries,
  isCrossTrackSectionCode,
} from "@/utils/crossTrackSchedules";
import { isShsScheduleSection } from "@/utils/sectionScheduleClassification";
import { getSectionTeacherSwapCohortKey } from "@/utils/sectionTeacherSwapping";
import {
  getSubjectComponentSlotKey,
  getSubjectTimeSlotKey,
} from "@/utils/autoScheduleSlotKeys";
import {
  matchesSelectedSubjectTerm,
  parseSubjectYearTerm,
} from "@/utils/subjectYearTerm";
import {
  generateMergedShsSectionCodes,
  mergeDuplicateShsSubjects,
} from "@/utils/shsSubjectAggregation";
import {
  getShsSubjectGroupsByProgramMembership,
  generateShsSectionOfferings,
  parseShsSectionCode,
  shsProgramGroupsOverlap,
} from "@/utils/shsScheduleGroups";
import {
  getTeacherEmploymentCategory,
  getTeacherAvailabilityWindows,
  isTeacherTimeWithinAvailability,
  type TeacherEmploymentCategory,
} from "@/utils/teacherAvailability";
import {
  getSectionSubjectOfferingKey,
  getSectionSubjectOfferings,
  optimizeTeacherOfferingAssignments,
  rankTeachersByScheduleConflicts,
  type TeacherOfferingForMatching,
} from "@/utils/autoScheduleTeacherAssignments";
import {
  createCpSatStagingRequest,
  deleteCpSatStagedEntries,
  getCpSatRecommendations,
  stageCpSatEntryBatch,
  solveScheduleWithCpSat,
  type CpSatSolveResult,
} from "@/app/actions/cpSatSolver";
import {
  buildCpSatSchedulingEntries,
  buildSeedTimeOnlyCpSatEntries,
  formatSeedRoomTypeCapacityDiagnostic,
  getMaxCpSatCandidatesPerDay,
  getSeedRoomTypeCapacityDiagnostics,
  type CpSatBreakPeriod,
  type CpSatRoomOption,
  type CpSatSchedulingEntry,
} from "@/utils/cpSatSchedule";
import {
  filterRoomsByComponentType,
  filterRoomsByRequiredComponentType,
} from "@/utils/roomCompatibility";
import {
  applyUnitMultipliersToAssignments,
  resolveSingleUnitMultiplierRecord,
} from "@/utils/unitMultipliers";
import { excludeOjtLaboratoryComponents } from "@/utils/ojtScheduleComponents";
import { createCpSatEntryBatches } from "@/utils/cpSatEntryBatches";

/** --- INTERFACES --- **/

export interface AssignedSubjectDetail {
  subject_id: string;
  course_code: string;
  course_name: string;
  lecture_units: number;
  lab_units: number;
  lab_type: string | null;
  year_term: string | null;
  required_aqs: string[];
}
export interface CurriculumGenerationSelection {
  curriculumId: string;
  curriculumVersion: string;
  selectedYearLevels: string[];
}
export type YearRoomPreferences = Record<string, string[]>;
export interface ProgramRecord {
  program_code: string;
  program_name: string;
  year_level: string;
  students: Record<string, unknown> | Array<unknown> | string;
  created_at: string;
  updated_at: string;
}
export interface SectionSubjectAssignment {
  sectionCode: string;
  subjects: AssignedSubjectDetail[];
  scheduleIndependently?: boolean;
  programCodes?: string[];
}
export interface RoomForGeneration {
  room_id: string;
  room_name: string | null;
  room_type: string | null;
  floor_level: number | null;
}
export interface ScheduleEntry {
  sectionCode: string;
  subjectId: string;
  courseCode: string;
  courseName: string;
  componentType: "LECTURE" | "LABORATORY";
  meetingIndex?: number;
  units: number;
  roomId: string | null;
  roomName: string;
  day: string;
  startTime: string;
  endTime: string;
  type: string;
  teacherId: string | null;
  teacherName: string | null;
}

function getMergedShsSectionCode(sectionCode: string): string {
  return (
    sectionCode.match(/^(.+)-SG\d{3,}$/i)?.[1] ||
    getParentSectionCode(sectionCode) ||
    sectionCode
  );
}

function haveShsSectionGroupConflict(
  firstSectionCode: string,
  secondSectionCode: string,
  programCodesBySection: ReadonlyMap<string, string[]>,
): boolean {
  if (
    getMergedShsSectionCode(firstSectionCode) !==
    getMergedShsSectionCode(secondSectionCode)
  ) {
    return false;
  }

  const firstProgramCodes = programCodesBySection.get(firstSectionCode) || [];
  const secondProgramCodes = programCodesBySection.get(secondSectionCode) || [];
  return shsProgramGroupsOverlap(firstProgramCodes, secondProgramCodes);
}

export interface ScheduleAssignmentResult {
  success: boolean;
  scheduleEntries: ScheduleEntry[];
  fallbackScheduleEntries?: ScheduleEntry[];
  canRetryWithSectionTeacherSwapping?: boolean;
  error?: string;
}

function getYearRoomPreferenceIds(
  preferences: YearRoomPreferences | undefined,
  yearTerm: string | null | undefined,
): Set<string> | undefined {
  const yearLevel = parseSubjectYearTerm(yearTerm)?.yearLevel;
  const roomIds = yearLevel ? preferences?.[yearLevel] : undefined;
  return roomIds?.length ? new Set(roomIds) : undefined;
}

function getRepairRoomPreferenceKey(entry: ScheduleEntry): string {
  return `${entry.sectionCode}|${entry.subjectId}|${entry.componentType}|${entry.meetingIndex ?? 0}`;
}

function getScheduleComponentDiagnostics(
  assignments: SectionSubjectAssignment[],
  entries: ScheduleEntry[],
) {
  const requiredComponents = new Map<
    string,
    {
      sectionCode: string;
      subjectId: string;
      courseCode: string;
      componentType: "LECTURE" | "LABORATORY";
      units: number;
      meetingCount: number;
    }
  >();

  for (const { sectionCode, subjects } of assignments) {
    for (const subject of subjects) {
      if (subject.lecture_units > 0) {
        const key = `${sectionCode}|${subject.subject_id}|LECTURE`;
        requiredComponents.set(key, {
          sectionCode,
          subjectId: subject.subject_id,
          courseCode: subject.course_code,
          componentType: "LECTURE",
          units: subject.lecture_units,
          meetingCount: splitScheduleMeetingUnits(subject.lecture_units).length,
        });
      }
      if (subject.lab_units > 0) {
        const key = `${sectionCode}|${subject.subject_id}|LABORATORY`;
        requiredComponents.set(key, {
          sectionCode,
          subjectId: subject.subject_id,
          courseCode: subject.course_code,
          componentType: "LABORATORY",
          units: subject.lab_units,
          meetingCount: splitScheduleMeetingUnits(subject.lab_units).length,
        });
      }
    }
  }

  const scheduledCounts = new Map<string, number>();
  const scheduledMeetingIndexes = new Map<string, Set<number>>();
  const independentlyScheduledCrossTrackSections = new Set(
    assignments
      .filter(
        (assignment) =>
          isCrossTrackSectionCode(assignment.sectionCode) &&
          assignment.scheduleIndependently === true,
      )
      .map((assignment) => assignment.sectionCode),
  );
  for (const entry of entries) {
    if (
      isCrossTrackSectionCode(entry.sectionCode) &&
      !independentlyScheduledCrossTrackSections.has(entry.sectionCode)
    ) {
      continue;
    }
    const key = `${entry.sectionCode}|${entry.subjectId}|${entry.componentType}`;
    scheduledCounts.set(key, (scheduledCounts.get(key) || 0) + 1);
    const meetingIndexes =
      scheduledMeetingIndexes.get(key) || new Set<number>();
    meetingIndexes.add(entry.meetingIndex ?? 0);
    scheduledMeetingIndexes.set(key, meetingIndexes);
  }

  const missingComponents = [...requiredComponents]
    .flatMap(([key, component]) => {
      const meetingIndexes =
        scheduledMeetingIndexes.get(key) || new Set<number>();
      return Array.from(
        { length: component.meetingCount },
        (_, meetingIndex) =>
          meetingIndexes.has(meetingIndex)
            ? null
            : {
                ...component,
                meetingIndex,
                requiredMeetings: component.meetingCount,
                generatedEntries: scheduledCounts.get(key) || 0,
              },
      );
    })
    .filter(
      (component): component is NonNullable<typeof component> =>
        component !== null,
    );
  const duplicateComponents = [...scheduledCounts]
    .filter(
      ([key, count]) =>
        count > (requiredComponents.get(key)?.meetingCount ?? 0),
    )
    .map(([key, count]) => ({
      component: key,
      generatedEntries: count,
      requiredMeetings: requiredComponents.get(key)?.meetingCount ?? 0,
    }));
  const unexpectedComponents = [...scheduledCounts]
    .filter(([key]) => !requiredComponents.has(key))
    .map(([component, generatedEntries]) => ({ component, generatedEntries }));

  return {
    requiredCount: [...requiredComponents.values()].reduce(
      (count, component) => count + component.meetingCount,
      0,
    ),
    scheduledRequiredCount: [...requiredComponents].reduce(
      (count, [key, component]) => {
        const meetingIndexes =
          scheduledMeetingIndexes.get(key) || new Set<number>();
        return (
          count +
          Array.from({ length: component.meetingCount }).filter((_, index) =>
            meetingIndexes.has(index),
          ).length
        );
      },
      0,
    ),
    missingComponents,
    duplicateComponents,
    unexpectedComponents,
  };
}

function logScheduleComponentDiagnostics(
  label: string,
  assignments: SectionSubjectAssignment[],
  entries: ScheduleEntry[],
  context: Record<string, unknown> = {},
) {
  const diagnostics = getScheduleComponentDiagnostics(assignments, entries);
  console.groupCollapsed(`[AutoScheduleGeneration] ${label}`);
  console.info("Context", context);
  console.info("Required component coverage", {
    required: diagnostics.requiredCount,
    scheduled: diagnostics.scheduledRequiredCount,
    missing: diagnostics.missingComponents.length,
    generatedEntries: entries.length,
  });
  if (diagnostics.missingComponents.length > 0) {
    console.warn("Required components not present in the generated entries:");
    console.table(diagnostics.missingComponents);
  }
  if (diagnostics.duplicateComponents.length > 0) {
    console.warn("Components generated more than once:");
    console.table(diagnostics.duplicateComponents);
  }
  if (diagnostics.unexpectedComponents.length > 0) {
    console.warn("Generated components not present in the requirements:");
    console.table(diagnostics.unexpectedComponents);
  }
  console.groupEnd();
}

export interface BreakPeriodRecord {
  break_id: string;
  break_description: string | null;
  day_of_week: number;
  start_time: string;
  end_time: string;
}

export interface TeacherRecord {
  teacher_id: string;
  pscs_id?: string;
  email?: string;
  full_name: string;
  teacher_code: string;
  department?: string;
  employment_type?: string;
  status?: string;
  availability?: unknown;
  aqs?: unknown;
  fcces?: unknown;
  preferences?: {
    preferred_rooms?: string[];
    preferred_times?: TeacherTimePreference[];
    preferred_year?: string[];
    preferred_subjects?: string[];
  };
}

export interface TeacherAssignmentResult {
  success: boolean;
  scheduleEntries: ScheduleEntry[];
  error?: string;
}

/** --- FUNCTIONS --- **/

export async function fetchSubjectsForGeneration(
  curricula: string[],
  tertiaryTerm: string,
  shsTerm: string = "Term 1",
  curriculumSelections?: CurriculumGenerationSelection[],
  department?: string | null,
): Promise<{
  success: boolean;
  data: SubjectRequirementRecord[];
  error?: string;
}> {
  try {
    const subjectResult =
      department === undefined
        ? await fetchSubjectRequirements(curricula)
        : await fetchSubjectRequirementsByDepartment(curricula);
    if (!subjectResult.success || !subjectResult.data) {
      throw new Error(
        subjectResult.error || "Failed to fetch subject requirements.",
      );
    }
    const normalizedDepartment = department?.trim().toLowerCase();
    const allSubjects: SubjectRequirementRecord[] = (
      subjectResult.data as SubjectRequirementRecord[]
    ).filter(
      (subject) =>
        !normalizedDepartment ||
        subject.department?.trim().toLowerCase() === normalizedDepartment,
    );

    // Parse tertiary term digit (1-2) from "Semester 1" / "Semester 2"
    const tertiaryTermNum = parseInt(tertiaryTerm.replace(/[^0-9]/g, "")) || 1;
    const tertiaryTermDigit =
      tertiaryTermNum > 2 ? 2 : tertiaryTermNum < 1 ? 1 : tertiaryTermNum;

    // Parse SHS term digit (1-4)
    const shsTermNum = parseInt(shsTerm.replace(/[^0-9]/g, "")) || 1;
    const shsTermDigit = shsTermNum > 4 ? 4 : shsTermNum < 1 ? 1 : shsTermNum;

    // Filter subjects by selected curriculum levels and term/semester.
    const filteredSubjects = allSubjects.filter((subject) => {
      const yearTerm = parseSubjectYearTerm(subject.year_term);
      if (!yearTerm) return false;

      if (curriculumSelections) {
        const curriculum = curriculumSelections.find(
          (selection) =>
            selection.curriculumId === subject.curriculum ||
            selection.curriculumVersion.trim().toLowerCase() ===
              (subject.curriculum || "").trim().toLowerCase(),
        );
        if (
          !curriculum ||
          !curriculum.selectedYearLevels.includes(yearTerm.yearLevel)
        ) {
          return false;
        }
      }

      const selectedTerm = yearTerm.isShs ? shsTermDigit : tertiaryTermDigit;
      return matchesSelectedSubjectTerm(yearTerm, String(selectedTerm));
    });

    return { success: true, data: filteredSubjects };
  } catch (error) {
    console.error("Failed to fetch subjects for generation:", error);
    return {
      success: false,
      data: [],
      error:
        (error as Error).message || "Failed to fetch subjects for generation.",
    };
  }
}

export async function generateProgramSections(
  _name: string,
  _curricula: string[],
  tertiaryTerm: string,
  shsTerm: string = "Term 1",
  subjectProgramCodes?: string[],
  shsSubjects?: SubjectRequirementRecord[],
): Promise<{ success: boolean; sections: string[]; error?: string }> {
  try {
    const configResult = await fetchFacultyLoadConfig();

    let maxStudents = 40;
    if (
      configResult &&
      configResult.success &&
      Array.isArray(configResult.data) &&
      configResult.data.length > 0
    ) {
      maxStudents = (configResult.data[0] as Configuration).max_students ?? 40;
    }

    const programs: ProgramRecord[] = [];
    const pageSize = 100;
    let page = 1;
    while (true) {
      const programsResponse = await fetchPrograms(
        null,
        "all",
        "program_code",
        "ASC",
        pageSize,
        page,
      );
      if (!programsResponse.success || !programsResponse.data) {
        throw new Error(
          programsResponse.error || "Failed to fetch programs for sections.",
        );
      }

      programs.push(...programsResponse.data);
      if (programsResponse.data.length < pageSize) break;
      page += 1;
    }
    const allowedProgramCodes =
      subjectProgramCodes === undefined
        ? null
        : new Set(
            subjectProgramCodes.map((programCode) =>
              programCode.trim().toUpperCase(),
            ),
          );

    const generatedSections: string[] = [];

    // Parse tertiary term
    const tertiaryTermLower = tertiaryTerm.toLowerCase();
    const isTertiaryFirstTerm =
      tertiaryTermLower.includes("1") || tertiaryTermLower.includes("1st");
    const tertiaryTermOffset = isTertiaryFirstTerm ? 1 : 2;

    // Parse SHS term (supports Term 1-4)
    const shsTermNum = parseInt(shsTerm.replace(/[^0-9]/g, "")) || 1;
    const shsTermDigit = shsTermNum > 4 ? 4 : shsTermNum < 1 ? 1 : shsTermNum;

    for (const prog of programs) {
      const progCode = prog.program_code.trim();
      if (
        allowedProgramCodes &&
        !allowedProgramCodes.has(progCode.toUpperCase())
      ) {
        continue;
      }
      const yearLevelType = prog.year_level;
      const rawStudents = prog.students;

      const studentsMap: Record<string, unknown> =
        typeof rawStudents === "string"
          ? JSON.parse(rawStudents)
          : rawStudents || {};

      for (const [levelKey, count] of Object.entries(studentsMap)) {
        const studentCount = Number(count) || 0;
        if (studentCount <= 0) continue;

        const isShs =
          String(yearLevelType).toLowerCase() === "shs" ||
          Number(levelKey) >= 11;

        if (isShs) continue;

        const sectionCount = Math.ceil(studentCount / maxStudents);

        for (let s = 1; s <= sectionCount; s++) {
          let sectionCode = "";

          const yearNum = Number(levelKey);
          if (isNaN(yearNum)) continue;

          const yearTermCode = (yearNum - 1) * 2 + tertiaryTermOffset;
          const sectionNumber = 10 + s;
          sectionCode = `${progCode}${yearTermCode}${sectionNumber}`;

          generatedSections.push(sectionCode);
        }
      }
    }

    generatedSections.push(
      ...(shsSubjects
        ? generateShsSectionOfferings(shsSubjects, programs, maxStudents).map(
            (offering) => offering.sectionCode,
          )
        : generateMergedShsSectionCodes(
            programs,
            allowedProgramCodes,
            maxStudents,
          )),
    );

    const uniqueSections = Array.from(new Set(generatedSections));

    return { success: true, sections: uniqueSections };
  } catch (error) {
    console.error("Failed to generate program sections:", error);
    return {
      success: false,
      sections: [],
      error:
        (error as Error).message ||
        "Failed to generate sections for assignment.",
    };
  }
}

export async function assignSubjectsToSections(
  _name: string,
  tertiaryTerm: string,
  precomputedSections?: string[],
  precomputedSubjects?: SubjectRequirementRecord[],
  shsTerm: string = "Term 1",
): Promise<{
  success: boolean;
  assignments: SectionSubjectAssignment[];
  error?: string;
}> {
  try {
    const allSubjects: SubjectRequirementRecord[] = precomputedSubjects || [];
    let sections = precomputedSections;

    if (!sections || sections.length === 0) {
      const sectionResult = await generateProgramSections(
        _name,
        [],
        tertiaryTerm,
        shsTerm,
        allSubjects.map((subject) => subject.program_code || ""),
        allSubjects,
      );
      if (!sectionResult.success || !sectionResult.sections) {
        throw new Error(sectionResult.error || "Failed to generate sections.");
      }
      sections = sectionResult.sections;
    }

    if (allSubjects.length === 0) {
      throw new Error(
        "No precomputed subject requirements provided for section assignment.",
      );
    }

    const assignments: SectionSubjectAssignment[] = [];
    const shsSubjectGroups = new Map(
      getShsSubjectGroupsByProgramMembership(allSubjects).map((group) => [
        group.yearLevel,
        group,
      ]),
    );

    const toAssignedSubjects = (
      subjects: SubjectRequirementRecord[],
    ): AssignedSubjectDetail[] =>
      subjects.map((subject) => ({
        subject_id: subject.subject_id,
        course_code: subject.course_code,
        course_name: subject.course_name,
        lecture_units: Number(subject.lecture_units) || 0,
        lab_units: Number(subject.lab_units) || 0,
        lab_type: subject.lab_type,
        year_term: subject.year_term,
        required_aqs: subject.required_aqs || [],
      }));

    for (const sectionCode of sections) {
      const shsSection = parseShsSectionCode(sectionCode);
      if (shsSection) {
        const gradeGroups = shsSubjectGroups.get(shsSection.yearLevel);
        const group =
          shsSection.specializedGroupNumber === null
            ? gradeGroups?.sharedGroup
            : gradeGroups?.specializedGroups[
                shsSection.specializedGroupNumber - 1
              ];

        if (group?.subjects.length) {
          assignments.push({
            sectionCode,
            subjects: toAssignedSubjects(group.subjects),
            programCodes: group.programCodes,
            scheduleIndependently: shsSection.specializedGroupNumber !== null,
          });
        }
        continue;
      }

      const matchedSubjects = allSubjects.filter((subject) => {
        const subProg = (subject.program_code || "").trim().toUpperCase();
        const yt = (subject.year_term || "").toLowerCase().trim();
        const parsedYearTerm = parseSubjectYearTerm(subject.year_term);
        const isSubjectSHS =
          parsedYearTerm?.isShs ?? (yt.includes("shs") || yt.includes("grade"));

        // Helper: try matching as a tertiary section
        function tryTertiaryMatch(): boolean {
          const match = sectionCode.match(/^(.+?)(\d+)$/);
          if (!match) return false;

          const progCode = match[1].trim().toUpperCase();
          const digits = match[2];

          // Section code format: {ProgramCode}{YearTermCode}{SectionNumber}
          // SectionNumber is always 2 digits (10, 11, 12, ...)
          // YearTermCode = (year - 1) * 2 + termOffset (where termOffset is 1 or 2)
          if (digits.length < 3) {
            return false;
          }

          const yearTermCodeStr = digits.slice(0, -2);
          const yearTermCode = Number(yearTermCodeStr);
          if (isNaN(yearTermCode)) return false;

          if (subProg !== progCode || isSubjectSHS) {
            return false;
          }

          // Reverse-calculate the year from yearTermCode.
          // yearTermCode = (year - 1) * 2 + termOffset
          // termOffset is 1 (1st term) or 2 (2nd term)
          // So: year = floor((yearTermCode - 1) / 2) + 1
          const targetYearNum = Math.floor((yearTermCode - 1) / 2) + 1;

          // Match year using word boundaries to avoid "2" matching "12"
          const yearWord =
            targetYearNum === 1
              ? "1st"
              : targetYearNum === 2
                ? "2nd"
                : targetYearNum === 3
                  ? "3rd"
                  : "4th";

          // Use regex word boundary to match the year ordinal exactly
          const yearRegex = new RegExp(`\\b${yearWord}\\b`, "i");
          const yearMatched =
            parsedYearTerm?.yearLevel === String(targetYearNum) ||
            yearRegex.test(yt);

          // Tertiary year_term only stores the year (e.g. "1st Year"), not the term.
          // The term is already encoded in the section code, so we only match by year.
          return yearMatched;
        }

        return isSubjectSHS ? false : tryTertiaryMatch();
      });

      if (matchedSubjects.length === 0) continue;

      assignments.push({
        sectionCode,
        subjects: toAssignedSubjects(
          mergeDuplicateShsSubjects(matchedSubjects),
        ),
      });
    }

    return { success: true, assignments };
  } catch (error) {
    console.error("Failed to assign subjects to sections:", error);
    return {
      success: false,
      assignments: [],
      error:
        (error as Error).message || "Failed to assign subjects to sections.",
    };
  }
}

export async function generateRoomAndClassSchedules(
  _name: string,
  _curricula: string[],
  tertiaryTerm: string,
  precomputedSections?: string[],
  precomputedSubjects?: SubjectRequirementRecord[],
  shsTerm: string = "Term 1",
  yearRoomPreferences: YearRoomPreferences = {},
  unitMultiplierSettings?: UnitMultiplierRecord | null,
): Promise<ScheduleAssignmentResult> {
  try {
    let activeUnitMultiplierSettings = unitMultiplierSettings;
    if (activeUnitMultiplierSettings === undefined) {
      const multipliersResult = await fetchUnitMultipliers();
      if (!multipliersResult.success) {
        throw new Error(
          multipliersResult.error || "Failed to fetch unit multipliers.",
        );
      }
      activeUnitMultiplierSettings = resolveSingleUnitMultiplierRecord(
        multipliersResult.data,
      );
    }

    const roomsResult = await getRoomsForGeneration();
    if (!roomsResult.success || !roomsResult.data) {
      throw new Error(
        roomsResult.error || "Failed to fetch rooms for generation.",
      );
    }
    const rooms: RoomForGeneration[] = roomsResult.data;

    const breakPeriodsResult = await fetchBreakPeriods(
      null,
      "day_of_week",
      "ASC",
      -1,
      1,
    );
    const breakPeriods: BreakPeriodRecord[] =
      (breakPeriodsResult?.data as BreakPeriodRecord[]) || [];

    const lecRoomTypeResult = await fetchLecRoomID();
    const lecRoomData =
      lecRoomTypeResult.success && lecRoomTypeResult.data
        ? (lecRoomTypeResult.data as Array<{ room_type_id: string }>)
        : [];
    const lectureRoomTypeId =
      lecRoomData.length > 0 ? lecRoomData[0].room_type_id : null;

    // Fetch room types to identify kitchen labs
    const roomTypesResult = await fetchRoomTypeList(null, "ASC", -1, 1);
    const kitchenRoomTypeIds = new Set<string>();
    const ojtRoomTypeIds = new Set<string>();
    if (roomTypesResult.success && roomTypesResult.data) {
      for (const rt of roomTypesResult.data) {
        if (rt.value && rt.value.toLowerCase().includes("kitchen")) {
          kitchenRoomTypeIds.add(rt.room_type_id);
        }
        if (rt.value?.trim().toLowerCase() === "ojt") {
          ojtRoomTypeIds.add(rt.room_type_id.trim().toLowerCase());
        }
      }
    }

    let subjectsToUse = precomputedSubjects;
    if (!subjectsToUse || subjectsToUse.length === 0) {
      const fetchedSubjects = await fetchSubjectsForGeneration(
        _curricula,
        tertiaryTerm,
      );
      if (!fetchedSubjects.success) {
        throw new Error(fetchedSubjects.error || "Failed to fetch subjects.");
      }
      subjectsToUse = fetchedSubjects.data;
    }

    const assignmentResult = await assignSubjectsToSections(
      _name,
      tertiaryTerm,
      precomputedSections,
      subjectsToUse,
      shsTerm,
    );
    if (!assignmentResult.success || !assignmentResult.assignments) {
      throw new Error(
        assignmentResult.error ||
          "Failed to resolve section subject assignments.",
      );
    }
    const assignmentsWithoutOjt = excludeOjtLaboratoryComponents(
      assignmentResult.assignments,
      ojtRoomTypeIds,
    );
    const sharedAssignments = getAssignmentsWithSharedCrossTrackSubjects(
      assignmentsWithoutOjt,
    );
    const sectionAssignments = applyUnitMultipliersToAssignments(
      getPrimarySectionAssignments(sharedAssignments),
      activeUnitMultiplierSettings,
      isShsScheduleSection,
    );
    const crossTrackAssignments =
      getCrossTrackAssignmentsToInherit(sharedAssignments);
    const shsProgramCodesBySection = new Map(
      sharedAssignments
        .filter((assignment) => assignment.programCodes)
        .map((assignment) => [
          assignment.sectionCode,
          assignment.programCodes || [],
        ]),
    );

    const days: string[] = [
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ];
    const timeSlots: string[] = generateTimeSlots("07:00", "22:00", 30);
    const shsTimeSlots: string[] = generateTimeSlots("07:00", "18:00", 30);

    const occupiedRoomSlots = new Set<string>();
    const occupiedSectionSlots = new Set<string>();
    const occupiedCourseSlots = new Set<string>();
    const occupiedSubjectTimeSlots = new Set<string>();
    const getSectionConflictKeys = (sectionCode: string) => {
      const programCodes = shsProgramCodesBySection.get(sectionCode);
      if (!programCodes?.length) return [];
      const mergedSectionCode = getMergedShsSectionCode(sectionCode);
      return programCodes.map(
        (programCode) =>
          `${mergedSectionCode}::SHS::${programCode.trim().toUpperCase()}`,
      );
    };
    const isSectionSlotOccupied = (
      sectionCode: string,
      day: string,
      slot: string,
    ) =>
      [sectionCode, ...getSectionConflictKeys(sectionCode)].some((key) =>
        occupiedSectionSlots.has(`${key}_${day}_${slot}`),
      );
    const occupySectionSlot = (
      sectionCode: string,
      day: string,
      slot: string,
    ) => {
      for (const key of [sectionCode, ...getSectionConflictKeys(sectionCode)]) {
        occupiedSectionSlots.add(`${key}_${day}_${slot}`);
      }
    };
    const sectionActiveDays = new Map<string, Set<string>>();

    // Track how many distinct subjects are scheduled on each day per section.
    // Used to balance: fill each of 5 days with 2 subjects first, then rotate 1 per day.
    const sectionDaySubjectCount = new Map<string, Map<string, number>>();

    const tierVacantDays = new Map<string, Set<string>>();
    const sectionPreferredVacantDay = new Map<string, string>();

    const shsDays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

    // Count subjects per tertiary section to balance day selection across the week.
    // Sections with more subjects should have their vacant day on the most crowded day,
    // so their active days are the least crowded ones.
    const sectionSubjectCount = new Map<string, number>();
    for (const assignment of sectionAssignments) {
      if (!isShsScheduleSection(assignment)) {
        sectionSubjectCount.set(
          assignment.sectionCode,
          assignment.subjects.length,
        );
      }
    }

    // Track cumulative subject load per day across all tertiary sections in a tier.
    // Used to pick the vacant day as the most loaded day, spreading schedules evenly.
    const tierDayLoad = new Map<string, Map<string, number>>();

    for (const assignment of sectionAssignments) {
      const sectionCode = assignment.sectionCode;
      const isShsSection = isShsScheduleSection(assignment);

      if (isShsSection) {
        // SHS sections always use Mon-Fri; Saturday is the fixed vacant day
        sectionPreferredVacantDay.set(sectionCode, "Saturday");
        sectionActiveDays.set(sectionCode, new Set(shsDays));
        continue;
      }

      // Tertiary sections: select 5 active days from Mon-Sat with a preferred vacant day
      const tierMatch = sectionCode.match(/^([A-Z]+\d+)/);
      const tierKey = tierMatch
        ? tierMatch[1].slice(0, -1)
        : sectionCode.slice(0, 5);

      if (!tierVacantDays.has(tierKey)) {
        tierVacantDays.set(tierKey, new Set<string>());
      }
      const usedVacantDaysForTier = tierVacantDays.get(tierKey)!;

      if (!tierDayLoad.has(tierKey)) {
        tierDayLoad.set(tierKey, new Map());
        for (const day of days) {
          tierDayLoad.get(tierKey)!.set(day, 0);
        }
      }
      const dayLoad = tierDayLoad.get(tierKey)!;

      // Choose the vacant day as the day with the highest current load (most crowded).
      // This way the section's 5 active days will be the least crowded days.
      // If all days have equal load, fall back to the first unused day for variety.
      const subjectCount = sectionSubjectCount.get(sectionCode) || 0;
      let chosenVacantDay: string;

      const maxLoad = Math.max(...days.map((d) => dayLoad.get(d) || 0));
      const maxLoadDays = days.filter((d) => (dayLoad.get(d) || 0) === maxLoad);

      if (maxLoadDays.length > 0) {
        // Among days with max load, prefer unused vacant days for variety
        const unusedMaxDays = maxLoadDays.filter(
          (d) => !usedVacantDaysForTier.has(d),
        );
        if (unusedMaxDays.length > 0) {
          chosenVacantDay = unusedMaxDays[0];
        } else if (usedVacantDaysForTier.size < days.length) {
          // All max-load days are used; pick first unused day
          chosenVacantDay = days.find((d) => !usedVacantDaysForTier.has(d))!;
        } else {
          // All days used as vacant days; pick the max load day
          chosenVacantDay = maxLoadDays[0];
        }
      } else {
        chosenVacantDay = days[0];
      }

      // Update day loads: add subject count to all days EXCEPT the chosen vacant day
      // (since the section won't have classes on its vacant day)
      for (const day of days) {
        if (day !== chosenVacantDay) {
          dayLoad.set(day, (dayLoad.get(day) || 0) + subjectCount);
        }
      }

      usedVacantDaysForTier.add(chosenVacantDay);
      sectionPreferredVacantDay.set(sectionCode, chosenVacantDay);
      sectionActiveDays.set(sectionCode, new Set<string>());
    }

    const scheduleEntries: ScheduleEntry[] = [];

    // Track scheduled components for same-day pairing: key = "sectionCode_subjectId_componentType"
    const scheduledComponents = new Map<
      string,
      { day: string; startIndex: number; endIndex: number }
    >();

    // Initialize day subject count map for each section
    for (const assignment of sectionAssignments) {
      if (!sectionDaySubjectCount.has(assignment.sectionCode)) {
        sectionDaySubjectCount.set(assignment.sectionCode, new Map());
      }
      for (const day of days) {
        sectionDaySubjectCount.get(assignment.sectionCode)!.set(day, 0);
      }
    }

    /**
     * Return the 5 active days for a section sorted by subject count (ascending).
     * Days with fewer subjects come first, ensuring balanced distribution:
     * - First 10 subjects: 2 per day across 5 days
     * - Remaining subjects: 1 per day, rotating through the 5 days
     * If fewer than 5 active days, also consider inactive days that can be added.
     */
    function getDaysSortedBySubjectCount(
      sectionCode: string,
      preferredVacantDay: string,
    ): string[] {
      const activeDays = sectionActiveDays.get(sectionCode)!;
      const dayCounts = sectionDaySubjectCount.get(sectionCode)!;

      // Build list of candidate days: active days first, then inactive days that can be added
      const candidateDays: string[] = [];

      // Add active days
      for (const day of days) {
        if (activeDays.has(day)) {
          candidateDays.push(day);
        }
      }

      // If fewer than 5 active days, add inactive days (excluding preferred vacant day if still building)
      if (activeDays.size < 5) {
        for (const day of days) {
          if (!activeDays.has(day) && day !== preferredVacantDay) {
            candidateDays.push(day);
          }
        }
        // Add preferred vacant day last
        candidateDays.push(preferredVacantDay);
      }

      // Sort by subject count ascending, then by day order for stability
      const dayOrder: Record<string, number> = {};
      days.forEach((d, i) => (dayOrder[d] = i));

      candidateDays.sort((a, b) => {
        const countA = dayCounts.get(a) || 0;
        const countB = dayCounts.get(b) || 0;
        if (countA !== countB) return countA - countB;
        return dayOrder[a] - dayOrder[b];
      });

      return candidateDays;
    }

    let placementsSinceYield = 0;
    const yieldDuringPlacement = async () => {
      placementsSinceYield++;
      if (placementsSinceYield % 4 === 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    };

    // Helper to schedule a single subject, preserving all existing logic
    function scheduleSubject(
      subject: AssignedSubjectDetail,
      sectionCode: string,
      sectionTimeSlots: string[],
      preferredVacantDay: string,
      preferBefore6PM: boolean = false,
    ) {
      const lectureUnits = subject.lecture_units || 0;
      const labUnits = subject.lab_units || 0;

      const lecHours = lectureUnits * 1.0;
      const labHours = labUnits * 1.0;

      const hasLecture = lectureUnits > 0;
      const hasLab = labUnits > 0;

      // Kitchen labs always schedule independently to avoid sharing the same room
      const isKitchenLab =
        subject.lab_type && kitchenRoomTypeIds.has(subject.lab_type);

      let scheduledDay: string | null = null;

      if (
        hasLecture &&
        hasLab &&
        !isKitchenLab &&
        !isOjtLabType(subject.lab_type, ojtRoomTypeIds)
      ) {
        // New pairing logic: try to schedule both components on the same day in adjacent slots
        const paired = trySchedulePaired(
          subject,
          sectionCode,
          sectionTimeSlots,
          preferredVacantDay,
          preferBefore6PM,
          lecHours,
          labHours,
          sectionDaySubjectCount,
        );
        if (paired) {
          // Find which day the paired subject was scheduled on from scheduleEntries
          const entryCount = scheduleEntries.length;
          if (entryCount >= 2) {
            scheduledDay = scheduleEntries[entryCount - 2].day;
          }
          // Increment subject count for the day where this subject was placed
          if (scheduledDay) {
            const dayCounts = sectionDaySubjectCount.get(sectionCode)!;
            dayCounts.set(scheduledDay, (dayCounts.get(scheduledDay) || 0) + 1);
          }
          return;
        }
      }

      // Fallback: independent scheduling if pairing failed or not applicable
      const scheduledComponentDays = new Set<string>();

      const scheduleComponentMeetings = (
        componentType: "LECTURE" | "LABORATORY",
        durationUnits: number,
        roomTypeId: string | null,
      ) => {
        const meetings = splitScheduleMeetingUnits(durationUnits);
        meetings.forEach((meetingUnits, meetingIndex) => {
          const result = scheduleSession(
            subject,
            sectionCode,
            componentType,
            meetingUnits,
            rooms,
            days,
            sectionTimeSlots,
            occupiedRoomSlots,
            occupiedSectionSlots,
            occupiedCourseSlots,
            occupiedSubjectTimeSlots,
            sectionActiveDays,
            scheduleEntries,
            preferredVacantDay,
            breakPeriods,
            subject.lab_type,
            roomTypeId,
            preferBefore6PM,
            sectionDaySubjectCount,
            ojtRoomTypeIds,
            meetingUnits,
            meetings.length > 1 ? meetingIndex : undefined,
            componentType === "LECTURE"
              ? getYearRoomPreferenceIds(yearRoomPreferences, subject.year_term)
              : undefined,
            getSectionConflictKeys(sectionCode),
          );
          if (result) scheduledComponentDays.add(result.day);
        });
      };

      if (hasLecture) {
        scheduleComponentMeetings("LECTURE", lecHours, lectureRoomTypeId);
      }

      if (hasLab) {
        scheduleComponentMeetings("LABORATORY", labHours, lectureRoomTypeId);
      }

      for (const day of scheduledComponentDays) {
        const dayCounts = sectionDaySubjectCount.get(sectionCode)!;
        dayCounts.set(day, (dayCounts.get(day) || 0) + 1);
      }
    }

    // Try to schedule lecture and lab on the same day.
    // Strategy: find the earliest available time for the lab first (since lab phases run first),
    // then check if the lecture can fit immediately after without hitting a break or conflict.
    // If pairing would hit a break or conflict, return false so components schedule independently.
    // Skip pairing entirely if combined units (lec + lab) >= 4, as it would be too many units for one day.
    function trySchedulePaired(
      subject: AssignedSubjectDetail,
      sectionCode: string,
      sectionTimeSlots: string[],
      preferredVacantDay: string,
      preferBefore6PM: boolean,
      lecHours: number,
      labHours: number,
      sectionDaySubjectCount: Map<string, Map<string, number>>,
    ): boolean {
      // Skip pairing if combined units would be 4 or more
      if (lecHours + labHours >= 4) return false;

      const lecSlotsNeeded = Math.ceil((lecHours * 60) / 30);
      const labSlotsNeeded = Math.ceil((labHours * 60) / 30);
      const activeDays = sectionActiveDays.get(sectionCode)!;
      const prioritizedDays = getDaysSortedBySubjectCount(
        sectionCode,
        preferredVacantDay,
      );

      const labRooms = getFilteredRooms(
        "LABORATORY",
        rooms,
        subject.lab_type,
        null,
      );
      const lecRooms = getRoomOptionsForPreference(
        getFilteredRooms("LECTURE", rooms, subject.lab_type, lectureRoomTypeId),
        getYearRoomPreferenceIds(yearRoomPreferences, subject.year_term),
      );

      // Helper to find the earliest available lab start slot on a given day.
      // Scans from the beginning, skipping occupied blocks and break periods.
      function findEarliestLabSlot(
        day: string,
        checkBefore6PM: boolean,
      ): number | null {
        for (let i = 0; i <= sectionTimeSlots.length - labSlotsNeeded; i++) {
          const labSlots = sectionTimeSlots.slice(i, i + labSlotsNeeded);

          // Skip if lab hits a break
          if (labSlots.some((slot) => isBreakTime(day, slot, breakPeriods))) {
            let jumped = false;
            for (let j = 0; j < labSlotsNeeded; j++) {
              if (isBreakTime(day, labSlots[j], breakPeriods)) {
                i = i + j;
                jumped = true;
                break;
              }
            }
            if (jumped) continue;
          }

          // Skip if lab slots are occupied by section or subject
          let occupied = false;
          for (let j = 0; j < labSlotsNeeded; j++) {
            const slot = labSlots[j];
            if (
              isSectionSlotOccupied(sectionCode, day, slot) ||
              occupiedSubjectTimeSlots.has(
                getSubjectTimeSlotKey(subject.subject_id, day, slot),
              )
            ) {
              occupied = true;
              i = i + j;
              break;
            }
          }
          if (occupied) continue;

          // Check lab course conflict
          const labFree = labSlots.every(
            (slot) =>
              !occupiedCourseSlots.has(
                getSubjectComponentSlotKey(
                  subject.subject_id,
                  "LABORATORY",
                  day,
                  slot,
                ),
              ),
          );
          if (!labFree) {
            i = i + labSlotsNeeded - 1;
            continue;
          }

          // Check before-6-PM preference for the combined block (lab + lec)
          const combinedEnd = i + labSlotsNeeded + lecSlotsNeeded;
          if (checkBefore6PM && combinedEnd <= sectionTimeSlots.length) {
            const lastSlot = sectionTimeSlots[combinedEnd - 1];
            const endTime = lastSlot.split(" - ")[1];
            const endMinutes = timeToMinutes(endTime);
            if (endMinutes > 18 * 60) {
              continue;
            }
          }

          return i;
        }
        return null;
      }

      // For each day, find earliest lab slot, then check if lecture can pair immediately after
      for (const day of prioritizedDays) {
        if (
          day === preferredVacantDay &&
          activeDays.size < 5 &&
          activeDays.size > 0
        )
          continue;
        if (!activeDays.has(day) && activeDays.size >= 5) continue;

        const labStart = findEarliestLabSlot(day, preferBefore6PM);
        if (labStart === null) continue;

        // Skip pairing if the lab component would start at 6 PM or later
        const labStartTime = sectionTimeSlots[labStart].split(" - ")[0];
        const labStartMinutes = timeToMinutes(labStartTime);
        if (labStartMinutes >= 18 * 60) continue;

        const labSlots = sectionTimeSlots.slice(
          labStart,
          labStart + labSlotsNeeded,
        );
        const lecStart = labStart + labSlotsNeeded;

        // Check if lecture fits within the time slots
        if (lecStart + lecSlotsNeeded > sectionTimeSlots.length) continue;

        const lecSlots = sectionTimeSlots.slice(
          lecStart,
          lecStart + lecSlotsNeeded,
        );

        // Check if lecture hits a break — if so, skip pairing for this day
        if (lecSlots.some((slot) => isBreakTime(day, slot, breakPeriods)))
          continue;

        // Check if lecture slots are occupied by section or subject
        let lecOccupied = false;
        for (const slot of lecSlots) {
          if (
            isSectionSlotOccupied(sectionCode, day, slot) ||
            occupiedSubjectTimeSlots.has(
              getSubjectTimeSlotKey(subject.subject_id, day, slot),
            )
          ) {
            lecOccupied = true;
            break;
          }
        }
        if (lecOccupied) continue;

        // Check lecture course conflict
        const lecFree = lecSlots.every(
          (slot) =>
            !occupiedCourseSlots.has(
              getSubjectComponentSlotKey(
                subject.subject_id,
                "LECTURE",
                day,
                slot,
              ),
            ),
        );
        if (!lecFree) continue;

        // Find available rooms
        let labRoom: RoomForGeneration | null = null;
        let lecRoom: RoomForGeneration | null = null;

        for (const room of labRooms) {
          if (
            labSlots.every(
              (slot) =>
                !occupiedRoomSlots.has(`${room.room_id}_${day}_${slot}`),
            )
          ) {
            labRoom = room;
            break;
          }
        }
        for (const room of lecRooms) {
          if (
            lecSlots.every(
              (slot) =>
                !occupiedRoomSlots.has(`${room.room_id}_${day}_${slot}`),
            )
          ) {
            lecRoom = room;
            break;
          }
        }

        if (labRoom && lecRoom) {
          // Schedule Lab first
          labSlots.forEach((slot) => {
            occupySectionSlot(sectionCode, day, slot);
            occupiedRoomSlots.add(`${labRoom.room_id}_${day}_${slot}`);
            occupiedCourseSlots.add(
              getSubjectComponentSlotKey(
                subject.subject_id,
                "LABORATORY",
                day,
                slot,
              ),
            );
            occupiedSubjectTimeSlots.add(
              getSubjectTimeSlotKey(subject.subject_id, day, slot),
            );
          });
          activeDays.add(day);

          const labStartTime = labSlots[0].split(" - ")[0];
          const labEndTime = labSlots[labSlots.length - 1].split(" - ")[1];
          scheduleEntries.push({
            sectionCode,
            subjectId: subject.subject_id,
            courseCode: subject.course_code,
            courseName: subject.course_name,
            componentType: "LABORATORY",
            units: subject.lab_units,
            roomId: labRoom.room_id,
            roomName: labRoom.room_name || "Unassigned Room",
            day,
            startTime: labStartTime,
            endTime: labEndTime,
            type: "laboratory",
            teacherId: null,
            teacherName: null,
          });
          scheduledComponents.set(
            `${sectionCode}_${subject.subject_id}_LABORATORY`,
            {
              day,
              startIndex: labStart,
              endIndex: labStart + labSlotsNeeded,
            },
          );

          // Schedule Lecture immediately after
          lecSlots.forEach((slot) => {
            occupySectionSlot(sectionCode, day, slot);
            occupiedRoomSlots.add(`${lecRoom.room_id}_${day}_${slot}`);
            occupiedCourseSlots.add(
              getSubjectComponentSlotKey(
                subject.subject_id,
                "LECTURE",
                day,
                slot,
              ),
            );
            occupiedSubjectTimeSlots.add(
              getSubjectTimeSlotKey(subject.subject_id, day, slot),
            );
          });

          const lecStartTime = lecSlots[0].split(" - ")[0];
          const lecEndTime = lecSlots[lecSlots.length - 1].split(" - ")[1];
          scheduleEntries.push({
            sectionCode,
            subjectId: subject.subject_id,
            courseCode: subject.course_code,
            courseName: subject.course_name,
            componentType: "LECTURE",
            units: subject.lecture_units,
            roomId: lecRoom.room_id,
            roomName: lecRoom.room_name || "Unassigned Room",
            day,
            startTime: lecStartTime,
            endTime: lecEndTime,
            type: "lecture",
            teacherId: null,
            teacherName: null,
          });
          scheduledComponents.set(
            `${sectionCode}_${subject.subject_id}_LECTURE`,
            {
              day,
              startIndex: lecStart,
              endIndex: lecStart + lecSlotsNeeded,
            },
          );

          return true;
        }
      }

      // If preferBefore6PM failed, retry without the constraint
      if (preferBefore6PM) {
        for (const day of prioritizedDays) {
          if (
            day === preferredVacantDay &&
            activeDays.size < 5 &&
            activeDays.size > 0
          )
            continue;
          if (!activeDays.has(day) && activeDays.size >= 5) continue;

          // Find earliest lab slot without before-6-PM constraint
          let labStart: number | null = null;
          for (let i = 0; i <= sectionTimeSlots.length - labSlotsNeeded; i++) {
            const labSlots = sectionTimeSlots.slice(i, i + labSlotsNeeded);

            if (labSlots.some((slot) => isBreakTime(day, slot, breakPeriods))) {
              let jumped = false;
              for (let j = 0; j < labSlotsNeeded; j++) {
                if (isBreakTime(day, labSlots[j], breakPeriods)) {
                  i = i + j;
                  jumped = true;
                  break;
                }
              }
              if (jumped) continue;
            }

            let occupied = false;
            for (let j = 0; j < labSlotsNeeded; j++) {
              const slot = labSlots[j];
              if (
                isSectionSlotOccupied(sectionCode, day, slot) ||
                occupiedSubjectTimeSlots.has(
                  getSubjectTimeSlotKey(subject.subject_id, day, slot),
                )
              ) {
                occupied = true;
                i = i + j;
                break;
              }
            }
            if (occupied) continue;

            const labFree = labSlots.every(
              (slot) =>
                !occupiedCourseSlots.has(
                  getSubjectComponentSlotKey(
                    subject.subject_id,
                    "LABORATORY",
                    day,
                    slot,
                  ),
                ),
            );
            if (!labFree) {
              i = i + labSlotsNeeded - 1;
              continue;
            }

            labStart = i;
            break;
          }

          if (labStart === null) continue;

          // Skip pairing if the lab component would start at 6 PM or later
          const labStartTime = sectionTimeSlots[labStart].split(" - ")[0];
          const labStartMinutes = timeToMinutes(labStartTime);
          if (labStartMinutes >= 18 * 60) continue;

          const labSlots = sectionTimeSlots.slice(
            labStart,
            labStart + labSlotsNeeded,
          );
          const lecStart = labStart + labSlotsNeeded;

          if (lecStart + lecSlotsNeeded > sectionTimeSlots.length) continue;

          const lecSlots = sectionTimeSlots.slice(
            lecStart,
            lecStart + lecSlotsNeeded,
          );

          // Check if lecture hits a break — skip pairing
          if (lecSlots.some((slot) => isBreakTime(day, slot, breakPeriods)))
            continue;

          let lecOccupied = false;
          for (const slot of lecSlots) {
            if (
              isSectionSlotOccupied(sectionCode, day, slot) ||
              occupiedSubjectTimeSlots.has(
                getSubjectTimeSlotKey(subject.subject_id, day, slot),
              )
            ) {
              lecOccupied = true;
              break;
            }
          }
          if (lecOccupied) continue;

          const lecFree = lecSlots.every(
            (slot) =>
              !occupiedCourseSlots.has(
                getSubjectComponentSlotKey(
                  subject.subject_id,
                  "LECTURE",
                  day,
                  slot,
                ),
              ),
          );
          if (!lecFree) continue;

          let labRoom: RoomForGeneration | null = null;
          let lecRoom: RoomForGeneration | null = null;

          for (const room of labRooms) {
            if (
              labSlots.every(
                (slot) =>
                  !occupiedRoomSlots.has(`${room.room_id}_${day}_${slot}`),
              )
            ) {
              labRoom = room;
              break;
            }
          }
          for (const room of lecRooms) {
            if (
              lecSlots.every(
                (slot) =>
                  !occupiedRoomSlots.has(`${room.room_id}_${day}_${slot}`),
              )
            ) {
              lecRoom = room;
              break;
            }
          }

          if (labRoom && lecRoom) {
            labSlots.forEach((slot) => {
              occupySectionSlot(sectionCode, day, slot);
              occupiedRoomSlots.add(`${labRoom.room_id}_${day}_${slot}`);
              occupiedCourseSlots.add(
                getSubjectComponentSlotKey(
                  subject.subject_id,
                  "LABORATORY",
                  day,
                  slot,
                ),
              );
              occupiedSubjectTimeSlots.add(
                getSubjectTimeSlotKey(subject.subject_id, day, slot),
              );
            });
            activeDays.add(day);

            scheduleEntries.push({
              sectionCode,
              subjectId: subject.subject_id,
              courseCode: subject.course_code,
              courseName: subject.course_name,
              componentType: "LABORATORY",
              units: subject.lab_units,
              roomId: labRoom.room_id,
              roomName: labRoom.room_name || "Unassigned Room",
              day,
              startTime: labSlots[0].split(" - ")[0],
              endTime: labSlots[labSlots.length - 1].split(" - ")[1],
              type: "laboratory",
              teacherId: null,
              teacherName: null,
            });
            scheduledComponents.set(
              `${sectionCode}_${subject.subject_id}_LABORATORY`,
              {
                day,
                startIndex: labStart,
                endIndex: labStart + labSlotsNeeded,
              },
            );

            lecSlots.forEach((slot) => {
              occupySectionSlot(sectionCode, day, slot);
              occupiedRoomSlots.add(`${lecRoom.room_id}_${day}_${slot}`);
              occupiedCourseSlots.add(
                getSubjectComponentSlotKey(
                  subject.subject_id,
                  "LECTURE",
                  day,
                  slot,
                ),
              );
              occupiedSubjectTimeSlots.add(
                getSubjectTimeSlotKey(subject.subject_id, day, slot),
              );
            });

            scheduleEntries.push({
              sectionCode,
              subjectId: subject.subject_id,
              courseCode: subject.course_code,
              courseName: subject.course_name,
              componentType: "LECTURE",
              units: subject.lecture_units,
              roomId: lecRoom.room_id,
              roomName: lecRoom.room_name || "Unassigned Room",
              day,
              startTime: lecSlots[0].split(" - ")[0],
              endTime: lecSlots[lecSlots.length - 1].split(" - ")[1],
              type: "lecture",
              teacherId: null,
              teacherName: null,
            });
            scheduledComponents.set(
              `${sectionCode}_${subject.subject_id}_LECTURE`,
              {
                day,
                startIndex: lecStart,
                endIndex: lecStart + lecSlotsNeeded,
              },
            );

            return true;
          }
        }
      }

      return false;
    }

    // Categorize sections into SHS and Tertiary
    const shsAssignments: SectionSubjectAssignment[] = [];
    const tertiaryAssignments: SectionSubjectAssignment[] = [];

    for (const assignment of sectionAssignments) {
      const isShsSection = isShsScheduleSection(assignment);
      if (isShsSection) {
        shsAssignments.push(assignment);
      } else {
        tertiaryAssignments.push(assignment);
      }
    }

    const placementPhaseStats: Array<{
      phase: string;
      entriesAdded: number;
      totalEntries: number;
    }> = [];
    let phaseEntryStart = scheduleEntries.length;

    // Phase 1: SHS Lab schedules (subjects with lab units, including combined lec+lab)
    for (const assignment of shsAssignments) {
      const { sectionCode, subjects } = assignment;
      const preferredVacantDay =
        sectionPreferredVacantDay.get(sectionCode) || "Saturday";
      const sectionTimeSlots = shsTimeSlots;

      for (const subject of subjects) {
        const labUnits = subject.lab_units || 0;
        if (labUnits > 0) {
          scheduleSubject(
            subject,
            sectionCode,
            sectionTimeSlots,
            preferredVacantDay,
            false,
          );
          await yieldDuringPlacement();
        }
      }
    }
    placementPhaseStats.push({
      phase: "SHS lab-bearing subjects",
      entriesAdded: scheduleEntries.length - phaseEntryStart,
      totalEntries: scheduleEntries.length,
    });
    phaseEntryStart = scheduleEntries.length;

    // Phase 2: Tertiary Lab schedules (subjects with lab units, including combined lec+lab)
    for (const assignment of tertiaryAssignments) {
      const { sectionCode, subjects } = assignment;
      const preferredVacantDay =
        sectionPreferredVacantDay.get(sectionCode) || "Saturday";
      const sectionTimeSlots = timeSlots;

      for (const subject of subjects) {
        const labUnits = subject.lab_units || 0;
        if (labUnits > 0) {
          scheduleSubject(
            subject,
            sectionCode,
            sectionTimeSlots,
            preferredVacantDay,
            true,
          );
          await yieldDuringPlacement();
        }
      }
    }
    placementPhaseStats.push({
      phase: "Tertiary lab-bearing subjects",
      entriesAdded: scheduleEntries.length - phaseEntryStart,
      totalEntries: scheduleEntries.length,
    });
    phaseEntryStart = scheduleEntries.length;

    // Phase 3: SHS Discussion/Lecture schedules (subjects without lab units)
    for (const assignment of shsAssignments) {
      const { sectionCode, subjects } = assignment;
      const preferredVacantDay =
        sectionPreferredVacantDay.get(sectionCode) || "Saturday";
      const sectionTimeSlots = shsTimeSlots;

      for (const subject of subjects) {
        const labUnits = subject.lab_units || 0;
        const lectureUnits = subject.lecture_units || 0;
        if (labUnits === 0 && lectureUnits > 0) {
          scheduleSubject(
            subject,
            sectionCode,
            sectionTimeSlots,
            preferredVacantDay,
            false,
          );
          await yieldDuringPlacement();
        }
      }
    }
    placementPhaseStats.push({
      phase: "SHS lecture-only subjects",
      entriesAdded: scheduleEntries.length - phaseEntryStart,
      totalEntries: scheduleEntries.length,
    });
    phaseEntryStart = scheduleEntries.length;

    // Phase 4: Tertiary Discussion/Lecture schedules (subjects without lab units)
    for (const assignment of tertiaryAssignments) {
      const { sectionCode, subjects } = assignment;
      const preferredVacantDay =
        sectionPreferredVacantDay.get(sectionCode) || "Saturday";
      const sectionTimeSlots = timeSlots;

      for (const subject of subjects) {
        const labUnits = subject.lab_units || 0;
        const lectureUnits = subject.lecture_units || 0;
        if (labUnits === 0 && lectureUnits > 0) {
          scheduleSubject(
            subject,
            sectionCode,
            sectionTimeSlots,
            preferredVacantDay,
            true,
          );
          await yieldDuringPlacement();
        }
      }
    }
    placementPhaseStats.push({
      phase: "Tertiary lecture-only subjects",
      entriesAdded: scheduleEntries.length - phaseEntryStart,
      totalEntries: scheduleEntries.length,
    });

    const subjectsById = new Map(
      sectionAssignments.flatMap((assignment) =>
        assignment.subjects.map((subject) => [subject.subject_id, subject]),
      ),
    );
    const requiredEntries: ScheduleEntry[] = sectionAssignments.flatMap(
      ({ sectionCode, subjects }) =>
        subjects.flatMap((subject) =>
          (
            [
              ["LECTURE", subject.lecture_units],
              ["LABORATORY", subject.lab_units],
            ] as const
          )
            .filter(([, units]) => units > 0)
            .flatMap(([componentType, units]) => {
              const meetingUnits = splitScheduleMeetingUnits(units);
              return meetingUnits.map((meetingDuration, meetingIndex) => {
                const duration = Math.ceil((meetingDuration * 60) / 30) * 30;
                return {
                  sectionCode,
                  subjectId: subject.subject_id,
                  courseCode: subject.course_code,
                  courseName: subject.course_name,
                  componentType,
                  meetingIndex:
                    meetingUnits.length > 1 ? meetingIndex : undefined,
                  units: meetingDuration,
                  roomId: null,
                  roomName:
                    componentType === "LABORATORY" &&
                    isOjtLabType(subject.lab_type, ojtRoomTypeIds)
                      ? "No Room Required"
                      : "Unassigned Room",
                  day: "Monday",
                  startTime: "07:00",
                  endTime: `${String(Math.floor((7 * 60 + duration) / 60)).padStart(2, "0")}:${String((7 * 60 + duration) % 60).padStart(2, "0")}`,
                  type: componentType.toLowerCase(),
                  teacherId: null,
                  teacherName: null,
                };
              });
            }),
        ),
    );
    const assignedSectionCodes = new Set(
      sharedAssignments.map((assignment) => assignment.sectionCode),
    );
    console.info("[AutoScheduleGeneration] Semi-auto assignment resolution", {
      requestedSectionCount: precomputedSections?.length ?? null,
      assignedPrimarySectionCount: sectionAssignments.length,
      crossTrackSectionCount: crossTrackAssignments.length,
      assignedSubjectCount: sectionAssignments.reduce(
        (count, assignment) => count + assignment.subjects.length,
        0,
      ),
      sectionsWithoutAssignments: (precomputedSections || []).filter(
        (sectionCode) => !assignedSectionCodes.has(sectionCode),
      ),
      availableRoomCount: rooms.length,
      breakPeriodCount: breakPeriods.length,
    });
    console.table(
      sectionAssignments.map(({ sectionCode, subjects }) => ({
        sectionCode,
        subjectCount: subjects.length,
        requiredLectures: subjects.filter(
          (subject) => subject.lecture_units > 0,
        ).length,
        requiredLaboratories: subjects.filter(
          (subject) => subject.lab_units > 0,
        ).length,
      })),
    );
    console.info("[AutoScheduleGeneration] Semi-auto greedy placement passes");
    console.table(placementPhaseStats);
    logScheduleComponentDiagnostics(
      "Semi-auto greedy seed before repair",
      sectionAssignments,
      scheduleEntries,
      { requiredEntryPrototypes: requiredEntries.length },
    );
    const shsSectionCodes = new Set(
      sectionAssignments
        .filter(isShsScheduleSection)
        .map((assignment) => assignment.sectionCode),
    );
    const baseRepair = await repairGeneratedScheduleInWorker(
      scheduleEntries,
      requiredEntries,
      {
        days,
        dayStartMinutes: 7 * 60,
        dayEndMinutes: 22 * 60,
        isTimeAllowed: (entry, day, _startTime, endTime) => {
          if (!shsSectionCodes.has(entry.sectionCode)) return true;
          return shsDays.includes(day) && timeToMinutes(endTime) <= 18 * 60;
        },
        isBreakTime: (day, startTime, endTime) => {
          const start = timeToMinutes(startTime);
          const end = timeToMinutes(endTime);
          for (let slotStart = start; slotStart < end; slotStart += 30) {
            const slotEnd = Math.min(slotStart + 30, end);
            if (
              isBreakTime(
                day,
                `${String(Math.floor(slotStart / 60)).padStart(2, "0")}:${String(slotStart % 60).padStart(2, "0")} - ${String(Math.floor(slotEnd / 60)).padStart(2, "0")}:${String(slotEnd % 60).padStart(2, "0")}`,
                breakPeriods,
              )
            ) {
              return true;
            }
          }
          return false;
        },
        hasAdditionalConflict: (first, second) =>
          hasSameSubjectConflict(first, second) ||
          haveShsSectionGroupConflict(
            first.sectionCode,
            second.sectionCode,
            shsProgramCodesBySection,
          ),
        getRooms: (entry) => {
          const subject = subjectsById.get(entry.subjectId);
          if (
            entry.componentType === "LABORATORY" &&
            isOjtLabType(subject?.lab_type, ojtRoomTypeIds)
          ) {
            return [{ roomId: null, roomName: "No Room Required" }];
          }
          return getFilteredRooms(
            entry.componentType,
            rooms,
            subject?.lab_type,
            lectureRoomTypeId,
          ).map((room) => ({
            roomId: room.room_id,
            roomName: room.room_name || "Unassigned Room",
          }));
        },
      },
      {
        additionalConflictMode: "same-subject",
        sectionConflictGroups: Array.from(shsProgramCodesBySection.entries()),
      },
    );
    const repairedValidation = validateGeneratedSchedule(
      baseRepair.entries,
      sectionAssignments,
      {
        requireTeachers: false,
        hasAdditionalSectionConflict: (first, second) =>
          haveShsSectionGroupConflict(
            first.sectionCode,
            second.sectionCode,
            shsProgramCodesBySection,
          ),
      },
    );
    const inheritedEntries = inheritCrossTrackScheduleEntries(
      baseRepair.entries,
      crossTrackAssignments,
    );
    const finalScheduleEntries = [...baseRepair.entries, ...inheritedEntries];
    logScheduleComponentDiagnostics(
      "Semi-auto schedule after local-search repair",
      sectionAssignments,
      baseRepair.entries,
      {
        repairComplete: baseRepair.complete,
        movedEntries: baseRepair.movedEntries,
        entriesBeforeRepair: scheduleEntries.length,
        entriesAfterRepair: baseRepair.entries.length,
        crossTrackEntriesInherited: inheritedEntries.length,
        validationIssues: Object.fromEntries(
          Object.entries(repairedValidation).map(([category, issues]) => [
            category,
            issues.length,
          ]),
        ),
      },
    );
    if (baseRepair.unplacedDiagnostics.length > 0) {
      console.warn("Placement diagnostics for remaining required components:");
      console.table(baseRepair.unplacedDiagnostics);
    }
    if (Object.values(repairedValidation).some((issues) => issues.length > 0)) {
      console.table(
        Object.entries(repairedValidation).map(([category, issues]) => ({
          category,
          count: issues.length,
          examples: issues.slice(0, 5).join(" | "),
        })),
      );
    }
    const hasValidationIssues =
      hasBlockingGeneratedScheduleIssues(repairedValidation);
    return {
      success: baseRepair.complete && !hasValidationIssues,
      scheduleEntries: finalScheduleEntries,
      error:
        baseRepair.complete && !hasValidationIssues
          ? undefined
          : formatGeneratedScheduleValidationError(repairedValidation),
    };
  } catch (error) {
    console.error("Failed to generate room and class schedules:", error);
    return {
      success: false,
      scheduleEntries: [],
      error:
        (error as Error).message ||
        "Failed to generate room and class schedules.",
    };
  }
}

/**
 * Teacher-aware schedule generation for full auto mode.
 * Integrates teacher assignment during scheduling with employment type constraints:
 * - All assigned teachers follow their availability windows
 * - Full-Time: weekdays only (M-F), 7AM-6PM
 * - Part-Time Full Load and Part-Time: availability can include evenings and Saturdays
 * - Unset availability defaults to FT Monday-Friday, 7AM-6PM, or PT Monday-Saturday, 7AM-10PM
 */
export async function generateRoomAndClassSchedulesWithTeachers(
  _name: string,
  _curricula: string[],
  tertiaryTerm: string,
  teachersForGeneration: TeacherRecord[],
  precomputedSections?: string[],
  precomputedSubjects?: SubjectRequirementRecord[],
  shsTerm: string = "Term 1",
  testMode: boolean = false,
  templateAssignments: {
    teacher_id: string;
    subject_id: string;
    section_code?: string | null;
    is_active?: boolean;
  }[] = [],
  yearRoomPreferences: YearRoomPreferences = {},
  allowSectionTeacherSwapping: boolean = false,
  generationPhase: 0 | 1 | 2 | 3 | 4 | 5 | 6 = 0,
  phaseZeroSeedEntries?: ScheduleEntry[],
): Promise<ScheduleAssignmentResult> {
  try {
    const needsAvailabilityLookup = teachersForGeneration.some(
      (teacher) =>
        teacher.availability === undefined || teacher.availability === null,
    );
    const availabilityByTeacherId = new Map<string, unknown>();
    if (!testMode && needsAvailabilityLookup) {
      const availabilityResult = await fetchTeachers(
        null,
        "All Statuses",
        "All Departments",
        "surname",
        "ASC",
        -1,
        1,
      );
      if (!availabilityResult.success) {
        throw new Error(
          availabilityResult.error || "Failed to fetch teacher availability.",
        );
      }
      for (const teacher of availabilityResult.data || []) {
        availabilityByTeacherId.set(teacher.teacher_id, teacher.availability);
      }
    }

    if (testMode) {
      const teacherDebugData = teachersForGeneration.map(
        ({
          teacher_id,
          full_name,
          teacher_code,
          department,
          employment_type,
          status,
          aqs,
          fcces,
          preferences,
        }) => ({
          teacher_id,
          full_name,
          teacher_code,
          department,
          employment_type,
          status,
          aqs,
          fcces,
          preferences,
        }),
      );

      console.log(
        `[AutoScheduleGeneration] Received ${teacherDebugData.length} teachers with preferences:\n${JSON.stringify(teacherDebugData, null, 2)}`,
      );
    }

    // Filter active teachers
    const activeTeachers = teachersForGeneration.filter(
      (t) => !t.status || t.status.toLowerCase() !== "inactive",
    );

    // Categorize teachers by employment type
    const fullTimeTeachers: TeacherRecord[] = [];
    const partTimeFullLoadTeachers: TeacherRecord[] = [];
    const partTimeTeachers: TeacherRecord[] = [];

    for (const teacher of activeTeachers) {
      const normalized = (teacher.employment_type || "full_time").toLowerCase();
      if (
        normalized.includes("part-time full load") ||
        normalized.includes("part_time_full_load")
      ) {
        partTimeFullLoadTeachers.push(teacher);
      } else if (normalized.includes("part")) {
        partTimeTeachers.push(teacher);
      } else {
        fullTimeTeachers.push(teacher);
      }
    }

    // 2. Fetch faculty load config
    const configResult = await fetchFacultyLoadConfig();
    const config =
      configResult &&
      configResult.success &&
      Array.isArray(configResult.data) &&
      configResult.data.length > 0
        ? (configResult.data[0] as Configuration)
        : null;

    const facultyLoad = config?.faculty_load ?? {
      full_time: 21,
      part_time: 12,
      part_time_full_load: 18,
    };
    const overloadMax = Number(config?.overload_max ?? 3);

    // 3. Build subject-to-teacher mapping BEFORE scheduling
    // This ensures we know which teacher teaches which subject before placing time slots
    const subjectTeacherMap = new Map<string, string>();
    const subjectTeacherNameMap = new Map<string, string>();
    const teacherLoad = new Map<string, number>();
    const preassignedTeacherBySectionSubject =
      buildTemplateTeacherBySectionSubject(templateAssignments);
    const teacherCandidatesByOfferingKey = new Map<
      string,
      TeacherOfferingForMatching["candidates"]
    >();

    // Fetch subjects for mapping
    let subjectsForMapping = precomputedSubjects;
    if (!subjectsForMapping || subjectsForMapping.length === 0) {
      const fetchedSubjects = await fetchSubjectsForGeneration(
        _curricula,
        tertiaryTerm,
        shsTerm,
      );
      if (fetchedSubjects.success) {
        subjectsForMapping = fetchedSubjects.data;
      }
    }

    const roomTypesResult = await fetchRoomTypeList(null, "ASC", -1, 1);
    const roomTypeNamesById = new Map(
      (roomTypesResult.success ? roomTypesResult.data || [] : []).map(
        (roomType) => [
          roomType.room_type_id.trim().toLowerCase(),
          roomType.value,
        ],
      ),
    );
    const ojtRoomTypeIds = new Set(
      (roomTypesResult.success ? roomTypesResult.data || [] : [])
        .filter((roomType) => roomType.value.trim().toLowerCase() === "ojt")
        .map((roomType) => roomType.room_type_id.trim().toLowerCase()),
    );

    const requirementsResult = await assignSubjectsToSections(
      _name,
      tertiaryTerm,
      precomputedSections,
      subjectsForMapping,
      shsTerm,
    );
    if (!requirementsResult.success || !requirementsResult.assignments) {
      throw new Error(
        requirementsResult.error ||
          "Failed to resolve required section subject components.",
      );
    }
    const sharedAssignments = getAssignmentsWithSharedCrossTrackSubjects(
      requirementsResult.assignments,
    );
    const sourceSectionAssignments =
      getPrimarySectionAssignments(sharedAssignments);
    let sectionAssignments = excludeOjtLaboratoryComponents(
      sourceSectionAssignments,
      ojtRoomTypeIds,
    );
    const multiplierResult = await fetchUnitMultipliers();
    if (!multiplierResult.success) {
      throw new Error(
        multiplierResult.error || "Failed to fetch unit multipliers.",
      );
    }
    const unitMultiplierSettings = resolveSingleUnitMultiplierRecord(
      multiplierResult.data,
    );
    const shsProgramCodesBySection = new Map(
      sharedAssignments
        .filter((assignment) => assignment.programCodes)
        .map((assignment) => [
          assignment.sectionCode,
          assignment.programCodes || [],
        ]),
    );
    const crossTrackAssignments =
      getCrossTrackAssignmentsToInherit(sharedAssignments);
    console.info("[AutoScheduleGeneration] Full-auto teacher matching", {
      activeTeacherCount: activeTeachers.length,
      fullTimeTeacherCount: fullTimeTeachers.length,
      partTimeFullLoadTeacherCount: partTimeFullLoadTeachers.length,
      partTimeTeacherCount: partTimeTeachers.length,
      facultyLoad,
      overloadMax,
      primarySectionCount: sectionAssignments.length,
      crossTrackSectionCount: crossTrackAssignments.length,
      requiredSubjectCount: new Set(
        sectionAssignments.flatMap((assignment) =>
          assignment.subjects.map((subject) => subject.subject_id),
        ),
      ).size,
    });

    if (testMode) {
      const sectionRequirements = sectionAssignments.map(
        ({ sectionCode, subjects }) => ({
          sectionCode,
          subjectCount: subjects.length,
          requiredComponents: subjects.reduce(
            (count, subject) =>
              count +
              Number(subject.lecture_units > 0) +
              Number(subject.lab_units > 0),
            0,
          ),
          subjects: subjects.map(
            ({ course_code, year_term, lecture_units, lab_units }) => ({
              course_code,
              year_term,
              lecture_units,
              lab_units,
            }),
          ),
        }),
      );

      console.log(
        `[AutoScheduleGeneration] Resolved requirements for ${sectionRequirements.length} sections:\n${JSON.stringify(sectionRequirements, null, 2)}`,
      );
    }

    const baseResult = await generateRoomAndClassSchedules(
      _name,
      _curricula,
      tertiaryTerm,
      precomputedSections,
      precomputedSubjects,
      shsTerm,
      yearRoomPreferences,
      unitMultiplierSettings,
    );
    const seedScheduleEntriesByOfferingKey = new Map<string, ScheduleEntry[]>();
    for (const entry of baseResult.scheduleEntries) {
      const offeringKey = getSectionSubjectOfferingKey(
        entry.sectionCode,
        entry.subjectId,
      );
      const offeringEntries =
        seedScheduleEntriesByOfferingKey.get(offeringKey) ?? [];
      offeringEntries.push(entry);
      seedScheduleEntriesByOfferingKey.set(offeringKey, offeringEntries);
    }
    const teacherAssignedScheduleEntries: ScheduleEntry[] = [];

    if (subjectsForMapping) {
      // Helper functions for teacher matching
      function getFacultyLoadLimit(employmentType?: string): number {
        const normalized = (employmentType || "full_time").toLowerCase();
        if (
          normalized.includes("part-time full load") ||
          normalized.includes("part_time_full_load")
        ) {
          return Number(facultyLoad.part_time_full_load ?? 18);
        } else if (normalized.includes("part")) {
          return Number(facultyLoad.part_time ?? 12);
        } else {
          return Number(facultyLoad.full_time ?? 21);
        }
      }

      function teacherAqMatches(
        teacher: TeacherRecord,
        requiredAqs: string[],
      ): boolean {
        if (!requiredAqs || requiredAqs.length === 0) return true;
        if (
          requiredAqs.length === 1 &&
          (requiredAqs[0] === "NULL" || requiredAqs[0] === "")
        ) {
          return true;
        }
        const teacherAqs: string[] = Array.isArray(teacher.aqs)
          ? (teacher.aqs as Array<Record<string, unknown>>)
              .map((item) =>
                item && typeof item === "object" && "aq" in item
                  ? String(item.aq ?? "")
                  : "",
              )
              .filter(Boolean)
          : [];
        return requiredAqs.every((req) =>
          teacherAqs.some((tAq) => tAq.toLowerCase() === req.toLowerCase()),
        );
      }

      function teacherFcceMatches(
        teacher: TeacherRecord,
        courseName: string,
      ): boolean {
        const courseNameLower = courseName.trim().toLowerCase();
        if (!courseNameLower) return true;
        const teacherFcces = Array.isArray(teacher.fcces)
          ? (teacher.fcces as Array<Record<string, unknown>>)
          : [];
        return teacherFcces.some((f) => {
          const fCourse = String(f.course_name ?? "")
            .trim()
            .toLowerCase();
          return fCourse === courseNameLower && f.pass === true;
        });
      }

      function teacherMatchesSelectedOfferingPreferences(
        teacher: TeacherRecord,
        courseName: string,
        courseCode: string,
        yearTerm: string | null | undefined,
      ): boolean {
        return matchesSelectedTeacherOfferingPreferences(
          teacher.preferences,
          courseName,
          courseCode,
          yearTerm,
        );
      }

      // Assign teachers per section offering so parallel sections can use different instructors.
      for (const { key: offeringKey, subject } of getSectionSubjectOfferings(
        sectionAssignments,
      )) {
        const lectureUnits = subject.lecture_units || 0;
        const labUnits = subject.lab_units || 0;
        const totalUnits = lectureUnits + labUnits;
        const courseName = subject.course_name || "";
        const courseCode = subject.course_code || "";
        const requiredAqs = subject.required_aqs || [];
        const preassignedTeacherId =
          preassignedTeacherBySectionSubject.get(offeringKey);
        const offeringTeachers = preassignedTeacherId
          ? activeTeachers.filter(
              (teacher) => teacher.teacher_id === preassignedTeacherId,
            )
          : activeTeachers;
        if (preassignedTeacherId && offeringTeachers.length === 0) {
          throw new Error(
            `The selected template assigns ${courseCode || courseName} to a teacher who is no longer active.`,
          );
        }
        const preferenceRankedTeachers = [...offeringTeachers].sort(
          (a, b) =>
            getTeacherPreferenceMatchScore(
              b.preferences,
              courseName,
              courseCode,
              subject.year_term,
            ) -
            getTeacherPreferenceMatchScore(
              a.preferences,
              courseName,
              courseCode,
              subject.year_term,
            ),
        );
        const scheduleRankedTeachers = rankTeachersByScheduleConflicts(
          preferenceRankedTeachers,
          seedScheduleEntriesByOfferingKey.get(offeringKey) ?? [],
          teacherAssignedScheduleEntries,
        );

        teacherCandidatesByOfferingKey.set(
          offeringKey,
          scheduleRankedTeachers.flatMap((teacher, scheduleRank) => {
            if (
              !preassignedTeacherId &&
              !teacherMatchesSelectedOfferingPreferences(
                teacher,
                courseName,
                courseCode,
                subject.year_term,
              )
            ) {
              return [];
            }

            const aqMatches = teacherAqMatches(teacher, requiredAqs);
            const fcceMatches = teacherFcceMatches(teacher, courseName);
            const matchTier =
              preassignedTeacherId || (aqMatches && fcceMatches)
                ? 0
                : aqMatches
                  ? 1
                  : 2;

            return [
              {
                teacherId: teacher.teacher_id,
                matchTier,
                scheduleRank,
                preferenceScore: getTeacherPreferenceMatchScore(
                  teacher.preferences,
                  courseName,
                  courseCode,
                  subject.year_term,
                ),
              },
            ];
          }),
        );

        let bestTeacher: TeacherRecord | null = null;

        // First pass: AQ + FCCE + preference match
        for (const teacher of scheduleRankedTeachers) {
          const loadLimit = getFacultyLoadLimit(teacher.employment_type);
          const absoluteMax = loadLimit + overloadMax;
          const currentLoad = teacherLoad.get(teacher.teacher_id) || 0;
          if (currentLoad + totalUnits > absoluteMax) continue;
          if (
            !preassignedTeacherId &&
            !teacherMatchesSelectedOfferingPreferences(
              teacher,
              courseName,
              courseCode,
              subject.year_term,
            )
          ) {
            continue;
          }
          if (
            !preassignedTeacherId &&
            (!teacherAqMatches(teacher, requiredAqs) ||
              !teacherFcceMatches(teacher, courseName))
          ) {
            continue;
          }
          bestTeacher = teacher;
          break;
        }

        // Second pass: AQ + preference match only
        if (!bestTeacher) {
          for (const teacher of scheduleRankedTeachers) {
            const loadLimit = getFacultyLoadLimit(teacher.employment_type);
            const absoluteMax = loadLimit + overloadMax;
            const currentLoad = teacherLoad.get(teacher.teacher_id) || 0;
            if (currentLoad + totalUnits > absoluteMax) continue;
            if (
              !preassignedTeacherId &&
              !teacherMatchesSelectedOfferingPreferences(
                teacher,
                courseName,
                courseCode,
                subject.year_term,
              )
            )
              continue;
            if (
              !preassignedTeacherId &&
              !teacherAqMatches(teacher, requiredAqs)
            )
              continue;
            bestTeacher = teacher;
            break;
          }
        }

        // Third pass: preference match only
        if (!bestTeacher) {
          for (const teacher of scheduleRankedTeachers) {
            const loadLimit = getFacultyLoadLimit(teacher.employment_type);
            const absoluteMax = loadLimit + overloadMax;
            const currentLoad = teacherLoad.get(teacher.teacher_id) || 0;
            if (currentLoad + totalUnits > absoluteMax) continue;
            if (
              !preassignedTeacherId &&
              !teacherMatchesSelectedOfferingPreferences(
                teacher,
                courseName,
                courseCode,
                subject.year_term,
              )
            )
              continue;
            bestTeacher = teacher;
            break;
          }
        }

        if (bestTeacher) {
          subjectTeacherMap.set(offeringKey, bestTeacher.teacher_id);
          subjectTeacherNameMap.set(offeringKey, bestTeacher.full_name);
          teacherLoad.set(
            bestTeacher.teacher_id,
            (teacherLoad.get(bestTeacher.teacher_id) || 0) + totalUnits,
          );
          teacherAssignedScheduleEntries.push(
            ...(seedScheduleEntriesByOfferingKey.get(offeringKey) ?? []).map(
              (entry) => ({ ...entry, teacherId: bestTeacher!.teacher_id }),
            ),
          );
        }
      }

      const offeringsForOptimization: TeacherOfferingForMatching[] =
        getSectionSubjectOfferings(sectionAssignments).map(
          ({ key: offeringKey, subject }) => ({
            key: offeringKey,
            units: (subject.lecture_units || 0) + (subject.lab_units || 0),
            meetings: (
              seedScheduleEntriesByOfferingKey.get(offeringKey) ?? []
            ).map(({ day, startTime, endTime }) => ({
              day,
              startTime,
              endTime,
            })),
            candidates: teacherCandidatesByOfferingKey.get(offeringKey) ?? [],
          }),
        );
      const matchingOptimization = optimizeTeacherOfferingAssignments(
        offeringsForOptimization,
        activeTeachers.map((teacher) => ({
          teacherId: teacher.teacher_id,
          maxLoad: getFacultyLoadLimit(teacher.employment_type) + overloadMax,
        })),
        subjectTeacherMap,
      );

      subjectTeacherMap.clear();
      subjectTeacherNameMap.clear();
      teacherLoad.clear();
      teacherAssignedScheduleEntries.length = 0;

      for (const [offeringKey, teacherId] of matchingOptimization.assignments) {
        const teacher = activeTeachers.find(
          (candidate) => candidate.teacher_id === teacherId,
        );
        if (!teacher) continue;

        subjectTeacherMap.set(offeringKey, teacherId);
        subjectTeacherNameMap.set(offeringKey, teacher.full_name);
        teacherAssignedScheduleEntries.push(
          ...(seedScheduleEntriesByOfferingKey.get(offeringKey) ?? []).map(
            (entry) => ({ ...entry, teacherId }),
          ),
        );
      }
      for (const [teacherId, load] of matchingOptimization.loads) {
        teacherLoad.set(teacherId, load);
      }

      const teacherlessEntryCount =
        matchingOptimization.unassignedOfferingKeys.reduce(
          (count, offeringKey) =>
            count +
            (seedScheduleEntriesByOfferingKey.get(offeringKey)?.length ?? 0),
          0,
        );

      console.info("[AutoScheduleGeneration] Teacher assignment optimization", {
        offeringCount: offeringsForOptimization.length,
        assignedOfferingCount: matchingOptimization.assignments.size,
        unassignedOfferingCount:
          matchingOptimization.unassignedOfferingKeys.length,
        teacherlessEntryCount,
        utilizedTeacherCount:
          activeTeachers.length - matchingOptimization.unusedTeacherIds.length,
        unusedTeacherCount: matchingOptimization.unusedTeacherIds.length,
        reassignmentSearchNodes: matchingOptimization.reassignmentSearchNodes,
      });
    }

    // Keep the greedy result only as a hint for teacher matching; CP-SAT places the final schedule.
    console.info(
      "[AutoScheduleGeneration] Full-auto teacher-matching seed returned",
      {
        success: baseResult.success,
        entryCount: baseResult.scheduleEntries.length,
        error: baseResult.error || null,
        matchedOfferingCount: subjectTeacherMap.size,
      },
    );

    sectionAssignments = excludeOjtLaboratoryComponents(
      applyUnitMultipliersToAssignments(
        sourceSectionAssignments,
        unitMultiplierSettings,
        isShsScheduleSection,
      ),
      ojtRoomTypeIds,
    );
    console.info("[AutoScheduleGeneration] Applied unit multipliers", {
      unitMultiplierId: unitMultiplierSettings?.unit_multiplier_id ?? null,
      adjustedSubjectOfferingCount: sectionAssignments.reduce(
        (count, assignment) => count + assignment.subjects.length,
        0,
      ),
    });

    // 5. Re-schedule entries that violate teacher employment type constraints
    // Build teacher info map
    const teacherInfoMap = new Map<string, TeacherRecord>();
    for (const t of activeTeachers) {
      teacherInfoMap.set(t.teacher_id, t);
    }

    // Helper: get employment type category
    function getEmploymentCategory(
      teacher: TeacherRecord,
    ): "full_time" | "part_time_full_load" | "part_time" {
      return getTeacherEmploymentCategory(teacher.employment_type);
    }

    // Helper: check if a time slot is within 7AM-6PM
    function isWithinDaytime(startTime: string, endTime: string): boolean {
      const startMins = timeToMinutes(startTime);
      const endMins = timeToMinutes(endTime);
      return startMins >= 7 * 60 && endMins <= 18 * 60;
    }

    // Helper: check if a time slot is evening (6PM-10PM)
    function isEveningSlot(startTime: string): boolean {
      const startMins = timeToMinutes(startTime);
      return startMins >= 18 * 60;
    }

    // Helper: check if day is weekday (M-F)
    function isWeekday(day: string): boolean {
      return isMondayToFriday(day);
    }

    function isPartTimeCategory(
      category: ReturnType<typeof getEmploymentCategory>,
    ): boolean {
      return category !== "full_time";
    }

    function isTeacherWithinAvailability(
      teacher: TeacherRecord,
      day: string,
      startTime: string,
      endTime: string,
    ): boolean {
      return isTeacherTimeWithinAvailability(
        teacher.availability ?? availabilityByTeacherId.get(teacher.teacher_id),
        day,
        startTime,
        endTime,
        getEmploymentCategory(teacher),
      );
    }

    // Check whether the selected teacher time preference permits this slot.
    function teacherPrefersTime(
      teacher: TeacherRecord,
      day: string,
      startTime: string,
      endTime: string,
    ): boolean {
      return matchesSelectedTeacherTimePreference(
        teacher.preferences?.preferred_times,
        day,
        startTime,
        endTime,
      );
    }

    // Re-process entries: if assigned teacher's constraints are violated, mark for re-scheduling
    const finalEntries: ScheduleEntry[] = [];
    const needsReschedule = new Set<string>(); // section-subject offerings to reschedule

    for (const entry of baseResult.scheduleEntries) {
      const offeringKey = getSectionSubjectOfferingKey(
        entry.sectionCode,
        entry.subjectId,
      );
      const assignedTeacherId = subjectTeacherMap.get(offeringKey);
      if (!assignedTeacherId) {
        // No teacher assigned, keep original entry
        finalEntries.push({ ...entry, teacherId: null, teacherName: null });
        continue;
      }

      const teacher = teacherInfoMap.get(assignedTeacherId);
      if (!teacher) {
        finalEntries.push({
          ...entry,
          teacherId: assignedTeacherId,
          teacherName: subjectTeacherNameMap.get(offeringKey) || null,
        });
        continue;
      }

      const category = getEmploymentCategory(teacher);
      let valid = true;

      // Full-Time: weekdays only, 7AM-6PM
      if (category === "full_time") {
        if (!isWeekday(entry.day)) {
          valid = false;
        }
        if (!isWithinDaytime(entry.startTime, entry.endTime)) {
          valid = false;
        }
      }

      // Part-Time: only preferred days/times, handles Saturdays
      if (category === "part_time") {
        if (
          !isTeacherWithinAvailability(
            teacher,
            entry.day,
            entry.startTime,
            entry.endTime,
          )
        ) {
          valid = false;
        }
      }

      // Part-Time Full Load: can handle evening times, subject to availability.
      if (category === "part_time_full_load") {
        if (
          !isTeacherWithinAvailability(
            teacher,
            entry.day,
            entry.startTime,
            entry.endTime,
          )
        ) {
          valid = false;
        }
      }

      if (
        !teacherPrefersTime(teacher, entry.day, entry.startTime, entry.endTime)
      ) {
        valid = false;
      }

      const startsLate = timeToMinutes(entry.startTime) >= 19 * 60 + 30;
      if (!valid || (isPartTimeCategory(category) && startsLate)) {
        needsReschedule.add(offeringKey);
      }

      finalEntries.push({
        ...entry,
        teacherId: assignedTeacherId,
        teacherName: subjectTeacherNameMap.get(offeringKey) || null,
      });
    }

    async function applyPreferredRooms(
      entries: ScheduleEntry[],
    ): Promise<ScheduleEntry[]> {
      if (
        !entries.some((entry) => {
          const teacher = entry.teacherId
            ? teacherInfoMap.get(entry.teacherId)
            : undefined;
          return (teacher?.preferences?.preferred_rooms?.length ?? 0) > 0;
        })
      ) {
        return entries;
      }

      const roomsResult = await getRoomsForGeneration();
      if (!roomsResult.success || !roomsResult.data) {
        entries.forEach((entry) => {
          const teacher = entry.teacherId
            ? teacherInfoMap.get(entry.teacherId)
            : undefined;
          if (
            teacher &&
            (teacher.preferences?.preferred_rooms?.length ?? 0) > 0
          ) {
            needsReschedule.add(
              getSectionSubjectOfferingKey(entry.sectionCode, entry.subjectId),
            );
          }
        });
        return entries;
      }

      const lecRoomTypeResult = await fetchLecRoomID();
      const lecRoomData =
        lecRoomTypeResult.success && lecRoomTypeResult.data
          ? (lecRoomTypeResult.data as Array<{ room_type_id: string }>)
          : [];
      const lectureRoomTypeId = lecRoomData[0]?.room_type_id ?? null;
      const subjectsById = new Map(
        (subjectsForMapping ?? precomputedSubjects ?? []).map((subject) => [
          subject.subject_id,
          subject,
        ]),
      );
      const result = entries.map((entry) => ({ ...entry }));

      for (let index = 0; index < result.length; index++) {
        const entry = result[index];
        const teacher = entry.teacherId
          ? teacherInfoMap.get(entry.teacherId)
          : undefined;
        const subject = subjectsById.get(entry.subjectId);
        if (
          entry.componentType === "LABORATORY" &&
          isOjtLabType(subject?.lab_type, ojtRoomTypeIds)
        ) {
          result[index] = {
            ...entry,
            roomId: null,
            roomName: "No Room Required",
          };
          continue;
        }
        const preferredRooms = teacher?.preferences?.preferred_rooms;
        if (!preferredRooms?.length) continue;

        const compatibleRooms = getFilteredRooms(
          entry.componentType,
          roomsResult.data,
          subject?.lab_type,
          lectureRoomTypeId,
        );
        const availableRooms = compatibleRooms.filter((room) =>
          result.every((other, otherIndex) => {
            if (
              otherIndex === index ||
              other.roomId !== room.room_id ||
              other.day !== entry.day
            ) {
              return true;
            }

            return (
              timeToMinutes(entry.startTime) >= timeToMinutes(other.endTime) ||
              timeToMinutes(entry.endTime) <= timeToMinutes(other.startTime)
            );
          }),
        );
        const preferredRoom = findPreferredRoom(availableRooms, preferredRooms);

        if (preferredRoom) {
          result[index] = {
            ...entry,
            roomId: preferredRoom.room_id,
            roomName: preferredRoom.room_name || entry.roomName,
          };
        } else {
          needsReschedule.add(
            getSectionSubjectOfferingKey(entry.sectionCode, entry.subjectId),
          );
        }
      }

      return result;
    }

    async function validateAndFinalizeSchedule(
      entries: ScheduleEntry[],
    ): Promise<ScheduleAssignmentResult> {
      const withSharedCrossTrackEntries = (
        scheduleEntries: ScheduleEntry[],
      ): ScheduleEntry[] => [
        ...scheduleEntries,
        ...inheritCrossTrackScheduleEntries(
          scheduleEntries,
          crossTrackAssignments,
        ),
      ];
      const preferredRoomEntries = await applyPreferredRooms(entries);
      const initialValidation = validateGeneratedSchedule(
        preferredRoomEntries,
        sectionAssignments,
        {
          requireTeachers: false,
          hasAdditionalSectionConflict: (first, second) =>
            haveShsSectionGroupConflict(
              first.sectionCode,
              second.sectionCode,
              shsProgramCodesBySection,
            ),
        },
      );
      const hasInitialIssues = Object.values(initialValidation).some(
        (issues) => issues.length > 0,
      );
      logScheduleComponentDiagnostics(
        "Full-auto teacher-matching seed before CP-SAT placement",
        sectionAssignments,
        preferredRoomEntries,
        {
          needsRescheduleSubjectCount: needsReschedule.size,
          needsRescheduleSubjectIds: [...needsReschedule].slice(0, 100),
          teacherlessEntryCount: preferredRoomEntries.filter(
            (entry) => !entry.teacherId,
          ).length,
          fatigueRiskEntryCount:
            getFatigueRiskEntries(preferredRoomEntries).length,
          validationIssues: Object.fromEntries(
            Object.entries(initialValidation).map(([category, issues]) => [
              category,
              issues.length,
            ]),
          ),
        },
      );
      if (hasInitialIssues) {
        console.table(
          Object.entries(initialValidation).map(([category, issues]) => ({
            category,
            count: issues.length,
            examples: issues.slice(0, 5).join(" | "),
          })),
        );
      }

      const roomsResult = await getRoomsForGeneration();
      if (!roomsResult.success || !roomsResult.data) {
        return {
          success: false,
          scheduleEntries: [],
          error:
            roomsResult.error || "Failed to fetch rooms for CP-SAT scheduling.",
        };
      }

      const breakPeriodsResult = await fetchBreakPeriods(
        null,
        "day_of_week",
        "ASC",
        -1,
        1,
      );
      if (generationPhase >= 4 && !breakPeriodsResult?.success) {
        throw new Error(
          breakPeriodsResult?.error ||
            `Failed to fetch break periods for Phase ${generationPhase}.`,
        );
      }
      const breakPeriods: BreakPeriodRecord[] =
        (breakPeriodsResult?.data as BreakPeriodRecord[]) || [];
      const cpSatBreakPeriods: CpSatBreakPeriod[] = breakPeriods.map(
        (breakPeriod) => ({
          dayOfWeek: Number(breakPeriod.day_of_week),
          startMinute: timeToMinutes(breakPeriod.start_time),
          endMinute: timeToMinutes(breakPeriod.end_time),
        }),
      );
      const lecRoomTypeResult = await fetchLecRoomID();
      const lectureRoomTypeId =
        lecRoomTypeResult.success && lecRoomTypeResult.data
          ? ((lecRoomTypeResult.data as Array<{ room_type_id: string }>)[0]
              ?.room_type_id ?? null)
          : null;
      const subjectsById = new Map(
        sectionAssignments.flatMap((assignment) =>
          assignment.subjects.map(
            (subject) => [subject.subject_id, subject] as const,
          ),
        ),
      );

      function formatRepairTime(minutes: number): string {
        return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
      }

      function makeRequiredEntries(
        sectionCode: string,
        subject: AssignedSubjectDetail,
        componentType: "LECTURE" | "LABORATORY",
      ): ScheduleEntry[] {
        const totalUnits =
          componentType === "LECTURE"
            ? subject.lecture_units
            : subject.lab_units;
        const startMinutes = 7 * 60;
        const offeringKey = getSectionSubjectOfferingKey(
          sectionCode,
          subject.subject_id,
        );
        const teacherId = subjectTeacherMap.get(offeringKey) || null;
        const meetingUnits = splitScheduleMeetingUnits(totalUnits);
        return meetingUnits.map((units, meetingIndex) => {
          const durationMinutes = Math.ceil((units * 60) / 30) * 30;
          return {
            sectionCode,
            subjectId: subject.subject_id,
            courseCode: subject.course_code,
            courseName: subject.course_name,
            componentType,
            meetingIndex: meetingUnits.length > 1 ? meetingIndex : undefined,
            units,
            roomId: null,
            roomName:
              componentType === "LABORATORY" &&
              isOjtLabType(subject.lab_type, ojtRoomTypeIds)
                ? "No Room Required"
                : "Unassigned Room",
            day: "Monday",
            startTime: formatRepairTime(startMinutes),
            endTime: formatRepairTime(startMinutes + durationMinutes),
            type: componentType.toLowerCase(),
            teacherId,
            teacherName: teacherId
              ? subjectTeacherNameMap.get(offeringKey) || null
              : null,
          };
        });
      }

      const requiredEntries = sectionAssignments.flatMap(
        ({ sectionCode, subjects }) =>
          subjects.flatMap((subject) => [
            ...(subject.lecture_units > 0
              ? makeRequiredEntries(sectionCode, subject, "LECTURE")
              : []),
            ...(subject.lab_units > 0
              ? makeRequiredEntries(sectionCode, subject, "LABORATORY")
              : []),
          ]),
      );
      const sectionSwapCohortsBySection = new Map<string, string[]>();
      const sectionTeachersBySubjectAndCohort = new Map<string, Set<string>>();
      for (const assignment of sectionAssignments) {
        const isShs = isShsScheduleSection(assignment);
        const programCodes =
          isShs && assignment.programCodes?.length
            ? assignment.programCodes
            : [null];
        const cohortKeys = Array.from(
          new Set(
            programCodes
              .map((programCode) =>
                getSectionTeacherSwapCohortKey(
                  assignment.sectionCode,
                  isShs,
                  programCode,
                ),
              )
              .filter((key): key is string => key !== null),
          ),
        );
        if (cohortKeys.length === 0) continue;
        sectionSwapCohortsBySection.set(assignment.sectionCode, cohortKeys);

        for (const subject of assignment.subjects) {
          const teacherId = subjectTeacherMap.get(
            getSectionSubjectOfferingKey(
              assignment.sectionCode,
              subject.subject_id,
            ),
          );
          if (!teacherId) continue;

          for (const cohortKey of cohortKeys) {
            const subjectCohortKey = `${subject.subject_id}|${cohortKey}`;
            const teacherIds =
              sectionTeachersBySubjectAndCohort.get(subjectCohortKey) ??
              new Set<string>();
            teacherIds.add(teacherId);
            sectionTeachersBySubjectAndCohort.set(subjectCohortKey, teacherIds);
          }
        }
      }
      const getPotentialSectionSwapTeacherOptions = (entry: ScheduleEntry) => {
        if (!entry.teacherId) return undefined;
        const teacherIds = new Set([entry.teacherId]);
        for (const cohortKey of sectionSwapCohortsBySection.get(
          entry.sectionCode,
        ) ?? []) {
          for (const teacherId of sectionTeachersBySubjectAndCohort.get(
            `${entry.subjectId}|${cohortKey}`,
          ) ?? []) {
            teacherIds.add(teacherId);
          }
        }
        return teacherIds.size > 1 ? Array.from(teacherIds).sort() : undefined;
      };
      const getSectionSwapTeacherOptions = (entry: ScheduleEntry) =>
        allowSectionTeacherSwapping
          ? getPotentialSectionSwapTeacherOptions(entry)
          : undefined;
      const canRetryWithSectionTeacherSwapping =
        !allowSectionTeacherSwapping &&
        requiredEntries.some(
          (entry) =>
            (getPotentialSectionSwapTeacherOptions(entry)?.length ?? 0) > 1,
        );
      const days = [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
      ];
      const shsSectionCodes = new Set(
        sectionAssignments
          .filter(isShsScheduleSection)
          .map((assignment) => assignment.sectionCode),
      );
      const isRepairTimeAllowed = (
        entry: ScheduleEntry,
        day: string,
        startTime: string,
        endTime: string,
      ): boolean => {
        const isShs = shsSectionCodes.has(entry.sectionCode);
        if (isShs && (!isWeekday(day) || timeToMinutes(endTime) > 18 * 60)) {
          return false;
        }

        const teacher = entry.teacherId
          ? teacherInfoMap.get(entry.teacherId)
          : undefined;
        if (!teacher) return !entry.teacherId;

        if (!isTeacherWithinAvailability(teacher, day, startTime, endTime)) {
          return false;
        }

        const category = getEmploymentCategory(teacher);
        if (
          category === "full_time" &&
          (!isWeekday(day) || !isWithinDaytime(startTime, endTime))
        ) {
          return false;
        }
        return true;
      };
      const createRepairOptions = (
        ignoreConfiguredBreaks: boolean,
        ignoreFatigue: boolean,
        ignoreRoomPreferences = false,
      ): RepairScheduleOptions<ScheduleEntry> => ({
        days,
        dayStartMinutes: 7 * 60,
        dayEndMinutes: 22 * 60,
        forceMoveOfferingKeys: new Set(
          requiredEntries.map(({ sectionCode, subjectId }) =>
            getSectionSubjectOfferingKey(sectionCode, subjectId),
          ),
        ),
        getPlacementPriority: (entry) => {
          const teacher = entry.teacherId
            ? teacherInfoMap.get(entry.teacherId)
            : undefined;
          return getRepairPlacementPriority(
            teacher ? getEmploymentCategory(teacher) : undefined,
          );
        },
        isTimeAllowed: isRepairTimeAllowed,
        hasAdditionalEntryConflict: ignoreFatigue
          ? undefined
          : (candidate, occupied) =>
              hasFatigueRiskForEntry(candidate, occupied),
        getAdditionalConflictEntries: ignoreFatigue
          ? undefined
          : getFatigueRiskEntries,
        isBreakTime: (day, startTime, endTime) => {
          if (ignoreConfiguredBreaks) return false;

          const start = timeToMinutes(startTime);
          const end = timeToMinutes(endTime);
          for (let slotStart = start; slotStart < end; slotStart += 30) {
            const slotEnd = Math.min(slotStart + 30, end);
            if (
              isBreakTime(
                day,
                `${formatRepairTime(slotStart)} - ${formatRepairTime(slotEnd)}`,
                breakPeriods,
              )
            ) {
              return true;
            }
          }
          return false;
        },
        getRooms: (entry) => {
          const subject = subjectsById.get(entry.subjectId);
          if (
            entry.componentType === "LABORATORY" &&
            isOjtLabType(subject?.lab_type, ojtRoomTypeIds)
          ) {
            return [{ roomId: null, roomName: "No Room Required" }];
          }
          const compatibleRooms = getFilteredRooms(
            entry.componentType,
            roomsResult.data as RoomForGeneration[],
            subject?.lab_type,
            lectureRoomTypeId,
          );
          const teacher = entry.teacherId
            ? teacherInfoMap.get(entry.teacherId)
            : undefined;
          const preferredRooms = teacher?.preferences?.preferred_rooms || [];
          const teacherHasSetPreference =
            Boolean(teacher) &&
            [
              teacher?.preferences?.preferred_rooms,
              teacher?.preferences?.preferred_times,
              teacher?.preferences?.preferred_year,
              teacher?.preferences?.preferred_subjects,
            ].some(
              (preferences) =>
                Array.isArray(preferences) && preferences.length > 0,
            );
          const teacherPreferredRoomOptions = ignoreRoomPreferences
            ? compatibleRooms
            : filterRoomsByTeacherPreference(compatibleRooms, preferredRooms);
          const yearPreferredRoomIds =
            entry.componentType === "LECTURE" && !teacherHasSetPreference
              ? getYearRoomPreferenceIds(
                  yearRoomPreferences,
                  subject?.year_term,
                )
              : undefined;
          const preferredRoomOptions = ignoreRoomPreferences
            ? teacherPreferredRoomOptions
            : getRoomOptionsForPreference(
                teacherPreferredRoomOptions,
                yearPreferredRoomIds,
                yearRoomCapacityFallbackKeys.has(
                  getRepairRoomPreferenceKey(entry),
                ),
              );
          return preferredRoomOptions.map((room) => ({
            roomId: room.room_id,
            roomName: room.room_name || "Unassigned Room",
          }));
        },
        getPreferencePenalty: (entry) => {
          const teacher = entry.teacherId
            ? teacherInfoMap.get(entry.teacherId)
            : undefined;
          if (!teacher) return 0;

          const preferences = teacher.preferences;
          let penalty = 0;
          const category = getEmploymentCategory(teacher);
          const subject = subjectsById.get(entry.subjectId);
          const preferredRooms = preferences?.preferred_rooms ?? [];
          if (
            !(
              entry.componentType === "LABORATORY" &&
              isOjtLabType(subject?.lab_type, ojtRoomTypeIds)
            ) &&
            preferredRooms.length > 0 &&
            !preferredRooms.some((preferredRoom) => {
              const normalizedPreference = preferredRoom.trim().toLowerCase();
              return [entry.roomId, entry.roomName].some(
                (room) => room?.trim().toLowerCase() === normalizedPreference,
              );
            })
          ) {
            penalty++;
          }

          if (
            (preferences?.preferred_times?.length ?? 0) > 0 &&
            !teacherPrefersTime(
              teacher,
              entry.day,
              entry.startTime,
              entry.endTime,
            )
          ) {
            penalty++;
          }
          if (
            isPartTimeCategory(category) &&
            timeToMinutes(entry.startTime) >= 19 * 60 + 30
          ) {
            penalty++;
          }
          return penalty;
        },
        localSearchIterations: Math.min(
          120,
          Math.max(50, Math.ceil(requiredEntries.length / 5)),
        ),
      });

      const yearRoomCapacityFallbackKeys = new Set<string>();
      const cpSatPlacementOptions = createRepairOptions(false, false, true);
      const totalCandidateTeacherChoices = requiredEntries.reduce(
        (total, entry) =>
          total +
          (allowSectionTeacherSwapping
            ? (getSectionSwapTeacherOptions(entry)?.length ?? 1)
            : 1),
        0,
      );
      const maxCandidatesPerDayLimit = getMaxCpSatCandidatesPerDay({
        totalTeacherChoices: totalCandidateTeacherChoices,
        dayCount: days.length,
        roomCount: roomsResult.data.length,
        testMode,
        phase: generationPhase,
      });
      const initialCandidatesPerDay =
        generationPhase === 1
          ? maxCandidatesPerDayLimit
          : Math.min(10, maxCandidatesPerDayLimit);
      const isShsCpSatEntry = (entry: {
        sectionCode: string;
        subjectId: string;
      }) =>
        isShsScheduleSection({
          sectionCode: entry.sectionCode,
          subjects: [
            { year_term: subjectsById.get(entry.subjectId)?.year_term ?? null },
          ],
        });
      const buildCpSatEntries = (
        candidatesPerDay: number,
        roomsPerTime: number,
      ) =>
        buildCpSatSchedulingEntries(requiredEntries, {
          days,
          dayStartMinutes: 7 * 60,
          dayEndMinutes: 22 * 60,
          seedEntries:
            generationPhase >= 1 && phaseZeroSeedEntries?.length
              ? phaseZeroSeedEntries
              : preferredRoomEntries,
          isShs:
            testMode && generationPhase < 3 ? () => false : isShsCpSatEntry,
          overlapOnly: testMode,
          isCandidateAllowed:
            generationPhase >= 1
              ? (entry, day, startTime, endTime) => {
                  if (
                    generationPhase >= 3 &&
                    isShsCpSatEntry(entry) &&
                    (![
                      "Monday",
                      "Tuesday",
                      "Wednesday",
                      "Thursday",
                      "Friday",
                    ].includes(day) ||
                      startTime < "07:00" ||
                      endTime > "18:00")
                  ) {
                    return false;
                  }
                  const teacherIds =
                    getSectionSwapTeacherOptions(entry) ??
                    (entry.teacherId ? [entry.teacherId] : []);
                  if (teacherIds.length === 0) return true;
                  return teacherIds.some((teacherId) => {
                    const teacher = teacherInfoMap.get(teacherId);
                    if (
                      !teacher ||
                      getEmploymentCategory(teacher) !== "full_time"
                    ) {
                      return true;
                    }
                    return (
                      day !== "Saturday" &&
                      day !== "Sunday" &&
                      startTime >= "07:00" &&
                      endTime <= "18:00"
                    );
                  });
                }
              : undefined,
          isTimeAllowed: (entry, day, startTime, endTime) => {
            if (
              !testMode &&
              isShsCpSatEntry(entry) &&
              (startTime < "07:00" || endTime > "18:00")
            ) {
              return false;
            }
            if (!entry.teacherId) {
              return cpSatPlacementOptions.isTimeAllowed(
                entry,
                day,
                startTime,
                endTime,
              );
            }
            const teacherIds = getSectionSwapTeacherOptions(entry) ?? [
              entry.teacherId,
            ];
            return teacherIds.some((teacherId) =>
              cpSatPlacementOptions.isTimeAllowed(
                { ...entry, teacherId },
                day,
                startTime,
                endTime,
              ),
            );
          },
          getEligibleTeacherIds: (entry, day, startTime, endTime) => {
            if (!entry.teacherId) return undefined;
            const teacherIds =
              getSectionSwapTeacherOptions(entry) ??
              (entry.teacherId ? [entry.teacherId] : []);
            return teacherIds.filter((teacherId) => {
              const teacher = teacherInfoMap.get(teacherId);
              return Boolean(
                teacher &&
                cpSatPlacementOptions.isTimeAllowed(
                  { ...entry, teacherId },
                  day,
                  startTime,
                  endTime,
                ) &&
                isTeacherWithinAvailability(teacher, day, startTime, endTime),
              );
            });
          },
          isAvailabilityAllowed: (entry, day, startTime, endTime) => {
            if (!entry.teacherId) return true;
            const teacherIds =
              getSectionSwapTeacherOptions(entry) ??
              (entry.teacherId ? [entry.teacherId] : []);
            if (teacherIds.length === 0) return true;
            return teacherIds.some((teacherId) => {
              const teacher = teacherInfoMap.get(teacherId);
              return Boolean(
                teacher &&
                isTeacherWithinAvailability(teacher, day, startTime, endTime),
              );
            });
          },
          isBreakTime: testMode
            ? () => false
            : cpSatPlacementOptions.isBreakTime,
          breakPeriods: generationPhase >= 4 ? cpSatBreakPeriods : undefined,
          roomPoolMode: testMode,
          getRequiredRoomTypeId: (entry) =>
            generationPhase >= 2
              ? entry.componentType === "LECTURE"
                ? lectureRoomTypeId
                : (subjectsById.get(entry.subjectId)?.lab_type ?? null)
              : undefined,
          getRooms: (entry) => {
            if (!testMode) return cpSatPlacementOptions.getRooms(entry);

            const rooms = roomsResult.data as RoomForGeneration[];
            const compatibleRooms =
              generationPhase >= 2
                ? filterRoomsByRequiredComponentType(
                    entry.componentType,
                    rooms,
                    subjectsById.get(entry.subjectId)?.lab_type,
                    lectureRoomTypeId,
                  )
                : rooms;
            return compatibleRooms.map((room) => ({
              roomId: room.room_id,
              roomName: room.room_name || room.room_id,
            }));
          },
          getPreferencePenalty: testMode
            ? () => 0
            : (entry, teacherId) => {
                const teacher = teacherId
                  ? teacherInfoMap.get(teacherId)
                  : undefined;
                const teacherHasSetPreference =
                  Boolean(teacher) &&
                  [
                    teacher?.preferences?.preferred_rooms,
                    teacher?.preferences?.preferred_times,
                    teacher?.preferences?.preferred_year,
                    teacher?.preferences?.preferred_subjects,
                  ].some(
                    (preferences) =>
                      Array.isArray(preferences) && preferences.length > 0,
                  );
                const subject = subjectsById.get(entry.subjectId);
                const yearPreferredRoomIds =
                  entry.componentType === "LECTURE" && !teacherHasSetPreference
                    ? getYearRoomPreferenceIds(
                        yearRoomPreferences,
                        subject?.year_term,
                      )
                    : undefined;
                const yearRoomPenalty =
                  yearPreferredRoomIds?.size && entry.roomId
                    ? Number(!yearPreferredRoomIds.has(entry.roomId))
                    : 0;
                return (
                  (cpSatPlacementOptions.getPreferencePenalty?.({
                    ...entry,
                    teacherId,
                  } as ScheduleEntry) ?? 0) + yearRoomPenalty
                );
              },
          getTeacherOptions: getSectionSwapTeacherOptions,
          maxCandidatesPerDay: candidatesPerDay,
          maxRoomsPerTime: roomsPerTime,
        }).map((entry) => {
          const programCodes = shsProgramCodesBySection.get(entry.sectionCode);
          if (!programCodes?.length) return entry;

          const mergedSectionCode = getMergedShsSectionCode(entry.sectionCode);
          return {
            ...entry,
            sectionConflictGroups: programCodes.map(
              (programCode) =>
                `${mergedSectionCode}::SHS::${programCode.trim().toUpperCase()}`,
            ),
          };
        });
      let cpSatEntries = buildCpSatEntries(initialCandidatesPerDay, 2);
      const roomPool: CpSatRoomOption[] = (
        roomsResult.data as RoomForGeneration[]
      ).map((room) => ({
        roomId: room.room_id,
        roomName: room.room_name || room.room_id,
        roomTypeId: room.room_type,
      }));
      const requiredRoomTypeEntriesById = new Map(
        requiredEntries.map((entry) => [
          `${entry.sectionCode}|${entry.subjectId}|${entry.componentType}|${entry.meetingIndex ?? 0}`,
          entry,
        ]),
      );
      const yearRoomPreferenceIdsByEntry = Object.fromEntries(
        cpSatEntries.flatMap((entry) => {
          const requiredEntry = requiredRoomTypeEntriesById.get(entry.id);
          if (requiredEntry?.componentType !== "LECTURE") return [];

          const preferredRoomIds = [
            ...(getYearRoomPreferenceIds(
              yearRoomPreferences,
              subjectsById.get(requiredEntry.subjectId)?.year_term,
            ) ?? []),
          ].filter((roomId) => roomPool.some((room) => room.roomId === roomId));
          return preferredRoomIds.length > 0
            ? [[entry.id, preferredRoomIds] as const]
            : [];
        }),
      );
      const teacherPreferencesByEntry = Object.fromEntries(
        cpSatEntries.flatMap((entry) => {
          const teacherIds = [
            ...new Set(
              entry.teacherOptions?.length
                ? entry.teacherOptions
                : entry.teacherId
                  ? [entry.teacherId]
                  : [],
            ),
          ];
          const preferencesByTeacher = Object.fromEntries(
            teacherIds.flatMap((teacherId) => {
              const preferences = teacherInfoMap.get(teacherId)?.preferences;
              if (!preferences) return [];

              const preferredRoomIds = findPreferredRooms(
                roomsResult.data as RoomForGeneration[],
                preferences.preferred_rooms,
              ).map((room) => room.room_id);
              const preferredTimeWindows = normalizeTeacherTimePreferences(
                preferences.preferred_times,
              );
              if (
                preferredRoomIds.length === 0 &&
                preferredTimeWindows.length === 0
              ) {
                return [];
              }

              return [
                [
                  teacherId,
                  { preferredRoomIds, preferredTimeWindows },
                ] as const,
              ];
            }),
          );

          return Object.keys(preferencesByTeacher).length > 0
            ? [[entry.id, preferencesByTeacher] as const]
            : [];
        }),
      );
      const unconfiguredRoomTypeEntryIds: string[] = [];
      const roomTypeDiagnosticEntries = cpSatEntries.map((entry) => {
        const requiredEntry = requiredRoomTypeEntriesById.get(entry.id);
        if (!requiredEntry) return entry;

        const requiredRoomTypeId =
          requiredEntry.componentType === "LECTURE"
            ? lectureRoomTypeId
            : subjectsById.get(requiredEntry.subjectId)?.lab_type;
        if (!requiredRoomTypeId?.trim()) {
          unconfiguredRoomTypeEntryIds.push(entry.id);
          return entry;
        }

        return { ...entry, requiredRoomTypeId: requiredRoomTypeId.trim() };
      });
      const roomTypePreflight = testMode
        ? {
            roomTypesEnforcedInCurrentPhase: generationPhase >= 2,
            capacity: getSeedRoomTypeCapacityDiagnostics(
              roomTypeDiagnosticEntries,
              roomPool,
              roomTypeNamesById,
            ),
            unconfiguredEntryIds: unconfiguredRoomTypeEntryIds,
          }
        : undefined;
      const getRoomTypePreflightLines = () => {
        if (!roomTypePreflight) return [];

        return [
          roomTypePreflight.roomTypesEnforcedInCurrentPhase
            ? `Phase ${generationPhase} room-type seed check only. It uses one lowest-penalty candidate per meeting; it does not try alternate days or times.`
            : `Phase ${generationPhase} does not enforce room-type matching, so these figures cannot explain its failure. They use one lowest-penalty candidate per meeting and do not try alternate days or times.`,
          ...roomTypePreflight.capacity.map(
            formatSeedRoomTypeCapacityDiagnostic,
          ),
          ...(roomTypePreflight.unconfiguredEntryIds.length > 0
            ? [
                `${roomTypePreflight.unconfiguredEntryIds.length} required meeting${roomTypePreflight.unconfiguredEntryIds.length === 1 ? " has" : "s have"} no required room type configured; type compatibility cannot be evaluated for ${roomTypePreflight.unconfiguredEntryIds.slice(0, 5).join(", ")}${roomTypePreflight.unconfiguredEntryIds.length > 5 ? ` and ${roomTypePreflight.unconfiguredEntryIds.length - 5} more` : ""}.`,
              ]
            : []),
        ];
      };

      const entriesWithoutCandidates = cpSatEntries.filter(
        (entry) => entry.candidates.length === 0,
      );
      if (entriesWithoutCandidates.length > 0) {
        const requiredEntriesById = new Map(
          requiredEntries.map((entry) => [
            `${entry.sectionCode}|${entry.subjectId}|${entry.componentType}|${entry.meetingIndex ?? 0}`,
            entry,
          ]),
        );
        const candidateDiagnostics = entriesWithoutCandidates.map(
          ({ id, sectionCode, subjectId, teacherId, durationMinutes }) => {
            const teacher = teacherId
              ? teacherInfoMap.get(teacherId)
              : undefined;
            const requiredEntry = requiredEntriesById.get(id);
            const subject = subjectsById.get(subjectId);
            const requiredRoomTypeId =
              requiredEntry?.componentType === "LECTURE"
                ? lectureRoomTypeId
                : subject?.lab_type;
            const requiredRoomTypeName = requiredRoomTypeId
              ? (roomTypeNamesById.get(
                  requiredRoomTypeId.trim().toLowerCase(),
                ) ?? "the configured room type")
              : "not configured";
            let availableTimeSlotCount: number | null = null;
            if (teacher) {
              availableTimeSlotCount = 0;
              for (const day of days) {
                for (
                  let startMinute = 7 * 60;
                  startMinute + durationMinutes <= 22 * 60;
                  startMinute += 30
                ) {
                  if (
                    isTeacherWithinAvailability(
                      teacher,
                      day,
                      formatRepairTime(startMinute),
                      formatRepairTime(startMinute + durationMinutes),
                    )
                  ) {
                    availableTimeSlotCount++;
                  }
                }
              }
            }
            const roomOptionCount = requiredEntry
              ? cpSatPlacementOptions.getRooms(requiredEntry).length
              : null;

            const candidateFailureReasons = [
              !teacherId
                ? "no_assigned_teacher"
                : !teacher
                  ? "teacher_not_found"
                  : availableTimeSlotCount === 0
                    ? "no_available_teacher_time_slot"
                    : null,
              roomOptionCount === 0 ? "no_compatible_rooms" : null,
            ].filter((reason): reason is string => reason !== null);

            return {
              id,
              sectionCode,
              subjectId,
              courseCode:
                requiredEntry?.courseCode || subject?.course_code || subjectId,
              courseName:
                requiredEntry?.courseName ||
                subject?.course_name ||
                "Unknown subject",
              componentType:
                requiredEntry?.componentType || "Unknown component",
              requiredRoomTypeName,
              teacherId,
              durationMinutes,
              teacherFound: Boolean(teacher),
              employmentCategory: teacher
                ? getEmploymentCategory(teacher)
                : null,
              availabilityWindows: teacher
                ? getTeacherAvailabilityWindows(
                    teacher.availability ??
                      availabilityByTeacherId.get(teacherId!),
                    getEmploymentCategory(teacher),
                  )
                : null,
              availableTimeSlotCount,
              roomOptionCount,
              candidateFailureReasons:
                candidateFailureReasons.length > 0
                  ? candidateFailureReasons
                  : ["unexpected_candidate_generation_failure"],
            };
          },
        );

        console.error(
          "CP-SAT has required entries without placement candidates.",
          { entries: candidateDiagnostics, roomTypePreflight },
        );

        const missingCount = entriesWithoutCandidates.length;
        const unassignedTeacherCount = candidateDiagnostics.filter((entry) =>
          entry.candidateFailureReasons.includes("no_assigned_teacher"),
        ).length;
        const missingTeacherCount = candidateDiagnostics.filter((entry) =>
          entry.candidateFailureReasons.includes("teacher_not_found"),
        ).length;
        const unavailableTimeCount = candidateDiagnostics.filter((entry) =>
          entry.candidateFailureReasons.includes(
            "no_available_teacher_time_slot",
          ),
        ).length;
        const noCompatibleRoomCount = candidateDiagnostics.filter((entry) =>
          entry.candidateFailureReasons.includes("no_compatible_rooms"),
        ).length;
        const otherCount = candidateDiagnostics.filter((entry) =>
          entry.candidateFailureReasons.includes(
            "unexpected_candidate_generation_failure",
          ),
        ).length;
        const roomIssueDetails = new Map<string, string>();
        for (const entry of candidateDiagnostics) {
          if (!entry.candidateFailureReasons.includes("no_compatible_rooms")) {
            continue;
          }
          const issueKey = `${entry.sectionCode}|${entry.subjectId}|${entry.componentType}`;
          roomIssueDetails.set(
            issueKey,
            `${entry.sectionCode}: ${entry.courseCode} — ${entry.courseName} (${entry.componentType.toLowerCase()}; required room type: ${entry.requiredRoomTypeName})`,
          );
        }
        const roomIssueList = [...roomIssueDetails.values()];
        const candidateFailureLines = [
          `No valid time and room options were found for ${missingCount} class meeting${missingCount === 1 ? "" : "s"}. Candidate issue counts: no teacher assigned=${unassignedTeacherCount}; missing teacher=${missingTeacherCount}; unavailable teacher time=${unavailableTimeCount}; no compatible room=${noCompatibleRoomCount}; other=${otherCount}.`,
          ...(getRoomTypePreflightLines().length > 0
            ? [
                `Recommendations:\n${getRoomTypePreflightLines()
                  .map((line) => `- ${line}`)
                  .join("\n")}`,
              ]
            : []),
          ...(roomIssueList.length > 0
            ? [
                `Subjects without a compatible room:\n${roomIssueList.map((issue) => `- ${issue}`).join("\n")}`,
              ]
            : []),
        ];
        return {
          success: false,
          scheduleEntries: [],
          fallbackScheduleEntries:
            withSharedCrossTrackEntries(preferredRoomEntries),
          canRetryWithSectionTeacherSwapping,
          error: candidateFailureLines.join("\n\n"),
        };
      }

      const teacherIds = [
        ...new Set(
          cpSatEntries.flatMap((entry) => [
            ...(entry.teacherId ? [entry.teacherId] : []),
            ...(entry.teacherOptions ?? []),
          ]),
        ),
      ];
      const teacherAvailability = Object.fromEntries(
        teacherIds.map((teacherId) => {
          const teacher = teacherInfoMap.get(teacherId);
          return [
            teacherId,
            getTeacherAvailabilityWindows(
              teacher?.availability ?? availabilityByTeacherId.get(teacherId),
              teacher ? getEmploymentCategory(teacher) : undefined,
            ),
          ];
        }),
      );
      const getTeacherEmploymentCategories = (
        scheduleEntries: CpSatSchedulingEntry[],
      ): Record<string, TeacherEmploymentCategory> => {
        const assignedTeacherIds = new Set(
          scheduleEntries.flatMap((entry) => [
            ...(entry.teacherId ? [entry.teacherId] : []),
            ...(entry.teacherOptions ?? []),
          ]),
        );
        return Object.fromEntries(
          [...assignedTeacherIds].map((teacherId) => {
            const teacher = teacherInfoMap.get(teacherId);
            return [
              teacherId,
              teacher ? getEmploymentCategory(teacher) : "part_time",
            ];
          }),
        );
      };
      const roomTypeByRoomId = Object.fromEntries(
        roomsResult.data.flatMap((room) => {
          const roomTypeId = room.room_type?.trim();
          if (!roomTypeId) return [];
          return [
            [
              room.room_id,
              {
                roomTypeId,
                roomTypeName:
                  roomTypeNamesById.get(roomTypeId.toLowerCase()) ?? roomTypeId,
              },
            ],
          ];
        }),
      );
      const hasAlternativeTeachers = (entries: CpSatSchedulingEntry[]) =>
        entries.some((entry) => (entry.teacherOptions?.length ?? 0) > 1);
      const solveStagedCandidateSet = async (
        solveEntries: CpSatSchedulingEntry[],
        availability: typeof teacherAvailability,
        solveOptions: Parameters<typeof solveScheduleWithCpSat>[3],
      ): Promise<CpSatSolveResult> => {
        const batches = createCpSatEntryBatches(solveEntries);
        if (!batches) {
          return {
            success: false,
            error:
              "A CP-SAT entry is too large to upload safely. Reduce candidate placements and retry.",
          };
        }

        let solverRequestId: string;
        try {
          solverRequestId = await createCpSatStagingRequest();
        } catch (error) {
          console.error("Failed to start CP-SAT entry staging:", error);
          return {
            success: false,
            error:
              "Failed to prepare scheduling entries for the CP-SAT service.",
          };
        }

        try {
          for (const batch of batches) {
            const staged = await stageCpSatEntryBatch(solverRequestId, batch);
            if (!staged.success) {
              return {
                success: false,
                error:
                  staged.error ||
                  "Failed to stage scheduling entries for the CP-SAT service.",
              };
            }
          }

          return await solveScheduleWithCpSat(
            { solverRequestId },
            availability,
            roomTypeByRoomId,
            solveOptions,
          );
        } catch (error) {
          console.error(
            "Failed to stage or solve a CP-SAT candidate set:",
            error,
          );
          return {
            success: false,
            error: "Failed to stage scheduling entries for the CP-SAT service.",
          };
        } finally {
          await deleteCpSatStagedEntries(solverRequestId);
        }
      };
      const solveCandidateSet = async (
        entries: CpSatSchedulingEntry[],
        solveDeadline?: number,
        solveOverrides?: {
          phase?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
          maxSolveTimeSeconds?: number;
        },
      ) => {
        const requestPhase = solveOverrides?.phase ?? generationPhase;
        const getBreakPeriodOption = () =>
          requestPhase >= 4 ? { breakPeriods: cpSatBreakPeriods } : {};
        const getRoomPreferenceOption = (
          solveEntries: CpSatSchedulingEntry[],
        ) => {
          if (requestPhase !== 5 && requestPhase !== 6) return {};

          return {
            yearRoomPreferenceIdsByEntry: Object.fromEntries(
              solveEntries.flatMap((entry) => {
                const preferredRoomIds = yearRoomPreferenceIdsByEntry[entry.id];
                return preferredRoomIds?.length
                  ? [[entry.id, preferredRoomIds] as const]
                  : [];
              }),
            ),
          };
        };
        const getTeacherPreferenceOption = (
          solveEntries: CpSatSchedulingEntry[],
        ) => {
          if (requestPhase !== 6) return {};

          return {
            teacherPreferencesByEntry: Object.fromEntries(
              solveEntries.flatMap((entry) => {
                const preferences = teacherPreferencesByEntry[entry.id];
                return preferences ? [[entry.id, preferences] as const] : [];
              }),
            ),
          };
        };
        const requestSearchProgress = requestPhase > 0;
        const getSolveTimeLimitOption = () => {
          const limits = [
            ...(solveDeadline === undefined
              ? []
              : [Math.max(1, Math.floor((solveDeadline - Date.now()) / 1000))]),
            ...(solveOverrides?.maxSolveTimeSeconds === undefined
              ? []
              : [solveOverrides.maxSolveTimeSeconds]),
          ];
          return limits.length > 0
            ? { solveTimeLimitSeconds: Math.min(...limits) }
            : {};
        };
        const fixedEntries = entries.map((entry) => {
          const fixedEntry = { ...entry };
          delete fixedEntry.teacherOptions;
          fixedEntry.candidates = entry.candidates.map((candidate) => {
            const teacherPenalty = entry.teacherId
              ? candidate.teacherPenalties?.[entry.teacherId]
              : undefined;
            const fixedCandidate = { ...candidate };
            if (teacherPenalty !== undefined && entry.teacherId) {
              fixedCandidate.teacherPenalties = {
                [entry.teacherId]: teacherPenalty,
              };
            } else {
              delete fixedCandidate.teacherPenalties;
            }
            if (fixedCandidate.eligibleTeacherIds !== undefined) {
              fixedCandidate.eligibleTeacherIds =
                fixedCandidate.eligibleTeacherIds.filter(
                  (teacherId) => teacherId === entry.teacherId,
                );
            }
            return fixedCandidate;
          });
          return fixedEntry;
        });
        const entryTeacherIds = new Set(
          fixedEntries.flatMap((entry) =>
            entry.teacherId ? [entry.teacherId] : [],
          ),
        );
        const availableForFixedTeachers = Object.fromEntries(
          Object.entries(teacherAvailability).filter(([teacherId]) =>
            entryTeacherIds.has(teacherId),
          ),
        );
        const hasTeacherAlternatives = hasAlternativeTeachers(entries);
        const useSectionTeacherSwapping =
          allowSectionTeacherSwapping && hasTeacherAlternatives;
        let result = useSectionTeacherSwapping
          ? await solveStagedCandidateSet(entries, teacherAvailability, {
              allowSectionTeacherSwapping: true,
              teacherEmploymentCategories:
                getTeacherEmploymentCategories(entries),
              overlapOnly: testMode,
              phase: requestPhase,
              ...(testMode ? { roomPool } : {}),
              ...getBreakPeriodOption(),
              ...getRoomPreferenceOption(entries),
              ...getTeacherPreferenceOption(entries),
              ...(requestSearchProgress ? { logSearchProgress: true } : {}),
              ...getSolveTimeLimitOption(),
            })
          : await solveStagedCandidateSet(
              fixedEntries,
              availableForFixedTeachers,
              {
                allowSectionTeacherSwapping: false,
                teacherEmploymentCategories:
                  getTeacherEmploymentCategories(fixedEntries),
                overlapOnly: testMode,
                phase: requestPhase,
                ...(testMode ? { roomPool } : {}),
                ...getBreakPeriodOption(),
                ...getRoomPreferenceOption(fixedEntries),
                ...getTeacherPreferenceOption(fixedEntries),
                ...(requestSearchProgress ? { logSearchProgress: true } : {}),
                ...getSolveTimeLimitOption(),
              },
            );

        if (
          useSectionTeacherSwapping &&
          !result.success &&
          result.status !== "INFEASIBLE"
        ) {
          result = await solveStagedCandidateSet(
            fixedEntries,
            availableForFixedTeachers,
            {
              allowSectionTeacherSwapping: false,
              teacherEmploymentCategories:
                getTeacherEmploymentCategories(fixedEntries),
              overlapOnly: testMode,
              phase: requestPhase,
              ...(testMode ? { roomPool } : {}),
              ...getBreakPeriodOption(),
              ...getRoomPreferenceOption(fixedEntries),
              ...getTeacherPreferenceOption(fixedEntries),
              ...(requestSearchProgress ? { logSearchProgress: true } : {}),
              ...getSolveTimeLimitOption(),
            },
          );
        }

        if (result.success && useSectionTeacherSwapping && !testMode) {
          const optimizedTeacherResult = await solveStagedCandidateSet(
            entries,
            teacherAvailability,
            {
              allowSectionTeacherSwapping: true,
              optimizeTeacherAssignments: true,
              teacherEmploymentCategories:
                getTeacherEmploymentCategories(entries),
              overlapOnly: testMode,
              phase: requestPhase,
              ...(testMode ? { roomPool } : {}),
              ...getBreakPeriodOption(),
              ...getRoomPreferenceOption(entries),
              ...getTeacherPreferenceOption(entries),
              ...(requestSearchProgress ? { logSearchProgress: true } : {}),
              ...getSolveTimeLimitOption(),
            },
          );
          if (
            optimizedTeacherResult.success &&
            optimizedTeacherResult.objective !== undefined &&
            result.objective !== undefined &&
            optimizedTeacherResult.objective < result.objective
          ) {
            result = optimizedTeacherResult;
          }
        }
        return result;
      };

      let candidateExpansionAttempted = false;
      const phaseTwoDeadline =
        generationPhase === 2 ? Date.now() + 240_000 : undefined;
      const phaseThreeDeadline =
        generationPhase === 3 ? Date.now() + 240_000 : undefined;
      const phaseFourDeadline =
        generationPhase === 4 ? Date.now() + 30_000 : undefined;
      const phaseFiveDeadline =
        generationPhase === 5 ? Date.now() + 90_000 : undefined;
      const phaseSixDeadline =
        generationPhase === 6 ? Date.now() + 120_000 : undefined;
      const solveDeadline =
        phaseTwoDeadline ??
        phaseThreeDeadline ??
        phaseFourDeadline ??
        phaseFiveDeadline ??
        phaseSixDeadline;
      let cpSatResult: CpSatSolveResult;
      let phaseTwoSeedTimeEntries: CpSatSchedulingEntry[] | null = null;
      let phaseTwoSeedTimeResult: CpSatSolveResult | undefined;
      let phaseTwoRoomTypeWhatIf:
        | {
            seedTimesWithRoomTypes: NonNullable<CpSatSolveResult["status"]>;
            seedTimesWithoutRoomTypes: NonNullable<CpSatSolveResult["status"]>;
            movableTimesWithRoomTypes: NonNullable<CpSatSolveResult["status"]>;
            roomTypeCapacity: ReturnType<
              typeof getSeedRoomTypeCapacityDiagnostics
            >;
          }
        | undefined;
      if (phaseTwoDeadline !== undefined) {
        phaseTwoSeedTimeEntries = buildSeedTimeOnlyCpSatEntries(cpSatEntries);
        if (phaseTwoSeedTimeEntries) {
          const seedAttemptStartedAt = Date.now();
          const seedAttemptDeadline = Math.min(
            phaseTwoDeadline,
            seedAttemptStartedAt + 20_000,
          );
          const seedTimeResult = await solveCandidateSet(
            phaseTwoSeedTimeEntries,
            seedAttemptDeadline,
          );
          phaseTwoSeedTimeResult = seedTimeResult;
          console.info(
            "[AutoScheduleGeneration] Phase 2 seeded-time room assignment attempt",
            {
              entryCount: phaseTwoSeedTimeEntries.length,
              candidateTimeCount: phaseTwoSeedTimeEntries.reduce(
                (total, entry) => total + entry.candidates.length,
                0,
              ),
              status: seedTimeResult.status ?? "UNKNOWN",
              elapsedMilliseconds: Date.now() - seedAttemptStartedAt,
            },
          );
          cpSatResult = seedTimeResult;
          if (
            !seedTimeResult.success &&
            (seedTimeResult.status === "INFEASIBLE" ||
              seedTimeResult.status === "UNKNOWN") &&
            Date.now() < phaseTwoDeadline
          ) {
            cpSatResult = await solveCandidateSet(
              cpSatEntries,
              phaseTwoDeadline,
            );
          }
        } else {
          cpSatResult = await solveCandidateSet(cpSatEntries, phaseTwoDeadline);
        }
      } else {
        cpSatResult = await solveCandidateSet(cpSatEntries, solveDeadline);
      }
      if (
        cpSatResult.status === "INFEASIBLE" &&
        (solveDeadline === undefined || Date.now() < solveDeadline)
      ) {
        candidateExpansionAttempted = true;
        cpSatEntries = buildCpSatEntries(maxCandidatesPerDayLimit, 4);
        cpSatResult = await solveCandidateSet(cpSatEntries, solveDeadline);
      }
      if (
        phaseTwoDeadline !== undefined &&
        !cpSatResult.success &&
        phaseTwoSeedTimeEntries &&
        phaseTwoSeedTimeResult
      ) {
        const seedEntriesWithoutRoomType = phaseTwoSeedTimeEntries.map(
          (entry) => {
            const entryWithoutRoomType = { ...entry };
            delete entryWithoutRoomType.requiredRoomTypeId;
            return entryWithoutRoomType;
          },
        );
        const withoutRoomTypeResult = await solveCandidateSet(
          seedEntriesWithoutRoomType,
          undefined,
          { phase: 0, maxSolveTimeSeconds: 8 },
        );
        phaseTwoRoomTypeWhatIf = {
          seedTimesWithRoomTypes: phaseTwoSeedTimeResult.status ?? "UNKNOWN",
          seedTimesWithoutRoomTypes: withoutRoomTypeResult.status ?? "UNKNOWN",
          movableTimesWithRoomTypes: cpSatResult.status ?? "UNKNOWN",
          roomTypeCapacity: roomTypePreflight?.capacity ?? [],
        };
        console.info(
          "[AutoScheduleGeneration] Phase 2 room-type what-if diagnostics",
          phaseTwoRoomTypeWhatIf,
        );
      }
      if (!cpSatResult.success || !cpSatResult.assignments) {
        const recommendations =
          cpSatResult.status === "INFEASIBLE"
            ? await getCpSatRecommendations(cpSatResult.diagnosisContext)
            : undefined;
        const solverEntryDiagnostics = cpSatResult.entryDiagnostics;
        const allSolverEntryDiagnostics = solverEntryDiagnostics?.entries ?? [];
        const mostConstrainedEntryDiagnostics =
          solverEntryDiagnostics?.mostConstrainedEntries ?? [];
        const requiredEntriesById = new Map(
          requiredEntries.map((entry) => [
            `${entry.sectionCode}|${entry.subjectId}|${entry.componentType}|${entry.meetingIndex ?? 0}`,
            entry,
          ]),
        );
        const solverEntryDetails = mostConstrainedEntryDiagnostics
          .slice(0, 10)
          .map((diagnostic) => {
            const requiredEntry = requiredEntriesById.get(diagnostic.id);
            const subject = subjectsById.get(diagnostic.subjectId);
            const courseCode =
              requiredEntry?.courseCode ||
              subject?.course_code ||
              "Unknown course code";
            const courseName =
              requiredEntry?.courseName ||
              subject?.course_name ||
              "Unknown subject";
            const [, , entryComponentType] = diagnostic.id.split("|");
            const componentType =
              requiredEntry?.componentType ||
              entryComponentType ||
              "Unknown component";
            const teacherName = diagnostic.teacherId
              ? teacherInfoMap.get(diagnostic.teacherId)?.full_name ||
                "Teacher name unavailable"
              : "Unassigned";
            return formatCpSatEntryDiagnostic({
              sectionCode: diagnostic.sectionCode,
              courseCode,
              courseName,
              componentType,
              teacherName,
              availableCandidates: diagnostic.availableCandidates,
              candidateCount: diagnostic.candidateCount,
              entryId: diagnostic.id,
            });
          });
        const baseError =
          cpSatResult.error || "CP-SAT did not return a schedule.";
        const teacherCapacityShortfallLines =
          getCpSatTeacherCapacityShortfallLines(
            baseError,
            (teacherId) =>
              teacherInfoMap.get(teacherId)?.full_name ?? undefined,
          );
        const constraintLabels = {
          "teacher-availability": "teacher availability",
          "section-overlap": "section non-overlap",
          "teacher-overlap": "teacher non-overlap",
          "room-overlap": "room non-overlap",
          "section-conflict-group": "shared-section non-overlap",
        };
        const formatDiagnosticMinute = (minute: number) =>
          `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
        const diagnosticEntryLabel = (entryId: string) => {
          const entry = requiredEntriesById.get(entryId);
          if (!entry) return entryId;
          const courseCode =
            entry.courseCode ||
            subjectsById.get(entry.subjectId)?.course_code ||
            "Unknown course";
          return `${entry.sectionCode} ${courseCode}`;
        };
        const constraintCheckLines = (
          recommendations?.constraintChecks ?? []
        ).flatMap((check) => {
          const constraintLabel = constraintLabels[check.constraint];
          if (check.status === "OPTIMAL" || check.status === "FEASIBLE") {
            const details = check.conflicts.map((conflict) => {
              const entries = conflict.entryIds
                .map(diagnosticEntryLabel)
                .join(" and ");
              const time = `${conflict.day} ${formatDiagnosticMinute(conflict.startMinute)}-${formatDiagnosticMinute(conflict.endMinute)}`;
              if (check.constraint === "teacher-availability") {
                const teacherName = conflict.teacherId
                  ? teacherInfoMap.get(conflict.teacherId)?.full_name ||
                    conflict.teacherId
                  : "the assigned teacher";
                return `${teacherName} has no matching availability for ${entries} at ${time}.`;
              }
              if (check.constraint === "teacher-overlap") {
                const teacherName = conflict.teacherId
                  ? teacherInfoMap.get(conflict.teacherId)?.full_name ||
                    conflict.teacherId
                  : "the assigned teacher";
                return `${entries} overlap for ${teacherName} at ${time}.`;
              }
              if (check.constraint === "room-overlap") {
                return `${entries} would use the same room (${conflict.roomId}) at ${time}.`;
              }
              if (check.constraint === "section-conflict-group") {
                return `${entries} share a restricted section group (${conflict.groupIds?.join(", ") || "unknown"}) at ${time}.`;
              }
              return `${entries} overlap within the same section at ${time}.`;
            });
            return [
              `A complete diagnostic assignment was found when ${constraintLabel} was temporarily ignored. This is evidence of a likely blocker, not a valid schedule.`,
              ...details,
            ];
          }
          if (check.status === "INFEASIBLE") {
            return [
              `Ignoring only ${constraintLabel} did not produce a complete assignment; more than one constraint or missing candidate placements may be involved.`,
            ];
          }
          return [
            `The diagnostic could not determine whether ${constraintLabel} is involved (solver status: ${check.status}).`,
          ];
        });
        const successfulDiagnosticChecks = (
          recommendations?.constraintChecks ?? []
        ).filter(
          (check) => check.status === "OPTIMAL" || check.status === "FEASIBLE",
        );
        const diagnosticConflictCountLine = recommendations
          ? successfulDiagnosticChecks.length > 0 &&
            recommendations.conflictingEntryCount !== undefined
            ? `Diagnosis witnesses implicate ${recommendations.conflictingEntryCount} unique entries across successful single-constraint relaxations (${successfulDiagnosticChecks
                .map(
                  (check) =>
                    `${constraintLabels[check.constraint]}: ${check.conflictingEntryCount ?? "count unavailable"}`,
                )
                .join(
                  ", ",
                )}). Counts describe the selected witness schedules, may overlap between rules, and are not an exact conflict set for the original infeasible model.`
            : "No complete diagnostic witness was available to count conflicting entries."
          : undefined;
        if (constraintCheckLines.length > 0) {
          constraintCheckLines.push(
            "These checks use only the placement candidates submitted to CP-SAT; omitted time or room options are not evaluated.",
          );
        }
        const recommendationLines = [
          ...getRoomTypePreflightLines(),
          ...teacherCapacityShortfallLines,
          ...(diagnosticConflictCountLine ? [diagnosticConflictCountLine] : []),
          ...constraintCheckLines,
          ...(phaseTwoRoomTypeWhatIf
            ? [
                "Phase 2 room-type what-if checks (diagnostic only; no relaxed schedule is accepted):",
                `Phase-1 seed times with required room types: ${phaseTwoRoomTypeWhatIf.seedTimesWithRoomTypes}; same seed times without room-type filtering: ${phaseTwoRoomTypeWhatIf.seedTimesWithoutRoomTypes}; movable-time phase 2 with room types: ${phaseTwoRoomTypeWhatIf.movableTimesWithRoomTypes}.`,
                ...(phaseTwoRoomTypeWhatIf.seedTimesWithRoomTypes ===
                  "INFEASIBLE" &&
                (phaseTwoRoomTypeWhatIf.seedTimesWithoutRoomTypes ===
                  "OPTIMAL" ||
                  phaseTwoRoomTypeWhatIf.seedTimesWithoutRoomTypes ===
                    "FEASIBLE")
                  ? [
                      "The fixed seed times work when room-type matching is removed but not with the required types, so room-type availability is a blocker for that phase-1 timing pattern.",
                    ]
                  : []),
                ...(phaseTwoRoomTypeWhatIf.movableTimesWithRoomTypes ===
                "UNKNOWN"
                  ? [
                      "The movable-time phase-2 search was inconclusive; these checks do not prove that no room-type-compliant timetable exists.",
                    ]
                  : []),
              ]
            : []),
          ...(recommendations?.additionalRooms ?? []).map(
            ({ roomTypeName, count }) =>
              `Add ${count} more room${count === 1 ? "" : "s"} of type ${roomTypeName}.`,
          ),
          ...(recommendations?.teacherReassignment
            ? [
                recommendations.teacherReassignment.message,
                ...recommendations.teacherReassignment.conflicts.map(
                  ({ sectionCodes, teacherId }) => {
                    const teacherName =
                      teacherInfoMap.get(teacherId)?.full_name ||
                      "Teacher name unavailable";
                    return `${sectionCodes.join(" and ")} share overlapping classes assigned to ${teacherName}.`;
                  },
                ),
              ]
            : []),
        ];
        if (
          recommendationLines.length === 0 &&
          recommendations?.status === "INFEASIBLE"
        ) {
          recommendationLines.push(
            "Adding room capacity alone did not resolve the conflict; review room, teacher, and section-time constraints.",
          );
        }
        const displayedEntryDetails = solverEntryDetails;
        const omittedEntryCount = Math.max(
          0,
          allSolverEntryDiagnostics.length - displayedEntryDetails.length,
        );
        const error = [
          testMode
            ? `Phase ${generationPhase} failed: ${baseError}`
            : baseError,
          ...(candidateExpansionAttempted
            ? [
                "The solver retried with expanded time and room candidate limits; teacher availability and section, teacher, and room non-overlap rules remained hard constraints. An infeasible result only rules out the candidates submitted, so widening allowed times or adding compatible rooms may reveal another schedule.",
              ]
            : []),
          ...(recommendationLines.length > 0
            ? [
                `Recommendations:\n${recommendationLines.map((line) => `- ${line}`).join("\n")}`,
              ]
            : []),
          ...(displayedEntryDetails.length > 0
            ? [
                `Most constrained entries${omittedEntryCount > 0 ? ` (showing ${displayedEntryDetails.length} of ${allSolverEntryDiagnostics.length})` : ""}:\n${displayedEntryDetails.map((detail) => `- ${detail}`).join("\n")}`,
              ]
            : []),
        ].join("\n\n");
        console.error("CP-SAT schedule generation failed.", {
          phase: testMode ? generationPhase : null,
          phaseIsFinal: !testMode || generationPhase === 6,
          status: cpSatResult.status ?? "UNKNOWN",
          candidateExpansionAttempted,
          diagnosticConflictingEntryCount:
            recommendations?.conflictingEntryCount ?? null,
          diagnosticConflictingEntryCountsByConstraint: Object.fromEntries(
            (recommendations?.constraintChecks ?? []).map((check) => [
              check.constraint,
              check.conflictingEntryCount ?? null,
            ]),
          ),
          error,
          entryDiagnostics: cpSatResult.entryDiagnostics,
          diagnosis: recommendations ?? null,
          roomTypePreflight: roomTypePreflight ?? null,
          phaseTwoRoomTypeWhatIf: phaseTwoRoomTypeWhatIf ?? null,
        });
        return {
          success: false,
          scheduleEntries: [],
          fallbackScheduleEntries:
            withSharedCrossTrackEntries(preferredRoomEntries),
          canRetryWithSectionTeacherSwapping:
            cpSatResult.status === "INFEASIBLE" &&
            canRetryWithSectionTeacherSwapping,
          error,
        };
      }

      const assignmentsById = new Map(
        cpSatResult.assignments.map((assignment) => [
          assignment.id,
          assignment,
        ]),
      );
      const requiredEntriesById = new Map(
        requiredEntries.map((entry) => [
          `${entry.sectionCode}|${entry.subjectId}|${entry.componentType}|${entry.meetingIndex ?? 0}`,
          entry,
        ]),
      );
      const stagedEntries = cpSatResult.stagedEntries ?? [];
      const stagedEntriesById = new Map(
        stagedEntries.map((entry) => [entry.id, entry]),
      );
      const missingAssignments = requiredEntries.filter((entry) => {
        const entryId = `${entry.sectionCode}|${entry.subjectId}|${entry.componentType}|${entry.meetingIndex ?? 0}`;
        const stagedEntry = stagedEntriesById.get(entryId);
        const expectedDurationMinutes = Math.ceil((entry.units * 60) / 30) * 30;
        return (
          !assignmentsById.has(entryId) ||
          !stagedEntry ||
          stagedEntry.sectionCode !== entry.sectionCode ||
          stagedEntry.subjectId !== entry.subjectId ||
          stagedEntry.durationMinutes !== expectedDurationMinutes
        );
      });
      const hasUnexpectedStagedEntries = stagedEntries.some(
        (entry) => !requiredEntriesById.has(entry.id),
      );
      if (
        missingAssignments.length > 0 ||
        stagedEntries.length !== requiredEntries.length ||
        hasUnexpectedStagedEntries
      ) {
        console.error("CP-SAT returned an incomplete schedule.", {
          stagedEntryCount: stagedEntries.length,
          requiredEntryCount: requiredEntries.length,
          hasUnexpectedStagedEntries,
          missingEntryIds: missingAssignments.map(
            (entry) =>
              `${entry.sectionCode}|${entry.subjectId}|${entry.componentType}|${entry.meetingIndex ?? 0}`,
          ),
        });
        return {
          success: false,
          scheduleEntries: [],
          error: "CP-SAT returned an incomplete schedule.",
        };
      }
      const optimizedEntries = stagedEntries.map((stagedEntry) => {
        const entry = requiredEntriesById.get(stagedEntry.id)!;
        const placement = assignmentsById.get(stagedEntry.id)!;
        return {
          ...entry,
          teacherId: placement.teacherId,
          teacherName: placement.teacherId
            ? (teacherInfoMap.get(placement.teacherId)?.full_name ?? null)
            : null,
          day: placement.day,
          startTime: formatRepairTime(placement.startMinute),
          endTime: formatRepairTime(
            placement.startMinute + Math.ceil((entry.units * 60) / 30) * 30,
          ),
          roomId: placement.roomId,
          roomName: placement.roomName,
        };
      });
      const cpSatValidation = validateGeneratedSchedule(
        optimizedEntries,
        sectionAssignments,
        {
          requireTeachers: false,
          hasAdditionalSectionConflict: (first, second) =>
            haveShsSectionGroupConflict(
              first.sectionCode,
              second.sectionCode,
              shsProgramCodesBySection,
            ),
        },
      );
      const cpSatHasValidationIssues =
        hasBlockingGeneratedScheduleIssues(cpSatValidation);
      const cpSatFatigueRisk = getFatigueRiskEntries(optimizedEntries);
      if (cpSatFatigueRisk.length > 0) {
        const isIntermediateTestPhase = testMode && generationPhase < 5;
        console.warn(
          isIntermediateTestPhase
            ? `Phase ${generationPhase} seed schedule has teacher fatigue-risk placements; passing it to the next phase.`
            : "CP-SAT returned a final schedule with teacher fatigue-risk placements; returning the schedule anyway.",
          {
            phase: testMode ? generationPhase : null,
            count: cpSatFatigueRisk.length,
            entries: cpSatFatigueRisk.map(
              ({ sectionCode, subjectId, day, startTime, endTime }) => ({
                sectionCode,
                subjectId,
                day,
                startTime,
                endTime,
              }),
            ),
          },
        );
      }
      if (cpSatHasValidationIssues) {
        const validationIssues = Object.fromEntries(
          Object.entries(cpSatValidation).map(([category, issues]) => [
            category,
            issues.length,
          ]),
        );
        console.error("CP-SAT schedule failed local validation.", {
          validationIssues,
          fatigueRiskCount: cpSatFatigueRisk.length,
        });
        return {
          success: false,
          scheduleEntries: [],
          fallbackScheduleEntries:
            withSharedCrossTrackEntries(preferredRoomEntries),
          error: formatGeneratedScheduleValidationError(cpSatValidation),
        };
      }

      const isIntermediateTestPhase = testMode && generationPhase < 5;
      console.info(
        isIntermediateTestPhase
          ? `CP-SAT phase ${generationPhase} seed schedule accepted for the next phase`
          : "CP-SAT final schedule placement accepted",
        {
          phase: testMode ? generationPhase : null,
          phaseIsFinal: !isIntermediateTestPhase,
          status: cpSatResult.status,
          entryCount: optimizedEntries.length,
        },
      );
      return {
        success: true,
        scheduleEntries: withSharedCrossTrackEntries(optimizedEntries),
      };
    }

    return validateAndFinalizeSchedule(finalEntries);
  } catch (error) {
    console.error(
      "Failed to generate room and class schedules with teachers:",
      error,
    );
    return {
      success: false,
      scheduleEntries: [],
      error:
        (error as Error).message ||
        "Failed to generate room and class schedules with teachers.",
    };
  }
}

/**
 * Assign teachers to schedule entries after room/class schedule generation.
 * Matches one teacher per subject (regardless of section) respecting AQ/FCCE
 * and load limits (faculty_load + overload_max).
 */
export async function assignTeachersToSchedule(
  scheduleEntries: ScheduleEntry[],
): Promise<TeacherAssignmentResult> {
  try {
    // 1. Fetch faculty load configuration
    const configResult = await fetchFacultyLoadConfig();
    const config =
      configResult &&
      configResult.success &&
      Array.isArray(configResult.data) &&
      configResult.data.length > 0
        ? (configResult.data[0] as Configuration)
        : null;

    const facultyLoad = config?.faculty_load ?? {
      full_time: 21,
      part_time: 12,
      part_time_full_load: 18,
    };
    const overloadMax = Number(config?.overload_max ?? 3);

    // 2. Fetch all teachers with AQ and FCCE data
    const teachersResult = await getTeachersWithAqAndFcce({ search: null });
    if (!teachersResult.success || !teachersResult.data) {
      return {
        success: false,
        scheduleEntries: scheduleEntries.map((e) => ({
          ...e,
          teacherId: null,
          teacherName: null,
        })),
        error: teachersResult.error || "Failed to fetch teachers.",
      };
    }
    const teachers: TeacherRecord[] = teachersResult.data as TeacherRecord[];

    // Filter out inactive teachers
    const activeTeachers = teachers.filter(
      (t) => !t.status || t.status.toLowerCase() !== "inactive",
    );

    // 3. Build subject info map: subjectId -> { courseName, requiredAqs, lectureUnits, labUnits }
    // We gather subject info from the schedule entries and deduplicate by subjectId
    const subjectInfoMap = new Map<
      string,
      {
        courseName: string;
        courseCode: string;
        requiredAqs: string[];
        totalUnits: number;
      }
    >();

    for (const entry of scheduleEntries) {
      if (!subjectInfoMap.has(entry.subjectId)) {
        subjectInfoMap.set(entry.subjectId, {
          courseName: entry.courseName,
          courseCode: entry.courseCode,
          requiredAqs: [],
          totalUnits: 0,
        });
      }
      const info = subjectInfoMap.get(entry.subjectId)!;
      // Accumulate units per subject per section (lecture + lab)
      // We need to track per-section to avoid double counting
      info.totalUnits += entry.units;
    }

    // 4. For each unique subject, find the best matching teacher
    // Track teacher load: teacherId -> total units assigned
    const teacherLoad = new Map<string, number>();
    // Track teacher -> assigned subject count (for prep)
    const teacherSubjects = new Map<string, Set<string>>();
    // Map subjectId -> assigned teacherId
    const subjectTeacherMap = new Map<string, string>();
    const subjectTeacherNameMap = new Map<string, string>();

    // Helper: get faculty load limit for a teacher's employment type
    function getFacultyLoadLimit(employmentType?: string): number {
      const normalized = (employmentType || "full_time").toLowerCase();
      if (
        normalized.includes("part-time full load") ||
        normalized.includes("part_time_full_load")
      ) {
        return Number(facultyLoad.part_time_full_load ?? 18);
      } else if (normalized.includes("part")) {
        return Number(facultyLoad.part_time ?? 12);
      } else {
        return Number(facultyLoad.full_time ?? 21);
      }
    }

    // Helper: check if teacher's AQs match required AQs
    function teacherAqMatches(
      teacher: TeacherRecord,
      requiredAqs: string[],
    ): boolean {
      if (!requiredAqs || requiredAqs.length === 0) return true;
      // Skip matching if requiredAqs contains 'NULL' or 'BM' placeholder
      if (
        requiredAqs.length === 1 &&
        (requiredAqs[0] === "NULL" || requiredAqs[0] === "")
      ) {
        return true;
      }

      const teacherAqs: string[] = Array.isArray(teacher.aqs)
        ? (teacher.aqs as Array<Record<string, unknown>>)
            .map((item) =>
              item && typeof item === "object" && "aq" in item
                ? String(item.aq ?? "")
                : "",
            )
            .filter(Boolean)
        : [];

      return requiredAqs.every((req) =>
        teacherAqs.some((tAq) => tAq.toLowerCase() === req.toLowerCase()),
      );
    }

    // Helper: check if teacher has passed FCCE for the course
    function teacherFcceMatches(
      teacher: TeacherRecord,
      courseName: string,
    ): boolean {
      const courseNameLower = courseName.trim().toLowerCase();
      if (!courseNameLower) return true;

      const teacherFcces = Array.isArray(teacher.fcces)
        ? (teacher.fcces as Array<Record<string, unknown>>)
        : [];

      return teacherFcces.some((f) => {
        const fCourse = String(f.course_name ?? "")
          .trim()
          .toLowerCase();
        return fCourse === courseNameLower && f.pass === true;
      });
    }

    // Helper: check if part-time teacher wants to teach this subject
    // For part-time teachers, only assign subjects they explicitly prefer
    function teacherPrefersSubject(
      teacher: TeacherRecord,
      courseName: string,
      courseCode: string,
    ): boolean {
      const normalized = (teacher.employment_type || "").toLowerCase();
      // Only enforce preference constraints on part-time teachers
      const isPartTime = normalized.includes("part");
      if (!isPartTime) return true;

      const prefSubjects = teacher.preferences?.preferred_subjects;
      if (!prefSubjects || prefSubjects.length === 0) return true;

      const courseNameLower = courseName.trim().toLowerCase();
      const courseCodeLower = courseCode.trim().toLowerCase();

      return prefSubjects.some((pref) => {
        const prefLower = pref.trim().toLowerCase();
        return prefLower === courseNameLower || prefLower === courseCodeLower;
      });
    }

    // Process each unique subject
    const subjectIds = Array.from(subjectInfoMap.keys());

    for (const subjectId of subjectIds) {
      const subjectInfo = subjectInfoMap.get(subjectId)!;
      const preferenceRankedTeachers = [...activeTeachers].sort(
        (first, second) => {
          const preferenceDifference =
            getTeacherPreferenceMatchScore(
              second.preferences,
              subjectInfo.courseName,
              subjectInfo.courseCode,
              null,
            ) -
            getTeacherPreferenceMatchScore(
              first.preferences,
              subjectInfo.courseName,
              subjectInfo.courseCode,
              null,
            );
          if (preferenceDifference !== 0) return preferenceDifference;
          return (
            (teacherLoad.get(first.teacher_id) || 0) -
            (teacherLoad.get(second.teacher_id) || 0)
          );
        },
      );

      // Calculate total units for this subject across ALL sections
      // We need the per-subject units (lecture + lab), not multiplied by sections
      const subjectEntries = scheduleEntries.filter(
        (e) => e.subjectId === subjectId,
      );

      // Calculate unique section count for this subject
      const sectionsForSubject = new Set(
        subjectEntries.map((e) => e.sectionCode),
      );
      const sectionCount = sectionsForSubject.size;

      // Calculate per-section units (lecture + lab for one section)
      // Group by component type to get lecture units + lab units per section
      let perSectionUnits = 0;
      const hasLecture = subjectEntries.some(
        (e) => e.componentType === "LECTURE",
      );
      const hasLab = subjectEntries.some(
        (e) => e.componentType === "LABORATORY",
      );

      if (hasLecture) {
        const lecEntry = subjectEntries.find(
          (e) => e.componentType === "LECTURE",
        );
        perSectionUnits += lecEntry?.units || 0;
      }
      if (hasLab) {
        const labEntry = subjectEntries.find(
          (e) => e.componentType === "LABORATORY",
        );
        perSectionUnits += labEntry?.units || 0;
      }

      // Total units = perSectionUnits * sectionCount
      const totalUnitsForSubject = perSectionUnits * sectionCount;

      // Find the best matching teacher
      let bestTeacher: TeacherRecord | null = null;

      // First pass: find teachers with full AQ + FCCE match
      for (const teacher of preferenceRankedTeachers) {
        const loadLimit = getFacultyLoadLimit(teacher.employment_type);
        const absoluteMax = loadLimit + overloadMax;
        const currentLoad = teacherLoad.get(teacher.teacher_id) || 0;

        // Check if adding this subject would exceed absolute max
        if (currentLoad + totalUnitsForSubject > absoluteMax) continue;

        // Part-time teachers only teach subjects they prefer
        if (
          !teacherPrefersSubject(
            teacher,
            subjectInfo.courseName,
            subjectInfo.courseCode,
          )
        )
          continue;

        // Check AQ match
        if (!teacherAqMatches(teacher, subjectInfo.requiredAqs)) continue;

        // Check FCCE match
        if (!teacherFcceMatches(teacher, subjectInfo.courseName)) continue;

        // Teacher is already assigned to this subject – skip (one teacher per subject)
        if (teacherSubjects.get(teacher.teacher_id)?.has(subjectId)) continue;

        bestTeacher = teacher;
        break;
      }

      // Second pass: if no full match, find teachers with AQ match only
      if (!bestTeacher) {
        for (const teacher of preferenceRankedTeachers) {
          const loadLimit = getFacultyLoadLimit(teacher.employment_type);
          const absoluteMax = loadLimit + overloadMax;
          const currentLoad = teacherLoad.get(teacher.teacher_id) || 0;

          if (currentLoad + totalUnitsForSubject > absoluteMax) continue;
          if (
            !teacherPrefersSubject(
              teacher,
              subjectInfo.courseName,
              subjectInfo.courseCode,
            )
          )
            continue;
          if (!teacherAqMatches(teacher, subjectInfo.requiredAqs)) continue;
          if (teacherSubjects.get(teacher.teacher_id)?.has(subjectId)) continue;

          bestTeacher = teacher;
          break;
        }
      }

      // Third pass: if still no match, find any teacher with available load
      if (!bestTeacher) {
        for (const teacher of preferenceRankedTeachers) {
          const loadLimit = getFacultyLoadLimit(teacher.employment_type);
          const absoluteMax = loadLimit + overloadMax;
          const currentLoad = teacherLoad.get(teacher.teacher_id) || 0;

          if (currentLoad + totalUnitsForSubject > absoluteMax) continue;
          if (
            !teacherPrefersSubject(
              teacher,
              subjectInfo.courseName,
              subjectInfo.courseCode,
            )
          )
            continue;
          if (teacherSubjects.get(teacher.teacher_id)?.has(subjectId)) continue;

          bestTeacher = teacher;
          break;
        }
      }

      if (bestTeacher) {
        subjectTeacherMap.set(subjectId, bestTeacher.teacher_id);
        subjectTeacherNameMap.set(subjectId, bestTeacher.full_name);
        teacherLoad.set(
          bestTeacher.teacher_id,
          (teacherLoad.get(bestTeacher.teacher_id) || 0) + totalUnitsForSubject,
        );
        if (!teacherSubjects.has(bestTeacher.teacher_id)) {
          teacherSubjects.set(bestTeacher.teacher_id, new Set());
        }
        teacherSubjects.get(bestTeacher.teacher_id)!.add(subjectId);
      }
    }

    // 5. Assign teacher IDs and names to schedule entries
    // If a teacher was matched, assign them; otherwise leave as null
    const resultEntries = scheduleEntries.map((entry) => ({
      ...entry,
      teacherId: subjectTeacherMap.get(entry.subjectId) || null,
      teacherName: subjectTeacherNameMap.get(entry.subjectId) || null,
    }));

    return { success: true, scheduleEntries: resultEntries };
  } catch (error) {
    console.error("Failed to assign teachers to schedule:", error);
    return {
      success: false,
      scheduleEntries: scheduleEntries.map((e) => ({
        ...e,
        teacherId: null,
        teacherName: null,
      })),
      error: (error as Error).message || "Failed to assign teachers.",
    };
  }
}

// --- Helper Functions ---

function generateTimeSlots(
  start: string,
  end: string,
  intervalMins: number,
): string[] {
  const slots: string[] = [];
  const startParts = start.split(":").map(Number);
  const endParts = end.split(":").map(Number);

  let currHour = startParts[0];
  let currMin = startParts[1];
  const endHour = endParts[0];
  const endMin = endParts[1];

  while (currHour < endHour || (currHour === endHour && currMin < endMin)) {
    const startStr = `${String(currHour).padStart(2, "0")}:${String(currMin).padStart(2, "0")}`;

    currMin += intervalMins;
    if (currMin >= 60) {
      currHour += Math.floor(currMin / 60);
      currMin %= 60;
    }

    const endStr = `${String(currHour).padStart(2, "0")}:${String(currMin).padStart(2, "0")}`;
    slots.push(`${startStr} - ${endStr}`);
  }
  return slots;
}

function isBreakTime(
  day: string,
  slot: string,
  breakPeriods: BreakPeriodRecord[],
): boolean {
  const [slotStart, slotEnd] = slot.split(" - ");
  const slotStartMinutes = timeToMinutes(slotStart);
  const slotEndMinutes = timeToMinutes(slotEnd);

  const dayMapping: Record<string, number> = {
    Monday: 1,
    Tuesday: 2,
    Wednesday: 3,
    Thursday: 4,
    Friday: 5,
    Saturday: 6,
  };

  const currentDayNum = dayMapping[day] || 1;
  const isWeekday = currentDayNum >= 1 && currentDayNum <= 5;

  for (const bp of breakPeriods) {
    const breakDayId = Number(bp.day_of_week);

    const matchesDay =
      breakDayId === 0 ||
      (breakDayId === 7 && isWeekday) ||
      breakDayId === currentDayNum;

    if (!matchesDay) {
      continue;
    }

    const bpStart = (bp.start_time || "").slice(0, 5);
    const bpEnd = (bp.end_time || "").slice(0, 5);

    if (!bpStart || !bpEnd) continue;

    const bpStartMinutes = timeToMinutes(bpStart);
    const bpEndMinutes = timeToMinutes(bpEnd);

    if (slotStartMinutes < bpEndMinutes && slotEndMinutes > bpStartMinutes) {
      return true;
    }
  }

  return false;
}

function timeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * Find the earliest contiguous block of free time slots on a given day.
 * Scans from the beginning of the day, skipping over occupied slots and break periods.
 * If a potential block would hit a break, it jumps to after the break and continues scanning.
 * This ensures gaps created by breaks or occupied slots can be filled by later subjects.
 *
 * Returns the starting slot index, or -1 if no suitable block is found.
 */
function findEarliestAvailableSlots(
  day: string,
  timeSlots: string[],
  slotsNeeded: number,
  breakPeriods: BreakPeriodRecord[],
  isSlotOccupied: (slotIndex: number) => boolean,
  shouldSkipSlot?: (slotIndex: number) => boolean,
): number {
  for (let i = 0; i <= timeSlots.length - slotsNeeded; i++) {
    // Apply external skip filter (e.g. preferBefore6PM)
    if (shouldSkipSlot && shouldSkipSlot(i)) continue;

    // Check if any slot in this block is already occupied by section/course/subject
    let occupied = false;
    for (let j = 0; j < slotsNeeded; j++) {
      if (isSlotOccupied(i + j)) {
        occupied = true;
        // Skip past this occupied block to find the next candidate
        i = i + j;
        break;
      }
    }
    if (occupied) continue;

    // Check if any slot in this block hits a break period
    const sessionSlots = timeSlots.slice(i, i + slotsNeeded);
    const hitsBreak = sessionSlots.some((slot) =>
      isBreakTime(day, slot, breakPeriods),
    );
    if (hitsBreak) {
      // Jump past the break period to find the next available slot after it
      // Find the first break slot and skip to after it
      for (let j = 0; j < slotsNeeded; j++) {
        if (isBreakTime(day, sessionSlots[j], breakPeriods)) {
          // Skip to the slot after this break slot
          i = i + j;
          break;
        }
      }
      continue;
    }

    // Found a valid contiguous block
    return i;
  }
  return -1;
}

function isOjtLabType(
  labTypeId: string | null | undefined,
  ojtRoomTypeIds: Set<string>,
): boolean {
  return Boolean(
    labTypeId &&
    (labTypeId.trim().toLowerCase() === "ojt" ||
      ojtRoomTypeIds.has(labTypeId.trim().toLowerCase())),
  );
}

function getFilteredRooms(
  componentType: "LECTURE" | "LABORATORY",
  rooms: RoomForGeneration[],
  requiredLabTypeId?: string | null,
  lectureRoomTypeId?: string | null,
): RoomForGeneration[] {
  return filterRoomsByComponentType(
    componentType,
    rooms,
    requiredLabTypeId,
    lectureRoomTypeId,
  );
}

function scheduleSession(
  subject: AssignedSubjectDetail,
  sectionCode: string,
  componentType: "LECTURE" | "LABORATORY",
  durationHours: number,
  rooms: RoomForGeneration[],
  days: string[],
  timeSlots: string[],
  occupiedRoomSlots: Set<string>,
  occupiedSectionSlots: Set<string>,
  occupiedCourseSlots: Set<string>,
  occupiedSubjectTimeSlots: Set<string>,
  sectionActiveDays: Map<string, Set<string>>,
  scheduleEntries: ScheduleEntry[],
  preferredVacantDay: string,
  breakPeriods: BreakPeriodRecord[],
  requiredLabTypeId?: string | null,
  lectureRoomTypeId?: string | null,
  preferBefore6PM: boolean = false,
  sectionDaySubjectCount?: Map<string, Map<string, number>>,
  ojtRoomTypeIds: Set<string> = new Set(),
  sessionUnits: number = durationHours,
  meetingIndex?: number,
  preferredRoomIds?: ReadonlySet<string>,
  sectionConflictKeys: string[] = [],
): {
  day: string;
  endSlotIndex: number;
  roomId: string | null;
  roomName: string;
} | null {
  const isSectionSlotOccupied = (day: string, slot: string) =>
    [sectionCode, ...sectionConflictKeys].some((key) =>
      occupiedSectionSlots.has(`${key}_${day}_${slot}`),
    );
  const occupySectionSlot = (day: string, slot: string) => {
    for (const key of [sectionCode, ...sectionConflictKeys]) {
      occupiedSectionSlots.add(`${key}_${day}_${slot}`);
    }
  };
  const slotsNeeded = Math.ceil((durationHours * 60) / 30);
  const activeDays = sectionActiveDays.get(sectionCode)!;
  const isRoomlessOjtLab =
    componentType === "LABORATORY" &&
    isOjtLabType(requiredLabTypeId, ojtRoomTypeIds);
  const compatibleRooms = isRoomlessOjtLab
    ? []
    : getFilteredRooms(
        componentType,
        rooms,
        requiredLabTypeId,
        lectureRoomTypeId,
      );
  let fallbackRooms = getRoomOptionsForPreference(
    compatibleRooms,
    componentType === "LECTURE" ? preferredRoomIds : undefined,
  );
  let roomCapacityBlocked = false;

  // Use balanced day ordering if tracker is available, otherwise fall back to vacant-day ordering
  let prioritizedDays: string[];
  if (sectionDaySubjectCount && sectionDaySubjectCount.has(sectionCode)) {
    const dayCounts = sectionDaySubjectCount.get(sectionCode)!;
    const dayOrder: Record<string, number> = {};
    days.forEach((d, i) => (dayOrder[d] = i));

    // Build candidate days: active days first, then inactive if needed
    const candidateDays: string[] = [];
    for (const day of days) {
      if (activeDays.has(day)) {
        candidateDays.push(day);
      }
    }
    if (activeDays.size < 5) {
      for (const day of days) {
        if (!activeDays.has(day) && day !== preferredVacantDay) {
          candidateDays.push(day);
        }
      }
      candidateDays.push(preferredVacantDay);
    }
    candidateDays.sort((a, b) => {
      const countA = dayCounts.get(a) || 0;
      const countB = dayCounts.get(b) || 0;
      if (countA !== countB) return countA - countB;
      return dayOrder[a] - dayOrder[b];
    });
    prioritizedDays = candidateDays;
  } else {
    prioritizedDays = [
      ...days.filter((d) => d !== preferredVacantDay),
      preferredVacantDay,
    ];
  }

  // Helper to check if a session ending at slot index ends before 18:00
  function sessionEndsBefore6PM(endIndex: number): boolean {
    if (endIndex > timeSlots.length) return false;
    const lastSlot = timeSlots[endIndex - 1];
    const endTime = lastSlot.split(" - ")[1];
    const endMinutes = timeToMinutes(endTime);
    return endMinutes <= 18 * 60; // 18:00 = 6 PM
  }

  // Helper function for room-aware assignment with optional slot filter
  // Uses earliest-available-time strategy: always picks the first free contiguous block on each day,
  // jumping over breaks and occupied slots so gaps can be filled by later subjects.
  function tryRoomAwareAssignment(shouldSkipSlot: (i: number) => boolean): {
    day: string;
    endSlotIndex: number;
    roomId: string | null;
    roomName: string;
  } | null {
    roomCapacityBlocked = false;
    for (const day of prioritizedDays) {
      if (
        day === preferredVacantDay &&
        activeDays.size < 5 &&
        activeDays.size > 0
      )
        continue;
      if (!activeDays.has(day) && activeDays.size >= 5) continue;

      let minimumSlotIndex = 0;
      while (minimumSlotIndex <= timeSlots.length - slotsNeeded) {
        const earliestSlot = findEarliestAvailableSlots(
          day,
          timeSlots,
          slotsNeeded,
          breakPeriods,
          (slotIndex) => {
            if (slotIndex < minimumSlotIndex) return true;
            const slot = timeSlots[slotIndex];
            return (
              isSectionSlotOccupied(day, slot) ||
              occupiedCourseSlots.has(
                getSubjectComponentSlotKey(
                  subject.subject_id,
                  componentType,
                  day,
                  slot,
                ),
              ) ||
              occupiedSubjectTimeSlots.has(
                getSubjectTimeSlotKey(subject.subject_id, day, slot),
              )
            );
          },
          shouldSkipSlot,
        );

        if (earliestSlot === -1) break;

        const sessionSlots = timeSlots.slice(
          earliestSlot,
          earliestSlot + slotsNeeded,
        );

        let roomWasAvailable = false;
        for (const room of fallbackRooms) {
          const isRoomFree = sessionSlots.every(
            (slot: string) =>
              !occupiedRoomSlots.has(`${room.room_id}_${day}_${slot}`),
          );

          if (isRoomFree) {
            roomWasAvailable = true;
            sessionSlots.forEach((slot: string) => {
              occupySectionSlot(day, slot);
              occupiedRoomSlots.add(`${room.room_id}_${day}_${slot}`);
              occupiedCourseSlots.add(
                getSubjectComponentSlotKey(
                  subject.subject_id,
                  componentType,
                  day,
                  slot,
                ),
              );
              occupiedSubjectTimeSlots.add(
                getSubjectTimeSlotKey(subject.subject_id, day, slot),
              );
            });
            activeDays.add(day);

            const startTime = sessionSlots[0].split(" - ")[0];
            const endTime =
              sessionSlots[sessionSlots.length - 1].split(" - ")[1];
            scheduleEntries.push({
              sectionCode,
              subjectId: subject.subject_id,
              courseCode: subject.course_code,
              courseName: subject.course_name,
              componentType,
              meetingIndex,
              units: sessionUnits,
              roomId: room.room_id,
              roomName: room.room_name || "Unassigned Room",
              day,
              startTime,
              endTime,
              type: componentType.toLowerCase(),
              teacherId: null,
              teacherName: null,
            });
            return {
              day,
              endSlotIndex: earliestSlot + slotsNeeded,
              roomId: room.room_id,
              roomName: room.room_name || "Unassigned Room",
            };
          }
        }

        if (!roomWasAvailable && fallbackRooms.length > 0) {
          roomCapacityBlocked = true;
        }
        minimumSlotIndex = earliestSlot + 1;
      }
    }
    return null;
  }

  // Pass 1: Room & Break Period Aware Assignment
  if (preferBefore6PM) {
    // First try: only slots ending before 6 PM
    const result = tryRoomAwareAssignment(
      (i) => !sessionEndsBefore6PM(i + slotsNeeded),
    );
    if (result) return result;

    // Second try: all slots before relaxing the selected year-room preference.
    const allTimeResult = tryRoomAwareAssignment(() => false);
    if (allTimeResult) return allTimeResult;
  } else {
    const result = tryRoomAwareAssignment(() => false);
    if (result) return result;
  }

  if (
    roomCapacityBlocked &&
    componentType === "LECTURE" &&
    preferredRoomIds?.size
  ) {
    fallbackRooms = getRoomOptionsForPreference(
      compatibleRooms,
      preferredRoomIds,
      true,
    );
    const fallbackResult = tryRoomAwareAssignment(
      preferBefore6PM
        ? (i) => !sessionEndsBefore6PM(i + slotsNeeded)
        : () => false,
    );
    if (fallbackResult) return fallbackResult;
    if (preferBefore6PM) return tryRoomAwareAssignment(() => false);
  }

  // Pass 2: Fallback Pass without room constraint
  // Uses earliest-available-time strategy, same as tryRoomAwareAssignment but without room constraints.
  function tryFallbackAssignment(shouldSkipSlot: (i: number) => boolean): {
    day: string;
    endSlotIndex: number;
    roomId: string | null;
    roomName: string;
  } | null {
    for (const day of prioritizedDays) {
      if (
        day === preferredVacantDay &&
        activeDays.size < 5 &&
        activeDays.size > 0
      )
        continue;
      if (!activeDays.has(day) && activeDays.size >= 5) continue;

      // Find the earliest available contiguous block of slots on this day
      const earliestSlot = findEarliestAvailableSlots(
        day,
        timeSlots,
        slotsNeeded,
        breakPeriods,
        (slotIndex) => {
          const slot = timeSlots[slotIndex];
          return (
            isSectionSlotOccupied(day, slot) ||
            occupiedCourseSlots.has(
              getSubjectComponentSlotKey(
                subject.subject_id,
                componentType,
                day,
                slot,
              ),
            ) ||
            occupiedSubjectTimeSlots.has(
              getSubjectTimeSlotKey(subject.subject_id, day, slot),
            )
          );
        },
        shouldSkipSlot,
      );

      if (earliestSlot === -1) continue;

      const sessionSlots = timeSlots.slice(
        earliestSlot,
        earliestSlot + slotsNeeded,
      );

      sessionSlots.forEach((slot: string) => {
        occupySectionSlot(day, slot);
        occupiedCourseSlots.add(
          getSubjectComponentSlotKey(
            subject.subject_id,
            componentType,
            day,
            slot,
          ),
        );
        occupiedSubjectTimeSlots.add(
          getSubjectTimeSlotKey(subject.subject_id, day, slot),
        );
      });
      activeDays.add(day);

      const startTime = sessionSlots[0].split(" - ")[0];
      const endTime = sessionSlots[sessionSlots.length - 1].split(" - ")[1];
      const units =
        componentType === "LECTURE" ? subject.lecture_units : subject.lab_units;

      scheduleEntries.push({
        sectionCode,
        subjectId: subject.subject_id,
        courseCode: subject.course_code,
        courseName: subject.course_name,
        componentType,
        units,
        roomId: null,
        roomName: isRoomlessOjtLab ? "No Room Required" : "Unassigned Room",
        day,
        startTime,
        endTime,
        type: componentType.toLowerCase(),
        teacherId: null,
        teacherName: null,
      });
      return {
        day,
        endSlotIndex: earliestSlot + slotsNeeded,
        roomId: null,
        roomName: "Unassigned Room",
      };
    }
    return null;
  }

  if (preferBefore6PM) {
    // First try: only slots ending before 6 PM
    const result = tryFallbackAssignment(
      (i) => !sessionEndsBefore6PM(i + slotsNeeded),
    );
    if (result) return result;

    // Second try: all slots (fallback when before-6-PM slots are exhausted)
    return tryFallbackAssignment(() => false);
  } else {
    return tryFallbackAssignment(() => false);
  }
}

function scheduleSessionStartingAtRoom(
  subject: AssignedSubjectDetail,
  sectionCode: string,
  componentType: "LECTURE" | "LABORATORY",
  durationHours: number,
  rooms: RoomForGeneration[],
  timeSlots: string[],
  day: string,
  startIndex: number,
  targetRoomId: string | null,
  targetRoomName: string,
  occupiedRoomSlots: Set<string>,
  occupiedSectionSlots: Set<string>,
  occupiedCourseSlots: Set<string>,
  occupiedSubjectTimeSlots: Set<string>,
  sectionActiveDays: Map<string, Set<string>>,
  scheduleEntries: ScheduleEntry[],
  breakPeriods: BreakPeriodRecord[],
): boolean {
  const slotsNeeded = Math.ceil((durationHours * 60) / 30);
  const activeDays = sectionActiveDays.get(sectionCode)!;

  if (startIndex + slotsNeeded > timeSlots.length) return false;

  const sessionSlots = timeSlots.slice(startIndex, startIndex + slotsNeeded);

  const hitsBreak = sessionSlots.some((slot) =>
    isBreakTime(day, slot, breakPeriods),
  );
  if (hitsBreak) return false;

  const isSectionFree = sessionSlots.every(
    (slot: string) =>
      !occupiedSectionSlots.has(`${sectionCode}_${day}_${slot}`),
  );
  if (!isSectionFree) return false;

  const isCourseFree = sessionSlots.every(
    (slot: string) =>
      !occupiedCourseSlots.has(
        getSubjectComponentSlotKey(
          subject.subject_id,
          componentType,
          day,
          slot,
        ),
      ),
  );
  if (!isCourseFree) return false;

  const isSubjectTimeFree = sessionSlots.every(
    (slot: string) =>
      !occupiedSubjectTimeSlots.has(
        getSubjectTimeSlotKey(subject.subject_id, day, slot),
      ),
  );
  if (!isSubjectTimeFree) return false;

  // Check if the exact target room is free for these slots
  if (targetRoomId) {
    const isRoomFree = sessionSlots.every(
      (slot: string) =>
        !occupiedRoomSlots.has(`${targetRoomId}_${day}_${slot}`),
    );

    if (isRoomFree) {
      sessionSlots.forEach((slot: string) => {
        occupiedSectionSlots.add(`${sectionCode}_${day}_${slot}`);
        occupiedRoomSlots.add(`${targetRoomId}_${day}_${slot}`);
        occupiedCourseSlots.add(
          getSubjectComponentSlotKey(
            subject.subject_id,
            componentType,
            day,
            slot,
          ),
        );
        occupiedSubjectTimeSlots.add(
          getSubjectTimeSlotKey(subject.subject_id, day, slot),
        );
      });
      activeDays.add(day);

      const startTime = sessionSlots[0].split(" - ")[0];
      const endTime = sessionSlots[sessionSlots.length - 1].split(" - ")[1];
      const units =
        componentType === "LECTURE" ? subject.lecture_units : subject.lab_units;

      scheduleEntries.push({
        sectionCode,
        subjectId: subject.subject_id,
        courseCode: subject.course_code,
        courseName: subject.course_name,
        componentType,
        units,
        roomId: targetRoomId,
        roomName: targetRoomName,
        day,
        startTime,
        endTime,
        type: componentType.toLowerCase(),
        teacherId: null,
        teacherName: null,
      });
      return true;
    }
  }

  // Fallback if target room is occupied: try to find another suitable room
  const fallbackRooms = getFilteredRooms(
    componentType,
    rooms,
    subject.lab_type || null,
    componentType === "LECTURE" ? null : undefined,
  );

  for (const room of fallbackRooms) {
    const isRoomFree = sessionSlots.every(
      (slot: string) =>
        !occupiedRoomSlots.has(`${room.room_id}_${day}_${slot}`),
    );

    if (isRoomFree) {
      sessionSlots.forEach((slot: string) => {
        occupiedSectionSlots.add(`${sectionCode}_${day}_${slot}`);
        occupiedRoomSlots.add(`${room.room_id}_${day}_${slot}`);
        occupiedCourseSlots.add(
          getSubjectComponentSlotKey(
            subject.subject_id,
            componentType,
            day,
            slot,
          ),
        );
        occupiedSubjectTimeSlots.add(
          getSubjectTimeSlotKey(subject.subject_id, day, slot),
        );
      });
      activeDays.add(day);

      const startTime = sessionSlots[0].split(" - ")[0];
      const endTime = sessionSlots[sessionSlots.length - 1].split(" - ")[1];
      const units =
        componentType === "LECTURE" ? subject.lecture_units : subject.lab_units;

      scheduleEntries.push({
        sectionCode,
        subjectId: subject.subject_id,
        courseCode: subject.course_code,
        courseName: subject.course_name,
        componentType,
        units,
        roomId: room.room_id,
        roomName: room.room_name || "Unassigned Room",
        day,
        startTime,
        endTime,
        type: componentType.toLowerCase(),
        teacherId: null,
        teacherName: null,
      });
      return true;
    }
  }

  // Last resort: schedule without any room constraint
  sessionSlots.forEach((slot: string) => {
    occupiedSectionSlots.add(`${sectionCode}_${day}_${slot}`);
    occupiedCourseSlots.add(
      getSubjectComponentSlotKey(subject.subject_id, componentType, day, slot),
    );
    occupiedSubjectTimeSlots.add(
      getSubjectTimeSlotKey(subject.subject_id, day, slot),
    );
  });
  activeDays.add(day);

  const startTime = sessionSlots[0].split(" - ")[0];
  const endTime = sessionSlots[sessionSlots.length - 1].split(" - ")[1];
  const units =
    componentType === "LECTURE" ? subject.lecture_units : subject.lab_units;

  scheduleEntries.push({
    sectionCode,
    subjectId: subject.subject_id,
    courseCode: subject.course_code,
    courseName: subject.course_name,
    componentType,
    units,
    roomId: null,
    roomName: "Unassigned Room",
    day,
    startTime,
    endTime,
    type: componentType.toLowerCase(),
    teacherId: null,
    teacherName: null,
  });
  return true;
}
