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
    if (!version?.startsWith(programPrefix)) return false;

    const versionSuffix = version.slice(programPrefix.length);
    return /^\d/.test(versionSuffix) && !version.startsWith(crossTrackPrefix);
  });
}
