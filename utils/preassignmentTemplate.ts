export interface PreassignmentCurriculumSelection {
  curriculumId: string;
  curriculumVersion: string;
  selectedYearLevels: string[];
}

export interface PreassignmentGenerationConfig {
  tertiaryTerm: string;
  shsTerm: string;
  curricula: PreassignmentCurriculumSelection[];
}

export interface TemplateTeacherAssignment {
  teacher_id: string;
  subject_id: string;
}

const allYearLevels = ["1", "2", "3", "4", "11", "12"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function parsePreassignmentGenerationConfig(
  rawConfig: unknown,
): PreassignmentGenerationConfig | null {
  let parsedConfig = rawConfig;
  if (typeof parsedConfig === "string") {
    try {
      parsedConfig = JSON.parse(parsedConfig);
    } catch {
      return null;
    }
  }

  const config = isRecord(parsedConfig) ? parsedConfig : {};
  const rawCurricula = Array.isArray(parsedConfig)
    ? parsedConfig
    : (config.curricula ??
      config.items ??
      config.curriculum_ids ??
      config.curriculum ??
      []);
  if (!Array.isArray(rawCurricula)) return null;

  const curriculaById = new Map<string, PreassignmentCurriculumSelection>();
  for (const rawCurriculum of rawCurricula) {
    const curriculum =
      typeof rawCurriculum === "string"
        ? { curriculum_id: rawCurriculum }
        : isRecord(rawCurriculum)
          ? rawCurriculum
          : null;
    if (!curriculum) continue;

    const curriculumId = curriculum.curriculum_id ?? curriculum.curriculumId;
    if (typeof curriculumId !== "string" || !curriculumId.trim()) continue;

    const curriculumVersion =
      curriculum.curriculum_version ?? curriculum.curriculumVersion;
    const rawYearLevels =
      curriculum.selected_year_levels ?? curriculum.selectedYearLevels;
    const selectedYearLevels = Array.isArray(rawYearLevels)
      ? rawYearLevels
          .map((year) => String(year))
          .filter((year) => allYearLevels.includes(year))
      : allYearLevels;
    const existing = curriculaById.get(curriculumId);
    if (existing) {
      existing.selectedYearLevels = Array.from(
        new Set([...existing.selectedYearLevels, ...selectedYearLevels]),
      );
      continue;
    }

    curriculaById.set(curriculumId, {
      curriculumId,
      curriculumVersion:
        typeof curriculumVersion === "string" ? curriculumVersion : "",
      selectedYearLevels,
    });
  }

  const curricula = Array.from(curriculaById.values()).filter(
    (curriculum) => curriculum.selectedYearLevels.length > 0,
  );
  if (curricula.length === 0) return null;

  return {
    tertiaryTerm:
      typeof config.tertiary_term === "string"
        ? config.tertiary_term
        : "Semester 1",
    shsTerm: typeof config.shs_term === "string" ? config.shs_term : "Term 1",
    curricula,
  };
}

export function buildTemplateTeacherBySubject(
  assignments: TemplateTeacherAssignment[],
): Map<string, string> {
  const teacherBySubject = new Map<string, string>();
  for (const assignment of assignments) {
    const assignedTeacher = teacherBySubject.get(assignment.subject_id);
    if (assignedTeacher && assignedTeacher !== assignment.teacher_id) {
      throw new Error(
        `The selected template assigns subject ${assignment.subject_id} to multiple teachers.`,
      );
    }
    teacherBySubject.set(assignment.subject_id, assignment.teacher_id);
  }
  return teacherBySubject;
}
