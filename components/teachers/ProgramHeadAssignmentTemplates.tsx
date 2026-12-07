"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeadCell,
  TableRow,
  TextInput,
} from "flowbite-react";
import { HiSearch } from "react-icons/hi";
import { HiChevronRight } from "react-icons/hi2";
import { useRouter } from "next/navigation";
import TablePaginationFooter from "@/components/TablePaginationFooter";
import {
  fetchPreassignmentTemplates,
  fetchPreassignmentTemplatesCount,
  type PreassignmentTemplateRecord,
} from "@/app/actions/system";

const PAGE_SIZE = 10;

export default function ProgramHeadAssignmentTemplates() {
  const router = useRouter();
  const [templates, setTemplates] = useState<PreassignmentTemplateRecord[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setCurrentPage(1);
    }, 300);

    return () => window.clearTimeout(timeoutId);
  }, [search]);

  const loadTemplates = useCallback(async () => {
    setIsLoading(true);
    setError("");

    const [templatesResult, countResult] = await Promise.all([
      fetchPreassignmentTemplates(
        debouncedSearch || null,
        "preassignment_name",
        "ASC",
        PAGE_SIZE,
        currentPage,
      ),
      fetchPreassignmentTemplatesCount(debouncedSearch || null),
    ]);

    if (templatesResult.success) {
      setTemplates(templatesResult.data);
    } else {
      setTemplates([]);
      setError(templatesResult.error || "Failed to load assignment templates.");
    }

    if (countResult.success) setTotalCount(countResult.count);
    setIsLoading(false);
  }, [currentPage, debouncedSearch]);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  const openTemplate = (name: string) => {
    router.push(`/teacher_assignment/${encodeURIComponent(name.trim())}`);
  };

  return (
    <div className="space-y-4 p-6">
      <div>
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">
          Teacher Assignments
        </h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Choose a preassignment template to manage teachers in your department.
        </p>
      </div>

      <div className="w-full sm:w-64">
        <TextInput
          id="search-assignment-templates"
          type="text"
          placeholder="Search templates..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          icon={HiSearch}
        />
      </div>

      <div className="overflow-x-auto rounded-lg border border-gray-200 shadow-sm dark:border-gray-700">
        <Table hoverable>
          <TableHead>
            <TableRow>
              <TableHeadCell>Preassignment Template</TableHeadCell>
              <TableHeadCell>Date Added</TableHeadCell>
              <TableHeadCell />
            </TableRow>
          </TableHead>
          <TableBody className="divide-y">
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={3} className="py-8 text-center">
                  <div className="flex items-center justify-center gap-2">
                    <Spinner size="sm" />
                    <span className="text-sm text-gray-500 dark:text-gray-400">
                      Loading templates...
                    </span>
                  </div>
                </TableCell>
              </TableRow>
            ) : error ? (
              <TableRow>
                <TableCell
                  colSpan={3}
                  className="py-8 text-center text-sm text-red-500"
                >
                  {error}
                </TableCell>
              </TableRow>
            ) : templates.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={3}
                  className="py-8 text-center text-sm text-gray-500 dark:text-gray-400"
                >
                  No matching preassignment templates found.
                </TableCell>
              </TableRow>
            ) : (
              templates.map((template) => (
                <TableRow
                  key={template.preassignment_name}
                  onClick={() => openTemplate(template.preassignment_name)}
                  className="cursor-pointer bg-white dark:border-gray-700 dark:bg-gray-800"
                >
                  <TableCell className="font-medium text-gray-900 dark:text-white">
                    {template.preassignment_name}
                  </TableCell>
                  <TableCell className="font-medium text-gray-900 dark:text-white">
                    {template.date_added.toString()}
                  </TableCell>
                  <TableCell>
                    <HiChevronRight className="text-black dark:text-white" />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {!isLoading && !error && (
        <TablePaginationFooter
          currentPage={currentPage}
          pageSize={PAGE_SIZE}
          totalCount={totalCount}
          onPageChange={setCurrentPage}
        />
      )}
    </div>
  );
}
