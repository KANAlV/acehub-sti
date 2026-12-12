import { redirect } from "next/navigation";
import {
  fetchDepartments,
  fetchPreassignmentTemplates,
} from "@/app/actions/system";
import TeacherPreassignmentManagement from "@/components/TeacherPreassignmentManagement";
import { getTeacherAssignmentAccess } from "@/utils/teacherAssignmentAccess";
import TeacherAssignmentNoticeModal from "@/components/teachers/TeacherAssignmentNoticeModal";

export default async function TeacherAssignmentPage() {
  const access = await getTeacherAssignmentAccess();
  if (!access.authorized) redirect("/unauthorized_access");

  const templatesResult = await fetchPreassignmentTemplates(
    null,
    "preassignment_name",
    "ASC",
    0,
    1,
  );

  if (!templatesResult.success) {
    return (
      <main className="p-6">
        <p className="text-sm text-red-500">
          {templatesResult.error ||
            "Failed to load the active assignment template."}
        </p>
      </main>
    );
  }

  const activeTemplates = templatesResult.data.filter(
    (template) => template.config.active,
  );

  if (activeTemplates.length === 0) {
    return (
      <TeacherAssignmentNoticeModal message="There is no active teaching assignment period. Activate a period from Assignment Periods to manage teacher assignments." />
    );
  }

  if (activeTemplates.length > 1) {
    return (
      <main className="p-6">
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">
          Teacher Assignments
        </h1>
        <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
          Multiple teaching assignment periods are active. Activate only one
          period before managing teacher assignments.
        </p>
      </main>
    );
  }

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
      ? departmentsResult.data.map((item) => item.dept_name)
      : [];
    department = department || departments[0] || "";
  }

  return (
    <main className="p-6">
      <TeacherPreassignmentManagement
        preassignmentName={activeTemplates[0].preassignment_name}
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
