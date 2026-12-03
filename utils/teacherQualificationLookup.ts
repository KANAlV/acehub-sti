export function findTeacherQualificationRecord<
  T extends { teacher_id: string },
>(teachers: T[], teacherId: string): T | undefined {
  return teachers.find((teacher) => teacher.teacher_id === teacherId);
}
