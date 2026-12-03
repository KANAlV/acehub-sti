"use client";

import { useEffect, useRef, useState } from "react";
import {
  Button,
  Card,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Progress,
  Toast,
  ToastToggle,
} from "flowbite-react";
import { executeDatabaseFunction } from "@/app/actions/superadmin";
import { HiCheck } from "react-icons/hi2";
import { HiX } from "react-icons/hi";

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
      "fcce",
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
      "reservations",
    ],
  },
  {
    name: "Operations",
    tables: ["configuration", "logs"],
  },
];

export default function DatabaseFunctions() {
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [isBulkSelectionOpen, setIsBulkSelectionOpen] = useState(false);
  const [bulkSelection, setBulkSelection] = useState<Set<string>>(new Set());
  const [bulkConfirmationTables, setBulkConfirmationTables] = useState<
    string[] | null
  >(null);
  const [confirmCooldown, setConfirmCooldown] = useState(0);
  const [isExecuting, setIsExecuting] = useState(false);
  const [toast, setToast] = useState<{
    id: number;
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [progress, setProgress] = useState(0);
  const [actionResult, setActionResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);
  const toastId = useRef(0);

  useEffect(() => {
    if (!toast) return;

    const startedAt = Date.now();
    const interval = window.setInterval(() => {
      const nextProgress = Math.min(
        ((Date.now() - startedAt) / 5000) * 100,
        100,
      );
      setProgress(nextProgress);

      if (nextProgress >= 100) {
        setToast((current) => (current?.id === toast.id ? null : current));
      }
    }, 50);

    return () => window.clearInterval(interval);
  }, [toast]);

  useEffect(() => {
    if ((!selectedTable && !bulkConfirmationTables) || confirmCooldown === 0)
      return;

    const timeout = window.setTimeout(() => {
      setConfirmCooldown((seconds) => Math.max(0, seconds - 1));
    }, 1000);

    return () => window.clearTimeout(timeout);
  }, [selectedTable, bulkConfirmationTables, confirmCooldown]);

  function openConfirmation(table: string) {
    setBulkConfirmationTables(null);
    setSelectedTable(table);
    setConfirmCooldown(3);
    setActionResult(null);
  }

  function openBulkSelection() {
    setBulkSelection(new Set());
    setIsBulkSelectionOpen(true);
  }

  function toggleBulkTable(table: string, checked: boolean) {
    setBulkSelection((current) => {
      const next = new Set(current);
      if (checked) {
        next.add(table);
      } else {
        next.delete(table);
      }
      return next;
    });
  }

  function toggleBulkGroup(tables: string[], checked: boolean) {
    setBulkSelection((current) => {
      const next = new Set(current);
      for (const table of tables) {
        if (checked) {
          next.add(table);
        } else {
          next.delete(table);
        }
      }
      return next;
    });
  }

  function proceedWithBulkSelection() {
    if (bulkSelection.size === 0 || isExecuting) return;

    const tables = tableGroups.flatMap((group) =>
      group.tables.filter((table) => bulkSelection.has(table)),
    );
    setSelectedTable(null);
    setBulkConfirmationTables(tables);
    setIsBulkSelectionOpen(false);
    setConfirmCooldown(3);
    setActionResult(null);
  }

  function showActionToast(type: "success" | "error", message: string) {
    setProgress(0);
    setToast({ id: ++toastId.current, type, message });
  }

  function closeToast() {
    setToast(null);
    setProgress(0);
  }

  function reportActionResult(success: boolean, message: string) {
    setActionResult({ success, message });
    showActionToast(success ? "success" : "error", message);
  }

  function closeConfirmation() {
    if (isExecuting) return;

    setSelectedTable(null);
    setBulkConfirmationTables(null);
    setConfirmCooldown(0);
    setActionResult(null);
  }

  async function confirmAction() {
    const table = selectedTable;
    if (!table || confirmCooldown > 0 || isExecuting) return;

    setIsExecuting(true);
    setActionResult(null);

    try {
      const result = await executeDatabaseFunction(table);
      const message = result.success
        ? table === "configuration"
          ? result.inserted
            ? "The default configuration was restored."
            : "A configuration already exists, so it was left unchanged."
          : table === "roles"
            ? "Default role definitions were restored. Custom roles and their assignments were removed; built-in role assignments were preserved."
            : table === "users"
              ? "Users without the superadmin role and their role assignments were removed. Superadmin users remain."
              : `The ${table} table and its cascading references were truncated.`
        : (result.error ?? "The database action failed.");
      reportActionResult(result.success, message);

      if (result.success) {
        setSelectedTable(null);
        setConfirmCooldown(0);
        setActionResult(null);
      }
    } catch {
      reportActionResult(
        false,
        "The database action failed. Please try again.",
      );
    } finally {
      setIsExecuting(false);
    }
  }

  async function confirmBulkAction() {
    const tables = bulkConfirmationTables;
    if (!tables?.length || confirmCooldown > 0 || isExecuting) return;

    setIsExecuting(true);
    setActionResult(null);

    const results: { table: string; success: boolean }[] = [];
    for (const table of tables) {
      try {
        const result = await executeDatabaseFunction(table);
        results.push({ table, success: result.success });
      } catch {
        results.push({ table, success: false });
      }
    }

    const failedTables = results
      .filter((result) => !result.success)
      .map((result) => result.table);
    const completedCount = results.length - failedTables.length;
    const success = failedTables.length === 0;
    const message = success
      ? `All ${results.length} selected database actions completed.`
      : `${completedCount} of ${results.length} actions completed. Failed actions: ${failedTables.join(", ")}. Only the failed actions are selected for retry.`;

    reportActionResult(success, message);

    if (success) {
      setSelectedTable(null);
      setBulkConfirmationTables(null);
      setConfirmCooldown(0);
      setActionResult(null);
    } else {
      setBulkConfirmationTables(failedTables);
      setConfirmCooldown(3);
    }

    setIsExecuting(false);
  }

  return (
    <>
      {toast && (
        <div className="fixed right-5 bottom-5 z-50 rounded-lg border border-gray-500/30">
          <Toast>
            <div
              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                toast.type === "success"
                  ? "bg-green-100 text-green-500 dark:bg-green-800 dark:text-green-200"
                  : "bg-red-100 text-red-500 dark:bg-red-800 dark:text-red-200"
              }`}
            >
              {toast.type === "success" ? (
                <HiCheck className="h-5 w-5" />
              ) : (
                <HiX className="h-5 w-5" />
              )}
            </div>
            <div className="ml-3 text-sm font-normal">{toast.message}</div>
            <ToastToggle onDismiss={closeToast} />
          </Toast>
          <Progress
            progress={Math.min(Math.round(progress), 100)}
            size="sm"
            className="ease-linear"
          />
        </div>
      )}

      <div className="space-y-6">
        <div>
          <h2 className="text-lg font-bold">Database Functions</h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Review database tables and their maintenance actions.
          </p>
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
                        ? "Remove custom roles and restore built-in definitions."
                        : table === "users"
                          ? "Remove users without the superadmin role."
                          : table === "configuration"
                            ? "Restore the default if no configuration exists."
                            : "Remove all rows from this table."}
                    </p>
                  </div>
                  <Button
                    type="button"
                    color="default"
                    size="sm"
                    onClick={() => openConfirmation(table)}
                    aria-label={
                      table === "configuration"
                        ? "Restore configuration to default"
                        : table === "roles"
                          ? "Reset roles to default"
                          : table === "users"
                            ? "Remove non-superadmin users"
                            : `Truncate ${table}`
                    }
                    title="Open database action confirmation"
                  >
                    {table === "configuration"
                      ? "Restore to default"
                      : table === "roles"
                        ? "Reset to default"
                        : table === "users"
                          ? "Keep superadmins"
                          : "Truncate"}
                  </Button>
                </Card>
              ))}
            </div>
          </section>
        ))}

        <div className="flex justify-end border-t border-gray-200 pt-6 dark:border-gray-700">
          <Button type="button" color="red" onClick={openBulkSelection}>
            Run multiple database actions
          </Button>
        </div>

        <Modal
          show={isBulkSelectionOpen}
          onClose={() => setIsBulkSelectionOpen(false)}
          size="4xl"
        >
          <ModalHeader>Select database actions</ModalHeader>
          <ModalBody>
            <div className="max-h-[65vh] space-y-5 overflow-y-auto dark:text-white">
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Choose individual actions or select a whole category. Selected
                actions will run one at a time after confirmation.
              </p>
              {tableGroups.map((group) => {
                const selectedCount = group.tables.filter((table) =>
                  bulkSelection.has(table),
                ).length;
                const allSelected = selectedCount === group.tables.length;

                return (
                  <section
                    key={group.name}
                    className="space-y-3 rounded-lg border border-gray-200 p-4 dark:border-gray-700"
                  >
                    <label className="flex cursor-pointer items-center gap-3">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        ref={(element) => {
                          if (element) {
                            element.indeterminate =
                              selectedCount > 0 && !allSelected;
                          }
                        }}
                        onChange={(event) =>
                          toggleBulkGroup(
                            group.tables,
                            event.currentTarget.checked,
                          )
                        }
                        className="h-4 w-4 cursor-pointer accent-blue-600"
                        aria-label={`Select all ${group.name} actions`}
                      />
                      <span className="font-semibold">{group.name}</span>
                      <span className="ml-auto text-sm text-gray-500 dark:text-gray-400">
                        {selectedCount} / {group.tables.length} selected
                      </span>
                    </label>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {group.tables.map((table) => (
                        <label
                          key={table}
                          className="flex cursor-pointer items-center gap-2 text-sm"
                        >
                          <input
                            type="checkbox"
                            checked={bulkSelection.has(table)}
                            onChange={(event) =>
                              toggleBulkTable(
                                table,
                                event.currentTarget.checked,
                              )
                            }
                            className="h-4 w-4 cursor-pointer accent-blue-600"
                          />
                          <code>{table}</code>
                        </label>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          </ModalBody>
          <ModalFooter className="justify-end">
            <Button
              type="button"
              color="red"
              disabled={bulkSelection.size === 0 || isExecuting}
              onClick={proceedWithBulkSelection}
            >
              Proceed with {bulkSelection.size} selected
            </Button>
            <Button
              type="button"
              color="alternative"
              disabled={isExecuting}
              onClick={() => setIsBulkSelectionOpen(false)}
            >
              Cancel
            </Button>
          </ModalFooter>
        </Modal>

        <Modal
          show={bulkConfirmationTables !== null}
          onClose={closeConfirmation}
          size="lg"
        >
          <ModalHeader>Confirm database actions</ModalHeader>
          <ModalBody>
            {bulkConfirmationTables && (
              <div className="space-y-4 dark:text-white">
                <div
                  role="alert"
                  className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200"
                >
                  <p className="font-semibold">
                    Warning: these actions may permanently delete data.
                  </p>
                  <p className="mt-1">
                    Truncation actions can also remove rows from referencing
                    tables through CASCADE. Role and user actions have
                    additional effects. Review the selected actions carefully;
                    this cannot be undone.
                  </p>
                </div>
                <p>
                  You are about to run {bulkConfirmationTables.length} database
                  action{bulkConfirmationTables.length === 1 ? "" : "s"}:
                </p>
                <ul className="max-h-48 list-inside list-disc space-y-1 overflow-y-auto text-sm">
                  {bulkConfirmationTables.map((table) => (
                    <li key={table}>
                      <code>{table}</code>
                    </li>
                  ))}
                </ul>
                {actionResult && (
                  <p
                    role={actionResult.success ? "status" : "alert"}
                    className={
                      actionResult.success
                        ? "text-sm text-green-700 dark:text-green-400"
                        : "text-sm text-red-700 dark:text-red-400"
                    }
                  >
                    {actionResult.message}
                  </p>
                )}
              </div>
            )}
          </ModalBody>
          <ModalFooter className="justify-end">
            <Button
              type="button"
              color="red"
              disabled={
                confirmCooldown > 0 || isExecuting || actionResult?.success
              }
              onClick={confirmBulkAction}
            >
              {isExecuting
                ? "Running..."
                : confirmCooldown > 0
                  ? `Confirm in ${confirmCooldown}s`
                  : actionResult?.success
                    ? "Completed"
                    : "Run selected actions"}
            </Button>
            <Button
              type="button"
              color="alternative"
              disabled={isExecuting}
              onClick={closeConfirmation}
            >
              Cancel
            </Button>
          </ModalFooter>
        </Modal>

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
                  Are you sure you want to{" "}
                  {selectedTable === "configuration"
                    ? "restore the default configuration?"
                    : selectedTable === "roles"
                      ? "reset"
                      : selectedTable === "users"
                        ? "remove every user without the superadmin role from the"
                        : "truncate"}{" "}
                  {selectedTable !== "configuration" && (
                    <>
                      <code className="text-base font-semibold">
                        {selectedTable}
                      </code>
                      {selectedTable === "roles"
                        ? " to its defaults?"
                        : selectedTable === "users"
                          ? " table? Superadmin users will remain."
                          : "?"}
                    </>
                  )}
                </p>
                {selectedTable === "roles" ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200"
                  >
                    <p className="font-semibold">
                      Warning: this action removes custom roles.
                    </p>
                    <p className="mt-1">
                      Assignments linked to custom roles will also be removed.
                      Built-in role assignments are retained, and the built-in
                      role definitions are restored. This cannot be undone.
                    </p>
                  </div>
                ) : selectedTable === "users" ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200"
                  >
                    <p className="font-semibold">
                      Warning: this permanently removes non-superadmin users.
                    </p>
                    <p className="mt-1">
                      Their role assignments will also be removed. Users whose
                      assigned role is superadmin will be kept. Related rows
                      configured to cascade on user deletion may also be
                      removed. This cannot be undone.
                    </p>
                  </div>
                ) : selectedTable === "configuration" ? (
                  <div
                    role="note"
                    className="rounded-lg border border-blue-300 bg-blue-50 p-3 text-sm text-blue-900 dark:border-blue-700 dark:bg-blue-900/20 dark:text-blue-200"
                  >
                    <p>
                      Default values are inserted only if the configuration
                      table is empty. An existing configuration will not be
                      changed.
                    </p>
                  </div>
                ) : (
                  <div
                    role="alert"
                    className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200"
                  >
                    <p className="font-semibold">
                      Warning: this action uses CASCADE.
                    </p>
                    <p className="mt-1">
                      It will also truncate every table that references{" "}
                      <code>{selectedTable}</code>, including tables reached
                      through further references. All rows in those tables will
                      be removed too. Once committed, this data removal cannot
                      be undone.
                    </p>
                  </div>
                )}
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  This runs the configured database maintenance action for this
                  table.
                </p>
                {actionResult && (
                  <p
                    role={actionResult.success ? "status" : "alert"}
                    className={
                      actionResult.success
                        ? "text-sm text-green-700 dark:text-green-400"
                        : "text-sm text-red-700 dark:text-red-400"
                    }
                  >
                    {actionResult.message}
                  </p>
                )}
              </div>
            )}
          </ModalBody>
          <ModalFooter className="justify-end">
            <Button
              color="default"
              disabled={
                confirmCooldown > 0 || isExecuting || actionResult?.success
              }
              onClick={confirmAction}
            >
              {isExecuting
                ? "Running..."
                : confirmCooldown > 0
                  ? `Confirm in ${confirmCooldown}s`
                  : actionResult?.success
                    ? "Completed"
                    : "Confirm"}
            </Button>
            <Button
              color="alternative"
              disabled={isExecuting}
              onClick={closeConfirmation}
            >
              Cancel
            </Button>
          </ModalFooter>
        </Modal>
      </div>
    </>
  );
}
