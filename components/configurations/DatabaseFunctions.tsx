"use client";

import { useEffect, useState } from "react";
import {
  Button,
  Card,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from "flowbite-react";

const tableGroups = [
  {
    name: "Access & Users",
    tables: ["blacklist", "role_assignment", "roles", "users"],
  },
  {
    name: "Academic Data",
    tables: [
      "academic_year",
      "aq",
      "curriculum",
      "departments",
      "maq",
      "maq_cluster",
      "maq_cluster_entries",
      "programs",
      "subject_aq",
      "subjects",
    ],
  },
  {
    name: "Scheduling",
    tables: [
      "break_periods",
      "preassignment_template",
      "room_types",
      "rooms",
      "schedule_entries",
      "schedules",
      "teacher_preassignment",
      "teachers",
    ],
  },
  {
    name: "Operations",
    tables: ["configuration", "fcce", "logs", "reservations"],
  },
];

export default function DatabaseFunctions() {
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [confirmCooldown, setConfirmCooldown] = useState(0);

  useEffect(() => {
    if (!selectedTable || confirmCooldown === 0) return;

    const timeout = window.setTimeout(() => {
      setConfirmCooldown((seconds) => Math.max(0, seconds - 1));
    }, 1000);

    return () => window.clearTimeout(timeout);
  }, [selectedTable, confirmCooldown]);

  function openConfirmation(table: string) {
    setSelectedTable(table);
    setConfirmCooldown(3);
  }

  function closeConfirmation() {
    setSelectedTable(null);
    setConfirmCooldown(0);
  }

  const selectedAction =
    selectedTable === "roles" ? "Reset to default" : "Truncate";

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold">Database Functions</h2>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Review database tables and their maintenance actions.
        </p>
      </div>

      <div
        role="status"
        className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200"
      >
        These buttons are a visual preview only. Database actions are not
        connected yet.
      </div>

      {tableGroups.map((group) => (
        <section key={group.name} className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-gray-900 dark:text-white">
              {group.name}
            </h3>
            <span className="text-sm text-gray-500 dark:text-gray-400">
              {group.tables.length} tables
            </span>
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {group.tables.map((table) => (
              <Card
                key={table}
                className="flex flex-row items-center justify-between gap-4 p-4"
              >
                <div className="min-w-0">
                  <code className="text-base font-semibold break-all text-gray-900 dark:text-white">
                    {table}
                  </code>
                  <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                    {table === "roles"
                      ? "Restore the default roles."
                      : "Remove all rows from this table."}
                  </p>
                </div>
                <Button
                  type="button"
                  color="default"
                  size="sm"
                  onClick={() => openConfirmation(table)}
                  aria-label={
                    table === "roles"
                      ? "Reset roles to default"
                      : `Truncate ${table}`
                  }
                  title="Open confirmation preview"
                >
                  {table === "roles" ? "Reset to default" : "Truncate"}
                </Button>
              </Card>
            ))}
          </div>
        </section>
      ))}

      <Modal
        show={selectedTable !== null}
        onClose={closeConfirmation}
        size="md"
      >
        <ModalHeader>Confirm database action</ModalHeader>
        <ModalBody>
          {selectedTable && (
            <div className="space-y-3 dark:text-white">
              <p>
                Are you sure you want to {selectedAction.toLowerCase()}{" "}
                <code className="text-base font-semibold">{selectedTable}</code>
                ?
              </p>
              <div
                role="alert"
                className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200"
              >
                <p className="font-semibold">Warning: this action uses CASCADE.</p>
                <p className="mt-1">
                  It will also truncate every table that references{" "}
                  <code>{selectedTable}</code>, including tables reached through
                  further references. All rows in those tables will be removed
                  too. Once committed, this data removal cannot be undone.
                </p>
              </div>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                This is a visual preview only; no database changes will be made.
              </p>
            </div>
          )}
        </ModalBody>
        <ModalFooter className="justify-end">
          <Button
            color="default"
            disabled={confirmCooldown > 0}
            onClick={closeConfirmation}
          >
            {confirmCooldown > 0
              ? `Confirm in ${confirmCooldown}s`
              : selectedAction}
          </Button>
          <Button color="alternative" onClick={closeConfirmation}>
            Cancel
          </Button>
        </ModalFooter>
      </Modal>
    </div>
  );
}
