import type {
  UnitMultiplierApplyMode,
  UnitMultiplierRecord,
} from "@/app/actions/system";

type SubjectUnits = {
  lecture_units: number;
  lab_units: number;
};

type SectionAssignment<TSubject extends SubjectUnits> = {
  sectionCode: string;
  subjects: TSubject[];
};

export function resolveSingleUnitMultiplierRecord(
  records: readonly UnitMultiplierRecord[],
): UnitMultiplierRecord | null {
  if (records.length > 1) {
    throw new Error(
      `Schedule generation supports one global unit multiplier set; found ${records.length}.`,
    );
  }

  return records[0] ?? null;
}

function getAppliedMultiplier(
  value: number | null,
  mode: UnitMultiplierApplyMode,
  hasCounterpartComponent: boolean,
): number {
  if (mode === "Disabled") return 1;
  if (mode !== "Always" && !hasCounterpartComponent) return 1;
  return value !== null && Number.isFinite(value) && value > 0 ? value : 1;
}

export function applyUnitMultipliersToAssignments<
  TSubject extends SubjectUnits,
  TAssignment extends SectionAssignment<TSubject>,
>(
  assignments: readonly TAssignment[],
  multiplierRecord: UnitMultiplierRecord | null,
  isShs: (assignment: TAssignment) => boolean,
): TAssignment[] {
  return assignments.map((assignment) => {
    const shs = isShs(assignment);
    return {
      ...assignment,
      subjects: assignment.subjects.map((subject) => {
        const hasLecture = subject.lecture_units > 0;
        const hasLab = subject.lab_units > 0;
        const lectureMultiplier = getAppliedMultiplier(
          multiplierRecord
            ? shs
              ? multiplierRecord.shs_lec
              : multiplierRecord.tertiary_lec
            : null,
          multiplierRecord
            ? shs
              ? multiplierRecord.shs_lec_apply
              : multiplierRecord.tertiary_lec_apply
            : "Disabled",
          hasLab,
        );
        const labMultiplier = getAppliedMultiplier(
          multiplierRecord
            ? shs
              ? multiplierRecord.shs_lab
              : multiplierRecord.tertiary_lab
            : null,
          multiplierRecord
            ? shs
              ? multiplierRecord.shs_lab_apply
              : multiplierRecord.tertiary_lab_apply
            : "Disabled",
          hasLecture,
        );

        return {
          ...subject,
          lecture_units: subject.lecture_units * lectureMultiplier,
          lab_units: subject.lab_units * labMultiplier,
        };
      }),
    } as TAssignment;
  });
}
