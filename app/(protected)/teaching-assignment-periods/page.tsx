import { redirect } from "next/navigation";
import PreassignmentTemplatesManagement from "@/components/teachers/Preassignments";
import { getTeacherAssignmentAccess } from "@/utils/teacherAssignmentAccess";

export default async function PreassignmentTemplatesPage() {
  const access = await getTeacherAssignmentAccess();
  if (!access.isAdmin && !access.hasScheduleAccess) {
    redirect("/unauthorized_access");
  }

  return <PreassignmentTemplatesManagement />;
}
