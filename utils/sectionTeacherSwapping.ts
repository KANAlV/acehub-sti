export function getSectionTeacherSwapCohortKey(
  sectionCode: string,
  isShs: boolean,
  programCode?: string | null,
): string | null {
  const normalizedSectionCode = sectionCode
    .trim()
    .toUpperCase()
    .replace(/-SG\d+$/, "");
  const match = normalizedSectionCode.match(/^(.*?)([1-8])(\d{2})$/);
  if (!match || !match[1] || (isShs && match[2] !== "1" && match[2] !== "2")) {
    return null;
  }

  const program = isShs
    ? programCode?.trim().toUpperCase() || match[1]
    : match[1];
  if (!program || (isShs && program === "SHS" && !programCode?.trim())) {
    return null;
  }

  return `${isShs ? "SHS" : "TERTIARY"}|${program}|${match[2]}`;
}
