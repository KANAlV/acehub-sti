export interface CpSatRoomOption {
  roomId: string | null;
  roomName: string;
  roomTypeId?: string | null;
}

export interface CpSatBreakPeriod {
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
}

const DAY_OF_WEEK_BY_NAME: Record<string, number> = {
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6,
};

export function isPlacementDuringBreakPeriod(
  day: string,
  startMinute: number,
  durationMinutes: number,
  breakPeriods: readonly CpSatBreakPeriod[],
): boolean {
  const dayOfWeek = DAY_OF_WEEK_BY_NAME[day];
  if (dayOfWeek === undefined) return false;

  const endMinute = startMinute + durationMinutes;
  return breakPeriods.some((breakPeriod) => {
    const appliesToDay =
      breakPeriod.dayOfWeek === 0 ||
      breakPeriod.dayOfWeek === dayOfWeek ||
      (breakPeriod.dayOfWeek === 7 && dayOfWeek <= 5);
    return (
      appliesToDay &&
      startMinute < breakPeriod.endMinute &&
      endMinute > breakPeriod.startMinute
    );
  });
}

export interface CpSatPlacementCandidate {
  day: string;
  startMinute: number;
  roomId: string | null;
  roomName: string;
  penalty: number;
  preferredRoomId?: string | null;
  preferredTeacherId?: string;
  isSeedPlacement?: boolean;
  teacherPenalties?: Record<string, number>;
  eligibleTeacherIds?: string[];
}

export interface CpSatSchedulingEntry {
  id: string;
  sectionCode: string;
  componentType?: "LECTURE" | "LABORATORY";
  isShs?: boolean;
  sectionConflictGroups?: string[];
  subjectId: string;
  teacherId: string | null;
  teacherOptions?: string[];
  durationMinutes: number;
  requiredRoomTypeId?: string;
  candidates: CpSatPlacementCandidate[];
}

export function buildSeedTimeOnlyCpSatEntries(
  entries: readonly CpSatSchedulingEntry[],
): CpSatSchedulingEntry[] | null {
  if (
    entries.length === 0 ||
    entries.some((entry) => entry.candidates.length === 0)
  ) {
    return null;
  }

  return entries.map((entry) => {
    const seedCandidate = entry.candidates.reduce((best, candidate) =>
      candidate.penalty < best.penalty ? candidate : best,
    );
    return { ...entry, candidates: [seedCandidate] };
  });
}

export interface CpSatSeedRoomTypeCapacityDiagnostic {
  roomTypeId: string;
  roomTypeName: string;
  requiredMeetingCount: number;
  compatibleRoomCount: number;
  peakConcurrentDemand: number;
  peakDay?: string;
  peakStartMinute?: number;
}

export interface CpSatCandidateBudgetOptions {
  totalTeacherChoices: number;
  dayCount: number;
  roomCount: number;
  testMode: boolean;
  phase: number;
}

export function getMaxCpSatCandidatesPerDay({
  totalTeacherChoices,
  dayCount,
  roomCount,
  testMode,
  phase,
}: CpSatCandidateBudgetOptions): number {
  const safeDayCount = Math.max(1, Math.floor(dayCount));
  const safeTeacherChoices = Math.max(1, Math.floor(totalTeacherChoices));
  const rawCandidateLimit = Math.floor(
    30_000 / (safeTeacherChoices * safeDayCount),
  );
  const perEntryLimit = Math.floor(128 / safeDayCount);
  const roomExpandedLimit =
    testMode && phase !== 1
      ? Math.floor(
          300_000 /
            (safeTeacherChoices * safeDayCount * Math.max(1, roomCount)),
        )
      : Number.POSITIVE_INFINITY;

  return Math.max(
    1,
    Math.min(rawCandidateLimit, perEntryLimit, roomExpandedLimit),
  );
}

export function formatSeedRoomTypeCapacityDiagnostic(
  capacity: CpSatSeedRoomTypeCapacityDiagnostic,
): string {
  const peakTime =
    capacity.peakDay !== undefined && capacity.peakStartMinute !== undefined
      ? ` at ${capacity.peakDay} ${formatTime(capacity.peakStartMinute)}`
      : "";

  if (capacity.compatibleRoomCount === 0) {
    return `${capacity.roomTypeName}: NO COMPATIBLE ROOMS CONFIGURED — ${capacity.requiredMeetingCount} required meetings; inventory is 0.`;
  }

  if (capacity.peakConcurrentDemand === 0 || !peakTime) {
    return `${capacity.roomTypeName}: seed-time demand could not be calculated; ${capacity.requiredMeetingCount} required meetings; ${capacity.compatibleRoomCount} compatible rooms.`;
  }

  const shortfall =
    capacity.peakConcurrentDemand - capacity.compatibleRoomCount;
  if (shortfall > 0) {
    return `${capacity.roomTypeName}: SEED-TIME SHORTFALL — ${capacity.peakConcurrentDemand} simultaneous meetings${peakTime}, but only ${capacity.compatibleRoomCount} compatible rooms (short by ${shortfall}); ${capacity.requiredMeetingCount} required meetings overall. This is not proof of a global room shortage because meetings may move to other days or times.`;
  }

  return `${capacity.roomTypeName}: no shortfall at its seed-time peak — ${capacity.peakConcurrentDemand} simultaneous meetings${peakTime}, ${capacity.compatibleRoomCount} compatible rooms; ${capacity.requiredMeetingCount} required meetings overall.`;
}

export function getSeedRoomTypeCapacityDiagnostics(
  entries: readonly CpSatSchedulingEntry[],
  roomPool: readonly CpSatRoomOption[],
  roomTypeNamesById: ReadonlyMap<string, string>,
): CpSatSeedRoomTypeCapacityDiagnostic[] {
  const demandByType = new Map<
    string,
    Map<string, { day: string; startMinute: number; count: number }>
  >();
  const entryCountByType = new Map<string, number>();
  const roomTypeIdByKey = new Map<string, string>();

  for (const entry of entries) {
    const roomTypeId = entry.requiredRoomTypeId;
    if (!roomTypeId?.trim()) continue;

    const roomTypeKey = roomTypeId.trim().toLowerCase();
    roomTypeIdByKey.set(roomTypeKey, roomTypeId.trim());
    entryCountByType.set(
      roomTypeKey,
      (entryCountByType.get(roomTypeKey) ?? 0) + 1,
    );

    const candidate = entry.candidates.reduce<CpSatPlacementCandidate | null>(
      (best, current) =>
        !best || current.penalty < best.penalty ? current : best,
      null,
    );
    if (!candidate) continue;

    const typeSlots = demandByType.get(roomTypeKey) ?? new Map();
    for (
      let startMinute = candidate.startMinute;
      startMinute < candidate.startMinute + entry.durationMinutes;
      startMinute += 30
    ) {
      const slotKey = `${candidate.day}|${startMinute}`;
      const slot = typeSlots.get(slotKey) ?? {
        day: candidate.day,
        startMinute,
        count: 0,
      };
      slot.count += 1;
      typeSlots.set(slotKey, slot);
    }
    demandByType.set(roomTypeKey, typeSlots);
  }

  return [...entryCountByType.keys()].sort().map((roomTypeKey) => {
    const roomTypeId = roomTypeIdByKey.get(roomTypeKey)!;
    const peak = [...(demandByType.get(roomTypeKey)?.values() ?? [])].reduce(
      (currentPeak, slot) =>
        slot.count > currentPeak.count ? slot : currentPeak,
      { day: undefined, startMinute: undefined, count: 0 } as {
        day: string | undefined;
        startMinute: number | undefined;
        count: number;
      },
    );
    const compatibleRoomCount = roomPool.filter(
      (room) => room.roomTypeId?.trim().toLowerCase() === roomTypeKey,
    ).length;

    return {
      roomTypeId,
      roomTypeName:
        roomTypeNamesById.get(roomTypeKey) ??
        roomTypeNamesById.get(roomTypeId) ??
        roomTypeId,
      requiredMeetingCount: entryCountByType.get(roomTypeKey) ?? 0,
      compatibleRoomCount,
      peakConcurrentDemand: peak.count,
      ...(peak.day !== undefined ? { peakDay: peak.day } : {}),
      ...(peak.startMinute !== undefined
        ? { peakStartMinute: peak.startMinute }
        : {}),
    };
  });
}

interface CpSatEntryLike {
  sectionCode: string;
  isShs?: boolean;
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
  isCandidateAllowed?: (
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
  breakPeriods?: readonly CpSatBreakPeriod[];
  getRooms: (entry: T) => readonly CpSatRoomOption[];
  getPreferencePenalty: (entry: T, teacherId: string | null) => number;
  getTeacherOptions?: (entry: T) => readonly string[] | undefined;
  isShs?: (entry: T) => boolean;
  overlapOnly?: boolean;
  getEligibleTeacherIds?: (
    entry: T,
    day: string,
    startTime: string,
    endTime: string,
  ) => readonly string[] | undefined;
  maxCandidatesPerDay?: number;
  maxRoomsPerTime?: number;
  roomPoolMode?: boolean;
  getRequiredRoomTypeId?: (entry: T) => string | null | undefined;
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
    const teacherOptions =
      entry.teacherId === null
        ? []
        : Array.from(new Set(options.getTeacherOptions?.(entry) ?? []));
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
        if (
          options.isCandidateAllowed &&
          !options.isCandidateAllowed(entry, day, startTime, endTime)
        ) {
          continue;
        }
        const eligibleTeacherIds = options.overlapOnly
          ? undefined
          : options.getEligibleTeacherIds?.(entry, day, startTime, endTime);
        if (
          candidateTeacherIds.length > 0 &&
          eligibleTeacherIds !== undefined &&
          eligibleTeacherIds.length === 0
        ) {
          continue;
        }
        const availabilityAllowed = options.overlapOnly
          ? true
          : (options.isAvailabilityAllowed?.(entry, day, startTime, endTime) ??
            true);
        if (!availabilityAllowed) continue;
        const timeAllowed =
          options.overlapOnly ||
          options.isTimeAllowed(entry, day, startTime, endTime);
        if (!timeAllowed) continue;
        const overlapsConfiguredBreak = Boolean(
          options.breakPeriods &&
          isPlacementDuringBreakPeriod(
            day,
            startMinute,
            durationMinutes,
            options.breakPeriods,
          ),
        );
        const breakPenalty =
          overlapsConfiguredBreak ||
          (!options.overlapOnly && options.isBreakTime(day, startTime, endTime))
            ? OPTIONAL_BREAK_PENALTY
            : 0;

        if (options.roomPoolMode) {
          if (roomOptions.length === 0) continue;
          timeGroups.push([
            {
              day,
              startMinute,
              roomId: null,
              roomName: "",
              preferredRoomId: seed.roomId,
              isSeedPlacement: day === seed.day && startMinute === seedStart,
              ...(seed.teacherId && candidateTeacherIds.includes(seed.teacherId)
                ? { preferredTeacherId: seed.teacherId }
                : {}),
              penalty:
                (day === seed.day ? 0 : 1440 + dayIndex * 5) +
                Math.abs(startMinute - seedStart) +
                breakPenalty,
              ...(eligibleTeacherIds !== undefined &&
              candidateTeacherIds.length > 0
                ? { eligibleTeacherIds: [...eligibleTeacherIds] }
                : {}),
            },
          ]);
          continue;
        }

        const placements = roomOptions
          .map((room) => {
            const placement = {
              ...entry,
              day,
              startTime,
              endTime,
              roomId: room.roomId,
            } as T;
            const teacherPenalties = options.overlapOnly
              ? {}
              : Object.fromEntries(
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
              isSeedPlacement: day === seed.day && startMinute === seedStart,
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
      const primaryTimeGroupCount = Math.min(
        timeGroups.length,
        timeGroups.length <= maxCandidatesPerDay
          ? maxCandidatesPerDay
          : Math.max(1, Math.ceil(maxCandidatesPerDay * 0.75)),
      );
      const primaryTimeGroups = timeGroups.slice(0, primaryTimeGroupCount);
      for (const placements of primaryTimeGroups) {
        dayCandidates.push(placements[0]);
      }
      for (
        let roomOption = 1;
        roomOption < maxRoomsPerTime &&
        dayCandidates.length < maxCandidatesPerDay;
        roomOption++
      ) {
        for (const placements of primaryTimeGroups) {
          const candidate = placements[roomOption];
          if (!candidate) continue;
          dayCandidates.push(candidate);
          if (dayCandidates.length >= maxCandidatesPerDay) break;
        }
      }
      for (const placements of timeGroups.slice(primaryTimeGroupCount)) {
        if (dayCandidates.length >= maxCandidatesPerDay) break;
        dayCandidates.push(placements[0]);
      }

      const isBreakCandidate = (candidate: CpSatPlacementCandidate) =>
        (options.breakPeriods !== undefined &&
          isPlacementDuringBreakPeriod(
            candidate.day,
            candidate.startMinute,
            durationMinutes,
            options.breakPeriods,
          )) ||
        options.isBreakTime(
          candidate.day,
          formatTime(candidate.startMinute),
          formatTime(candidate.startMinute + durationMinutes),
        );
      if (!dayCandidates.some(isBreakCandidate)) {
        const bestBreakCandidate = timeGroups
          .flat()
          .find(
            (candidate) =>
              isBreakCandidate(candidate) && !dayCandidates.includes(candidate),
          );
        if (bestBreakCandidate) {
          let lastNonBreakIndex = -1;
          for (
            let candidateIndex = dayCandidates.length - 1;
            candidateIndex >= 0;
            candidateIndex--
          ) {
            if (!isBreakCandidate(dayCandidates[candidateIndex])) {
              lastNonBreakIndex = candidateIndex;
              break;
            }
          }
          if (
            dayCandidates.length >= maxCandidatesPerDay &&
            dayCandidates.length > 1 &&
            lastNonBreakIndex > 0
          ) {
            dayCandidates[lastNonBreakIndex] = bestBreakCandidate;
          } else {
            dayCandidates.push(bestBreakCandidate);
          }
        }
      }
      dayGroups.push(dayCandidates);
    }

    const requiredRoomTypeId = options.getRequiredRoomTypeId?.(entry);
    return {
      id: getComponentKey(entry),
      sectionCode: entry.sectionCode,
      ...(entry.componentType === "LECTURE" ||
      entry.componentType === "LABORATORY"
        ? { componentType: entry.componentType }
        : {}),
      isShs: options.isShs?.(entry) ?? entry.isShs ?? false,
      subjectId: entry.subjectId,
      teacherId: entry.teacherId,
      ...(teacherOptions.length > 1 &&
      entry.teacherId !== null &&
      teacherOptions.includes(entry.teacherId)
        ? { teacherOptions }
        : {}),
      durationMinutes,
      ...(requiredRoomTypeId ? { requiredRoomTypeId } : {}),
      candidates: dayGroups.flat(),
    };
  });
}
