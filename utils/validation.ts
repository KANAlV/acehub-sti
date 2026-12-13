// --- GENERAL FORMAT VALIDATORS ---

export function filterEmail(value: string): string {
  return value
      // Remove all spaces instantly
      .replace(/\s+/g, "")
      // Collapse any consecutive mix of hyphens, underscores, or dots (e.g., "--__--" -> "-")
      .replace(/[-_.]{2,}/g, (match: string): string => match[0])
      // Remove any disallowed characters for email fields (- at end to avoid range interpretation)
      .replace(/[^a-zA-Z0-9@._+\-]/g, "")
      // Remove consecutive spaces into one
      .replace(/\s+/g, " ");
}

/**
 * Strips all non-alphabetic characters (a-zA-Z) and collapse consecutive spaces into one.
 */
export const filterAlpha = (str: string): string =>
    str.replace(/[^a-zA-Z ]/g, "").replace(/\s+/g, " ");

/**
 * Strips all non-alphabetic characters (a-zA-Z) and no spaces.
 */
export const filterAlphaNoSpace = (str: string): string =>
    str.replace(/[^a-zA-Z]/g, "");

/**
 * Strips all non-alphanumeric characters (a-zA-Z0-9).
 */
export const filterAlphanumericNoSpace = (str: string): string =>
    str.replace(/[^a-zA-Z0-9]/g, "").replace(/\s+/g, "");

/**
 * Strips all non-alphanumeric characters (a-zA-Z0-9) and collapse consecutive spaces into one.
 */
export const filterAlphanumeric = (str: string): string =>
    str.replace(/[^a-zA-Z0-9 ]/g, "").replace(/\s+/g, " ");

/**
 * Strips all characters except letters and underscores (a-zA-Z_) and collapse consecutive spaces into one.
 */
export const filterAlphaUnderscore = (str: string): string =>
    str.replace(/[^a-zA-Z_ ]/g, "").replace(/\s+/g, " ");

export const MAQ_QUALIFICATION_MAX_LENGTH = 250;

/** MAQ qualifications allow descriptive text; commas stay reserved as the cluster import delimiter. */
const MAQ_QUALIFICATION_PATTERN =
    /^[a-zA-Z0-9_ ()\-.:&\/\[\]';+=]+$/;

export const filterMAQQualification = (str: string): string =>
    str.replace(/[^a-zA-Z0-9_ ()\-.:&\/\[\]';+=]/g, "").replace(/\s+/g, " ");

export const isValidMAQQualification = (str: string): boolean => {
    const value = str.trim();
    return (
        value.length > 0 &&
        value.length <= MAQ_QUALIFICATION_MAX_LENGTH &&
        MAQ_QUALIFICATION_PATTERN.test(value)
    );
};

/**
 * Strips all non-alphanumeric characters (a-zA-Z0-9) and underscore, and collapse consecutive spaces into one.
 */
export const filterAlphanumericUnderscore = (str: string): string =>
    str.replace(/[^a-zA-Z0-9_ ]/g, "").replace(/\s+/g, " ");

/**
 * Strips characters except letters, hyphens, and spaces, collapses consecutive hyphens into one,
 * and collapses consecutive spaces into one.
 * Ideal for hyphenated names (e.g., "Dela-Cruz").
 */
export const filterAlphaDashSpace = (str: string): string =>
    str
        .replace(/[^a-zA-Z\- ]/g, "")
        .replace(/-{2,}/g, "-")
        .replace(/\s+/g, " ");

const MIDDLE_NAME_PATTERN = /^(?=.*[a-zA-Z].*[a-zA-Z])[a-zA-Z]+(?:[ -][a-zA-Z]+)*$/;

export const isValidMiddleName = (value: string): boolean =>
    typeof value === "string" && MIDDLE_NAME_PATTERN.test(value.trim());

/**
 * Allows alphanumeric characters, spaces, hyphens, and underscores.
 * Collapses consecutive or mixed special characters (e.g., "--", "__", "-_") into a single character.
 */
export const filterAlphanumericDashUnderscore = (str: string): string =>
    str
        .replace(/[^a-zA-Z0-9_\- ]/g, "")
        .replace(/[_-]{2,}/g, (match: string): string => match[0])
        .replace(/\s+/g, " ");

/**
 * Allows alphanumeric characters, spaces, hyphens, commas, and underscores.
 * Collapses consecutive or mixed special characters (e.g., "--", "__", "-_") into a single character.
 */
export const filterAlphanumericDashUnderscoreComma = (str: string): string =>
    str
        .replace(/[^a-zA-Z0-9_,\- ]/g, "")
        .replace(/[,_-]{2,}/g, (match: string): string => match[0])
        .replace(/\s+/g, " ");

const PROGRAM_CODE_PATTERN = /^(?=.*[a-zA-Z])[a-zA-Z0-9 _()\[\]-]+$/;
const PROGRAM_NAME_PATTERN = /^(?=.*\p{L})[\p{L}\p{N} _(),.\[\]:&\/'+-]+$/u;

export const PROGRAM_NAME_MAX_LENGTH = 300;

export const normalizeProgramName = (str: string): string =>
    str
        .normalize("NFC")
        .replace(/[\u2010-\u2015\u2212]/g, "-")
        .replace(/[\u2018\u2019\u201B\u02BC\u2032]/g, "'")
        .replace(/\s+/g, " ");

export const filterProgramCodeName = (str: string): string =>
    str.replace(/[^a-zA-Z0-9 _()\[\]-]/g, "").replace(/\s+/g, " ");

export const filterProgramName = (str: string): string =>
    normalizeProgramName(str)
        .replace(/[^\p{L}\p{N} _(),.\[\]:&\/'+-]/gu, "")
        .replace(/\s+/g, " ");

export const isValidProgramCode = (value: string): boolean =>
    typeof value === "string" && PROGRAM_CODE_PATTERN.test(value.trim());

export const isValidProgramName = (value: string): boolean => {
    if (typeof value !== "string") return false;

    const normalizedValue = normalizeProgramName(value).trim();
    return (
        normalizedValue.length <= PROGRAM_NAME_MAX_LENGTH &&
        PROGRAM_NAME_PATTERN.test(normalizedValue)
    );
};

export const isValidStudentCount = (value: unknown): value is number =>
    typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 500;

export const parseWholeStudentCount = (value: unknown): number | null => {
    if (typeof value === "number") {
        return isValidStudentCount(value) ? value : null;
    }

    if (typeof value !== "string" || !/^\d+$/.test(value.trim())) {
        return null;
    }

    const parsed = Number(value.trim());
    return isValidStudentCount(parsed) ? parsed : null;
};

export const areValidStudentCounts = (students: unknown): boolean => {
    if (students == null) return true;
    if (typeof students !== "object") return false;

    return Object.values(students).every(isValidStudentCount);
};

/**
 * Allows alphanumeric characters, spaces, hyphens, commas, and underscores.
 * Collapses consecutive or mixed special characters (e.g., "--", "__", "-_") into a single character.
 */
export const filterMAQCluster = (str: string): string =>
    str
        .replace(/[^a-zA-Z0-9_,\-()\[\]# ]/g, "")
        .replace(/[()\[\],#_-]{2,}/g, (match: string): string => match[0])
        .replace(/\s+/g, " ");

/**
 * Allows alphanumeric characters, and hyphens.
 * Collapses consecutive hyphens (e.g., "--") into a single character.
 */
export const filterCurricula = (str: string): string =>
    str
        .replace(/[^a-zA-Z0-9\- ]/g, "")
        .replace(/[-]{2,}/g, (match: string): string => match[0])
        .replace(/\s+/g, "");

/**
 * Strips all non-digit characters (0-9).
 * Useful for numeric inputs, system codes, or integer-only fields.
 */
export const filterNumeric = (str: string): string =>
    str.replace(/[^0-9]/g, "");

/**
 * Strips all characters except letters and digits (a-zA-Z0-9), no spaces allowed.
 * Ideal for course codes (e.g. "CS101", "MATH201").
 */
export const filterCourseCode = (str: string): string =>
    str.replace(/[^a-zA-Z0-9]/g, "");

/**
 * Allows letters, digits, spaces, and common course name symbols: hyphens, parentheses,
 * commas, periods, colons, ampersands, forward slashes, apostrophes, and brackets.
 * Collapses consecutive repetitions of any allowed symbol into a single character.
 * Collapses consecutive spaces into one and trims leading/trailing spaces.
 * Ideal for course names (e.g. "Introduction to Computing", "Math - Calculus (1st Semester)", "CS/IT 101", "Rizal's Life").
 */
export const filterCourseName = (str: string): string =>
    str
        .replace(/[^a-zA-Z0-9 ()\-,.:&\/\[\]']/g, "")
        .replace(/[()\-,.:&\/\[\]']{2,}/g, (match: string): string => match[0])
        .replace(/\s+/g, " ")
        .trim();

export const filterSubjectCourseName = (str: string): string =>
    str
        .replace(/[^a-zA-Z0-9 ()\-,.:&\/\[\]']/g, "")
        .replace(/\s+/g, " ")
        .trim();

export const filterCourseNameWithoutTrim = (str: string): string =>
    str
        .replace(/[^a-zA-Z0-9 ()\-,.:&\/\[\]']/g, "")
        .replace(/[()\-,.:&\/\[\]']{2,}/g, (match: string): string => match[0])
        .replace(/\s+/g, " ");

/**
 * Validates a Year/Semester short code format (e.g. "11-1", "1-2", "12-4", "4-2").
 * SHS: year must be 11 or 12, term must be All Year or 1-4.
 * Tertiary: year must be 1, 2, 3, or 4, term must be All Year, 1, or 2.
 * Returns an object with isValid flag and optional error message.
 */
export const validateYearSemester = (value: string): { isValid: boolean; error?: string } => {
    if (!value || !value.trim()) {
        return { isValid: false, error: "Year/Semester is required." };
    }

    // Normalize: remove spaces around the hyphen to handle both "11-1" and "11 - 1" formats
    const normalized = value.trim().replace(/\s*-\s*/g, "-");
    const parts = normalized.split("-");
    if (parts.length !== 2) {
        return { isValid: false, error: `Year/Semester must be in format "year - term" (e.g. 11 - 1, 1 - 2). Got "${value}".` };
    }

    const [yearPart, termPart] = parts;
    const isSHS = ["11", "12"].includes(yearPart);

    // Validate year part
    const validYears = isSHS ? ["11", "12"] : ["1", "2", "3", "4"];
    if (!validYears.includes(yearPart)) {
        return { isValid: false, error: `Invalid year part "${yearPart}". SHS: 11, 12. Tertiary: 1-4.` };
    }

    // Validate term/semester part
    if (isSHS) {
        if (termPart !== "All Year" && !["1", "2", "3", "4"].includes(termPart)) {
            return { isValid: false, error: `SHS year level requires All Year or Term 1-4, but got "${value}".` };
        }
    } else {
        if (termPart !== "All Year" && !["1", "2"].includes(termPart)) {
            return { isValid: false, error: `Tertiary year level requires All Year or Semester 1-2, but got "${value}".` };
        }
    }

    return { isValid: true };
};

/**
 * Converts a Year/Semester short code (e.g. "11-1", "1-2", "11-All Year") to a full display string.
 */
export const formatYearSemester = (value: string): string => {
    if (!value) return "";
    // Normalize: remove spaces around the hyphen for parsing
    const normalized = value.trim().replace(/\s*-\s*/g, "-");
    const parts = normalized.split("-");
    if (parts.length !== 2) return value;

    const [yearPart, termPart] = parts;
    const isSHS = ["11", "12"].includes(yearPart);
    const yearLabel = isSHS ? `SHS ${yearPart}` : `${yearPart === "1" ? "1st" : yearPart === "2" ? "2nd" : yearPart === "3" ? "3rd" : "4th"} Year`;
    const termLabel =
        termPart === "All Year"
            ? termPart
            : isSHS
                ? `Term ${termPart}`
                : `Semester ${termPart}`;
    return `${yearLabel} - ${termLabel}`;
};

/**
 * Parses a full Year/Term string (e.g. "SHS 11 - Term 1", "1st Year - All Year") back to a short code.
 */
export const parseYearSemester = (value: string): string => {
    if (!value) return "";
    // If already in short code format (e.g. "11 - 1" or "11-1"), normalize and return with spaces
    const shortTest = value.trim().replace(/\s*-\s*/g, "-");
    const shortParts = shortTest.split("-");
    if (shortParts.length === 2 && /^\d+$/.test(shortParts[0]) && /^\d+$/.test(shortParts[1])) {
        return `${shortParts[0]} - ${shortParts[1]}`;
    }
    // Full format: "SHS 11 - Term 1", "1st Year - Semester 2", etc.
    const [rawYearPart, rawTermPart] = value.split(" - ");
    let yearNum = (rawYearPart || "").startsWith("SHS ")
        ? (rawYearPart || "").replace("SHS ", "")
        : rawYearPart || "";
    if (yearNum === "Grade 11") yearNum = "11";
    if (yearNum === "Grade 12") yearNum = "12";
    if (yearNum === "1st Year") yearNum = "1";
    if (yearNum === "2nd Year") yearNum = "2";
    if (yearNum === "3rd Year") yearNum = "3";
    if (yearNum === "4th Year") yearNum = "4";
    const termNum = rawTermPart?.startsWith("Term ") ? rawTermPart.replace("Term ", "") : rawTermPart?.startsWith("Semester ") ? rawTermPart.replace("Semester ", "") : rawTermPart || "";
    return `${yearNum} - ${termNum}`;
};

export interface SubjectUnitLimit {
    educationLevel: "SHS" | "Tertiary";
    maxUnits: number;
}

export const getSubjectUnitLimit = (yearTerm?: string | null): SubjectUnitLimit | null => {
    const yearPart = parseYearSemester(yearTerm || "")
        .replace(/\s* -\s*/g, "-")
        .split("-")[0];

    if (["11", "12"].includes(yearPart)) {
        return { educationLevel: "SHS", maxUnits: 18 };
    }
    if (["1", "2", "3", "4"].includes(yearPart)) {
        return { educationLevel: "Tertiary", maxUnits: 5 };
    }
    return null;
};

export const validateSubjectUnitTotal = (
    lectureUnits: number | null | undefined,
    labUnits: number | null | undefined,
    yearTerm?: string | null,
): string | null => {
    const limit = getSubjectUnitLimit(yearTerm);
    if (!limit) return null;

    const lecture = Number(lectureUnits ?? 0);
    const laboratory = Number(labUnits ?? 0);
    if (!Number.isFinite(lecture) || !Number.isFinite(laboratory) || lecture < 0 || laboratory < 0) {
        return "Lecture and laboratory units must be valid non-negative numbers.";
    }

    if (lecture + laboratory > limit.maxUnits) {
        return `The combined lecture and laboratory units cannot exceed ${limit.maxUnits} for ${limit.educationLevel}.`;
    }
    return null;
};