export function filterCurriculaByProgram<
  T extends { curriculum_version?: string | null },
>(curricula: T[], programCode: string): T[] {
  const normalizedProgramCode = programCode.trim().toUpperCase();
  if (normalizedProgramCode === "ALL") return curricula;
  if (!normalizedProgramCode) return [];

  const programPrefix = `${normalizedProgramCode}-`;
  const crossTrackPrefix = `${programPrefix}CT-`;

  return curricula.filter((curriculum) => {
    const version = curriculum.curriculum_version?.trim().toUpperCase();
    return (
      !!version &&
      version.startsWith(programPrefix) &&
      !version.startsWith(crossTrackPrefix)
    );
  });
}
