export interface RequiredScheduleAssignment {
  sectionCode: string;
  scheduleIndependently?: boolean;
  subjects: Array<{
    subject_id: string;
    lecture_units: number;
    lab_units: number;
  }>;
}

export interface GeneratedScheduleEntry {
  sectionCode: string;
  subjectId: string;
  courseCode?: string;
  componentType: "LECTURE" | "LABORATORY";
  meetingIndex?: number;
  day: string;
  startTime: string;
  endTime: string;
  teacherId: string | null;
  teacherName: string | null;
  roomId: string | null;
}

export interface GeneratedScheduleValidation {
  missingComponents: string[];
  unassignedTeachers: string[];
  invalidEntries: string[];
  teacherConflicts: string[];
  sectionConflicts: string[];
  roomConflicts: string[];
}

export interface GeneratedScheduleValidationOptions {
  requireTeachers?: boolean;
  hasAdditionalSectionConflict?: (
    first: GeneratedScheduleEntry,
    second: GeneratedScheduleEntry,
  ) => boolean;
}

export function splitScheduleMeetingUnits(totalUnits: number): number[] {
  if (!Number.isFinite(totalUnits) || totalUnits <= 0) return [];

  const slotMinutes = 30;
  const totalSlots = Math.ceil((totalUnits * 60) / slotMinutes);
  const maximumMeetingSlots = (4 * 60) / slotMinutes;
  if (totalSlots <= maximumMeetingSlots) return [totalUnits];

  const meetingCount = Math.ceil(totalSlots / maximumMeetingSlots);
  const baseSlots = Math.floor(totalSlots / meetingCount);
  const additionalSlots = totalSlots % meetingCount;
  const meetingUnits = Array.from(
    { length: meetingCount },
    (_, index) =>
      ((baseSlots + (index < additionalSlots ? 1 : 0)) * slotMinutes) / 60,
  );

  const roundingAdjustment =
    totalUnits - meetingUnits.reduce((sum, units) => sum + units, 0);
  meetingUnits[meetingUnits.length - 1] += roundingAdjustment;
  return meetingUnits;
}

function getTimeInMinutes(value: string): number | null {
  const match = value.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;

  return hours * 60 + minutes;
}

function overlaps(
  firstStart: number,
  firstEnd: number,
  secondStart: number,
  secondEnd: number,
): boolean {
  return firstStart < secondEnd && secondStart < firstEnd;
}

function formatEntry(entry: GeneratedScheduleEntry): string {
  return `${entry.sectionCode} ${entry.courseCode || entry.subjectId} (${entry.day} ${entry.startTime}-${entry.endTime})`;
}

function isCrossTrackSection(sectionCode: string): boolean {
  return /^.+-CT\d{3,}$/i.test(sectionCode.trim());
}

export function validateGeneratedSchedule(
  entries: GeneratedScheduleEntry[],
  assignments: RequiredScheduleAssignment[],
  options: GeneratedScheduleValidationOptions = {},
): GeneratedScheduleValidation {
  const independentlyScheduledCrossTrackSections = new Set(
    assignments
      .filter(
        (assignment) =>
          isCrossTrackSection(assignment.sectionCode) &&
          assignment.scheduleIndependently === true,
      )
      .map((assignment) => assignment.sectionCode),
  );
  const requiredComponents = new Map<string, number>();
  for (const assignment of assignments) {
    if (
      isCrossTrackSection(assignment.sectionCode) &&
      !independentlyScheduledCrossTrackSections.has(assignment.sectionCode)
    ) {
      continue;
    }

    for (const subject of assignment.subjects) {
      if (subject.lecture_units > 0) {
        requiredComponents.set(
          `${assignment.sectionCode}|${subject.subject_id}|LECTURE`,
          splitScheduleMeetingUnits(subject.lecture_units).length,
        );
      }
      if (subject.lab_units > 0) {
        requiredComponents.set(
          `${assignment.sectionCode}|${subject.subject_id}|LABORATORY`,
          splitScheduleMeetingUnits(subject.lab_units).length,
        );
      }
    }
  }

  const primaryEntries = entries.filter(
    (entry) =>
      !isCrossTrackSection(entry.sectionCode) ||
      independentlyScheduledCrossTrackSections.has(entry.sectionCode),
  );
  const scheduledMeetingIndexes = new Map<string, Set<number>>();
  for (const entry of primaryEntries) {
    const key = `${entry.sectionCode}|${entry.subjectId}|${entry.componentType}`;
    const meetingIndexes =
      scheduledMeetingIndexes.get(key) || new Set<number>();
    meetingIndexes.add(entry.meetingIndex ?? 0);
    scheduledMeetingIndexes.set(key, meetingIndexes);
  }
  const missingComponents = [...requiredComponents].flatMap(
    ([component, meetingCount]) => {
      const [sectionCode, subjectId, componentType] = component.split("|");
      const scheduledIndexes =
        scheduledMeetingIndexes.get(component) || new Set();
      return Array.from({ length: meetingCount }, (_, meetingIndex) => {
        if (scheduledIndexes.has(meetingIndex)) return null;
        const meetingLabel =
          meetingCount > 1
            ? ` meeting ${meetingIndex + 1}/${meetingCount}`
            : "";
        return `${sectionCode} ${subjectId} ${componentType.toLowerCase()}${meetingLabel}`;
      }).filter((missing): missing is string => missing !== null);
    },
  );

  const unassignedTeachers: string[] = [];
  const invalidEntries: string[] = [];
  const teacherConflicts: string[] = [];
  const sectionConflicts: string[] = [];
  const roomConflicts: string[] = [];

  const timedEntries = primaryEntries.flatMap((entry) => {
    if (options.requireTeachers !== false && !entry.teacherId) {
      unassignedTeachers.push(formatEntry(entry));
    }

    const start = getTimeInMinutes(entry.startTime);
    const end = getTimeInMinutes(entry.endTime);
    if (start === null || end === null || end <= start || !entry.day.trim()) {
      invalidEntries.push(formatEntry(entry));
      return [];
    }

    return [{ entry, start, end }];
  });

  for (let firstIndex = 0; firstIndex < timedEntries.length; firstIndex++) {
    const first = timedEntries[firstIndex];
    for (
      let secondIndex = firstIndex + 1;
      secondIndex < timedEntries.length;
      secondIndex++
    ) {
      const second = timedEntries[secondIndex];
      if (
        first.entry.day.trim().toLowerCase() !==
          second.entry.day.trim().toLowerCase() ||
        !overlaps(first.start, first.end, second.start, second.end)
      ) {
        continue;
      }

      const description = `${formatEntry(first.entry)} overlaps ${formatEntry(second.entry)}`;
      if (
        first.entry.teacherId &&
        first.entry.teacherId === second.entry.teacherId
      ) {
        teacherConflicts.push(description);
      }
      if (
        first.entry.sectionCode === second.entry.sectionCode ||
        options.hasAdditionalSectionConflict?.(first.entry, second.entry)
      ) {
        sectionConflicts.push(description);
      }
      if (first.entry.roomId && first.entry.roomId === second.entry.roomId) {
        roomConflicts.push(description);
      }
    }
  }

  return {
    missingComponents,
    unassignedTeachers,
    invalidEntries,
    teacherConflicts,
    sectionConflicts,
    roomConflicts,
  };
}

export function hasBlockingGeneratedScheduleIssues(
  validation: GeneratedScheduleValidation,
  options: {
    allowUnassignedTeachers?: boolean;
  } = {},
): boolean {
  return Object.entries(validation).some(
    ([category, issues]) =>
      issues.length > 0 &&
      !(options.allowUnassignedTeachers && category === "unassignedTeachers"),
  );
}

export function formatGeneratedScheduleValidationError(
  validation: GeneratedScheduleValidation,
): string {
  const issueSummaries: string[] = [];
  const addSummary = (
    singularLabel: string,
    pluralLabel: string,
    issues: string[],
  ) => {
    if (issues.length === 0) return;
    const examples = issues.slice(0, 2).join("; ");
    issueSummaries.push(
      `${issues.length} ${issues.length === 1 ? singularLabel : pluralLabel}${examples ? ` (e.g. ${examples})` : ""}`,
    );
  };

  addSummary(
    "required class component is missing",
    "required class components are missing",
    validation.missingComponents,
  );
  addSummary(
    "class has no assigned teacher",
    "classes have no assigned teacher",
    validation.unassignedTeachers,
  );
  addSummary(
    "class has an invalid time",
    "classes have invalid times",
    validation.invalidEntries,
  );
  addSummary(
    "teacher time conflict",
    "teacher time conflicts",
    validation.teacherConflicts,
  );
  addSummary(
    "section time conflict",
    "section time conflicts",
    validation.sectionConflicts,
  );
  addSummary(
    "room time conflict",
    "room time conflicts",
    validation.roomConflicts,
  );

  return `Schedule validation failed: ${issueSummaries.join("; ")}.`;
}
