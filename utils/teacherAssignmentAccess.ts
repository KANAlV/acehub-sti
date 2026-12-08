import { cookies } from "next/headers";
import { fetchProgramHeadDepartments } from "@/app/actions/system";
import { fetchUserRole } from "@/app/actions/user";
import { getSuperadminSession } from "@/lib/superadmin-auth";

export async function getTeacherAssignmentAccess() {
  if (await getSuperadminSession()) {
    return {
      authorized: true,
      isAdmin: true,
      isLocalSuperadmin: true,
      hasScheduleAccess: false,
      department: null,
    };
  }

  const cookieStore = await cookies();
  const email = cookieStore.get("user_email")?.value?.trim() ?? "";

  if (!email) {
    return {
      authorized: false,
      isAdmin: false,
      isLocalSuperadmin: false,
      hasScheduleAccess: false,
      department: null,
    };
  }

  const [roleResult, departmentResult] = await Promise.all([
    fetchUserRole(email),
    fetchProgramHeadDepartments(email),
  ]);

  const roleName = String(roleResult.data?.role_name ?? "")
    .trim()
    .toLowerCase();
  const isAdmin =
    roleResult.success &&
    (Boolean(roleResult.data?.superuser) ||
      roleName === "superuser" ||
      roleName === "superadmin");
  const hasScheduleAccess =
    roleResult.success && Boolean(roleResult.data?.schedules);
  const department =
    departmentResult.success && departmentResult.data.length > 0
      ? departmentResult.data[0]
      : null;

  return {
    authorized: isAdmin || hasScheduleAccess || Boolean(department),
    isAdmin,
    isLocalSuperadmin: false,
    hasScheduleAccess,
    department,
  };
}
