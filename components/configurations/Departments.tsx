"use client";

import {
  Button,
  Badge,
  Card,
  Label,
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
import DeleteConfirmationButton from "@/components/DeleteConfirmationButton";
import DeleteConfirmationDetails from "@/components/DeleteConfirmationDetails";
import {
  ProgramHeadRecord,
  ProgramRecord,
  createProgramHead,
  deleteDepartment,
  fetchProgramHeads,
  fetchProgramHeadsCount,
  fetchPrograms,
  fetchTeachers,
  TeacherRecord,
  updateProgramHead,
} from "@/app/actions/system";
import { FaPlus } from "react-icons/fa6";
import { HiCheck, HiOutlineExclamationCircle, HiTrash } from "react-icons/hi2";
import { useEffect, useState } from "react";
import { HiExclamation, HiX } from "react-icons/hi";
import { useMsal } from "@azure/msal-react";
import { filterAlphanumericDashUnderscoreComma } from "@/utils/validation";

function parseProgramHeadCourses(value: unknown): string[] {
  let courses = value;

  if (typeof courses === "string") {
    const rawCourses = courses;
    try {
      courses = JSON.parse(courses);
    } catch {
      return rawCourses.trim() ? [rawCourses.trim()] : [];
    }
  }

  if (!Array.isArray(courses) && courses && typeof courses === "object") {
    const record = courses as Record<string, unknown>;
    if ("program_code" in record || "program" in record || "course" in record) {
      courses = [record];
    } else {
      courses = Object.values(record);
    }
  }

  if (!Array.isArray(courses)) return [];

  return Array.from(
    new Set(
      courses
        .map((course) => {
          if (typeof course === "string") return course.trim();
          if (course && typeof course === "object") {
            const record = course as Record<string, unknown>;
            const program =
              record.program_code ??
              record.program ??
              record.course ??
              record.name;
            return typeof program === "string" ? program.trim() : "";
          }
          return "";
        })
        .filter(Boolean),
    ),
  );
}

export default function DepartmentManagement() {
  const { instance, accounts } = useMsal();
  const activeAccount = instance.getActiveAccount() || accounts[0];
  const username = activeAccount?.username;
  const [isLoading, setLoading] = useState(true);

  // --- Table Constants --- //
  const [departmentList, setDepartmentList] = useState<ProgramHeadRecord[]>([]);
  const [departmentCount, setDepartmentCount] = useState(0);

  // --- Modal Constants --- //
  const [openAddModal, setOpenAddModal] = useState(false);
  const [openEditModal, setOpenEditModal] = useState(false);
  const [openDeleteModal, setOpenDeleteModal] = useState(false);

  // --- Form States --- //
  const [deptNameError, setDeptNameError] = useState("");
  const [deptHeadEmail, setDeptHeadEmail] = useState("");
  const [deptHeadEmailError, setDeptHeadEmailError] = useState("");
  const [teacherSuggestions, setTeacherSuggestions] = useState<string[]>([]);
  const [showTeacherDropdown, setShowTeacherDropdown] = useState(false);
  const [isLoadingTeachers, setIsLoadingTeachers] = useState(false);
  const [programOptions, setProgramOptions] = useState<ProgramRecord[]>([]);
  const [programSearch, setProgramSearch] = useState("");
  const [selectedPrograms, setSelectedPrograms] = useState<string[]>([]);
  const [showProgramDropdown, setShowProgramDropdown] = useState(false);

  // Add State
  const [deptName, setDeptName] = useState("");

  // Update State
  const [newDeptName, editDeptName] = useState("");
  const [initialDeptName, setInitialDeptName] = useState("");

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
  function onPageChange(page: number) {
    if (pageChanging) return;

    setPageChanging(true);
    setDepartmentList([]);

    getDepartments(null, page);

    setPageChanging(false);
    setCurrentPage(page);
  }

  /** --- Form Related Functions --- **/
  function loadEditData(item: ProgramHeadRecord) {
    setInitialDeptName(item.department);
    editDeptName(item.department);
    setDeptHeadEmail(item.email ?? "");
    setSelectedPrograms(parseProgramHeadCourses(item.courses));
    setProgramSearch("");
    setDeptNameError("");
    setDeptHeadEmailError("");
    setOpenEditModal(true);
  }

  function handleOpenAddModal() {
    setDeptName("");
    setDeptHeadEmail("");
    setSelectedPrograms([]);
    setProgramSearch("");
    setDeptNameError("");
    setDeptHeadEmailError("");
    setOpenAddModal(true);
  }

  // Input Handlers
  const handleDeptNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = filterAlphanumericDashUnderscoreComma(e.target.value).slice(
      0,
      50,
    );
    setDeptName(value);
    if (value.trim()) {
      setDeptNameError("");
    } else {
      setDeptNameError("Department Name is required.");
    }
  };

  const handleNewDeptNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = filterAlphanumericDashUnderscoreComma(e.target.value).slice(
      0,
      50,
    );
    editDeptName(value);
    if (value.trim()) {
      setDeptNameError("");
    } else {
      setDeptNameError("Department Name is required.");
    }
  };

  const handleDeptHeadEmailChange = (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const value = e.target.value;
    setDeptHeadEmail(value);
    setShowTeacherDropdown(Boolean(value.trim()));
    setDeptHeadEmailError(
      value.trim() && !value.toLowerCase().includes("@alabang.sti.edu")
        ? "Email must contain @alabang.sti.edu."
        : "",
    );
  };

  const handleCloseModals = () => {
    setDeptNameError("");
    setDeptHeadEmailError("");
    setOpenAddModal(false);
    setOpenEditModal(false);
    setOpenDeleteModal(false);

    // Reset Forms
    setDeptName("");
    setInitialDeptName("");
    setDeptHeadEmail("");
    setSelectedPrograms([]);
    setProgramSearch("");
    setShowTeacherDropdown(false);
    setShowProgramDropdown(false);
  };

  /** --- CRUD Operations --- **/

  async function getDepartments(search?: string | null, pageParam?: number) {
    setLoading(true);

    const [listResponse, countResponse] = await Promise.all([
      fetchProgramHeads(maxRows, pageParam ?? currentPage, search),
      fetchProgramHeadsCount(search),
    ]);

    // Handle List Response
    if (listResponse.success && listResponse.data) {
      setDepartmentList(listResponse.data);
    } else {
      setToastMessage(
        listResponse?.error ??
          "[fetchProgramHeads]: An unexpected error occurred",
      );
      setToastType("error");
      setShowToast(true);
      setDepartmentList([]);
    }

    // Handle Count Response
    if (countResponse.success) {
      setDepartmentCount(countResponse.count);
    } else {
      setToastMessage(
        countResponse?.error ??
          "[fetchProgramHeadsCount]: An unexpected error occurred",
      );
      setToastType("error");
      setShowToast(true);
      setDepartmentCount(0);
    }

    setLoading(false);
  }

  async function handleSubmit() {
    if (!deptName.trim()) {
      setDeptNameError("Department Name is required.");
      return;
    }

    if (
      deptHeadEmail.trim() &&
      !deptHeadEmail.toLowerCase().includes("@alabang.sti.edu")
    ) {
      setDeptHeadEmailError("Email must contain @alabang.sti.edu.");
      return;
    }

    if (selectedPrograms.length === 0) return;

    const response = await createProgramHead({
      department: deptName.trim(),
      email: deptHeadEmail.trim() || null,
      courses: selectedPrograms,
    });

    if (response.success) {
      setToastMessage("Department added successfully");
      setToastType("success");
      toastTimer();
    } else {
      setToastMessage(
        response?.error ?? "[createProgramHead]: An unexpected error occurred",
      );
      setToastType("error");
      setShowToast(true);
    }

    handleCloseModals();
    getDepartments();
  }

  async function handleUpdate() {
    if (!newDeptName.trim()) {
      setDeptNameError("Department Name is required.");
      return;
    }

    if (
      deptHeadEmail.trim() &&
      !deptHeadEmail.toLowerCase().includes("@alabang.sti.edu")
    ) {
      setDeptHeadEmailError("Email must contain @alabang.sti.edu.");
      return;
    }

    if (selectedPrograms.length === 0) return;

    const response = await updateProgramHead(initialDeptName, {
      department: newDeptName.trim(),
      email: deptHeadEmail.trim() || null,
      courses: selectedPrograms,
    });

    if (response.success) {
      setToastMessage("Department updated successfully");
      setToastType("success");
      setShowToast(true);
      toastTimer();
    } else {
      setToastMessage(
        response?.error ?? "[updateProgramHead]: An unexpected error occurred",
      );
      setToastType("error");
      setShowToast(true);
    }

    handleCloseModals();
    getDepartments();
  }

  async function handleDelete() {
    const response = await deleteDepartment(username ?? "", initialDeptName);

    if (response.success) {
      setToastMessage("Department deleted successfully");
      setToastType("success");
      toastTimer();
    } else {
      setToastMessage(
        response?.error ?? "[deleteDepartment]: An unexpected error occurred",
      );
      setToastType("error");
      setShowToast(true);
    }

    handleCloseModals();
    getDepartments();
  }

  /** --- Toast Timer --- **/
  function toastTimer() {
    setShowToastTimer(true);
    setShowToast(true);
    setProgress(0);

    const duration = 5000;
    const intervalTime = 50;
    const step = 100 / (duration / intervalTime);

    const timer = setInterval(() => {
      setProgress((prev) => {
        if (prev + step >= 100) {
          clearInterval(timer);
          closeToast();
          return 100;
        }
        return prev + step;
      });
    }, intervalTime);

    return () => clearInterval(timer);
  }

  function closeToast() {
    setShowToast(false);
    setToastType("");
    setToastMessage("");
    setShowToastTimer(false);
  }

  /** --- UseEffects --- **/
  useEffect(() => {
    getDepartments();
  }, []);

  useEffect(() => {
    let active = true;

    if (!openAddModal && !openEditModal) return;
    const search = deptHeadEmail.trim();
    if (!search) {
      setTeacherSuggestions([]);
      setIsLoadingTeachers(false);
      return;
    }

    const timer = setTimeout(async () => {
      setIsLoadingTeachers(true);
      const response = await fetchTeachers(
        search,
        "All Active & On Leave",
        "All Departments",
        "surname",
        "ASC",
        10,
        1,
      );

      if (!active) return;
      const suggestions = response.success
        ? Array.from(
            new Set(
              response.data
                .map((teacher: TeacherRecord) => teacher.email?.trim())
                .filter((email): email is string => Boolean(email)),
            ),
          )
        : [];
      setTeacherSuggestions(suggestions);
      setIsLoadingTeachers(false);
    }, 300);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [deptHeadEmail, openAddModal, openEditModal]);

  useEffect(() => {
    async function loadProgramOptions() {
      const response = await fetchPrograms(
        null,
        "all",
        "program_code",
        "ASC",
        0,
        1,
      );
      if (response.success) setProgramOptions(response.data);
    }

    void loadProgramOptions();
  }, []);

  const filteredProgramOptions = programOptions.filter((program) => {
    const search = programSearch.trim().toLowerCase();
    return (
      !selectedPrograms.includes(program.program_code) &&
      `${program.program_code} ${program.program_name}`
        .toLowerCase()
        .includes(search)
    );
  });

  function getProgramLabel(programCode: string) {
    const program = programOptions.find(
      (option) => option.program_code === programCode,
    );
    return program?.program_name
      ? `${program.program_code} — ${program.program_name}`
      : programCode;
  }

  function getProgramBadgeColor(programCode: string): "blue" | "warning" {
    const program = programOptions.find(
      (option) => option.program_code === programCode,
    );
    return program?.year_level?.toLowerCase() === "shs" ? "warning" : "blue";
  }

  function renderDepartmentFormFields(isEdit: boolean) {
    const name = isEdit ? newDeptName : deptName;
    const onNameChange = isEdit
      ? handleNewDeptNameChange
      : handleDeptNameChange;
    const nameId = isEdit ? "edit_dept_name_input" : "dept_name_input";

    return (
      <div className="flex flex-col gap-4">
        <div>
          <div className="mb-2 block">
            <Label htmlFor={nameId}>Department Name</Label>
          </div>
          <TextInput
            id={nameId}
            placeholder="e.g. College of Computer Studies"
            value={name}
            onChange={onNameChange}
            maxLength={50}
            color={deptNameError ? "failure" : "gray"}
            required
          />
          <div className="mt-1 flex justify-between text-sm">
            <div>
              {deptNameError && (
                <p className="font-medium text-red-600">{deptNameError}</p>
              )}
            </div>
            <span className="text-gray-400 dark:text-gray-500">
              {name.length}/50
            </span>
          </div>
        </div>

        <div>
          <div className="mb-2 block">
            <Label
              htmlFor={isEdit ? "edit_dept_head_email" : "dept_head_email"}
            >
              Dept. Head Email
            </Label>
          </div>
          <div className="relative">
            <TextInput
              id={isEdit ? "edit_dept_head_email" : "dept_head_email"}
              type="email"
              placeholder="Type an email or search teachers..."
              value={deptHeadEmail}
              onChange={handleDeptHeadEmailChange}
              onFocus={() =>
                setShowTeacherDropdown(Boolean(deptHeadEmail.trim()))
              }
              color={deptHeadEmailError ? "failure" : "gray"}
            />
            {showTeacherDropdown && deptHeadEmail.trim() && (
              <div className="absolute z-20 mt-1 max-h-40 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg dark:border-gray-700 dark:bg-gray-800">
                {isLoadingTeachers ? (
                  <div className="flex items-center justify-center gap-2 p-3 text-sm text-gray-500">
                    <Spinner size="sm" /> Searching teachers...
                  </div>
                ) : teacherSuggestions.length > 0 ? (
                  teacherSuggestions.map((email) => (
                    <button
                      key={email}
                      type="button"
                      className="block w-full px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700"
                      onMouseDown={(event) => {
                        event.preventDefault();
                        setDeptHeadEmail(email);
                        setDeptHeadEmailError(
                          email.toLowerCase().includes("@alabang.sti.edu")
                            ? ""
                            : "Email must contain @alabang.sti.edu.",
                        );
                        setShowTeacherDropdown(false);
                      }}
                    >
                      {email}
                    </button>
                  ))
                ) : (
                  <div className="p-2.5 text-center text-xs text-gray-500 dark:text-gray-400">
                    No matching teachers. You can still enter an email.
                  </div>
                )}
              </div>
            )}
          </div>
          {deptHeadEmailError ? (
            <p className="mt-1 text-sm font-medium text-red-600">
              {deptHeadEmailError}
            </p>
          ) : (
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              Optional. The email must contain @alabang.sti.edu.
            </p>
          )}
        </div>

        <div>
          <div className="mb-2 block">
            <Label htmlFor={isEdit ? "edit_program_search" : "program_search"}>
              Programs / Strands
            </Label>
          </div>
          <div className="relative">
            <TextInput
              id={isEdit ? "edit_program_search" : "program_search"}
              placeholder="Type to search programs or strands..."
              value={programSearch}
              onChange={(event) => {
                setProgramSearch(event.target.value);
                setShowProgramDropdown(Boolean(event.target.value.trim()));
              }}
              onFocus={() =>
                setShowProgramDropdown(Boolean(programSearch.trim()))
              }
            />
            {showProgramDropdown && programSearch.trim() && (
              <div className="absolute z-20 mt-1 max-h-40 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg dark:border-gray-700 dark:bg-gray-800">
                {filteredProgramOptions.length > 0 ? (
                  filteredProgramOptions.map((program) => (
                    <button
                      key={`${program.year_level}-${program.program_code}`}
                      type="button"
                      className="block w-full px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700"
                      onMouseDown={(event) => {
                        event.preventDefault();
                        setSelectedPrograms((previous) =>
                          previous.includes(program.program_code)
                            ? previous
                            : [...previous, program.program_code],
                        );
                        setProgramSearch("");
                        setShowProgramDropdown(false);
                      }}
                    >
                      {program.program_code} — {program.program_name}
                    </button>
                  ))
                ) : (
                  <div className="p-2.5 text-center text-xs text-gray-500 dark:text-gray-400">
                    No matching programs or strands found.
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="mt-2 flex min-h-[42px] flex-wrap gap-1.5 rounded-lg border border-gray-200 p-2 dark:border-gray-700">
            {selectedPrograms.length > 0 ? (
              selectedPrograms.map((programCode) => (
                <Badge
                  key={programCode}
                  color={getProgramBadgeColor(programCode)}
                  size="sm"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span>{getProgramLabel(programCode)}</span>
                    <HiX
                      className="h-3.5 w-3.5 shrink-0 cursor-pointer hover:text-red-500"
                      onClick={() =>
                        setSelectedPrograms((previous) =>
                          previous.filter((item) => item !== programCode),
                        )
                      }
                    />
                  </span>
                </Badge>
              ))
            ) : (
              <span className="self-center text-xs text-red-500 dark:text-red-400">
                Select at least one program or strand.
              </span>
            )}
          </div>
        </div>
      </div>
    );
  }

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

      {/* --- Header --- */}
      <div className="mb-4 justify-between md:flex">
        <div>
          <h2 className="mb-1 text-lg font-bold">Departments</h2>
          <p className="mb-4 text-gray-500 md:mb-0">
            Manage academic departments and institutional divisions.
          </p>
        </div>
        <Button className="min-w-40" onClick={handleOpenAddModal}>
          <FaPlus className="mr-2" />
          Add Department
        </Button>
      </div>

      {/* --- Data Table --- */}
      <Card className="overflow-x-auto">
        <Table hoverable>
          <TableHead>
            <TableRow>
              <TableHeadCell>Dept. Name</TableHeadCell>
              <TableHeadCell>Dept. Head</TableHeadCell>
              <TableHeadCell>Programs</TableHeadCell>
              <TableHeadCell>
                <span className="sr-only">Edit</span>
              </TableHeadCell>
            </TableRow>
          </TableHead>
          <TableBody className="divide-y">
            {departmentList.length > 0 ? (
              departmentList.map((item) => (
                <TableRow
                  key={item.department}
                  className="bg-white dark:border-gray-700 dark:bg-gray-800"
                >
                  <TableCell className="font-medium whitespace-nowrap text-gray-900 dark:text-white">
                    {item.department}
                  </TableCell>
                  <TableCell>
                    {item.email ? (
                      <span className="text-sm text-gray-700 dark:text-gray-300">
                        {item.email}
                      </span>
                    ) : (
                      <span className="text-xs text-gray-400 dark:text-gray-500">
                        No department head
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="max-w-[16rem] overflow-x-auto scrollbar-thumb-gray-400 scrollbar-track-transparent">
                      <div className="flex w-max flex-nowrap gap-1.5">
                        {parseProgramHeadCourses(item.courses).length > 0 ? (
                          parseProgramHeadCourses(item.courses).map((program) => (
                            <Badge
                              key={program}
                              color={getProgramBadgeColor(program)}
                              size="sm"
                              className="shrink-0 whitespace-nowrap"
                            >
                              {getProgramLabel(program)}
                            </Badge>
                          ))
                        ) : (
                          <span className="text-xs text-gray-400 dark:text-gray-500">
                            No programs
                          </span>
                        )}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <a
                      onClick={() => loadEditData(item)}
                      className="text-primary-600 dark:text-primary-500 cursor-pointer font-medium hover:underline"
                    >
                      Edit
                    </a>
                  </TableCell>
                </TableRow>
              ))
            ) : isLoading ? (
              <TableRow className="bg-white dark:border-gray-700 dark:bg-gray-800">
                <TableCell
                  colSpan={4}
                  className="py-6 text-center text-sm text-gray-500 italic dark:text-gray-400"
                >
                  <div className="flex items-center justify-center">
                    <Spinner />
                    <span className="ml-4">fetching data...</span>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              <TableRow className="bg-white dark:border-gray-700 dark:bg-gray-800">
                <TableCell
                  colSpan={4}
                  className="py-6 text-center text-sm text-gray-500 italic dark:text-gray-400"
                >
                  No departments found yet.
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
        totalCount={departmentCount}
        onPageChange={onPageChange}
        isLoading={isLoading}
      />

      {/* --- Modals --- */}
      {/* --- Add Modal --- */}
      <Modal show={openAddModal} onClose={handleCloseModals}>
        <ModalHeader>Add Department</ModalHeader>
        <ModalBody>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => e.preventDefault()}
          >
            {renderDepartmentFormFields(false)}
          </form>
        </ModalBody>
        <ModalFooter>
          <Button
            onClick={handleSubmit}
            disabled={
              !deptName.trim() ||
              Boolean(deptNameError) ||
              Boolean(deptHeadEmailError) ||
              selectedPrograms.length === 0
            }
          >
            Save
          </Button>
          <Button color="alternative" onClick={handleCloseModals}>
            Cancel
          </Button>
        </ModalFooter>
      </Modal>

      {/* --- Edit Modal --- */}
      <Modal show={openEditModal} onClose={handleCloseModals}>
        <ModalHeader>Edit Department</ModalHeader>
        <ModalBody>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => e.preventDefault()}
          >
            {renderDepartmentFormFields(true)}
          </form>
        </ModalBody>
        <ModalFooter className="flex w-full justify-between">
          <div className="flex">
            <Button
              onClick={handleUpdate}
              disabled={
                Boolean(deptNameError) ||
                Boolean(deptHeadEmailError) ||
                !newDeptName.trim() ||
                selectedPrograms.length === 0
              }
            >
              Save
            </Button>
            <Button
              color="alternative"
              className="ml-4"
              onClick={handleCloseModals}
            >
              Cancel
            </Button>
          </div>
          <Button color="red" onClick={() => setOpenDeleteModal(true)}>
            <HiTrash />
          </Button>
        </ModalFooter>
      </Modal>

      {/* --- Delete Modal --- */}
      <Modal
        show={openDeleteModal}
        size="md"
        onClose={() => setOpenDeleteModal(false)}
        popup
      >
        <ModalHeader />
        <ModalBody className="max-h-[70vh] overflow-y-auto">
          <div className="text-center">
            <HiOutlineExclamationCircle className="mx-auto mb-4 h-14 w-14 text-gray-400 dark:text-gray-200" />
            <h3 className="mx-auto mb-5 max-w-prose text-sm leading-6 font-normal [overflow-wrap:anywhere] break-words text-gray-700 sm:text-base dark:text-gray-300">
              Permanently delete this department?
            </h3>
            <DeleteConfirmationDetails
              items={[{ label: "Department", value: initialDeptName }]}
            />
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-center">
              <DeleteConfirmationButton
                isOpen={openDeleteModal}
                onConfirm={handleDelete}
                className="w-full sm:w-auto"
              >
                <p>Yes, I am sure</p>
              </DeleteConfirmationButton>
              <Button
                className="w-full sm:w-auto"
                color="alternative"
                onClick={() => setOpenDeleteModal(false)}
              >
                No, cancel
              </Button>
            </div>
          </div>
        </ModalBody>
      </Modal>
    </>
  );
}
