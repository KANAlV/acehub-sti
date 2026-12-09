import {
  getFatigueRiskEntries,
  hasFatigueRiskForEntry,
  type RepairRoom,
  type RepairScheduleOptions,
} from "./autoScheduleRepair.ts";
import type { GeneratedScheduleEntry } from "./autoScheduleValidation.ts";
import {
  matchesSelectedTeacherTimePreference,
  type TeacherTimePreference,
} from "./autoSchedulePreferences.ts";

export type RepairWorkerConflictMode =
  "same-subject" | "same-course-code" | "none";

export type RepairWorkerPreferredTime = TeacherTimePreference;

export function getRepairPlacementPriority(
  employmentCategory:
    "full_time" | "part_time_full_load" | "part_time" | undefined,
): number {
  if (employmentCategory === "full_time") return 0;
  if (employmentCategory === "part_time_full_load") return 1;
  if (employmentCategory === "part_time") return 2;
  return 3;
}

export function isMondayToFriday(day: string): boolean {
  return ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].includes(day);
}

export interface RepairWorkerPreferenceRules {
  teachers: Array<{
    teacherId: string;
    employmentCategory: "full_time" | "part_time_full_load" | "part_time";
    preferredRooms?: string[];
    preferredTimes?: RepairWorkerPreferredTime[];
  }>;
  ojtLabSubjectIds: string[];
}

export interface RepairWorkerConfiguration {
  days: string[];
  dayStartMinutes: number;
  dayEndMinutes: number;
  roomOptionsByComponentKey: Array<[string, RepairRoom[]]>;
  allowedSlotKeys: string[];
  breakBlockedSlotKeys: string[];
  additionalConflictMode: RepairWorkerConflictMode;
  sectionConflictGroups?: Array<[string, string[]]>;
  forceMoveSubjectIds?: string[];
  forceMoveOfferingKeys?: string[];
  localSearchIterations?: number;
  hasFatigueConstraints: boolean;
  preferenceRules?: RepairWorkerPreferenceRules;
}

export interface RepairWorkerRequest<T extends GeneratedScheduleEntry> {
  entries: T[];
  requiredEntries: T[];
  configuration: RepairWorkerConfiguration;
}

export type RepairWorkerResponse<T> =
  { success: true; result: T } | { success: false; error: string };

function parseTime(value: string): number | null {
  const match = value.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;

  return hours * 60 + minutes;
}

function formatTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export function getRepairWorkerComponentKey(
  entry: GeneratedScheduleEntry,
): string {
  return `${entry.sectionCode}|${entry.subjectId}|${entry.componentType}|${entry.meetingIndex ?? 0}`;
}

function getDuration<T extends GeneratedScheduleEntry>(
  entry: T,
  requiredByKey: Map<string, T>,
): number {
  const start = parseTime(entry.startTime);
  const end = parseTime(entry.endTime);
  if (start !== null && end !== null && end > start) return end - start;

  const prototype = requiredByKey.get(getRepairWorkerComponentKey(entry));
  const prototypeStart = prototype ? parseTime(prototype.startTime) : null;
  const prototypeEnd = prototype ? parseTime(prototype.endTime) : null;
  return prototypeStart !== null &&
    prototypeEnd !== null &&
    prototypeEnd > prototypeStart
    ? prototypeEnd - prototypeStart
    : 30;
}

function getSlotKey(
  componentKey: string,
  duration: number,
  day: string,
  startTime: string,
): string {
  return `${componentKey}|${duration}|${day}|${startTime}`;
}

function getBreakSlotKey(
  duration: number,
  day: string,
  startTime: string,
): string {
  return `${duration}|${day}|${startTime}`;
}

export async function createRepairWorkerConfiguration<
  T extends GeneratedScheduleEntry,
>(
  entries: T[],
  requiredEntries: T[],
  options: RepairScheduleOptions<T>,
  additionalConflictMode: RepairWorkerConflictMode,
  preferenceRules?: RepairWorkerPreferenceRules,
  sectionConflictGroups: Array<[string, string[]]> = [],
): Promise<RepairWorkerConfiguration> {
  const requiredByKey = new Map(
    requiredEntries.map((entry) => [getRepairWorkerComponentKey(entry), entry]),
  );
  const representatives = new Map<
    string,
    { entry: T; duration: number; componentKey: string }
  >();
  const roomOptionsByComponentKey = new Map<string, RepairRoom[]>();

  for (const entry of [...entries, ...requiredEntries]) {
    const componentKey = getRepairWorkerComponentKey(entry);
    if (!roomOptionsByComponentKey.has(componentKey)) {
      roomOptionsByComponentKey.set(componentKey, options.getRooms(entry));
    }

    const duration = getDuration(entry, requiredByKey);
    representatives.set(`${componentKey}|${duration}`, {
      entry,
      duration,
      componentKey,
    });
  }

  const allowedSlotKeys = new Set<string>();
  const breakBlockedSlotKeys = new Set<string>();
  const breakSlotCache = new Map<string, boolean>();
  let slotChecks = 0;
  for (const { entry, duration, componentKey } of representatives.values()) {
    for (const day of options.days) {
      for (
        let start = options.dayStartMinutes;
        start + duration <= options.dayEndMinutes;
        start += 30
      ) {
        const startTime = formatTime(start);
        const endTime = formatTime(start + duration);
        if (options.isTimeAllowed(entry, day, startTime, endTime)) {
          allowedSlotKeys.add(
            getSlotKey(componentKey, duration, day, startTime),
          );
        }

        const breakKey = getBreakSlotKey(duration, day, startTime);
        let breakBlocked = breakSlotCache.get(breakKey);
        if (breakBlocked === undefined) {
          breakBlocked = options.isBreakTime(day, startTime, endTime);
          breakSlotCache.set(breakKey, breakBlocked);
        }
        if (breakBlocked) breakBlockedSlotKeys.add(breakKey);

        slotChecks++;
        if (slotChecks % 2048 === 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
      }
    }
  }

  return {
    days: options.days,
    dayStartMinutes: options.dayStartMinutes,
    dayEndMinutes: options.dayEndMinutes,
    roomOptionsByComponentKey: [...roomOptionsByComponentKey.entries()],
    allowedSlotKeys: [...allowedSlotKeys],
    breakBlockedSlotKeys: [...breakBlockedSlotKeys],
    additionalConflictMode,
    sectionConflictGroups,
    forceMoveSubjectIds: options.forceMoveSubjectIds
      ? [...options.forceMoveSubjectIds]
      : undefined,
    forceMoveOfferingKeys: options.forceMoveOfferingKeys
      ? [...options.forceMoveOfferingKeys]
      : undefined,
    localSearchIterations: options.localSearchIterations,
    hasFatigueConstraints:
      !!options.hasAdditionalEntryConflict ||
      !!options.getAdditionalConflictEntries,
    preferenceRules,
  };
}

function timeToMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

function teacherPrefersTime(
  preferredTimes: RepairWorkerPreferredTime[] | undefined,
  day: string,
  startTime: string,
  endTime: string,
): boolean {
  return matchesSelectedTeacherTimePreference(
    preferredTimes,
    day,
    startTime,
    endTime,
  );
}

export function createRepairScheduleOptionsFromWorkerConfiguration<
  T extends GeneratedScheduleEntry,
>(
  requiredEntries: T[],
  configuration: RepairWorkerConfiguration,
): RepairScheduleOptions<T> {
  const requiredByKey = new Map(
    requiredEntries.map((entry) => [getRepairWorkerComponentKey(entry), entry]),
  );
  const roomOptions = new Map(configuration.roomOptionsByComponentKey);
  const allowedSlots = new Set(configuration.allowedSlotKeys);
  const breakBlockedSlots = new Set(configuration.breakBlockedSlotKeys);
  const teachers = new Map(
    (configuration.preferenceRules?.teachers ?? []).map((teacher) => [
      teacher.teacherId,
      teacher,
    ]),
  );
  const ojtLabSubjectIds = new Set(
    configuration.preferenceRules?.ojtLabSubjectIds ?? [],
  );
  const sectionConflictGroups = new Map(
    configuration.sectionConflictGroups ?? [],
  );
  const haveSectionGroupConflict = (
    firstSectionCode: string,
    secondSectionCode: string,
  ) => {
    const getMergedSectionCode = (sectionCode: string) =>
      sectionCode.match(/^(.+)-SG\d{3,}$/i)?.[1] || sectionCode;
    if (
      getMergedSectionCode(firstSectionCode) !==
      getMergedSectionCode(secondSectionCode)
    ) {
      return false;
    }
    const secondProgramCodes = new Set(
      sectionConflictGroups.get(secondSectionCode) ?? [],
    );
    return (sectionConflictGroups.get(firstSectionCode) ?? []).some((code) =>
      secondProgramCodes.has(code),
    );
  };

  return {
    days: configuration.days,
    dayStartMinutes: configuration.dayStartMinutes,
    dayEndMinutes: configuration.dayEndMinutes,
    isTimeAllowed: (entry, day, startTime) => {
      const duration = getDuration(entry, requiredByKey);
      return allowedSlots.has(
        getSlotKey(
          getRepairWorkerComponentKey(entry),
          duration,
          day,
          startTime,
        ),
      );
    },
    isBreakTime: (day, startTime, endTime) => {
      const duration = (parseTime(endTime) ?? 0) - (parseTime(startTime) ?? 0);
      return breakBlockedSlots.has(getBreakSlotKey(duration, day, startTime));
    },
    getRooms: (entry) =>
      roomOptions.get(getRepairWorkerComponentKey(entry)) ?? [],
    hasAdditionalConflict: (first, second) => {
      const hasConfiguredConflict =
        (configuration.additionalConflictMode === "same-subject" &&
          first.subjectId === second.subjectId) ||
        (configuration.additionalConflictMode === "same-course-code" &&
          !!first.courseCode &&
          first.courseCode === second.courseCode);
      if (
        hasConfiguredConflict ||
        haveSectionGroupConflict(first.sectionCode, second.sectionCode)
      ) {
        return true;
      }
      return false;
    },
    hasAdditionalEntryConflict: configuration.hasFatigueConstraints
      ? hasFatigueRiskForEntry
      : undefined,
    getAdditionalConflictEntries: configuration.hasFatigueConstraints
      ? getFatigueRiskEntries
      : undefined,
    forceMoveSubjectIds: configuration.forceMoveSubjectIds
      ? new Set(configuration.forceMoveSubjectIds)
      : undefined,
    forceMoveOfferingKeys: configuration.forceMoveOfferingKeys
      ? new Set(configuration.forceMoveOfferingKeys)
      : undefined,
    getPlacementPriority: (entry) =>
      getRepairPlacementPriority(
        entry.teacherId
          ? teachers.get(entry.teacherId)?.employmentCategory
          : undefined,
      ),
    localSearchIterations: configuration.localSearchIterations,
    getPreferencePenalty: configuration.preferenceRules
      ? (entry) => {
          const teacher = entry.teacherId
            ? teachers.get(entry.teacherId)
            : undefined;
          if (!teacher) return 0;

          let penalty = 0;
          const isOjtLab =
            entry.componentType === "LABORATORY" &&
            ojtLabSubjectIds.has(entry.subjectId);
          const preferredRooms = teacher.preferredRooms ?? [];
          if (
            !isOjtLab &&
            preferredRooms.length > 0 &&
            !preferredRooms.some((preferredRoom) => {
              const normalizedPreference = preferredRoom.trim().toLowerCase();
              return [
                entry.roomId,
                (entry as T & { roomName?: string | null }).roomName,
              ].some(
                (room) => room?.trim().toLowerCase() === normalizedPreference,
              );
            })
          ) {
            penalty++;
          }

          if (
            (teacher.preferredTimes?.length ?? 0) > 0 &&
            !teacherPrefersTime(
              teacher.preferredTimes,
              entry.day,
              entry.startTime,
              entry.endTime,
            )
          ) {
            penalty++;
          }
          if (
            teacher.employmentCategory !== "full_time" &&
            timeToMinutes(entry.startTime) >= 19 * 60 + 30
          ) {
            penalty++;
          }
          return penalty;
        }
      : undefined,
  };
}
