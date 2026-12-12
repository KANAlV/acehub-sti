export function normalizeImportKey(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

export function areImportValuesEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (left == null || right == null) return left == null && right == null;

  if (typeof left === "number" || typeof right === "number") {
    const leftNumber = Number(left);
    const rightNumber = Number(right);
    return Number.isFinite(leftNumber) && leftNumber === rightNumber;
  }

  if (typeof left === "string" && typeof right === "string") {
    return left.trim() === right.trim();
  }

  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => areImportValuesEqual(value, right[index]))
    );
  }

  if (typeof left === "object" && typeof right === "object") {
    const leftRecord = left as Record<string, unknown>;
    const rightRecord = right as Record<string, unknown>;
    const leftKeys = Object.keys(leftRecord)
      .filter((key) => leftRecord[key] !== undefined)
      .sort();
    const rightKeys = Object.keys(rightRecord)
      .filter((key) => rightRecord[key] !== undefined)
      .sort();

    return (
      areImportValuesEqual(leftKeys, rightKeys) &&
      leftKeys.every((key) =>
        areImportValuesEqual(leftRecord[key], rightRecord[key]),
      )
    );
  }

  return false;
}

export function areImportStringSetsEqual(
  left: string[],
  right: string[],
): boolean {
  const normalize = (values: string[]) =>
    [...new Set(values.map(normalizeImportKey))].sort();
  return areImportValuesEqual(normalize(left), normalize(right));
}
