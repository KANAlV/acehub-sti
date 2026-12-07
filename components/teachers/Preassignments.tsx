"use client";

import React, {
  useState,
  useEffect,
  useCallback,
  useRef,
  useTransition,
} from "react";
import {
  Table,
  TableHead,
  TableHeadCell,
  TableBody,
  TableRow,
  TableCell,
  Button,
  TextInput,
  Label,
  Select,
  Checkbox,
  Accordion,
  AccordionPanel,
  AccordionTitle,
  AccordionContent,
  Modal,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Spinner,
  Toast,
  ToastToggle,
  Progress,
  Tooltip,
} from "flowbite-react";
import TablePaginationFooter from "@/components/TablePaginationFooter";
import { HiSearch, HiX, HiCheck, HiExclamation, HiPlus } from "react-icons/hi";
import { FaSortUp, FaSortDown } from "react-icons/fa";
import { useMsal } from "@azure/msal-react";
import { useRouter } from "next/navigation";

// Import fetch, create actions and types from system actions
import {
  fetchPreassignmentTemplates,
  fetchPreassignmentTemplatesCount,
  createPreassignmentTemplate,
  updateTeacherPreassignmentConfig,
  fetchCurricula,
  fetchPrograms,
  CurriculumRecord,
  ProgramRecord,
  PreassignmentTemplateConfig,
  PreassignmentTemplateRecord,
} from "@/app/actions/system";
import { HiChevronRight } from "react-icons/hi2";
import { getCurriculumYearCoverageStatus } from "@/utils/curriculumYearCoverage";
import { filterCurriculaByProgram } from "@/utils/curriculumProgramFilter";

export default function PreassignmentTemplatesManagement() {
  const router = useRouter();
  const currentYear = new Date().getFullYear();
  const yearOptions = Array.from(
    { length: 21 },
    (_, i) => currentYear - 10 + i,
  );

  // --- MSAL Auth State for Actor/Logging if needed ---
  const { instance, accounts } = useMsal();
  const activeAccount = instance.getActiveAccount() || accounts[0];

  // --- Data State ---
  const [templates, setTemplates] = useState<PreassignmentTemplateRecord[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [activatingTemplate, setActivatingTemplate] = useState<string | null>(
    null,
  );
  const [isPending, startTransition] = useTransition();

  // --- Search & Pagination State ---
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");

  const [currentPage, setCurrentPage] = useState<number>(1);
  const [maxRow] = useState<number>(10);
  const [sortBy, setSortBy] = useState<string>("preassignment_name");
  const [sortDir, setSortDir] = useState<"ASC" | "DESC">("ASC");
  const [totalCount, setTotalCount] = useState<number>(0);

  // --- Modal States ---
  const [openCreateModal, setOpenCreateModal] = useState<boolean>(false);
  const [newTemplateNameInput, setNewTemplateNameInput] = useState<string>(
    String(currentYear),
  );
  const [selectedTertiaryTerm, setSelectedTertiaryTerm] =
    useState<string>("Semester 1");
  const [selectedShsTerm, setSelectedShsTerm] = useState<string>("Term 1");
  const [curriculaSearch, setCurriculaSearch] = useState<string>("");
  const [curricula, setCurricula] = useState<CurriculumRecord[]>([]);
  const [selectedCurricula, setSelectedCurricula] = useState<CurriculumRecord[]>(
    [],
  );
  const [curriculumYearSelections, setCurriculumYearSelections] = useState<
    Record<string, string[]>
  >({});
  const [programs, setPrograms] = useState<ProgramRecord[]>([]);
  const [recommendedConstraints, setRecommendedConstraints] = useState(0);
  const [selectedCurriculumFilter, setSelectedCurriculumFilter] =
    useState("ALL");
  const [isCurriculaSearching, setIsCurriculaSearching] =
    useState<boolean>(false);

  // --- Toast State & Timer Ref ---
  const [showToast, setShowToast] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string>("");
  const [toastType, setToastType] = useState<"success" | "warning" | "error">(
    "success",
  );
  const [progress, setProgress] = useState<number>(100);
  const [showToastTimer, setShowToastTimer] = useState<boolean>(true);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  const closeToast = useCallback(() => {
    setShowToast(false);
    setProgress(100);
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const triggerToast = useCallback(
    (
      msg: string,
      type: "success" | "warning" | "error" = "success",
      durationMs: number = 4000,
    ) => {
      closeToast();
      setToastMessage(msg);
      setToastType(type);
      setShowToast(true);

      if (type === "error") {
        setShowToastTimer(false);
        return;
      }

      setShowToastTimer(true);
      setProgress(100);

      const intervalMs = 50;
      const step = (intervalMs / durationMs) * 100;

      timerRef.current = setInterval(() => {
        setProgress((prev) => {
          if (prev <= step) {
            closeToast();
            return 0;
          }
          return prev - step;
        });
      }, intervalMs);
    },
    [closeToast],
  );

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  // Debounce search input
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setCurrentPage(1);
    }, 1500);
    return () => clearTimeout(handler);
  }, [searchTerm]);

  useEffect(() => {
    async function loadPrograms() {
      const response = await fetchPrograms(
        null,
        "all",
        "program_code",
        "ASC",
        0,
      );
      if (response.success && response.data) {
        setPrograms(response.data);
        setRecommendedConstraints(response.data.length);
      }
    }

    void loadPrograms();
  }, []);

  useEffect(() => {
    let isCurrentRequest = true;

    async function searchCurricula() {
      if (curriculaSearch.trim().length < 2) {
        setCurricula([]);
        setIsCurriculaSearching(false);
        return;
      }

      setIsCurriculaSearching(true);
      const response = await fetchCurricula(curriculaSearch);
      if (isCurrentRequest) {
        setCurricula(response.success ? response.data : []);
        setIsCurriculaSearching(false);
      }
    }

    void searchCurricula();
    return () => {
      isCurrentRequest = false;
    };
  }, [curriculaSearch]);

  const isShsCurriculum = (curriculum: CurriculumRecord): boolean => {
    const versionUpper = curriculum.curriculum_version.trim().toUpperCase();
    return programs.some((program) => {
      const isNonTertiary = program.year_level?.toLowerCase() !== "tertiary";
      const programCode = program.program_code?.trim().toUpperCase();
      return isNonTertiary && programCode && versionUpper.includes(programCode);
    });
  };

  const getCurriculumYearOptions = (curriculum: CurriculumRecord) =>
    isShsCurriculum(curriculum)
      ? [
          { value: "11", label: "Grade 11" },
          { value: "12", label: "Grade 12" },
        ]
      : [
          { value: "1", label: "First Year" },
          { value: "2", label: "Second Year" },
          { value: "3", label: "Third Year" },
          { value: "4", label: "Fourth Year" },
        ];

  const getSelectedCurriculumYears = (curriculum: CurriculumRecord) => {
    const availableYears = getCurriculumYearOptions(curriculum).map(
      (option) => option.value,
    );
    const selectedYears = curriculumYearSelections[curriculum.curriculum_id];
    return selectedYears === undefined
      ? availableYears
      : selectedYears.filter((year) => availableYears.includes(year));
  };

  const getCurriculaForProgram = (programCode: string) => {
    return filterCurriculaByProgram(selectedCurricula, programCode);
  };

  const availableCurriculumSearchResults = filterCurriculaByProgram(
    curricula,
    selectedCurriculumFilter,
  ).filter(
    (curriculum) =>
      !selectedCurricula.some(
        (selected) => selected.curriculum_id === curriculum.curriculum_id,
      ),
  );

  const getProgramCurriculumStatus = (program: ProgramRecord) => {
    const assignedCurricula = getCurriculaForProgram(program.program_code);
    const expectedYearLevels =
      program.year_level?.toLowerCase() === "tertiary"
        ? ["1", "2", "3", "4"]
        : ["11", "12"];
    return getCurriculumYearCoverageStatus(
      expectedYearLevels,
      assignedCurricula.map(getSelectedCurriculumYears),
    );
  };

  const programCurriculumCount = (programCode: string) =>
    getCurriculaForProgram(programCode).length;

  const handleAddCurriculum = (curriculum: CurriculumRecord) => {
    setSelectedCurricula((previous) => [...previous, curriculum]);
    setCurriculumYearSelections((previous) => ({
      ...previous,
      [curriculum.curriculum_id]:
        previous[curriculum.curriculum_id] ||
        getCurriculumYearOptions(curriculum).map((option) => option.value),
    }));
    setCurriculaSearch("");
    setCurricula([]);
  };

  const handleRemoveCurriculum = (curriculum: CurriculumRecord) => {
    setSelectedCurricula((previous) =>
      previous.filter((item) => item.curriculum_id !== curriculum.curriculum_id),
    );
    setCurriculumYearSelections((previous) => {
      const next = { ...previous };
      delete next[curriculum.curriculum_id];
      return next;
    });
    if (selectedCurriculumFilter !== "ALL") {
      setCurriculaSearch(selectedCurriculumFilter);
    }
  };

  const hasSelectedCurriculumYear = selectedCurricula.some(
    (curriculum) => getSelectedCurriculumYears(curriculum).length > 0,
  );

  // Load Table Data and Count
  const loadData = useCallback(async () => {
    setIsLoading(true);
    setTemplates([]);

    const [resData, countRes] = await Promise.all([
      fetchPreassignmentTemplates(
        debouncedSearch,
        sortBy,
        sortDir,
        maxRow,
        currentPage,
      ),
      fetchPreassignmentTemplatesCount(debouncedSearch),
    ]);

    if (resData.success && resData.data) {
      setTemplates(resData.data);
    } else {
      triggerToast(
        resData.error || "Failed to load pre-assignment templates.",
        "error",
      );
    }

    if (countRes.success) {
      setTotalCount(countRes.count);
    }

    setIsLoading(false);
  }, [debouncedSearch, sortBy, sortDir, maxRow, currentPage, triggerToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSetTemplateActive = async (
    template: PreassignmentTemplateRecord,
  ) => {
    setActivatingTemplate(template.preassignment_name);

    try {
      const response = await updateTeacherPreassignmentConfig(
        template.preassignment_name,
        { ...template.config, active: true } as PreassignmentTemplateConfig,
      );

      if (!response.success) {
        triggerToast(
          response.error || "Failed to activate pre-assignment template.",
          "error",
        );
        return;
      }

      setTemplates((currentTemplates) =>
        currentTemplates.map((currentTemplate) => ({
          ...currentTemplate,
          config: {
            ...currentTemplate.config,
            active:
              currentTemplate.preassignment_name ===
              template.preassignment_name,
          },
        })),
      );
      triggerToast(`${template.preassignment_name} is now active.`);
    } catch (error) {
      triggerToast(
        error instanceof Error
          ? error.message
          : "Failed to activate pre-assignment template.",
        "error",
      );
    } finally {
      setActivatingTemplate(null);
    }
  };

  // Sorting Handler
  const handleSorting = (column: string) => {
    if (sortBy === column) {
      setSortDir((prev) => (prev === "ASC" ? "DESC" : "ASC"));
    } else {
      setSortBy(column);
      setSortDir("ASC");
    }
  };

  // --- Create Submission Handler & Redirect ---
  const resetCreateForm = () => {
    setNewTemplateNameInput(String(currentYear));
    setSelectedTertiaryTerm("Semester 1");
    setSelectedShsTerm("Term 1");
    setCurriculaSearch("");
    setCurricula([]);
    setSelectedCurricula([]);
    setCurriculumYearSelections({});
    setSelectedCurriculumFilter("ALL");
  };

  const handleCreateSubmit = async () => {
    const selectedYear = Number(newTemplateNameInput);
    const trimmedName = `${selectedYear} - ${selectedYear + 1} - ${selectedTertiaryTerm} - ${selectedShsTerm}`;
    if (
      !newTemplateNameInput ||
      selectedCurricula.length === 0 ||
      !hasSelectedCurriculumYear
    )
      return;

    const config: PreassignmentTemplateConfig = {
      active: false,
      tertiary_term: selectedTertiaryTerm,
      shs_term: selectedShsTerm,
      curricula: selectedCurricula.map((curriculum) => ({
        curriculum_id: curriculum.curriculum_id,
        curriculum_version: curriculum.curriculum_version,
        selected_year_levels: getSelectedCurriculumYears(curriculum),
      })),
    };

    // Check for duplicate template name (case-insensitive)
    const isDuplicate = templates.some(
      (t) =>
        t.preassignment_name.trim().toLowerCase() ===
        trimmedName.toLowerCase()
    );

    if (isDuplicate) {
      triggerToast(
        "A template with this name already exists. Please choose a different name.",
        "error"
      );
      setOpenCreateModal(false);
      return;
    }

    startTransition(async () => {
      const res = await createPreassignmentTemplate(trimmedName, config);

      if (res.success) {
        setOpenCreateModal(false);
        resetCreateForm();
        // Redirect to the new template workspace
        router.push(
          `/teacher_assignment/${encodeURIComponent(trimmedName)}`,
        );
      } else {
        triggerToast(
          res.error || "Failed to create pre-assignment template.",
          "error",
        );
      }
    });
  };

  return (
    <div className="space-y-4 p-4">
      {/* Page Header & Actions Bar */}
      <div className="space-y-4">
        <div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">
            Pre-assignment Templates Management
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Manage and organize pre-assignment templates configuration records.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="w-full sm:w-64">
            <TextInput
              id="search-templates"
              type="text"
              placeholder="Search templates..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              icon={HiSearch}
            />
          </div>

          <Button
            className="w-full whitespace-nowrap sm:w-auto"
            onClick={() => setOpenCreateModal(true)}
          >
            <HiPlus className="mr-2 h-4 w-4" />
            Add Template
          </Button>
        </div>
      </div>

      {/* Table Section */}
      <div className="overflow-x-auto rounded-lg border border-gray-200 shadow-sm dark:border-gray-700">
        <Table hoverable>
          <TableHead>
            <TableRow>
              <TableHeadCell
                className="cursor-pointer text-blue-500 select-none"
                onClick={() => handleSorting("preassignment_name")}
              >
                <div className="flex items-center gap-1">
                  <span>Pre-assignment Template Name</span>
                  {sortBy === "preassignment_name" &&
                    (sortDir === "ASC" ? (
                      <FaSortUp className="h-4 w-4" />
                    ) : (
                      <FaSortDown className="h-4 w-4" />
                    ))}
                </div>
              </TableHeadCell>
              <TableHeadCell
                className="cursor-pointer text-blue-500 select-none"
                onClick={() => handleSorting("date_added")}
              >
                <div className="flex items-center gap-1">
                  <span>Date Added</span>
                  {sortBy === "date_added" &&
                    (sortDir === "ASC" ? (
                      <FaSortUp className="h-4 w-4" />
                    ) : (
                      <FaSortDown className="h-4 w-4" />
                    ))}
                </div>
              </TableHeadCell>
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
                      Fetching Pre-assignment Templates...
                    </span>
                  </div>
                </TableCell>
              </TableRow>
            ) : templates.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={3}
                  className="py-8 text-center text-sm text-gray-500 dark:text-gray-400"
                >
                  {searchTerm
                    ? `No matching pre-assignment templates found.`
                    : "No pre-assignment template entries found."}
                </TableCell>
              </TableRow>
            ) : (
              templates.map((item, index) => (
                <TableRow
                  key={`template-${index}`}
                  onClick={() =>
                    router.push(
                      `/teacher_assignment/${encodeURIComponent(item.preassignment_name.trim())}`,
                    )
                  }
                  className="cursor-pointer bg-white dark:border-gray-700 dark:bg-gray-800"
                >
                  <TableCell className="font-medium text-gray-900 dark:text-white">
                    <Tooltip content={"Click to Open Subject Assignment"}>
                      {item.preassignment_name}
                    </Tooltip>
                  </TableCell>
                  <TableCell className="font-medium text-gray-900 dark:text-white">
                    <Tooltip content={"Click to Open Subject Assignment"}>
                      {item.date_added.toString()}
                    </Tooltip>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-between gap-3">
                      <Button
                        size="xs"
                        color={item.config.active ? "alternative" : "blue"}
                        disabled={
                          item.config.active || activatingTemplate !== null
                        }
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleSetTemplateActive(item);
                        }}
                      >
                        {item.config.active
                          ? "Active"
                          : activatingTemplate === item.preassignment_name
                            ? "Setting..."
                            : "Set as active"}
                      </Button>
                      <Tooltip content={"Click to Open Subject Assignment"}>
                        <HiChevronRight
                          className={"font-extrabold text-black dark:text-white"}
                        />
                      </Tooltip>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination Footer */}
      {!isLoading && (
        <TablePaginationFooter
          currentPage={currentPage || 1}
          pageSize={maxRow}
          totalCount={totalCount}
          onPageChange={(p) => setCurrentPage(p)}
        />
      )}

      {/* --- CREATE MODAL --- */}
      {openCreateModal && (
        <Modal
          show={openCreateModal}
          onClose={() => {
            setOpenCreateModal(false);
            resetCreateForm();
          }}
          size="xl"
        >
          <ModalHeader>Create Pre-assignment Template</ModalHeader>
          <ModalBody className="max-h-[70vh] space-y-4 overflow-y-auto scrollbar-thin scrollbar-thumb-gray-400 scrollbar-track-transparent">
            <div>
              <span className="mb-1 block text-xs font-semibold text-gray-500 uppercase dark:text-gray-400">
                School Year
              </span>
              <div className="flex items-center gap-2">
                <Select
                  id="template-school-year"
                  value={newTemplateNameInput}
                  onChange={(event) =>
                    setNewTemplateNameInput(event.target.value)
                  }
                  className="w-28 text-gray-900 dark:text-white"
                >
                  {yearOptions.map((year) => (
                    <option
                      key={year}
                      value={year}
                      className="bg-white text-gray-900 dark:bg-gray-800 dark:text-white"
                    >
                      {year}
                    </option>
                  ))}
                </Select>
                <span className="text-gray-700 dark:text-white">-</span>
                <span className="text-gray-900 dark:text-white">
                  {Number(newTemplateNameInput) + 1}
                </span>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="template-tertiary-term">
                  Tertiary Term / Semester
                </Label>
                <Select
                  id="template-tertiary-term"
                  value={selectedTertiaryTerm}
                  onChange={(event) => setSelectedTertiaryTerm(event.target.value)}
                >
                  <option value="Semester 1">Semester 1</option>
                  <option value="Semester 2">Semester 2</option>
                </Select>
              </div>
              <div>
                <Label htmlFor="template-shs-term">SHS Term</Label>
                <Select
                  id="template-shs-term"
                  value={selectedShsTerm}
                  onChange={(event) => setSelectedShsTerm(event.target.value)}
                >
                  <option value="Term 1">Term 1</option>
                  <option value="Term 2">Term 2</option>
                  <option value="Term 3">Term 3</option>
                  <option value="Term 4">Term 4</option>
                </Select>
              </div>
            </div>

            <section className="rounded-xl border border-gray-200 p-4 dark:border-gray-700">
              <h3 className="mb-1 text-sm font-bold text-gray-900 dark:text-white">
                Subject Constraints (Curricula) *
              </h3>
              <div className="mb-3 text-xs text-gray-600 dark:text-gray-300">
                <span>Recommended benchmark: </span>
                <span className="font-bold text-blue-600 dark:text-blue-400">
                  {recommendedConstraints} total curricula
                </span>
                <span className="block text-[11px] text-gray-500">
                  Based on all active programs and strands.
                </span>
              </div>

              <div className="flex items-stretch">
                <div className="flex-1 rounded-l-lg border-t border-b border-l border-gray-500 p-4 dark:border-gray-300">
                  <div className="flex items-center gap-2 pb-2">
                    <span className="text-xs font-bold dark:text-white">
                      Total Added Curriculum
                    </span>
                    <span className="text-xs font-extrabold dark:text-white">
                      ({selectedCurricula.length})
                    </span>
                  </div>

                  <Label htmlFor="template-curriculum-search">
                    Curriculum Search
                  </Label>
                  <div className="relative">
                    <TextInput
                      id="template-curriculum-search"
                      value={curriculaSearch}
                      placeholder="e.g. BSIT-22-01"
                      onChange={(event) => setCurriculaSearch(event.target.value)}
                    />
                    {(curriculaSearch.length >= 2 || isCurriculaSearching) && (
                      <div className="absolute z-10 mt-1 max-h-24 w-full overflow-y-auto rounded border border-gray-200 bg-white scrollbar-thin scrollbar-thumb-gray-400 scrollbar-track-transparent dark:border-gray-700 dark:bg-gray-800">
                        {isCurriculaSearching ? (
                          <div className="flex items-center justify-center gap-2 p-3 text-xs text-gray-500">
                            <Spinner size="sm" />
                            <span>Searching curricula...</span>
                          </div>
                        ) : availableCurriculumSearchResults.length > 0 ? (
                          availableCurriculumSearchResults.map((curriculum) => (
                            <button
                              key={curriculum.curriculum_id}
                              type="button"
                              onClick={() => handleAddCurriculum(curriculum)}
                              className="block w-full cursor-pointer bg-black/5 p-2 text-left text-xs hover:bg-black/10 dark:bg-white/10 dark:text-white"
                            >
                              {curriculum.curriculum_version}
                            </button>
                          ))
                        ) : (
                          <div className="p-3 text-center text-xs text-gray-400 italic">
                            No match found
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="pt-3">
                    <div className="rounded-lg p-3">
                      <div className="pb-2 text-xs font-semibold text-gray-600 dark:text-gray-300">
                        Selected Curriculum:
                        {selectedCurriculumFilter !== "ALL" && (
                          <span className="pl-1 text-gray-400">
                            (Filtering by {selectedCurriculumFilter})
                          </span>
                        )}
                      </div>
                      <div className="h-40 overflow-y-auto overscroll-contain rounded p-2 scrollbar-thin scrollbar-thumb-gray-400 scrollbar-track-transparent">
                        {(() => {
                          const filteredCurricula = getCurriculaForProgram(
                            selectedCurriculumFilter,
                          );
                          return filteredCurricula.length > 0 ? (
                            <Accordion
                              alwaysOpen
                              className="flex flex-col gap-3 border-0 divide-y-0"
                            >
                              {filteredCurricula.map((curriculum) => {
                                const yearOptions =
                                  getCurriculumYearOptions(curriculum);
                                const selectedYears =
                                  getSelectedCurriculumYears(curriculum);

                                return (
                                  <AccordionPanel
                                    key={curriculum.curriculum_id}
                                  >
                                    <AccordionTitle
                                      className={`h-10 rounded-lg px-3 text-sm font-semibold ${
                                        isShsCurriculum(curriculum)
                                          ? "!bg-yellow-500 !text-gray-950 hover:!bg-yellow-400 dark:!bg-yellow-500 dark:!text-gray-950 dark:hover:!bg-yellow-400"
                                          : "!bg-blue-600 !text-white dark:!bg-blue-600 dark:!text-white"
                                      }`}
                                    >
                                      {curriculum.curriculum_version}
                                    </AccordionTitle>
                                    <AccordionContent>
                                      <div className="space-y-3">
                                        <div className="flex items-center justify-between">
                                          <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">
                                            {isShsCurriculum(curriculum)
                                              ? "Select grade levels"
                                              : "Select year levels"}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleRemoveCurriculum(curriculum)
                                            }
                                            className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-red-500 dark:text-gray-300 dark:hover:text-red-400"
                                            aria-label={`Remove ${curriculum.curriculum_version}`}
                                          >
                                            <HiX className="h-4 w-4" />
                                            Remove
                                          </button>
                                        </div>
                                        <div className="flex flex-col gap-2">
                                          {yearOptions.map((option) => (
                                            <label
                                              key={option.value}
                                              htmlFor={`template-curriculum-${curriculum.curriculum_id}-${option.value}`}
                                              className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-xs text-gray-700 dark:border-gray-600 dark:text-gray-200"
                                            >
                                              <Checkbox
                                                id={`template-curriculum-${curriculum.curriculum_id}-${option.value}`}
                                                checked={selectedYears.includes(
                                                  option.value,
                                                )}
                                                onChange={(event) => {
                                                  const availableYears =
                                                    yearOptions.map(
                                                      (year) => year.value,
                                                    );
                                                  setCurriculumYearSelections(
                                                    (previous) => {
                                                      const current =
                                                        previous[
                                                          curriculum.curriculum_id
                                                        ] ?? availableYears;
                                                      return {
                                                        ...previous,
                                                        [curriculum.curriculum_id]:
                                                          event.target.checked
                                                            ? [
                                                                ...new Set([
                                                                  ...current,
                                                                  option.value,
                                                                ]),
                                                              ]
                                                            : current.filter(
                                                                (year) =>
                                                                  year !==
                                                                  option.value,
                                                              ),
                                                      };
                                                    },
                                                  );
                                                }}
                                              />
                                              <span>{option.label}</span>
                                            </label>
                                          ))}
                                        </div>
                                      </div>
                                    </AccordionContent>
                                  </AccordionPanel>
                                );
                              })}
                            </Accordion>
                          ) : (
                            <div className="flex h-[80px] items-center justify-center text-xs text-gray-500 italic">
                              {selectedCurriculumFilter === "ALL"
                                ? "No curricula added yet. Please search and select at least one."
                                : `No curricula assigned to ${selectedCurriculumFilter}.`}
                            </div>
                          );
                        })()}
                      </div>
                      {selectedCurricula.length > 0 &&
                        !hasSelectedCurriculumYear && (
                          <p className="px-2 text-xs text-red-500">
                            Select at least one grade or year level to continue.
                          </p>
                        )}
                    </div>
                  </div>
                </div>

                <div className="flex w-[15%] min-w-[120px] shrink-0 flex-col gap-1.5">
                  <div className="max-h-96 flex-1 overflow-y-auto scrollbar-thin scrollbar-thumb-gray-400 scrollbar-track-transparent">
                    <button
                      type="button"
                      onClick={() => setSelectedCurriculumFilter("ALL")}
                      className={`w-full px-3 py-2 text-left text-xs font-semibold transition-colors ${
                        selectedCurriculumFilter === "ALL"
                          ? "rounded-r-lg border-t border-r border-b border-gray-500 dark:border-gray-300 dark:text-white"
                          : "rounded-r-lg border-l border-gray-500 bg-gray-200 text-gray-600 hover:bg-gray-300 dark:border-gray-300 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span>ALL</span>
                        {(() => {
                          const statuses = programs.map(
                            getProgramCurriculumStatus,
                          );
                          const allComplete =
                            statuses.length > 0 &&
                            statuses.every((status) => status === "complete");
                          const allMissing =
                            statuses.length > 0 &&
                            statuses.every((status) => status === "missing");
                          if (allComplete) {
                            return (
                              <Tooltip content="All courses have complete curricula and selected levels">
                                <HiCheck className="h-4 w-4 shrink-0 cursor-help text-green-400" />
                              </Tooltip>
                            );
                          }
                          if (allMissing) {
                            return (
                              <Tooltip content="No courses have their curriculum">
                                <HiX className="h-4 w-4 shrink-0 cursor-help text-red-400" />
                              </Tooltip>
                            );
                          }
                          return (
                            <Tooltip content="Some courses are missing curricula or need each year level selected exactly once">
                              <HiExclamation className="h-4 w-4 shrink-0 cursor-help text-yellow-400" />
                            </Tooltip>
                          );
                        })()}
                      </div>
                    </button>

                    {programs.map((program) => {
                      const curriculumCount = programCurriculumCount(
                        program.program_code,
                      );
                      const status = getProgramCurriculumStatus(program);
                      const isSelected =
                        selectedCurriculumFilter === program.program_code;
                      const isTertiary =
                        program.year_level?.toLowerCase() === "tertiary";

                      return (
                        <button
                          key={program.program_code}
                          type="button"
                          onClick={() => {
                            setSelectedCurriculumFilter(program.program_code);
                            if (curriculumCount === 0) {
                              setCurriculaSearch(program.program_code);
                            }
                          }}
                          className={`w-full px-3 py-2 text-left text-xs font-semibold transition-colors ${
                            isSelected
                              ? "rounded-r-lg border-t border-r border-b border-gray-500 dark:border-gray-300 dark:text-white"
                              : isTertiary
                                ? "rounded-r-lg border-l border-gray-500 bg-cyan-900 text-cyan-300 hover:bg-cyan-800 dark:border-gray-300 dark:bg-cyan-950 dark:text-cyan-400 dark:hover:bg-cyan-900"
                                : "rounded-r-lg border-l border-gray-500 bg-yellow-900 text-yellow-300 hover:bg-yellow-800 dark:border-gray-300 dark:bg-yellow-950 dark:text-yellow-400 dark:hover:bg-yellow-900"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="truncate">
                              {program.program_code}
                            </span>
                            {status === "missing" ? (
                              <HiX className="h-4 w-4 shrink-0 text-red-400" />
                            ) : status === "duplicate" ? (
                              <Tooltip content="Each year level should be selected only once">
                                <HiExclamation className="h-4 w-4 shrink-0 cursor-help text-yellow-400" />
                              </Tooltip>
                            ) : status === "incomplete" ? (
                              <Tooltip
                                content={`Select all ${isTertiary ? 4 : 2} ${isTertiary ? "year levels" : "grade levels"}`}
                              >
                                <HiExclamation className="h-4 w-4 shrink-0 cursor-help text-yellow-400" />
                              </Tooltip>
                            ) : (
                              <HiCheck className="h-4 w-4 shrink-0 text-green-400" />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>
          </ModalBody>
          <ModalFooter>
            <Button
              onClick={handleCreateSubmit}
              disabled={
                !newTemplateNameInput ||
                selectedCurricula.length === 0 ||
                !hasSelectedCurriculumYear ||
                isPending
              }
            >
              {isPending && <Spinner size="sm" className="mr-2" />}
              Save Template
            </Button>
            <Button
              color="alternative"
              onClick={() => {
                setOpenCreateModal(false);
                resetCreateForm();
              }}
            >
              Cancel
            </Button>
          </ModalFooter>
        </Modal>
      )}

      {/* Toast Notification */}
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
    </div>
  );
}
