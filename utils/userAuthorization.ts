interface UserSyncResult {
  success: boolean;
  error?: string;
}

interface AuthSyncResponse {
  authorized: boolean;
  roleName?: string;
  error?: string;
}

export async function authorizeUserAccess(
  email: string,
  fullName: string,
  lookupRole: () => Promise<string>,
  syncUser: () => Promise<UserSyncResult>,
): Promise<AuthSyncResponse> {
  const trimmedEmail = email.trim().toLowerCase();
  const isAllowedDomain =
    trimmedEmail.endsWith("@alabang.sti.edu") ||
    trimmedEmail.endsWith("@alabang.sti.edu.ph");
  const isStudent = fullName.toLowerCase().includes("student");
  let rawRoleName = "";

  if (!isAllowedDomain || isStudent) {
    rawRoleName = await lookupRole();
    const normalizedRoleName = rawRoleName.trim().toLowerCase();
    const isSuperuser =
      normalizedRoleName === "superuser" || normalizedRoleName === "superadmin";

    if (!isSuperuser) {
      return {
        authorized: false,
        roleName: rawRoleName || undefined,
      };
    }
  }

  const syncResult = await syncUser();
  if (!syncResult.success) {
    return {
      authorized: false,
      roleName: rawRoleName || undefined,
      error: syncResult.error || "Authentication sync failed.",
    };
  }

  return {
    authorized: true,
    roleName: rawRoleName || undefined,
  };
}
