export interface SectionSubjectOffering<Subject> {
  key: string;
  sectionCode: string;
  subject: Subject;
}

interface TeacherScheduleMeeting {
  day: string;
  startTime: string;
  endTime: string;
  teacherId?: string | null;
}

function parseScheduleTime(value: string): number | null {
  const match = value.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;

  return hours * 60 + minutes;
}

export function getSectionSubjectOfferingKey(
  sectionCode: string,
  subjectId: string,
): string {
  return `${sectionCode}|${subjectId}`;
}

export function getSectionSubjectOfferings<Subject extends { subject_id: string }>(
  assignments: Array<{ sectionCode: string; subjects: Subject[] }>,
): SectionSubjectOffering<Subject>[] {
  const offerings = new Map<string, SectionSubjectOffering<Subject>>();

  for (const assignment of assignments) {
    for (const subject of assignment.subjects) {
      const key = getSectionSubjectOfferingKey(
        assignment.sectionCode,
        subject.subject_id,
      );
      if (!offerings.has(key)) {
        offerings.set(key, {
          key,
          sectionCode: assignment.sectionCode,
          subject,
        });
      }
    }
  }

  return [...offerings.values()];
}

export function rankTeachersByScheduleConflicts<
  Teacher extends { teacher_id: string },
>(
  teachers: readonly Teacher[],
  offeringMeetings: readonly TeacherScheduleMeeting[],
  assignedMeetings: readonly TeacherScheduleMeeting[],
): Teacher[] {
  return teachers
    .map((teacher, index) => {
      const teacherMeetings = assignedMeetings.filter(
        (meeting) => meeting.teacherId === teacher.teacher_id,
      );
      let conflicts = 0;

      for (const offeringMeeting of offeringMeetings) {
        const start = parseScheduleTime(offeringMeeting.startTime);
        const end = parseScheduleTime(offeringMeeting.endTime);
        if (start === null || end === null || end <= start) continue;

        for (const assignedMeeting of teacherMeetings) {
          if (
            offeringMeeting.day.trim().toLowerCase() !==
            assignedMeeting.day.trim().toLowerCase()
          ) {
            continue;
          }

          const assignedStart = parseScheduleTime(assignedMeeting.startTime);
          const assignedEnd = parseScheduleTime(assignedMeeting.endTime);
          if (
            assignedStart !== null &&
            assignedEnd !== null &&
            start < assignedEnd &&
            assignedStart < end
          ) {
            conflicts++;
          }
        }
      }

      return { teacher, index, conflicts };
    })
    .sort(
      (first, second) =>
        first.conflicts - second.conflicts || first.index - second.index,
    )
    .map(({ teacher }) => teacher);
}