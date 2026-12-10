export interface CpSatRoomOption {
  roomId: string | null;
  roomName: string;
}

export interface CpSatPlacementCandidate {
  day: string;
  startMinute: number;
  roomId: string | null;
  roomName: string;
  penalty: number;
}

export interface CpSatSchedulingEntry {
  id: string;
  sectionCode: string;
  sectionConflictGroups?: string[];
  subjectId: string;
  teacherId: string | null;
  teacherOptions?: string[];
  durationMinutes: number;
  candidates: CpSatPlacementCandidate[];
}

interface CpSatEntryLike {
  sectionCode: string;
  subjectId: string;
  componentType: string;
  meetingIndex?: number;
  teacherId: string | null;
  day: string;
  startTime: string;
  endTime: string;
  roomId: string | null;
  units?: number;
}

interface BuildCpSatCandidatesOptions<T extends CpSatEntryLike> {
  days: readonly string[];
  dayStartMinutes: number;
  dayEndMinutes: number;
  seedEntries: readonly T[];
  isTimeAllowed: (
    entry: T,
    day: string,
    startTime: string,
    endTime: string,
  ) => boolean;
  isAvailabilityAllowed?: (
    entry: T,
    day: string,
    startTime: string,
    endTime: string,
  ) => boolean;
  isBreakTime: (day: string, startTime: string, endTime: string) => boolean;
  getRooms: (entry: T) => readonly CpSatRoomOption[];
  getPreferencePenalty: (entry: T) => number;
  getTeacherOptions?: (entry: T) => readonly string[] | undefined;
  maxCandidatesPerDay?: number;
}

const OPTIONAL_BREAK_PENALTY = 100_000;
const RESTRICTED_TIME_PENALTY = 500_000;

function getMinutes(value: string): number | null {
  const match = value.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function getComponentKey(entry: CpSatEntryLike): string {
  return `${entry.sectionCode}|${entry.subjectId}|${entry.componentType}|${entry.meetingIndex ?? 0}`;
}

function formatTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export function buildCpSatSchedulingEntries<T extends CpSatEntryLike>(
  requiredEntries: readonly T[],
  options: BuildCpSatCandidatesOptions<T>,
): CpSatSchedulingEntry[] {
  const seedsByComponent = new Map(
    options.seedEntries.map((entry) => [getComponentKey(entry), entry]),
  );
  const maxCandidatesPerDay = Math.max(
    1,
    Math.floor(options.maxCandidatesPerDay ?? 16),
  );

  return requiredEntries.map((entry) => {
    const seed = seedsByComponent.get(getComponentKey(entry)) ?? entry;
    const seedStart = getMinutes(seed.startTime) ?? options.dayStartMinutes;
    const meetingUnits =
      entry.units ??
      ((getMinutes(entry.endTime) ?? 0) - (getMinutes(entry.startTime) ?? 0)) /
        60;
    const durationMinutes = Math.ceil((meetingUnits * 60) / 30) * 30;
    const roomOptions = options.getRooms(entry);
    const dayGroups: CpSatPlacementCandidate[][] = [];

    for (const [dayIndex, day] of options.days.entries()) {
      const timeGroups: {
        placements: CpSatPlacementCandidate[];
        timeAllowed: boolean;
      }[] = [];
      for (
        let startMinute = options.dayStartMinutes;
        startMinute + durationMinutes <= options.dayEndMinutes;
        startMinute += 30
      ) {
        const startTime = formatTime(startMinute);
        const endTime = formatTime(startMinute + durationMinutes);
        const availabilityAllowed =
          options.isAvailabilityAllowed?.(entry, day, startTime, endTime) ??
          true;
        if (!availabilityAllowed) continue;
        const timeAllowed = options.isTimeAllowed(
          entry,
          day,
          startTime,
          endTime,
        );
        const breakPenalty = options.isBreakTime(day, startTime, endTime)
          ? OPTIONAL_BREAK_PENALTY
          : 0;

        const placements = roomOptions
          .map((room) => {
            const placement = {
              ...entry,
              day,
              startTime,
              endTime,
              roomId: room.roomId,
            } as T;
            const configuredPenalty = options.getPreferencePenalty(placement);
            const preferencePenalty = Number.isFinite(configuredPenalty)
              ? Math.max(0, configuredPenalty)
              : 0;
            return {
              day,
              startMinute,
              roomId: room.roomId,
              roomName: room.roomName,
              penalty:
                (day === seed.day ? 0 : 1440 + dayIndex * 5) +
                Math.abs(startMinute - seedStart) +
                (room.roomId === seed.roomId ? 0 : 5) +
                Math.round(preferencePenalty * 2000) +
                breakPenalty +
                (timeAllowed ? 0 : RESTRICTED_TIME_PENALTY),
            };
          })
          .sort((first, second) => first.penalty - second.penalty)
          .slice(0, 2);

        if (placements.length > 0) {
          timeGroups.push({ placements, timeAllowed });
        }
      }

      timeGroups.sort(
        (first, second) =>
          first.placements[0].penalty - second.placements[0].penalty,
      );
      const selectCandidates = (
        groups: typeof timeGroups,
        candidateLimit: number,
      ) => {
        const selected: CpSatPlacementCandidate[] = [];
        for (let roomOption = 0; roomOption < 2; roomOption++) {
          for (const { placements } of groups) {
            const candidate = placements[roomOption];
            if (!candidate) continue;
            selected.push(candidate);
            if (selected.length >= candidateLimit) break;
          }
          if (selected.length >= candidateLimit) break;
        }
        return selected;
      };
      const allowedTimeGroups = timeGroups.filter((group) => group.timeAllowed);
      const restrictedTimeGroups = timeGroups.filter(
        (group) => !group.timeAllowed,
      );
      const dayCandidates = selectCandidates(
        allowedTimeGroups.length > 0 ? allowedTimeGroups : restrictedTimeGroups,
        maxCandidatesPerDay,
      );
      if (
        allowedTimeGroups.length > 0 &&
        restrictedTimeGroups.length > 0 &&
        dayCandidates.length < maxCandidatesPerDay
      ) {
        dayCandidates.push(...selectCandidates(restrictedTimeGroups, 1));
      }
      const isBreakCandidate = (candidate: CpSatPlacementCandidate) =>
        options.isBreakTime(
          day,
          formatTime(candidate.startMinute),
          formatTime(candidate.startMinute + durationMinutes),
        );
      if (!dayCandidates.some(isBreakCandidate)) {
        const bestBreakCandidate = timeGroups
          .flatMap(({ placements }) => placements)
          .find(isBreakCandidate);
        if (bestBreakCandidate && dayCandidates.length < maxCandidatesPerDay) {
          dayCandidates.push(bestBreakCandidate);
        }
      }
      dayGroups.push(dayCandidates);
    }

    const id = getComponentKey(entry);
    const teacherOptions = Array.from(
      new Set(options.getTeacherOptions?.(entry) ?? []),
    );
    return {
      id,
      sectionCode: entry.sectionCode,
      subjectId: entry.subjectId,
      teacherId: entry.teacherId,
      ...(teacherOptions.length > 1 &&
      entry.teacherId !== null &&
      teacherOptions.includes(entry.teacherId)
        ? { teacherOptions }
        : {}),
      durationMinutes,
      candidates: dayGroups.flat(),
    };
  });
}
