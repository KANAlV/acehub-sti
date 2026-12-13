"use server";
import sql from "@/lib/database";
import { cookies } from "next/headers";
import { LocalTimetableEntry } from "@/components/schedules/ScheduleTimetable";
import { getSuperadminSession } from "@/lib/superadmin-auth";
import { isValidReservationDate } from "@/utils/reservationDates";
import {
  areValidStudentCounts,
  validateSubjectUnitTotal,
  isValidProgramCode,
  isValidProgramName,
} from "@/utils/validation";

/*************
 * DASHBOARD *
 *************/

export async function fetchActiveScheduleName() {
  try {
    const result = await sql`
      SELECT get_active_schedule_name() AS schedule_name;
    `;

    const rows = result as unknown as Array<{ schedule_name: string | null }>;
    const scheduleName = rows[0]?.schedule_name ?? null;

    return {
      success: true,
      data: scheduleName,
    };
  } catch (error: unknown) {
    console.error("Failed to fetch active schedule name:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "An unexpected error occurred.",
    };
  }
}

/** --- Program Heads --- **/

export interface ProgramHeadRecord {
  department: string;
  email: string | null;
  courses: unknown | null;
}

export interface ProgramHeadInput {
  department: string;
  email?: string | null;
  courses?: unknown | null;
}

function serializeProgramHeadCourses(courses: unknown): string | null {
  if (courses == null) return null;

  const serialized = JSON.stringify(courses);
  if (serialized === undefined) {
    throw new Error("Courses must be a valid JSON value.");
  }

  return serialized;
}

export async function fetchProgramHeads(
  limit: number = 10,
  page: number = 1,
  search?: string | null,
): Promise<{
  success: boolean;
  data: ProgramHeadRecord[];
  error?: string;
}> {
  try {
    const safeLimit = Number.isFinite(limit)
      ? Math.max(1, Math.trunc(limit))
      : 10;
    const safePage = Number.isFinite(page) ? Math.max(1, Math.trunc(page)) : 1;
    const offset = (safePage - 1) * safeLimit;
    const searchParam = search?.trim() ? search.trim() : null;

    const data = await sql<ProgramHeadRecord[]>`
      SELECT * FROM public.program_head_read(
        ${safeLimit},
        ${offset},
        ${searchParam}
      );
    `;

    return { success: true, data: [...data] };
  } catch (error) {
    console.error("Failed to fetch program heads:", error);
    return {
      success: false,
      data: [],
      error: (error as Error).message || "Failed to fetch program heads.",
    };
  }
}

export async function fetchProgramHeadsCount(search?: string | null): Promise<{
  success: boolean;
  count: number;
  error?: string;
}> {
  try {
    const searchParam = search?.trim() ? search.trim() : null;
    const [result] = await sql<{ program_head_count: number | string }[]>`
      SELECT public.program_head_count(${searchParam}) AS program_head_count;
    `;

    return { success: true, count: Number(result?.program_head_count ?? 0) };
  } catch (error) {
    console.error("Failed to fetch program head count:", error);
    return {
      success: false,
      count: 0,
      error: (error as Error).message || "Failed to fetch program head count.",
    };
  }
}

export async function fetchProgramHeadDepartments(email: string): Promise<{
  success: boolean;
  data: string[];
  error?: string;
}> {
  try {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      return { success: false, data: [], error: "Email is required." };
    }

    const data = await sql<{ department: string }[]>`
      SELECT DISTINCT BTRIM(ph.department) AS department
      FROM public.program_head AS ph
      WHERE LOWER(BTRIM(COALESCE(ph.email, ''))) = ${normalizedEmail}
      ORDER BY department;
    `;

    return { success: true, data: data.map((row) => row.department) };
  } catch (error) {
    console.error("Failed to fetch Program Head departments:", error);
    return {
      success: false,
      data: [],
      error:
        (error as Error).message || "Failed to fetch Program Head departments.",
    };
  }
}

export async function createProgramHead(input: ProgramHeadInput): Promise<{
  success: boolean;
  data?: ProgramHeadRecord;
  error?: string;
}> {
  try {
    const [data] = await sql<ProgramHeadRecord[]>`
      SELECT * FROM public.program_head_create(
        ${input.department},
        ${input.email ?? null},
        ${serializeProgramHeadCourses(input.courses)}::jsonb
      );
    `;

    if (!data)
      return { success: false, error: "Program head was not created." };
    return { success: true, data };
  } catch (error) {
    console.error("Failed to create program head:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create program head.",
    };
  }
}

export async function updateProgramHead(
  currentDepartment: string,
  input: ProgramHeadInput,
): Promise<{
  success: boolean;
  data?: ProgramHeadRecord;
  error?: string;
}> {
  try {
    const [data] = await sql<ProgramHeadRecord[]>`
      SELECT * FROM public.program_head_update(
        ${currentDepartment},
        ${input.department},
        ${input.email ?? null},
        ${serializeProgramHeadCourses(input.courses)}::jsonb
      );
    `;

    if (!data) {
      const [createdData] = await sql<ProgramHeadRecord[]>`
        SELECT * FROM public.program_head_create(
          ${input.department},
          ${input.email ?? null},
          ${serializeProgramHeadCourses(input.courses)}::jsonb
        );
      `;

      if (!createdData) {
        return { success: false, error: "Program head could not be created." };
      }

      return { success: true, data: createdData };
    }

    return { success: true, data };
  } catch (error) {
    console.error("Failed to update program head:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to update program head.",
    };
  }
}

export async function deleteProgramHead(department: string): Promise<{
  success: boolean;
  data?: ProgramHeadRecord;
  error?: string;
}> {
  try {
    const [data] = await sql<ProgramHeadRecord[]>`
      SELECT * FROM public.program_head_delete(${department});
    `;

    if (!data) return { success: false, error: "Program head was not found." };
    return { success: true, data };
  } catch (error) {
    console.error("Failed to delete program head:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to delete program head.",
    };
  }
}

/*************
 * TIMETABLE *
 *************/

export interface TimetableEntryRecord {
  schedule_entry_id: string;
  schedule_id: string;
  subject_id: string;
  teacher_id: string;
  room_id: string;
  section: string;
  day: string;
  start_time: number;
  end_time: number;
  course_code: string;
  course_name: string;
  lecture_units: number;
  lab_units: number;
  teacher_name: string;
  teacher_code: string;
  room_name: string;
  type: string;
}

export async function fetchTimetableEntriesByScheduleId(
  scheduleId: string,
): Promise<{
  success: boolean;
  data?: TimetableEntryRecord[];
  error?: string;
}> {
  try {
    const result = await sql`
      SELECT * FROM get_timetable_entries_by_schedule_id(${scheduleId}::uuid);
    `;

    const rawRows = result as unknown as Array<Record<string, unknown>>;
    const data: TimetableEntryRecord[] = rawRows.map((row) => ({
      schedule_entry_id: String(row.schedule_entry_id),
      schedule_id: String(row.schedule_id),
      subject_id: String(row.subject_id ?? ""),
      teacher_id: String(row.teacher_id ?? ""),
      room_id: String(row.room_id ?? ""),
      section: String(row.section ?? ""),
      day: String(row.day ?? ""),
      start_time: Number(row.start_time) || 0,
      end_time: Number(row.end_time) || 0,
      course_code: String(row.course_code ?? ""),
      course_name: String(row.course_name ?? ""),
      lecture_units: Number(row.lecture_units) || 0,
      lab_units: Number(row.lab_units) || 0,
      teacher_name: String(row.teacher_name ?? ""),
      teacher_code: String(row.teacher_code ?? ""),
      room_name: String(row.room_name ?? ""),
      type: String(row.type ?? ""),
    }));

    return { success: true, data };
  } catch (error) {
    console.error("Failed to fetch timetable entries by schedule ID:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch timetable entries.",
      data: [],
    };
  }
}

export interface SubjectUnitsRecord {
  subject_id: string;
  lecture_units: number;
  lab_units: number;
  lab_type: string;
}

export async function fetchSubjectsUnitsByIds(subjectIds: string[]): Promise<{
  success: boolean;
  data?: SubjectUnitsRecord[];
  error?: string;
}> {
  try {
    const result = await sql<SubjectUnitsRecord[]>`
      SELECT * FROM get_subjects_units_by_ids(${subjectIds}::uuid[]);
    `;

    const data: SubjectUnitsRecord[] = result.map((row) => ({
      subject_id: String(row.subject_id),
      lecture_units: Number(row.lecture_units) || 0,
      lab_units: Number(row.lab_units) || 0,
      lab_type: String(row.lab_type) || "",
    }));

    return { success: true, data };
  } catch (error) {
    console.error("Failed to fetch subject units by IDs:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch subject units.",
      data: [],
    };
  }
}

export async function fetchSubjectRequirementById(subjectId: string): Promise<{
  success: boolean;
  data: SubjectRequirementRecord | null;
  error?: string;
}> {
  try {
    const result = await sql`
      SELECT * FROM subject_requirement_by_id(${subjectId})
    `;

    if (!result || result.length === 0) {
      return { success: true, data: null };
    }

    return { success: true, data: result[0] as SubjectRequirementRecord };
  } catch (error) {
    console.error("Failed to fetch subject requirement by ID:", error);
    return {
      success: false,
      data: null,
      error: (error as Error).message || "Failed to fetch subject requirement.",
    };
  }
}

export async function fetchSubjectRequirementByCode(
  courseCode: string,
): Promise<{
  success: boolean;
  data: SubjectRequirementRecord | null;
  error?: string;
}> {
  try {
    const result = await sql`
      SELECT * FROM subject_requirements
      WHERE course_code = ${courseCode}
      LIMIT 1
    `;

    if (!result || result.length === 0) {
      return { success: true, data: null };
    }

    return { success: true, data: result[0] as SubjectRequirementRecord };
  } catch (error) {
    console.error("Failed to fetch subject requirement by code:", error);
    return {
      success: false,
      data: null,
      error: (error as Error).message || "Failed to fetch subject requirement.",
    };
  }
}

export async function saveScheduleEntries(
  scheduleId: string,
  entries: LocalTimetableEntry[],
): Promise<{ success: boolean; error?: string }> {
  try {
    const formattedEntries = entries.map((e) => ({
      schedule_entry_id: e.schedule_entry_id,
      subject_id: e.subject_id || null,
      teacher_id: e.teacher_id || null,
      room_id: e.room_id || null,
      section: e.section || "",
      day: e.day || "",
      start_time: e.start_time || 0,
      end_time: e.end_time || 0,
      type: e.type || "Lecture",
    }));

    await createLog(
      "",
      "UPDATE",
      `Updated timetable entries for schedule ID: ${scheduleId}`,
    );

    // Use sql.json() if your driver supports it, or pass as standard JSON parameter string
    await sql`
      SELECT save_schedule_entries_bulk(
               ${scheduleId}::UUID,
               ${sql.json(formattedEntries)}
             )
    `;

    return { success: true };
  } catch (err) {
    console.error("Failed to save schedule entries:", err);
    return {
      success: false,
      error: (err as Error).message || "Failed to persist timetable entries.",
    };
  }
}

/*************
 * SCHEDULES *
 *************/
export interface SubjectRequirementRecord {
  subject_id: string;
  curriculum: string | null;
  program_code: string | null;
  course_code: string;
  course_name: string;
  lecture_units: number;
  lab_units: number;
  lab_type: string | null;
  year_term: string | null;
  required_aqs: string[];
  department?: string | null;
}
export interface ScheduleEntryPayload {
  subject_id: string;
  teacher_id: string;
  room_id: string;
  section: string;
  day: string;
  start_time: number;
  end_time: number;
}
export interface SaveSchedulePayload {
  scheduleName: string;
  generationConfig?: Record<string, unknown>;
  entries: ScheduleEntryPayload[];
}
export interface SaveScheduleResult {
  success: boolean;
  scheduleId?: string;
  insertedCount?: number;
  error?: string;
}
interface DatabaseScheduleResponse {
  schedule_id: string;
  schedule_name: string;
  generation_config: Record<string, unknown> | null;
  created_at: string;
  entries_inserted: number;
}
export interface TeacherAqItem {
  aq_id: string;
  aq: string | null;
  contents: Record<string, unknown> | null;
  approved: string | null;
}

export interface TeacherFcceItem {
  fcce_id: string;
  course_name: string | null;
  pass: boolean | null;
  ay_sem: string | null;
  archived: boolean | null;
}
export interface TeacherWithAqFcceAndPreferences {
  teacher_id: string;
  pscs_id: string | null;
  email: string | null;
  full_name: string;
  teacher_code: string | null;
  department: string | null;
  employment_type: string | null;
  status: string | null;
  preferences: TeacherPreferences;
  aqs: TeacherAqItem[];
  fcces: TeacherFcceItem[];
}

export interface FetchTeachersWithAqFcceAndPreferencesResponse {
  success: boolean;
  data: TeacherWithAqFcceAndPreferences[];
  error?: string;
}

export async function fetchTeachersWithAqFcceAndPreferences(
  search: string | null = null,
): Promise<FetchTeachersWithAqFcceAndPreferencesResponse> {
  try {
    const cleanSearch = search?.trim() ? search.trim() : null;

    // Fetch without strict type hint so JSONB columns are returned as raw values
    const rowsRaw = await sql<Record<string, unknown>[]>`
      SELECT
        teacher_id,
        pscs_id,
        email,
        full_name,
        teacher_code,
        department,
        employment_type,
        status,
        preferences,
        aqs,
        fcces
      FROM teachers_with_aq_fcce_and_preferences_read(
        ${cleanSearch}
      );
    `;

    // Helper: convert numeric-keyed objects (from PostgreSQL JSONB arrays) to proper arrays
    function normalizeArray(value: unknown): unknown {
      if (Array.isArray(value)) return value;
      if (value !== null && typeof value === "object") {
        const obj = value as Record<string, unknown>;
        const keys = Object.keys(obj);
        // Check if all keys are numeric indices
        const isNumericArray =
          keys.length > 0 && keys.every((k) => /^\d+$/.test(k));
        if (isNumericArray) {
          const maxIdx = Math.max(...keys.map((k) => parseInt(k, 10)));
          const arr: unknown[] = new Array(maxIdx + 1);
          for (const k of keys) {
            arr[parseInt(k, 10)] = normalizeArray(obj[k]);
          }
          return arr;
        }
        // Recursively normalize nested objects
        const result: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(obj)) {
          result[k] = normalizeArray(v);
        }
        return result;
      }
      return value;
    }

    // Helper: safely parse JSON string, handling double-quoted strings from PostgreSQL JSONB
    function safeJsonParse(value: unknown): unknown {
      if (typeof value === "string") {
        // Check if it's a double-quoted string (e.g. "\"{}\"")
        if (value.startsWith('"') && value.endsWith('"')) {
          try {
            // First unquote
            const unquoted = JSON.parse(value);
            if (typeof unquoted === "string") {
              // Second parse for the inner JSON
              return JSON.parse(unquoted);
            }
            return unquoted;
          } catch {
            // If it fails, try parsing the raw string directly
          }
        }
        try {
          return JSON.parse(value);
        } catch {
          return value;
        }
      }
      return value;
    }

    // Return raw rows - frontend will handle all JSON parsing for consistency
    const parsedRows: TeacherWithAqFcceAndPreferences[] = (rowsRaw ?? []).map(
      (row) => {
        // Return preferences as raw value for frontend to parse
        const prefsRaw = row.preferences;
        let prefs: TeacherPreferences = {
          preferred_rooms: [],
          preferred_times: [],
          preferred_year: [],
          preferred_subjects: [],
        };

        // Try to parse preferences
        const parsedPrefs = safeJsonParse(prefsRaw);
        if (
          typeof parsedPrefs === "object" &&
          parsedPrefs !== null &&
          !Array.isArray(parsedPrefs)
        ) {
          const prefsObj = parsedPrefs as Record<string, unknown>;
          prefs = {
            preferred_rooms:
              (normalizeArray(prefsObj.preferred_rooms) as string[]) || [],
            preferred_times:
              (normalizeArray(prefsObj.preferred_times) as TimePreference[]) ||
              [],
            preferred_year:
              (normalizeArray(prefsObj.preferred_year) as string[]) || [],
            preferred_subjects:
              (normalizeArray(prefsObj.preferred_subjects) as string[]) || [],
          };
        }

        // Parse aqs
        const aqsRaw = row.aqs;
        let aqs: TeacherAqItem[] = [];
        const parsedAqs = safeJsonParse(aqsRaw);
        if (Array.isArray(parsedAqs)) {
          aqs = parsedAqs as TeacherAqItem[];
        } else if (typeof parsedAqs === "object" && parsedAqs !== null) {
          aqs = (normalizeArray(parsedAqs) as TeacherAqItem[]) || [];
        }

        // Parse fcces
        const fccesRaw = row.fcces;
        let fcces: TeacherFcceItem[] = [];
        const parsedFcces = safeJsonParse(fccesRaw);
        if (Array.isArray(parsedFcces)) {
          fcces = parsedFcces as TeacherFcceItem[];
        } else if (typeof parsedFcces === "object" && parsedFcces !== null) {
          fcces = (normalizeArray(parsedFcces) as TeacherFcceItem[]) || [];
        }

        return {
          teacher_id: String(row.teacher_id || ""),
          pscs_id: row.pscs_id ? String(row.pscs_id) : null,
          email: row.email ? String(row.email) : null,
          full_name: String(row.full_name || ""),
          teacher_code: row.teacher_code ? String(row.teacher_code) : null,
          department: row.department ? String(row.department) : null,
          employment_type: row.employment_type
            ? String(row.employment_type)
            : null,
          status: row.status ? String(row.status) : null,
          preferences: prefs,
          aqs,
          fcces,
        };
      },
    );

    return {
      success: true,
      data: parsedRows,
    };
  } catch (error) {
    console.error(
      "Failed to fetch teachers with AQ, FCCE, and preferences:",
      error,
    );
    return {
      success: false,
      data: [],
      error: (error as Error).message || "Failed to fetch teachers.",
    };
  }
}

/* READ */
export async function fetchSchedules(params: {
  search?: string | null;
  sortBy?: string;
  sortDir?: "ASC" | "DESC";
  page?: number;
  limit?: number;
}) {
  const {
    search = null,
    sortBy = "schedule_name",
    sortDir = "ASC",
    page = 1,
    limit = 10,
  } = params;

  const offset = limit > 0 ? (page - 1) * limit : 0;

  try {
    const data = await sql`
      SELECT * FROM schedules_read(
        ${search || null},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
      )
    `;

    // Parse generation_config if it's returned as a string
    const parsedData = (data || []).map((row: Record<string, unknown>) => {
      if (typeof row.generation_config === "string") {
        try {
          return {
            ...row,
            generation_config: JSON.parse(row.generation_config),
          };
        } catch {
          return row;
        }
      }
      return row;
    });

    return {
      success: true,
      data: parsedData,
    };
  } catch (error) {
    console.error("Failed to fetch schedules:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch schedules.",
      data: [],
    };
  }
}

export async function checkScheduleNameAvailability(scheduleName: string) {
  const trimmedName = scheduleName.trim();
  if (!trimmedName) return { success: true, data: false };

  try {
    const result = await sql`
      SELECT EXISTS (
        SELECT 1 FROM schedules WHERE schedule_name = ${trimmedName}
      ) AS is_taken;
    `;
    const rows = result as unknown as Array<{ is_taken: boolean }>;

    return { success: true, data: Boolean(rows[0]?.is_taken) };
  } catch (error) {
    console.error("Failed to check schedule name availability:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Failed to check schedule name.",
      data: false,
    };
  }
}

/* --- AUTO-GENERATE SCHED FETCH FUNCTIONS --- */
export interface RoomForGeneration {
  room_id: string;
  room_name: string | null;
  room_type: string | null;
  floor_level: number | null;
}

/* Rooms */
export async function fetchLecRoomID() {
  try {
    const res = await sql`Select * FROM get_lecture_room_id()`;

    return {
      success: true,
      data: res,
    };
  } catch (error) {
    console.error("Fetching room id Error:", error);
    return {
      success: false,
      data: [],
      error: (error as Error).message || "Failed to fetch Lecture Room ID",
    };
  }
}

export async function getRoomsForGeneration(): Promise<{
  success: boolean;
  data: RoomForGeneration[];
  error?: string;
}> {
  try {
    const data = await sql`
      SELECT * FROM get_rooms_for_generation();
    `;

    return {
      success: true,
      data: (data as unknown as RoomForGeneration[]) || [],
    };
  } catch (error) {
    console.error("Detailed getRoomsForGeneration Error:", error);
    return {
      success: false,
      data: [],
      error:
        (error as Error).message || "Failed to fetch rooms for generation.",
    };
  }
}

/* Subjects */
export async function fetchSubjectRequirements(
  curricula: string[] | null,
): Promise<{
  success: boolean;
  data: SubjectRequirementRecord[];
  error?: string;
}> {
  try {
    // Format parameters
    const formattedCurricula =
      curricula && curricula.length > 0 ? curricula : null;

    const data = await sql`
      SELECT * FROM subject_requirements_read(
        ${formattedCurricula}::TEXT[]
      );
    `;

    return {
      success: true,
      data: (data as unknown as SubjectRequirementRecord[]) || [],
    };
  } catch (error) {
    console.error("Detailed fetchSubjectRequirements Error:", error);
    return {
      success: false,
      data: [],
      error:
        (error as Error).message || "Failed to fetch subject requirements.",
    };
  }
}

export async function fetchSubjectRequirementsByDepartment(
  curricula: string[] | null,
): Promise<{
  success: boolean;
  data: SubjectRequirementRecord[];
  error?: string;
}> {
  try {
    // Format parameters
    const formattedCurricula =
      curricula && curricula.length > 0 ? curricula : null;

    const data = await sql`
      SELECT * FROM subjects_dept_requirements_read(
        ${formattedCurricula}::TEXT[]
      )
    `;

    return {
      success: true,
      data: (data as unknown as SubjectRequirementRecord[]) || [],
    };
  } catch (error) {
    console.error(
      "Detailed fetchSubjectRequirementsByDepartment Error:",
      error,
    );
    return {
      success: false,
      data: [],
      error:
        (error as Error).message || "Failed to fetch subject requirements.",
    };
  }
}

// Teachers
export async function getTeachersWithAqAndFcce(params: {
  search?: string | null;
}) {
  const { search = null } = params;

  try {
    const data = await sql`
      SELECT * FROM teachers_with_aq_and_fcce_read(
        ${search || null}
      );
    `;
    return { success: true, data: data || [] };
  } catch (error) {
    console.error("Failed to fetch teachers with AQ and FCCE:", error);
    return {
      success: false,
      error:
        (error as Error).message || "Failed to fetch teacher qualifications.",
      data: [],
    };
  }
}

/** --- POST GENERATED SCHEDULE --- **/

export async function saveGeneratedSchedule(payload: {
  scheduleName: string;
  generationConfig: { description: string };
  entries: {
    subject_id: string | null;
    teacher_id: string | null;
    room_id: string | null;
    section: string;
    day: string;
    start_time: number;
    end_time: number;
    type: string;
  }[];
}): Promise<SaveScheduleResult> {
  try {
    const { scheduleName, generationConfig, entries } = payload;

    const safeEntries = Array.isArray(entries) ? entries : [];

    const result = await sql`
      SELECT * FROM create_schedule_with_entries(
          ${scheduleName},
          ${generationConfig ? JSON.stringify(generationConfig) : null}::jsonb,
          ${sql.json(safeEntries)}
                    );
    `;

    const rows = result as unknown as DatabaseScheduleResponse[];
    const row = rows[0];

    if (!row) {
      throw new Error(
        "No response returned from schedule creation transaction.",
      );
    }

    await createLog(
      null,
      "create_schedule",
      `schedule_name: '${scheduleName}'`,
    );

    return {
      success: true,
      scheduleId: row.schedule_id,
      insertedCount: row.entries_inserted,
    };
  } catch (error: unknown) {
    console.error("Failed to save generated schedule transaction:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Failed to save generated schedule transaction.",
    };
  }
}

export async function deleteScheduleUsingID(schedule_id: string) {
  try {
    const result = await sql`
      SELECT delete_schedule(${schedule_id});
    `;

    await createLog(null, "delete_schedule", schedule_id);
    return {
      success: true,
    };
  } catch (error: unknown) {
    console.error("Failed to delete schedule name:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "An unexpected error occurred.",
    };
  }
}

/*********************
 * SCHEDULES SUMMARY *
 *********************/

export interface ScheduleByNameRecord {
  schedule_id: string;
  schedule_name: string;
  created_at: string;
  is_active: boolean;
}
export interface ScheduleEntriesSummaryRecord {
  total_entries: number;
  active_teachers: number;
  subjects: number;
  total_units: number;
}
export interface ScheduleDetailedSummaryRecord {
  daily_avg: number;
  avg_class_dur: number;
  no_teacher: number;
  no_room: number;
}
export interface ScheduleUsageSummaryRecord {
  used_rooms: number;
  max_rooms: number;
  active_teachers: number;
  max_teachers: number;
  sections: number;
}
export interface TeacherMetricRecord {
  teacher_id: string;
  name: string;
  id_number: string;
  code: string;
  status: string;
  current_units: number;
  max_units: number;
  absolute_max: number;
  available: number;
  utilization: number;
}
export interface ScheduleTeacherMetricsSummaryRow extends TeacherMetricRecord {
  overloaded: number;
  on_leave_count: number;
}
export interface ScheduleTeacherMetricsData {
  overloaded: number;
  on_leave_count: number;
  teachers: TeacherMetricRecord[];
}
export interface ScheduleConflictsCount {
  teacher_conflicts: number;
  room_conflicts: number;
  section_conflicts: number;
  total_conflicts: number;
}
export interface FetchScheduleConflictsCountResponse {
  success: boolean;
  data: ScheduleConflictsCount;
  error?: string;
}

export async function fetchScheduleConflictsCount(
  scheduleId: string,
): Promise<FetchScheduleConflictsCountResponse> {
  try {
    const [row] = await sql<ScheduleConflictsCount[]>`
      SELECT
        teacher_conflicts,
        room_conflicts,
        section_conflicts,
        total_conflicts
      FROM get_schedule_conflicts_count(${scheduleId}::UUID);
    `;

    return {
      success: true,
      data: {
        teacher_conflicts: Number(row?.teacher_conflicts ?? 0),
        room_conflicts: Number(row?.room_conflicts ?? 0),
        section_conflicts: Number(row?.section_conflicts ?? 0),
        total_conflicts: Number(row?.total_conflicts ?? 0),
      },
    };
  } catch (error) {
    console.error("Failed to fetch schedule conflicts count:", error);
    return {
      success: false,
      data: {
        teacher_conflicts: 0,
        room_conflicts: 0,
        section_conflicts: 0,
        total_conflicts: 0,
      },
      error: (error as Error).message || "Failed to count schedule conflicts.",
    };
  }
}

export async function fetchScheduleByName(scheduleName: string) {
  try {
    const result = await sql`
      SELECT * FROM get_schedule_by_name(${scheduleName});
    `;

    const rows = result as unknown as ScheduleByNameRecord[];

    if (!rows || rows.length === 0) {
      return { success: false, error: "Schedule not found." };
    }

    return { success: true, data: rows[0] };
  } catch (error: unknown) {
    console.error("Failed to fetch schedule by name:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "An unexpected error occurred.",
    };
  }
}

export async function fetchScheduleEntriesSummary(scheduleId: string) {
  try {
    const result = await sql`
      SELECT * FROM get_schedule_summary(${scheduleId});
    `;

    const rows = result as unknown as ScheduleEntriesSummaryRecord[];

    if (!rows || rows.length === 0) {
      return { success: false, error: "Schedule summary not found." };
    }

    return {
      success: true,
      data: rows[0],
    };
  } catch (error: unknown) {
    console.error("Failed to fetch schedule summary:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "An unexpected error occurred.",
    };
  }
}

export async function fetchScheduleDetailedSummary(scheduleId: string) {
  try {
    const result = await sql`
      SELECT * FROM get_schedule_detailed_summary(${scheduleId});
    `;

    const rows = result as unknown as ScheduleDetailedSummaryRecord[];

    if (!rows || rows.length === 0) {
      return { success: false, error: "Detailed schedule summary not found." };
    }

    return {
      success: true,
      data: rows[0],
    };
  } catch (error: unknown) {
    console.error("Failed to fetch detailed schedule summary:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "An unexpected error occurred.",
    };
  }
}

export async function fetchScheduleUsageSummary(scheduleId: string) {
  try {
    const result = await sql`
      SELECT * FROM get_schedule_usage_summary(${scheduleId});
    `;

    const rows = result as unknown as ScheduleUsageSummaryRecord[];

    if (!rows || rows.length === 0) {
      return { success: false, error: "Schedule usage summary not found." };
    }

    return {
      success: true,
      data: rows[0],
    };
  } catch (error: unknown) {
    console.error("Failed to fetch schedule usage summary:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "An unexpected error occurred.",
    };
  }
}

export async function fetchScheduleTeacherMetricsSummary(scheduleId: string) {
  try {
    const result = await sql`
      SELECT * FROM get_schedule_teacher_metrics_summary(${scheduleId});
    `;

    const rows = result as unknown as ScheduleTeacherMetricsSummaryRow[];

    if (!rows || rows.length === 0) {
      return {
        success: true,
        data: {
          overloaded: 0,
          on_leave_count: 0,
          teachers: [],
        },
      };
    }

    // Extract summary counts from the first row safely
    const overloaded = rows[0].overloaded ?? 0;
    const onLeaveCount = rows[0].on_leave_count ?? 0;

    // Map all rows into the teacher card array format
    const teachers: TeacherMetricRecord[] = rows.map((row) => ({
      teacher_id: row.teacher_id,
      name: row.name,
      id_number: row.id_number,
      code: row.code,
      status: row.status,
      current_units: Number(row.current_units),
      max_units: Number(row.max_units),
      absolute_max: Number(row.absolute_max),
      available: Number(row.available),
      utilization: Number(row.utilization),
    }));

    return {
      success: true,
      data: {
        overloaded,
        on_leave_count: onLeaveCount,
        teachers,
      },
    };
  } catch (error: unknown) {
    console.error("Failed to fetch schedule teacher metrics summary:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "An unexpected error occurred.",
    };
  }
}

// UPDATE DISPLAYED SCHEDULE
export async function updateActiveSchedule(scheduleId: string | null) {
  try {
    await sql`
      SELECT update_active_schedule(${scheduleId});
    `;

    await createLog(
      "",
      "update_active_schedule",
      `scheduleId: '${scheduleId}'`,
    );
    return {
      success: true,
      message: "Active schedule successfully updated.",
    };
  } catch (error: unknown) {
    console.error("Failed to update active schedule:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "An unexpected error occurred.",
    };
  }
}

/****************************
 * SCHEDULES TEACHER TABLE  *
 ****************************/

export type TeacherMetricRow = {
  teacher_id: string;
  name: string;
  id_number: string;
  code: string;
  status: string;
  department: string;
  employment_type: string;
  current_units: number;
  max_units: number;
  absolute_max: number;
  available: number;
  utilization: number;
};

/**
 * 1. Fetch global summary metrics (overloaded, on leave, total teachers, and active count) for a schedule.
 */
export async function fetchScheduleTeacherMetricsComputation(
  scheduleId: string,
): Promise<{
  success: boolean;
  data?: {
    overloaded: number;
    on_leave_count: number;
    total_teachers: number;
    active_count: number;
  };
  error?: string;
}> {
  try {
    const result = await sql`
      SELECT * FROM get_schedule_teacher_metrics_computation(${scheduleId}::uuid)
    `;

    const rawRows = result as unknown as Array<Record<string, unknown>>;
    const row = rawRows && rawRows.length > 0 ? rawRows[0] : {};

    const metrics = {
      overloaded: Number(row.overloaded) || 0,
      on_leave_count: Number(row.on_leave_count) || 0,
      total_teachers: Number(row.total_teachers) || 0,
      active_count: Number(row.active_count) || 0,
    };

    return { success: true, data: metrics };
  } catch (error) {
    console.error(
      "Failed to fetch schedule teacher metrics computation:",
      error,
    );
    return {
      success: false,
      error:
        (error as Error).message ||
        "Failed to fetch schedule teacher metrics computation.",
    };
  }
}

/**
 * 2. Fetch paginated and filtered teacher rows with individual load metrics for a specific schedule.
 */
export async function fetchScheduleTeacherMetricsTable(params: {
  scheduleId: string;
  search?: string | null;
  status?: string;
  department?: string;
  employmentType?: string;
  sortBy?: string;
  sortDir?: string;
  limit?: number;
  offset?: number;
}): Promise<{
  success: boolean;
  data?: TeacherMetricRow[];
  error?: string;
}> {
  try {
    const {
      scheduleId,
      search = null,
      status = "All Active & On Leave",
      department = "All Departments",
      employmentType = "All",
      sortBy = "surname",
      sortDir = "ASC",
      limit = 10,
      offset = 0,
    } = params;

    const result = await sql`
      SELECT * FROM get_schedule_teacher_metrics_table(
        ${scheduleId}::uuid,
        ${search},
        ${status},
        ${department},
        ${employmentType},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
      )
    `;

    const rawRows = result as unknown as Array<Record<string, unknown>>;
    const data: TeacherMetricRow[] = rawRows.map((row) => ({
      teacher_id: String(row.teacher_id),
      name: String(row.name ?? ""),
      id_number: String(row.id_number ?? ""),
      code: String(row.code ?? ""),
      department: String(row.department ?? ""),
      status: String(row.status ?? ""),
      employment_type: String(row.employment_type ?? ""),
      current_units: Number(row.current_units) || 0,
      max_units: Number(row.max_units) || 0,
      absolute_max: Number(row.absolute_max) || 0,
      available: Number(row.available) || 0,
      utilization: Number(row.utilization) || 0,
    }));

    return { success: true, data };
  } catch (error) {
    console.error("Failed to fetch schedule teacher metrics table:", error);
    return {
      success: false,
      error:
        (error as Error).message ||
        "Failed to fetch schedule teacher metrics table.",
    };
  }
}

export async function fetchScheduleTeacherMetricsCount(params: {
  scheduleId: string;
  search?: string | null;
  status?: string;
  department?: string;
  employmentType?: string;
}): Promise<{
  success: boolean;
  count: number;
  error?: string;
}> {
  try {
    const {
      scheduleId,
      search = null,
      status = "All Active & On Leave",
      department = "All Departments",
      employmentType = "All",
    } = params;

    const result = await sql`
      SELECT get_schedule_teacher_metrics_count(
        ${scheduleId}::uuid,
        ${search},
        ${status},
        ${department},
        ${employmentType}
      ) AS count
    `;

    const rawRows = result as unknown as Array<Record<string, unknown>>;
    const count =
      rawRows && rawRows.length > 0 ? Number(rawRows[0].count) || 0 : 0;

    return { success: true, count };
  } catch (error) {
    console.error("Failed to fetch schedule teacher metrics count:", error);
    return {
      success: false,
      count: 0,
      error:
        (error as Error).message ||
        "Failed to fetch schedule teacher metrics count.",
    };
  }
}

/*****************************
 * SCHEDULES TEACHER PROFILE *
 *****************************/
export interface TeacherDetailedInfo {
  name: string;
  pscs_id: string;
  teacher_code: string;
  employment_type: string;
  current_units: number;
  max_units: number;
  absolute_max: number;
  remaining_units: number;
  unique_subjects: number;
  prep_limit: number;
  prep_utilization: number;
  utilization_rate: number;
  load_status: string;
}

export interface TeacherScheduleEntryRow {
  day: string;
  subject_id: string;
  subject_name: string;
  start_time: string;
  end_time: string;
  room_name: string;
  section: string;
  units: number;
  code: string;
}

export async function fetchTeacherDetailedMetrics(
  scheduleName: string,
  pscsId: string,
): Promise<{
  success: boolean;
  teacher?: TeacherDetailedInfo;
  entries?: TeacherScheduleEntryRow[];
  error?: string;
}> {
  try {
    // Fetch info and entries concurrently using non-prepared raw execution to clear cached plan issues
    const [infoRows, entryRows] = await Promise.all([
      sql`SELECT * FROM get_teacher_schedule_info(${scheduleName}, ${pscsId})`,
      sql`SELECT * FROM get_teacher_schedule_entries(${scheduleName}, ${pscsId})`,
    ]);

    const rawTeacher = (infoRows as unknown as Record<string, unknown>[])[0];
    if (!rawTeacher) {
      return { success: false, error: "Teacher details not found." };
    }

    const teacher: TeacherDetailedInfo = {
      name: String(rawTeacher.name ?? ""),
      pscs_id: String(rawTeacher.pscs_id ?? ""),
      teacher_code: String(rawTeacher.teacher_code ?? ""),
      employment_type: String(rawTeacher.employment_type ?? ""),
      current_units: Number(rawTeacher.current_units) || 0,
      max_units: Number(rawTeacher.max_units) || 0,
      absolute_max: Number(rawTeacher.absolute_max) || 0,
      remaining_units: Number(rawTeacher.remaining_units) || 0,
      unique_subjects: Number(rawTeacher.unique_subjects) || 0,
      prep_limit: Number(rawTeacher.prep_limit) || 0,
      prep_utilization: Number(rawTeacher.prep_utilization) || 0,
      utilization_rate: Number(rawTeacher.utilization_rate) || 0,
      load_status: String(rawTeacher.load_status ?? "Normal Load"),
    };

    const entries: TeacherScheduleEntryRow[] = (
      entryRows as unknown as Record<string, unknown>[]
    ).map((row) => ({
      day: String(row.day ?? ""),
      subject_id: String(row.subject_id ?? ""),
      subject_name: String(row.subject_name ?? ""),
      start_time: String(row.start_time ?? ""),
      end_time: String(row.end_time ?? ""),
      room_name: String(row.room_name ?? ""),
      section: String(row.section ?? ""),
      units: Number(row.units) || 0,
      code: String(row.code ?? ""),
    }));

    return { success: true, teacher, entries };
  } catch (error) {
    console.error("Failed to fetch teacher detailed metrics:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch teacher details.",
    };
  }
}

/**************
 * CURRICULUM *
 **************/

export interface CurriculumInput {
  curriculum_version: string;
}

export interface CurriculumRecord {
  curriculum_id: string;
  curriculum_version: string;
  created_at: string;
}

/* FETCH CURRICULA (READ) */
export async function fetchCurricula(
  search: string | null = null,
  sortBy: string = "curriculum_version",
  sortDir: string = "ASC",
  limit: number = 10,
  page: number = 1,
) {
  try {
    const offset = limit > 0 ? (page - 1) * limit : 0;

    const data = await sql<CurriculumRecord[]>`
      SELECT * FROM curriculum_read(
        ${search || null},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
      );
    `;

    return {
      success: true,
      data,
    };
  } catch (error) {
    console.error("Failed to fetch curricula:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch curricula.",
      data: [],
    };
  }
}

/* FETCH CURRICULA COUNT */
export async function fetchCurriculaCount(search: string | null = null) {
  try {
    const [result] = await sql<{ curriculum_count: number }[]>`
      SELECT curriculum_count(${search || null});
    `;

    return {
      success: true,
      count: result?.curriculum_count ?? 0,
    };
  } catch (error) {
    console.error("Failed to fetch curriculum count:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to count curricula.",
      count: 0,
    };
  }
}

/* CREATE CURRICULUM */
export async function createCurriculum(actor: string, input: CurriculumInput) {
  try {
    const [result] = await sql<{ curriculum_create: string }[]>`
      SELECT curriculum_create(${input.curriculum_version});
    `;

    await createLog(
      "",
      "create_curriculum",
      `curriculum_version: '${input.curriculum_version}'`,
    );

    return {
      success: true,
      curriculumId: result?.curriculum_create,
    };
  } catch (error) {
    console.error("Failed to create curriculum:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create curriculum.",
    };
  }
}

/*****************
 * ACADEMIC YEAR *
 *****************/

export interface AcademicYearRecord {
  ay_sem: string;
}

/* FETCH ACADEMIC YEARS (READ) */
export async function fetchAcademicYears(
  search: string | null = null,
  sortBy: string = "ay_sem",
  sortDir: string = "DESC",
  limit: number = 10,
  page: number = 1,
) {
  try {
    const offset = limit > 0 ? (page - 1) * limit : 0;

    const data = await sql<AcademicYearRecord[]>`
      SELECT * FROM academic_year_read(
        ${search || null},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
      );
    `;

    return {
      success: true,
      data,
    };
  } catch (error) {
    console.error("Failed to fetch academic years:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch academic years.",
      data: [],
    };
  }
}

/* COUNT ACADEMIC YEARS */
export async function fetchAcademicYearsCount(search: string | null = null) {
  try {
    const [result] = await sql<{ academic_year_count: number }[]>`
      SELECT academic_year_count(${search || null});
    `;

    return {
      success: true,
      count: result?.academic_year_count ?? 0,
    };
  } catch (error) {
    console.error("Failed to fetch academic years count:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to count academic years.",
      count: 0,
    };
  }
}

/* CREATE ACADEMIC YEAR */
export async function createAcademicYear(actor: string, aySem: string) {
  try {
    const [result] = await sql<{ academic_year_create: string }[]>`
      SELECT academic_year_create(${aySem});
    `;

    await createLog("", "create_academic_year", `ay_sem: '${aySem}'`);

    return {
      success: true,
      aySem: result?.academic_year_create,
    };
  } catch (error) {
    console.error("Failed to create academic year:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create academic year.",
    };
  }
}

/* UPDATE ACADEMIC YEAR */
export async function updateAcademicYear(
  actor: string,
  oldAySem: string,
  newAySem: string,
) {
  try {
    const [result] = await sql<{ academic_year_update: string }[]>`
      SELECT academic_year_update(${oldAySem}, ${newAySem});
    `;

    await createLog(
      "",
      "update_academic_year",
      `old: '${oldAySem}', new: '${newAySem}'`,
    );

    return {
      success: true,
      aySem: result?.academic_year_update,
    };
  } catch (error) {
    console.error("Failed to update academic year:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to update academic year.",
    };
  }
}

/* DELETE ACADEMIC YEAR */
export async function deleteAcademicYear(actor: string, aySem: string) {
  try {
    await sql`
      SELECT academic_year_delete(${aySem});
    `;

    await createLog("", "delete_academic_year", `ay_sem: '${aySem}'`);

    return { success: true };
  } catch (error) {
    console.error("Failed to delete academic year:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to delete academic year.",
    };
  }
}

/****************
 * RESERVATIONS *
 ****************/

export interface ReservationRecord {
  reservation_id: string;
  room_id: string | null;
  description: string;
  type: string;
  day: string;
  start_time: number | null;
  end_time: number | null;
  created_at: string;
}

export interface ReservationInput {
  room_id: string | null;
  description: string;
  type: string;
  day: string;
  start_time: number | null;
  end_time: number | null;
}

export async function fetchReservations(
  search: string | null = null,
  sortBy: string = "created_at",
  sortDir: string = "DESC",
  limit: number = 10,
  offset: number = 0,
) {
  try {
    const data = await sql<ReservationRecord[]>`
      SELECT * FROM reservations_read(
        ${search},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
      );
    `;

    return { success: true, data };
  } catch (error) {
    console.error("Failed to fetch reservations:", error);
    return {
      success: false,
      error: "Failed to fetch room schedules.",
      data: [],
    };
  }
}

export async function fetchReservationsCount(
  search: string | null = null,
  roomId: string | null = null,
  type: string | null = null,
  dayOfWeek: string | null = null,
) {
  try {
    const [result] = await sql<{ reservations_count: number }[]>`
      SELECT reservations_count(
        ${search},
        ${roomId}::UUID,
        ${type},
        ${dayOfWeek}
      );
    `;

    return { success: true, count: result?.reservations_count ?? 0 };
  } catch (error) {
    console.error("Failed to count reservations:", error);
    return {
      success: false,
      error: "Failed to count room schedules.",
      count: 0,
    };
  }
}

export async function createReservations(inputs: ReservationInput[]) {
  if (!Array.isArray(inputs) || inputs.length === 0 || inputs.length > 50) {
    return {
      success: false,
      error: "Provide between 1 and 50 room schedules.",
    };
  }

  const normalizedInputs = inputs.map((input) => ({
    ...input,
    description: input.description.trim(),
    type: input.type.trim(),
    day: input.day.trim(),
  }));

  for (const input of normalizedInputs) {
    if (!input.description || !input.type) {
      return {
        success: false,
        error: "Description and type are required.",
      };
    }
    if (!isValidReservationDate(input.day)) {
      return { success: false, error: "Choose a valid room schedule date." };
    }
    const hasUnassignedReschedulePlacement =
      input.type.toLowerCase() === "reschedule" &&
      input.room_id === null &&
      input.start_time === null &&
      input.end_time === null;
    const hasCompletePlacement =
      input.start_time !== null &&
      input.end_time !== null &&
      Number.isInteger(input.start_time) &&
      Number.isInteger(input.end_time) &&
      input.start_time >= 7 * 60 &&
      input.end_time <= 22 * 60 &&
      input.end_time > input.start_time;

    if (!hasUnassignedReschedulePlacement && !hasCompletePlacement) {
      return {
        success: false,
        error: "Choose a valid room schedule time range.",
      };
    }
  }

  try {
    const data = await sql.begin(async (transaction) => {
      const created: ReservationRecord[] = [];

      for (const input of normalizedInputs) {
        const [record] = await transaction<ReservationRecord[]>`
          INSERT INTO "reservations" (
            "room_id",
            "description",
            "type",
            "day",
            "start_time",
            "end_time"
          ) VALUES (
            ${input.room_id}::UUID,
            ${input.description},
            ${input.type},
            ${input.day},
            ${input.start_time},
            ${input.end_time}
          )
          RETURNING
            "reservation_id",
            "room_id",
            "description",
            "type",
            "day",
            "start_time",
            "end_time",
            "created_at";
        `;

        if (!record) throw new Error("Room schedule could not be created.");
        created.push(record);
      }

      return created;
    });

    return { success: true, data };
  } catch (error) {
    console.error("Failed to create reservations:", error);
    return {
      success: false,
      error: "Failed to create room schedules.",
    };
  }
}

export async function createReservation(input: ReservationInput) {
  const result = await createReservations([input]);
  if (!result.success) return result;

  const record = result.data?.[0];
  if (!record) {
    return { success: false, error: "Room schedule could not be created." };
  }

  return { success: true, data: record };
}

export async function updateReservation(
  reservationId: string,
  input: Partial<ReservationInput>,
) {
  if (input.day !== undefined && !isValidReservationDate(input.day)) {
    return { success: false, error: "Choose a valid room schedule date." };
  }
  try {
    const [result] = await sql<{ reservations_update: boolean }[]>`
      SELECT reservations_update(
        ${reservationId}::UUID,
        ${input.room_id ?? null}::UUID,
        ${input.description ?? null},
        ${input.type ?? null},
        ${input.day ?? null},
        ${input.start_time ?? null},
        ${input.end_time ?? null}
      );
    `;

    return result?.reservations_update
      ? { success: true }
      : { success: false, error: "Room schedule was not found." };
  } catch (error) {
    console.error("Failed to update reservation:", error);
    return {
      success: false,
      error: "Failed to update room schedule.",
    };
  }
}

export async function returnRescheduleToSidebar(reservationId: string) {
  try {
    const [record] = await sql<{ reservation_id: string }[]>`
      UPDATE "reservations"
      SET "room_id" = NULL, "start_time" = NULL, "end_time" = NULL
      WHERE "reservation_id" = ${reservationId}::UUID
        AND LOWER("type") = 'reschedule'
      RETURNING "reservation_id";
    `;

    return record
      ? { success: true }
      : { success: false, error: "Reschedule was not found." };
  } catch (error) {
    console.error("Failed to return reschedule to the sidebar:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to return reschedule.",
    };
  }
}

export async function deleteReservation(reservationId: string) {
  try {
    const [result] = await sql<{ reservations_delete: boolean }[]>`
      SELECT reservations_delete(${reservationId}::UUID);
    `;

    return result?.reservations_delete
      ? { success: true }
      : { success: false, error: "Room schedule was not found." };
  } catch (error) {
    console.error("Failed to delete reservation:", error);
    return {
      success: false,
      error: "Failed to delete room schedule.",
    };
  }
}

/*********
 * ROOMS *
 **********/

export interface RoomInput {
  room_name: string;
  room_type?: string | null;
  floor_level?: number | null;
}
export interface RoomImportBatchItem extends RoomInput {
  rowNum: number;
}
export interface RoomRecord {
  room_id: string;
  room_name: string;
  room_type: string | null;
  room_type_name: string | null;
  floor_level: number | null;
  created_at: string;
  updated_at: string;
}

/* FETCH ROOMS (READ) */
export async function fetchRooms(
  search: string | null = null,
  sortBy: string = "room_name",
  sortDir: string = "ASC",
  limit: number = 10,
  page: number = 1,
) {
  try {
    const offset = limit > 0 ? (page - 1) * limit : 0;

    const data = await sql<RoomRecord[]>`
      SELECT * FROM rooms_read(
        ${search || null},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
      );
    `;

    return {
      success: true,
      data,
    };
  } catch (error) {
    console.error("Failed to fetch rooms:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch rooms.",
      data: [],
    };
  }
}

/* FETCH ROOMS COUNT */
export async function fetchRoomsCount(search: string | null = null) {
  try {
    const [result] = await sql<{ rooms_count: number }[]>`
      SELECT rooms_count(${search || null});
    `;

    return {
      success: true,
      count: result?.rooms_count ?? 0,
    };
  } catch (error) {
    console.error("Failed to fetch rooms count:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to count rooms.",
      count: 0,
    };
  }
}

/* CREATE ROOM */
export async function createRoom(actor: string, input: RoomInput) {
  try {
    const [result] = await sql<{ rooms_create: string }[]>`
      SELECT rooms_create(
        ${input.room_name},
        ${input.room_type ? input.room_type : null}::UUID,
        ${input.floor_level ?? null}
      );
    `;

    await createLog("", "create_room", `room_name: '${input.room_name}'`);

    return {
      success: true,
      roomId: result?.rooms_create,
    };
  } catch (error) {
    console.error("Failed to create room:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create room.",
    };
  }
}

export async function createRoomsBatch(
  actor: string,
  items: RoomImportBatchItem[],
) {
  if (items.length === 0)
    return { success: true, results: [] as ImportBatchOutcome[] };

  try {
    const dbResults = await sql<ImportBatchDbResult[]>`
      SELECT *
      FROM public.rooms_import_batch(
        ${sql.json(items as unknown as JSONValue)}::jsonb
      );
    `;

    await Promise.all(
      dbResults
        .filter((result) => result.success)
        .map((result) => {
          const item = items[result.input_index - 1];
          if (!item) return Promise.resolve();
          return createLog("", "create_room", `room_name: '${item.room_name}'`);
        }),
    );

    const results: ImportBatchOutcome[] = dbResults.map((result) => ({
      inputIndex: result.input_index,
      rowNum: result.row_num,
      success: result.success,
      ...(result.record_id ? { recordId: result.record_id } : {}),
      ...(result.error ? { error: result.error } : {}),
    }));

    return { success: true, results };
  } catch (error) {
    console.error("Failed to create rooms batch:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create room records.",
      results: [],
    };
  }
}

/* UPDATE ROOM */
export async function updateRoom(
  actor: string,
  roomId: string,
  input: Partial<RoomInput>,
) {
  try {
    await sql`
      SELECT rooms_update(
        ${roomId}::UUID,
        ${input.room_name ?? null},
        ${input.room_type ? input.room_type : null}::UUID,
        ${input.floor_level ?? null}
      );
    `;

    await createLog(
      "",
      "update_room",
      `
    room_id: '${roomId}' | 
        room_name: '${input.room_name ?? null}' | 
        room_type: '${input.room_type ? input.room_type : null}::UUID' | 
        floor_level: '${input.floor_level ?? null}'
    `,
    );

    return { success: true };
  } catch (error) {
    console.error("Failed to update room:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to update room.",
    };
  }
}

/* DELETE ROOM */
export async function deleteRoom(actor: string, roomId: string) {
  try {
    await sql`
      SELECT rooms_delete(${roomId}::UUID);
    `;

    await createLog("", "delete_room", `room_id: '${roomId}'`);

    return { success: true };
  } catch (error) {
    console.error("Failed to delete room:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to delete room.",
    };
  }
}

/************
 * PROGRAMS *
 ************/

export interface ProgramRecord {
  program_code: string;
  program_name: string;
  year_level: string;
  students: Record<string, unknown> | Array<unknown>;
  created_at: string;
  updated_at: string;
}
export interface ProgramInput {
  program_code: string;
  program_name?: string;
  year_level?: string;
  students?: Record<string, unknown> | Array<unknown>;
}
export interface ProgramImportBatchItem extends ProgramInput {
  rowNum: number;
}

/* FETCH PROGRAMS (READ) */
export async function fetchPrograms(
  search: string | null = null,
  yearLevel: string = "all",
  sortBy: string = "program_code",
  sortDir: string = "ASC",
  limit: number = 10,
  page: number = 1,
) {
  try {
    // If limit is 0, we set offset to 0 to fetch all records without pagination
    const offset = limit > 0 ? (page - 1) * limit : 0;

    const data = await sql<ProgramRecord[]>`
      SELECT * FROM programs_read(
        ${search || null},
        ${yearLevel},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
                    );
    `;

    return {
      success: true,
      data,
    };
  } catch (error) {
    console.error("Failed to fetch programs:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch programs.",
      data: [],
    };
  }
}

/* FETCH PROGRAMS COUNT */
export async function fetchProgramsCount(
  search: string | null = null,
  yearLevel: string = "all",
) {
  try {
    const [result] = await sql<{ programs_count: number }[]>`
      SELECT programs_count(
               ${search || null},
               ${yearLevel}
             );
    `;

    return {
      success: true,
      count: result?.programs_count ?? 0,
    };
  } catch (error) {
    console.error("Failed to fetch programs count:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to count programs.",
      count: 0,
    };
  }
}

/* CREATE PROGRAM */
export async function createProgram(actor: string, input: ProgramInput) {
  try {
    if (!isValidProgramCode(input.program_code)) {
      return { success: false, error: "Invalid characters in Program Code." };
    }

    if (input.program_name != null && !isValidProgramName(input.program_name)) {
      return { success: false, error: "Invalid characters in Program Name." };
    }

    if (!areValidStudentCounts(input.students)) {
      return {
        success: false,
        error: "Student counts must be whole numbers between 0 and 500.",
      };
    }

    const [result] = await sql<{ programs_create: string }[]>`
      SELECT programs_create(
               ${input.program_code},
               ${input.program_name ?? null},
               ${input.year_level ?? null},
               ${input.students ? JSON.stringify(input.students) : "[]"}::json
             );
    `;

    await createLog(
      "",
      "create_program",
      `program_code: '${input.program_code}'`,
    );

    return {
      success: true,
      programCode: result?.programs_create,
    };
  } catch (error) {
    console.error("Failed to create program:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create program record.",
    };
  }
}

/* UPDATE PROGRAM */
export async function updateProgram(
  actor: string,
  programCode: string,
  input: Partial<Omit<ProgramInput, "program_code">>,
) {
  try {
    if (!isValidProgramCode(programCode)) {
      return { success: false, error: "Invalid characters in Program Code." };
    }

    if (input.program_name != null && !isValidProgramName(input.program_name)) {
      return { success: false, error: "Invalid characters in Program Name." };
    }

    if (!areValidStudentCounts(input.students)) {
      return {
        success: false,
        error: "Student counts must be whole numbers between 0 and 500.",
      };
    }

    await sql`
      SELECT programs_update(
               ${programCode},
               ${input.program_name ?? null},
               ${input.year_level ?? null},
               ${input.students ? JSON.stringify(input.students) : null}::json
             );
    `;

    await createLog(
      "",
      "update_program",
      `
        program_code: '${programCode}' | 
        program_name: '${input.program_name ?? null}' | 
        year_level: '${input.year_level ?? null}' | 
        students: '${input.students ? JSON.stringify(input.students) : null}::json'
      `,
    );

    return { success: true };
  } catch (error) {
    console.error("Failed to update program:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to update program record.",
    };
  }
}

export async function importProgramsBatch(
  actor: string,
  items: ProgramImportBatchItem[],
) {
  if (items.length === 0)
    return { success: true, results: [] as ImportBatchOutcome[] };

  try {
    const results: (ImportBatchOutcome | undefined)[] = new Array(items.length);
    const validItems: (ProgramImportBatchItem & { inputIndex: number })[] = [];

    items.forEach((item, index) => {
      let validationError: string | null = null;
      if (!isValidProgramCode(item.program_code)) {
        validationError = "Invalid characters in Program Code.";
      } else if (
        item.program_name != null &&
        !isValidProgramName(item.program_name)
      ) {
        validationError = "Invalid characters in Program Name.";
      } else if (!areValidStudentCounts(item.students)) {
        validationError =
          "Student counts must be whole numbers between 0 and 500.";
      }

      if (validationError) {
        results[index] = {
          inputIndex: index + 1,
          rowNum: item.rowNum,
          success: false,
          error: validationError,
        };
      } else {
        validItems.push({ ...item, inputIndex: index + 1 });
      }
    });

    if (validItems.length > 0) {
      const existingPrograms = await sql<ExistingProgramImportRecord[]>`
        WITH requested AS (
          SELECT DISTINCT value->>'program_code' AS program_code
          FROM jsonb_array_elements(
            ${sql.json(validItems as unknown as JSONValue)}::jsonb
          ) AS rows(value)
        )
        SELECT p.program_code, p.program_name, p.year_level, p.students::jsonb AS students
        FROM public.programs AS p
        JOIN requested AS r USING (program_code);
      `;
      const programStates = new Map(
        existingPrograms.map((program) => [program.program_code, program]),
      );

      const dbResults = await sql<ImportBatchDbResult[]>`
        SELECT *
        FROM public.programs_import_batch(
          ${sql.json(validItems as unknown as JSONValue)}::jsonb
        );
      `;

      const unchangedInputIndexes = new Set<number>();
      [...dbResults]
        .sort((left, right) => left.input_index - right.input_index)
        .forEach((result) => {
          const item = items[result.input_index - 1];
          if (!item || !result.success) return;

          const currentProgram = programStates.get(item.program_code);
          if (
            !result.updated &&
            currentProgram &&
            matchesProgramImport(currentProgram, item)
          ) {
            unchangedInputIndexes.add(result.input_index);
          }

          programStates.set(item.program_code, {
            program_code: item.program_code,
            program_name: item.program_name ?? null,
            year_level: item.year_level ?? null,
            students: item.students ?? [],
          });
        });

      await Promise.all(
        dbResults
          .filter(
            (result) =>
              result.success && !unchangedInputIndexes.has(result.input_index),
          )
          .map((result) => {
            const item = items[result.input_index - 1];
            if (!item) return Promise.resolve();
            return createLog(
              "",
              result.updated ? "update_program" : "create_program",
              `program_code: '${item.program_code}'`,
            );
          }),
      );

      dbResults.forEach((result) => {
        results[result.input_index - 1] = {
          inputIndex: result.input_index,
          rowNum: result.row_num,
          success: result.success,
          ...(result.record_id ? { recordId: result.record_id } : {}),
          ...(result.updated ? { updated: true } : {}),
          ...(unchangedInputIndexes.has(result.input_index)
            ? { unchanged: true }
            : {}),
          ...(result.error ? { error: result.error } : {}),
        };
      });
    }

    return {
      success: true,
      results: results.filter(
        (result): result is ImportBatchOutcome => result !== undefined,
      ),
    };
  } catch (error) {
    console.error("Failed to import programs batch:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to import program records.",
      results: [],
    };
  }
}

/* DELETE PROGRAM */
export async function deleteProgram(actor: string, programCode: string) {
  try {
    await sql`
      SELECT programs_delete(${programCode});
    `;

    await createLog("", "delete_program", `program_code: '${programCode}'`);

    return { success: true };
  } catch (error) {
    console.error("Failed to delete program:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to delete program record.",
    };
  }
}

/************
 * SUBJECTS *
 ************/

export interface SubjectInput {
  curriculum?: string | null;
  program_code?: string | null;
  department?: string | null;
  course_code: string;
  course_name: string;
  lecture_units?: number;
  lab_units?: number;
  lab_type?: string | null;
  year_term?: string | null;
}

export interface SubjectImportBatchItem extends SubjectInput {
  rowNum: number;
}

export interface SubjectRecord {
  subject_id: string;
  curriculum: string | null;
  program_code: string | null;
  course_code: string;
  course_name: string;
  lecture_units: number;
  lab_units: number;
  lab_type: string | null;
  lab_type_name: string | null;
  year_term: string | null;
  department?: string | null;
}

/* SEARCH SUBJECTS WITH CURRICULUM ARRAY FILTER (LIMIT 10) */
export async function searchSubjectsWithCurriculumFilter(
  searchQuery: string,
  curricula: string[],
) {
  try {
    const data = await sql<SubjectRecord[]>`
      SELECT * FROM subjects_search_with_curriculum_filter(
        ${searchQuery},
        ${curricula}
                    );
    `;

    return { success: true, data };
  } catch (error: unknown) {
    const errorMessage =
      error instanceof Error ? error.message : "Failed to search subjects.";
    return { success: false, error: errorMessage, data: [] };
  }
}

/* READ - FETCH SUBJECT DISTINCT */
export interface SubjectRecord {
  subject_id: string;
  curriculum: string | null;
  program_code: string | null;
  course_code: string;
  course_name: string;
  lecture_units: number;
  lab_units: number;
  lab_type: string | null;
  lab_type_name: string | null;
  year_term: string | null;
}

export async function fetchSubjectsDistinct(
  search: string | null = null,
  programCode: string | null = null,
  curriculum: string | null = null,
  sortBy: string = "course_code",
  sortDir: string = "ASC",
  limit: number = 10,
  page: number = 1,
): Promise<{ success: boolean; data: SubjectRecord[]; error?: string }> {
  try {
    const offset = limit > 0 ? (page - 1) * limit : 0;

    const data = await sql<SubjectRecord[]>`
    SELECT * FROM subjects_read_distinct(
      ${search || null},
    ${programCode || null},
    ${curriculum || null},
    ${sortBy},
    ${sortDir},
    ${limit},
    ${offset}
  );
    `;

    return {
      success: true,
      data: (data as unknown as SubjectRecord[]) || [],
    };
  } catch (error) {
    console.error("Failed to fetch subjects:", error);
    return {
      success: false,
      data: [],
      error: (error as Error).message || "Failed to fetch subjects.",
    };
  }
}

/* READ - FETCH SUBJECTS */
export async function fetchSubjects(
  search: string | null = null,
  programCode: string | null = null,
  curriculum: string | null = null,
  sortBy: string = "course_code",
  sortDir: string = "ASC",
  limit: number = 10,
  page: number = 1,
) {
  try {
    const offset = limit > 0 ? (page - 1) * limit : 0;

    const data = await sql<SubjectRecord[]>`
      SELECT * FROM subjects_read(
        ${search || null},
        ${programCode || null},
        ${curriculum || null},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
    );
    `;

    return {
      success: true,
      data,
    };
  } catch (error) {
    console.error("Failed to fetch subjects:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch subjects.",
      data: [],
    };
  }
}

/* READ DISTINCT - FETCH SUBJECTS */
export async function fetchDistinctCourseNames(
  search: string | null = null,
  sortDir: string = "ASC",
  limit: number = 0, // Default to 0 to fetch all distinct course names
  page: number = 1,
) {
  try {
    const offset = limit > 0 ? (page - 1) * limit : 0;

    const data = await sql<{ course_name: string }[]>`
      SELECT * FROM subjects_read_distinct_names(
        ${search || null},
        ${sortDir},
        ${limit},
        ${offset}
                    );
    `;

    return {
      success: true,
      data: data.map((d) => d.course_name),
    };
  } catch (error) {
    console.error("Failed to fetch distinct course names:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch course names.",
      data: [],
    };
  }
}

/* READ - FETCH SUBJECTS COUNT */
export async function fetchSubjectsCount(
  search: string | null = null,
  programCode: string | null = null,
  curriculum: string | null = null,
) {
  try {
    const [result] = await sql<{ subjects_count: number }[]>`
      SELECT subjects_count(
               ${search || null},
               ${programCode || null},
               ${curriculum || null}
             );
    `;

    return {
      success: true,
      count: result?.subjects_count ?? 0,
    };
  } catch (error) {
    console.error("Failed to fetch subjects count:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to count subjects.",
      count: 0,
    };
  }
}

/* CREATE - CREATE SUBJECT */
export async function createSubject(actor: string, input: SubjectInput) {
  try {
    const unitValidationError = validateSubjectUnitTotal(
      input.lecture_units,
      input.lab_units,
      input.year_term,
    );
    if (unitValidationError) {
      return { success: false, error: unitValidationError };
    }

    const [result] = await sql<{ subjects_create: string }[]>`
      SELECT subjects_create(
                 ${input.curriculum || null},
                 ${input.program_code || null},
                 ${input.course_code},
                 ${input.course_name},
                 ${input.lecture_units ?? 0.0},
                 ${input.lab_units ?? 0.0},
                 ${input.lab_type || null},
                 ${input.year_term || null},
                 ${input.department || null}
             );
    `;

    await createLog(
      "",
      "create_subject",
      `course_code: '${input.course_code}', course_name: '${input.course_name}'`,
    );

    return {
      success: true,
      subjectId: result?.subjects_create,
    };
  } catch (error) {
    console.error("Failed to create subject:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create subject.",
    };
  }
}

export async function createSubjectsBatch(
  actor: string,
  items: SubjectImportBatchItem[],
) {
  if (items.length === 0)
    return { success: true, results: [] as ImportBatchOutcome[] };

  const validationResults: ImportBatchOutcome[] = [];
  const validItems: { item: SubjectImportBatchItem; inputIndex: number }[] = [];
  items.forEach((item, index) => {
    const unitValidationError = validateSubjectUnitTotal(
      item.lecture_units,
      item.lab_units,
      item.year_term,
    );
    if (unitValidationError) {
      validationResults.push({
        inputIndex: index + 1,
        rowNum: item.rowNum,
        success: false,
        error: unitValidationError,
      });
      return;
    }
    validItems.push({ item, inputIndex: index + 1 });
  });

  if (validItems.length === 0) {
    return { success: true, results: validationResults };
  }

  try {
    const itemsToCreate = validItems.map(({ item }) => item);
    const dbResults = await sql<ImportBatchDbResult[]>`
      SELECT *
      FROM public.subjects_import_batch(
        ${sql.json(itemsToCreate as unknown as JSONValue)}::jsonb
      );
    `;

    await Promise.all(
      dbResults
        .filter((result) => result.success)
        .map((result) => {
          const item = validItems[result.input_index - 1]?.item;
          if (!item) return Promise.resolve();
          return createLog(
            "",
            "create_subject",
            `course_code: '${item.course_code}', course_name: '${item.course_name}'`,
          );
        }),
    );

    const results: ImportBatchOutcome[] = [
      ...validationResults,
      ...dbResults.map((result) => {
        const validItem = validItems[result.input_index - 1];
        return {
          inputIndex: validItem?.inputIndex ?? result.input_index,
          rowNum: validItem?.item.rowNum ?? result.row_num,
          success: result.success,
          ...(result.record_id ? { recordId: result.record_id } : {}),
          ...(result.error ? { error: result.error } : {}),
        };
      }),
    ].sort((left, right) => left.inputIndex - right.inputIndex);

    return { success: true, results };
  } catch (error) {
    console.error("Failed to create subjects batch:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create subject records.",
      results: [],
    };
  }
}

/* UPDATE - UPDATE SUBJECT */
export async function updateSubject(
  actor: string,
  subjectId: string,
  input: Partial<SubjectInput>,
) {
  try {
    if (input.lecture_units !== undefined && input.lab_units !== undefined) {
      const unitValidationError = validateSubjectUnitTotal(
        input.lecture_units,
        input.lab_units,
        input.year_term,
      );
      if (unitValidationError) {
        return { success: false, error: unitValidationError };
      }
    }

    await sql`
      SELECT subjects_update(
                 ${subjectId},
                 ${input.curriculum ?? null},
                 ${input.program_code ?? null},
                 ${input.course_code ?? null},
                 ${input.course_name ?? null},
                 ${input.lecture_units ?? null},
                 ${input.lab_units ?? null},
                 ${input.lab_type ?? null},
                 ${input.year_term ?? null},
                 ${input.department ?? null}
             );
    `;

    await createLog(
      "",
      "update_subject",
      `
        subject_id: '${subjectId}' | 
        curriculum: '${input.curriculum ?? null}' | 
        program_code: '${input.program_code ?? null}' | 
        course_code: '${input.course_code ?? null}' |
        course_name: '${input.course_name ?? null}' |
        lecture_units: '${input.lecture_units ?? null}' |  
        lab_units: '${input.lab_units ?? null}' | 
        lab_type: '${input.lab_type ?? null}' |
        year_term: '${input.year_term ?? null}' |
        department: '${input.department ?? null}'
    `,
    );

    return {
      success: true,
    };
  } catch (error) {
    console.error("Failed to update subject:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to update subject.",
    };
  }
}

/* DELETE - DELETE SUBJECT */
export async function deleteSubject(actor: string, subjectId: string) {
  try {
    await sql`
      SELECT subjects_delete(${subjectId});
    `;

    await createLog("", "delete_subject", `subject_id: '${subjectId}'`);

    return {
      success: true,
    };
  } catch (error) {
    console.error("Failed to delete subject:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to delete subject.",
    };
  }
}

/** --- SUBJECT AQ --- **/
export interface SyncSubjectAQInput {
  courseCode: string;
  courseName?: string;
  programCode: string;
  aqs: string[];
}

export interface SubjectAQImportBatchItem {
  rowNum: number;
  courseCode: string;
  courseName: string;
  programCode: string;
  aqs: (string | null)[];
}

export interface SubjectAQClusterRecord {
  course_code: string;
  course_name: string;
  program_code: string;
  aq_list: string[];
  cluster_names: string[];
}

/* READ - FETCH SUBJECTS WITH AQ & CLUSTERS */
export async function fetchSubjectsAQClusters(
  search: string | null = null,
  programCode: string | null = null,
  aqFilter: string = "ALL",
  sortBy: string = "course_name",
  sortDir: string = "ASC",
  limit: number = 10,
  page: number = 1,
) {
  try {
    const offset = limit > 0 ? (page - 1) * limit : 0;

    const data = await sql.unsafe<SubjectAQClusterRecord[]>(
      `SELECT * FROM subjects_read_aq_clusters($1, $2, $3, $4, $5, $6, $7)`,
      [
        search || null,
        programCode || null,
        aqFilter,
        sortBy,
        sortDir,
        limit,
        offset,
      ],
    );

    return {
      success: true,
      data,
    };
  } catch (error) {
    console.error("Failed to fetch subjects with AQ and clusters:", error);
    return {
      success: false,
      error:
        (error as Error).message ||
        "Failed to fetch subjects with AQ and clusters.",
      data: [],
    };
  }
}

export async function fetchSubjectAQClustersByCourse(
  courseCode: string,
  programCode: string | null,
) {
  if (!programCode) {
    return { success: true, data: [] as SubjectAQClusterRecord[] };
  }

  const result = await fetchSubjectsAQClusters(
    courseCode,
    programCode,
    "ALL",
    "course_code",
    "ASC",
    0,
    1,
  );

  if (!result.success || !result.data) return result;

  return {
    ...result,
    data: result.data.filter(
      (subject) =>
        subject.course_code === courseCode &&
        subject.program_code === programCode,
    ),
  };
}

/* COUNT - FETCH SUBJECTS WITH AQ & CLUSTERS COUNT */
export async function fetchSubjectsAQClustersCount(
  search: string | null = null,
  programCode: string | null = null,
  aqFilter: string = "ALL",
) {
  try {
    const [result] = await sql<{ subjects_count_aq_clusters: number }[]>`
      SELECT subjects_count_aq_clusters(
               ${search || null},
               ${programCode || null},
               ${aqFilter}
             );
    `;

    return {
      success: true,
      count: result?.subjects_count_aq_clusters ?? 0,
    };
  } catch (error) {
    console.error(
      "Failed to fetch count for subjects with AQ and clusters:",
      error,
    );
    return {
      success: false,
      error: (error as Error).message || "Failed to count subjects.",
      count: 0,
    };
  }
}

/* COUNT - FETCH SUBJECTS WITH NO AQ COUNT */
export async function fetchSubjectsCountNoAQ(
  search: string | null = null,
  programCode: string | null = null,
) {
  try {
    const [result] = await sql<{ subjects_count_no_aq: number }[]>`
      SELECT subjects_count_no_aq(
        ${search || null},
        ${programCode || null}
      );
    `;

    return {
      success: true,
      count: result?.subjects_count_no_aq ?? 0,
    };
  } catch (error) {
    console.error("Failed to fetch count for subjects with no AQ:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to count subjects with no AQ.",
      count: 0,
    };
  }
}

/* SYNC SUBJECT AQ ENTRIES */
export async function syncSubjectAQ(actor: string, input: SyncSubjectAQInput) {
  try {
    await sql`
      SELECT subject_aq_sync(
               ${input.courseCode},
               ${input.programCode},
               ${input.aqs}
             );
    `;

    await createLog(
      "",
      "sync_subject_aq",
      `course_code: '${input.courseCode}', program_code: '${input.programCode}', aq_count: ${input.aqs.length}`,
    );

    return {
      success: true,
    };
  } catch (error) {
    console.error("Failed to sync subject AQ entries:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to sync subject AQ entries.",
    };
  }
}

export async function syncSubjectAQBatch(
  actor: string,
  items: SubjectAQImportBatchItem[],
) {
  if (items.length === 0)
    return { success: true, results: [] as ImportBatchOutcome[] };

  try {
    const dbResults = await sql<ImportBatchDbResult[]>`
      SELECT *
      FROM public.subject_aq_import_batch(
        ${sql.json(items as unknown as JSONValue)}::jsonb
      );
    `;

    await Promise.all(
      dbResults
        .filter((result) => result.success)
        .map((result) => {
          const item = items[result.input_index - 1];
          if (!item) return Promise.resolve();
          return createLog(
            "",
            "sync_subject_aq",
            `course_code: '${item.courseCode}', program_code: '${item.programCode}', aq_count: ${item.aqs.length}`,
          );
        }),
    );

    const results: ImportBatchOutcome[] = dbResults.map((result) => ({
      inputIndex: result.input_index,
      rowNum: result.row_num,
      success: result.success,
      ...(result.record_id ? { recordId: result.record_id } : {}),
      ...(result.error ? { error: result.error } : {}),
    }));

    return { success: true, results };
  } catch (error) {
    console.error("Failed to sync subject AQ batch:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to sync subject AQ records.",
      results: [],
    };
  }
}

/************
 * TEACHERS *
 ************/

export type TeacherStatusFilter =
  | "All Active & On Leave"
  | "Active"
  | "On Leave"
  | "Inactive"
  | "Archived (Soft-Deleted)"
  | "Archived"
  | "All Statuses";

export interface TeacherInput {
  pscs_id?: string | null;
  email?: string | null;
  f_name?: string | null;
  m_name?: string | null;
  surname?: string | null;
  suffix?: string | null;
  teacher_code?: string | null;
  department?: string | null;
  requirement_type?: string | null;
  employment_type?: string | null;
  status?: string | null;
  availability?: Record<string, unknown> | Array<unknown> | null;
  preferences?: Record<string, unknown> | Array<unknown> | null;
}
export interface TeacherImportBatchItem extends TeacherInput {
  rowNum: number;
}
export interface TeacherRecord {
  teacher_id: string;
  pscs_id: string | null;
  email: string | null;
  f_name: string | null;
  m_name: string | null;
  surname: string | null;
  suffix: string | null;
  full_name: string;
  teacher_code: string | null;
  department: string | null;
  requirement_type: string | null;
  employment_type: string | null;
  status: string;
  availability: Record<string, unknown> | Array<unknown>;
  preferences: Record<string, unknown> | Array<unknown>;
  created_at: string;
  updated_at: string;
}
export interface TimePreference {
  day: string;
  start_time: string;
  end_time: string;
}
export interface TeacherPreferences {
  preferred_subjects: string[];
  preferred_times: TimePreference[];
  preferred_rooms: string[];
  preferred_year: string[];
}

// Read Teachers
export async function fetchTeachers(
  search: string | null = null,
  status: TeacherStatusFilter = "All Active & On Leave",
  department: string = "All Departments",
  sortBy: string = "surname",
  sortDir: string = "ASC",
  limit: number = 10,
  page: number | string = 1,
) {
  try {
    const pageNum = Math.max(1, parseInt(String(page), 10) || 1);
    const offset = limit > 0 ? (pageNum - 1) * limit : 0;

    const data = await sql<TeacherRecord[]>`
      SELECT * FROM teachers_read(
          ${search || null},
          ${status},
          ${department},
          ${sortBy},
          ${sortDir},
          ${limit},
          ${offset}
                    );
    `;

    return {
      success: true,
      data,
    };
  } catch (error) {
    console.error("Failed to fetch teachers:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch teachers.",
      data: [],
    };
  }
}

// Count Teachers
export async function fetchTeachersCount(
  search: string | null = null,
  status: TeacherStatusFilter = "All Active & On Leave",
  department: string = "All Departments",
) {
  try {
    const [result] = await sql<{ teachers_count: number }[]>`
      SELECT teachers_count(
                 ${search || null},
                 ${status},
                 ${department}
             );
    `;

    return {
      success: true,
      count: result?.teachers_count ?? 0,
    };
  } catch (error) {
    console.error("Failed to fetch teachers count:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to count teachers.",
      count: 0,
    };
  }
}

// Create Teacher
export async function createTeacher(actor: string, input: TeacherInput) {
  try {
    const [result] = await sql<{ teachers_create: string }[]>`
      SELECT teachers_create(
                 ${input.pscs_id ?? null},
                 ${input.email ?? null},
                 ${input.f_name ?? null},
                 ${input.m_name ?? null},
                 ${input.surname ?? null},
                 ${input.suffix ?? null},
                 ${input.teacher_code ?? null},
                 ${input.department ?? null},
                 ${input.requirement_type ?? null},
                 ${input.employment_type ?? null},
                 ${input.status ?? "Active"},
                 ${input.availability ? JSON.stringify(input.availability) : "{}"}::jsonb,
                 ${input.preferences ? JSON.stringify(input.preferences) : "{}"}::jsonb
             );
    `;

    await createLog(
      "",
      "create_teacher",
      `email: '${input.email ?? "N/A"}', surname: '${input.surname ?? "N/A"}'`,
    );

    return {
      success: true,
      teacherId: result?.teachers_create,
    };
  } catch (error) {
    console.error("Failed to create teacher:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create teacher record.",
    };
  }
}

export async function createTeachersBatch(items: TeacherImportBatchItem[]) {
  if (items.length === 0)
    return { success: true, results: [] as ImportBatchOutcome[] };

  try {
    const dbResults = await sql<ImportBatchDbResult[]>`
      SELECT *
      FROM public.teachers_import_batch(
        ${sql.json(items as unknown as JSONValue)}::jsonb
      );
    `;

    await Promise.all(
      dbResults
        .filter((result) => result.success)
        .map((result) => {
          const item = items[result.input_index - 1];
          if (!item) return Promise.resolve();
          return createLog(
            "",
            "create_teacher",
            `email: '${item.email ?? "N/A"}', surname: '${item.surname ?? "N/A"}'`,
          );
        }),
    );

    const results: ImportBatchOutcome[] = dbResults.map((result) => ({
      inputIndex: result.input_index,
      rowNum: result.row_num,
      success: result.success,
      ...(result.record_id ? { recordId: result.record_id } : {}),
      ...(result.error ? { error: result.error } : {}),
    }));

    return { success: true, results };
  } catch (error) {
    console.error("Failed to create teachers batch:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create teacher records.",
      results: [],
    };
  }
}

// Update Teacher
export async function updateTeacher(
  actor: string,
  teacherId: string,
  input: Partial<TeacherInput>,
) {
  try {
    await sql`
      SELECT teachers_update(
                 ${teacherId}::UUID,
                 ${input.pscs_id ?? null},
                 ${input.email ?? null},
                 ${input.f_name ?? null},
                 ${input.m_name ?? null},
                 ${input.surname ?? null},
                 ${input.suffix ?? null},
                 ${input.teacher_code ?? null},
                 ${input.department ?? null},
                 ${input.requirement_type ?? null},
                 ${input.employment_type ?? null},
                 ${input.status ?? null},
                 ${input.availability ? JSON.stringify(input.availability) : null}::jsonb,
                 ${input.preferences ? JSON.stringify(input.preferences) : null}::jsonb
             );
    `;

    await createLog(
      "",
      "update_teacher",
      `
        teacher_id: '${teacherId}' | 
        pscs_id: '${input.pscs_id ?? null}' | 
        email: '${input.email ?? null}' | 
        first_name: '${input.f_name ?? null}' | 
        middle_name: '${input.m_name ?? null}' | 
        surname: '${input.surname ?? null}' | 
        suffix: '${input.suffix ?? null}' | 
        teacher_code: '${input.teacher_code ?? null}' | 
        department: '${input.department ?? null}' | 
        requirement_type: '${input.requirement_type ?? null}' | 
        employment_type: '${input.employment_type ?? null}' | 
        status: '${input.status ?? null}' | 
        availability: '${input.availability ? JSON.stringify(input.availability) : null}::jsonb' | 
        preferences: '${input.preferences ? JSON.stringify(input.preferences) : null}::jsonb'
      `,
    );

    return { success: true };
  } catch (error) {
    console.error("Failed to update teacher:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to update teacher record.",
    };
  }
}

// Archive Teacher
export async function archiveTeacher(actor: string, teacherId: string) {
  try {
    await sql`
      SELECT teachers_archive(${teacherId}::UUID);
    `;

    await createLog("", "archive_teacher", `teacher_id: '${teacherId}'`);

    return { success: true };
  } catch (error) {
    console.error("Failed to archive teacher:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to archive teacher record.",
    };
  }
}

/**********************
 * Pre-assignment Tab *
 **********************/

export interface PreassignmentTemplateRecord {
  preassignment_name: string;
  config: Record<string, unknown> & { active: boolean };
  date_added: string;
}
export interface PreassignmentTemplateConfig {
  active: boolean;
  tertiary_term: string;
  shs_term: string;
  curricula: {
    curriculum_id: string;
    curriculum_version: string;
    selected_year_levels: string[];
  }[];
}

function withDefaultPreassignmentActive(
  config: unknown,
): Record<string, unknown> & { active: boolean } {
  let parsedConfig = config;
  if (typeof parsedConfig === "string") {
    try {
      parsedConfig = JSON.parse(parsedConfig);
    } catch {
      parsedConfig = null;
    }
  }

  const configObject =
    parsedConfig &&
    typeof parsedConfig === "object" &&
    !Array.isArray(parsedConfig)
      ? (parsedConfig as Record<string, unknown>)
      : {};

  return {
    ...configObject,
    active:
      typeof configObject.active === "boolean" ? configObject.active : false,
  };
}

/* FETCH BY ID */
export interface CurriculumRecord {
  curriculum_id: string;
  curriculum_version: string;
  created_at: string;
}

/* COUNT W/O ASSIGNEMNT */
export async function getTeachersWithoutPreassignmentCount(
  preassignmentName: string,
) {
  try {
    const result = await sql`
      SELECT teachers_without_preassignment_count(${preassignmentName}) AS count;
    `;
    return { success: true, count: result[0]?.count || 0 };
  } catch (error) {
    console.error(
      "Failed to fetch teachers without preassignment count:",
      error,
    );
    return { success: false, error: (error as Error).message, count: 0 };
  }
}

/* CREATE */
export async function createPreassignmentTemplate(
  preassignmentName: string,
  config: PreassignmentTemplateConfig,
) {
  try {
    await sql`
      SELECT preassignment_template_create(
        ${preassignmentName},
        ${JSON.stringify(withDefaultPreassignmentActive(config))}::jsonb
      );
    `;
    await createLog(
      "",
      "create_pre-assignment",
      `pre-assignment_name: ${preassignmentName}`,
    );
    return { success: true };
  } catch (error) {
    console.error("Failed to create preassignment template:", error);
    return {
      success: false,
      error:
        (error as Error).message || "Failed to create preassignment template.",
    };
  }
}

/* READ BY ID */
export async function fetchCurriculumById(curriculumId: string) {
  try {
    const data = await sql<CurriculumRecord[]>`
      SELECT * FROM curriculum_read_by_id(${curriculumId});
    `;

    return { success: true, data: data[0] || null };
  } catch (error: unknown) {
    const errorMessage =
      error instanceof Error ? error.message : "Failed to fetch curriculum.";
    return { success: false, error: errorMessage, data: null };
  }
}

/* READ */
export async function fetchPreassignmentTemplates(
  search: string | null = null,
  sortBy: string = "preassignment_name",
  sortDir: string = "ASC",
  limit: number = 10,
  page: number = 1,
) {
  try {
    const offset = limit > 0 ? (page - 1) * limit : 0;

    const data = await sql<PreassignmentTemplateRecord[]>`
      SELECT * FROM preassignment_template_read(
          ${search || null},
          ${sortBy},
          ${sortDir},
          ${limit},
          ${offset}
                    );
    `;

    return {
      success: true,
      data: data.map((record) => ({
        ...record,
        config: withDefaultPreassignmentActive(record.config),
      })),
    };
  } catch (error) {
    console.error("Failed to fetch preassignment templates:", error);
    return {
      success: false,
      error:
        (error as Error).message || "Failed to fetch preassignment templates.",
      data: [],
    };
  }
}

/* DELETE */
export async function deletePreassignmentTemplate(preassignmentName: string) {
  try {
    await sql`
      SELECT preassignment_template_delete(${preassignmentName});
    `;

    await createLog(
      "",
      "delete_pre-assignment",
      `pre-assignment_name: ${preassignmentName}`,
    );
    return { success: true };
  } catch (error) {
    console.error("Failed to delete preassignment template:", error);
    return {
      success: false,
      error:
        (error as Error).message || "Failed to delete preassignment template.",
    };
  }
}

/* COUNT */
export async function fetchPreassignmentTemplatesCount(
  search: string | null = null,
) {
  try {
    const [result] = await sql<{ preassignment_template_count: number }[]>`
      SELECT preassignment_template_count(${search || null});
    `;

    return {
      success: true,
      count: result?.preassignment_template_count ?? 0,
    };
  } catch (error) {
    console.error("Failed to fetch preassignment template count:", error);
    return {
      success: false,
      error:
        (error as Error).message || "Failed to count preassignment templates.",
      count: 0,
    };
  }
}

/*************************
 * TEACHER PRE-ASSIGNMENT *
 *************************/

export interface TeacherPreassignmentRecord {
  preassignment_id: string;
  preassignment_name: string;
  teacher_id: string;
  subject_id: string;
  lecture_units: number;
  lab_units: number;
  merge_lec_lab: boolean;
  section_code: string | null;
  is_active: boolean;
  subject_name?: string;
  course_code?: string;
  program_code?: string | null;
  department?: string;
  year_term: string;
}

export interface TeacherPreassignmentSummaryRecord {
  teacher_id: string;
  pscs_id: string;
  email: string;
  f_name: string;
  m_name: string;
  surname: string;
  suffix: string;
  full_name: string;
  teacher_code: string;
  department: string;
  requirement_type: string;
  employment_type: string;
  status: string;
  availability: never;
  preferences: TeacherPreferences | Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  subjects_count: number;
  total_load: number;
}

/* READ WITH PREASSIGNMENT METRICS */
export async function fetchTeachersWithPreassignment(
  preassignmentName: string | null = null,
  search: string | null = null,
  status: string = "All Active & On Leave",
  department: string = "All Departments",
  sortBy: string = "surname",
  sortDir: string = "ASC",
  limit: number = 10,
  page: number = 1,
) {
  try {
    const offset = limit > 0 ? (page - 1) * limit : 0;

    const data = await sql<TeacherPreassignmentSummaryRecord[]>`
      SELECT * FROM teachers_read_with_preassignment(
        ${preassignmentName || null},
        ${search || null},
        ${status},
        ${department},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
      );
    `;

    const assignmentMetrics = await sql<
      {
        teacher_id: string;
        subjects_count: number | string;
        total_load: number | string;
      }[]
    >`
      WITH assigned_offerings AS (
        SELECT DISTINCT
          assignment.teacher_id,
          assignment.subject_id,
          assignment.section_code,
          LOWER(BTRIM(subject.course_name)) AS prep_name,
          CASE
            WHEN COALESCE(assignment.merge_lec_lab, false) THEN
              GREATEST(
                COALESCE(subject.lecture_units, 0),
                COALESCE(subject.lab_units, 0)
              )
            ELSE
              COALESCE(subject.lecture_units, 0) +
              COALESCE(subject.lab_units, 0)
          END AS section_load
        FROM teacher_preassignment AS assignment
        JOIN subjects AS subject ON subject.subject_id = assignment.subject_id
        WHERE (${preassignmentName || null}::text IS NULL OR assignment.preassignment_name = ${preassignmentName || null})
          AND COALESCE(assignment.is_active, true)
      )
      SELECT
        teacher_id,
        COUNT(DISTINCT prep_name) AS subjects_count,
        COALESCE(SUM(section_load), 0) AS total_load
      FROM assigned_offerings
      GROUP BY teacher_id;
    `;
    const metricsByTeacherId = new Map(
      assignmentMetrics.map((metrics) => [metrics.teacher_id, metrics]),
    );
    const dataWithAssignmentMetrics = data.map((teacher) => {
      const metrics = metricsByTeacherId.get(teacher.teacher_id);
      return {
        ...teacher,
        subjects_count: Number(metrics?.subjects_count ?? 0),
        total_load: Number(metrics?.total_load ?? 0),
      };
    });

    return { success: true, data: dataWithAssignmentMetrics };
  } catch (error) {
    console.error("Failed to fetch teachers with preassignment:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch teachers.",
      data: [],
    };
  }
}

/* COUNT WITH PREASSIGNMENT FILTERS */
export async function fetchTeachersCountWithPreassignment(
  preassignmentName: string | null = null,
  search: string | null = null,
  status: string = "All Active & On Leave",
  department: string = "All Departments",
) {
  try {
    const [result] = await sql<{ teachers_count_with_preassignment: number }[]>`
      SELECT teachers_count_with_preassignment(
        ${preassignmentName || null},
        ${search || null},
        ${status},
        ${department}
      );
    `;

    return {
      success: true,
      count: result?.teachers_count_with_preassignment ?? 0,
    };
  } catch (error) {
    console.error("Failed to count teachers with preassignment:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to count teachers.",
      count: 0,
    };
  }
}

/* CREATE */
export async function createTeacherPreassignment(
  preassignmentName: string,
  teacherId: string,
  subjectId: string,
  sectionCode: string,
) {
  const normalizedSectionCode = sectionCode.trim();
  if (!normalizedSectionCode) {
    return { success: false, error: "Section code is required." };
  }

  try {
    await sql`
      INSERT INTO teacher_preassignment (
        preassignment_name,
        teacher_id,
        subject_id,
        merge_lec_lab,
        section_code,
        is_active
      ) VALUES (
        ${preassignmentName},
        ${teacherId},
        ${subjectId},
        false,
        ${normalizedSectionCode},
        true
      );
    `;

    await createLog(
      "",
      "create_teacher_pre-assignment",
      `pre-assignment_name: ${preassignmentName}, teacher_id: ${teacherId}, subject_id: ${subjectId}, section_code: ${normalizedSectionCode}, merge_lec_lab: false`,
    );
    return { success: true };
  } catch (error) {
    console.error("Failed to create teacher preassignment:", error);
    return {
      success: false,
      error:
        (error as Error).message || "Failed to create teacher preassignment.",
    };
  }
}

export async function createTeacherPreassignments(
  preassignmentName: string,
  assignments: {
    teacherId: string;
    subjectId: string;
    sectionCode: string;
  }[],
) {
  const normalizedName = preassignmentName.trim();
  if (!normalizedName) {
    return { success: false, error: "Preassignment name is required." };
  }
  if (assignments.length === 0) {
    return {
      success: false,
      error: "No teacher preassignments were provided.",
    };
  }

  const normalizedAssignments = assignments.map((assignment) => ({
    teacherId: assignment.teacherId.trim(),
    subjectId: assignment.subjectId.trim(),
    sectionCode: assignment.sectionCode.trim(),
  }));
  if (
    normalizedAssignments.some(
      (assignment) =>
        !assignment.teacherId ||
        !assignment.subjectId ||
        !assignment.sectionCode,
    )
  ) {
    return {
      success: false,
      error:
        "Every preassignment must include a teacher, subject, and section.",
    };
  }
  if (
    new Set(
      normalizedAssignments.map(
        (assignment) => `${assignment.sectionCode}|${assignment.subjectId}`,
      ),
    ).size !== normalizedAssignments.length
  ) {
    return {
      success: false,
      error:
        "A subject cannot be assigned more than once in the same section batch.",
    };
  }

  try {
    await sql.begin(async (transaction) => {
      for (const assignment of normalizedAssignments) {
        await transaction`
          INSERT INTO teacher_preassignment (
            preassignment_name,
            teacher_id,
            subject_id,
            merge_lec_lab,
            section_code,
            is_active
          ) VALUES (
            ${normalizedName},
            ${assignment.teacherId},
            ${assignment.subjectId},
            false,
            ${assignment.sectionCode},
            true
          );
        `;
      }
    });

    await createLog(
      "",
      "create_teacher_pre-assignment_batch",
      `pre-assignment_name: ${normalizedName}, assignment_count: ${normalizedAssignments.length}`,
    );
    return { success: true, count: normalizedAssignments.length };
  } catch (error) {
    console.error("Failed to create teacher preassignment batch:", error);
    return {
      success: false,
      error:
        (error as Error).message || "Failed to create teacher preassignments.",
    };
  }
}

/* READ */
export async function fetchTeacherPreassignments(
  teacherId: string,
  preassignmentName?: string | null,
  limit: number = 100,
  offset: number = 0,
) {
  try {
    const data = await sql<TeacherPreassignmentRecord[]>`
      SELECT
        assignment.preassignment_id,
        assignment.preassignment_name,
        assignment.teacher_id,
        assignment.subject_id,
        assignment.merge_lec_lab,
        assignment.section_code,
        assignment.is_active,
        subject.course_name AS subject_name,
        subject.course_code,
        subject.program_code,
        subject.lecture_units,
        subject.lab_units,
        NULL::text AS department,
        subject.year_term
      FROM teacher_preassignment AS assignment
      JOIN subjects AS subject ON subject.subject_id = assignment.subject_id
      WHERE (${teacherId || null}::uuid IS NULL OR assignment.teacher_id = ${teacherId || null}::uuid)
        AND (${preassignmentName || null}::text IS NULL OR assignment.preassignment_name = ${preassignmentName || null})
      ORDER BY assignment.preassignment_id ASC
      LIMIT ${limit}
      OFFSET ${offset};
    `;

    return { success: true, data };
  } catch (error: unknown) {
    const errorMessage =
      error instanceof Error
        ? error.message
        : "Failed to fetch preassignments.";
    return { success: false, error: errorMessage, data: [] };
  }
}

/* UPDATE */
export async function updateTeacherPreassignment(
  preassignmentId: string,
  preassignmentName: string,
  teacherId: string,
  subjectId: string,
  mergeLecLab: boolean,
) {
  try {
    await sql`
      UPDATE teacher_preassignment
      SET preassignment_name = ${preassignmentName},
          teacher_id = ${teacherId},
          subject_id = ${subjectId},
          merge_lec_lab = ${mergeLecLab}
      WHERE preassignment_id = ${preassignmentId};
    `;

    await createLog(
      "",
      "update_teacher_pre-assignment",
      `pre-assignment_id: ${preassignmentId} | 
              pre-assignment_name: ${preassignmentName} | 
              teacherId: ${teacherId} | 
              subjectId: ${subjectId} | 
              mergeLecLab: ${mergeLecLab}
      `,
    );
    return { success: true };
  } catch (error) {
    console.error("Failed to update teacher preassignment:", error);
    return {
      success: false,
      error:
        (error as Error).message || "Failed to update teacher preassignment.",
    };
  }
}

/* ACTIVATE */
export async function activatePreassignmentTemplate(preassignmentName: string) {
  try {
    await sql.begin(async (transaction) => {
      await transaction`
        SELECT pg_advisory_xact_lock(0, hashtext('preassignment_template_activation'));
      `;

      const templates = await transaction<PreassignmentTemplateRecord[]>`
        SELECT * FROM preassignment_template_read(
          ${null},
          ${"preassignment_name"},
          ${"ASC"},
          ${0},
          ${0}
        );
      `;
      if (
        !templates.some(
          (template) => template.preassignment_name === preassignmentName,
        )
      ) {
        throw new Error("Teaching assignment period not found.");
      }

      for (const template of templates) {
        const config = withDefaultPreassignmentActive(template.config);
        config.active = template.preassignment_name === preassignmentName;
        await transaction`
          SELECT preassignment_template_update_config(
            ${template.preassignment_name},
            ${JSON.stringify(config)}::jsonb
          );
        `;
      }
    });

    await createLog(
      "",
      "activate_pre-assignment",
      `pre-assignment_name: ${preassignmentName}`,
    );
    return { success: true };
  } catch (error) {
    console.error("Failed to activate preassignment template:", error);
    return {
      success: false,
      error:
        (error as Error).message ||
        "Failed to activate teaching assignment period.",
    };
  }
}

/* UPDATE CONFIG */
export async function updateTeacherPreassignmentConfig(
  preassignment_name: string,
  config: PreassignmentTemplateConfig,
) {
  try {
    const normalizedConfig = withDefaultPreassignmentActive(config);
    await sql`
      SELECT preassignment_template_update_config(
        ${preassignment_name},
        ${JSON.stringify(normalizedConfig)}::jsonb
      );
    `;

    await createLog(
      "",
      "update_pre-assignment_constraints",
      `pre-assignment_name: ${preassignment_name} | constraints: ${JSON.stringify(normalizedConfig)}`,
    );
    return { success: true };
  } catch (error) {
    console.error("Failed to update preassignment config:", error);
    return {
      success: false,
      error:
        (error as Error).message || "Failed to update preassignment config.",
    };
  }
}

/* DELETE */
export async function deleteTeacherPreassignment(preassignmentId: string) {
  try {
    await sql`
      SELECT teacher_preassignment_delete(${preassignmentId});
    `;

    await createLog(
      "",
      "delete_teacher_preassignment",
      `pre-assignment_id: ${preassignmentId}`,
    );
    return { success: true };
  } catch (error) {
    console.error("Failed to delete teacher preassignment:", error);
    return {
      success: false,
      error:
        (error as Error).message || "Failed to delete teacher preassignment.",
    };
  }
}

/* COUNT */
export async function fetchTeacherPreassignmentsCount(
  preassignmentName: string | null = null,
  department: string = "ALL",
  search: string | null = null,
) {
  try {
    const [result] = await sql<{ teacher_preassignment_count: number }[]>`
      SELECT teacher_preassignment_count(
        ${preassignmentName || null},
        ${department},
        ${search || null}
      );
    `;

    return {
      success: true,
      count: result?.teacher_preassignment_count ?? 0,
    };
  } catch (error) {
    console.error("Failed to fetch teacher preassignment count:", error);
    return {
      success: false,
      error:
        (error as Error).message || "Failed to count teacher preassignments.",
      count: 0,
    };
  }
}

/**************
 * TEACHER AQ *
 **************/

// Define a type for safe JSON payloads
export type JSONValue =
  string | number | boolean | null | JSONValue[] | { [key: string]: JSONValue };

interface ImportBatchDbResult {
  input_index: number;
  row_num: number;
  success: boolean;
  record_id: string | null;
  error: string | null;
  updated?: boolean;
}

export interface ImportBatchOutcome {
  inputIndex: number;
  rowNum: number;
  success: boolean;
  recordId?: string;
  error?: string;
  updated?: boolean;
  unchanged?: boolean;
}

interface ExistingProgramImportRecord {
  program_code: string;
  program_name: string | null;
  year_level: string | null;
  students: unknown;
}

function normalizeProgramImportJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeProgramImportJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, nestedValue]) => [key, normalizeProgramImportJson(nestedValue)]),
    );
  }
  return value;
}

function matchesProgramImport(
  existing: ExistingProgramImportRecord,
  item: ProgramImportBatchItem,
): boolean {
  return (
    existing.program_name === (item.program_name ?? null) &&
    existing.year_level === (item.year_level ?? null) &&
    JSON.stringify(normalizeProgramImportJson(existing.students)) ===
      JSON.stringify(normalizeProgramImportJson(item.students ?? []))
  );
}

export interface AQRecord {
  aq_id: string;
  pscs_id: string;
  aq: string;
  contents: Record<string, JSONValue>;
  approved: string;
  created_at: string;
}

export interface TeacherWithAqRecord {
  teacher_id: string;
  pscs_id: string;
  teacher_code: string;
  full_name: string;
  email: string;
  department: string;
  status: string;
  aq_count: number;
}

/* FETCH TEACHERS WITH AQ COUNT */
export async function fetchTeachersWithAq(
  search: string | null = null,
  status: string = "All Active & On Leave",
  department: string = "All Departments",
  sortBy: string = "surname",
  sortDir: string = "ASC",
  limit: number = 10,
  page: number = 1,
) {
  try {
    const offset = limit > 0 ? (page - 1) * limit : 0;

    const data = await sql<TeacherWithAqRecord[]>`
      SELECT * FROM teachers_with_aq_read(
        ${search || null},
        ${status},
        ${department},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
                    );
    `;

    return { success: true, data };
  } catch (error) {
    console.error("Failed to fetch teachers with AQ:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch teachers.",
      data: [],
    };
  }
}

/* COUNT TEACHERS WITH AQ FILTERS */
export async function fetchTeachersWithAqCount(
  search: string | null = null,
  status: string = "All Active & On Leave",
  department: string = "All Departments",
) {
  try {
    const [result] = await sql<{ teachers_with_aq_count: number }[]>`
      SELECT teachers_with_aq_count(
               ${search || null},
               ${status},
               ${department}
             );
    `;

    return { success: true, count: result?.teachers_with_aq_count ?? 0 };
  } catch (error) {
    console.error("Failed to count teachers with AQ:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to count teachers.",
      count: 0,
    };
  }
}

/* CREATE */
export async function createTeacherAQ(
  pscsId: string,
  aq: string,
  contents: Record<string, JSONValue> = {},
  approved: string = "Pending",
) {
  try {
    const [result] = await sql<{ teacher_aq_create: string }[]>`
      SELECT teacher_aq_create(
               ${pscsId},
               ${aq},
               ${sql.json(contents as unknown as JSONValue)},
               ${approved}
             );
    `;

    await createLog(
      "",
      "create_teacher_aq",
      `pscs_id: ${pscsId}, aq: ${aq}, contents: ${contents}, status: ${approved}`,
    );
    return { success: true, aq_id: result?.teacher_aq_create };
  } catch (error) {
    console.error("Failed to create teacher AQ record:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create teacher AQ record.",
    };
  }
}

export interface TeacherAQImportBatchItem {
  rowNum: number;
  pscs_id: string;
  aq: string;
  contents: Record<string, JSONValue>;
  approved: string;
}

export async function createTeacherAQBatch(items: TeacherAQImportBatchItem[]) {
  if (items.length === 0)
    return { success: true, results: [] as ImportBatchOutcome[] };

  try {
    const dbResults = await sql<ImportBatchDbResult[]>`
      SELECT *
      FROM public.teacher_aq_import_batch(
        ${sql.json(items as unknown as JSONValue)}::jsonb
      );
    `;

    await Promise.all(
      dbResults
        .filter((result) => result.success)
        .map((result) => {
          const item = items[result.input_index - 1];
          if (!item) return Promise.resolve();
          return createLog(
            "",
            "create_teacher_aq",
            `pscs_id: ${item.pscs_id}, aq: ${item.aq}, contents: ${item.contents}, status: ${item.approved}`,
          );
        }),
    );

    const results: ImportBatchOutcome[] = dbResults.map((result) => ({
      inputIndex: result.input_index,
      rowNum: result.row_num,
      success: result.success,
      ...(result.record_id ? { recordId: result.record_id } : {}),
      ...(result.error ? { error: result.error } : {}),
    }));

    return { success: true, results };
  } catch (error) {
    console.error("Failed to create teacher AQ batch:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create teacher AQ records.",
      results: [],
    };
  }
}

/* READ */
export async function fetchTeacherAQRecords(
  search: string | null = null,
  pscsId: string | null = null,
  approved: string | null = null,
  sortBy: string = "created_at",
  sortDir: string = "DESC",
  limit: number = 10,
  page: number = 1,
) {
  try {
    const offset = limit > 0 ? (page - 1) * limit : 0;

    const data = await sql<AQRecord[]>`
      SELECT * FROM teacher_aq_read(
        ${search || null},
        ${pscsId || null},
        ${approved || null},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
                    );
    `;

    return { success: true, data };
  } catch (error) {
    console.error("Failed to fetch teacher AQ records:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch teacher AQ records.",
      data: [],
    };
  }
}

/* UPDATE */
export async function updateTeacherAQ(
  aqId: string,
  pscsId: string,
  aq: string,
  contents: Record<string, JSONValue>,
  approved: string,
) {
  try {
    await sql`
      SELECT teacher_aq_update(
               ${aqId},
               ${pscsId},
               ${aq},
               ${sql.json(contents as unknown as JSONValue)},
               ${approved}
             );
    `;
    await createLog(
      "",
      "update_teacher_aq",
      `pscs_id: ${pscsId} | aq: ${aq} | status: ${approved}`,
    );
    return { success: true };
  } catch (error) {
    console.error("Failed to update teacher AQ record:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to update teacher AQ record.",
    };
  }
}

/* DELETE */
export async function deleteTeacherAQ(aqId: string) {
  try {
    await sql`
      SELECT teacher_aq_delete(${aqId});
    `;

    await createLog("", "delete_teacher_aq", `teacher_aq_id: ${aqId}`);
    return { success: true };
  } catch (error) {
    console.error("Failed to delete teacher AQ record:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to delete teacher AQ record.",
    };
  }
}

/* COUNT */
export async function fetchTeacherAQCount(
  search: string | null = null,
  pscsId: string | null = null,
  approved: string | null = null,
) {
  try {
    const [result] = await sql<{ teacher_aq_count: number }[]>`
      SELECT teacher_aq_count(
               ${search || null},
               ${pscsId || null},
               ${approved || null}
             );
    `;

    return { success: true, count: result?.teacher_aq_count ?? 0 };
  } catch (error) {
    console.error("Failed to count teacher AQ records:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to count teacher AQ records.",
      count: 0,
    };
  }
}

/*******
 * MAQ *
 *******/

export interface MaqClusterRecord {
  cluster_name: string;
}
export interface MaqRecord {
  aq: string;
}
export interface MaqClusterEntryItem {
  mce_id: string;
  aq: string;
}
export interface MaqClusterWithEntriesRecord {
  cluster_name: string;
  entries: MaqClusterEntryItem[];
}

/** MAQ **/

/* FETCH MAQ (READ) */
export async function fetchMaq(
  search: string | null = null,
  sortBy: string = "aq",
  sortDir: string = "ASC",
  limit: number = 10,
  page: number = 1,
) {
  try {
    const offset = limit > 0 ? (page - 1) * limit : 0;

    const data = await sql<MaqRecord[]>`
      SELECT * FROM maq_read(
        ${search || null},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
                    );
    `;

    return {
      success: true,
      data,
    };
  } catch (error) {
    console.error("Failed to fetch MAQ records:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch MAQ records.",
      data: [],
    };
  }
}

/* FETCH MAQ COUNT */
export async function fetchMaqCount(search: string | null = null) {
  try {
    const [result] = await sql<{ maq_count: number }[]>`
      SELECT maq_count(${search || null});
    `;

    return {
      success: true,
      count: result?.maq_count ?? 0,
    };
  } catch (error) {
    console.error("Failed to fetch MAQ count:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to count MAQ records.",
      count: 0,
    };
  }
}

/* CREATE MAQ */
export async function createMaq(actor: string, aq: string) {
  try {
    const [result] = await sql<{ maq_create: string }[]>`
      SELECT maq_create(${aq});
    `;

    await createLog("", "create_maq", `aq: '${aq}'`);

    return {
      success: true,
      aq: result?.maq_create,
    };
  } catch (error) {
    console.error("Failed to create MAQ record:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create MAQ record.",
    };
  }
}

export interface MaqImportBatchItem {
  rowNum: number;
  aq: string;
}

export async function createMaqBatch(
  actor: string,
  items: MaqImportBatchItem[],
) {
  if (items.length === 0)
    return { success: true, results: [] as ImportBatchOutcome[] };

  try {
    const dbResults = await sql<ImportBatchDbResult[]>`
      SELECT *
      FROM public.maq_import_batch(
        ${sql.json(items as unknown as JSONValue)}::jsonb
      );
    `;

    await Promise.all(
      dbResults
        .filter((result) => result.success)
        .map((result) => {
          const item = items[result.input_index - 1];
          if (!item) return Promise.resolve();
          return createLog("", "create_maq", `aq: '${item.aq}'`);
        }),
    );

    const results: ImportBatchOutcome[] = dbResults.map((result) => ({
      inputIndex: result.input_index,
      rowNum: result.row_num,
      success: result.success,
      ...(result.record_id ? { recordId: result.record_id } : {}),
      ...(result.error ? { error: result.error } : {}),
    }));

    return { success: true, results };
  } catch (error) {
    console.error("Failed to create MAQ batch:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create MAQ records.",
      results: [],
    };
  }
}

/* DELETE MAQ */
export async function deleteMaq(actor: string, aq: string) {
  try {
    await sql`
      SELECT maq_delete(${aq});
    `;

    await createLog("", "delete_maq", `aq: '${aq}'`);

    return { success: true };
  } catch (error) {
    console.error("Failed to delete MAQ record:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to delete MAQ record.",
    };
  }
}

/** --- MAQ Cluster ---  **/

/* CREATE MAQ CLUSTER */
export async function createMaqCluster(actor: string, clusterName: string) {
  try {
    const [result] = await sql<{ maq_cluster_create: string }[]>`
      SELECT maq_cluster_create(${clusterName});
    `;

    await createLog("", "create_maq_cluster", `cluster_name: '${clusterName}'`);

    return {
      success: true,
      clusterName: result?.maq_cluster_create,
    };
  } catch (error) {
    console.error("Failed to create MAQ cluster:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create MAQ cluster.",
    };
  }
}

/* FETCH MAQ CLUSTERS (READ) */
export async function fetchMaqClusters(
  search: string | null = null,
  limit: number = 10,
  page: number = 1,
) {
  try {
    const offset = limit > 0 ? (page - 1) * limit : 0;

    const data = await sql<MaqClusterRecord[]>`
      SELECT * FROM maq_cluster_read(
        ${search || null},
        ${limit},
        ${offset}
                    );
    `;

    return {
      success: true,
      data,
    };
  } catch (error) {
    console.error("Failed to fetch MAQ clusters:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch MAQ clusters.",
      data: [],
    };
  }
}

/* FETCH MAQ CLUSTERS COUNT */
export async function fetchMaqClustersCount(search: string | null = null) {
  try {
    const [result] = await sql<{ maq_cluster_count: number }[]>`
      SELECT maq_cluster_count(${search || null});
    `;

    return {
      success: true,
      count: result?.maq_cluster_count ?? 0,
    };
  } catch (error) {
    console.error("Failed to fetch MAQ clusters count:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to count MAQ clusters.",
      count: 0,
    };
  }
}

/* FETCH MAQ CLUSTERS WITH ENTRIES (READ) */
export async function fetchMaqClustersWithEntries(
  search: string | null = null,
  sortBy: string = "cluster_name",
  sortDir: string = "ASC",
  limit: number = 10,
  page: number = 1,
) {
  try {
    const offset = limit > 0 ? (page - 1) * limit : 0;

    const data = await sql<MaqClusterWithEntriesRecord[]>`
      SELECT * FROM maq_cluster_with_entries_read(
        ${search || null},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
                    );
    `;

    return {
      success: true,
      data,
    };
  } catch (error) {
    console.error("Failed to fetch MAQ clusters with entries:", error);
    return {
      success: false,
      error:
        (error as Error).message ||
        "Failed to fetch MAQ clusters with entries.",
      data: [],
    };
  }
}

export async function deleteMaqCluster(actor: string, clusterName: string) {
  try {
    await sql`
      SELECT maq_cluster_delete(${clusterName});
    `;

    await createLog("", "delete_maq_cluster", `cluster_name: '${clusterName}'`);

    return { success: true };
  } catch (error) {
    console.error("Failed to delete MAQ cluster:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to delete MAQ cluster.",
    };
  }
}

/** Cluster Entries **/

export async function syncMaqClusterEntries(
  actor: string,
  clusterName: string,
  aqs: string[],
) {
  try {
    await sql`
      SELECT maq_cluster_entries_sync(
               ${clusterName},
               ${aqs}::text[]
             );
    `;

    await createLog(
      "",
      "sync_maq_cluster_entries",
      `cluster_name: '${clusterName}', count: ${aqs.length}`,
    );

    return { success: true };
  } catch (error) {
    console.error("Failed to sync MAQ cluster entries:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to sync cluster entries.",
    };
  }
}

export interface MaqClusterImportBatchItem {
  rowNum: number;
  clusterName: string;
  aqs: string[];
}

interface MaqClusterImportDbResult extends ImportBatchDbResult {
  cluster_created: boolean;
  entries_synced: boolean;
}

export async function createMaqClusterImportBatch(
  actor: string,
  items: MaqClusterImportBatchItem[],
) {
  if (items.length === 0)
    return { success: true, results: [] as ImportBatchOutcome[] };

  try {
    const dbResults = await sql<MaqClusterImportDbResult[]>`
      SELECT *
      FROM public.maq_cluster_import_batch(
        ${sql.json(items as unknown as JSONValue)}::jsonb
      );
    `;

    await Promise.all(
      dbResults.flatMap((result) => {
        const item = items[result.input_index - 1];
        if (!item) return [];

        const logs: Promise<void>[] = [];
        if (result.cluster_created) {
          logs.push(
            createLog(
              "",
              "create_maq_cluster",
              `cluster_name: '${item.clusterName}'`,
            ),
          );
        }
        if (result.entries_synced) {
          logs.push(
            createLog(
              "",
              "sync_maq_cluster_entries",
              `cluster_name: '${item.clusterName}', count: ${item.aqs.length}`,
            ),
          );
        }
        return logs;
      }),
    );

    const results: ImportBatchOutcome[] = dbResults.map((result) => ({
      inputIndex: result.input_index,
      rowNum: result.row_num,
      success: result.success,
      ...(result.record_id ? { recordId: result.record_id } : {}),
      ...(result.error ? { error: result.error } : {}),
    }));

    return { success: true, results };
  } catch (error) {
    console.error("Failed to create MAQ cluster batch:", error);
    return {
      success: false,
      error:
        (error as Error).message || "Failed to create MAQ cluster records.",
      results: [],
    };
  }
}

/********
 * FCCE *
 ********/

export type ArchivedMode = "ACTIVE" | "ARCHIVED" | "BOTH";

export interface FcceInput {
  pscs_id: string;
  course_name: string;
  ay_sem?: string | null;
  pass?: boolean;
  archived?: boolean;
}

export interface FcceRecord {
  fcce_id: string;
  pscs_id: string;
  teacher_name: string;
  course_name: string;
  pass: boolean;
  ay_sem: string | null;
  created_at: string;
  archived: boolean;
}

/* FETCH FCCE RECORDS (READ) */
export async function fetchFcce(
  search: string | null = null,
  aySem: string = "ALL",
  archivedMode: ArchivedMode = "ACTIVE",
  sortBy: string = "created_at",
  sortDir: string = "DESC",
  limit: number = 10,
  page: number | string = 1,
) {
  try {
    const pageNum = Math.max(1, parseInt(String(page), 10) || 1);
    const offset = limit > 0 ? (pageNum - 1) * limit : 0;

    const data = await sql<FcceRecord[]>`
      SELECT * FROM fcce_read(
        ${search || null},
        ${aySem},
        ${archivedMode},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
      );
    `;

    return {
      success: true,
      data,
    };
  } catch (error) {
    console.error("Failed to fetch FCCE records:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch FCCE records.",
      data: [],
    };
  }
}

/* COUNT FCCE RECORDS */
export async function fetchFcceCount(
  search: string | null = null,
  aySem: string = "ALL",
  archivedMode: ArchivedMode = "ACTIVE",
) {
  try {
    const [result] = await sql<{ fcce_count: number }[]>`
      SELECT fcce_count(
                 ${search || null},
                 ${aySem},
                 ${archivedMode}
             );
    `;

    return {
      success: true,
      count: result?.fcce_count ?? 0,
    };
  } catch (error) {
    console.error("Failed to fetch FCCE count:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to count FCCE records.",
      count: 0,
    };
  }
}

/* CREATE FCCE RECORD */
export async function createFcce(actor: string, input: FcceInput) {
  try {
    const [result] = await sql<{ fcce_create: string }[]>`
      SELECT fcce_create(
                 ${input.pscs_id},
                 ${input.course_name},
                 ${input.ay_sem ?? null},
                 ${input.pass ?? false},
                 ${input.archived ?? false}
             );
    `;

    await createLog(
      "",
      "create_fcce",
      `pscs_id: '${input.pscs_id}', course_name: '${input.course_name}', ay_sem: '${input.ay_sem ?? "N/A"}'`,
    );

    return {
      success: true,
      fcceId: result?.fcce_create,
    };
  } catch (error) {
    console.error("Failed to create FCCE record:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create FCCE record.",
    };
  }
}

export interface FcceImportBatchItem extends FcceInput {
  rowNum: number;
}

export async function createFcceBatch(
  actor: string,
  items: FcceImportBatchItem[],
) {
  if (items.length === 0)
    return { success: true, results: [] as ImportBatchOutcome[] };

  try {
    const dbResults = await sql<ImportBatchDbResult[]>`
      SELECT *
      FROM public.fcce_import_batch(
        ${sql.json(items as unknown as JSONValue)}::jsonb
      );
    `;

    await Promise.all(
      dbResults
        .filter((result) => result.success)
        .map((result) => {
          const item = items[result.input_index - 1];
          if (!item) return Promise.resolve();
          return createLog(
            "",
            "create_fcce",
            `pscs_id: '${item.pscs_id}', course_name: '${item.course_name}', ay_sem: '${item.ay_sem ?? "N/A"}'`,
          );
        }),
    );

    const results: ImportBatchOutcome[] = dbResults.map((result) => ({
      inputIndex: result.input_index,
      rowNum: result.row_num,
      success: result.success,
      ...(result.record_id ? { recordId: result.record_id } : {}),
      ...(result.error ? { error: result.error } : {}),
    }));

    return { success: true, results };
  } catch (error) {
    console.error("Failed to create FCCE batch:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create FCCE records.",
      results: [],
    };
  }
}

/* UPDATE FCCE RECORD */
export async function updateFcce(
  actor: string,
  fcceId: string,
  input: Partial<FcceInput>,
) {
  try {
    await sql`
      SELECT fcce_update(
                 ${fcceId}::UUID,
                 ${input.pscs_id ?? null},
                 ${input.course_name ?? null},
                 ${input.ay_sem ?? null},
                 ${input.pass ?? null},
                 ${input.archived ?? null}
             );
    `;

    await createLog(
      "",
      "update_fcce",
      `
        fcce_id: '${fcceId}' | 
        pscs_id: '${input.pscs_id ?? null}' | 
        course_name: '${input.course_name ?? null}' | 
        ay_sem: '${input.ay_sem ?? null}' | 
        pass: '${input.pass ?? null}' | 
        archived: '${input.archived ?? null}' | 
      `,
    );

    return { success: true };
  } catch (error) {
    console.error("Failed to update FCCE record:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to update FCCE record.",
    };
  }
}

/* DELETE FCCE RECORD */
export async function deleteFcce(actor: string, fcceId: string) {
  try {
    await sql`
      SELECT fcce_delete(${fcceId}::UUID);
    `;

    await createLog("", "delete_fcce", `fcce_id: '${fcceId}'`);

    return { success: true };
  } catch (error) {
    console.error("Failed to delete FCCE record:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to delete FCCE record.",
    };
  }
}

/* ARCHIVE ALL ACTIVE FCCE RECORDS */
export async function archiveAllActiveFcce(actor: string) {
  try {
    const [result] = await sql<{ fcce_archive_all_active: number }[]>`
      SELECT fcce_archive_all_active();
    `;

    const count = result?.fcce_archive_all_active ?? 0;

    await createLog(
      "",
      "archive_all_active_fcce",
      `archived ${count} record(s)`,
    );

    return {
      success: true,
      archivedCount: count,
    };
  } catch (error) {
    console.error("Failed to archive active FCCE records:", error);
    return {
      success: false,
      error:
        (error as Error).message || "Failed to archive active FCCE records.",
      archivedCount: 0,
    };
  }
}

/* FETCH UNMATCHED FCCE RECORDS (READ) */
export async function fetchFcceUnmatched(
  search: string | null = null,
  aySem: string = "ALL",
  archivedMode: ArchivedMode = "ACTIVE",
  sortBy: string = "created_at",
  sortDir: string = "DESC",
  limit: number = 10,
  page: number | string = 1,
) {
  try {
    const pageNum = Math.max(1, parseInt(String(page), 10) || 1);
    const offset = limit > 0 ? (pageNum - 1) * limit : 0;

    const data = await sql<FcceRecord[]>`
      SELECT * FROM fcce_read_unmatched(
        ${search || null},
        ${aySem},
        ${archivedMode},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
      );
    `;

    return {
      success: true,
      data,
    };
  } catch (error) {
    console.error("Failed to fetch unmatched FCCE records:", error);
    return {
      success: false,
      error:
        (error as Error).message || "Failed to fetch unmatched FCCE records.",
      data: [],
    };
  }
}

/* COUNT UNMATCHED FCCE RECORDS */
export async function fetchFcceUnmatchedCount(
  search: string | null = null,
  aySem: string = "ALL",
  archivedMode: ArchivedMode = "ACTIVE",
) {
  try {
    const [result] = await sql<{ fcce_count_unmatched: number }[]>`
      SELECT fcce_count_unmatched(
                 ${search || null},
                 ${aySem},
                 ${archivedMode}
             );
    `;

    return {
      success: true,
      count: result?.fcce_count_unmatched ?? 0,
    };
  } catch (error) {
    console.error("Failed to count unmatched FCCE records:", error);
    return {
      success: false,
      error:
        (error as Error).message || "Failed to count unmatched FCCE records.",
      count: 0,
    };
  }
}

/******************
 * CONFIGURATIONS *
 ******************/

/** --- Generate Default Settings --- **/

export async function seedConfiguration(): Promise<boolean> {
  try {
    const [result] = await sql<{ configuration_seed_default: boolean }[]>`
      SELECT configuration_seed_default();
    `;

    return result?.configuration_seed_default ?? false;
  } catch (error) {
    console.error("Failed to seed default configurations:", error);
    return false;
  }
}
export async function seedRoomTypes(): Promise<boolean> {
  try {
    const [result] = await sql<{ seed_room_types: boolean }[]>`
      SELECT seed_room_types();
    `;

    return result?.seed_room_types ?? false;
  } catch (error) {
    console.error("Failed to seed room types:", error);
    return false;
  }
}
export async function seedDepartments(): Promise<boolean> {
  try {
    const [result] = await sql<{ seed_departments: boolean }[]>`
      SELECT seed_departments();
    `;

    return result?.seed_departments ?? false;
  } catch (error) {
    console.error("Failed to seed departments:", error);
    return false;
  }
}

/** --- Unit Multipliers --- **/

export type UnitMultiplierApplyMode =
  | "Always"
  | "If Lab has entry"
  | "If Lec has entry"
  | "Disabled";

const unitMultiplierApplyModes = {
  lecture: ["Always", "If Lab has entry", "Disabled"],
  laboratory: ["Always", "If Lec has entry", "Disabled"],
} as const;

function normalizeUnitMultiplierApplyMode(
  value: string | null,
  fieldType: "lecture" | "laboratory",
): UnitMultiplierApplyMode {
  const allowedModes = unitMultiplierApplyModes[fieldType];
  return allowedModes.some((mode) => mode === value)
    ? (value as UnitMultiplierApplyMode)
    : "Always";
}

export interface UnitMultiplierRecord {
  unit_multiplier_id: string;
  shs_lec: number | null;
  shs_lab: number | null;
  tertiary_lec: number | null;
  tertiary_lab: number | null;
  shs_lec_apply: UnitMultiplierApplyMode;
  shs_lab_apply: UnitMultiplierApplyMode;
  tertiary_lec_apply: UnitMultiplierApplyMode;
  tertiary_lab_apply: UnitMultiplierApplyMode;
}

interface UpdateUnitMultiplierParams {
  unitMultiplierId: string;
  shsLec: number | null;
  shsLab: number | null;
  tertiaryLec: number | null;
  tertiaryLab: number | null;
  shsLecApply: UnitMultiplierApplyMode;
  shsLabApply: UnitMultiplierApplyMode;
  tertiaryLecApply: UnitMultiplierApplyMode;
  tertiaryLabApply: UnitMultiplierApplyMode;
}

export async function fetchUnitMultipliers(): Promise<{
  success: boolean;
  data: UnitMultiplierRecord[];
  error?: string;
}> {
  try {
    const rows = await sql<
      {
        unit_multiplier_id: string;
        shs_lec: number | string | null;
        shs_lab: number | string | null;
        tertiary_lec: number | string | null;
        tertiary_lab: number | string | null;
        shs_lec_apply: string | null;
        shs_lab_apply: string | null;
        tertiary_lec_apply: string | null;
        tertiary_lab_apply: string | null;
      }[]
    >`
      SELECT * FROM public.unit_multiplier_read();
    `;

    return {
      success: true,
      data: rows.map((row) => ({
        unit_multiplier_id: row.unit_multiplier_id,
        shs_lec: row.shs_lec === null ? null : Number(row.shs_lec),
        shs_lab: row.shs_lab === null ? null : Number(row.shs_lab),
        tertiary_lec:
          row.tertiary_lec === null ? null : Number(row.tertiary_lec),
        tertiary_lab:
          row.tertiary_lab === null ? null : Number(row.tertiary_lab),
        shs_lec_apply: normalizeUnitMultiplierApplyMode(
          row.shs_lec_apply,
          "lecture",
        ),
        shs_lab_apply: normalizeUnitMultiplierApplyMode(
          row.shs_lab_apply,
          "laboratory",
        ),
        tertiary_lec_apply: normalizeUnitMultiplierApplyMode(
          row.tertiary_lec_apply,
          "lecture",
        ),
        tertiary_lab_apply: normalizeUnitMultiplierApplyMode(
          row.tertiary_lab_apply,
          "laboratory",
        ),
      })),
    };
  } catch (error) {
    console.error("Failed to fetch unit multipliers:", error);
    return {
      success: false,
      data: [],
      error: (error as Error).message || "Failed to fetch unit multipliers.",
    };
  }
}

export async function updateUnitMultiplier({
  unitMultiplierId,
  shsLec,
  shsLab,
  tertiaryLec,
  tertiaryLab,
  shsLecApply,
  shsLabApply,
  tertiaryLecApply,
  tertiaryLabApply,
}: UpdateUnitMultiplierParams): Promise<{ success: boolean; error?: string }> {
  const allowedMultipliers = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  const values = [shsLec, shsLab, tertiaryLec, tertiaryLab];
  if (
    values.some(
      (value) =>
        value !== null && (!Number.isFinite(value) || value < 0.5 || value > 2),
    )
  ) {
    return {
      success: false,
      error: "Choose a valid application mode for each unit multiplier.",
    };
  }

  try {
    await sql`
      SELECT public.unit_multiplier_update(
        ${unitMultiplierId}::UUID,
        ${shsLec}::NUMERIC,
        ${shsLab}::NUMERIC,
        ${tertiaryLec}::NUMERIC,
        ${tertiaryLab}::NUMERIC,
        ${shsLecApply}::TEXT,
        ${shsLabApply}::TEXT,
        ${tertiaryLecApply}::TEXT,
        ${tertiaryLabApply}::TEXT
      );
    `;

    return { success: true };
  } catch (error) {
    console.error("Failed to update unit multipliers:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to update unit multipliers.",
    };
  }
}

export async function resetUnitMultiplierDefaults(): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    await sql`SELECT public.unit_multiplier_default();`;
    return { success: true };
  } catch (error) {
    console.error("Failed to reset unit multiplier defaults:", error);
    return {
      success: false,
      error:
        (error as Error).message || "Failed to reset unit multiplier defaults.",
    };
  }
}

/** --- Break Period --- **/

interface BreakPeriod {
  break_id: string;
  break_description: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
}

// Count Break Period
export async function fetchBreakPeriodsCount(search?: string | null) {
  try {
    const pSearch = search ?? null;

    const [result] = await sql<{ count: number }[]>`
      SELECT break_periods_count(${pSearch}) AS count;
    `;

    return {
      success: true,
      count: Number(result?.count ?? 0),
    };
  } catch (error) {
    console.error("Database fetch error:", error);
    return {
      success: false,
      error: (error as Error).message,
      count: 0,
    };
  }
}

// Create Break Period
export async function createBreakPeriod(
  user: string,
  description: string,
  dayOfWeek: number,
  startTime: string,
  endTime: string,
) {
  try {
    const [result] = await sql<{ break_id: string }[]>`
      SELECT break_periods_create(
               ${description},
               ${dayOfWeek},
               ${startTime}::TIME,
               ${endTime}::TIME
             ) AS break_id;
    `;

    await createLog(
      user,
      "create_break_period",
      `description: '${description}' | day: '${dayOfWeek}' | start: '${startTime}' | end: '${endTime}'`,
    );
    return { success: true, data: result };
  } catch (error) {
    console.error("Failed to insert break period:", error);
    return { success: false, error: (error as Error).message };
  }
}

// Read Break Period
export async function fetchBreakPeriods(
  search?: string | null,
  sortby?: string,
  sortdir?: string,
  limit?: number,
  page?: number,
) {
  try {
    const pSearch = search ?? null;
    const pSortBy = sortby ?? "break_description";
    const pSortDir = sortdir ?? "ASC";
    const pLimit = limit ?? 10;
    const pPage = page ?? 1;

    const offset = Math.max(0, (pPage - 1) * pLimit);

    // Pass { prepare: false } to bypass the cached query plan error
    const breakPeriods = await sql<BreakPeriod[]>`
      SELECT * FROM break_periods_read(
        ${pSearch}, 
        ${pSortBy}, 
        ${pSortDir}, 
        ${pLimit}, 
        ${offset}
      );
    `; // or pass { prepare: false } depending on your client syntax

    return { success: true, data: breakPeriods };
  } catch (error) {
    console.error("Database sync error:", error);
    return { success: false, error: (error as Error).message };
  }
}

// Update Break Period
export async function updateBreakPeriod(
  user: string,
  breakId: string,
  description: string,
  dayOfWeek: number,
  startTime: string,
  endTime: string,
) {
  try {
    await sql`
      SELECT break_periods_update(
        ${breakId}::UUID,
        ${description},
        ${dayOfWeek},
        ${startTime}::TIME,
        ${endTime}::TIME
      );
    `;

    await createLog(
      user,
      "update_break_period",
      `break_period_id: '${breakId}' | description: '${description}' | day: '${dayOfWeek}' | start: '${startTime}' | end: '${endTime}'`,
    );

    return {
      success: true, // 👈 Explicitly return true since it completed without throwing
    };
  } catch (error) {
    console.error("Failed to update break period:", error);
    return {
      success: false,
      error: (error as Error).message,
    };
  }
}

// Delete Break Period
export async function deleteBreakPeriod(user: string, breakId: string) {
  try {
    const [result] = await sql<{ break_periods_delete: boolean }[]>`
      SELECT break_periods_delete(${breakId}::UUID);
    `;

    await createLog(
      user,
      "delete_break_period",
      `break_period_id: '${breakId}'`,
    );
    return {
      success: result?.break_periods_delete ?? false,
    };
  } catch (error) {
    console.error("Failed to delete break period:", error);
    return {
      success: false,
      error: (error as Error).message,
    };
  }
}

/** --- Faculty Load --- **/

export interface Configuration {
  configuration_id: string;
  active_schedule: string | null;
  faculty_load: {
    full_time: number;
    part_time_full_load: number;
    part_time: number;
  };
  max_students: number;
  overload_max: number;
  prep_limits: {
    full_time: number;
    part_time_full_load: number;
    part_time: number;
  };
}

interface FetchFacultyLoadConfigParams {
  search?: string | null;
  sortBy?: string;
  sortDir?: "ASC" | "DESC";
  limit?: number;
  page?: number;
}

interface UpdateFacultyLoadParams {
  userEmail: string;
  fullTime: number;
  partTimeFullLoad: number;
  partTime: number;
  configurationId?: string;
}

interface UpdatePrepLimitsParams {
  userEmail: string;
  fullTime: number;
  partTimeFullLoad: number;
  partTime: number;
  configurationId?: string;
}

interface UpdateOverloadMaxParams {
  userEmail: string;
  overloadMax: number;
  configurationId?: string;
}

// Read Faculty Load
export async function fetchFacultyLoadConfig({
  search = null,
  sortBy = "configuration_id",
  sortDir = "ASC",
  limit = 10,
  page = 1,
}: FetchFacultyLoadConfigParams = {}) {
  try {
    const offset = Math.max(0, (page - 1) * limit);

    const configs = await sql<Configuration[]>`
      SELECT * FROM configuration_read(
        ${search},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
      );
    `;

    return {
      success: true,
      data: configs,
    };
  } catch (error) {
    console.error("Failed to fetch faculty load configurations:", error);
    return {
      success: false,
      error: (error as Error).message,
      data: [],
    };
  }
}

// --- Updates --- //
export async function updateFacultyLoad({
  userEmail,
  fullTime,
  partTimeFullLoad,
  partTime,
  configurationId,
}: UpdateFacultyLoadParams): Promise<{ success: boolean; error?: string }> {
  // Client/Server Action Validation Check
  if (fullTime > 30 || partTimeFullLoad > 30 || partTime > 30) {
    return {
      success: false,
      error: "Faculty load parameters cannot exceed 30 hours.",
    };
  }

  try {
    await sql`
      CALL configuration_update_faculty_load(
        ${fullTime},
        ${partTimeFullLoad},
        ${partTime},
        ${configurationId ?? null}::UUID
      );
    `;

    const logDetails = `full_time: ${fullTime} | part_time_full_load: ${partTimeFullLoad} | part_time: ${partTime}`;
    await createLog(userEmail, "update_faculty_load", logDetails);

    return { success: true };
  } catch (error) {
    console.error("Failed to update faculty load configurations:", error);
    return {
      success: false,
      error: (error as Error).message,
    };
  }
}

export async function updatePrepLimits({
  userEmail,
  fullTime,
  partTimeFullLoad,
  partTime,
  configurationId,
}: UpdatePrepLimitsParams): Promise<{ success: boolean; error?: string }> {
  if (fullTime > 10 || partTimeFullLoad > 10 || partTime > 10) {
    return {
      success: false,
      error: "Preparation limits cannot exceed 10.",
    };
  }

  try {
    await sql`
      CALL configuration_update_prep_limits(
        ${fullTime},
        ${partTimeFullLoad},
        ${partTime},
        ${configurationId ?? null}::UUID
      );
    `;

    const logDetails = `full_time: ${fullTime} | part_time_full_load: ${partTimeFullLoad} | part_time: ${partTime}`;
    await createLog(userEmail, "update_prep_limits", logDetails);

    return { success: true };
  } catch (error) {
    console.error("Failed to update prep limits configurations:", error);
    return {
      success: false,
      error: (error as Error).message,
    };
  }
}

export async function updateOverloadMax({
  userEmail,
  overloadMax,
  configurationId,
}: UpdateOverloadMaxParams): Promise<{ success: boolean; error?: string }> {
  if (overloadMax > 10) {
    return {
      success: false,
      error: "Overload max cannot exceed 10.",
    };
  }

  try {
    await sql`
      CALL configuration_update_overload_max(
        ${overloadMax},
        ${configurationId ?? null}::UUID
      );
    `;

    const logDetails = `overload_max: ${overloadMax}`;
    await createLog(userEmail, "update_overload_max", logDetails);

    return { success: true };
  } catch (error) {
    console.error("Failed to update overload max configurations:", error);
    return {
      success: false,
      error: (error as Error).message,
    };
  }
}

/** --- Class Settings --- **/

interface UpdateEnrollmentConstraintsParams {
  userEmail: string;
  maxStudentsPerSection: number;
}

export async function updateEnrollmentConstraints({
  userEmail,
  maxStudentsPerSection,
}: UpdateEnrollmentConstraintsParams) {
  try {
    const [result] = await sql<
      { configuration_update_max_students: boolean }[]
    >`
      SELECT configuration_update_max_students(
        ${maxStudentsPerSection}
      );
    `;

    await createLog(
      userEmail,
      "update_enrollment_constraints",
      `max_students_per_section: '${maxStudentsPerSection}'`,
    );

    return {
      success: result?.configuration_update_max_students ?? true,
    };
  } catch (error) {
    console.error("Failed to update enrollment constraints:", error);
    return {
      success: false,
      error: (error as Error).message,
    };
  }
}

/** --- Room Types --- **/

export interface RoomType {
  room_type_id: string;
  value: string;
}

// Count Room
export async function fetchRoomTypeCount(search?: string | null) {
  try {
    const pSearch = search ?? null;

    const [result] = await sql<{ room_types_count: number }[]>`
      SELECT room_types_count(${pSearch});
    `;

    return { success: true, count: result?.room_types_count ?? 0 };
  } catch (error) {
    console.error("Failed to fetch room types count:", error);
    return { success: false, error: (error as Error).message, count: 0 };
  }
}

// Create Room
export async function createRoomType(user: string, value: string) {
  try {
    await sql`
      SELECT room_type_create(${value});
    `;

    await createLog(user, "create_room_type", `value: '${value}'`);

    return { success: true };
  } catch (error) {
    console.error("Failed to create room type:", error);
    return {
      success: false,
      error: (error as Error).message,
    };
  }
}

// Read Room
export async function fetchRoomTypeList(
  search?: string | null,
  sortdir?: string,
  limit?: number,
  page?: number,
): Promise<{ success: boolean; data?: RoomType[]; error?: string }> {
  try {
    const pSearch = search || null;
    const pSortDir = sortdir || "ASC";
    const pLimit = limit ?? 10;
    const pPage = page ?? 1;

    const data = await sql<RoomType[]>`
      SELECT * FROM get_room_type_list(
        ${pSearch},
        ${pSortDir},
        ${pLimit},
        ${pPage}
      );
    `;

    return { success: true, data };
  } catch (error) {
    console.error("Failed to fetch room types list:", error);
    return { success: false, error: (error as Error).message, data: [] };
  }
}

// Update Room
export async function updateRoomType(
  user: string,
  roomTypeId: string,
  value: string,
) {
  try {
    const [result] = await sql<{ room_type_update: boolean }[]>`
      SELECT room_type_update(${roomTypeId}::UUID, ${value});
    `;

    await createLog(
      user,
      "update_room_type",
      `room_type_id: '${roomTypeId}' | value: '${value}'`,
    );

    return {
      success: result?.room_type_update ?? false,
    };
  } catch (error) {
    console.error("Failed to update room type:", error);
    return {
      success: false,
      error: (error as Error).message,
    };
  }
}

// Delete Room
export async function deleteRoomType(user: string, roomTypeId: string) {
  try {
    const [result] = await sql<{ room_type_delete: boolean }[]>`
      SELECT room_type_delete(${roomTypeId}::UUID);
    `;

    await createLog(user, "delete_room_type", `room_type_id: '${roomTypeId}'`);

    return {
      success: result?.room_type_delete ?? false,
    };
  } catch (error) {
    console.error("Failed to delete room type:", error);
    return {
      success: false,
      error: (error as Error).message,
    };
  }
}

/** --- Departments Management --- **/

export interface DepartmentRecord {
  dept_name: string;
}

/* FETCH DEPARTMENTS (READ) */
export async function fetchDepartments(
  search: string | null = null,
  sortBy: string = "dept_name",
  sortDir: string = "ASC",
  limit: number = 10,
  page: number = 1,
) {
  try {
    const offset = limit > 0 ? (page - 1) * limit : 0;

    const data = await sql<DepartmentRecord[]>`
      SELECT * FROM departments_read(
        ${search || null},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
      );
    `;

    return {
      success: true,
      data,
    };
  } catch (error) {
    console.error("Failed to fetch departments:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch departments.",
      data: [],
    };
  }
}

/* FETCH DEPARTMENTS COUNT */
export async function fetchDepartmentsCount(search: string | null = null) {
  try {
    const [result] = await sql<{ departments_count: number }[]>`
      SELECT departments_count(${search || null});
    `;

    return {
      success: true,
      count: result?.departments_count ?? 0,
    };
  } catch (error) {
    console.error("Failed to fetch departments count:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to count departments.",
      count: 0,
    };
  }
}

/* CREATE DEPARTMENT */
export async function createDepartment(actor: string, deptName: string) {
  try {
    const [result] = await sql<{ departments_create: string }[]>`
      SELECT departments_create(${deptName});
    `;

    await createLog("", "create_department", `dept_name: '${deptName}'`);

    return {
      success: true,
      deptName: result?.departments_create,
    };
  } catch (error) {
    console.error("Failed to create department:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create department.",
    };
  }
}

/* UPDATE DEPARTMENT */
export async function updateDepartment(
  actor: string,
  oldDeptName: string,
  newDeptName: string,
) {
  try {
    const [result] = await sql<{ departments_update: string }[]>`
      SELECT departments_update(${oldDeptName}, ${newDeptName});
    `;

    await createLog(
      "",
      "update_department",
      `old_dept_name: '${oldDeptName}' | new_dept_name: '${newDeptName}'`,
    );

    return {
      success: true,
      deptName: result?.departments_update,
    };
  } catch (error) {
    console.error("Failed to update department:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to update department.",
    };
  }
}

/* DELETE DEPARTMENT */
export async function deleteDepartment(actor: string, deptName: string) {
  try {
    await sql`
      SELECT departments_delete(${deptName});
    `;

    await createLog("", "delete_department", `dept_name: '${deptName}'`);

    return { success: true };
  } catch (error) {
    console.error("Failed to delete department:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to delete department.",
    };
  }
}

/** --- User Management --- **/

export interface ManagedUser {
  user_id: string;
  email: string;
  username: string;
  role_name: string;
  is_blacklisted: boolean;
  created_at: string;
  updated_at: string;
}

export interface FetchUsersListResponse {
  success: boolean;
  data?: ManagedUser[];
  error?: string;
}

// Read User
export async function fetchUsers(
  search?: string | null,
  sortBy: string = "email",
  sortDir: string = "ASC",
  limit: number = 10,
  page: number = 1,
): Promise<FetchUsersListResponse> {
  try {
    const offset = Math.max(0, (page - 1) * limit);
    const searchParam = search?.trim() ? search.trim() : null;

    const users = await sql<ManagedUser[]>`
      SELECT 
        user_id, 
        email, 
        username, 
        role_name,
        is_blacklisted,
        created_at, 
        updated_at
      FROM manage_users_read(
        ${searchParam}, 
        ${sortBy}, 
        ${sortDir}, 
        ${limit}, 
        ${offset}
      );
    `;

    return {
      success: true,
      data: users ? [...users] : [],
    };
  } catch (error) {
    console.error("Error executing fetchUsers:", error);
    return {
      success: false,
      error:
        (error as Error).message ||
        "Failed to fetch users. Please try again later.",
    };
  }
}

// Create User
export async function createUser(
  actor: string,
  email: string,
  username?: string,
  roleName: string = "viewer",
) {
  try {
    const [result] = await sql<{ manage_users_create: string }[]>`
      SELECT manage_users_create(${email}, ${username ?? null}, ${roleName});
    `;

    await createLog(
      "",
      "create_user",
      `email: '${email}' | role: '${roleName}'`,
    );

    return {
      success: true,
      userId: result?.manage_users_create,
    };
  } catch (error) {
    console.error("Failed to create user:", error);
    return {
      success: false,
      error: (error as Error).message,
    };
  }
}

// Update User
export async function updateUser(
  actor: string,
  userId: string,
  username: string,
  roleName: string,
) {
  try {
    await sql`
      SELECT manage_users_update(
        ${userId}::UUID,
        ${username},
        ${roleName}
      );
    `;

    await createLog(
      "",
      "update_user",
      `user_id: '${userId}' | username: '${username}' | role: '${roleName}'`,
    );

    return { success: true };
  } catch (error) {
    console.error("Failed to update user:", error);
    return {
      success: false,
      error: (error as Error).message,
    };
  }
}

export async function deleteUser(actor: string, userId: string) {
  try {
    await sql`
      SELECT manage_users_delete(${userId}::UUID);
    `;

    createLog("", "delete_user", `user_id: '${userId}'`);

    return { success: true };
  } catch (error) {
    console.error("Failed to delete user:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to delete user record.",
    };
  }
}

// Count User
export async function fetchUsersCount(search?: string | null) {
  try {
    const pSearch = search?.trim() ? search.trim() : null;

    const [result] = await sql<{ manage_users_count: number }[]>`
      SELECT manage_users_count(${pSearch});
    `;

    return {
      success: true,
      count: result?.manage_users_count ?? 0,
    };
  } catch (error) {
    console.error("Failed to fetch user count:", error);
    return {
      success: false,
      error: (error as Error).message,
      count: 0,
    };
  }
}

/** --- Roles --- **/

export interface Role {
  role_id: string;
  role_name: string;
  booking: boolean;
  personal_schedule: boolean;
  academic_qualification: boolean;
  schedules: boolean;
  courses: boolean;
  rooms: boolean;
  subjects: boolean;
  teachers: boolean;
  maq: boolean;
  fcce: boolean;
  help: boolean;
  config: boolean;
  superuser: boolean;
  created_at: string;
  updated_at: string;
}

export interface RoleInput {
  role_name: string;
  booking?: boolean;
  personal_schedule?: boolean;
  academic_qualification?: boolean;
  schedules?: boolean;
  courses?: boolean;
  rooms?: boolean;
  subjects?: boolean;
  teachers?: boolean;
  maq?: boolean;
  fcce?: boolean;
  help?: boolean;
  config?: boolean;
  superuser?: boolean;
}

export interface FetchRolesResponse {
  success: boolean;
  data?: Role[];
  error?: string;
}

/**
 * Read Roles
 * Note: Setting limit to 0 (or a negative number) will fetch ALL records without limit.
 */
export async function fetchRoles(
  search?: string | null,
  sortBy: string = "role_name",
  sortDir: string = "ASC",
  limit: number = 10,
  page: number = 1,
): Promise<FetchRolesResponse> {
  try {
    const offset = limit > 0 ? Math.max(0, (page - 1) * limit) : 0;
    const searchParam = search?.trim() ? search.trim() : null;

    const roles = await sql<Role[]>`
      SELECT 
        role_id,
        role_name,
        booking,
        personal_schedule,
        academic_qualification,
        schedules,
        courses,
        rooms,
        subjects,
        teachers,
        maq,
        fcce,
        help,
        config,
        superuser,
        created_at,
        updated_at
      FROM roles_read(
        ${searchParam},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
      );
    `;

    return {
      success: true,
      data: roles ? [...roles] : [],
    };
  } catch (error) {
    console.error("Error executing fetchRoles:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch roles.",
    };
  }
}

// Create Role
export async function createRole(actor: string, input: RoleInput) {
  try {
    const [result] = await sql<{ roles_create: string }[]>`
      SELECT roles_create(
        ${input.role_name},
        ${input.booking ?? false},
        ${input.personal_schedule ?? false},
        ${input.academic_qualification ?? false},
        ${input.schedules ?? false},
        ${input.courses ?? false},
        ${input.rooms ?? false},
        ${input.subjects ?? false},
        ${input.teachers ?? false},
        ${input.maq ?? false},
        ${input.fcce ?? false},
        ${input.help ?? false},
        ${input.config ?? false},
        ${input.superuser ?? false}
      );
    `;

    await createLog("", "create_role", `role_name: '${input.role_name}'`);

    return {
      success: true,
      roleId: result?.roles_create,
    };
  } catch (error) {
    console.error("Failed to create role:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to create role.",
    };
  }
}

// Update Role
export async function updateRole(
  actor: string,
  roleId: string,
  input: Partial<RoleInput>,
) {
  try {
    await sql`
      SELECT roles_update(
        ${roleId}::UUID,
        ${input.role_name ?? null},
        ${input.booking ?? null},
        ${input.personal_schedule ?? null},
        ${input.academic_qualification ?? null},
        ${input.schedules ?? null},
        ${input.courses ?? null},
        ${input.rooms ?? null},
        ${input.subjects ?? null},
        ${input.teachers ?? null},
        ${input.maq ?? null},
        ${input.fcce ?? null},
        ${input.help ?? null},
        ${input.config ?? null},
        ${input.superuser ?? null}
      );
    `;

    await createLog(
      "",
      "update_role",
      `
      role_id: '${roleId}' | 
      role_name: '${input.role_name ?? null}' | 
      room_reservation: '${input.booking ?? null}' | 
      personal_schedule: '${input.personal_schedule ?? null}' | 
      academic_qualification: '${input.academic_qualification ?? null}' | 
      schedules: '${input.schedules ?? null}' | 
      courses: '${input.courses ?? null}' | 
      rooms: '${input.rooms ?? null}' | 
      subjects: '${input.subjects ?? null}' | 
      teachers: '${input.teachers ?? null}' | 
      maq: '${input.maq ?? null}' | 
      fcce: '${input.fcce ?? null}' | 
      help: '${input.help ?? null}' | 
      config: '${input.config ?? null}'
    `,
    );

    return { success: true };
  } catch (error) {
    console.error("Failed to update role:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to update role.",
    };
  }
}

// Delete Role
export async function deleteRole(actor: string, roleId: string) {
  try {
    await sql`
      SELECT roles_delete(${roleId}::UUID);
    `;

    await createLog("", "delete_role", `role_id: '${roleId}'`);

    return { success: true };
  } catch (error) {
    console.error("Failed to delete role:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to delete role.",
    };
  }
}

/** --- Blacklist --- **/

export interface BlacklistedUser {
  blacklist_id: string;
  user_id: string;
  email: string;
  username: string;
  created_at: string;
}

export interface FetchBlacklistResponse {
  success: boolean;
  data?: BlacklistedUser[];
  error?: string;
}

// Validation

export async function checkIsUserBlacklistedByEmail(email: string) {
  try {
    const cleanEmail = email.trim().toLowerCase();

    const [result] = await sql<{ is_user_blacklisted_by_email: boolean }[]>`
      SELECT is_user_blacklisted_by_email(${cleanEmail});
    `;

    return {
      success: true,
      isBlacklisted: result?.is_user_blacklisted_by_email ?? false,
    };
  } catch (error) {
    console.error("Failed to check blacklist status:", error);
    return {
      success: false,
      error: (error as Error).message,
      isBlacklisted: false,
    };
  }
}

// Read Blacklist
export async function fetchBlacklist(
  search?: string | null,
  sortBy: string = "created_at",
  sortDir: string = "DESC",
  limit: number = 10,
  page: number = 1,
): Promise<FetchBlacklistResponse> {
  try {
    const offset = Math.max(0, (page - 1) * limit);
    const searchParam = search?.trim() ? search.trim() : null;

    const items = await sql<BlacklistedUser[]>`
      SELECT 
        blacklist_id, 
        user_id, 
        email, 
        username, 
        created_at
      FROM manage_blacklist_read(
        ${searchParam}, 
        ${sortBy}, 
        ${sortDir}, 
        ${limit}, 
        ${offset}
      );
    `;

    return {
      success: true,
      data: items ? [...items] : [],
    };
  } catch (error) {
    console.error("Error executing fetchBlacklist:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch blacklist entries.",
    };
  }
}

// Count Blacklist
export async function fetchBlacklistCount(search?: string | null) {
  try {
    const searchParam = search?.trim() ? search.trim() : null;

    const [result] = await sql<{ manage_blacklist_count: number }[]>`
      SELECT manage_blacklist_count(${searchParam});
    `;

    return {
      success: true,
      count: result?.manage_blacklist_count ?? 0,
    };
  } catch (error) {
    console.error("Failed to fetch blacklist count:", error);
    return {
      success: false,
      error: (error as Error).message,
      count: 0,
    };
  }
}

// Create Blacklist
export async function addToBlacklist(actor: string, userId: string) {
  try {
    const [result] = await sql<{ manage_blacklist_create: string }[]>`
      SELECT manage_blacklist_create(${userId}::UUID);
    `;

    await createLog("", "add_blacklist", `user_id: '${userId}'`);

    return {
      success: true,
      blacklistId: result?.manage_blacklist_create,
    };
  } catch (error) {
    console.error("Failed to blacklist user:", error);
    return {
      success: false,
      error: (error as Error).message,
    };
  }
}

// Delete Blacklist
export async function removeFromBlacklist(actor: string, blacklistId: string) {
  try {
    await sql`
      SELECT manage_blacklist_delete(${blacklistId}::UUID);
    `;

    await createLog("", "remove_blacklist", `blacklist_id: '${blacklistId}'`);

    return { success: true };
  } catch (error) {
    console.error("Failed to remove from blacklist:", error);
    return {
      success: false,
      error: (error as Error).message,
    };
  }
}

/** --- Logs --- **/

export interface SystemLog {
  log_id: string;
  user_id: string;
  username: string;
  action: string;
  details: string;
  created_at: string;
}

export interface FetchLogListResponse {
  success: boolean;
  data?: SystemLog[];
  count?: number;
  error?: string;
}

/* FETCH LOGS COUNT */
export async function fetchLogsCount(search: string | null = null) {
  try {
    const [result] = await sql<{ logs_count: number }[]>`
      SELECT logs_count(${search || null});
    `;

    return {
      success: true,
      count: Number(result?.logs_count ?? 0),
    };
  } catch (error) {
    console.error("Failed to fetch logs count:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to count log records.",
      count: 0,
    };
  }
}

// Read Logs
export async function fetchLogList(
  search?: string | null,
  sortBy: string = "created_at",
  sortDir: string = "DESC",
  limit: number = 10,
  page: number = 1,
): Promise<FetchLogListResponse> {
  try {
    const offset = Math.max(0, (page - 1) * limit);
    const searchParam = search?.trim() ? search.trim() : null;

    const logs = await sql<SystemLog[]>`
      SELECT
        log_id,
        user_id,
        username,
        action,
        details,
        created_at
      FROM logs_read(
        ${searchParam},
        ${sortBy},
        ${sortDir},
        ${limit},
        ${offset}
        );
    `;

    return {
      success: true,
      data: logs ? [...logs] : [],
    };
  } catch (error) {
    console.error("Error executing fetchLogList:", error);
    return {
      success: false,
      error:
        (error as Error).message ||
        "Failed to fetch logs. Please try again later.",
    };
  }
}

// Create Logs
export async function createLog(
  userEmailArg: string | null | undefined,
  action: string,
  details?: string | null,
): Promise<void> {
  try {
    const superadminSession = userEmailArg
      ? null
      : await getSuperadminSession();
    const cookieStore = await cookies();
    const cookie = cookieStore.get("user_email");
    const userEmail =
      userEmailArg ||
      superadminSession?.superadminId ||
      cookie?.value ||
      "system";

    await sql`
      SELECT logs_create(
                 get_user_id_by_email(${userEmail}),
                 ${action},
                 ${details ?? null}
             );
    `;
  } catch (error) {
    // Catch logging errors silently so they NEVER break updates/creates
    console.error("Failed to insert log entry:", error);
  }
}
