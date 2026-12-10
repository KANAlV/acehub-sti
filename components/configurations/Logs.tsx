"use client";

import {
  Button,
  Card,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Progress,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeadCell,
  TableRow,
  TextInput,
  Toast,
  ToastToggle,
} from "flowbite-react";
import TablePaginationFooter from "@/components/TablePaginationFooter";
import { useEffect, useState } from "react";
import { FaSortDown, FaSortUp } from "react-icons/fa6";
import {
  HiArrowDownTray,
  HiArrowPath,
  HiCheck,
  HiMagnifyingGlass,
} from "react-icons/hi2";
import { HiExclamation, HiX } from "react-icons/hi";
import { fetchLogList, fetchLogsCount, SystemLog } from "@/app/actions/system";
import { executeDatabaseFunction } from "@/app/actions/superadmin";

export default function AuditLogs() {
  const [isLoading, setLoading] = useState(true);

  // --- Table Constants --- //
  const [logList, setLogList] = useState<SystemLog[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [isTruncateModalOpen, setIsTruncateModalOpen] = useState(false);
  const [truncateCooldown, setTruncateCooldown] = useState(0);
  const [isTruncating, setIsTruncating] = useState(false);
  const [logCount, setLogCount] = useState(0);
  const [sortBy, setSortBy] = useState("created_at");
  const [sortDir, setSortDir] = useState("DESC");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setCurrentPage(1);
      getLogs(searchQuery, sortBy, sortDir, maxRows, 1);
    }, 1500);
    return () => clearTimeout(handler);
  }, [searchQuery]);

  useEffect(() => {
    if (!isTruncateModalOpen || truncateCooldown === 0) return;

    const timeout = window.setTimeout(() => {
      setTruncateCooldown((seconds) => Math.max(0, seconds - 1));
    }, 1000);

    return () => window.clearTimeout(timeout);
  }, [isTruncateModalOpen, truncateCooldown]);

  // --- Pagination Constants --- //
  const maxRows = 10;
  const [currentPage, setCurrentPage] = useState(1);
  const [pageChanging, setPageChanging] = useState(false);

  // --- Toast Constants --- //
  const [showToast, setShowToast] = useState(false);
  const [toastType, setToastType] = useState("");
  const [toastMessage, setToastMessage] = useState("");
  const [showToastTimer, setShowToastTimer] = useState(false);
  const [progress, setProgress] = useState(0);

  /**************
   *  FUNCTIONS *
   **************/

  /** --- Table Related Functions --- **/
  function handleSorting(column: string) {
    const nextDir = column === sortBy && sortDir === "ASC" ? "DESC" : "ASC";

    setSortBy(column);
    setSortDir(nextDir);
    setLogList([]);

    setCurrentPage(1);
    getLogs(searchQuery, column, nextDir, maxRows, 1);
  }

  function onPageChange(page: number) {
    if (pageChanging) return;

    setPageChanging(true);
    setLogList([]);

    getLogs(searchQuery, sortBy, sortDir, maxRows, page);

    setPageChanging(false);
    setCurrentPage(page);
  }

  function handleSearch(e: React.ChangeEvent<HTMLInputElement>) {
    const query = e.target.value;
    setSearchQuery(query);
  }

  async function exportLogs() {
    setIsExporting(true);

    try {
      const response = await fetchLogList(searchQuery, sortBy, sortDir, -1, 1);

      if (!response.success || !response.data) {
        setToastMessage(response.error ?? "Failed to export system logs.");
        setToastType("error");
        setShowToast(true);
        return;
      }

      const exportedAt = new Date();
      const rows = response.data.map((log) =>
        [new Date(log.created_at).toLocaleString(), log.username, log.action]
          .map((value) => String(value ?? "").replace(/[\t\r\n]/g, " "))
          .join("\t"),
      );
      const content = [
        "System Logs Export",
        `Exported at: ${exportedAt.toLocaleString()}`,
        `Records: ${response.data.length}`,
        "",
        "Timestamp\tUser\tAction",
        ...rows,
      ].join("\n");
      const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `system-logs-${exportedAt.toISOString().replace(/[:.]/g, "-")}.txt`;
      link.click();
      window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);

      setToastMessage(`Exported ${response.data.length} log records.`);
      setToastType("success");
      setShowToast(true);
    } catch (error) {
      setToastMessage(
        error instanceof Error
          ? error.message
          : "Failed to export system logs.",
      );
      setToastType("error");
      setShowToast(true);
    } finally {
      setIsExporting(false);
    }
  }

  function openTruncateConfirmation() {
    setTruncateCooldown(3);
    setIsTruncateModalOpen(true);
  }

  async function truncateLogs() {
    if (truncateCooldown > 0 || isTruncating) return;

    setIsTruncating(true);

    try {
      const response = await executeDatabaseFunction("logs");

      if (!response.success) {
        setToastMessage(response.error ?? "Failed to truncate system logs.");
        setToastType("error");
        setShowToast(true);
        return;
      }

      setIsTruncateModalOpen(false);
      setCurrentPage(1);
      setToastMessage("System logs were truncated successfully.");
      setToastType("success");
      setShowToast(true);
      await getLogs(searchQuery, sortBy, sortDir, maxRows, 1);
    } catch (error) {
      setToastMessage(
        error instanceof Error
          ? error.message
          : "Failed to truncate system logs.",
      );
      setToastType("error");
      setShowToast(true);
    } finally {
      setIsTruncating(false);
    }
  }

  /** --- Data Fetching --- **/
  async function getLogs(
    search?: string | null,
    sortColParam?: string,
    sortDirParam?: string,
    limitParam?: number,
    pageParam?: number,
  ) {
    setLoading(true);

    const activePage = pageParam ?? currentPage;
    const activeSearch = search ?? searchQuery;

    const [dataRes, countRes] = await Promise.all([
      fetchLogList(
        activeSearch,
        sortColParam ?? sortBy,
        sortDirParam ?? sortDir,
        limitParam ?? maxRows,
        activePage,
      ),
      fetchLogsCount(activeSearch),
    ]);

    if (dataRes.success && dataRes.data) {
      setLogList(dataRes.data);
    } else {
      setToastMessage(
        dataRes?.error ?? "[fetchLogList]: An unexpected error occurred",
      );
      setToastType("error");
      setShowToast(true);
      setLogList([]);
    }

    if (countRes.success) {
      setLogCount(countRes.count);
    } else {
      setLogCount(0);
    }

    setLoading(false);
  }

  /** --- Toast Timer --- **/
  function closeToast() {
    setShowToast(false);
    setToastType("");
    setToastMessage("");
    setShowToastTimer(false);
  }

  /** --- UseEffects --- **/
  useEffect(() => {
    getLogs();
  }, []);

  return (
    <>
      {/* --- Toast --- */}
      {showToast && (
        <div className="fixed right-5 bottom-5 z-50 rounded-lg border border-gray-500/30">
          <Toast>
            <div
              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                toastType === "success"
                  ? "bg-green-100 text-green-500 dark:bg-green-800 dark:text-green-200"
                  : toastType === "warning"
                    ? "bg-yellow-100 text-yellow-500 dark:bg-yellow-800 dark:text-yellow-200"
                    : "bg-red-100 text-red-500 dark:bg-red-800 dark:text-red-200"
              }`}
            >
              {toastType === "success" && <HiCheck className="h-5 w-5" />}
              {toastType === "warning" && <HiExclamation className="h-5 w-5" />}
              {toastType === "error" && <HiX className="h-5 w-5" />}
            </div>
            <div className="ml-3 text-sm font-normal">{toastMessage}</div>
            <ToastToggle onDismiss={() => closeToast()} />
          </Toast>
          <Progress
            progress={Math.min(Math.round(progress), 100)}
            size="sm"
            className={`${showToastTimer ? "" : "hidden"} ease-linear`}
          />
        </div>
      )}

      {/* --- Header & Search Bar --- */}
      <div className="mb-4 space-y-4">
        <div>
          <h2 className="mb-1 text-lg font-bold">System Logs</h2>
          <p className="text-gray-500">
            View administrative actions, audit trails, and system event activity
            history.
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="w-full sm:w-64">
              <TextInput
                id="log_search"
                type="text"
                icon={HiMagnifyingGlass}
                placeholder="Search logs..."
                value={searchQuery}
                onChange={handleSearch}
              />
            </div>
            <Button
              color="light"
              disabled={isLoading}
              onClick={() =>
                getLogs(searchQuery, sortBy, sortDir, maxRows, currentPage)
              }
            >
              <HiArrowPath
                className={`mr-2 h-4 w-4 ${isLoading ? "animate-spin" : ""}`}
              />
              Refresh
            </Button>
          </div>
          <div className="flex gap-2">
            <Button
              color="red"
              disabled={isTruncating}
              onClick={openTruncateConfirmation}
            >
              Truncate Logs
            </Button>
            <Button
              color="light"
              disabled={isExporting || isTruncating}
              onClick={exportLogs}
            >
              <HiArrowDownTray className="mr-2 h-4 w-4" />
              {isExporting ? "Exporting..." : "Export Logs"}
            </Button>
          </div>
        </div>
        <div
          aria-label="Log severity legend"
          className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-gray-600 dark:text-gray-300"
        >
          <span className="font-medium">Legend:</span>
          <span className="inline-flex items-center gap-2">
            <span className="h-3 w-3 rounded-sm border border-gray-300 bg-white dark:border-gray-600 dark:bg-gray-800" />
            Info
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="h-3 w-3 rounded-sm bg-yellow-500" />
            Warning
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="h-3 w-3 rounded-sm bg-red-500" />
            Critical
          </span>
        </div>
      </div>

      {/* --- Data Table --- */}
      <Card className="overflow-x-auto">
        <Table hoverable>
          <TableHead>
            <TableRow>
              <TableHeadCell onClick={() => handleSorting("created_at")}>
                <div className="flex cursor-pointer items-center text-blue-500 hover:text-blue-700 hover:underline dark:hover:text-blue-300">
                  Timestamp
                  {sortBy === "created_at" &&
                    (sortDir === "ASC" ? (
                      <FaSortUp className="ml-1" />
                    ) : (
                      <FaSortDown className="ml-1" />
                    ))}
                </div>
              </TableHeadCell>
              <TableHeadCell onClick={() => handleSorting("username")}>
                <div className="flex cursor-pointer items-center text-blue-500 hover:text-blue-700 hover:underline dark:hover:text-blue-300">
                  User
                  {sortBy === "username" &&
                    (sortDir === "ASC" ? (
                      <FaSortUp className="ml-1" />
                    ) : (
                      <FaSortDown className="ml-1" />
                    ))}
                </div>
              </TableHeadCell>
              <TableHeadCell onClick={() => handleSorting("action")}>
                <div className="flex cursor-pointer items-center text-blue-500 hover:text-blue-700 hover:underline dark:hover:text-blue-300">
                  Action
                  {sortBy === "action" &&
                    (sortDir === "ASC" ? (
                      <FaSortUp className="ml-1" />
                    ) : (
                      <FaSortDown className="ml-1" />
                    ))}
                </div>
              </TableHeadCell>
            </TableRow>
          </TableHead>
          <TableBody className="divide-y">
            {logList.length > 0 ? (
              logList.map((item, index) => (
                <TableRow
                  key={item.log_id ?? `${item.created_at}-${index}`}
                  className={
                    (item.action === "Break-Glass account used!" ||
                      item.action === "Superadmin account used!" ||
                      item.action === "Local Superadmin password changed!" ||
                      item.action === "superadmin credentials changed")
                      ? "bg-red-500 hover:bg-red-500 dark:bg-red-500 dark:hover:bg-red-500"
                      : item.action === "Tripped Superadmin Login Timeout"
                        ? "bg-yellow-500 hover:bg-yellow-500 dark:bg-yellow-500 dark:hover:bg-yellow-500"
                        : "bg-white dark:border-gray-700 dark:bg-gray-800"
                  }
                >
                  <TableCell
                    className={`text-sm whitespace-nowrap ${
                      (item.action === "Break-Glass account used!" ||
                        item.action === "Superadmin account used!" ||
                        item.action === "Local Superadmin password changed!" ||
                        item.action === "superadmin credentials changed")
                        ? "text-white"
                        : item.action === "Tripped Superadmin Login Timeout"
                          ? "text-black"
                          : "text-gray-500 dark:text-gray-400"
                    }`}
                  >
                    {new Date(item.created_at).toLocaleString()}
                  </TableCell>
                  <TableCell
                    className={`font-medium whitespace-nowrap ${
                      (item.action === "Break-Glass account used!" ||
                        item.action === "Superadmin account used!" ||
                        item.action === "Local Superadmin password changed!" ||
                        item.action === "superadmin credentials changed")
                        ? "text-white"
                        : item.action === "Tripped Superadmin Login Timeout"
                          ? "text-black"
                          : "text-gray-900 dark:text-white"
                    }`}
                  >
                    {item.username}
                  </TableCell>
                  <TableCell
                    className={`font-semibold whitespace-nowrap ${
                      (item.action === "Break-Glass account used!" ||
                        item.action === "Superadmin account used!" ||
                        item.action === "Local Superadmin password changed!" ||
                        item.action === "superadmin credentials changed")
                        ? "text-white"
                        : item.action === "Tripped Superadmin Login Timeout"
                          ? "text-black"
                          : "text-gray-800 dark:text-gray-200"
                    }`}
                  >
                    {item.action}
                  </TableCell>
                </TableRow>
              ))
            ) : isLoading ? (
              <TableRow className="bg-white dark:border-gray-700 dark:bg-gray-800">
                <TableCell
                  colSpan={3}
                  className="py-6 text-center text-sm text-gray-500 italic dark:text-gray-400"
                >
                  <div className="flex items-center justify-center">
                    <Spinner />
                    <span className="ml-4">Fetching logs...</span>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              <TableRow className="bg-white dark:border-gray-700 dark:bg-gray-800">
                <TableCell
                  colSpan={3}
                  className="py-6 text-center text-sm text-gray-500 italic dark:text-gray-400"
                >
                  No log records found.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      {/* --- Pagination --- */}
      <TablePaginationFooter
        className="mt-4"
        currentPage={currentPage || 1}
        pageSize={maxRows}
        totalCount={logCount}
        onPageChange={onPageChange}
        isLoading={isLoading}
      />

      <Modal
        show={isTruncateModalOpen}
        onClose={() => {
          if (isTruncating) return;
          setIsTruncateModalOpen(false);
          setTruncateCooldown(0);
        }}
        size="md"
      >
        <ModalHeader>Confirm log truncation</ModalHeader>
        <ModalBody>
          <div className="space-y-3 dark:text-white">
            <p>
              Are you sure you want to permanently delete all system log
              records? This action cannot be undone.
            </p>
          </div>
        </ModalBody>
        <ModalFooter className="justify-end">
          <Button
            color="red"
            disabled={truncateCooldown > 0 || isTruncating}
            onClick={truncateLogs}
          >
            {isTruncating
              ? "Truncating..."
              : truncateCooldown > 0
                ? `Confirm in ${truncateCooldown}s`
                : "Confirm"}
          </Button>
          <Button
            color="alternative"
            disabled={isTruncating}
            onClick={() => {
              setIsTruncateModalOpen(false);
              setTruncateCooldown(0);
            }}
          >
            Cancel
          </Button>
        </ModalFooter>
      </Modal>
    </>
  );
}
