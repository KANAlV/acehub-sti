import { redirect } from "next/navigation";
import { fetchDepartments } from "@/app/actions/system";
import TeacherPreassignmentManagement from "@/components/TeacherPreassignmentManagement";
import { getTeacherAssignmentAccess } from "@/utils/teacherAssignmentAccess";

interface PageProps {
  params: Promise<{
    sy_term: string;
  }>;
  searchParams: Promise<{
    department?: string;
  }>;
}

export default async function TeacherAssignmentTermPage({
  params,
  searchParams,
}: PageProps) {
  const [resolvedParams, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ]);
  const access = await getTeacherAssignmentAccess();
  if (!access.authorized) redirect("/unauthorized_access");

  const isScheduleRole = access.hasScheduleAccess && !access.isAdmin;
  let department = access.department ?? "";
  if (access.isAdmin || access.hasScheduleAccess) {
    const departmentsResult = await fetchDepartments(
      "",
      "dept_name",
      "ASC",
      0,
      1,
    );
    const departments = departmentsResult.success
      ? departmentsResult.data.map((department) => department.dept_name)
      : [];
    department = departments.includes(resolvedSearchParams.department ?? "")
      ? resolvedSearchParams.department!
      : department || departments[0] || "";
  }

  return (
    <main className="p-6">
      <TeacherPreassignmentManagement
        preassignmentName={decodeURIComponent(resolvedParams.sy_term)}
        department={
          isScheduleRole || access.isLocalSuperadmin
            ? undefined
            : department || undefined
        }
        initialDepartment={department || undefined}
        canChooseDepartment={access.isAdmin}
        canDeleteTemplate={access.hasScheduleAccess}
        canManageCurriculumConstraints={access.hasScheduleAccess}
      />
    </main>
  );
}
