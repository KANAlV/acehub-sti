"use server";

import { fetchUserRole } from "@/app/actions/user";
import { createLog } from "@/app/actions/system";
import sql from "@/lib/database";
import { cookies } from "next/headers";
import { timingSafeEqual } from "node:crypto";
import {
  getSuperadminSession,
  hashSuperadminPassword,
  setSuperadminSession,
} from "@/lib/superadmin-auth";

interface SuperadminManagedUser {
  user_id: string;
  email: string;
  username: string | null;
  role_name: string | null;
  is_blacklisted: boolean | null;
}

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

async function getSessionEmail() {
  const cookieStore = await cookies();
  return cookieStore.get("user_email")?.value?.trim().toLowerCase();
}

export async function hasMaxSuperadmins() {
  try {
    if (!(await isSuperadmin())) {
      return {
        success: false,
        error: "Only active Superadmins can manage this role.",
      };
    }

    const [result] = await sql<{ has_max_superadmins: boolean | null }[]>`
      SELECT has_max_superadmins() AS has_max_superadmins;
    `;

    return {
      success: true,
      hasMaxSuperadmins: result?.has_max_superadmins ?? false,
    };
  } catch (error) {
    console.error("Failed to check the Superadmin limit:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to check the Superadmin limit.",
    };
  }
}

export async function grantSuperadmin(
  targetUserId: string,
  targetEmail: string,
) {
  try {
    const normalizedTargetEmail = targetEmail.trim().toLowerCase();
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        targetUserId,
      ) ||
      !normalizedTargetEmail
    ) {
      return { success: false, error: "Invalid Superadmin grant details." };
    }

    const actorEmail = await getSessionEmail();
    if (!actorEmail || !(await isSuperadmin())) {
      return {
        success: false,
        error: "An active Superadmin session is required.",
      };
    }

    const recipient = await sql.begin(async (transaction) => {
      await transaction`
        SELECT pg_advisory_xact_lock(0, hashtext('superadmin_role_management'));
      `;

      const [actorRole] = await transaction<{ role_name: string | null }[]>`
        SELECT (user_get_role(${actorEmail})).role_name;
      `;
      if (actorRole?.role_name?.trim().toLowerCase() !== "superadmin") {
        throw new Error("Only an active Superadmin can grant this role.");
      }

      const [actorStatus] = await transaction<
        { is_blacklisted: boolean | null }[]
      >`
        SELECT get_user_logoff_status(${actorEmail}) AS is_blacklisted;
      `;
      if (actorStatus?.is_blacklisted) {
        throw new Error(
          "A blacklisted account cannot grant the Superadmin role.",
        );
      }

      const [actor] = await transaction<SuperadminManagedUser[]>`
        SELECT user_id, email, username, role_name, is_blacklisted
        FROM manage_users_read(${actorEmail}, 'email', 'ASC', 100, 0)
        WHERE lower(email) = ${actorEmail};
      `;
      if (!actor || actor.is_blacklisted) {
        throw new Error("The acting Superadmin account could not be verified.");
      }

      const [limit] = await transaction<
        { has_max_superadmins: boolean | null }[]
      >`
        SELECT has_max_superadmins() AS has_max_superadmins;
      `;
      if (limit?.has_max_superadmins !== false) {
        throw new Error(
          "The Superadmin limit has been reached. Use the transfer workflow instead.",
        );
      }

      const [target] = await transaction<SuperadminManagedUser[]>`
        SELECT user_id, email, username, role_name, is_blacklisted
        FROM manage_users_read(${normalizedTargetEmail}, 'email', 'ASC', 100, 0)
        WHERE user_id = ${targetUserId}::UUID
          AND lower(email) = ${normalizedTargetEmail};
      `;
      if (!target) {
        throw new Error("The selected recipient could not be verified.");
      }
      if (target.user_id === actor.user_id) {
        throw new Error(
          "Choose another account to receive the Superadmin role.",
        );
      }
      if (target.is_blacklisted) {
        throw new Error(
          "A blacklisted account cannot receive the Superadmin role.",
        );
      }
      if (target.role_name?.trim().toLowerCase() === "superadmin") {
        throw new Error("The selected account is already a Superadmin.");
      }

      await transaction`
        SELECT manage_users_update(
          ${target.user_id}::UUID,
          ${target.username},
          'superadmin'
        );
      `;

      return target;
    });

    await createLog(
      actorEmail,
      "grant_superadmin",
      `recipient: '${recipient.email}'`,
    );

    return { success: true };
  } catch (error) {
    console.error("Failed to grant Superadmin role:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to grant the Superadmin role.",
    };
  }
}

export async function fetchSuperadminCandidates(search?: string) {
  try {
    if (!(await isSuperadmin())) {
      return {
        success: false,
        error: "Only active Superadmins can manage this role.",
        data: [],
      };
    }

    const searchParam = search?.trim() || null;
    const candidates = await sql<SuperadminManagedUser[]>`
      SELECT user_id, email, username, role_name, is_blacklisted
      FROM manage_users_read(${searchParam}, 'username', 'ASC', 100, 0)
      WHERE lower(coalesce(role_name, '')) <> 'superadmin'
        AND is_blacklisted IS NOT TRUE;
    `;

    return { success: true, data: candidates };
  } catch (error) {
    console.error("Failed to fetch Superadmin transfer candidates:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to load eligible users.",
      data: [],
    };
  }
}

export async function manageSuperadminAccount(
  superadminUserId: string,
  superadminEmail: string,
  successorUserId: string | null,
  successorEmail: string | null,
  outgoingRole: "superuser" | "viewer",
  outgoingAccountAction: "viewer" | "blacklist",
) {
  try {
    const normalizedSuperadminEmail = superadminEmail.trim().toLowerCase();
    const normalizedSuccessorEmail = successorEmail?.trim().toLowerCase() || "";
    const hasSuccessorId = successorUserId !== null;
    const hasSuccessorEmail = successorEmail !== null;
    const isTransfer = hasSuccessorId && hasSuccessorEmail;
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        superadminUserId,
      ) ||
      !normalizedSuperadminEmail ||
      hasSuccessorId !== hasSuccessorEmail ||
      (isTransfer &&
        (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          successorUserId,
        ) ||
          !normalizedSuccessorEmail ||
          successorUserId.toLowerCase() === superadminUserId.toLowerCase() ||
          normalizedSuccessorEmail === normalizedSuperadminEmail)) ||
      (outgoingRole !== "superuser" && outgoingRole !== "viewer") ||
      (outgoingAccountAction !== "viewer" &&
        outgoingAccountAction !== "blacklist")
    ) {
      return { success: false, error: "Invalid Superadmin management details." };
    }

    const actorEmail = await getSessionEmail();
    if (!actorEmail || !(await isSuperadmin())) {
      return {
        success: false,
        error: "An active Superadmin session is required.",
      };
    }

    const result = await sql.begin(async (transaction) => {
      await transaction`
        SELECT pg_advisory_xact_lock(0, hashtext('superadmin_role_management'));
      `;

      const [actorRole] = await transaction<{ role_name: string | null }[]>`
        SELECT (user_get_role(${actorEmail})).role_name;
      `;
      if (actorRole?.role_name?.trim().toLowerCase() !== "superadmin") {
        throw new Error("Only an active Superadmin can transfer this role.");
      }

      const [actorStatus] = await transaction<
        { is_blacklisted: boolean | null }[]
      >`
        SELECT get_user_logoff_status(${actorEmail}) AS is_blacklisted;
      `;
      if (actorStatus?.is_blacklisted) {
        throw new Error("An inactive Superadmin cannot manage this role.");
      }

      const [actor] = await transaction<SuperadminManagedUser[]>`
        SELECT user_id, email, username, role_name, is_blacklisted
        FROM manage_users_read(${actorEmail}, 'email', 'ASC', 100, 0)
        WHERE lower(email) = ${actorEmail};
      `;
      if (
        !actor ||
        actor.is_blacklisted ||
        actor.user_id.toLowerCase() === superadminUserId.toLowerCase()
      ) {
        throw new Error("Choose another Superadmin account to manage.");
      }

      const [outgoing] = await transaction<SuperadminManagedUser[]>`
        SELECT user_id, email, username, role_name, is_blacklisted
        FROM manage_users_read(${normalizedSuperadminEmail}, 'email', 'ASC', 100, 0)
        WHERE user_id = ${superadminUserId}::UUID
          AND lower(email) = ${normalizedSuperadminEmail};
      `;
      if (!outgoing || outgoing.role_name?.trim().toLowerCase() !== "superadmin") {
        throw new Error("The selected account is no longer a Superadmin.");
      }
      if (
        outgoing.user_id.toLowerCase() === actor.user_id.toLowerCase() ||
        outgoing.user_id.toLowerCase() === successorUserId?.toLowerCase()
      ) {
        throw new Error("Choose different accounts for each role change.");
      }

      let successor: SuperadminManagedUser | undefined;
      if (isTransfer) {
        [successor] = await transaction<SuperadminManagedUser[]>`
          SELECT user_id, email, username, role_name, is_blacklisted
          FROM manage_users_read(${normalizedSuccessorEmail}, 'email', 'ASC', 100, 0)
          WHERE user_id = ${successorUserId}::UUID
            AND lower(email) = ${normalizedSuccessorEmail};
        `;
        if (!successor) {
          throw new Error("The selected successor could not be verified.");
        }
        if (
          successor.user_id.toLowerCase() === outgoing.user_id.toLowerCase() ||
          successor.user_id.toLowerCase() === actor.user_id.toLowerCase()
        ) {
          throw new Error("Choose a different account as the successor.");
        }
        if (successor.is_blacklisted) {
          throw new Error("A blacklisted account cannot receive the Superadmin role.");
        }
        if (successor.role_name?.trim().toLowerCase() === "superadmin") {
          throw new Error("The selected account is already a Superadmin.");
        }
      }

      await transaction`
        SELECT manage_users_update(
          ${outgoing.user_id}::UUID,
          ${outgoing.username},
          ${outgoingRole}
        );
      `;

      if (successor) {
        await transaction`
          SELECT manage_users_update(
            ${successor.user_id}::UUID,
            ${successor.username},
            'superadmin'
          );
        `;
      }

      if (outgoingAccountAction === "blacklist" && !outgoing.is_blacklisted) {
        await transaction`
          SELECT manage_blacklist_create(${outgoing.user_id}::UUID);
        `;
      }

      const [updatedOutgoing] = await transaction<SuperadminManagedUser[]>`
        SELECT user_id, email, username, role_name, is_blacklisted
        FROM manage_users_read(${normalizedSuperadminEmail}, 'email', 'ASC', 100, 0)
        WHERE user_id = ${outgoing.user_id}::UUID
          AND lower(email) = ${normalizedSuperadminEmail};
      `;
      const expectedBlacklistStatus =
        outgoing.is_blacklisted === true || outgoingAccountAction === "blacklist";
      if (
        !updatedOutgoing ||
        updatedOutgoing.role_name?.trim().toLowerCase() !== outgoingRole ||
        (updatedOutgoing.is_blacklisted === true) !== expectedBlacklistStatus
      ) {
        throw new Error(
          "The outgoing account did not reach the requested role and blacklist status.",
        );
      }

      if (successor) {
        const [updatedSuccessor] = await transaction<SuperadminManagedUser[]>`
          SELECT user_id, email, username, role_name, is_blacklisted
          FROM manage_users_read(${normalizedSuccessorEmail}, 'email', 'ASC', 100, 0)
          WHERE user_id = ${successor.user_id}::UUID
            AND lower(email) = ${normalizedSuccessorEmail};
        `;
        if (
          !updatedSuccessor ||
          updatedSuccessor.role_name?.trim().toLowerCase() !== "superadmin" ||
          updatedSuccessor.is_blacklisted === true
        ) {
          throw new Error(
            "The successor did not receive active Superadmin access.",
          );
        }
      }

      const [finalActorRole] = await transaction<
        { role_name: string | null }[]
      >`
        SELECT (user_get_role(${actorEmail})).role_name;
      `;
      const [finalActorStatus] = await transaction<
        { is_blacklisted: boolean | null }[]
      >`
        SELECT get_user_logoff_status(${actorEmail}) AS is_blacklisted;
      `;
      if (
        finalActorRole?.role_name?.trim().toLowerCase() !== "superadmin" ||
        finalActorStatus?.is_blacklisted === true
      ) {
        throw new Error(
          "The acting account lost active Superadmin access during the role change.",
        );
      }

      return {
        outgoingEmail: outgoing.email,
        successorEmail: successor?.email,
      };
    });

    await createLog(
      actorEmail,
      isTransfer ? "transfer_superadmin" : "demote_superadmin",
      [
        `outgoing account: '${result.outgoingEmail}'`,
        ...(result.successorEmail
          ? [`recipient: '${result.successorEmail}'`]
          : []),
        `outgoing role: '${outgoingRole}'`,
        `outgoing action: '${outgoingAccountAction}'`,
      ].join(" | "),
    );

    return { success: true };
  } catch (error) {
    console.error("Failed to manage Superadmin account:", error);
    return {
      success: false,
      error: (error as Error).message || "Failed to transfer the Superadmin role.",
    };
  }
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
