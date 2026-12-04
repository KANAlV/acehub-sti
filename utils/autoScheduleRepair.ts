import type { GeneratedScheduleEntry } from "./autoScheduleValidation";

export interface RepairRoom {
  roomId: string | null;
  roomName: string;
}

export interface RepairScheduleOptions<T extends GeneratedScheduleEntry> {
  days: string[];
  dayStartMinutes: number;
  dayEndMinutes: number;
  isTimeAllowed: (
    entry: T,
    day: string,
    startTime: string,
    endTime: string,
  ) => boolean;
  isBreakTime: (day: string, startTime: string, endTime: string) => boolean;
  getRooms: (entry: T) => RepairRoom[];
  hasAdditionalConflict?: (first: T, second: T) => boolean;
  hasAdditionalEntryConflict?: (candidate: T, occupied: T[]) => boolean;
  getAdditionalConflictEntries?: (entries: T[]) => T[];
  forceMoveSubjectIds?: Set<string>;
  forceMoveOfferingKeys?: Set<string>;
  getPlacementPriority?: (entry: T) => number;
  getPreferencePenalty?: (entry: T) => number;
  localSearchIterations?: number;
}

const BREAK_PLACEMENT_PENALTY = 100_000;
const BREAK_STATE_PENALTY = 1_000;

export interface RepairScheduleResult<T> {
  entries: T[];
  complete: boolean;
  movedEntries: number;
  unplacedDiagnostics: UnplacedPlacementDiagnostic[];
}

export interface TeacherlessRepairRetryResult<T> {
  repair: RepairScheduleResult<T>;
  teacherlessOfferingKeys: string[];
}

export interface UnplacedPlacementDiagnostic {
  sectionCode: string;
  subjectId: string;
  courseCode?: string;
  componentType: "LECTURE" | "LABORATORY";
  meetingIndex: number;
  units?: number;
  compatibleRoomCount: number;
  potentialTimeSlotCount: number;
  breakBlockedTimeSlotCount: number;
  timeRuleBlockedTimeSlotCount: number;
  allowedTimeSlotCount: number;
  sectionConflictTimeSlotCount: number;
  teacherConflictTimeSlotCount: number;
  sameSubjectConflictTimeSlotCount: number;
  additionalConflictTimeSlotCount: number;
  roomConflictPlacementCount: number;
  additionalEntryConflictPlacementCount: number;
  availablePlacementCount: number;
}

export function getRoomOptionsForPreference<
  Room extends { room_id: string; room_name: string | null },
>(
  rooms: Room[],
  preferredRoomIds: ReadonlySet<string> | null | undefined,
  allowCapacityFallback = false,
): Room[] {
  if (!preferredRoomIds?.size || allowCapacityFallback) return rooms;
  return rooms.filter((room) => preferredRoomIds.has(room.room_id));
}

export function getRoomCapacityFallbackComponentKeys(
  diagnostics: readonly UnplacedPlacementDiagnostic[],
): Set<string> {
  return new Set(
    diagnostics
      .filter(
        (diagnostic) =>
          diagnostic.componentType === "LECTURE" &&
          diagnostic.compatibleRoomCount > 0 &&
          diagnostic.allowedTimeSlotCount > 0 &&
          diagnostic.roomConflictPlacementCount > 0 &&
          diagnostic.availablePlacementCount === 0 &&
          diagnostic.sectionConflictTimeSlotCount === 0 &&
          diagnostic.teacherConflictTimeSlotCount === 0 &&
          diagnostic.sameSubjectConflictTimeSlotCount === 0 &&
          diagnostic.additionalConflictTimeSlotCount === 0 &&
          diagnostic.additionalEntryConflictPlacementCount === 0,
      )
      .map(
        (diagnostic) =>
          `${diagnostic.sectionCode}|${diagnostic.subjectId}|${diagnostic.componentType}|${diagnostic.meetingIndex}`,
      ),
  );
}

export async function retryMissingEntriesWithoutTeachers<
  T extends GeneratedScheduleEntry,
>(
  repair: RepairScheduleResult<T>,
  requiredEntries: readonly T[],
  runRepair: (
    entries: T[],
    requiredEntries: T[],
  ) => Promise<RepairScheduleResult<T>>,
): Promise<TeacherlessRepairRetryResult<T>> {
  if (repair.complete || repair.unplacedDiagnostics.length === 0) {
    return { repair, teacherlessOfferingKeys: [] };
  }

  let bestRepair = repair;
  for (let retryPass = 0; retryPass < 3; retryPass++) {
    const constrainedRetry = await runRepair(
      bestRepair.entries.map((entry) => ({ ...entry })),
      requiredEntries.map((entry) => ({ ...entry })),
    );

    if (
      constrainedRetry.complete ||
      constrainedRetry.unplacedDiagnostics.length <
        bestRepair.unplacedDiagnostics.length
    ) {
      bestRepair = constrainedRetry;
    }

    if (bestRepair.complete || bestRepair.unplacedDiagnostics.length === 0) {
      return { repair: bestRepair, teacherlessOfferingKeys: [] };
    }
  }

  const missingOfferings = new Set(
    bestRepair.unplacedDiagnostics.map(
      ({ sectionCode, subjectId }) => `${sectionCode}|${subjectId}`,
    ),
  );
  const teacherlessOfferingKeys = [
    ...new Set(
      requiredEntries
        .filter(
          (entry) =>
            !!entry.teacherId &&
            missingOfferings.has(`${entry.sectionCode}|${entry.subjectId}`),
        )
        .map((entry) => `${entry.sectionCode}|${entry.subjectId}`),
    ),
  ].sort();

  if (teacherlessOfferingKeys.length === 0) {
    return { repair: bestRepair, teacherlessOfferingKeys };
  }

  const teacherlessOfferingSet = new Set(teacherlessOfferingKeys);
  const clearTeachersForMissingOfferings = (entries: readonly T[]): T[] =>
    entries.map((entry) =>
      teacherlessOfferingSet.has(`${entry.sectionCode}|${entry.subjectId}`)
        ? { ...entry, teacherId: null, teacherName: null }
        : { ...entry },
    );
  const finalTeacherlessRetry = await runRepair(
    clearTeachersForMissingOfferings(bestRepair.entries),
    clearTeachersForMissingOfferings(requiredEntries),
  );

  if (
    finalTeacherlessRetry.complete ||
    finalTeacherlessRetry.unplacedDiagnostics.length <
      bestRepair.unplacedDiagnostics.length
  ) {
    return { repair: finalTeacherlessRetry, teacherlessOfferingKeys };
  }

  return { repair: bestRepair, teacherlessOfferingKeys: [] };
}

interface TimedEntry<T> {
  entry: T;
  start: number;
  end: number;
}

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

function componentKey(entry: GeneratedScheduleEntry): string {
  return `${entry.sectionCode}|${entry.subjectId}|${entry.componentType}|${entry.meetingIndex ?? 0}`;
}

export function hasSameSubjectConflict(
  first: GeneratedScheduleEntry,
  second: GeneratedScheduleEntry,
): boolean {
  return first.subjectId === second.subjectId;
}

export interface ConflictChainOptions<T> {
  getPotentialPlacements: (entry: T) => T[];
  getBlockingEntries: (candidate: T, occupied: T[]) => T[];
  getAvailablePlacements: (entry: T, occupied: T[]) => T[];
  isPlacementAllowed: (entry: T, occupied: T[]) => boolean;
  getEntryKey: (entry: T) => string;
  tryPlaceWithEjectionChain?: (
    entry: T,
    occupied: T[],
    protectedEntryKeys: Set<string>,
  ) => T[] | null;
}

export function tryPlaceWithConflictChain<T>(
  entry: T,
  occupied: T[],
  options: ConflictChainOptions<T>,
): T[] | null {
  const searchBudget = { remaining: 32 };
  const maxBlockers = 4;
  const maxCandidatePlacements = 16;
  const maxBlockerPlacements = 4;

  function reinsertBlockers(
    blockers: T[],
    blockerIndex: number,
    placedEntries: T[],
    protectedEntryKeys: Set<string>,
  ): T[] | null {
    if (blockerIndex >= blockers.length) return placedEntries;

    const blocker = blockers[blockerIndex];
    const placements = options
      .getAvailablePlacements(blocker, placedEntries)
      .slice(0, maxBlockerPlacements);
    for (const placement of placements) {
      if (searchBudget.remaining <= 0) return null;
      searchBudget.remaining--;
      if (!options.isPlacementAllowed(placement, placedEntries)) continue;

      const result = reinsertBlockers(
        blockers,
        blockerIndex + 1,
        [...placedEntries, placement],
        protectedEntryKeys,
      );
      if (result) return result;
    }

    if (options.tryPlaceWithEjectionChain && searchBudget.remaining > 0) {
      searchBudget.remaining--;
      const ejectedPlacements = options.tryPlaceWithEjectionChain(
        blocker,
        placedEntries,
        protectedEntryKeys,
      );
      if (ejectedPlacements) {
        const ejectedKeys = new Set(ejectedPlacements.map(options.getEntryKey));
        const replacementEntries = placedEntries.filter(
          (other) => !ejectedKeys.has(options.getEntryKey(other)),
        );
        let validReplacement = true;
        for (const placement of ejectedPlacements) {
          if (!options.isPlacementAllowed(placement, replacementEntries)) {
            validReplacement = false;
            break;
          }
          replacementEntries.push(placement);
        }
        if (validReplacement) {
          const result = reinsertBlockers(
            blockers,
            blockerIndex + 1,
            replacementEntries,
            protectedEntryKeys,
          );
          if (result) return result;
        }
      }
    }

    return null;
  }

  for (const candidate of options
    .getPotentialPlacements(entry)
    .slice(0, maxCandidatePlacements)) {
    if (searchBudget.remaining <= 0) return null;
    searchBudget.remaining--;

    const blockersByKey = new Map(
      options
        .getBlockingEntries(candidate, occupied)
        .map((blocker) => [options.getEntryKey(blocker), blocker]),
    );
    const blockers = [...blockersByKey.values()];
    if (blockers.length < 2 || blockers.length > maxBlockers) continue;

    const blockerKeys = new Set(blockersByKey.keys());
    const remainingEntries = occupied.filter(
      (other) => !blockerKeys.has(options.getEntryKey(other)),
    );
    if (!options.isPlacementAllowed(candidate, remainingEntries)) continue;

    const protectedEntryKeys = new Set([
      options.getEntryKey(entry),
      ...blockerKeys,
    ]);
    const repaired = reinsertBlockers(
      blockers,
      0,
      [...remainingEntries, candidate],
      protectedEntryKeys,
    );
    if (repaired) return repaired;
  }

  return null;
}

export function getFatigueRiskEntries<T extends GeneratedScheduleEntry>(
  entries: T[],
): T[] {
  const entriesByTeacherAndDay = new Map<string, T[]>();
  for (const entry of entries) {
    if (!entry.teacherId) continue;
    const key = `${entry.teacherId}|${entry.day.trim().toLowerCase()}`;
    const teacherDayEntries = entriesByTeacherAndDay.get(key) || [];
    teacherDayEntries.push(entry);
    entriesByTeacherAndDay.set(key, teacherDayEntries);
  }

  const fatigueRiskEntries = new Set<T>();
  for (const teacherDayEntries of entriesByTeacherAndDay.values()) {
    const orderedEntries = teacherDayEntries
      .map((entry) => ({
        entry,
        start: parseTime(entry.startTime),
        end: parseTime(entry.endTime),
      }))
      .filter(
        (timedEntry) =>
          timedEntry.start !== null &&
          timedEntry.end !== null &&
          timedEntry.end > timedEntry.start,
      )
      .sort((first, second) => first.start! - second.start!);

    let consecutiveEntries: T[] = [];
    let consecutiveMinutes = 0;
    let previousEnd: number | null = null;
    for (const timedEntry of orderedEntries) {
      const start = timedEntry.start!;
      const end = timedEntry.end!;
      if (previousEnd === null || start - previousEnd >= 30) {
        consecutiveEntries = [];
        consecutiveMinutes = 0;
      }

      consecutiveEntries.push(timedEntry.entry);
      consecutiveMinutes += end - start;
      if (consecutiveMinutes > 240) {
        consecutiveEntries.forEach((entry) => fatigueRiskEntries.add(entry));
      }
      previousEnd = end;
    }
  }

  return [...fatigueRiskEntries];
}

export function hasFatigueRiskForEntry<T extends GeneratedScheduleEntry>(
  entry: T,
  otherEntries: T[],
): boolean {
  if (!entry.teacherId) return false;
  const day = entry.day.trim().toLowerCase();
  const sameTeacherAndDay = otherEntries.filter(
    (otherEntry) =>
      otherEntry !== entry &&
      otherEntry.teacherId === entry.teacherId &&
      otherEntry.day.trim().toLowerCase() === day,
  );
  return getFatigueRiskEntries([...sameTeacherAndDay, entry]).includes(entry);
}

function intervalsOverlap(
  first: TimedEntry<GeneratedScheduleEntry>,
  second: TimedEntry<GeneratedScheduleEntry>,
): boolean {
  return first.start < second.end && second.start < first.end;
}

function entriesConflict<T extends GeneratedScheduleEntry>(
  first: TimedEntry<T>,
  second: TimedEntry<T>,
  hasAdditionalConflict?: (first: T, second: T) => boolean,
): boolean {
  if (
    first.entry.day.trim().toLowerCase() !==
      second.entry.day.trim().toLowerCase() ||
    !intervalsOverlap(first, second)
  ) {
    return false;
  }

  return (
    first.entry.sectionCode === second.entry.sectionCode ||
    (!!first.entry.teacherId &&
      first.entry.teacherId === second.entry.teacherId) ||
    (!!first.entry.roomId && first.entry.roomId === second.entry.roomId) ||
    !!hasAdditionalConflict?.(first.entry, second.entry)
  );
}

function hasScheduleConflicts<T extends GeneratedScheduleEntry>(
  entries: T[],
  hasAdditionalConflict?: (first: T, second: T) => boolean,
  getAdditionalConflictEntries?: (entries: T[]) => T[],
): boolean {
  const timedEntries: TimedEntry<T>[] = [];
  for (const entry of entries) {
    const start = parseTime(entry.startTime);
    const end = parseTime(entry.endTime);
    if (start === null || end === null || end <= start || !entry.day.trim()) {
      return true;
    }
    timedEntries.push({ entry, start, end });
  }

  for (let firstIndex = 0; firstIndex < timedEntries.length; firstIndex++) {
    for (
      let secondIndex = firstIndex + 1;
      secondIndex < timedEntries.length;
      secondIndex++
    ) {
      if (
        entriesConflict(
          timedEntries[firstIndex],
          timedEntries[secondIndex],
          hasAdditionalConflict,
        )
      ) {
        return true;
      }
    }
  }

  return (getAdditionalConflictEntries?.(entries).length ?? 0) > 0;
}

export function trySwapSectionScheduleDays<T extends GeneratedScheduleEntry>(
  entries: T[],
  days: string[],
  isTimeAllowed: (
    entry: T,
    day: string,
    startTime: string,
    endTime: string,
  ) => boolean,
  isValidSchedule: (entries: T[]) => boolean,
  hasAdditionalConflict?: (first: T, second: T) => boolean,
): T[] | null {
  const daysToSwapBySection = new Map<string, Set<string>>();
  const markDayForSwap = (sectionCode: string, day: string) => {
    const sectionDays =
      daysToSwapBySection.get(sectionCode) || new Set<string>();
    sectionDays.add(day);
    daysToSwapBySection.set(sectionCode, sectionDays);
  };

  const timedEntries = entries.flatMap((entry) => {
    const start = parseTime(entry.startTime);
    const end = parseTime(entry.endTime);
    return start === null || end === null || end <= start
      ? []
      : [{ entry, start, end }];
  });
  for (let firstIndex = 0; firstIndex < timedEntries.length; firstIndex++) {
    for (
      let secondIndex = firstIndex + 1;
      secondIndex < timedEntries.length;
      secondIndex++
    ) {
      const first = timedEntries[firstIndex];
      const second = timedEntries[secondIndex];
      if (entriesConflict(first, second, hasAdditionalConflict)) {
        markDayForSwap(first.entry.sectionCode, first.entry.day);
        markDayForSwap(second.entry.sectionCode, second.entry.day);
      }
    }
  }

  entries.forEach((entry) => {
    if (!isTimeAllowed(entry, entry.day, entry.startTime, entry.endTime)) {
      markDayForSwap(entry.sectionCode, entry.day);
    }
  });

  for (const [sectionCode, daysToSwap] of daysToSwapBySection) {
    const sectionDays = days.filter((day) =>
      entries.some(
        (entry) => entry.sectionCode === sectionCode && entry.day === day,
      ),
    );

    for (
      let firstDayIndex = 0;
      firstDayIndex < sectionDays.length;
      firstDayIndex++
    ) {
      for (
        let secondDayIndex = firstDayIndex + 1;
        secondDayIndex < sectionDays.length;
        secondDayIndex++
      ) {
        const firstDay = sectionDays[firstDayIndex];
        const secondDay = sectionDays[secondDayIndex];
        if (!daysToSwap.has(firstDay) && !daysToSwap.has(secondDay)) continue;
        const sectionEntries = entries.filter(
          (entry) =>
            entry.sectionCode === sectionCode &&
            (entry.day === firstDay || entry.day === secondDay),
        );
        const candidate = entries.map((entry) => {
          if (
            entry.sectionCode !== sectionCode ||
            (entry.day !== firstDay && entry.day !== secondDay)
          ) {
            return entry;
          }

          return {
            ...entry,
            day: entry.day === firstDay ? secondDay : firstDay,
          } as T;
        });
        const timeRulesSatisfied = sectionEntries.every((entry) => {
          const swappedDay = entry.day === firstDay ? secondDay : firstDay;
          return isTimeAllowed(
            entry,
            swappedDay,
            entry.startTime,
            entry.endTime,
          );
        });

        if (
          !timeRulesSatisfied ||
          hasScheduleConflicts(candidate, hasAdditionalConflict) ||
          !isValidSchedule(candidate)
        ) {
          continue;
        }

        return candidate;
      }
    }
  }

  return null;
}

export function repairGeneratedSchedule<T extends GeneratedScheduleEntry>(
  entries: T[],
  requiredEntries: T[],
  options: RepairScheduleOptions<T>,
): RepairScheduleResult<T> {
  const roomOptionsByComponentKey = new Map<string, RepairRoom[]>();
  const getRoomsForEntry = (entry: T): RepairRoom[] => {
    const key = componentKey(entry);
    let roomOptions = roomOptionsByComponentKey.get(key);
    if (!roomOptions) {
      roomOptions = options.getRooms(entry);
      roomOptionsByComponentKey.set(key, roomOptions);
    }
    return roomOptions;
  };
  const requiredByKey = new Map(
    requiredEntries.map((entry) => [componentKey(entry), entry]),
  );
  const entriesByKey = new Set(entries.map(componentKey));
  const missingEntries = requiredEntries.filter(
    (entry) => !entriesByKey.has(componentKey(entry)),
  );
  const requiredPrototypes = new Map(requiredByKey);
  const targets = new Set<number>();

  entries.forEach((entry, index) => {
    const start = parseTime(entry.startTime);
    const end = parseTime(entry.endTime);
    if (start === null || end === null || end <= start || !entry.day.trim()) {
      targets.add(index);
    }
    if (options.forceMoveSubjectIds?.has(entry.subjectId)) targets.add(index);
    if (
      options.forceMoveOfferingKeys?.has(
        `${entry.sectionCode}|${entry.subjectId}`,
      )
    ) {
      targets.add(index);
    }
  });
  options.getAdditionalConflictEntries?.(entries).forEach((entry) => {
    const index = entries.indexOf(entry);
    if (index >= 0) targets.add(index);
  });

  const timedEntries = entries.flatMap((entry, index) => {
    const start = parseTime(entry.startTime);
    const end = parseTime(entry.endTime);
    return start === null || end === null || end <= start
      ? []
      : [{ entry, start, end, index }];
  });

  for (let firstIndex = 0; firstIndex < timedEntries.length; firstIndex++) {
    for (
      let secondIndex = firstIndex + 1;
      secondIndex < timedEntries.length;
      secondIndex++
    ) {
      const first = timedEntries[firstIndex];
      const second = timedEntries[secondIndex];
      if (entriesConflict(first, second, options.hasAdditionalConflict)) {
        targets.add(second.index);
      }
    }
  }

  const durationFor = (entry: T): number => {
    const start = parseTime(entry.startTime);
    const end = parseTime(entry.endTime);
    if (start !== null && end !== null && end > start) return end - start;

    const prototype = requiredPrototypes.get(componentKey(entry));
    const prototypeStart = prototype ? parseTime(prototype.startTime) : null;
    const prototypeEnd = prototype ? parseTime(prototype.endTime) : null;
    return prototypeStart !== null &&
      prototypeEnd !== null &&
      prototypeEnd > prototypeStart
      ? prototypeEnd - prototypeStart
      : 30;
  };
  const placementPriorityFor = (entry: T): number => {
    const priority = options.getPlacementPriority?.(entry) ?? 0;
    return Number.isFinite(priority) ? priority : 0;
  };
  const comparePlacementPriority = (first: T, second: T): number =>
    placementPriorityFor(first) - placementPriorityFor(second);
  const prioritizeEntries = (candidateEntries: T[]): T[] =>
    [...candidateEntries].sort(comparePlacementPriority);

  function getPlacements(entry: T, occupied: T[]): T[] {
    const duration = durationFor(entry);
    const originalStart = parseTime(entry.startTime) ?? options.dayStartMinutes;
    const originalDay = options.days.includes(entry.day)
      ? entry.day
      : options.days[0];
    const roomOptions = getRoomsForEntry(entry);
    if (roomOptions.length === 0) return [];

    const occupiedByDay = new Map<string, TimedEntry<T>[]>();
    for (const other of occupied) {
      const start = parseTime(other.startTime);
      const end = parseTime(other.endTime);
      if (start === null || end === null) continue;

      const dayKey = other.day.trim().toLowerCase();
      const dayEntries = occupiedByDay.get(dayKey) ?? [];
      dayEntries.push({ entry: other, start, end });
      occupiedByDay.set(dayKey, dayEntries);
    }

    const candidates: Array<{ entry: T; score: number }> = [];

    options.days.forEach((day, dayIndex) => {
      const dayEntries = occupiedByDay.get(day.trim().toLowerCase()) ?? [];
      for (
        let start = options.dayStartMinutes;
        start + duration <= options.dayEndMinutes;
        start += 30
      ) {
        const end = start + duration;
        const startTime = formatTime(start);
        const endTime = formatTime(end);
        if (!options.isTimeAllowed(entry, day, startTime, endTime)) continue;
        const breakPenalty = options.isBreakTime(day, startTime, endTime)
          ? BREAK_PLACEMENT_PENALTY
          : 0;

        const overlappingEntries = dayEntries.filter(
          (other) => start < other.end && other.start < end,
        );
        const resourceConflict = overlappingEntries.some(
          ({ entry: other }) =>
            entry.sectionCode === other.sectionCode ||
            (!!entry.teacherId && entry.teacherId === other.teacherId) ||
            !!options.hasAdditionalConflict?.(entry, other),
        );
        if (resourceConflict) continue;

        for (const room of roomOptions) {
          if (
            !!room.roomId &&
            overlappingEntries.some(
              (other) => other.entry.roomId === room.roomId,
            )
          ) {
            continue;
          }

          const candidate = {
            ...entry,
            day,
            startTime,
            endTime,
            roomId: room.roomId,
            roomName: room.roomName,
          } as T;
          if (options.hasAdditionalEntryConflict?.(candidate, occupied)) {
            continue;
          }

          const sameDayPenalty = day === originalDay ? 0 : 1440 + dayIndex * 5;
          const roomPenalty = room.roomId === entry.roomId ? 0 : 5;
          const preferencePenalty = options.getPreferencePenalty?.(candidate);
          candidates.push({
            entry: candidate,
            score:
              breakPenalty +
              (Number.isFinite(preferencePenalty)
                ? Math.max(0, preferencePenalty || 0) * 2000
                : 0) +
              sameDayPenalty +
              Math.abs(start - originalStart) +
              roomPenalty,
          });
        }
      }
    });

    candidates.sort((first, second) => first.score - second.score);
    return candidates.map(({ entry: candidate }) => candidate);
  }

  function getPlacementDiagnostics(
    entry: T,
    occupied: T[],
  ): UnplacedPlacementDiagnostic {
    const duration = durationFor(entry);
    const roomOptions = getRoomsForEntry(entry);
    const diagnostics: UnplacedPlacementDiagnostic = {
      sectionCode: entry.sectionCode,
      subjectId: entry.subjectId,
      courseCode: entry.courseCode,
      componentType: entry.componentType,
      meetingIndex: entry.meetingIndex ?? 0,
      units: (entry as T & { units?: number }).units,
      compatibleRoomCount: roomOptions.length,
      potentialTimeSlotCount: 0,
      breakBlockedTimeSlotCount: 0,
      timeRuleBlockedTimeSlotCount: 0,
      allowedTimeSlotCount: 0,
      sectionConflictTimeSlotCount: 0,
      teacherConflictTimeSlotCount: 0,
      sameSubjectConflictTimeSlotCount: 0,
      additionalConflictTimeSlotCount: 0,
      roomConflictPlacementCount: 0,
      additionalEntryConflictPlacementCount: 0,
      availablePlacementCount: 0,
    };

    const timedOccupied = occupied.flatMap((other) => {
      const start = parseTime(other.startTime);
      const end = parseTime(other.endTime);
      return start === null || end === null
        ? []
        : [{ entry: other, start, end }];
    });

    for (const day of options.days) {
      const dayEntries = timedOccupied.filter(
        ({ entry: other }) =>
          other.day.trim().toLowerCase() === day.trim().toLowerCase(),
      );
      for (
        let start = options.dayStartMinutes;
        start + duration <= options.dayEndMinutes;
        start += 30
      ) {
        diagnostics.potentialTimeSlotCount++;
        const end = start + duration;
        const startTime = formatTime(start);
        const endTime = formatTime(end);
        const breakBlocked = options.isBreakTime(day, startTime, endTime);
        const timeRuleBlocked = !options.isTimeAllowed(
          entry,
          day,
          startTime,
          endTime,
        );
        if (breakBlocked) diagnostics.breakBlockedTimeSlotCount++;
        if (timeRuleBlocked) diagnostics.timeRuleBlockedTimeSlotCount++;
        if (timeRuleBlocked) continue;

        diagnostics.allowedTimeSlotCount++;
        const overlappingEntries = dayEntries.filter(
          (other) => start < other.end && other.start < end,
        );
        const sectionConflict = overlappingEntries.some(
          ({ entry: other }) => entry.sectionCode === other.sectionCode,
        );
        const teacherConflict =
          !!entry.teacherId &&
          overlappingEntries.some(
            ({ entry: other }) => entry.teacherId === other.teacherId,
          );
        const sameSubjectConflict = overlappingEntries.some(
          ({ entry: other }) =>
            entry.subjectId === other.subjectId &&
            !!options.hasAdditionalConflict?.(entry, other),
        );
        const additionalConflict = overlappingEntries.some(
          ({ entry: other }) =>
            entry.subjectId !== other.subjectId &&
            !!options.hasAdditionalConflict?.(entry, other),
        );
        if (sectionConflict) diagnostics.sectionConflictTimeSlotCount++;
        if (teacherConflict) diagnostics.teacherConflictTimeSlotCount++;
        if (sameSubjectConflict) {
          diagnostics.sameSubjectConflictTimeSlotCount++;
        }
        if (additionalConflict) {
          diagnostics.additionalConflictTimeSlotCount++;
        }
        if (
          sectionConflict ||
          teacherConflict ||
          sameSubjectConflict ||
          additionalConflict
        ) {
          continue;
        }

        for (const room of roomOptions) {
          if (
            !!room.roomId &&
            overlappingEntries.some(
              (other) => other.entry.roomId === room.roomId,
            )
          ) {
            diagnostics.roomConflictPlacementCount++;
            continue;
          }

          const candidate = {
            ...entry,
            day,
            startTime,
            endTime,
            roomId: room.roomId,
            roomName: room.roomName,
          } as T;
          if (options.hasAdditionalEntryConflict?.(candidate, occupied)) {
            diagnostics.additionalEntryConflictPlacementCount++;
            continue;
          }
          diagnostics.availablePlacementCount++;
        }
      }
    }

    return diagnostics;
  }

  function placeEntry(entry: T, occupied: T[]): T | null {
    return getPlacements(entry, occupied)[0] || null;
  }

  function isPlacementAllowed(entry: T, occupied: T[]): boolean {
    const start = parseTime(entry.startTime);
    const end = parseTime(entry.endTime);
    const roomStillExists = getRoomsForEntry(entry).some(
      (room) => room.roomId === entry.roomId,
    );
    if (
      start === null ||
      end === null ||
      !options.days.includes(entry.day) ||
      start < options.dayStartMinutes ||
      end <= start ||
      end > options.dayEndMinutes ||
      !roomStillExists ||
      !options.isTimeAllowed(
        entry,
        entry.day,
        entry.startTime,
        entry.endTime,
      ) ||
      options.hasAdditionalEntryConflict?.(entry, occupied)
    ) {
      return false;
    }

    return !occupied.some((other) => {
      const otherStart = parseTime(other.startTime);
      const otherEnd = parseTime(other.endTime);
      return (
        otherStart !== null &&
        otherEnd !== null &&
        entriesConflict(
          { entry, start, end },
          { entry: other, start: otherStart, end: otherEnd },
          options.hasAdditionalConflict,
        )
      );
    });
  }

  function isValidState(candidate: T[]): boolean {
    const placed: T[] = [];
    for (const entry of candidate) {
      if (!isPlacementAllowed(entry, placed)) return false;
      placed.push(entry);
    }
    return !hasScheduleConflicts(
      candidate,
      options.hasAdditionalConflict,
      options.getAdditionalConflictEntries,
    );
  }

  function deduplicateComponents(candidate: T[]): T[] {
    const seen = new Set<string>();
    return candidate.filter((entry) => {
      const key = componentKey(entry);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function runAttempt(
    orderedEntries: T[],
    preserveOriginals: boolean,
  ): T[] | null {
    const placed: T[] = [];
    const placedKeys = new Set<string>();
    for (const entry of orderedEntries) {
      const key = componentKey(entry);
      if (placedKeys.has(key)) continue;

      if (preserveOriginals && !targets.has(entries.indexOf(entry))) {
        if (isPlacementAllowed(entry, placed)) {
          placed.push({ ...entry });
          placedKeys.add(key);
          continue;
        }
      }

      const placement = placeEntry(entry, placed);
      if (!placement) return null;
      placed.push(placement);
      placedKeys.add(key);
    }

    return placed;
  }

  function runPartialAttempt(
    orderedEntries: T[],
    preserveOriginals: boolean,
  ): T[] {
    const placed: T[] = [];
    const placedKeys = new Set<string>();
    for (const entry of orderedEntries) {
      const key = componentKey(entry);
      if (placedKeys.has(key)) continue;

      const originalIndex = entries.indexOf(entry);
      if (
        preserveOriginals &&
        originalIndex >= 0 &&
        !targets.has(originalIndex) &&
        isPlacementAllowed(entry, placed)
      ) {
        placed.push({ ...entry });
        placedKeys.add(key);
        continue;
      }

      const placement = placeEntry(entry, placed);
      if (!placement) continue;
      placed.push(placement);
      placedKeys.add(key);
    }
    return placed;
  }

  const getMissingEntries = (candidate: T[]) => {
    const scheduledKeys = new Set(candidate.map(componentKey));
    return requiredEntries.filter(
      (entry) => !scheduledKeys.has(componentKey(entry)),
    );
  };
  const getStateScore = (candidate: T[]) => {
    const preferencePenalty = candidate.reduce((total, entry) => {
      const penalty = options.getPreferencePenalty?.(entry) ?? 0;
      return total + (Number.isFinite(penalty) ? Math.max(0, penalty) : 0);
    }, 0);
    const breakPenalty = candidate.reduce(
      (total, entry) =>
        total +
        Number(options.isBreakTime(entry.day, entry.startTime, entry.endTime)) *
          BREAK_STATE_PENALTY,
      0,
    );
    return (
      getMissingEntries(candidate).length * 1_000_000 +
      breakPenalty +
      preferencePenalty * 100 +
      countMovedEntries(entries, candidate) * 0.1
    );
  };

  const stableEntries = entries.filter((_, index) => !targets.has(index));
  const movedEntries = prioritizeEntries(
    entries.filter((_, index) => targets.has(index)),
  );
  const fallbackEntries = [...entries, ...missingEntries];
  const maximumPlacementPriority = Math.max(
    0,
    ...requiredEntries.map(placementPriorityFor),
  );
  const placementCountsByKey = new Map(
    fallbackEntries.map((entry) => [
      componentKey(entry),
      getPlacements(entry, []).length,
    ]),
  );
  const prioritizeConstrainedEntries = (candidateEntries: T[]): T[] =>
    [...candidateEntries].sort((first, second) => {
      const placementCountDifference =
        (placementCountsByKey.get(componentKey(first)) ?? 0) -
        (placementCountsByKey.get(componentKey(second)) ?? 0);
      return (
        placementCountDifference || comparePlacementPriority(first, second)
      );
    });
  const getMissingPriorityPenalty = (candidate: T[]): number =>
    getMissingEntries(candidate).reduce(
      (penalty, entry) =>
        penalty + maximumPlacementPriority - placementPriorityFor(entry),
      0,
    );
  const orderings = [
    prioritizeConstrainedEntries(fallbackEntries),
    prioritizeConstrainedEntries(
      [...fallbackEntries].sort(
        (first, second) => durationFor(second) - durationFor(first),
      ),
    ),
    prioritizeConstrainedEntries([...fallbackEntries].reverse()),
  ];
  let bestState: T[] = [];
  let bestMissingCount = Number.POSITIVE_INFINITY;
  let bestMissingPriorityPenalty = Number.POSITIVE_INFINITY;
  let bestScore = Number.POSITIVE_INFINITY;
  const considerState = (candidate: T[]) => {
    const normalized = deduplicateComponents(candidate);
    if (!isValidState(normalized)) return;
    const missingCount = getMissingEntries(normalized).length;
    const missingPriorityPenalty = getMissingPriorityPenalty(normalized);
    const score = getStateScore(normalized);
    if (
      missingCount < bestMissingCount ||
      (missingCount === bestMissingCount &&
        (missingPriorityPenalty < bestMissingPriorityPenalty ||
          (missingPriorityPenalty === bestMissingPriorityPenalty &&
            score < bestScore)))
    ) {
      bestState = normalized.map((entry) => ({ ...entry }));
      bestMissingCount = missingCount;
      bestMissingPriorityPenalty = missingPriorityPenalty;
      bestScore = score;
    }
  };

  const targetedOrdering = [
    ...stableEntries,
    ...movedEntries,
    ...prioritizeEntries(missingEntries),
  ];
  const targetedAttempt = runAttempt(targetedOrdering, true);
  if (targetedAttempt) considerState(targetedAttempt);
  considerState(runPartialAttempt(targetedOrdering, true));

  for (const ordering of orderings) {
    const attempt = runAttempt(ordering, false);
    if (attempt) considerState(attempt);
    considerState(runPartialAttempt(ordering, false));
  }

  let randomSeed = [...entries, ...requiredEntries].reduce(
    (seed, entry) =>
      seed ^
      entry.subjectId
        .split("")
        .reduce(
          (value, character) =>
            Math.imul(value ^ character.charCodeAt(0), 16777619),
          2166136261,
        ),
    2166136261,
  );
  const random = () => {
    randomSeed = (Math.imul(randomSeed, 1664525) + 1013904223) >>> 0;
    return randomSeed / 0x1_0000_0000;
  };
  const shuffle = <V>(values: V[]): V[] => {
    const shuffled = [...values];
    for (let index = shuffled.length - 1; index > 0; index--) {
      const swapIndex = Math.floor(random() * (index + 1));
      [shuffled[index], shuffled[swapIndex]] = [
        shuffled[swapIndex],
        shuffled[index],
      ];
    }
    return shuffled;
  };
  const samePlacement = (first: T, second: T) =>
    first.day === second.day &&
    first.startTime === second.startTime &&
    first.roomId === second.roomId;
  const getDifferentPlacement = (entry: T, occupied: T[]): T | null => {
    const candidates = getPlacements(entry, occupied).filter(
      (candidate) => !samePlacement(candidate, entry),
    );
    if (candidates.length === 0) return null;
    return candidates[Math.floor(random() * candidates.length)];
  };

  function getConflictChainCandidates(entry: T): T[] {
    const duration = durationFor(entry);
    const originalStart = parseTime(entry.startTime) ?? options.dayStartMinutes;
    const originalDay = options.days.includes(entry.day)
      ? entry.day
      : options.days[0];
    const roomOptions = getRoomsForEntry(entry);
    if (roomOptions.length === 0) return [];

    const candidatesByDay = options.days.map((day, dayIndex) => {
      const slots: Array<{ entries: T[]; score: number }> = [];
      for (
        let start = options.dayStartMinutes;
        start + duration <= options.dayEndMinutes;
        start += 30
      ) {
        const end = start + duration;
        const startTime = formatTime(start);
        const endTime = formatTime(end);
        if (!options.isTimeAllowed(entry, day, startTime, endTime)) continue;
        const breakPenalty = options.isBreakTime(day, startTime, endTime)
          ? BREAK_PLACEMENT_PENALTY
          : 0;

        const placements = roomOptions
          .map((room) => {
            const candidate = {
              ...entry,
              day,
              startTime,
              endTime,
              roomId: room.roomId,
              roomName: room.roomName,
            } as T;
            if (options.hasAdditionalEntryConflict?.(candidate, [])) {
              return null;
            }

            const preferencePenalty = options.getPreferencePenalty?.(candidate);
            return {
              entry: candidate,
              score:
                breakPenalty +
                (Number.isFinite(preferencePenalty)
                  ? Math.max(0, preferencePenalty || 0) * 2000
                  : 0) +
                (day === originalDay ? 0 : 1440 + dayIndex * 5) +
                Math.abs(start - originalStart) +
                (room.roomId === entry.roomId ? 0 : 5),
            };
          })
          .filter(
            (placement): placement is { entry: T; score: number } =>
              placement !== null,
          )
          .sort((first, second) => first.score - second.score)
          .slice(0, 2);

        if (placements.length > 0) {
          slots.push({
            entries: placements.map(({ entry: placement }) => placement),
            score: placements[0].score,
          });
        }
      }

      return slots
        .sort((first, second) => first.score - second.score)
        .slice(0, 3);
    });

    const selected: T[] = [];
    for (let slotIndex = 0; selected.length < 16; slotIndex++) {
      let foundSlot = false;
      for (const daySlots of candidatesByDay) {
        const slot = daySlots[slotIndex];
        if (!slot) continue;
        foundSlot = true;
        selected.push(...slot.entries);
        if (selected.length >= 16) break;
      }
      if (!foundSlot) break;
    }

    return selected.slice(0, 16);
  }

  function getConflictBlockers(candidate: T, occupied: T[]): T[] {
    const start = parseTime(candidate.startTime);
    const end = parseTime(candidate.endTime);
    if (start === null || end === null) return [];

    return occupied.filter((other) => {
      const otherStart = parseTime(other.startTime);
      const otherEnd = parseTime(other.endTime);
      return (
        otherStart !== null &&
        otherEnd !== null &&
        entriesConflict(
          { entry: candidate, start, end },
          { entry: other, start: otherStart, end: otherEnd },
          options.hasAdditionalConflict,
        )
      );
    });
  }

  function getPlacementsWithBlockers(
    entry: T,
    occupied: T[],
  ): Array<{ placement: T; blockers: T[]; score: number }> {
    const duration = durationFor(entry);
    const originalStart = parseTime(entry.startTime) ?? options.dayStartMinutes;
    const originalDay = options.days.includes(entry.day)
      ? entry.day
      : options.days[0];
    const roomOptions = getRoomsForEntry(entry);
    const candidates: Array<{ placement: T; blockers: T[]; score: number }> =
      [];

    if (roomOptions.length === 0) return candidates;

    options.days.forEach((day, dayIndex) => {
      for (
        let start = options.dayStartMinutes;
        start + duration <= options.dayEndMinutes;
        start += 30
      ) {
        const end = start + duration;
        const startTime = formatTime(start);
        const endTime = formatTime(end);
        if (!options.isTimeAllowed(entry, day, startTime, endTime)) continue;
        const breakPenalty = options.isBreakTime(day, startTime, endTime)
          ? BREAK_PLACEMENT_PENALTY
          : 0;

        for (const room of roomOptions) {
          const placement = {
            ...entry,
            day,
            startTime,
            endTime,
            roomId: room.roomId,
            roomName: room.roomName,
          } as T;
          const blockersByKey = new Map(
            getConflictBlockers(placement, occupied).map((blocker) => [
              componentKey(blocker),
              blocker,
            ]),
          );
          const blockers = [...blockersByKey.values()];
          const blockerKeys = new Set(blockersByKey.keys());
          const remaining = occupied.filter(
            (other) => !blockerKeys.has(componentKey(other)),
          );
          if (!isPlacementAllowed(placement, remaining)) continue;

          const preferencePenalty = options.getPreferencePenalty?.(placement);
          candidates.push({
            placement,
            blockers,
            score:
              breakPenalty +
              blockers.length * 100_000 +
              (Number.isFinite(preferencePenalty)
                ? Math.max(0, preferencePenalty || 0) * 2000
                : 0) +
              (day === originalDay ? 0 : 1440 + dayIndex * 5) +
              Math.abs(start - originalStart) +
              (room.roomId === entry.roomId ? 0 : 5),
          });
        }
      }
    });

    candidates.sort((first, second) => first.score - second.score);
    return candidates;
  }

  function proposeRelocation(candidate: T[]): T[] | null {
    const missing = getMissingEntries(candidate);
    const shouldInsert = missing.length > 0 && random() < 0.65;
    const selected = shouldInsert
      ? missing[Math.floor(random() * missing.length)]
      : candidate[Math.floor(random() * candidate.length)];
    if (!selected) return null;

    const occupied = candidate.filter(
      (entry) => componentKey(entry) !== componentKey(selected),
    );
    const placement = getDifferentPlacement(selected, occupied);
    return placement ? [...occupied, placement] : null;
  }

  function proposeSwap(candidate: T[]): T[] | null {
    if (candidate.length < 2) return null;
    const firstIndex = Math.floor(random() * candidate.length);
    let secondIndex = Math.floor(random() * (candidate.length - 1));
    if (secondIndex >= firstIndex) secondIndex++;
    const first = candidate[firstIndex];
    const second = candidate[secondIndex];
    const firstStart = parseTime(first.startTime);
    const secondStart = parseTime(second.startTime);
    if (firstStart === null || secondStart === null) return null;

    const rest = candidate.filter(
      (_, index) => index !== firstIndex && index !== secondIndex,
    );
    const firstDuration = durationFor(first);
    const secondDuration = durationFor(second);
    const firstRooms = getRoomsForEntry(first);
    const secondRooms = getRoomsForEntry(second);
    const firstRoomOptions = shuffle(firstRooms);
    const secondRoomOptions = shuffle(secondRooms);

    for (const firstRoom of firstRoomOptions) {
      const movedFirst = {
        ...first,
        day: second.day,
        startTime: formatTime(secondStart),
        endTime: formatTime(secondStart + firstDuration),
        roomId: firstRoom.roomId,
        roomName: firstRoom.roomName,
      } as T;
      if (!isPlacementAllowed(movedFirst, rest)) continue;

      for (const secondRoom of secondRoomOptions) {
        const movedSecond = {
          ...second,
          day: first.day,
          startTime: formatTime(firstStart),
          endTime: formatTime(firstStart + secondDuration),
          roomId: secondRoom.roomId,
          roomName: secondRoom.roomName,
        } as T;
        if (
          isPlacementAllowed(movedSecond, [...rest, movedFirst]) &&
          !samePlacement(movedFirst, first) &&
          !samePlacement(movedSecond, second)
        ) {
          return [...rest, movedFirst, movedSecond];
        }
      }
    }
    return null;
  }

  function placeWithEjectionChain(
    entry: T,
    occupied: T[],
    remainingDepth: number,
    movingKeys: Set<string>,
    searchBudget: { remaining: number },
  ): T[] | null {
    if (searchBudget.remaining <= 0) return null;
    searchBudget.remaining--;

    const directPlacement = placeEntry(entry, occupied);
    if (directPlacement) return [directPlacement];
    if (remainingDepth === 0) return null;

    const candidatePlacements = getPlacementsWithBlockers(entry, occupied);
    for (const { placement, blockers } of candidatePlacements.slice(0, 16)) {
      if (searchBudget.remaining <= 0) return null;
      searchBudget.remaining--;

      const blockerKeys = new Set(blockers.map(componentKey));
      if ([...blockerKeys].some((key) => movingKeys.has(key))) continue;

      const remaining = occupied.filter(
        (other) => !blockerKeys.has(componentKey(other)),
      );
      if (!isPlacementAllowed(placement, remaining)) continue;

      const working = [...remaining, placement];
      const replacements = new Map<string, T>([
        [componentKey(placement), placement],
      ]);
      let chainSucceeded = true;

      for (const blocker of blockers) {
        const blockerKey = componentKey(blocker);
        if (searchBudget.remaining <= 0) return null;

        const nextMovingKeys = new Set(movingKeys);
        nextMovingKeys.add(blockerKey);
        const blockerChain = placeWithEjectionChain(
          blocker,
          working,
          remainingDepth - 1,
          nextMovingKeys,
          searchBudget,
        );
        if (!blockerChain) {
          chainSucceeded = false;
          break;
        }

        const movedKeys = new Set(blockerChain.map(componentKey));
        for (let index = working.length - 1; index >= 0; index--) {
          if (movedKeys.has(componentKey(working[index]))) {
            working.splice(index, 1);
          }
        }
        for (const replacement of blockerChain) {
          working.push(replacement);
          replacements.set(componentKey(replacement), replacement);
        }
      }

      if (chainSucceeded && isValidState(working)) {
        return [...replacements.values()];
      }
    }

    return null;
  }

  function proposeEjection(candidate: T[]): T[] | null {
    const missing = getMissingEntries(candidate);
    if (missing.length === 0) return null;

    const unplaced = shuffle(missing)[0];
    const movedEntries = placeWithEjectionChain(
      unplaced,
      candidate,
      3,
      new Set([componentKey(unplaced)]),
      { remaining: 12 },
    );
    if (!movedEntries) return null;

    const movedKeys = new Set(movedEntries.map(componentKey));
    return [
      ...candidate.filter((entry) => !movedKeys.has(componentKey(entry))),
      ...movedEntries,
    ];
  }

  function proposeConflictChain(candidate: T[]): T[] | null {
    const missing = getMissingEntries(candidate);
    if (missing.length === 0) return null;

    const unplaced = shuffle(missing)[0];
    return tryPlaceWithConflictChain(unplaced, candidate, {
      getPotentialPlacements: getConflictChainCandidates,
      getBlockingEntries: getConflictBlockers,
      getAvailablePlacements: (entry, occupied) =>
        getPlacements(entry, occupied).slice(0, 4),
      isPlacementAllowed,
      getEntryKey: componentKey,
      tryPlaceWithEjectionChain: (entry, occupied, protectedEntryKeys) =>
        placeWithEjectionChain(entry, occupied, 2, protectedEntryKeys, {
          remaining: 8,
        }),
    });
  }

  function proposeMissingPlacement(candidate: T[], unplaced: T): T[] | null {
    const directPlacement = placeEntry(unplaced, candidate);
    if (directPlacement) return [...candidate, directPlacement];

    const ejectedPlacements = placeWithEjectionChain(
      unplaced,
      candidate,
      5,
      new Set([componentKey(unplaced)]),
      { remaining: 64 },
    );
    if (ejectedPlacements) {
      const ejectedKeys = new Set(ejectedPlacements.map(componentKey));
      const ejectionProposal = [
        ...candidate.filter((entry) => !ejectedKeys.has(componentKey(entry))),
        ...ejectedPlacements,
      ];
      if (isValidState(ejectionProposal)) return ejectionProposal;
    }

    return tryPlaceWithConflictChain(unplaced, candidate, {
      getPotentialPlacements: getConflictChainCandidates,
      getBlockingEntries: getConflictBlockers,
      getAvailablePlacements: (entry, occupied) =>
        getPlacements(entry, occupied).slice(0, 4),
      isPlacementAllowed,
      getEntryKey: componentKey,
      tryPlaceWithEjectionChain: (entry, occupied, protectedEntryKeys) =>
        placeWithEjectionChain(entry, occupied, 2, protectedEntryKeys, {
          remaining: 8,
        }),
    });
  }

  let current = bestState;
  let currentScore = bestScore;
  const iterations =
    options.localSearchIterations ??
    Math.min(200, Math.max(50, getMissingEntries(bestState).length * 4));
  for (let iteration = 0; iteration < iterations; iteration++) {
    const moveType = random();
    const proposal =
      moveType < 0.65
        ? proposeRelocation(current)
        : moveType < 0.85
          ? proposeSwap(current)
          : moveType < 0.925
            ? proposeEjection(current)
            : proposeConflictChain(current);
    if (!proposal) continue;
    if (!isValidState(proposal)) continue;

    const proposalMissing = getMissingEntries(proposal).length;
    const currentMissing = getMissingEntries(current).length;
    const proposalScore = getStateScore(proposal);
    const temperature = 40 * Math.pow(0.01, iteration / iterations);
    if (
      proposalMissing < currentMissing ||
      proposalScore < currentScore ||
      random() < Math.exp(-(proposalScore - currentScore) / temperature)
    ) {
      current = proposal;
      currentScore = proposalScore;
      considerState(current);
    }
  }

  let completionState = bestState;
  const completionTargets = getMissingEntries(completionState)
    .sort(
      (first, second) =>
        getRoomsForEntry(first).length - getRoomsForEntry(second).length ||
        durationFor(second) - durationFor(first),
    )
    .slice(0, 64);
  for (const unplaced of completionTargets) {
    if (
      !getMissingEntries(completionState).some(
        (entry) => componentKey(entry) === componentKey(unplaced),
      )
    ) {
      continue;
    }

    const proposal = proposeMissingPlacement(completionState, unplaced);
    if (!proposal) continue;

    const normalizedProposal = deduplicateComponents(proposal);
    if (
      getMissingEntries(normalizedProposal).length <
        getMissingEntries(completionState).length &&
      isValidState(normalizedProposal)
    ) {
      completionState = normalizedProposal;
      considerState(completionState);
    }
  }

  const completed = getMissingEntries(bestState).length === 0;
  return {
    entries: bestState,
    complete: completed && isValidState(bestState),
    movedEntries: countMovedEntries(entries, bestState),
    unplacedDiagnostics: getMissingEntries(bestState).map((entry) =>
      getPlacementDiagnostics(entry, bestState),
    ),
  };
}

function countMovedEntries<T extends GeneratedScheduleEntry>(
  original: T[],
  repaired: T[],
): number {
  const originalByKey = new Map(
    original.map((entry) => [componentKey(entry), entry]),
  );
  return repaired.filter((entry) => {
    const originalEntry = originalByKey.get(componentKey(entry));
    return (
      !originalEntry ||
      originalEntry.day !== entry.day ||
      originalEntry.startTime !== entry.startTime ||
      originalEntry.endTime !== entry.endTime ||
      originalEntry.roomId !== entry.roomId
    );
  }).length;
}
