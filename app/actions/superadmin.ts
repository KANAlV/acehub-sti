"use server";

import { fetchUserRole } from "@/app/actions/user";
import sql from "@/lib/database";
import { cookies } from "next/headers";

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

export async function createSuperadmin(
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

export async function deleteSuperadmin(superadminId: string): Promise<{
  success: boolean;
  data: SuperadminRecord | null;
  error?: string;
}> {
  try {
    const [data] = await sql<SuperadminRecord[]>`
      SELECT * FROM public.superadmin_delete(${superadminId}::uuid);
    `;

    if (!data) {
      return { success: false, data: null, error: "Superadmin was not found." };
    }

    return { success: true, data };
  } catch (error) {
    console.error("Failed to delete superadmin:", error);
    return {
      success: false,
      data: null,
      error: (error as Error).message || "Failed to delete superadmin.",
    };
  }
}

export async function loginSuperadmin(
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

export async function hasSuperadminRows(): Promise<{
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
