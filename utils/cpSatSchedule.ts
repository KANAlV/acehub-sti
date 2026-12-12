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
  teacherPenalties?: Record<string, number>;
  eligibleTeacherIds?: string[];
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
  getPreferencePenalty: (entry: T, teacherId: string | null) => number;
  getTeacherOptions?: (entry: T) => readonly string[] | undefined;
  getEligibleTeacherIds?: (
    entry: T,
    day: string,
    startTime: string,
    endTime: string,
  ) => readonly string[] | undefined;
  maxCandidatesPerDay?: number;
  maxRoomsPerTime?: number;
}

const OPTIONAL_BREAK_PENALTY = 100_000;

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
  const maxRoomsPerTime = Math.max(1, Math.floor(options.maxRoomsPerTime ?? 2));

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
    const teacherOptions = Array.from(
      new Set(options.getTeacherOptions?.(entry) ?? []),
    );
    const candidateTeacherIds = Array.from(
      new Set([entry.teacherId, ...teacherOptions].filter(Boolean)),
    ) as string[];

    for (const [dayIndex, day] of options.days.entries()) {
      const timeGroups: CpSatPlacementCandidate[][] = [];
      for (
        let startMinute = options.dayStartMinutes;
        startMinute + durationMinutes <= options.dayEndMinutes;
        startMinute += 30
      ) {
        const startTime = formatTime(startMinute);
        const endTime = formatTime(startMinute + durationMinutes);
        const eligibleTeacherIds = options.getEligibleTeacherIds?.(
          entry,
          day,
          startTime,
          endTime,
        );
        if (
          candidateTeacherIds.length > 0 &&
          eligibleTeacherIds !== undefined &&
          eligibleTeacherIds.length === 0
        ) {
          continue;
        }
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
        if (!timeAllowed) continue;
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
            const teacherPenalties = Object.fromEntries(
              candidateTeacherIds.map((teacherId) => {
                const configuredPenalty = options.getPreferencePenalty(
                  { ...placement, teacherId } as T,
                  teacherId,
                );
                const preferencePenalty = Number.isFinite(configuredPenalty)
                  ? Math.max(0, configuredPenalty)
                  : 0;
                return [
                  teacherId,
                  Math.min(1_000_000, Math.round(preferencePenalty * 2000)),
                ];
              }),
            );
            return {
              day,
              startMinute,
              roomId: room.roomId,
              roomName: room.roomName,
              penalty:
                (day === seed.day ? 0 : 1440 + dayIndex * 5) +
                Math.abs(startMinute - seedStart) +
                (room.roomId === seed.roomId ? 0 : 5) +
                breakPenalty,
              ...(Object.keys(teacherPenalties).length > 0
                ? { teacherPenalties }
                : {}),
              ...(eligibleTeacherIds !== undefined &&
              candidateTeacherIds.length > 0
                ? { eligibleTeacherIds: [...eligibleTeacherIds] }
                : {}),
            };
          })
          .sort((first, second) => {
            const firstPenalty = Math.min(
              ...(first.eligibleTeacherIds?.map(
                (teacherId) => first.teacherPenalties?.[teacherId] ?? 0,
              ) ?? Object.values(first.teacherPenalties ?? { default: 0 })),
            );
            const secondPenalty = Math.min(
              ...(second.eligibleTeacherIds?.map(
                (teacherId) => second.teacherPenalties?.[teacherId] ?? 0,
              ) ?? Object.values(second.teacherPenalties ?? { default: 0 })),
            );
            return (
              first.penalty + firstPenalty - (second.penalty + secondPenalty)
            );
          })
          .slice(0, maxRoomsPerTime);

        if (placements.length > 0) {
          timeGroups.push(placements);
        }
      }

      timeGroups.sort((first, second) => {
        const getScore = (placements: CpSatPlacementCandidate[]) =>
          placements[0].penalty +
          Math.min(
            ...(placements[0].eligibleTeacherIds?.map(
              (teacherId) => placements[0].teacherPenalties?.[teacherId] ?? 0,
            ) ??
              Object.values(placements[0].teacherPenalties ?? { default: 0 })),
          );
        return getScore(first) - getScore(second);
      });
      const dayCandidates: CpSatPlacementCandidate[] = [];
      for (let roomOption = 0; roomOption < maxRoomsPerTime; roomOption++) {
        for (const placements of timeGroups) {
          const candidate = placements[roomOption];
          if (!candidate) continue;
          dayCandidates.push(candidate);
          if (dayCandidates.length >= maxCandidatesPerDay) break;
        }
        if (dayCandidates.length >= maxCandidatesPerDay) break;
      }

      const isBreakCandidate = (candidate: CpSatPlacementCandidate) =>
        options.isBreakTime(
          day,
          formatTime(candidate.startMinute),
          formatTime(candidate.startMinute + durationMinutes),
        );
      if (
        !dayCandidates.some(isBreakCandidate) &&
        dayCandidates.length < maxCandidatesPerDay
      ) {
        const bestBreakCandidate = timeGroups
          .flat()
          .find(
            (candidate) =>
              isBreakCandidate(candidate) && !dayCandidates.includes(candidate),
          );
        if (bestBreakCandidate) dayCandidates.push(bestBreakCandidate);
      }
      dayGroups.push(dayCandidates);
    }

    return {
      id: getComponentKey(entry),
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
