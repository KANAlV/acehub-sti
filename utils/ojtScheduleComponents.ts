export interface OjtScheduleSubject {
  lecture_units: number;
  lab_units: number;
  lab_type?: string | null;
}

export interface OjtScheduleAssignment<TSubject extends OjtScheduleSubject> {
  subjects: TSubject[];
}

export function excludeOjtLaboratoryComponents<
  TSubject extends OjtScheduleSubject,
  TAssignment extends OjtScheduleAssignment<TSubject>,
>(
  assignments: readonly TAssignment[],
  ojtRoomTypeIds: ReadonlySet<string>,
): TAssignment[] {
  const normalizedOjtRoomTypeIds = new Set(
    [...ojtRoomTypeIds].map((roomTypeId) => roomTypeId.trim().toLowerCase()),
  );

  return assignments.map((assignment) => ({
    ...assignment,
    subjects: assignment.subjects.filter((subject) => {
      const labType = subject.lab_type?.trim().toLowerCase();
      const isOjtLab =
        labType === "ojt" ||
        (labType !== undefined && normalizedOjtRoomTypeIds.has(labType));
      return !isOjtLab;
    }),
  }));
}
