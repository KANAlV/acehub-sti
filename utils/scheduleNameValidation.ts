export function getScheduleNameValidationError(
  value: string,
  isAlreadyUsed = false,
): string {
  const trimmed = value.trim();
  if (!trimmed) return "Schedule name is required.";
  if (trimmed.length < 3) {
    return "Schedule name must be at least 3 characters.";
  }
  if (isAlreadyUsed) {
    return "A schedule with this name already exists. Choose a different name.";
  }

  return "";
}
