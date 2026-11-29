export function getSubjectTimeSlotKey(
  subjectId: string,
  day: string,
  slot: string,
): string {
  return `${subjectId}_${day}_${slot}`;
}

export function getSubjectComponentSlotKey(
  subjectId: string,
  componentType: "LECTURE" | "LABORATORY",
  day: string,
  slot: string,
): string {
  return `${subjectId}_${componentType}_${day}_${slot}`;
}