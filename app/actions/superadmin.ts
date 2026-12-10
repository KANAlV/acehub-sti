"use server";

import { fetchUserRole } from "@/app/actions/user";
import { createLog } from "@/app/actions/system";
import { purgeOldLogs } from "@/lib/purge-old-logs";
import sql from "@/lib/database";
import { cookies, headers } from "next/headers";
import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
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

async function canExecuteDatabaseFunctions() {
  if (await getSuperadminSession()) return true;

  const cookieStore = await cookies();
  const email = cookieStore.get("user_email")?.value?.trim().toLowerCase();
  if (!email) return false;

  const user = await fetchUserRole(email);
  const roleName = user.data?.role_name?.trim().toLowerCase();
  if (!user.success || !["admin", "superuser"].includes(roleName ?? "")) {
    return false;
  }

  const [status] = await sql<{ is_blacklisted: boolean | null }[]>`
    SELECT get_user_logoff_status(${email}) AS is_blacklisted;
  `;

  return status?.is_blacklisted !== true;
}

async function getSessionEmail() {
  const superadminSession = await getSuperadminSession();
  if (superadminSession) return superadminSession.superadminId;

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
      error:
        (error as Error).message || "Failed to check the Superadmin limit.",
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
      return {
        success: false,
        error: "Invalid Superadmin management details.",
      };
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
      if (
        !outgoing ||
        outgoing.role_name?.trim().toLowerCase() !== "superadmin"
      ) {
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
          throw new Error(
            "A blacklisted account cannot receive the Superadmin role.",
          );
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
        outgoing.is_blacklisted === true ||
        outgoingAccountAction === "blacklist";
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
      error:
        (error as Error).message || "Failed to transfer the Superadmin role.",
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
    if (!(await canExecuteDatabaseFunctions())) {
      return {
        success: false,
        error:
          "Only local Superadmins and users with the admin or superuser role can perform this action.",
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

  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(username)) {
    return {
      success: false,
      error:
        "Username can only contain letters, numbers, hyphens, and underscores.",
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

    await createLog(null, "superadmin credentials changed");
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

type SuperadminLoginAttemptOutcome = "fail" | "pass";

const SUPERADMIN_LOGIN_LOCKOUT_SECONDS = 5 * 60;

async function getTrustedSuperadminClientIp() {
  const headerName =
    process.env.SUPERADMIN_CLIENT_IP_HEADER?.trim().toLowerCase() ||
    "x-forwarded-for";
  if (!/^[a-z0-9-]+$/.test(headerName)) {
    throw new Error("SUPERADMIN_CLIENT_IP_HEADER is invalid.");
  }

  const clientIp = (await headers()).get(headerName)?.trim();
  if (!clientIp && process.env.NODE_ENV !== "production") {
    return "127.0.0.1";
  }
  if (!clientIp || clientIp.includes(",") || isIP(clientIp) === 0) {
    throw new Error("A trusted client IP address is unavailable.");
  }

  return clientIp;
}

async function recordSuperadminLoginAttempt(
  clientIp: string,
  username: string,
  outcome: SuperadminLoginAttemptOutcome,
): Promise<{ outcome: string; attempt_at: Date | string }> {
  const [attempt] = await sql<{ outcome: string; attempt_at: Date | string }[]>`
    SELECT outcome, attempt_at
    FROM public.superadmin_login_attempt(
      ${clientIp}::inet,
      ${username},
      ${outcome}
    );
  `;

  if (!attempt) throw new Error("Superadmin login attempt was not recorded.");
  return attempt;
}

async function readSuperadminLoginAttemptStatus(clientIp: string) {
  const [lockout] = await sql<{ is_locked: boolean }[]>`
    SELECT public.superadmin_is_locked(${clientIp}::inet) AS is_locked;
  `;

  if (!lockout) throw new Error("Superadmin login status was not returned.");

  if (lockout.is_locked) {
    const [attempt] = await sql<{ attempt_at: Date | string }[]>`
      SELECT attempt_at
      FROM public.superadmin_login_attempts
      WHERE ip = ${clientIp}::inet
        AND outcome = 'fail 3'
        AND attempt_at > now() - interval '5 minutes'
      ORDER BY attempt_at DESC, attempt_id DESC
      LIMIT 1;
    `;

    if (attempt) {
      return {
        failedAttempts: 3,
        retryAfterSeconds: getRetryAfterSeconds(attempt.attempt_at),
      };
    }
  }

  const [latestAttempt] = await sql<
    { outcome: string; attempt_at: Date | string }[]
  >`
    SELECT outcome, attempt_at
    FROM public.superadmin_login_attempts
    WHERE ip = ${clientIp}::inet
    ORDER BY attempt_at DESC, attempt_id DESC
    LIMIT 1;
  `;

  if (!latestAttempt || !["fail 1", "fail 2"].includes(latestAttempt.outcome)) {
    return { failedAttempts: 0, retryAfterSeconds: 0 };
  }

  const attemptTime = new Date(latestAttempt.attempt_at).getTime();
  if (
    !Number.isFinite(attemptTime) ||
    attemptTime <= Date.now() - SUPERADMIN_LOGIN_LOCKOUT_SECONDS * 1000
  ) {
    return { failedAttempts: 0, retryAfterSeconds: 0 };
  }

  return {
    failedAttempts: getFailedAttemptCount(latestAttempt.outcome),
    retryAfterSeconds: 0,
  };
}

export async function getSuperadminLoginAttemptStatus(): Promise<
  | {
      success: true;
      failedAttempts: number;
      retryAfterSeconds: number;
    }
  | { success: false; error: string }
> {
  let stage = "resolving trusted client IP";

  try {
    const clientIp = await getTrustedSuperadminClientIp();
    stage = "reading login attempt status";
    return {
      success: true,
      ...(await readSuperadminLoginAttemptStatus(clientIp)),
    };
  } catch (error) {
    console.error(`Superadmin login status failed while ${stage}:`, error);
    return { success: false, error: "Unable to check sign-in status." };
  }
}

function getFailedAttemptCount(outcome: string) {
  if (outcome === "fail 3") return 3;
  if (outcome === "fail 2") return 2;
  if (outcome === "fail 1") return 1;
  return 0;
}

function getRetryAfterSeconds(attemptAt: Date | string) {
  const attemptTime = new Date(attemptAt).getTime();
  if (!Number.isFinite(attemptTime)) return SUPERADMIN_LOGIN_LOCKOUT_SECONDS;

  return Math.max(
    1,
    Math.ceil(
      (attemptTime + SUPERADMIN_LOGIN_LOCKOUT_SECONDS * 1000 - Date.now()) /
        1000,
    ),
  );
}

async function invalidSuperadminCredentials(
  clientIp: string,
  username: string,
) {
  const attempt = await recordSuperadminLoginAttempt(
    clientIp,
    username,
    "fail",
  );
  const failedAttempts = getFailedAttemptCount(attempt.outcome);

  return {
    success: false,
    error: "Invalid user ID or password.",
    failedAttempts,
    retryAfterSeconds:
      failedAttempts === 3 ? getRetryAfterSeconds(attempt.attempt_at) : 0,
  };
}

function blockedSuperadminLogin(status: {
  failedAttempts: number;
  retryAfterSeconds: number;
}) {
  return {
    success: false,
    error: "Too many failed sign-in attempts.",
    failedAttempts: status.failedAttempts,
    retryAfterSeconds: status.retryAfterSeconds,
  };
}

export async function authenticateSuperadmin(
  username: string,
  password: string,
): Promise<{
  success: boolean;
  error?: string;
  failedAttempts?: number;
  retryAfterSeconds?: number;
}> {
  const normalizedUsername =
    typeof username === "string" ? username.trim().toLowerCase() : "";
  const normalizedPassword = typeof password === "string" ? password : "";
  const auditUsername = normalizedUsername.slice(0, 100) || "<empty>";
  let clientIp: string | null = null;
  let stage = "resolving trusted client IP";

  try {
    clientIp = await getTrustedSuperadminClientIp();
    stage = "checking login lockout";
    const attemptStatus = await readSuperadminLoginAttemptStatus(clientIp);
    if (attemptStatus.retryAfterSeconds > 0) {
      return blockedSuperadminLogin(attemptStatus);
    }

    if (
      !normalizedUsername ||
      normalizedUsername.length > 100 ||
      !normalizedPassword ||
      normalizedPassword.length > 1024
    ) {
      return await invalidSuperadminCredentials(clientIp, auditUsername);
    }

    stage = "checking Superadmin configuration";
    const rowsResult = await hasSuperadminRows();
    if (!rowsResult.success) {
      return { success: false, error: "Admin sign-in is unavailable." };
    }

    stage = "hashing credentials";
    const passwordHash = await hashSuperadminPassword(
      normalizedUsername,
      normalizedPassword,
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
        !secureStringMatches(normalizedPassword, bootstrapPassword)
      ) {
        return await invalidSuperadminCredentials(clientIp, auditUsername);
      }

      stage = "creating bootstrap Superadmin";
      const created = await createSuperadmin(normalizedUsername, passwordHash);
      if (!created.success) {
        const latestRowsResult = await hasSuperadminRows();
        if (!latestRowsResult.success || !latestRowsResult.data) {
          return { success: false, error: "Admin sign-in is unavailable." };
        }
      }
    }

    stage = "checking credentials";
    const login = await loginSuperadmin(normalizedUsername, passwordHash);
    if (!login.success) {
      return { success: false, error: "Admin sign-in is unavailable." };
    }
    if (!login.data) {
      return await invalidSuperadminCredentials(clientIp, auditUsername);
    }

    stage = "recording successful login";
    const attempt = await recordSuperadminLoginAttempt(
      clientIp,
      auditUsername,
      "pass",
    );
    if (attempt.outcome !== "pass") {
      return {
        success: false,
        error: "Too many failed sign-in attempts.",
        failedAttempts: getFailedAttemptCount(attempt.outcome),
        retryAfterSeconds: getRetryAfterSeconds(attempt.attempt_at),
      };
    }

    stage = "creating Superadmin session";
    await setSuperadminSession(login.data);
    await createLog(null, "Superadmin account used!");
    await purgeOldLogs();
    return { success: true };
  } catch (error) {
    console.error(`Superadmin authentication failed while ${stage}:`, error);
    return { success: false, error: "Admin sign-in is unavailable." };
  }
}
