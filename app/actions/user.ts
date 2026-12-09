"use server";
import sql from "@/lib/database";
import { cookies } from "next/headers";
import { authorizeUserAccess } from "@/utils/userAuthorization";
import { getSuperadminSession } from "@/lib/superadmin-auth";
import { purgeOldLogs } from "@/lib/purge-old-logs";

export interface AuthSyncResponse {
  authorized: boolean;
  roleName?: string;
  error?: string;
}

export async function authorizeAndSyncUser(
  email: string,
  fullName: string,
): Promise<AuthSyncResponse> {
  try {
    const trimmedEmail = email.trim().toLowerCase();
    const result = await authorizeUserAccess(
      trimmedEmail,
      fullName,
      async () => {
        // Wrap the composite function call in parentheses to pull the role_name attribute
        const [roleResult] = await sql<{ role_name: string }[]>`
          SELECT (user_get_role(${trimmedEmail})).role_name;
        `;

        const rawRoleName = roleResult?.role_name ?? "";
        console.log(
          `[AUTH CHECK] Email: ${trimmedEmail} | Extracted Role: "${rawRoleName}"`,
        );
        return rawRoleName;
      },
      () => syncUserToDatabase(trimmedEmail, fullName),
    );

    if (result.authorized) await purgeOldLogs();
    return result;
  } catch (error) {
    console.error("Error during authorizeAndSyncUser:", error);
    return {
      authorized: false,
      error: (error as Error).message || "Authentication sync failed.",
    };
  }
}

export async function syncUserToDatabase(email: string, username: string) {
  try {
    await sql`
      CALL sp_add_or_update_user(${email}, ${username});
    `;

    console.log(
      "Synced user and verified role assignment successfully:",
      email,
    );
    return { success: true };
  } catch (error) {
    console.error("Database sync error:", error);
    return { success: false, error: (error as Error).message };
  }
}

export async function fetchUserRole(email: string) {
  const superadminSession = await getSuperadminSession();
  if (superadminSession) {
    return {
      success: true,
      data: {
        username: superadminSession.name,
        role_name: "superadmin",
        superuser: true,
        booking: true,
        personal_schedule: true,
        academic_qualification: true,
        schedules: true,
        courses: true,
        rooms: true,
        subjects: true,
        teachers: true,
        maq: true,
        fcce: true,
        help: true,
        config: true,
      },
    };
  }

  try {
    const cookieStore = await cookies();
    const cookie = cookieStore.get("user_email");

    const Email = email === "" ? cookie!.value : email;

    const [userRole] = await sql`
      SELECT * FROM user_get_role(${Email});
    `;

    return {
      success: true,
      data: userRole ?? null,
    };
  } catch (error) {
    console.error("Database fetch error:", error);
    return { success: false, error: (error as Error).message };
  }
}

export async function fetchUserLogoffStatus(
  email: string,
): Promise<{ success: boolean; logoff?: boolean; error?: string }> {
  try {
    if (!email || !email.trim()) {
      return { success: false, error: "Email parameter is required." };
    }

    const normalizedEmail = email.trim().toLowerCase();
    const [result] = await sql<{ get_user_logoff_status: boolean }[]>`
      SELECT get_user_logoff_status(${normalizedEmail});
    `;

    return {
      success: true,
      logoff: result?.get_user_logoff_status ?? false,
    };
  } catch (error) {
    console.error("Failed to fetch logoff status:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch logoff status.",
    };
  }
}

export async function fetchPscsIdByEmail(
  email?: string,
): Promise<{ success: boolean; pscs_id?: string; error?: string }> {
  try {
    let Email = email;

    // Fallback to cookie if no email parameter provided
    if (!Email) {
      const cookieStore = await cookies();
      const cookie = cookieStore.get("user_email");
      Email = cookie?.value;
    }

    if (!Email) {
      return {
        success: false,
        error: "No email provided and no session cookie found.",
      };
    }

    const result = await sql`
      SELECT get_pscs_id_by_email(${Email}) AS pscs_id;
    `;

    const row = (result as unknown as Record<string, unknown>[])[0];
    const pscsId = row?.pscs_id ? String(row.pscs_id) : undefined;

    if (!pscsId) {
      return {
        success: false,
        error: "No associated teacher record found for this email.",
      };
    }

    return { success: true, pscs_id: pscsId };
  } catch (error) {
    console.error("Failed to fetch pscs_id by email:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to fetch pscs_id by email.",
    };
  }
}
