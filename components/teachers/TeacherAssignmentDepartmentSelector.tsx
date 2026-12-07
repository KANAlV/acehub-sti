"use client";

import { useState } from "react";
import { Label, Select } from "flowbite-react";
import TeacherPreassignmentManagement from "@/components/TeacherPreassignmentManagement";

interface TeacherAssignmentDepartmentSelectorProps {
  preassignmentName: string;
  departments: string[];
  initialDepartment: string;
  canChooseDepartment: boolean;
}

export default function TeacherAssignmentDepartmentSelector({
  preassignmentName,
  departments,
  initialDepartment,
  canChooseDepartment,
}: TeacherAssignmentDepartmentSelectorProps) {
  const [selectedDepartment, setSelectedDepartment] =
    useState(initialDepartment);

  return (
    <div className="space-y-4">
      {canChooseDepartment && (
        <div className="max-w-md">
          <Label htmlFor="teacher-assignment-department">
            Act as department head for
          </Label>
          <Select
            id="teacher-assignment-department"
            value={selectedDepartment}
            onChange={(event) => setSelectedDepartment(event.target.value)}
          >
            {departments.map((department) => (
              <option key={department} value={department}>
                {department}
              </option>
            ))}
          </Select>
        </div>
      )}

      {selectedDepartment ? (
        <TeacherPreassignmentManagement
          key={`${preassignmentName}:${selectedDepartment}`}
          preassignmentName={preassignmentName}
          department={selectedDepartment}
        />
      ) : (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          No departments are available to assign.
        </p>
      )}
    </div>
  );
}
