"use client";

import React, {
  useState,
  useEffect,
  useCallback,
  useTransition,
  useRef,
  useMemo,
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
  Select,
  Label,
  HelperText,
  Modal,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Spinner,
  Card,
  Toast,
  ToastToggle,
  Progress,
  ToggleSwitch,
  FileInput,
} from "flowbite-react";
import TablePaginationFooter from "@/components/TablePaginationFooter";
import DeleteConfirmationButton from "@/components/DeleteConfirmationButton";
import DeleteConfirmationDetails from "@/components/DeleteConfirmationDetails";
import ImportResultsPanel from "@/components/ImportResultsPanel";
import {
  HiSearch,
  HiX,
  HiCheck,
  HiExclamation,
  HiOutlineTrash,
} from "react-icons/hi";
import {
  FaPlus,
  FaSortUp,
  FaSortDown,
  FaFileExcel,
  FaFileImport,
  FaFileExport,
  FaDownload,
} from "react-icons/fa";
import { useMsal } from "@azure/msal-react";
import ExcelJS from "exceljs";

import {
  fetchSubjects,
  fetchSubjectsCount,
  createSubject,
  createSubjectsBatch,
  updateSubject,
  deleteSubject,
  fetchPrograms,
  fetchCurricula,
  fetchRoomTypeList,
  fetchDepartments,
  createDepartment,
  fetchSubjectsDistinct,
  fetchSubjectAQClustersByCourse,
  CurriculumRecord,
  SubjectRecord,
  SubjectInput,
  SubjectImportBatchItem,
  SubjectAQClusterRecord,
} from "@/app/actions/system";

import {
  filterCurricula,
  filterCourseCode,
  filterSubjectCourseName,
  validateYearSemester,
  formatYearSemester,
  parseYearSemester,
  getSubjectUnitLimit,
  validateSubjectUnitTotal,
} from "@/utils/validation";

export interface ProgramRecord {
  program_code: string;
  program_name: string;
  year_level: string;
}

export interface RoomType {
  room_type_id: string;
  value: string;
}

interface DataValidationRule {
  type: string;
  operator?: string;
  allowBlank: boolean;
  formulae: (string | number)[];
  showErrorMessage?: boolean;
  errorTitle?: string;
  error?: string;
}

interface WorksheetWithValidation extends ExcelJS.Worksheet {
  dataValidations: {
    add: (range: string, validation: DataValidationRule) => void;
  };
}

const addSubjectUnitLimitValidation = (worksheet: WorksheetWithValidation) => {
  const yearTermCell = "$B2";
  const lectureUnitsCell = "$G2";
  const labUnitsCell = "$H2";
  const maximumUnits = `IF(OR(LEFT(${yearTermCell},2)="11",LEFT(${yearTermCell},2)="12"),18,5)`;

  worksheet.dataValidations.add("G2:H1000", {
    type: "custom",
    allowBlank: true,
    formulae: [
      `OR(AND(${yearTermCell}="",COUNTA(${lectureUnitsCell}:${labUnitsCell})=0),AND(OR(${lectureUnitsCell}="",ISNUMBER(${lectureUnitsCell})),OR(${labUnitsCell}="",ISNUMBER(${labUnitsCell})),${lectureUnitsCell}>=0,${labUnitsCell}>=0,SUM(${lectureUnitsCell},${labUnitsCell})<=${maximumUnits}))`,
    ],
    showErrorMessage: true,
    errorTitle: "Invalid Course Units",
    error: "Combined lecture and laboratory units must not exceed 5 for tertiary or 18 for SHS.",
  });
};

const REQUIRED_HEADERS = [
  "Curriculum",
  "Year/Semester",
  "Program",
  "Department",
  "Course Code",
  "Course Name",
  "Lecture",
  "Laboratory",
  "Laboratory Type",
];

export default function SubjectsManagement() {
  const { instance, accounts } = useMsal();
  const activeAccount = useMemo(
    () => instance.getActiveAccount() || accounts[0],
    [instance, accounts]
  );
  const actor = activeAccount?.username || "system";

  const [subjects, setSubjects] = useState<SubjectRecord[]>([]);
  const [subjectsCount, setSubjectsCount] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isPending, startTransition] = useTransition();

  const [curriculaList, setCurriculaList] = useState<CurriculumRecord[]>([]);
  const [isLoadingCurricula, setIsLoadingCurricula] = useState<boolean>(false);
  const [curriculaSearch, setCurriculaSearch] = useState<string>("");
  const [isCurriculaSearching, setIsCurriculaSearching] = useState<boolean>(false);
  const [programsList, setProgramsList] = useState<ProgramRecord[]>([]);
  const [selectedCourse, setSelectedCourse] = useState<string>("");
  const [courseSuffix, setCourseSuffix] = useState<string>("");
  const [isLoadingPrograms, setIsLoadingPrograms] = useState<boolean>(false);
  const [roomTypeList, setRoomTypeList] = useState<RoomType[]>([]);
  const [isLoadingRoomTypes, setIsLoadingRoomTypes] = useState<boolean>(false);
  const laboratoryRoomTypeList = useMemo(
    () => roomTypeList.filter((type) => !type.value.toLowerCase().includes("lecture")),
    [roomTypeList],
  );
  const [allDepartments, setAllDepartments] = useState<string[]>([]);
  const [isLoadingDepartments, setIsLoadingDepartments] = useState<boolean>(true);

  // Hoisted roomTypeMap to prevent TS2448 block-scoped variable usage error
  const roomTypeMap = useMemo(() => {
    const map = new Map<string, string>();
    roomTypeList.forEach((rt) => map.set(rt.room_type_id, rt.value));
    return map;
  }, [roomTypeList]);

  const [searchTerm, setSearchTerm] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");

  const [selectedProgramFilter, setSelectedProgramFilter] =
    useState<string>("ALL");
  const [allProgramsFilterList, setAllProgramsFilterList] = useState<
    ProgramRecord[]
  >([]);

  const [currentPage, setCurrentPage] = useState<number>(1);
  const [maxRow] = useState<number>(10);
  const [sortBy, setSortBy] = useState<string>("curriculum");
  const [sortDir, setSortDir] = useState<"ASC" | "DESC">("ASC");

  // Modal States
  const [openAddModal, setOpenAddModal] = useState<boolean>(false);
  const [openEditModal, setOpenEditModal] = useState<boolean>(false);
  const [openDeleteModal, setOpenDeleteModal] = useState<boolean>(false);
  const [openAddConfirmation, setOpenAddConfirmation] = useState(false);
  const [openExcelModal, setOpenExcelModal] = useState<boolean>(false);

  // Excel Operations State
  const [activeExcelTab, setActiveExcelTab] = useState<"import" | "export" | "template">("import");
  const [importFile, setImportFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [importLogs, setImportLogs] = useState<string[]>([]);
  const [formatError, setFormatError] = useState<string>("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isAddingExisting, setIsAddingExisting] = useState<boolean>(false);
  const [existingSubjectSearch, setExistingSubjectSearch] = useState<string>("");
  const [existingSubjectSearchResults, setExistingSubjectSearchResults] = useState<SubjectRecord[]>([]);
  const [isSearchingExisting, setIsSearchingExisting] = useState<boolean>(false);
  const [selectedExistingSubject, setSelectedExistingSubject] = useState<SubjectRecord | null>(null);
  const [subjectAQClusters, setSubjectAQClusters] = useState<SubjectAQClusterRecord[]>([]);
  const [isAQLoading, setIsAQLoading] = useState<boolean>(false);

  const [selectedSubject, setSelectedSubject] = useState<SubjectRecord | null>(
    null,
  );

  const initialFormState: SubjectInput = useMemo(() => ({
    curriculum: "",
    program_code: "",
    department: "",
    course_code: "",
    course_name: "",
    lecture_units: 3,
    lab_units: 0,
    lab_type: null,
    year_term: null,
  }), []);

  const [formData, setFormData] = useState<SubjectInput>(initialFormState);
  const [selectedYear, setSelectedYear] = useState<string>("");
  const [selectedSemester, setSelectedSemester] = useState<string>("");
  const selectedYearTerm = selectedYear && selectedSemester
    ? `${selectedYear} - ${selectedSemester}`
    : "";
  const selectedCurriculumLabel = curriculaList.find(
    (curriculum) =>
      curriculum.curriculum_id === formData.curriculum ||
      curriculum.curriculum_version === formData.curriculum,
  )?.curriculum_version ?? formData.curriculum ?? "";

  const [isNewCurriculum, setIsNewCurriculum] = useState<boolean>(false);
  const [curriculumError, setCurriculumError] = useState<string>("");
  const [programError, setProgramError] = useState<string>("");
  const [courseCodeError, setCourseCodeError] = useState<string>("");
  const [courseNameError, setCourseNameError] = useState<string>("");
  const [lecUnitsError, setLecUnitsError] = useState<string>("");
  const [labUnitsError, setLabUnitsError] = useState<string>("");
  const [labTypeError, setLabTypeError] = useState<string>("");
  const [departmentError, setDepartmentError] = useState<string>("");
  const [yearLevelError, setYearLevelError] = useState<string>("");
  const [termError, setTermError] = useState<string>("");

  const [showToast, setShowToast] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string>("");
  const [toastType, setToastType] = useState<"success" | "warning" | "error">(
    "success",
  );
  const [progress, setProgress] = useState<number>(0);
  const [showToastTimer, setShowToastTimer] = useState<boolean>(false);

  const toastTimerRef = useRef<NodeJS.Timeout | null>(null);

  const clearToastTimer = useCallback(() => {
    if (toastTimerRef.current) {
      clearInterval(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  const closeToast = useCallback(() => {
    clearToastTimer();
    setShowToast(false);
    setShowToastTimer(false);
  }, [clearToastTimer]);

  const triggerToast = useCallback((
    msg: string,
    type: "success" | "warning" | "error" = "success",
  ) => {
    clearToastTimer();

    setToastMessage(msg);
    setToastType(type);
    setShowToast(true);
    setShowToastTimer(true);
    setProgress(0);

    const duration = 5000;
    const intervalTime = 50;
    const step = 100 / (duration / intervalTime);

    toastTimerRef.current = setInterval(() => {
      setProgress((prev) => {
        if (prev + step >= 100) {
          clearToastTimer();
          setShowToast(false);
          setShowToastTimer(false);
          return 100;
        }
        return prev + step;
      });
    }, intervalTime);
  }, [clearToastTimer]);

  useEffect(() => {
    return () => {
      clearToastTimer();
    };
  }, [clearToastTimer]);

  const downloadWorkbook = (buffer: ArrayBuffer, filename: string) => {
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    window.URL.revokeObjectURL(url);
  };

  useEffect(() => {
    const loadInitialData = async () => {
      setIsLoadingCurricula(true);
      setIsLoadingRoomTypes(true);

      try {
        const [curriculaRes, roomTypesRes, shsProgRes, tertiaryProgRes] =
          await Promise.all([
            fetchCurricula(null, "curriculum_version", "DESC", 100, 1),
            fetchRoomTypeList(null, "ASC", 100, 1),
            fetchPrograms(null, "shs", "program_code", "ASC", 0, 1),
            fetchPrograms(null, "tertiary", "program_code", "ASC", 0, 1),
          ]);

        if (curriculaRes?.success && Array.isArray(curriculaRes.data)) {
          setCurriculaList(curriculaRes.data);
        } else if (Array.isArray(curriculaRes)) {
          setCurriculaList(curriculaRes);
        } else {
          setCurriculaList([]);
        }

        if (roomTypesRes?.success && Array.isArray(roomTypesRes.data)) {
          setRoomTypeList(roomTypesRes.data as RoomType[]);
        } else if (Array.isArray(roomTypesRes)) {
          setRoomTypeList(roomTypesRes as RoomType[]);
        } else {
          setRoomTypeList([]);
        }

        const combinedPrograms: ProgramRecord[] = [
          ...(shsProgRes?.success && Array.isArray(shsProgRes.data)
            ? shsProgRes.data
            : []),
          ...(tertiaryProgRes?.success && Array.isArray(tertiaryProgRes.data)
            ? tertiaryProgRes.data
            : []),
        ];
        setAllProgramsFilterList(combinedPrograms);
      } catch (err) {
        console.error("Failed to load initial dropdown data:", err);
        setCurriculaList([]);
        setRoomTypeList([]);
      } finally {
        setIsLoadingCurricula(false);
        setIsLoadingRoomTypes(false);
      }
    };

    loadInitialData();
  }, []);

  useEffect(() => {
    const loadAllDepartments = async () => {
      try {
        const response = await fetchDepartments("", "dept_name", "ASC", 0, 1);
        if (response?.success && Array.isArray(response.data)) {
          setAllDepartments(response.data.map((department) => department.dept_name));
        }
      } catch (err) {
        console.error("Failed to load departments:", err);
        setAllDepartments([]);
      } finally {
        setIsLoadingDepartments(false);
      }
    };

    void loadAllDepartments();
  }, []);

  const yearOptions = useMemo(() => ["11", "12", "1", "2", "3", "4"], []);

  // Determine education level from selected year
  const currentEduLevel = useMemo(() => {
    if (!selectedYear) return "none" as const;
    return ["11", "12"].includes(selectedYear) ? "shs" as const : "tertiary" as const;
  }, [selectedYear]);

  const subjectUnitLimit = getSubjectUnitLimit(selectedYear || selectedYearTerm);
  const unitInputMax = subjectUnitLimit?.maxUnits;
  const lectureUnitInputMax = unitInputMax === undefined
    ? undefined
    : Math.max(0, unitInputMax - (formData.lab_units ?? 0));
  const labUnitInputMax = unitInputMax === undefined
    ? undefined
    : Math.max(0, unitInputMax - (formData.lecture_units ?? 0));
  const unitTotalError = validateSubjectUnitTotal(
    formData.lecture_units,
    formData.lab_units,
    selectedYear || selectedYearTerm,
  );

  const semesterOptions = useMemo(() => {
    if (currentEduLevel === "shs") return ["All Year", "1", "2", "3", "4"];
    if (currentEduLevel === "tertiary") return ["All Year", "1", "2"];
    return [];
  }, [currentEduLevel]);

  const setYearAndSemester = useCallback((value: string) => {
    const [year = "", semester = ""] = parseYearSemester(value).split(/\s*-\s*/);
    setSelectedYear(year);
    setSelectedSemester(semester);
  }, []);

  useEffect(() => {
    if (currentEduLevel === "none") {
      setProgramsList([]);
      return;
    }

    const loadPrograms = async () => {
      setIsLoadingPrograms(true);
      const levelFilter = currentEduLevel === "shs" ? "shs" : "tertiary";
      const res = await fetchPrograms(
        null,
        levelFilter,
        "program_code",
        "ASC",
        0,
        1,
      );

      if (res.success && res.data) {
        setProgramsList(res.data);
      } else {
        setProgramsList([]);
      }
      setIsLoadingPrograms(false);
    };

    loadPrograms();
  }, [currentEduLevel]);

  useEffect(() => {
    if (!selectedYearTerm) {
      setFormData((prev) => ({ ...prev, year_term: null }));
      return;
    }

    const combined = formatYearSemester(selectedYearTerm);
    setFormData((prev) => ({ ...prev, year_term: combined }));
  }, [selectedYearTerm]);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setCurrentPage(1);
    }, 1500);
    return () => clearTimeout(handler);
  }, [searchTerm]);

  useEffect(() => {
    const handler = setTimeout(async () => {
      if (!isAddingExisting || !existingSubjectSearch || existingSubjectSearch.trim().length < 2) {
        setExistingSubjectSearchResults([]);
        return;
      }

      setIsSearchingExisting(true);
      try {
        const res = await fetchSubjectsDistinct(existingSubjectSearch, null, null);
        if (res.success && res.data) {
          setExistingSubjectSearchResults(res.data);
        } else {
          setExistingSubjectSearchResults([]);
        }
      } catch (err) {
        console.error("Failed to search existing subjects:", err);
        setExistingSubjectSearchResults([]);
      } finally {
        setIsSearchingExisting(false);
      }
    }, 1500);

    return () => clearTimeout(handler);
  }, [existingSubjectSearch, isAddingExisting]);

  const handleSelectExistingSubject = useCallback(async (subj: SubjectRecord) => {
    setSelectedExistingSubject(subj);
    setExistingSubjectSearch("");
    setExistingSubjectSearchResults([]);

    const existingYearTerm = subj.year_term || "";
    setYearAndSemester(existingYearTerm);

    const labUnits = subj.lab_units ?? 0;
    setFormData((prev) => ({
      ...prev,
      program_code: subj.program_code ?? "",
      department: subj.department ?? "",
      course_code: subj.course_code || "",
      course_name: subj.course_name || "",
      lecture_units: subj.lecture_units ?? 3,
      lab_units: labUnits,
      lab_type: labUnits > 0 ? (subj.lab_type ?? null) : null,
      year_term: subj.year_term ?? null,
    }));
    setDepartmentError(subj.department?.trim() ? "" : "Department is required.");

    setIsAQLoading(true);
    try {
      const res = await fetchSubjectAQClustersByCourse(subj.course_code, subj.program_code);
      if (res.success && res.data) {
        setSubjectAQClusters(res.data);
      } else {
        setSubjectAQClusters([]);
      }
    } catch (err) {
      console.error("Failed to fetch subject AQ clusters:", err);
      setSubjectAQClusters([]);
    } finally {
      setIsAQLoading(false);
    }
  }, [setYearAndSemester]);

  const loadData = useCallback(() => {
    setIsLoading(true);
    setSubjects([]);

    startTransition(async () => {
      const programCodeParam =
        selectedProgramFilter === "ALL" ? null : selectedProgramFilter;
      const curriculumFetchFilter = "ALL";

      const [resData, resCount] = await Promise.all([
        fetchSubjects(
          debouncedSearch,
          programCodeParam,
          curriculumFetchFilter,
          sortBy,
          sortDir,
          maxRow,
          currentPage,
        ),
        fetchSubjectsCount(debouncedSearch, programCodeParam, curriculumFetchFilter),
      ]);

      if (resData.success && resData.data) {
        setSubjects(resData.data);
      }
      if (resCount.success) {
        setSubjectsCount(resCount.count);
      }
      setIsLoading(false);
    });
  }, [
    debouncedSearch,
    selectedProgramFilter,
    sortBy,
    sortDir,
    maxRow,
    currentPage,
  ]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSorting = useCallback((column: string) => {
    setSortBy((prevSort) => {
      if (prevSort === column) {
        setSortDir((prevDir) => (prevDir === "ASC" ? "DESC" : "ASC"));
      }
      return column;
    });
  }, []);

  const handleCustomCurriculumChange = useCallback((
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const rawVal = e.target.value;
    const filtered = filterCurricula(rawVal);
    const truncated = filtered.slice(0, 12);

    setFormData((prev) => ({
      ...prev,
      curriculum: truncated,
    }));

    if (!truncated.trim()) {
      setCurriculumError("Curriculum version is required.");
    } else {
      setCurriculumError("");
    }
  }, []);

  const buildCurriculumVersion = useCallback((course: string, suffix: string): string => {
    const combined = (course || "") + (suffix || "");
    const filtered = filterCurricula(combined);
    return filtered.slice(0, 20);
  }, []);

  const handleCourseChange = useCallback((courseCode: string) => {
    setSelectedCourse(courseCode);
    const combined = buildCurriculumVersion(courseCode, courseSuffix);
    setFormData((prev) => ({ ...prev, curriculum: combined }));
    setCurriculumError(!combined.trim() ? "Curriculum version is required." : "");
  }, [courseSuffix, buildCurriculumVersion]);

  const handleSuffixChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const rawVal = e.target.value;
    const filtered = filterCurricula(rawVal);
    const truncated = filtered.slice(0, 20);
    setCourseSuffix(truncated);
    const combined = buildCurriculumVersion(selectedCourse, truncated);
    setFormData((prev) => ({ ...prev, curriculum: combined }));
    setCurriculumError(!combined.trim() ? "Curriculum version is required." : "");
  }, [selectedCourse, buildCurriculumVersion]);

  const handleInputChange = useCallback((
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
  ) => {
    const { id, value, type } = e.target;

    if (id === "curriculum") {
      setCurriculumError(
        value.trim() === "" ? "Curriculum version is required." : "",
      );
      setFormData((prev) => ({ ...prev, curriculum: value }));
      return;
    }

    if (id === "program_code") {
      setProgramError(value.trim() === "" ? "Program is required." : "");
      setFormData((prev) => ({ ...prev, program_code: value }));
      return;
    }

    if (id === "department" || id === "department_edit") {
      setDepartmentError(value.trim() === "" ? "Department is required." : "");
      setFormData((prev) => ({ ...prev, department: value }));
      return;
    }

    if (id === "course_code") {
      const filtered = filterCourseCode(value);
      setCourseCodeError(filtered.trim() === "" ? "Course code is required." : "");
      setFormData((prev) => ({ ...prev, course_code: filtered }));
      return;
    }

    if (id === "course_name") {
      const filtered = filterSubjectCourseName(value);
      setCourseNameError(filtered.trim() === "" ? "Course name is required." : "");
      setFormData((prev) => ({ ...prev, course_name: filtered }));
      return;
    }

    if (id === "lab_type") {
      setFormData((prev) => ({ ...prev, lab_type: value || null }));
      return;
    }

    if (type === "number") {
      let numVal = parseFloat(value) || 0;

      if (numVal < 0) numVal = 0;
      const fieldMax = id === "lecture_units" ? lectureUnitInputMax : labUnitInputMax;
      if (fieldMax !== undefined && numVal > fieldMax) numVal = fieldMax;

      if (id === "lecture_units") setLecUnitsError("");
      if (id === "lab_units") {
        setLabUnitsError("");
        if (numVal === 0) {
          setFormData((prev) => ({ ...prev, lab_type: null, lab_units: 0 }));
          return;
        }
      }

      setFormData((prev) => ({
        ...prev,
        [id]: numVal,
        ...(id === "lab_units" && numVal === 0 ? { lab_type: null } : {}),
      }));
      return;
    }

    setFormData((prev) => ({
      ...prev,
      [id]: value || null,
    }));
  }, [lectureUnitInputMax, labUnitInputMax]);

  const handleCloseModals = useCallback(() => {
    setOpenAddModal(false);
    setOpenAddConfirmation(false);
    setOpenEditModal(false);
    setOpenDeleteModal(false);
    setOpenExcelModal(false);
    setSelectedSubject(null);
    setFormData(initialFormState);
    setCurriculaSearch("");
    setSelectedYear("");
    setSelectedSemester("");
    setIsNewCurriculum(false);
    setIsAddingExisting(false);
    setExistingSubjectSearch("");
    setExistingSubjectSearchResults([]);
    setSelectedExistingSubject(null);
    setSubjectAQClusters([]);
    setCurriculumError("");
    setProgramError("");
    setCourseCodeError("");
    setCourseNameError("");
    setSelectedCourse("");
    setCourseSuffix("");
    setLecUnitsError("");
    setLabUnitsError("");
    setDepartmentError("");
    setYearLevelError("");
    setTermError("");
    setImportFile(null);
    setImportLogs([]);
    setFormatError("");
    setIsImporting(false);
  }, [initialFormState]);

  const handleOpenEdit = useCallback((subject: SubjectRecord) => {
    setSelectedSubject(subject);

    const existingYearTerm = subject.year_term || "";
    setYearAndSemester(existingYearTerm);

    const currVal = subject.curriculum ?? "";
    const existingCurriculum = curriculaList.find(
      (c) => c.curriculum_id === currVal || c.curriculum_version === currVal,
    );
    setCurriculaSearch(existingCurriculum?.curriculum_version ?? currVal);
    setIsNewCurriculum(currVal ? !existingCurriculum : false);

    const unitMax = getSubjectUnitLimit(existingYearTerm)?.maxUnits ?? 8;
    const labUnits = Math.min(Math.max(subject.lab_units ?? 0, 0), unitMax);
    setFormData({
      curriculum: currVal,
      program_code: subject.program_code ?? "",
      department: subject.department ?? "",
      course_code: subject.course_code || "",
      course_name: subject.course_name || "",
      lecture_units: Math.min(Math.max(subject.lecture_units ?? 0, 0), unitMax),
      lab_units: labUnits,
      lab_type: labUnits > 0 ? (subject.lab_type ?? null) : null,
      year_term: subject.year_term ?? null,
    });
    setDepartmentError(subject.department?.trim() ? "" : "Department is required.");
    setOpenEditModal(true);
  }, [curriculaList, setYearAndSemester]);

  const handleCreateSubject = useCallback(async () => {
    if (
      !formData.curriculum?.trim() ||
      !formData.program_code?.trim() ||
      !formData.department?.trim() ||
      !formData.course_code?.trim() ||
      !formData.course_name?.trim() ||
      !selectedYearTerm.trim()
    ) {
      return;
    }

    const unitValidationError = validateSubjectUnitTotal(
      formData.lecture_units,
      formData.lab_units,
      selectedYearTerm,
    );
    if (unitValidationError) {
      triggerToast(unitValidationError, "error");
      return;
    }

    // Validate Lab Type is required when Lab Units > 0
    if ((formData.lab_units ?? 0) > 0 && !formData.lab_type) {
      setLabTypeError("Laboratory Type is required when Lab Units > 0.");
      return;
    }

    const payload = {
      ...formData,
      lab_type: (formData.lab_units ?? 0) === 0 ? null : formData.lab_type,
    };

    const res = await createSubject(actor, payload);
    if (res.success) {
      triggerToast("Subject created successfully!", "success");
      handleCloseModals();
      loadData();
    } else {
      triggerToast(res.error || "Failed to create subject.", "error");
    }
  }, [formData, selectedYearTerm, actor, triggerToast, handleCloseModals, loadData]);

  const handleUpdateSubject = useCallback(async () => {
    if (!selectedSubject) return;

    if (
      !formData.curriculum?.trim() ||
      !formData.program_code?.trim() ||
      !formData.department?.trim() ||
      !formData.course_code?.trim() ||
      !formData.course_name?.trim() ||
      !selectedYearTerm.trim()
    ) {
      return;
    }

    const unitValidationError = validateSubjectUnitTotal(
      formData.lecture_units,
      formData.lab_units,
      selectedYearTerm,
    );
    if (unitValidationError) {
      triggerToast(unitValidationError, "error");
      return;
    }

    // Validate Lab Type is required when Lab Units > 0
    if ((formData.lab_units ?? 0) > 0 && !formData.lab_type) {
      setLabTypeError("Laboratory Type is required when Lab Units > 0.");
      return;
    }

    const payload = {
      ...formData,
      lab_type: (formData.lab_units ?? 0) === 0 ? null : formData.lab_type,
    };

    const res = await updateSubject(
      actor,
      selectedSubject.subject_id,
      payload,
    );
    if (res.success) {
      triggerToast("Subject updated successfully!", "success");
      handleCloseModals();
      loadData();
    } else {
      triggerToast(res.error || "Failed to update subject.", "error");
    }
  }, [selectedSubject, formData, selectedYearTerm, actor, triggerToast, handleCloseModals, loadData]);

  const handleDeleteSubject = useCallback(async () => {
    if (!selectedSubject) return;
    const res = await deleteSubject(actor, selectedSubject.subject_id);
    if (res.success) {
      triggerToast("Subject deleted successfully!", "success");
      handleCloseModals();
      loadData();
    } else {
      triggerToast(res.error || "Failed to delete subject.", "error");
    }
  }, [selectedSubject, actor, triggerToast, handleCloseModals, loadData]);

  // --- EXCEL OPERATIONS WITH DYNAMIC VALIDATION & LAB UNITS CONSTRAINT --- //
  const handleDownloadTemplate = useCallback(async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Template") as unknown as WorksheetWithValidation;

    worksheet.columns = [
      { header: "Curriculum", key: "curriculum", width: 18 },
      { header: "Year/Semester", key: "year_semester", width: 22 },
      { header: "Program", key: "program", width: 15 },
      { header: "Department", key: "department", width: 25 },
      { header: "Course Code", key: "course_code", width: 15 },
      { header: "Course Name", key: "course_name", width: 30 },
      { header: "Lecture", key: "lecture", width: 12 },
      { header: "Laboratory", key: "laboratory", width: 12 },
      { header: "Laboratory Type", key: "laboratory_type", width: 25 },
    ];

    worksheet.addRow({
      curriculum: "BSIT-22-01",
      year_semester: "1 - 1",
      program: "BSIT",
      department: allDepartments[0] || "",
      course_code: "CC101",
      course_name: "Introduction to Computing",
      lecture: 3,
      laboratory: 0,
      laboratory_type: "",
    });

    worksheet.addRow({
      curriculum: "BSIT-22-01",
      year_semester: "11 - 1",
      program: "ICT",
      department: allDepartments[0] || "",
      course_code: "PR1",
      course_name: "Practical Research 1",
      lecture: 2,
      laboratory: 1,
      laboratory_type: laboratoryRoomTypeList[0]?.value || "Computer Laboratory",
    });

    const typeValues = laboratoryRoomTypeList.map((rt) => rt.value.replace(/"/g, '""')).join(",");
    worksheet.dataValidations.add("I2:I1000", {
      type: "list",
      allowBlank: true,
      formulae: [typeValues ? `"${typeValues}"` : '""'],
      showErrorMessage: true,
      errorTitle: "Invalid Laboratory Type",
      error: "Please select a valid laboratory type from the dropdown list.",
    });

    const departmentValues = allDepartments.map((department) => department.replace(/"/g, '""')).join(",");
    if (departmentValues) {
      worksheet.dataValidations.add("D2:D1000", {
        type: "list",
        allowBlank: false,
        formulae: [`"${departmentValues}"`],
        showErrorMessage: true,
        errorTitle: "Invalid Department",
        error: "Please select a valid department from the dropdown list.",
      });
    }

    const yearSemesterList = [
      ...["11", "12"].flatMap((year) =>
        ["All Year", "1", "2", "3", "4"].map((semester) => `${year} - ${semester}`),
      ),
      ...["1", "2", "3", "4"].flatMap((year) =>
        ["All Year", "1", "2"].map((semester) => `${year} - ${semester}`),
      ),
    ].join(",");
    worksheet.dataValidations.add("B2:B1000", {
      type: "list",
      allowBlank: true,
      formulae: [`"${yearSemesterList}"`],
      showErrorMessage: true,
      errorTitle: "Invalid Year/Semester",
      error: "SHS: years 11-12 with All Year or terms 1-4. Tertiary: years 1-4 with All Year or semesters 1-2.",
    });

    // Format Year/Semester column as text to prevent Excel from auto-converting to dates
    worksheet.getColumn(2).numFmt = '@';

    const programCodes = allProgramsFilterList.map((p) => p.program_code.replace(/"/g, '""')).join(",");
    if (programCodes) {
      worksheet.dataValidations.add("C2:C1000", {
        type: "list",
        allowBlank: true,
        formulae: [`"${programCodes}"`],
        showErrorMessage: true,
        errorTitle: "Invalid Program",
        error: "Please select a valid program code from the dropdown list.",
      });
    }

    addSubjectUnitLimitValidation(worksheet);

    const buffer = await workbook.xlsx.writeBuffer();
    downloadWorkbook(buffer, "Subjects_Import_Template.xlsx");
    triggerToast("Blank Excel template downloaded successfully with combined Year/Semester dropdown!", "success");
  }, [laboratoryRoomTypeList, allProgramsFilterList, allDepartments, triggerToast]);

  const handleExportExcel = useCallback(async () => {
    try {
      const programCodeParam = selectedProgramFilter === "ALL" ? null : selectedProgramFilter;
      const response = await fetchSubjects(debouncedSearch, programCodeParam, "ALL", sortBy, sortDir, 10000, 1);
      const exportList = response?.success && response.data ? response.data : subjects;

      if (exportList.length === 0) {
        triggerToast("No subject records available to export.", "warning");
        return;
      }

      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet("Subjects") as unknown as WorksheetWithValidation;

      worksheet.columns = [
        { header: "Curriculum", key: "curriculum", width: 18 },
        { header: "Year/Semester", key: "year_semester", width: 22 },
        { header: "Program", key: "program", width: 15 },
        { header: "Department", key: "department", width: 25 },
        { header: "Course Code", key: "course_code", width: 15 },
        { header: "Course Name", key: "course_name", width: 30 },
        { header: "Lecture", key: "lecture", width: 12 },
        { header: "Laboratory", key: "laboratory", width: 12 },
        { header: "Laboratory Type", key: "laboratory_type", width: 25 },
      ];

      exportList.forEach((item) => {
        const labTypeName = (item.lab_type ? roomTypeList.find(r => r.room_type_id === item.lab_type)?.value : null) || item.lab_type_name || item.lab_type || "";
        const yearTermStr = item.year_term || "";
        const combinedYearSemester = parseYearSemester(yearTermStr);
        worksheet.addRow({
          curriculum: item.curriculum || "",
          year_semester: combinedYearSemester,
          program: item.program_code || "",
          department: item.department || "",
          course_code: item.course_code || "",
          course_name: item.course_name || "",
          lecture: item.lecture_units ?? 0,
          laboratory: item.lab_units ?? 0,
          laboratory_type: (item.lab_units ?? 0) > 0 ? labTypeName : "",
        });
      });

      const typeValues = laboratoryRoomTypeList.map((rt) => rt.value.replace(/"/g, '""')).join(",");
      worksheet.dataValidations.add("I2:I1000", {
        type: "list",
        allowBlank: true,
        formulae: [typeValues ? `"${typeValues}"` : '""'],
      });

      const departmentValues = allDepartments.map((department) => department.replace(/"/g, '""')).join(",");
      if (departmentValues) {
        worksheet.dataValidations.add("D2:D1000", {
          type: "list",
          allowBlank: false,
          formulae: [`"${departmentValues}"`],
        });
      }

      const programCodes = allProgramsFilterList.map((p) => p.program_code.replace(/"/g, '""')).join(",");
      if (programCodes) {
        worksheet.dataValidations.add("C2:C1000", {
          type: "list",
          allowBlank: true,
          formulae: [`"${programCodes}"`],
        });
      }

      // Format Year/Semester column as text to prevent Excel from auto-converting to dates
      worksheet.getColumn(2).numFmt = '@';

      addSubjectUnitLimitValidation(worksheet);

      const buffer = await workbook.xlsx.writeBuffer();
      downloadWorkbook(buffer, `Subjects_Export_${new Date().toISOString().split("T")[0]}.xlsx`);
      triggerToast("Subjects exported to Excel successfully", "success");
    } catch (err) {
      console.error(err);
      triggerToast("Failed to export subjects to Excel", "error");
    }
  }, [debouncedSearch, selectedProgramFilter, sortBy, sortDir, subjects, roomTypeList, laboratoryRoomTypeList, allProgramsFilterList, allDepartments, triggerToast]);

  const validateAndSelectFile = useCallback((file: File | null) => {
    setFormatError("");
    setImportLogs([]);
    if (!file) return;

    const validExtensions = [".xlsx", ".xls", ".csv"];
    const fileName = file.name.toLowerCase();
    const isValid = validExtensions.some((ext) => fileName.endsWith(ext));

    if (!isValid) {
      setFormatError("Invalid file type. Strictly accepts Excel files (.xlsx, .xls) or .csv.");
      setImportFile(null);
      return;
    }
    setImportFile(file);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      validateAndSelectFile(e.dataTransfer.files[0]);
    }
  }, [validateAndSelectFile]);

  const handleImportSubmit = useCallback(async () => {
    if (!importFile) return;

    setIsImporting(true);
    setFormatError("");
    setImportLogs(["Reading Excel workbook with ExcelJS..."]);

    try {
      const buffer = await importFile.arrayBuffer();
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer);

      const worksheet = workbook.worksheets[0];
      if (!worksheet || worksheet.rowCount === 0) {
        setFormatError("The uploaded Excel file contains no worksheets or data.");
        setIsImporting(false);
        return;
      }

      const headerRow = worksheet.getRow(1);
      const uploadedHeaders: string[] = [];
      headerRow.eachCell((cell) => {
        if (cell.value) uploadedHeaders.push(String(cell.value).trim());
      });

      const isHeaderValid = REQUIRED_HEADERS.every((reqHeader) =>
        uploadedHeaders.some((uh) => uh.toLowerCase() === reqHeader.toLowerCase())
      );

      if (!isHeaderValid) {
        setFormatError(
          `Strict Format Violation: Missing required headers. Your file must include: [${REQUIRED_HEADERS.join(", ")}]`
        );
        setIsImporting(false);
        return;
      }

      setImportLogs((prev) => [...prev, `Headers verified. Enforcing laboratory and curriculum constraints...`]);

      let successCount = 0;
      let failCount = 0;
      const appendImportLog = (message: string) =>
        setImportLogs((prev) => [...prev, message]);

      const headerIndexMap: Record<string, number> = {};
      headerRow.eachCell((cell, colNumber) => {
        if (cell.value) {
          headerIndexMap[String(cell.value).trim().toLowerCase()] = colNumber;
        }
      });

      const currCol = headerIndexMap["curriculum"] || 1;
      const yrSemCol = headerIndexMap["year/semester"] || 2;
      const progCol = headerIndexMap["program"] || 3;
      const departmentCol = headerIndexMap["department"] || 4;
      const codeCol = headerIndexMap["course code"] || 5;
      const nameCol = headerIndexMap["course name"] || 6;
      const lecCol = headerIndexMap["lecture"] || 7;
      const labCol = headerIndexMap["laboratory"] || 8;
      const labTypeCol = headerIndexMap["laboratory type"] || 9;

      const roomTypeNameToIdMap = new Map<string, string>();
      laboratoryRoomTypeList.forEach((rt) => {
        roomTypeNameToIdMap.set(rt.value.toLowerCase().trim(), rt.room_type_id);
        roomTypeNameToIdMap.set(rt.room_type_id.toLowerCase().trim(), rt.room_type_id);
      });

      const validProgramCodes = new Set(allProgramsFilterList.map((p) => p.program_code.trim()));
      const departmentByName = new Map(
        allDepartments.map((department) => [department.trim().toLowerCase(), department]),
      );

      const rowsToProcess: {
        rowNum: number;
        curr: string;
        yearTerm: string;
        prog: string;
        department: string;
        code: string;
        name: string;
        lec: number;
        lab: number;
        labTypeId: string | null;
      }[] = [];

      worksheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        const rawCurr = String(row.getCell(currCol).value || "").trim();
        const rawYearSem = String(row.getCell(yrSemCol).value || "").trim();
        const rawProg = String(row.getCell(progCol).value || "").trim();
        const rawDepartment = String(row.getCell(departmentCol).value || "").trim();
        const rawCode = String(row.getCell(codeCol).value || "").trim();
        const rawName = String(row.getCell(nameCol).value || "").trim();
        const lectureValue = row.getCell(lecCol).value;
        const labValue = row.getCell(labCol).value;
        const hasLectureValue =
          lectureValue !== null &&
          lectureValue !== undefined &&
          !(typeof lectureValue === "string" && !lectureValue.trim());
        const hasLabValue =
          labValue !== null &&
          labValue !== undefined &&
          !(typeof labValue === "string" && !labValue.trim());
        const rawLec = Number(lectureValue);
        const rawLab = Number(labValue);
        const rawLabType = String(row.getCell(labTypeCol).value || "").trim();

        if (!rawCurr || !rawCode || !rawName) {
          appendImportLog(`Row ${rowNumber}: Skipped. Essential information (Curriculum, Course Code, or Course Name) is missing.`);
          failCount++;
          return;
        }

        // Validate Program: must be a valid program code in the system
        if (!rawProg) {
          appendImportLog(`Row ${rowNumber} (${rawCode}): Failed. Program is required.`);
          failCount++;
          return;
        }
        if (!validProgramCodes.has(rawProg)) {
          appendImportLog(`Row ${rowNumber} (${rawCode}): Failed. Program "${rawProg}" is not recognized. Please use a valid program code.`);
          failCount++;
          return;
        }

        if (!rawDepartment) {
          appendImportLog(`Row ${rowNumber} (${rawCode}): Failed. Department is required.`);
          failCount++;
          return;
        }
        const department = departmentByName.get(rawDepartment.toLowerCase()) || rawDepartment;

        // Validate Year/Semester format
        const yearSemValidation = validateYearSemester(rawYearSem);
        if (!yearSemValidation.isValid) {
          appendImportLog(`Row ${rowNumber} (${rawCode}): Failed. ${yearSemValidation.error}`);
          failCount++;
          return;
        }

        const combinedYearTerm = formatYearSemester(rawYearSem);

        // Validate Course Code: alphanumeric only, no spaces or symbols
        const filteredCode = filterCourseCode(rawCode);
        if (filteredCode !== rawCode) {
          appendImportLog(`Row ${rowNumber} (${rawCode}): Failed. Course code contains invalid characters (symbols or spaces). Only letters and numbers are allowed.`);
          failCount++;
          return;
        }

        // Validate Course Name: only letters, numbers, spaces, and common symbols allowed (no invalid characters)
        // Normalize newlines, carriage returns, non-breaking spaces, and consecutive whitespace from Excel cells
        const normalizedRawName = rawName
            .replace(/\r\n/g, " ")
            .replace(/\r/g, " ")
            .replace(/\n/g, " ")
            .replace(/\u00A0/g, " ")
            .replace(/\s+/g, " ")
            .trim();
        const filteredName = filterSubjectCourseName(normalizedRawName);
        if (filteredName !== normalizedRawName) {
          appendImportLog(`Row ${rowNumber} (${rawCode}): Failed. Course name contains invalid characters. Only letters, numbers, spaces, and common symbols (-, (), ., ,, :, &, /, [], ') are allowed.`);
          failCount++;
          return;
        }

        const lecUnitsNum = hasLectureValue ? rawLec : 0;
        if (!Number.isFinite(lecUnitsNum)) {
          appendImportLog(`Row ${rowNumber} (${rawCode}): Failed. Lecture units must be a valid number.`);
          failCount++;
          return;
        }
        if (lecUnitsNum < 0) {
          appendImportLog(`Row ${rowNumber} (${rawCode}): Failed. Lecture units cannot be negative.`);
          failCount++;
          return;
        }

        const labUnitsNum = hasLabValue ? rawLab : 0;
        if (!Number.isFinite(labUnitsNum)) {
          appendImportLog(`Row ${rowNumber} (${rawCode}): Failed. Laboratory units must be a valid number.`);
          failCount++;
          return;
        }
        if (labUnitsNum < 0) {
          appendImportLog(`Row ${rowNumber} (${rawCode}): Failed. Laboratory units cannot be negative.`);
          failCount++;
          return;
        }

        const unitTotalValidationError = validateSubjectUnitTotal(
          lecUnitsNum,
          labUnitsNum,
          combinedYearTerm,
        );
        if (unitTotalValidationError) {
          appendImportLog(`Row ${rowNumber} (${rawCode}): Failed. ${unitTotalValidationError}`);
          failCount++;
          return;
        }

        let matchedLabTypeId: string | null = null;
        if (labUnitsNum > 0) {
          if (!rawLabType) {
            appendImportLog(`Row ${rowNumber} (${rawCode}): Failed. Laboratory units are > 0 but Laboratory Type is missing.`);
            failCount++;
            return;
          }
          matchedLabTypeId = roomTypeNameToIdMap.get(rawLabType.toLowerCase()) || null;
          if (!matchedLabTypeId) {
            appendImportLog(`Row ${rowNumber} (${rawCode}): Failed. Laboratory type "${rawLabType}" not recognized.`);
            failCount++;
            return;
          }
        } else {
          matchedLabTypeId = null;
        }

        rowsToProcess.push({
          rowNum: rowNumber,
          curr: rawCurr,
          yearTerm: combinedYearTerm,
          prog: rawProg,
          department,
          code: rawCode,
          name: rawName,
          lec: lecUnitsNum,
          lab: labUnitsNum,
          labTypeId: matchedLabTypeId,
        });
      });

      appendImportLog(`${rowsToProcess.length} row(s) ready to import.`);

      const subjectsToCreate: SubjectImportBatchItem[] = [];

      for (const item of rowsToProcess) {
        const departmentKey = item.department.trim().toLowerCase();
        let department = departmentByName.get(departmentKey);
        if (!department) {
          const departmentResult = await createDepartment(actor, item.department);
          if (!departmentResult?.success || !departmentResult.deptName) {
            const errorMsg = departmentResult?.error || "Department creation failed.";
            appendImportLog(`Row ${item.rowNum} (${item.code}): Failed to create department "${item.department}": ${errorMsg}`);
            failCount++;
            continue;
          }

          department = departmentResult.deptName;
          departmentByName.set(departmentKey, department);
          appendImportLog(`Department "${department}" created.`);
        }

        subjectsToCreate.push({
          rowNum: item.rowNum,
          curriculum: item.curr,
          program_code: item.prog,
          department,
          course_code: item.code,
          course_name: item.name,
          lecture_units: item.lec,
          lab_units: item.lab,
          lab_type: item.labTypeId,
          year_term: item.yearTerm,
        });
      }

      const batch = subjectsToCreate;
      const batchResult = await createSubjectsBatch(actor, batch);

      if (!batchResult.success) {
        const errorMsg = batchResult.error || "Subject batch creation failed.";
        batch.forEach((item) => {
          appendImportLog(`Row ${item.rowNum} (${item.course_code}): Failed to create subject: ${errorMsg}`);
          failCount++;
        });
      } else {
        const resultsByIndex = new Map(
          batchResult.results.map((result) => [result.inputIndex, result]),
        );

        batch.forEach((item, index) => {
          const result = resultsByIndex.get(index + 1);
          if (result?.success) {
            successCount++;
            appendImportLog(`Row ${item.rowNum} (${item.course_name} / ${item.course_code}): Imported successfully.`);
          } else {
            const errorMsg = result?.error || "No result returned for this row.";
            if (errorMsg.includes("duplicate key") || errorMsg.includes("subjects_cur_sub_constraint")) {
              appendImportLog(`Row ${item.rowNum} (${item.course_code}): Skipped. Subject already exists in the system.`);
            } else {
              appendImportLog(`Row ${item.rowNum} (${item.course_code}): Failed to create subject: ${errorMsg}`);
              failCount++;
            }
          }
        });
      }

      appendImportLog(`Import Completed: ${successCount} successful, ${failCount} failed.`);

      if (successCount > 0) {
        triggerToast(`Imported ${successCount} subjects successfully.`, "success");
        loadData();
      }
    } catch (err) {
      console.error(err);
      setFormatError("Error: Unable to parse Excel workbook format using ExcelJS.");
    } finally {
      setIsImporting(false);
    }
  }, [importFile, actor, laboratoryRoomTypeList, allProgramsFilterList, allDepartments, loadData, triggerToast]);

  const isFormInvalid = useMemo(() =>
      !formData.curriculum?.trim() ||
      !formData.program_code?.trim() ||
      !formData.department?.trim() ||
      !formData.course_code?.trim() ||
      !formData.course_name?.trim() ||
      !selectedYearTerm.trim() ||
      Boolean(curriculumError) ||
      Boolean(programError) ||
      Boolean(departmentError) ||
      Boolean(courseCodeError) ||
      Boolean(courseNameError) ||
      Boolean(lecUnitsError) ||
      Boolean(labUnitsError) ||
      Boolean(labTypeError) ||
      Boolean(yearLevelError) ||
      Boolean(termError) ||
      Boolean(unitTotalError),
    [formData, selectedYearTerm, curriculumError, programError, departmentError, courseCodeError, courseNameError, lecUnitsError, labUnitsError, labTypeError, yearLevelError, termError, unitTotalError]);

  return (
    <div>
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
            <ToastToggle onDismiss={closeToast} />
          </Toast>
          <Progress
            progress={Math.min(Math.round(progress), 100)}
            size="sm"
            className={`${showToastTimer ? "" : "hidden"} ease-linear`}
          />
        </div>
      )}

      <div>
        <div className={"mb-4"}>
          <h2 className="mb-1 text-lg font-bold">Subjects Management</h2>
          <p className="text-gray-500">
            Manage course codes, names, credit units, lab types, and lab
            specifications.
          </p>
        </div>

        <div className="mb-4 flex-col justify-between gap-4 md:flex md:flex-row md:items-center">
          <div className="relative mr-4 mb-2 w-full md:w-64">
            <TextInput
              id="search-subjects"
              type="text"
              placeholder="Search subjects..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              icon={HiSearch}
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-white"
              >
                <HiX className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="w-full sm:w-48">
              <Select
                id="program-filter-select"
                value={selectedProgramFilter}
                onChange={(e) => {
                  setSelectedProgramFilter(e.target.value);
                  setCurrentPage(1);
                }}
              >
                <option value="ALL">All Programs</option>
                {allProgramsFilterList.map((prog) => (
                  <option
                    key={`filter-${prog.program_code}`}
                    value={prog.program_code}
                  >
                    {prog.program_code} - {prog.program_name}
                  </option>
                ))}
              </Select>
            </div>

            <Button
              color="gray"
              className="whitespace-nowrap"
              onClick={() => setOpenExcelModal(true)}
            >
              <FaFileExcel className="mr-2 text-green-600 h-4 w-4" />
              Excel Operations
            </Button>

            <Button
              className="w-full whitespace-nowrap sm:w-auto"
              onClick={() => {
                setFormData(initialFormState);
                setCurriculaSearch("");
                setSelectedYear("");
                setSelectedSemester("");
                setIsNewCurriculum(false);
                setIsAddingExisting(false);
                setExistingSubjectSearch("");
                setExistingSubjectSearchResults([]);
                setSelectedExistingSubject(null);
                setSubjectAQClusters([]);
                setCurriculumError("");
                setProgramError("");
                setDepartmentError("");
                setYearLevelError("");
                setTermError("");
                setOpenAddModal(true);
              }}
            >
              <FaPlus className="mr-2" />
              Add Subject
            </Button>
          </div>
        </div>

        <Card className="overflow-x-auto">
          <Table hoverable>
            <TableHead>
              <TableRow>
                <TableHeadCell onClick={() => handleSorting("curriculum")}>
                  <div className="flex cursor-pointer text-blue-500 hover:text-blue-700 hover:underline dark:hover:text-blue-300">
                    Curriculum
                    {sortBy === "curriculum" &&
                      (sortDir === "ASC" ? (
                        <FaSortUp className="ml-1" />
                      ) : (
                        <FaSortDown className="ml-1" />
                      ))}
                  </div>
                </TableHeadCell>

                <TableHeadCell onClick={() => handleSorting("course_code")}>
                  <div className="flex cursor-pointer text-blue-500 hover:text-blue-700 hover:underline dark:hover:text-blue-300">
                    Course Code
                    {sortBy === "course_code" &&
                      (sortDir === "ASC" ? (
                        <FaSortUp className="ml-1" />
                      ) : (
                        <FaSortDown className="ml-1" />
                      ))}
                  </div>
                </TableHeadCell>

                <TableHeadCell onClick={() => handleSorting("course_name")}>
                  <div className="flex cursor-pointer text-blue-500 hover:text-blue-700 hover:underline dark:hover:text-blue-300">
                    Course Name
                    {sortBy === "course_name" &&
                      (sortDir === "ASC" ? (
                        <FaSortUp className="ml-1" />
                      ) : (
                        <FaSortDown className="ml-1" />
                      ))}
                  </div>
                </TableHeadCell>

                <TableHeadCell>Program / Strand</TableHeadCell>
                <TableHeadCell>Department</TableHeadCell>
                <TableHeadCell>Year & Semester/Term</TableHeadCell>
                <TableHeadCell>Lec Units</TableHeadCell>
                <TableHeadCell>Lab Units</TableHeadCell>
                <TableHeadCell>Lab Type</TableHeadCell>

                <TableHeadCell>
                  <span className="sr-only">Actions</span>
                </TableHeadCell>
              </TableRow>
            </TableHead>

            <TableBody className="divide-y">
              {subjects.length > 0 ? (
                subjects.map((item) => (
                  <TableRow
                    key={item.subject_id}
                    className="bg-white dark:border-gray-700 dark:bg-gray-800"
                  >
                    <TableCell className="font-medium whitespace-nowrap text-gray-900 dark:text-white">
                      {item.curriculum || "—"}
                    </TableCell>
                    <TableCell className="font-medium whitespace-nowrap text-gray-900 dark:text-white">
                      {item.course_code}
                    </TableCell>
                    <TableCell>{item.course_name}</TableCell>
                    <TableCell>{item.program_code || "—"}</TableCell>
                    <TableCell>{item.department || "—"}</TableCell>
                    <TableCell className="font-medium text-blue-600 dark:text-blue-400">
                      {item.year_term || "—"}
                    </TableCell>
                    <TableCell>{item.lecture_units}</TableCell>
                    <TableCell>{item.lab_units}</TableCell>
                    <TableCell>
                      {(item.lab_units ?? 0) === 0 ? (
                        <span className="text-gray-400 italic">No Laboratory</span>
                      ) : (
                        (item.lab_type ? roomTypeMap.get(item.lab_type) : null) ||
                        item.lab_type_name ||
                        item.lab_type ||
                        "No Laboratory"
                      )}
                    </TableCell>
                    <TableCell>
                      <a
                        onClick={() => handleOpenEdit(item)}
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
                    colSpan={10}
                    className="py-6 text-center text-sm text-gray-500 italic dark:text-gray-400"
                  >
                    <div className="flex items-center justify-center">
                      <Spinner />
                      <span className="ml-4">Fetching subjects...</span>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                <TableRow className="bg-white dark:border-gray-700 dark:bg-gray-800">
                  <TableCell
                    colSpan={10}
                    className="py-6 text-center text-sm text-gray-500 italic dark:text-gray-400"
                  >
                    {searchTerm || selectedProgramFilter !== "ALL"
                      ? `No matching subjects found.`
                      : "No subject entries found."}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Card>

        <TablePaginationFooter
          className="mt-4"
          currentPage={currentPage || 1}
          pageSize={maxRow}
          totalCount={subjectsCount}
          onPageChange={(p) => setCurrentPage(p)}
          isLoading={isLoading}
        />
      </div>

      {/* --- MODAL: EXCEL OPERATIONS --- */}
      <Modal show={openExcelModal} onClose={handleCloseModals} dismissible={!isImporting} size="lg">
        <ModalHeader>
          <div className="flex items-center gap-2">
            <FaFileExcel className="text-green-600 h-5 w-5" />
            <span>Excel Operations & Subject Data Management</span>
          </div>
        </ModalHeader>
        <ModalBody className="scrollbar-track-transparent scrollbar-thumb-gray-400">
          <div className="flex flex-col gap-5">
            <div className="grid grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => setActiveExcelTab("import")}
                className={`flex flex-col items-center justify-center rounded-xl border p-3.5 text-center transition-all ${
                  activeExcelTab === "import"
                    ? "border-blue-500 bg-blue-50 text-blue-700 shadow-sm dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
                    : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700"
                }`}
              >
                <FaFileImport className="mb-1.5 h-6 w-6 text-blue-600" />
                <span className="text-xs font-semibold">Import Excel</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveExcelTab("export")}
                className={`flex flex-col items-center justify-center rounded-xl border p-3.5 text-center transition-all ${
                  activeExcelTab === "export"
                    ? "border-blue-500 bg-blue-50 text-blue-700 shadow-sm dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
                    : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700"
                }`}
              >
                <FaFileExport className="mb-1.5 h-6 w-6 text-green-600" />
                <span className="text-xs font-semibold">Export Subjects</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveExcelTab("template")}
                className={`flex flex-col items-center justify-center rounded-xl border p-3.5 text-center transition-all ${
                  activeExcelTab === "template"
                    ? "border-blue-500 bg-blue-50 text-blue-700 shadow-sm dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
                    : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700"
                }`}
              >
                <FaDownload className="mb-1.5 h-6 w-6 text-emerald-600" />
                <span className="text-xs font-semibold">Blank Template</span>
              </button>
            </div>

            {activeExcelTab === "import" && (
              <div className="space-y-4">
                <div
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`cursor-pointer rounded-xl border-2 border-dashed p-6 text-center transition-all ${
                    isDragging
                      ? "border-blue-500 bg-blue-50 dark:bg-blue-950/40"
                      : "border-gray-300 bg-gray-50 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:hover:bg-gray-700"
                  }`}
                >
                  <FileInput
                    id="excel-file-input"
                    ref={fileInputRef}
                    accept=".xlsx, .xls, .csv"
                    onChange={(e) =>
                      validateAndSelectFile(e.target.files ? e.target.files[0] : null)
                    }
                    className="hidden"
                  />
                  <FaFileImport className="mx-auto mb-2 h-8 w-8 text-blue-500" />
                  <p className="text-sm font-semibold text-gray-900 dark:text-white">
                    {importFile ? importFile.name : "Drag & drop your Excel file here or browse"}
                  </p>
                  <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                    {importFile
                      ? `${(importFile.size / 1024).toFixed(1)} KB`
                      : "Strictly accepts .xlsx, .xls, or .csv files"}
                  </p>
                </div>

                <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-900 dark:border-blue-900/40 dark:bg-blue-950/30 dark:text-blue-200">
                  <span className="font-semibold uppercase tracking-wide">
                    Validation Rule:
                  </span>{" "}
                  Tertiary uses <b className="font-mono">All Year or Semester 1/2</b>, SHS uses{" "}
                  <b className="font-mono">All Year or Term 1-4</b>. Required Headers:{" "}
                  {REQUIRED_HEADERS.join(", ")}
                </div>

                {formatError && (
                  <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                    <HiExclamation className="h-4 w-4 shrink-0 text-red-500" />
                    <div>{formatError}</div>
                  </div>
                )}

                <ImportResultsPanel logs={importLogs} ariaLabel="Subject import summary and results" />

                <Button
                  onClick={handleImportSubmit}
                  disabled={!importFile || isImporting}
                  className="w-full"
                >
                  {isImporting ? (
                    <>
                      <Spinner size="sm" className="mr-2" />
                      Processing & Importing...
                    </>
                  ) : (
                    "Execute Excel Import"
                  )}
                </Button>
              </div>
            )}

            {activeExcelTab === "export" && (
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-5 space-y-4 dark:border-gray-700 dark:bg-gray-800">
                <div>
                  <h4 className="text-sm font-bold text-gray-900 dark:text-white">
                    Export Filtered Subject Records
                  </h4>
                  <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                    Generates a standardized Excel spreadsheet containing all active query results with dropdown validations.
                  </p>
                </div>
                <Button onClick={handleExportExcel} className="w-full" color="green">
                  <FaFileExport className="mr-2 h-4 w-4" /> Export {subjectsCount} Subjects to Excel
                </Button>
              </div>
            )}

            {activeExcelTab === "template" && (
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-5 space-y-4 dark:border-gray-700 dark:bg-gray-800">
                <div>
                  <h4 className="text-sm font-bold text-gray-900 dark:text-white">
                    Download Blank Excel Template
                  </h4>
                  <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                    Includes formatted columns with dynamic room type & semester/term dropdown validations.
                  </p>
                </div>
                <Button onClick={handleDownloadTemplate} className="w-full" color="blue">
                  <FaDownload className="mr-2 h-4 w-4" /> Download Blank Excel Template
                </Button>
              </div>
            )}
          </div>
        </ModalBody>
        <ModalFooter className="flex justify-end">
          <Button
            color="alternative"
            onClick={handleCloseModals}
            disabled={isImporting}
          >
            Close Window
          </Button>
        </ModalFooter>
      </Modal>

      {/* --- MODAL: ADD SUBJECT --- */}
      <Modal show={openAddModal} onClose={handleCloseModals} size="md">
        <ModalHeader>Add New Subject</ModalHeader>
        <ModalBody>
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between rounded-lg bg-gray-50 p-3 dark:bg-gray-800">
              <Label htmlFor="toggle-existing-subject" className="font-semibold cursor-pointer">
                Add Existing Subject
              </Label>
              <ToggleSwitch
                id="toggle-existing-subject"
                checked={isAddingExisting}
                onChange={(val) => {
                  setIsAddingExisting(val);
                  if (!val) {
                    setSelectedExistingSubject(null);
                    setSubjectAQClusters([]);
                    setExistingSubjectSearch("");
                    setExistingSubjectSearchResults([]);
                    setFormData(initialFormState);
                    setSelectedYear("");
                    setSelectedSemester("");
                    setDepartmentError("");
                  }
                }}
              />
            </div>

            {isAddingExisting && (
              <div>
                <Label htmlFor="search-existing-subject">Search Subject</Label>
                <TextInput
                  id="search-existing-subject"
                  placeholder="Type course code or name..."
                  value={existingSubjectSearch}
                  onChange={(e) => setExistingSubjectSearch(e.target.value)}
                  icon={HiSearch}
                />
                {isSearchingExisting && (
                  <div className="mt-2 flex items-center gap-2 text-sm text-gray-500">
                    <Spinner size="sm" />
                    <span>Searching subjects...</span>
                  </div>
                )}
                <div className="mt-1 max-h-48 overflow-y-auto">
                  {existingSubjectSearchResults.map((subj) => {
                    const isSelected = selectedExistingSubject?.subject_id === subj.subject_id;
                    return (
                      <div
                        key={`existing-${subj.subject_id}`}
                        onClick={() => handleSelectExistingSubject(subj)}
                        className={`my-1.5 cursor-pointer rounded-lg border p-3 text-sm transition-all ${
                          isSelected
                            ? "border-blue-500 bg-blue-600 text-white shadow-sm"
                            : "border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:hover:bg-gray-700"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="leading-snug font-semibold dark:text-white">
                            {subj.course_name}
                          </span>
                          <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${isSelected ? "bg-blue-700 text-blue-100" : "bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300"}`}>
                            {subj.curriculum || "Global"}
                          </span>
                        </div>
                        <div className={`mt-1.5 flex flex-wrap items-center gap-2 text-xs ${isSelected ? "text-blue-100" : "text-gray-500 dark:text-gray-400"}`}>
                          <span className="font-mono font-medium">{subj.course_code}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between">
                <Label htmlFor="course_code">Course Code *</Label>
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  {(formData.course_code || "").length}/10
                </span>
              </div>
              <TextInput
                id="course_code"
                placeholder="e.g. CS101"
                value={formData.course_code || ""}
                onChange={handleInputChange}
                color={courseCodeError ? "failure" : "gray"}
                maxLength={10}
                disabled={isAddingExisting}
              />
              {courseCodeError && (
                <HelperText color="failure">{courseCodeError}</HelperText>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between">
                <Label htmlFor="course_name">Course Name *</Label>
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  {(formData.course_name || "").length}/200
                </span>
              </div>
              <TextInput
                id="course_name"
                placeholder="e.g. Intro to Computing"
                value={formData.course_name || ""}
                onChange={handleInputChange}
                color={courseNameError ? "failure" : "gray"}
                maxLength={200}
                disabled={isAddingExisting}
              />
              {courseNameError && (
                <HelperText color="failure">{courseNameError}</HelperText>
              )}
            </div>

            {/* Year and Semester Selection */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="year_select">Year *</Label>
                <Select
                  id="year_select"
                  value={selectedYear}
                  color={yearLevelError ? "failure" : "gray"}
                  onChange={(e) => {
                    const val = e.target.value;
                    const nextSemesterOptions = ["11", "12"].includes(val)
                      ? ["All Year", "1", "2", "3", "4"]
                      : ["All Year", "1", "2"];
                    setSelectedYear(val);
                    if (!nextSemesterOptions.includes(selectedSemester)) {
                      setSelectedSemester("");
                    }
                    setTermError("");
                    setYearLevelError(val ? "" : "Year is required.");
                    setFormData((prev) => ({ ...prev, program_code: "" }));
                  }}
                >
                  <option value="">Select Year...</option>
                  {yearOptions.map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </Select>
                {yearLevelError && (
                  <HelperText color="failure">{yearLevelError}</HelperText>
                )}
              </div>

              <div>
                <Label htmlFor="semester_select">Semester *</Label>
                <Select
                  id="semester_select"
                  value={selectedSemester}
                  disabled={!selectedYear}
                  color={termError ? "failure" : "gray"}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedSemester(val);
                    setTermError(val ? "" : "Semester is required.");
                    setFormData((prev) => ({ ...prev, program_code: "" }));
                  }}
                >
                  <option value="">Select Semester...</option>
                  {semesterOptions.map((semester) => (
                    <option key={semester} value={semester}>
                      {semester}
                    </option>
                  ))}
                </Select>
                {termError && (
                  <HelperText color="failure">{termError}</HelperText>
                )}
              </div>
            </div>

            <div>
              <Label htmlFor="program_code">Program *</Label>
              <Select
                id="program_code"
                value={formData.program_code || ""}
                onChange={handleInputChange}
                disabled={!selectedYearTerm || isLoadingPrograms}
                color={programError ? "failure" : "gray"}
              >
                <option value="">
                  {isLoadingPrograms
                    ? "Loading programs..."
                    : !selectedYearTerm
                      ? "Select Year and Semester first..."
                      : "Select Program..."}
                </option>
                {programsList.map((prog) => (
                  <option key={prog.program_code} value={prog.program_code}>
                    {prog.program_code} - {prog.program_name}
                  </option>
                ))}
              </Select>
              {programError && (
                <HelperText color="failure">{programError}</HelperText>
              )}
            </div>

            <div>
              <Label htmlFor="department">Department *</Label>
              <Select
                id="department"
                required
                value={formData.department || ""}
                onChange={handleInputChange}
                disabled={isLoadingDepartments}
                color={departmentError ? "failure" : "gray"}
              >
                <option value="" disabled>
                  {isLoadingDepartments ? "Loading departments..." : "Select a department..."}
                </option>
                {allDepartments.map((department) => (
                  <option key={department} value={department}>
                    {department}
                  </option>
                ))}
              </Select>
              {departmentError && (
                <HelperText color="failure">{departmentError}</HelperText>
              )}
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <Label htmlFor="curriculum">Curriculum *</Label>
                <button
                  type="button"
                  onClick={() => {
                    const nextState = !isNewCurriculum;
                    setIsNewCurriculum(nextState);
                    setFormData((prev) => ({ ...prev, curriculum: "" }));
                    setCurriculumError("");
                  }}
                  className="text-xs text-blue-600 hover:underline dark:text-blue-400"
                >
                  {isNewCurriculum
                    ? "Select existing Curriculum"
                    : "+ Enter new Curriculum"}
                </button>
              </div>

              {isNewCurriculum ? (
                <div className="flex flex-col gap-4">
                  <div>
                    <Label htmlFor="course_select" className="mb-1 block">Course *</Label>
                    <Select
                      id="course_select"
                      value={selectedCourse}
                      onChange={(e) => handleCourseChange(e.target.value)}
                      disabled={isLoadingPrograms}
                      color="gray"
                    >
                      <option value="">
                        {isLoadingPrograms ? "Loading courses..." : "Select a course..."}
                      </option>
                      {programsList.map((prog) => (
                        <option key={prog.program_code} value={prog.program_code}>
                          {prog.program_code} — {prog.program_name}
                        </option>
                      ))}
                    </Select>
                    <HelperText className="mt-1 text-gray-500 dark:text-gray-400">
                      Choose the base course (e.g., BSIT, BSCS, SHS-11)
                    </HelperText>
                  </div>
                  <div>
                    <div className="flex items-center justify-between">
                      <Label htmlFor="course_suffix">Suffix *</Label>
                      <span className="text-xs text-gray-500 dark:text-gray-400">
                        {(courseSuffix || "").length}/20
                      </span>
                    </div>
                    <TextInput
                      id="course_suffix"
                      type="text"
                      placeholder="Select a course first"
                      value={courseSuffix || ""}
                      onChange={handleSuffixChange}
                      color={curriculumError && !selectedCourse ? "failure" : "gray"}
                      maxLength={20}
                      disabled={!selectedCourse}
                    />
                    <HelperText className="mt-1 text-gray-500 dark:text-gray-400">
                      Enter the version suffix (e.g., <b className="font-mono">23-01</b>)
                    </HelperText>
                  </div>
                  {formData.curriculum && (
                    <div>
                      <Label htmlFor="preview_version" className="mb-1 block">Preview</Label>
                      <div className="rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 font-mono text-sm text-blue-700 dark:border-blue-600 dark:bg-blue-900/30 dark:text-blue-300">
                        {formData.curriculum}
                      </div>
                    </div>
                  )}
                  {curriculumError ? (
                    <HelperText className="mt-1 text-red-600 dark:text-red-500">
                      {curriculumError}
                    </HelperText>
                  ) : (
                    <HelperText className="mt-1 text-gray-500 dark:text-gray-400">
                      Format: <b className="font-mono">Course + Suffix</b> (e.g., BSIT + 23-01 = BSIT-23-01). Max 20 characters.
                    </HelperText>
                  )}
                </div>
              ) : (
                <div>
                  <div className="relative">
                    <TextInput
                      id="curriculum"
                      type="text"
                      placeholder="e.g. BSIT-22-01"
                      value={curriculaSearch}
                      onChange={(e) => setCurriculaSearch(e.target.value)}
                      color={curriculumError ? "failure" : "gray"}
                    />
                    {((curriculaSearch.length >= 2 && curriculaSearch !== selectedCurriculumLabel) || isCurriculaSearching) && (
                      <div className="absolute z-10 mt-1 w-full max-h-24 overflow-y-auto rounded bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 scrollbar-thumb-gray-400 scrollbar-track-transparent">
                        {isCurriculaSearching ? (
                          <div className="flex items-center justify-center gap-2 p-3 text-xs text-gray-500">
                            <Spinner size="sm" />
                            <span>Searching curricula...</span>
                          </div>
                        ) : curriculaList.filter(
                          (item: CurriculumRecord) =>
                            item.curriculum_version.toLowerCase().includes(curriculaSearch.toLowerCase()),
                        ).length > 0 ? (
                          curriculaList
                            .filter(
                              (item: CurriculumRecord) =>
                                item.curriculum_version.toLowerCase().includes(curriculaSearch.toLowerCase()),
                            )
                            .map((item: CurriculumRecord) => (
                              <div
                                key={item.curriculum_id}
                                onClick={() => {
                                  setFormData((prev) => ({ ...prev, curriculum: item.curriculum_version }));
                                  setCurriculaSearch(item.curriculum_version);
                                  setCurriculumError("");
                                }}
                                className="py-1 cursor-pointer bg-black/5 p-2 text-xs hover:bg-black/10 dark:bg-white/10 dark:text-white"
                              >
                                {item.curriculum_version}
                              </div>
                            ))
                        ) : (
                          <div className="p-3 text-center text-xs text-gray-400 italic">
                            No match found
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  {curriculumError && (
                    <HelperText color="failure">{curriculumError}</HelperText>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="lecture_units">
                  Lec Units{lectureUnitInputMax !== undefined ? ` (0 - ${lectureUnitInputMax})` : ""}
                </Label>
                <TextInput
                  id="lecture_units"
                  type="number"
                  min={0}
                  max={lectureUnitInputMax}
                  step="0.5"
                  value={formData.lecture_units ?? 0}
                  onChange={handleInputChange}
                  color={lecUnitsError ? "failure" : "gray"}
                />
                {lecUnitsError && (
                  <HelperText color="failure">{lecUnitsError}</HelperText>
                )}
              </div>
              <div>
                <Label htmlFor="lab_units">
                  Lab Units{labUnitInputMax !== undefined ? ` (0 - ${labUnitInputMax})` : ""}
                </Label>
                <TextInput
                  id="lab_units"
                  type="number"
                  min={0}
                  max={labUnitInputMax}
                  step="0.5"
                  value={formData.lab_units ?? 0}
                  onChange={handleInputChange}
                  color={labUnitsError ? "failure" : "gray"}
                />
                {labUnitsError && (
                  <HelperText color="failure">{labUnitsError}</HelperText>
                )}
              </div>
            </div>
            {unitTotalError && <HelperText color="failure">{unitTotalError}</HelperText>}

            <div>
              <Label htmlFor="lab_type">Laboratory Type {(formData.lab_units ?? 0) > 0 ? "*" : ""}</Label>
              <Select
                id="lab_type"
                value={formData.lab_type || ""}
                onChange={handleInputChange}
                disabled={isLoadingRoomTypes || (formData.lab_units ?? 0) === 0}
                color={labTypeError ? "failure" : "gray"}
              >
                <option value="" hidden={true}>
                  {(formData.lab_units ?? 0) === 0 ? "No lab units (Disabled)" : "Select Laboratory Type..."}
                </option>
                {laboratoryRoomTypeList.map((type) => (
                  <option key={type.room_type_id} value={type.room_type_id}>
                    {type.value}
                  </option>
                ))}
              </Select>
              {labTypeError && (
                <HelperText color="failure">{labTypeError}</HelperText>
              )}
            </div>
          </div>
        </ModalBody>
        <ModalFooter>
          <Button
            onClick={() => setOpenAddConfirmation(true)}
            disabled={isFormInvalid || isPending}
          >
            Create Subject
          </Button>
          <Button color="alternative" onClick={handleCloseModals}>
            Cancel
          </Button>
        </ModalFooter>
      </Modal>

      {/* --- MODAL: ADD CONFIRMATION --- */}
      <Modal show={openAddConfirmation} onClose={() => setOpenAddConfirmation(false)}>
        <ModalHeader>Confirm Add Subject</ModalHeader>
        <ModalBody className={"dark:text-white"}>
          Are you sure these details are correct? Please verify them carefully,
          as this is your final opportunity to make changes.
          <div className={"flex gap-8"}>
            <div className={"my-3"}>
              <Label className={"text-gray-400"}>Course Code</Label>
              <div className={"font-bold dark:text-white"}>
                {formData.course_code}
              </div>
            </div>
            <div className={"my-3"}>
              <Label className={"text-gray-400"}>Course Name</Label>
              <div className={"font-bold dark:text-white"}>
                {formData.course_name}
              </div>
            </div>
          </div>
        </ModalBody>
        <ModalFooter>
          <Button
            onClick={handleCreateSubject}
            disabled={isFormInvalid || isPending}
          >
            Create Subject
          </Button>
          <Button
            color="alternative"
            onClick={() => setOpenAddConfirmation(false)}
          >
            Cancel
          </Button>
        </ModalFooter>
      </Modal>

      {/* --- MODAL: EDIT SUBJECT --- */}
      <Modal show={openEditModal} onClose={handleCloseModals} size="md">
        <ModalHeader>Edit Subject</ModalHeader>
        <ModalBody>
          <div className="flex flex-col gap-4">
            <div>
              <div className="items-center justify-between">
                <Label htmlFor="course_code">Course Code</Label>
              </div>
              <div className={"font-semibold dark:text-white"}>
                {formData.course_code || ""}
              </div>
            </div>

            <div>
              <div className="items-center justify-between">
                <Label htmlFor="course_name">Course Name</Label>
              </div>
              <div className={"font-semibold dark:text-white"}>
                {formData.course_name || ""}
              </div>
            </div>

            {/* Year and Semester Selection */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="year_select_edit">Year *</Label>
                <Select
                  id="year_select_edit"
                  value={selectedYear}
                  color={yearLevelError ? "failure" : "gray"}
                  onChange={(e) => {
                    const val = e.target.value;
                    const nextSemesterOptions = ["11", "12"].includes(val)
                      ? ["All Year", "1", "2", "3", "4"]
                      : ["All Year", "1", "2"];
                    setSelectedYear(val);
                    if (!nextSemesterOptions.includes(selectedSemester)) {
                      setSelectedSemester("");
                    }
                    setTermError("");
                    setYearLevelError(val ? "" : "Year is required.");
                    setFormData((prev) => ({ ...prev, program_code: "" }));
                  }}
                >
                  <option value="">Select Year...</option>
                  {yearOptions.map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </Select>
                {yearLevelError && (
                  <HelperText color="failure">{yearLevelError}</HelperText>
                )}
              </div>

              <div>
                <Label htmlFor="semester_select_edit">Semester *</Label>
                <Select
                  id="semester_select_edit"
                  value={selectedSemester}
                  disabled={!selectedYear}
                  color={termError ? "failure" : "gray"}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedSemester(val);
                    setTermError(val ? "" : "Semester is required.");
                    setFormData((prev) => ({ ...prev, program_code: "" }));
                  }}
                >
                  <option value="">Select Semester...</option>
                  {semesterOptions.map((semester) => (
                    <option key={semester} value={semester}>
                      {semester}
                    </option>
                  ))}
                </Select>
                {termError && (
                  <HelperText color="failure">{termError}</HelperText>
                )}
              </div>
            </div>

            <div>
              <Label htmlFor="program_code">Program *</Label>
              <Select
                id="program_code"
                value={formData.program_code || ""}
                onChange={handleInputChange}
                disabled={!selectedYearTerm || isLoadingPrograms}
                color={programError ? "failure" : "gray"}
              >
                <option value="">
                  {isLoadingPrograms
                    ? "Loading programs..."
                    : !selectedYearTerm
                      ? "Select Year and Semester first..."
                      : "Select Program..."}
                </option>
                {programsList.map((prog) => (
                  <option key={prog.program_code} value={prog.program_code}>
                    {prog.program_code} - {prog.program_name}
                  </option>
                ))}
              </Select>
              {programError && (
                <HelperText color="failure">{programError}</HelperText>
              )}
            </div>

            <div>
              <Label htmlFor="department_edit">Department *</Label>
              <Select
                id="department_edit"
                required
                value={formData.department || ""}
                onChange={handleInputChange}
                disabled={isLoadingDepartments}
                color={departmentError ? "failure" : "gray"}
              >
                <option value="" disabled>
                  {isLoadingDepartments ? "Loading departments..." : "Select a department..."}
                </option>
                {allDepartments.map((department) => (
                  <option key={department} value={department}>
                    {department}
                  </option>
                ))}
              </Select>
              {departmentError && (
                <HelperText color="failure">{departmentError}</HelperText>
              )}
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <Label htmlFor="curriculum">Curriculum *</Label>
                <button
                  type="button"
                  onClick={() => {
                    const nextState = !isNewCurriculum;
                    setIsNewCurriculum(nextState);
                    setFormData((prev) => ({ ...prev, curriculum: "" }));
                    setCurriculumError("");
                  }}
                  className="text-xs text-blue-600 hover:underline dark:text-blue-400"
                >
                  {isNewCurriculum
                    ? "Select existing Curriculum"
                    : "+ Enter new Curriculum"}
                </button>
              </div>

              {isNewCurriculum ? (
                <div className="flex flex-col gap-4">
                  <div>
                    <Label htmlFor="course_select_edit" className="mb-1 block">Course *</Label>
                    <Select
                      id="course_select_edit"
                      value={selectedCourse}
                      onChange={(e) => handleCourseChange(e.target.value)}
                      disabled={isLoadingPrograms}
                      color="gray"
                    >
                      <option value="">
                        {isLoadingPrograms ? "Loading courses..." : "Select a course..."}
                      </option>
                      {programsList.map((prog) => (
                        <option key={prog.program_code} value={prog.program_code}>
                          {prog.program_code} — {prog.program_name}
                        </option>
                      ))}
                    </Select>
                    <HelperText className="mt-1 text-gray-500 dark:text-gray-400">
                      Choose the base course (e.g., BSIT, BSCS, SHS-11)
                    </HelperText>
                  </div>
                  <div>
                    <div className="flex items-center justify-between">
                      <Label htmlFor="course_suffix_edit">Suffix *</Label>
                      <span className="text-xs text-gray-500 dark:text-gray-400">
                        {(courseSuffix || "").length}/20
                      </span>
                    </div>
                    <TextInput
                      id="course_suffix_edit"
                      type="text"
                      placeholder="Select a course first"
                      value={courseSuffix || ""}
                      onChange={handleSuffixChange}
                      color={curriculumError && !selectedCourse ? "failure" : "gray"}
                      maxLength={20}
                      disabled={!selectedCourse}
                    />
                    <HelperText className="mt-1 text-gray-500 dark:text-gray-400">
                      Enter the version suffix (e.g., <b className="font-mono">23-01</b>)
                    </HelperText>
                  </div>
                  {formData.curriculum && (
                    <div>
                      <Label htmlFor="preview_version_edit" className="mb-1 block">Preview</Label>
                      <div className="rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 font-mono text-sm text-blue-700 dark:border-blue-600 dark:bg-blue-900/30 dark:text-blue-300">
                        {formData.curriculum}
                      </div>
                    </div>
                  )}
                  {curriculumError ? (
                    <HelperText className="mt-1 text-red-600 dark:text-red-500">
                      {curriculumError}
                    </HelperText>
                  ) : (
                    <HelperText className="mt-1 text-gray-500 dark:text-gray-400">
                      Format: <b className="font-mono">Course + Suffix</b> (e.g., BSIT + 23-01 = BSIT-23-01). Max 20 characters.
                    </HelperText>
                  )}
                </div>
              ) : (
                <div>
                  <div className="relative">
                    <TextInput
                      id="curriculum-edit"
                      type="text"
                      placeholder="e.g. BSIT-22-01"
                      value={curriculaSearch}
                      onChange={(e) => setCurriculaSearch(e.target.value)}
                      color={curriculumError ? "failure" : "gray"}
                    />
                    {((curriculaSearch.length >= 2 && curriculaSearch !== selectedCurriculumLabel) || isCurriculaSearching) && (
                      <div className="absolute z-10 mt-1 w-full max-h-24 overflow-y-auto rounded bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 scrollbar-thumb-gray-400 scrollbar-track-transparent">
                        {isCurriculaSearching ? (
                          <div className="flex items-center justify-center gap-2 p-3 text-xs text-gray-500">
                            <Spinner size="sm" />
                            <span>Searching curricula...</span>
                          </div>
                        ) : curriculaList.filter(
                          (item: CurriculumRecord) =>
                            item.curriculum_version.toLowerCase().includes(curriculaSearch.toLowerCase()),
                        ).length > 0 ? (
                          curriculaList
                            .filter(
                              (item: CurriculumRecord) =>
                                item.curriculum_version.toLowerCase().includes(curriculaSearch.toLowerCase()),
                            )
                            .map((item: CurriculumRecord) => (
                              <div
                                key={item.curriculum_id}
                                onClick={() => {
                                  setFormData((prev) => ({ ...prev, curriculum: item.curriculum_version }));
                                  setCurriculaSearch(item.curriculum_version);
                                  setCurriculumError("");
                                }}
                                className="py-1 cursor-pointer bg-black/5 p-2 text-xs hover:bg-black/10 dark:bg-white/10 dark:text-white"
                              >
                                {item.curriculum_version}
                              </div>
                            ))
                        ) : (
                          <div className="p-3 text-center text-xs text-gray-400 italic">
                            No match found
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  {curriculumError && (
                    <HelperText color="failure">{curriculumError}</HelperText>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="lecture_units">
                  Lec Units{lectureUnitInputMax !== undefined ? ` (0 - ${lectureUnitInputMax})` : ""}
                </Label>
                <TextInput
                  id="lecture_units"
                  type="number"
                  min={0}
                  max={lectureUnitInputMax}
                  step="0.5"
                  value={formData.lecture_units ?? 0}
                  onChange={handleInputChange}
                  color={lecUnitsError ? "failure" : "gray"}
                />
                {lecUnitsError && (
                  <HelperText color="failure">{lecUnitsError}</HelperText>
                )}
              </div>
              <div>
                <Label htmlFor="lab_units">
                  Lab Units{labUnitInputMax !== undefined ? ` (0 - ${labUnitInputMax})` : ""}
                </Label>
                <TextInput
                  id="lab_units"
                  type="number"
                  min={0}
                  max={labUnitInputMax}
                  step="0.5"
                  value={formData.lab_units ?? 0}
                  onChange={handleInputChange}
                  color={labUnitsError ? "failure" : "gray"}
                />
                {labUnitsError && (
                  <HelperText color="failure">{labUnitsError}</HelperText>
                )}
              </div>
            </div>
            {unitTotalError && <HelperText color="failure">{unitTotalError}</HelperText>}

            <div>
              <Label htmlFor="lab_type">Laboratory Type {(formData.lab_units ?? 0) > 0 ? "*" : ""}</Label>
              <Select
                id="lab_type"
                value={formData.lab_type || ""}
                onChange={handleInputChange}
                disabled={isLoadingRoomTypes || (formData.lab_units ?? 0) === 0}
                color={labTypeError ? "failure" : "gray"}
              >
                <option value="" hidden={true}>
                  {(formData.lab_units ?? 0) === 0 ? "No lab units (Disabled)" : "Select Laboratory Type..."}
                </option>
                {laboratoryRoomTypeList.map((type) => (
                  <option key={type.room_type_id} value={type.room_type_id}>
                    {type.value}
                  </option>
                ))}
              </Select>
              {labTypeError && (
                <HelperText color="failure">{labTypeError}</HelperText>
              )}
            </div>
          </div>
        </ModalBody>
        <ModalFooter className="flex flex-row items-center justify-between gap-3">
          <Button
            color="red"
            onClick={() => {
              setOpenEditModal(false);
              setOpenDeleteModal(true);
            }}
          >
            <HiOutlineTrash className="h-4 w-4 sm:mr-2" />
            <span className={"hidden sm:block"}>Delete</span>
          </Button>

          <div className="flex gap-2">
            <Button
              onClick={handleUpdateSubject}
              disabled={isFormInvalid || isPending}
            >
              Save Changes
            </Button>
            <Button color="alternative" onClick={handleCloseModals}>
              Cancel
            </Button>
          </div>
        </ModalFooter>
      </Modal>

      {/* --- MODAL: CONFIRM DELETE --- */}
      <Modal show={openDeleteModal} onClose={handleCloseModals} size="md">
        <ModalHeader>Confirm Delete</ModalHeader>
        <ModalBody className="max-h-[70vh] overflow-y-auto">
          <p className="max-w-prose break-words text-sm leading-6 text-gray-700 dark:text-gray-300 sm:text-base [overflow-wrap:anywhere]">
            Permanently delete this subject? This action cannot be undone.
          </p>
          <DeleteConfirmationDetails
            items={[
              { label: "Course code", value: selectedSubject?.course_code },
              { label: "Course name", value: selectedSubject?.course_name },
              { label: "Curriculum", value: selectedSubject?.curriculum },
              { label: "Program", value: selectedSubject?.program_code },
              { label: "Year / term", value: selectedSubject?.year_term },
              { label: "Lecture units", value: selectedSubject?.lecture_units },
              { label: "Lab units", value: selectedSubject?.lab_units },
              { label: "Lab type", value: selectedSubject?.lab_type_name || selectedSubject?.lab_type },
            ]}
          />
        </ModalBody>
        <ModalFooter className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <DeleteConfirmationButton
            isOpen={openDeleteModal}
            onConfirm={handleDeleteSubject}
            className="w-full sm:w-auto"
          >
            Confirm Delete
          </DeleteConfirmationButton>
          <Button className="w-full sm:w-auto" color="alternative" onClick={handleCloseModals}>
            Cancel
          </Button>
        </ModalFooter>
      </Modal>
    </div>
  );
}