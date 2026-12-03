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
