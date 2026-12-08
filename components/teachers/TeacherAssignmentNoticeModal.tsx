"use client";

import NoActiveScheduleState from "@/components/dashboard/NoActiveScheduleState";

interface TeacherAssignmentNoticeModalProps {
  message: string;
}

export default function TeacherAssignmentNoticeModal({
  message,
}: TeacherAssignmentNoticeModalProps) {
  return (
    <main className="p-6">
      <h1 className="text-xl font-bold text-gray-900 dark:text-white">
        Teacher Assignments
      </h1>
      <NoActiveScheduleState
        title="Teacher Assignments Unavailable"
        message={message}
      />
    </main>
  );
}