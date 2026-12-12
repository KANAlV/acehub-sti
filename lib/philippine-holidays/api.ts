import "server-only";

export interface PhilippineHoliday {
  date: string;
  name: string;
}

const API_REVALIDATE_SECONDS = 60 * 60 * 24;
const API_TIMEOUT_MILLISECONDS = 10_000;
const NAGER_HOLIDAYS_URL = "https://nagerholidays.com/api/v4/Holidays/PH";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isValidHolidayDate(date: unknown, year: number): date is string {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return false;
  }

  const parsedDate = new Date(`${date}T00:00:00.000Z`);
  return (
    parsedDate.getUTCFullYear() === year &&
    parsedDate.toISOString().slice(0, 10) === date
  );
}

export async function getPhilippineHolidays(
  year: number,
): Promise<PhilippineHoliday[]> {
  if (!Number.isInteger(year) || year < 1900 || year > 2100) {
    throw new Error("A valid holiday calendar year is required.");
  }

  const response = await fetch(`${NAGER_HOLIDAYS_URL}/${year}`, {
    headers: { Accept: "application/json" },
    next: { revalidate: API_REVALIDATE_SECONDS },
    signal: AbortSignal.timeout(API_TIMEOUT_MILLISECONDS),
  });
  if (!response.ok) {
    throw new Error(`Nager Holidays API returned ${response.status}.`);
  }

  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error("Nager Holidays API returned an invalid holiday response.");
  }

  const holidays = new Map<string, PhilippineHoliday>();
  for (const record of payload) {
    if (
      !isRecord(record) ||
      record.countryCode !== "PH" ||
      record.nationalHoliday !== true ||
      !Array.isArray(record.holidayTypes) ||
      !record.holidayTypes.some(
        (type) => typeof type === "string" && type.toLowerCase() === "public",
      )
    ) {
      continue;
    }

    if (
      !isValidHolidayDate(record.date, year) ||
      typeof record.name !== "string" ||
      !record.name.trim()
    ) {
      throw new Error("Nager Holidays API returned incomplete holiday data.");
    }

    holidays.set(record.date, { date: record.date, name: record.name.trim() });
  }

  if (holidays.size === 0) {
    throw new Error(
      "Nager Holidays API returned no holidays for the requested year.",
    );
  }

  return Array.from(holidays.values()).sort((first, second) =>
    first.date.localeCompare(second.date),
  );
}

export async function getPhilippineHoliday(
  date: string,
): Promise<PhilippineHoliday | null> {
  const match = /^(\d{4})-\d{2}-\d{2}$/.exec(date);
  if (!match) return null;

  const year = Number(match[1]);
  if (!isValidHolidayDate(date, year)) return null;

  const holidays = await getPhilippineHolidays(year);
  return holidays.find((holiday) => holiday.date === date) ?? null;
}
