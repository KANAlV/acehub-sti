"use server";

import { fetchUserRole } from "@/app/actions/user";
import sql from "@/lib/database";
import { cookies } from "next/headers";
import { timingSafeEqual } from "node:crypto";
import {
  getSuperadminSession,
  hashSuperadminPassword,
  setSuperadminSession,
} from "@/lib/superadmin-auth";

const databaseFunctions = {
  blacklist: "truncate_blacklist",
  role_assignment: "truncate_role_assignment",
  roles: "reset_roles_to_default",
  users: "remove_non_superadmin_users",
  academic_year: "truncate_academic_year",
  aq: "truncate_aq",
  curriculum: "truncate_curriculum",
  departments: "truncate_departments",
  maq: "truncate_maq",
  maq_cluster: "truncate_maq_cluster",
  maq_cluster_entries: "truncate_maq_cluster_entries",
  programs: "truncate_programs",
  subject_aq: "truncate_subject_aq",
  subjects: "truncate_subjects",
  break_periods: "truncate_break_periods",
  preassignment_template: "truncate_preassignment_template",
  room_types: "truncate_room_types",
  rooms: "truncate_rooms",
  schedule_entries: "truncate_schedule_entries",
  schedules: "truncate_schedules",
  teacher_preassignment: "truncate_teacher_preassignment",
  teachers: "truncate_teachers",
  configuration: "configuration_seed_default",
  fcce: "truncate_fcce",
  logs: "truncate_logs",
  reservations: "truncate_reservations",
} as const;

async function isSuperadmin() {
  if (await getSuperadminSession()) return true;

  const cookieStore = await cookies();
  const email = cookieStore.get("user_email")?.value?.trim().toLowerCase();
  if (!email) return false;

  const user = await fetchUserRole(email);
  if (
    !user.success ||
    user.data?.role_name?.trim().toLowerCase() !== "superadmin"
  ) {
    return false;
  }

  const [status] = await sql<{ is_blacklisted: boolean | null }[]>`
    SELECT get_user_logoff_status(${email}) AS is_blacklisted;
  `;

  return status?.is_blacklisted !== true;
}

export async function executeDatabaseFunction(
  table: string,
): Promise<{ success: boolean; error?: string; inserted?: boolean }> {
  const functionName = Object.prototype.hasOwnProperty.call(
    databaseFunctions,
    table,
  )
    ? databaseFunctions[table as keyof typeof databaseFunctions]
    : undefined;

  if (!functionName) {
    return { success: false, error: "Unknown database action." };
  }

  try {
    if (!(await isSuperadmin())) {
      return {
        success: false,
        error: "Only superadmins can perform this action.",
      };
    }

    if (table === "configuration") {
      const [result] = await sql.unsafe<{ inserted: boolean }[]>(
        `SELECT public.${functionName}() AS inserted;`,
      );
      return { success: true, inserted: result?.inserted ?? false };
    }

    await sql.unsafe(`SELECT public.${functionName}();`);

    return { success: true };
  } catch (error) {
    console.error(`Failed to execute database action for ${table}:`, error);
    return {
      success: false,
      error: "The database action failed to run.",
    };
  }
}

export interface SuperadminRecord {
  superadmin_id: string;
  name: string;
  updated_at: Date | string | null;
}

async function createSuperadmin(
  name: string,
  passwordHash: string,
): Promise<{
  success: boolean;
  data: SuperadminRecord | null;
  error?: string;
}> {
  try {
    const [data] = await sql<SuperadminRecord[]>`
      SELECT * FROM public.superadmin_create(${name}, ${passwordHash});
    `;

    if (!data) {
      return {
        success: false,
        data: null,
        error: "Superadmin was not created.",
      };
    }

    return { success: true, data };
  } catch (error) {
    console.error("Failed to create superadmin:", error);
    return {
      success: false,
      data: null,
      error: (error as Error).message || "Failed to create superadmin.",
    };
  }
}

export async function fetchSuperadmins(superadminId?: string | null): Promise<{
  success: boolean;
  data: SuperadminRecord[];
  error?: string;
}> {
  try {
    if (!(await isSuperadmin())) {
      return { success: false, data: [], error: "Not authorized." };
    }

    const data = await sql<SuperadminRecord[]>`
      SELECT * FROM public.superadmin_read(${superadminId ?? null}::uuid);
    `;

    return { success: true, data: [...data] };
  } catch (error) {
    console.error("Failed to fetch superadmins:", error);
    return {
      success: false,
      data: [],
      error: (error as Error).message || "Failed to fetch superadmins.",
    };
  }
}

export async function updateSuperadmin(
  superadminId: string,
  name?: string | null,
  passwordHash?: string | null,
): Promise<{
  success: boolean;
  data: SuperadminRecord | null;
  error?: string;
}> {
  try {
    if (!(await isSuperadmin())) {
      return {
        success: false,
        data: null,
        error: "Only superadmins can update superadmin accounts.",
      };
    }

    const [data] = await sql<SuperadminRecord[]>`
      SELECT * FROM public.superadmin_update(
        ${superadminId}::uuid,
        ${name ?? null},
        ${passwordHash ?? null}
      );
    `;

    if (!data) {
      return { success: false, data: null, error: "Superadmin was not found." };
    }

    return { success: true, data };
  } catch (error) {
    console.error("Failed to update superadmin:", error);
    return {
      success: false,
      data: null,
      error: (error as Error).message || "Failed to update superadmin.",
    };
  }
}

export async function updateCurrentSuperadminCredentials(
  username: string,
  password: string,
): Promise<{ success: boolean; error?: string }> {
  if (typeof username !== "string" || typeof password !== "string") {
    return {
      success: false,
      error: "Enter a valid username and a password of at least 8 characters.",
    };
  }

  const normalizedUsername = username.trim().toLowerCase();
  if (
    !normalizedUsername ||
    normalizedUsername.length > 100 ||
    password.length < 8 ||
    password.length > 1024
  ) {
    return {
      success: false,
      error: "Enter a valid username and a password of at least 8 characters.",
    };
  }

  try {
    const session = await getSuperadminSession();
    if (!session) {
      return {
        success: false,
        error: "Only local superadmins can update credentials.",
      };
    }

    const passwordHash = await hashSuperadminPassword(
      normalizedUsername,
      password,
    );
    const result = await updateSuperadmin(
      session.superadminId,
      normalizedUsername,
      passwordHash,
    );

    if (!result.success) {
      return {
        success: false,
        error: result.error || "Failed to update credentials.",
      };
    }

    return { success: true };
  } catch (error) {
    console.error("Failed to update current superadmin credentials:", error);
    return {
      success: false,
      error: "Unable to update superadmin credentials.",
    };
  }
}

async function loginSuperadmin(
  name: string,
  passwordHash: string,
): Promise<{
  success: boolean;
  data: SuperadminRecord | null;
  error?: string;
}> {
  try {
    const [data] = await sql<SuperadminRecord[]>`
      SELECT * FROM public.superadmin_login(${name}, ${passwordHash});
    `;

    return { success: true, data: data ?? null };
  } catch (error) {
    console.error("Failed to log in superadmin:", error);
    return {
      success: false,
      data: null,
      error: (error as Error).message || "Failed to log in superadmin.",
    };
  }
}

async function hasSuperadminRows(): Promise<{
  success: boolean;
  data: boolean;
  error?: string;
}> {
  try {
    const [result] = await sql<{ has_rows: boolean }[]>`
      SELECT public.superadmin_has_rows() AS has_rows;
    `;

    return { success: true, data: result?.has_rows ?? false };
  } catch (error) {
    console.error("Failed to check superadmin rows:", error);
    return {
      success: false,
      data: false,
      error: (error as Error).message || "Failed to check superadmin rows.",
    };
  }
}

function secureStringMatches(value: string, expected: string) {
  const valueBuffer = Buffer.from(value);
  const expectedBuffer = Buffer.from(expected);
  return (
    valueBuffer.length === expectedBuffer.length &&
    timingSafeEqual(valueBuffer, expectedBuffer)
  );
}

export async function authenticateSuperadmin(
  username: string,
  password: string,
): Promise<{ success: boolean; error?: string }> {
  const normalizedUsername = username.trim().toLowerCase();
  if (
    !normalizedUsername ||
    normalizedUsername.length > 100 ||
    !password ||
    password.length > 1024
  ) {
    return { success: false, error: "Invalid user ID or password." };
  }

  try {
    const rowsResult = await hasSuperadminRows();
    if (!rowsResult.success) {
      return { success: false, error: "Admin sign-in is unavailable." };
    }

    const passwordHash = await hashSuperadminPassword(
      normalizedUsername,
      password,
    );
    if (!rowsResult.data) {
      const bootstrapUsername =
        process.env.SUPERADMIN_BOOTSTRAP_USERNAME?.trim().toLowerCase() ||
        "superadmin";
      const bootstrapPassword = process.env.SUPERADMIN_BOOTSTRAP_PASSWORD;
      if (
        !bootstrapPassword ||
        bootstrapPassword.length < 12 ||
        !secureStringMatches(normalizedUsername, bootstrapUsername) ||
        !secureStringMatches(password, bootstrapPassword)
      ) {
        return { success: false, error: "Invalid user ID or password." };
      }

      const created = await createSuperadmin(normalizedUsername, passwordHash);
      if (!created.success) {
        const latestRowsResult = await hasSuperadminRows();
        if (!latestRowsResult.success || !latestRowsResult.data) {
          return { success: false, error: "Admin sign-in is unavailable." };
        }
      }
    }

    const login = await loginSuperadmin(normalizedUsername, passwordHash);
    if (!login.success || !login.data) {
      return { success: false, error: "Invalid user ID or password." };
    }

    await setSuperadminSession(login.data);
    return { success: true };
  } catch (error) {
    console.error("Superadmin authentication failed:", error);
    return { success: false, error: "Admin sign-in is unavailable." };
  }
}
