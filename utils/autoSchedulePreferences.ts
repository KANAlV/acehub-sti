export interface AutoScheduleTeacherPreferences {
  preferred_rooms?: string[];
  preferred_year?: string[];
  preferred_subjects?: string[];
  preferred_times?: TeacherTimePreference[];
}

export type TeacherTimePreference =
  string | { day: string; start_time: string; end_time: string };

export interface NormalizedTeacherTimePreference {
  day: string;
  startMinute: number;
  endMinute: number;
}

const preferenceDays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function parsePreferenceTime(value: string): number | null {
  const match = value.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;

  return hours * 60 + minutes;
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function normalizeTeachingYear(value: string): string {
  const normalized = normalizeText(value);
  const gradeMatch =
    normalized.match(/\b(?:grade|gr)\s*(\d{1,2})\b/) ||
    normalized.match(/\b(1[12])(?:st|nd|rd|th)?\s*(?:grade)?\b/);
  if (gradeMatch) return `grade:${gradeMatch[1]}`;

  const yearMatch =
    normalized.match(/\b(\d+)(?:st|nd|rd|th)?\s*(?:year|yr)\b/) ||
    normalized.match(/\byear\s*(\d+)\b/) ||
    normalized.match(/\b(\d+)(?:st|nd|rd|th)\b/);
  if (yearMatch) return `year:${yearMatch[1]}`;

  if (/^\d+$/.test(normalized)) {
    const number = Number(normalized);
    return number >= 11 ? `grade:${number}` : `year:${number}`;
  }

  return normalized;
}

export function getTeacherPreferenceMatchScore(
  preferences: AutoScheduleTeacherPreferences | undefined,
  courseName: string,
  courseCode: string,
  yearTerm: string | null | undefined,
): number {
  const subjectPreferences = preferences?.preferred_subjects ?? [];
  const yearPreferences = preferences?.preferred_year ?? [];
  const normalizedCourseName = normalizeText(courseName);
  const normalizedCourseCode = normalizeText(courseCode);
  let score = 0;

  if (subjectPreferences.length > 0) {
    const matchesSubject = subjectPreferences.some((preference) => {
      const normalizedPreference = normalizeText(preference);
      return (
        normalizedPreference === normalizedCourseName ||
        normalizedPreference === normalizedCourseCode
      );
    });
    score += matchesSubject ? 1 : -1;
  }

  if (yearTerm && yearPreferences.length > 0) {
    const matchesYear = yearPreferences.some(
      (preference) =>
        normalizeTeachingYear(preference) === normalizeTeachingYear(yearTerm),
    );
    score += matchesYear ? 1 : -1;
  }

  return score;
}

export function matchesSelectedTeacherOfferingPreferences(
  preferences: AutoScheduleTeacherPreferences | undefined,
  courseName: string,
  courseCode: string,
  yearTerm: string | null | undefined,
): boolean {
  const subjectPreferences = (preferences?.preferred_subjects ?? [])
    .map(normalizeText)
    .filter(Boolean);
  const normalizedCourseName = normalizeText(courseName);
  const normalizedCourseCode = normalizeText(courseCode);
  if (
    subjectPreferences.length > 0 &&
    !subjectPreferences.some(
      (preference) =>
        preference === normalizedCourseName ||
        preference === normalizedCourseCode,
    )
  ) {
    return false;
  }

  const yearPreferences = (preferences?.preferred_year ?? [])
    .map(normalizeTeachingYear)
    .filter(Boolean);
  if (yearPreferences.length > 0) {
    if (!yearTerm) return false;

    const normalizedYearTerm = normalizeTeachingYear(yearTerm);
    if (!yearPreferences.includes(normalizedYearTerm)) return false;
  }

  return true;
}

export function matchesSelectedTeacherTimePreference(
  preferredTimes: readonly TeacherTimePreference[] | undefined,
  day: string,
  startTime: string,
  endTime: string,
): boolean {
  if (!preferredTimes?.length) return true;

  const start = parsePreferenceTime(startTime);
  const end = parsePreferenceTime(endTime);
  if (start === null || end === null || end <= start) return false;

  return preferredTimes.some((preference) => {
    let preferenceDay: string;
    let preferenceStart: number | null;
    let preferenceEnd: number | null;

    if (typeof preference === "string") {
      const normalized = normalizeText(preference);
      if (!normalized.includes(normalizeText(day))) return false;

      const range = normalized.match(
        /(\d{1,2}:\d{2})\s*(?:-|–|to)\s*(\d{1,2}:\d{2})/,
      );
      if (!range) return false;

      preferenceDay = day;
      preferenceStart = parsePreferenceTime(range[1]);
      preferenceEnd = parsePreferenceTime(range[2]);
    } else {
      preferenceDay = preference.day;
      preferenceStart = parsePreferenceTime(preference.start_time);
      preferenceEnd = parsePreferenceTime(preference.end_time);
    }

    return (
      normalizeText(preferenceDay) === normalizeText(day) &&
      preferenceStart !== null &&
      preferenceEnd !== null &&
      preferenceStart <= start &&
      preferenceEnd >= end
    );
  });
}

export function normalizeTeacherTimePreferences(
  preferredTimes: readonly TeacherTimePreference[] | undefined,
): NormalizedTeacherTimePreference[] {
  const windows = new Map<string, NormalizedTeacherTimePreference>();

  for (const preference of preferredTimes ?? []) {
    let day: string | undefined;
    let startTime: string | undefined;
    let endTime: string | undefined;

    if (typeof preference === "string") {
      const normalized = normalizeText(preference);
      day = preferenceDays.find((candidateDay) =>
        normalized.includes(normalizeText(candidateDay)),
      );
      const range = normalized.match(
        /(\d{1,2}:\d{2})\s*(?:-|–|to)\s*(\d{1,2}:\d{2})/,
      );
      startTime = range?.[1];
      endTime = range?.[2];
    } else {
      day = preference.day;
      startTime = preference.start_time;
      endTime = preference.end_time;
    }

    if (!day || !preferenceDays.includes(day) || !startTime || !endTime) {
      continue;
    }

    const startMinute = parsePreferenceTime(startTime);
    const endMinute = parsePreferenceTime(endTime);
    if (
      startMinute === null ||
      endMinute === null ||
      endMinute <= startMinute
    ) {
      continue;
    }

    windows.set(`${day}|${startMinute}|${endMinute}`, {
      day,
      startMinute,
      endMinute,
    });
  }

  return [...windows.values()];
}

export function findPreferredRoom<
  Room extends { room_id: string; room_name: string | null },
>(rooms: Room[], preferredRooms: string[] | undefined): Room | undefined {
  return findPreferredRooms(rooms, preferredRooms)[0];
}

export function findPreferredRooms<
  Room extends { room_id: string; room_name: string | null },
>(rooms: Room[], preferredRooms: string[] | undefined): Room[] {
  const matchedRooms: Room[] = [];
  const matchedRoomIds = new Set<string>();

  for (const preferredRoom of preferredRooms ?? []) {
    const normalizedPreference = normalizeText(preferredRoom);
    const room = rooms.find(
      (candidate) =>
        normalizeText(candidate.room_id) === normalizedPreference ||
        (candidate.room_name !== null &&
          normalizeText(candidate.room_name) === normalizedPreference),
    );
    if (room && !matchedRoomIds.has(room.room_id)) {
      matchedRooms.push(room);
      matchedRoomIds.add(room.room_id);
    }
  }

  return matchedRooms;
}

export function filterRoomsByTeacherPreference<
  Room extends { room_id: string; room_name: string | null },
>(rooms: Room[], preferredRooms: readonly string[] | undefined): Room[] {
  const selectedPreferences = (preferredRooms ?? []).filter((preference) =>
    normalizeText(preference),
  );
  return selectedPreferences.length > 0
    ? findPreferredRooms(rooms, selectedPreferences)
    : rooms;
}
