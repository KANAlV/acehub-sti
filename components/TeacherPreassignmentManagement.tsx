"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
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
  Spinner,
  Toast,
  ToastToggle,
  Progress,
  Modal,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Tooltip,
  Badge,
  Label,
  Checkbox,
  Dropdown,
  DropdownItem,
  Accordion,
  AccordionPanel,
  AccordionTitle,
  AccordionContent,
  useThemeMode,
} from "flowbite-react";
import TablePaginationFooter from "@/components/TablePaginationFooter";
import DeleteConfirmationButton from "@/components/DeleteConfirmationButton";
import DeleteConfirmationDetails from "@/components/DeleteConfirmationDetails";
import {
  HiSearch,
  HiX,
  HiCheck,
  HiExclamation,
  HiClock,
  HiUserAdd,
  HiDotsVertical,
} from "react-icons/hi";
import { FaSortUp, FaSortDown } from "react-icons/fa";
import {
  assignSubjectsToSections,
  fetchSubjectsForGeneration,
  type CurriculumGenerationSelection,
  type SectionSubjectAssignment,
} from "@/app/actions/AutoScheduleGeneration";
import {
  fetchTeachersWithPreassignment,
  fetchTeachersCountWithPreassignment,
  TeacherPreassignmentSummaryRecord,
  fetchFacultyLoadConfig,
  Configuration,
  fetchDepartments,
  updateTeacherPreassignmentConfig,
  TeacherPreassignmentRecord,
  fetchCurricula,
  fetchPreassignmentTemplates,
  fetchTeacherPreassignments,
  fetchCurriculumById,
  fetchPrograms,
  ProgramRecord,
  fetchSubjectsDistinct,
  SubjectRecord,
  SubjectRequirementRecord,
  createTeacherPreassignment,
  createTeacherPreassignments,
  fetchSubjectAQClustersByCourse,
  SubjectAQClusterRecord,
  fetchTeachersWithAqFcceAndPreferences,
  TeacherAqItem,
  TeacherFcceItem,
  TeacherPreferences,
  getTeachersWithoutPreassignmentCount,
  deletePreassignmentTemplate,
  deleteTeacherPreassignment,
  PreassignmentTemplateConfig,
} from "@/app/actions/system";
import { DepartmentRecord } from "@/components/teachers/TeachersManagement";
import {
  HiBookOpen,
  HiChevronLeft,
  HiCog6Tooth,
  HiQuestionMarkCircle,
} from "react-icons/hi2";
import { useRouter } from "next/navigation";
import { getSectionSubjectOfferingKey } from "@/utils/autoScheduleTeacherAssignments";
import { filterCurriculaByProgram } from "@/utils/curriculumProgramFilter";
import { parseSubjectYearTerm } from "@/utils/subjectYearTerm";
import { getAssignedSectionSubjectKeys } from "@/utils/preassignmentTemplate";
import {
  calculateSectionAdjustedUnits,
  getMergedShsSubjectStudentCount,
  getShsSubjectMergeKey,
} from "@/utils/shsSubjectAggregation";
import { getShsSectionDisplayName } from "@/utils/shsScheduleGroups";
import {
  assignPreassignmentOfferings,
  getEffectivePrepLimits,
  matchesPreassignmentAutoAssignDepartment,
} from "@/utils/teacherPreassignmentAutoAssign";

/* FETCH BY ID / CURRICULUM FORMAT */
export interface CurriculumRecord {
  curriculum_id: string;
  curriculum_version: string;
  created_at: string;
}

type AssignableSubjectRecord = SubjectRecord;

function calculatePreassignmentSubjectLoad(
  subject: SubjectRecord | TeacherPreassignmentRecord,
  sourcePrograms: ProgramRecord[],
  sourceConfig: Configuration | null,
  sourceSubjects: (SubjectRecord | SubjectRequirementRecord)[],
) {
  const isMerged =
    "merge_lec_lab" in subject ? Boolean(subject.merge_lec_lab) : false;
  const lectureUnits = Number(subject.lecture_units || 0);
  const labUnits = Number(subject.lab_units || 0);
  const baseUnits = isMerged
    ? Math.max(lectureUnits, labUnits)
    : lectureUnits + labUnits;
  const isPreassignment = "merge_lec_lab" in subject;
  const subjectDetails = isPreassignment
    ? (sourceSubjects.find(
        (candidate) => candidate.subject_id === subject.subject_id,
      ) ?? {
        program_code: subject.program_code,
        course_code: subject.course_code || "",
        course_name: subject.subject_name || "",
        lecture_units: subject.lecture_units,
        lab_units: subject.lab_units,
        lab_type: null,
        year_term: subject.year_term,
        department: undefined,
      })
    : subject;
  const yearTerm = subjectDetails.year_term ?? subject.year_term;
  const parsedYearTerm = parseSubjectYearTerm(yearTerm);
  const yearMatch = yearTerm?.match(/(11|12|[1-4])/);
  const yrKey = parsedYearTerm?.yearLevel || (yearMatch ? yearMatch[1] : "1");
  const progCodeRaw =
    "program_code" in subject
      ? subject.program_code
      : subjectDetails.program_code;
  const deptRaw =
    "department" in subject ? subject.department : subjectDetails.department;
  const progCode =
    typeof progCodeRaw === "string"
      ? progCodeRaw.trim().toUpperCase()
      : typeof deptRaw === "string"
        ? deptRaw.trim().toUpperCase()
        : "";
  const program = sourcePrograms.find(
    (item) => item.program_code?.trim().toUpperCase() === progCode,
  );

  const shsMergeKey = getShsSubjectMergeKey(subjectDetails);
  let studentCount = 0;
  if (shsMergeKey) {
    studentCount = getMergedShsSubjectStudentCount(
      subjectDetails,
      sourceSubjects,
      sourcePrograms,
    );
  } else if (program?.students) {
    try {
      const studentsObj =
        typeof program.students === "string"
          ? (JSON.parse(program.students) as Record<string, unknown>)
          : (program.students as Record<string, unknown>);
      studentCount = Number(studentsObj[yrKey] || 0);
    } catch {
      studentCount = 0;
    }
  }

  const maxStudents = Number(sourceConfig?.max_students ?? 40);
  return calculateSectionAdjustedUnits(baseUnits, studentCount, maxStudents);
}

function calculateSectionOfferingLoad(
  subject: SubjectRecord | TeacherPreassignmentRecord,
): number {
  const lectureUnits = Number(subject.lecture_units || 0);
  const labUnits = Number(subject.lab_units || 0);
  const isMerged =
    "merge_lec_lab" in subject ? Boolean(subject.merge_lec_lab) : false;
  return isMerged ? Math.max(lectureUnits, labUnits) : lectureUnits + labUnits;
}

function getProgramStrandLabel(
  programCode: string | null | undefined,
): string | null {
  const normalizedCode = programCode?.trim();
  if (!normalizedCode) return null;

  return normalizedCode;
}

function haveSameCurriculumSubjects(
  first: SubjectRecord[],
  second: SubjectRecord[],
): boolean {
  if (first.length === 0 || first.length !== second.length) return false;

  const getSubjectSignature = (subject: SubjectRecord) =>
    JSON.stringify([
      subject.course_code.trim().toUpperCase(),
      subject.course_name.trim().toUpperCase(),
      Number(subject.lecture_units),
      Number(subject.lab_units),
      subject.lab_type?.trim().toUpperCase() ?? "",
      subject.lab_type_name?.trim().toUpperCase() ?? "",
      subject.year_term?.trim().toUpperCase() ?? "",
    ]);

  const firstSubjects = first.map(getSubjectSignature).sort();
  const secondSubjects = second.map(getSubjectSignature).sort();
  return firstSubjects.every(
    (signature, index) => signature === secondSubjects[index],
  );
}

interface TeacherPreassignmentManagementProps {
  preassignmentName: string;
  department?: string;
  initialDepartment?: string;
  canChooseDepartment?: boolean;
  canDeleteTemplate?: boolean;
  canManageCurriculumConstraints?: boolean;
}

interface DisplayWarningProps {
  count: number;
  dm: boolean;
}

interface AutoAssignProgressState {
  status: string;
  percentage: number;
  completed: number;
  total: number;
  matched: number;
  remaining: number;
  saved: boolean;
  finished: boolean;
}

export default function TeacherPreassignmentManagement({
  preassignmentName = "",
  department,
  initialDepartment,
  canChooseDepartment = false,
  canDeleteTemplate = false,
  canManageCurriculumConstraints = false,
}: TeacherPreassignmentManagementProps) {
  const router = useRouter();

  // --- Dark Mode ---
  const { computedMode } = useThemeMode();
  const isDarkMode = computedMode === "dark";

  // --- Data State ---
  const [config, setConfig] = useState<Configuration | null>(null);
  const [programs, setPrograms] = useState<ProgramRecord[]>([]);
  const [programsLoaded, setProgramsLoaded] = useState(false);
  const [unassignedCount, setUnassignedCount] = useState(0);
  const [teachers, setTeachers] = useState<TeacherPreassignmentSummaryRecord[]>(
    [],
  );
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [unassignedSubjects, setUnassignedSubjects] = useState<
    AssignableSubjectRecord[]
  >([]);
  const [unassignedSubjectsSearch, setUnassignedSubjectsSearch] = useState("");
  const [isLoadingUnassignedSubjects, setIsLoadingUnassignedSubjects] =
    useState(true);
  const [unassignedSubjectsError, setUnassignedSubjectsError] = useState("");
  const unassignedSubjectsLoadId = useRef(0);
  const teacherSummaryLoadId = useRef(0);
  const [
    unassignedSubjectRequirementsById,
    setUnassignedSubjectRequirementsById,
  ] = useState<Record<string, SubjectRequirementRecord>>({});
  const [sectionSubjectAssignments, setSectionSubjectAssignments] = useState<
    SectionSubjectAssignment[]
  >([]);
  const [assignedSectionSubjectKeys, setAssignedSectionSubjectKeys] = useState<
    Set<string>
  >(() => new Set());
  const [isUnassignedSubjectAQLoading, setIsUnassignedSubjectAQLoading] =
    useState(true);
  const [templateExists, setTemplateExists] = useState<boolean>(true);
  const [constraintsLoading, setConstraintsLoading] = useState(true);

  // --- Program/Strand Math Count Holder ---
  const [recommendedConstraints, setRecommendedConstraints] = useState(0);

  // --- Department State --- //
  const [allDepartments, setAllDepartments] = useState<string[]>([]);

  // --- Curricula ---
  const [curricula, setCurricula] = useState<CurriculumRecord[]>([]);
  const [curriculaSearch, setCurriculaSearch] = useState("");
  const duplicateCtParentCache = useRef(
    new Map<string, Promise<CurriculumRecord | null>>(),
  );
  const [selectedCurriculumFilter, setSelectedCurriculumFilter] =
    useState<string>("ALL");

  // --- Search & Filter State ---
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");
  const [departmentFilter, setDepartmentFilter] = useState<string>(
    department || initialDepartment || "All Departments",
  );

  // --- Pagination & Sorting State ---
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [maxRow] = useState<number>(10);
  const [sortBy, setSortBy] = useState<string>("surname");
  const [sortDir, setSortDir] = useState<"ASC" | "DESC">("ASC");
  const [totalCount, setTotalCount] = useState<number>(0);

  // --- Modal States ---
  const [openConfigModal, setOpenConfigModal] = useState(false);
  const [openAddModal, setOpenAddModal] = useState(false);
  const [openWarningModal, setOpenWarningModal] = useState(false);
  const [
    openUnmetRequirementsWarningModal,
    setOpenUnmetRequirementsWarningModal,
  ] = useState(false);
  const [openNoAQAssignedWarningModal, setOpenNoAQAssignedWarningModal] =
    useState(false);
  const [openDeleteModal, setOpenDeleteModal] = useState(false);
  const [openTemplateDeleteModal, setOpenTemplateDeleteModal] = useState(false);
  const [openAutoAssignConfirmModal, setOpenAutoAssignConfirmModal] =
    useState(false);
  const [openAutoAssignProgressModal, setOpenAutoAssignProgressModal] =
    useState(false);
  const [isAutoAssigning, setIsAutoAssigning] = useState(false);
  const [allowAutoAssignOverload, setAllowAutoAssignOverload] =
    useState(false);
  const [autoAssignProgress, setAutoAssignProgress] =
    useState<AutoAssignProgressState>({
      status: "",
      percentage: 0,
      completed: 0,
      total: 0,
      matched: 0,
      remaining: 0,
      saved: false,
      finished: false,
    });
  const [subjectToDelete, setSubjectToDelete] =
    useState<TeacherPreassignmentRecord | null>(null);
  const [isSubmittingDelete, setIsSubmittingDelete] = useState(false);
  const [isDeletingTemplate, setIsDeletingTemplate] = useState(false);

  // --- Form & Preassignment State ---
  const [selectedTeacherID, setSelectedTeacherID] = useState("");
  const [selectedTeacherName, setSelectedTeacherName] = useState("");
  const [selectedTeacherPreferences, setSelectedTeacherPreferences] =
    useState<TeacherPreferences | null>(null);
  const [qualificationTeacherID, setQualificationTeacherID] = useState("");
  const teacherQualificationLoadId = useRef(0);
  const [teacherPreassignments, setTeacherPreassignments] = useState<
    TeacherPreassignmentRecord[]
  >([]);
  const [isPreassignmentLoading, setIsPreassignmentLoading] =
    useState<boolean>(false);

  const [selectedSubjectToAssign, setSelectedSubjectToAssign] =
    useState<AssignableSubjectRecord | null>(null);
  const [selectedSectionCode, setSelectedSectionCode] = useState<string | null>(
    null,
  );

  // --- Add Modal FCCE States ---
  const [teacherFcce, setTeacherFcce] = useState<TeacherFcceItem[]>([]);

  // --- Subject AQ Clusters State ---
  const [subjectAQClusters, setSubjectAQClusters] = useState<
    SubjectAQClusterRecord[]
  >([]);
  const [TeacherAQ, setTeacherAQ] = useState<TeacherAqItem[]>([]);
  const [teacherPreferredSubjects, setTeacherPreferredSubjects] = useState<
    string[]
  >([]);
  const [isTeacherAQLoading, setIsTeacherAQLoading] = useState<boolean>(false);
  const [isAQLoading, setIsAQLoading] = useState<boolean>(false);

  // --- Config Consts ---
  const [curriculumAdd, setCurriculumAdd] = useState<CurriculumRecord[]>([]);
  const [curriculumYearSelections, setCurriculumYearSelections] = useState<
    Record<string, string[]>
  >({});
  const [selectedTertiaryTerm, setSelectedTertiaryTerm] =
    useState("Semester 1");
  const [selectedShsTerm, setSelectedShsTerm] = useState("Term 1");
  const [initialTemplateConfig, setInitialTemplateConfig] =
    useState<PreassignmentTemplateConfig>({
      active: false,
      tertiary_term: "Semester 1",
      shs_term: "Term 1",
      curricula: [],
    });
  const loadedTemplateConfigRef = useRef<string | null>(null);
  const [isSubmittingConfig, setIsSubmittingConfig] = useState<boolean>(false);

  // --- Add Consts ---
  const [isSubmittingAddPreAssignment, setIsSubmittingAddPreAssignment] =
    useState(false);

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

  useEffect(() => {
    document.title = "AceHub | Teacher Pre-Assignment";
  }, []);

  // Table search input
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setCurrentPage(1);
    }, 1500);
    return () => clearTimeout(handler);
  }, [searchTerm]);

  // Fetch Subject AQ Clusters when selectedSubjectToAssign changes
  useEffect(() => {
    async function getSubjectAQ() {
      if (!selectedSubjectToAssign) {
        setSubjectAQClusters([]);
        return;
      }

      setIsAQLoading(true);
      try {
        const res = await fetchSubjectAQClustersByCourse(
          selectedSubjectToAssign.course_code,
          selectedSubjectToAssign.program_code,
        );
        if (res.success && res.data) {
          setSubjectAQClusters(res.data);
        } else {
          setSubjectAQClusters([]);
        }
      } catch (err) {
        console.error("Error fetching subject AQ clusters:", err);
        setSubjectAQClusters([]);
      } finally {
        setIsAQLoading(false);
      }
    }

    void getSubjectAQ();
  }, [selectedSubjectToAssign]);

  const loadConfig = useCallback(async () => {
    const res = await fetchFacultyLoadConfig();
    if (res.success && res.data && res.data.length > 0) {
      setConfig(res.data[0]);
      return res.data[0];
    }
    return null;
  }, []);

  const isShsCurriculum = useCallback(
    (curriculum: CurriculumRecord): boolean => {
      if (!curriculum?.curriculum_version) return false;

      const versionUpper = curriculum.curriculum_version.trim().toUpperCase();
      return programs.some((program) => {
        const isNonTertiary = program.year_level?.toLowerCase() !== "tertiary";
        const programCode = program.program_code?.trim().toUpperCase();
        const parentProgramCode = programCode?.replace(/-CT$/, "");
        return (
          isNonTertiary &&
          Boolean(programCode) &&
          [programCode, parentProgramCode].some(
            (code) => code && versionUpper.includes(code),
          )
        );
      });
    },
    [programs],
  );

  const getCurriculumYearOptions = useCallback(
    (curriculum: CurriculumRecord) =>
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
          ],
    [isShsCurriculum],
  );

  const getDuplicateCtParent = useCallback(
    (curriculum: CurriculumRecord): Promise<CurriculumRecord | null> => {
      const curriculumVersion = curriculum.curriculum_version.trim();
      const parentVersion = curriculumVersion
        .replace(/-CT-/i, "-")
        .replace(/-CT$/i, "");
      if (parentVersion === curriculumVersion) return Promise.resolve(null);

      const cacheKey = curriculumVersion.toUpperCase();
      const cachedParent = duplicateCtParentCache.current.get(cacheKey);
      if (cachedParent) return cachedParent;

      const parentLookup = (async () => {
        try {
          const parentResponse = await fetchCurricula(
            parentVersion,
            "curriculum_version",
            "ASC",
            10,
            1,
          );
          const parent = parentResponse.data?.find(
            (item) =>
              item.curriculum_version.trim().toUpperCase() ===
              parentVersion.toUpperCase(),
          );
          if (!parentResponse.success || !parent) return null;

          const [curriculumSubjects, parentSubjects] = await Promise.all([
            fetchSubjectsDistinct(
              null,
              null,
              curriculumVersion,
              "course_code",
              "ASC",
              -1,
              1,
            ),
            fetchSubjectsDistinct(
              null,
              null,
              parent.curriculum_version,
              "course_code",
              "ASC",
              -1,
              1,
            ),
          ]);

          if (!curriculumSubjects.success || !parentSubjects.success) {
            return null;
          }

          return haveSameCurriculumSubjects(
            curriculumSubjects.data,
            parentSubjects.data,
          )
            ? parent
            : null;
        } catch {
          return null;
        }
      })();

      duplicateCtParentCache.current.set(cacheKey, parentLookup);
      return parentLookup;
    },
    [],
  );

  // --- Robust Template Config Effect for Initial Load & Updates ---
  useEffect(() => {
    if (
      !programsLoaded ||
      loadedTemplateConfigRef.current === preassignmentName
    ) {
      return;
    }
    loadedTemplateConfigRef.current = preassignmentName;

    setConstraintsLoading(true);
    async function loadTemplateConfigStandalone() {
      if (!preassignmentName || preassignmentName.trim() === "") {
        setCurriculumAdd([]);
        setCurriculumYearSelections({});
        setSelectedTertiaryTerm("Semester 1");
        setSelectedShsTerm("Term 1");
        setInitialTemplateConfig({
          active: false,
          tertiary_term: "Semester 1",
          shs_term: "Term 1",
          curricula: [],
        });
        setTemplateExists(false);
        setConstraintsLoading(false);
        return;
      }

      const fetchData = await fetchPreassignmentTemplates(preassignmentName);

      if (fetchData.success && fetchData.data && fetchData.data.length > 0) {
        setTemplateExists(true);
        const templateRecord = fetchData.data[0];
        let rawConfig: unknown = templateRecord.config;

        if (typeof rawConfig === "string") {
          try {
            rawConfig = JSON.parse(rawConfig);
          } catch (e) {
            console.error("Failed to parse template config string:", e);
          }
        }

        const configObject =
          rawConfig &&
          !Array.isArray(rawConfig) &&
          typeof rawConfig === "object"
            ? (rawConfig as Record<string, unknown>)
            : {};
        const configuredCurricula = Array.isArray(rawConfig)
          ? rawConfig
          : (configObject.items ??
            configObject.curricula ??
            configObject.curriculum_ids ??
            configObject.curriculum ??
            []);
        const curriculumEntries: {
          curriculum_id: string;
          curriculum_version?: string;
          selected_year_levels?: string[];
        }[] = [];

        if (Array.isArray(configuredCurricula)) {
          configuredCurricula.forEach((item) => {
            if (typeof item === "string") {
              curriculumEntries.push({ curriculum_id: item });
              return;
            }
            if (!item || typeof item !== "object") return;

            const curriculum = item as Record<string, unknown>;
            const curriculumId =
              curriculum.curriculum_id ?? curriculum.curriculumId;
            if (typeof curriculumId !== "string") return;

            const curriculumVersion =
              curriculum.curriculum_version ?? curriculum.curriculumVersion;
            const selectedYearLevels =
              curriculum.selected_year_levels ?? curriculum.selectedYearLevels;
            curriculumEntries.push({
              curriculum_id: curriculumId,
              ...(typeof curriculumVersion === "string"
                ? { curriculum_version: curriculumVersion }
                : {}),
              ...(Array.isArray(selectedYearLevels)
                ? {
                    selected_year_levels: selectedYearLevels.filter(
                      (year): year is string => typeof year === "string",
                    ),
                  }
                : {}),
            });
          });
        }

        const loadedCurricula = await Promise.all(
          curriculumEntries.map(async (entry) => {
            if (entry.curriculum_version) {
              return {
                entry,
                curriculum: {
                  curriculum_id: entry.curriculum_id,
                  curriculum_version: entry.curriculum_version,
                  created_at: "",
                } satisfies CurriculumRecord,
              };
            }

            try {
              const res = await fetchCurriculumById(entry.curriculum_id);
              if (res.success && res.data) {
                return { entry, curriculum: res.data };
              }
              return { entry, curriculum: null };
            } catch (error) {
              console.error(
                `Failed to load curriculum for ID ${entry.curriculum_id}:`,
                error,
              );
              return { entry, curriculum: null };
            }
          }),
        );

        const validItems = loadedCurricula.flatMap(({ entry, curriculum }) =>
          curriculum ? [{ entry, curriculum }] : [],
        );
        const normalizedItems = await Promise.all(
          validItems.map(async ({ entry, curriculum }) => {
            const canonicalCurriculum =
              (await getDuplicateCtParent(curriculum)) ?? curriculum;
            const availableYears = getCurriculumYearOptions(
              canonicalCurriculum,
            ).map((option) => option.value);

            return {
              curriculum: canonicalCurriculum,
              entry: {
                ...entry,
                curriculum_id: canonicalCurriculum.curriculum_id,
                curriculum_version: canonicalCurriculum.curriculum_version,
                selected_year_levels:
                  entry.selected_year_levels === undefined
                    ? availableYears
                    : entry.selected_year_levels.filter((year) =>
                        availableYears.includes(year),
                      ),
              },
            };
          }),
        );
        const uniqueItems = new Map<string, (typeof normalizedItems)[number]>();
        normalizedItems.forEach((item) => {
          const existing = uniqueItems.get(item.curriculum.curriculum_id);
          if (existing) {
            existing.entry.selected_year_levels = Array.from(
              new Set([
                ...existing.entry.selected_year_levels,
                ...item.entry.selected_year_levels,
              ]),
            );
          } else {
            uniqueItems.set(item.curriculum.curriculum_id, item);
          }
        });
        const selectedItems = Array.from(uniqueItems.values());
        const nextCurriculumYearSelections: Record<string, string[]> = {};
        selectedItems.forEach(({ entry, curriculum }) => {
          nextCurriculumYearSelections[curriculum.curriculum_id] =
            entry.selected_year_levels;
        });

        const curricula = selectedItems.map(({ curriculum }) => curriculum);
        const tertiaryTerm =
          typeof configObject.tertiary_term === "string"
            ? configObject.tertiary_term
            : "Semester 1";
        const shsTerm =
          typeof configObject.shs_term === "string"
            ? configObject.shs_term
            : "Term 1";
        const loadedConfig: PreassignmentTemplateConfig = {
          active:
            typeof configObject.active === "boolean"
              ? configObject.active
              : false,
          tertiary_term: tertiaryTerm,
          shs_term: shsTerm,
          curricula: selectedItems.map(({ entry, curriculum }) => ({
            curriculum_id: curriculum.curriculum_id,
            curriculum_version: curriculum.curriculum_version,
            selected_year_levels: entry.selected_year_levels,
          })),
        };

        setCurriculumAdd(curricula);
        setCurriculumYearSelections(nextCurriculumYearSelections);
        setSelectedTertiaryTerm(tertiaryTerm);
        setSelectedShsTerm(shsTerm);
        setInitialTemplateConfig(loadedConfig);
      } else {
        setTemplateExists(false);
        setCurriculumAdd([]);
        setCurriculumYearSelections({});
        setSelectedTertiaryTerm("Semester 1");
        setSelectedShsTerm("Term 1");
        setInitialTemplateConfig({
          active: false,
          tertiary_term: "Semester 1",
          shs_term: "Term 1",
          curricula: [],
        });
      }
      setConstraintsLoading(false);
    }

    void loadTemplateConfigStandalone();
  }, [
    getCurriculumYearOptions,
    getDuplicateCtParent,
    preassignmentName,
    programsLoaded,
  ]);

  useEffect(() => {
    let isCurrent = true;

    async function loadPrograms() {
      try {
        const response = await fetchPrograms(
          null,
          "all",
          "program_code",
          "ASC",
          0,
        );
        if (!isCurrent) return;

        if (response.success && response.data) {
          setPrograms(response.data);
          setRecommendedConstraints(response.data.length);
        } else {
          triggerToast(
            response.error || "Failed to fetch Strand/Programs.",
            "error",
          );
        }
      } catch (error) {
        if (isCurrent) {
          console.error("Failed to fetch Strand/Programs:", error);
          triggerToast("Failed to fetch Strand/Programs.", "error");
        }
      } finally {
        if (isCurrent) setProgramsLoaded(true);
      }
    }

    void loadPrograms();
    return () => {
      isCurrent = false;
    };
  }, [triggerToast]);

  // Load Table Data and Count on Page Load/Filter Change
  const loadData = useCallback(async () => {
    const requestId = ++teacherSummaryLoadId.current;
    setIsLoading(true);
    setTeachers([]);
    setUnassignedCount(0);

    const configPromise = loadConfig();
    const [resData, countRes, countUnassignedRes] = await Promise.all([
      fetchTeachersWithPreassignment(
        preassignmentName,
        debouncedSearch,
        "Active",
        departmentFilter,
        sortBy,
        sortDir,
        maxRow,
        currentPage,
      ),
      fetchTeachersCountWithPreassignment(
        preassignmentName,
        debouncedSearch,
        "Active",
        departmentFilter,
      ),
      department
        ? Promise.resolve({ success: true, count: 0 })
        : getTeachersWithoutPreassignmentCount(preassignmentName),
    ]);
    await configPromise;

    if (requestId !== teacherSummaryLoadId.current) return;

    if (resData.success && resData.data) {
      setTeachers(resData.data);
    } else {
      triggerToast(
        resData.error || "Failed to load teachers with pre-assignment metrics.",
        "error",
      );
    }

    if (requestId !== teacherSummaryLoadId.current) return;

    if (countRes.success) {
      setTotalCount(countRes.count);
    }

    if (countUnassignedRes.success) {
      setUnassignedCount(countUnassignedRes.count);
    } else {
      const countUnassignedError =
        "error" in countUnassignedRes ? countUnassignedRes.error : undefined;
      triggerToast(
        countUnassignedError ||
          "Failed to fetch unassigned teachers count with pre-assignment metrics.",
        "error",
      );
    }

    setIsLoading(false);
  }, [
    preassignmentName,
    debouncedSearch,
    departmentFilter,
    sortBy,
    sortDir,
    maxRow,
    currentPage,
    triggerToast,
    department,
    loadConfig,
  ]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // --- Curricula Search ---
  useEffect(() => {
    let cancelled = false;

    async function getCurricula() {
      const curriculaData = await fetchCurricula(curriculaSearch);

      if (curriculaData.success) {
        const normalizedCurricula = await Promise.all(
          curriculaData.data.map(
            async (item) => (await getDuplicateCtParent(item)) ?? item,
          ),
        );
        const uniqueCurricula = Array.from(
          new Map(
            normalizedCurricula.map((item) => [item.curriculum_id, item]),
          ).values(),
        );

        if (!cancelled) {
          setCurricula(uniqueCurricula);
        }
      } else {
        if (!cancelled) {
          triggerToast(
            curriculaData.error || "Failed to load curricula data.",
            "error",
          );
        }
      }
    }

    function limitCurriculaSearch() {
      if (curriculaSearch.length >= 2) {
        void getCurricula();
      } else {
        setCurricula([]);
      }
    }

    limitCurriculaSearch();
    return () => {
      cancelled = true;
    };
  }, [curriculaSearch, getDuplicateCtParent, triggerToast]);

  useEffect(() => {
    if (department && !canChooseDepartment) return;

    async function loadAllDepartments() {
      const response = await fetchDepartments("", "dept_name", "ASC", 0, 1);
      if (response?.success && response.data) {
        const names = (response.data as DepartmentRecord[]).map(
          (d) => d.dept_name,
        );
        setAllDepartments(names);
      }
    }
    void loadAllDepartments();
  }, [department, canChooseDepartment]);

  // Sorting Handler
  const handleSorting = (column: string) => {
    if (sortBy === column) {
      setSortDir((prev) => (prev === "ASC" ? "DESC" : "ASC"));
    } else {
      setSortBy(column);
      setSortDir("ASC");
    }
  };

  // Helper to map employment type to config limits keys (facultyLoadLimit + overload_max)
  const getLimitsForTeacher = (employmentType: string) => {
    const normalized = employmentType?.toLowerCase() || "";
    const overloadMaxConfig = Number(config?.overload_max ?? 0);

    if (
      normalized.includes("part-time full load") ||
      normalized.includes("part_time_full_load")
    ) {
      const facultyLoadLimit = Number(
        config?.faculty_load?.part_time_full_load ?? 0,
      );
      return {
        prepLimit: Number(config?.prep_limits?.part_time_full_load ?? 0),
        facultyLoadLimit,
        overloadMax: facultyLoadLimit + overloadMaxConfig,
      };
    } else if (normalized.includes("part")) {
      const facultyLoadLimit = Number(config?.faculty_load?.part_time ?? 0);
      return {
        prepLimit: Number(config?.prep_limits?.part_time ?? 0),
        facultyLoadLimit,
        overloadMax: facultyLoadLimit + overloadMaxConfig,
      };
    } else {
      const facultyLoadLimit = Number(config?.faculty_load?.full_time ?? 0);
      return {
        prepLimit: Number(config?.prep_limits?.full_time ?? 0),
        facultyLoadLimit,
        overloadMax: facultyLoadLimit + overloadMaxConfig,
      };
    }
  };

  // Helper to calculate subject load matching the database function (incorporating student scaling)
  const calculateSubjectLoad = (
    subject: SubjectRecord | TeacherPreassignmentRecord,
    sourcePrograms: ProgramRecord[] = programs,
    sourceConfig: Configuration | null = config,
    sourceSubjects: (
      SubjectRecord | SubjectRequirementRecord
    )[] = Object.values(unassignedSubjectRequirementsById),
  ) =>
    calculatePreassignmentSubjectLoad(
      subject,
      sourcePrograms,
      sourceConfig,
      sourceSubjects,
    );

  // Helper to calculate projected prep count (treating same course_name as a single prep)
  const calculateProjectedPrepCount = (newSubject: SubjectRecord | null) => {
    const existingNames = teacherPreassignments.map((assignment) =>
      (assignment.subject_name || "").trim().toLowerCase(),
    );
    const uniquePreps = new Set(existingNames);
    if (newSubject && newSubject.course_name) {
      uniquePreps.add(newSubject.course_name.trim().toLowerCase());
    }
    return uniquePreps.size;
  };

  const getAQMatchStatus = useCallback(
    (clusters: SubjectAQClusterRecord[] = subjectAQClusters) => {
      const teacherAQList = TeacherAQ.filter(
        (t) => t.approved === "Approved",
      ).map((t) => (t.aq || "").trim().toLowerCase());

      const parseList = (val: unknown): string[] => {
        if (Array.isArray(val)) return val;
        if (typeof val === "string") {
          const cleaned = val.replace(/^\{|}$/g, "").trim();
          if (!cleaned || cleaned === "NULL") return [];
          return (
            cleaned
              .match(/(".*?"|[^",\s]+)(?=\s*,|\s*$)/g)
              ?.map((s) => s.replace(/^"|"$/g, "")) ||
            cleaned.split(",").map((s) => s.trim())
          );
        }
        return [];
      };

      let hasAnyAQ = false;
      let allMatched = true;

      if (clusters.length > 0) {
        clusters.forEach((row) => {
          const aqs = parseList(row.aq_list);
          if (aqs.length > 0) {
            hasAnyAQ = true;
            aqs.forEach((aq) => {
              if (!teacherAQList.includes(aq.trim().toLowerCase())) {
                allMatched = false;
              }
            });
          }
        });
      }

      return {
        teacherAQList,
        parseList,
        isFullyMatched: hasAnyAQ && allMatched,
      };
    },
    [TeacherAQ, subjectAQClusters],
  );

  const isSubjectAQQualified = useCallback(
    (clusters: SubjectAQClusterRecord[]) => {
      const aqCompute = getAQMatchStatus(clusters);
      const hasNoAQsAssigned =
        clusters.length === 0 ||
        clusters.every((row) => {
          const clusterNames = aqCompute.parseList(row.cluster_names);
          const aqs = aqCompute.parseList(row.aq_list);
          return clusterNames.length === 0 && aqs.length === 0;
        });

      if (hasNoAQsAssigned) return false;

      const isNoAQRequired = clusters.every((row) => {
        const aqs = aqCompute.parseList(row.aq_list);
        return aqs.length === 1 && aqs[0].toUpperCase() === "NULL";
      });

      return isNoAQRequired || aqCompute.isFullyMatched;
    },
    [getAQMatchStatus],
  );

  const isSubjectRequirementAQQualified = useCallback(
    (requiredAqs: string[]) => {
      const teacherAQList = TeacherAQ.filter(
        (teacherAQ) => teacherAQ.approved === "Approved",
      ).map((teacherAQ) => (teacherAQ.aq || "").trim().toLowerCase());
      const normalizedRequiredAqs = Array.isArray(requiredAqs)
        ? requiredAqs
            .map((aq) => aq.trim().toLowerCase())
            .filter((aq) => aq && aq !== "null")
        : [];

      return (
        normalizedRequiredAqs.length > 0 &&
        normalizedRequiredAqs.every((aq) => teacherAQList.includes(aq))
      );
    },
    [TeacherAQ],
  );

  // Helper to check if teacher has fully matched AQs for selected subject
  const checkIsFullyMatched = () => {
    if (!selectedSubjectToAssign) return true;
    return isSubjectAQQualified(subjectAQClusters);
  };

  // --- FCCE Match Status Helper ---
  const getFCCEMatchStatus = useCallback(
    (
      subject: Pick<
        SubjectRecord,
        "course_name"
      > | null = selectedSubjectToAssign,
    ) => {
      if (!subject) {
        return { hasRecord: false, passed: false };
      }

      const selectedCourseName = (subject.course_name || "")
        .trim()
        .toLowerCase();

      const matchingFcces = teacherFcce.filter(
        (f) => (f.course_name || "").trim().toLowerCase() === selectedCourseName,
      );

      if (matchingFcces.length === 0) {
        return { hasRecord: false, passed: false };
      }

      return {
        hasRecord: true,
        passed: matchingFcces.some((fcce) => Boolean(fcce.pass)),
      };
    },
    [selectedSubjectToAssign, teacherFcce],
  );

  // Close Config Modal
  function closeConfigModal() {
    setOpenConfigModal(false);
    setCurriculaSearch("");
    setSelectedCurriculumFilter("ALL");
    setCurriculumAdd(
      initialTemplateConfig.curricula.map((curriculum) => ({
        curriculum_id: curriculum.curriculum_id,
        curriculum_version: curriculum.curriculum_version,
        created_at: "",
      })),
    );
    setCurriculumYearSelections(
      Object.fromEntries(
        initialTemplateConfig.curricula.map((curriculum) => [
          curriculum.curriculum_id,
          curriculum.selected_year_levels,
        ]),
      ),
    );
    setSelectedTertiaryTerm(initialTemplateConfig.tertiary_term);
    setSelectedShsTerm(initialTemplateConfig.shs_term);
    setIsSubmittingConfig(false);
  }

  // Close Add Modal
  function closeAddModal() {
    setOpenAddModal(false);
    setSelectedSubjectToAssign(null);
    setSelectedSectionCode(null);
    setSubjectAQClusters([]);
    setIsSubmittingAddPreAssignment(false);
  }

  // Function that loads teacher pre-assignments using fetchTeacherPreassignments()
  async function loadTeacherData(teacher_id: string, teacherName: string) {
    setSelectedTeacherID(teacher_id);
    setSelectedTeacherName(teacherName);
    setIsPreassignmentLoading(true);
    setTeacherPreassignments([]);

    const res = await fetchTeacherPreassignments(teacher_id, preassignmentName);
    if (res.success && res.data) {
      setTeacherPreassignments(
        res.data.filter((assignment) => assignment.is_active !== false),
      );
    } else {
      triggerToast(
        res.error || "Failed to load teacher pre-assignments.",
        "error",
      );
    }
    setIsPreassignmentLoading(false);
  }

  const fetchConfirmedSectionSubjectKeys = async (
    teacherId: string,
    expectedKeys?: ReadonlySet<string>,
  ) => {
    const confirmedKeys = new Set<string>();
    let offset = 0;
    const pageSize = 100;

    while (true) {
      const response = await fetchTeacherPreassignments(
        teacherId,
        preassignmentName,
        pageSize,
        offset,
      );
      if (!response.success || !response.data) {
        throw new Error(response.error || "Failed to verify assignments.");
      }

      getAssignedSectionSubjectKeys(response.data).forEach((key) =>
        confirmedKeys.add(key),
      );

      if (
        (expectedKeys &&
          Array.from(expectedKeys).every((key) => confirmedKeys.has(key))) ||
        response.data.length < pageSize
      ) {
        break;
      }
      offset += pageSize;
    }

    return confirmedKeys;
  };

  const loadUnassignedSubjects = useCallback(async () => {
    if (constraintsLoading) return;

    const requestId = ++unassignedSubjectsLoadId.current;
    const curriculumIds = curriculumAdd.map((item) => item.curriculum_id);

    if (curriculumIds.length === 0) {
      setUnassignedSubjectRequirementsById({});
      setUnassignedSubjects([]);
      setSectionSubjectAssignments([]);
      setAssignedSectionSubjectKeys(new Set());
      setUnassignedSubjectsError("");
      setIsLoadingUnassignedSubjects(false);
      setIsUnassignedSubjectAQLoading(false);
      return;
    }

    setIsLoadingUnassignedSubjects(true);
    setUnassignedSubjectsError("");

    try {
      setIsUnassignedSubjectAQLoading(true);
      const curriculumSelections: CurriculumGenerationSelection[] =
        curriculumAdd.map((curriculum) => ({
          curriculumId: curriculum.curriculum_id,
          curriculumVersion: curriculum.curriculum_version,
          selectedYearLevels:
            curriculumYearSelections[curriculum.curriculum_id] ??
            getCurriculumYearOptions(curriculum).map((option) => option.value),
        }));
      const response = await fetchSubjectsForGeneration(
        curriculumIds,
        selectedTertiaryTerm,
        selectedShsTerm,
        curriculumSelections,
        null,
      );
      console.log("Fetched subjects for generation:", response);
      if (requestId !== unassignedSubjectsLoadId.current) return;
      if (!response.success) {
        throw new Error(
          response.error || "Failed to fetch subjects for generation.",
        );
      }
      const requirements = response.data;

      if (requirements.length === 0) {
        setUnassignedSubjectRequirementsById({});
        setUnassignedSubjects([]);
        setSectionSubjectAssignments([]);
        setAssignedSectionSubjectKeys(new Set());
        setIsUnassignedSubjectAQLoading(false);
        setUnassignedSubjectsError(
          "No subjects match the configured curricula, year levels, and selected term.",
        );
        return;
      }

      const sectionAssignmentsResponse = await assignSubjectsToSections(
        preassignmentName,
        selectedTertiaryTerm,
        undefined,
        requirements,
        selectedShsTerm,
      );
      if (!sectionAssignmentsResponse.success) {
        throw new Error(
          sectionAssignmentsResponse.error ||
            "Failed to generate sections for the selected student counts.",
        );
      }

      const requirementsBySubject = requirements.reduce<
        Record<string, SubjectRequirementRecord>
      >((subjectRequirements, requirement) => {
        subjectRequirements[requirement.subject_id] = requirement;
        return subjectRequirements;
      }, {});
      setUnassignedSubjectRequirementsById(requirementsBySubject);
      setSectionSubjectAssignments(sectionAssignmentsResponse.assignments);
      setIsUnassignedSubjectAQLoading(false);

      const subjects: SubjectRecord[] = requirements.map((requirement) => ({
        ...requirement,
        lab_type_name: null,
      }));
      const assignedSectionSubjectKeys = new Set<string>();
      let offset = 0;
      const pageSize = 100;

      while (true) {
        const response = await fetchTeacherPreassignments(
          "",
          preassignmentName,
          pageSize,
          offset,
        );
        if (!response.success || !response.data) {
          throw new Error(response.error || "Failed to fetch assignments.");
        }

        getAssignedSectionSubjectKeys(response.data).forEach((key) =>
          assignedSectionSubjectKeys.add(key),
        );

        if (response.data.length < pageSize) break;
        offset += pageSize;
      }

      if (requestId !== unassignedSubjectsLoadId.current) return;
      setAssignedSectionSubjectKeys(assignedSectionSubjectKeys);

      const subjectGroups = new Map<string, SubjectRecord[]>();
      subjects.forEach((subject) => {
        if (!subject.subject_id) return;
        const mergeKey = getShsSubjectMergeKey(subject);
        const groupKey = mergeKey
          ? `shs:${mergeKey}`
          : `subject:${subject.subject_id}`;
        const group = subjectGroups.get(groupKey) || [];
        group.push(subject);
        subjectGroups.set(groupKey, group);
      });

      const uniqueSubjects = new Map<string, SubjectRecord>();
      subjectGroups.forEach((group) => {
        const subject = group[0];
        uniqueSubjects.set(subject.subject_id, subject);
      });

      if (requestId === unassignedSubjectsLoadId.current) {
        setUnassignedSubjects(Array.from(uniqueSubjects.values()));
      }
    } catch (error) {
      console.error("Failed to load unassigned subjects:", error);
      if (requestId === unassignedSubjectsLoadId.current) {
        setUnassignedSubjects([]);
        setUnassignedSubjectRequirementsById({});
        setSectionSubjectAssignments([]);
        setAssignedSectionSubjectKeys(new Set());
        setIsUnassignedSubjectAQLoading(false);
        setUnassignedSubjectsError("Unable to load unassigned subjects.");
      }
    } finally {
      if (requestId === unassignedSubjectsLoadId.current) {
        setIsLoadingUnassignedSubjects(false);
      }
    }
  }, [
    constraintsLoading,
    curriculumAdd,
    curriculumYearSelections,
    getCurriculumYearOptions,
    preassignmentName,
    selectedShsTerm,
    selectedTertiaryTerm,
    triggerToast,
  ]);

  useEffect(() => {
    void loadUnassignedSubjects();
  }, [loadUnassignedSubjects]);

  async function fetchSelectedTeacherQualifications(
    pscs_id: string,
    requestId: number,
  ) {
    setIsTeacherAQLoading(true);
    setTeacherAQ([]);
    setTeacherPreferredSubjects([]);
    setTeacherFcce([]);
    setSelectedTeacherPreferences(null);
    try {
      const response = await fetchTeachersWithAqFcceAndPreferences(pscs_id);
      console.log("Fetched selected teacher qualifications:", response);
      if (requestId !== teacherQualificationLoadId.current) return;
      if (!response.success) {
        triggerToast(
          response.error || "Failed to load teacher qualifications.",
          "error",
        );
        return;
      }

      const selectedTeacher = response.data.find(
        (teacher) => teacher.pscs_id === pscs_id,
      );
      if (!selectedTeacher) {
        triggerToast(
          "Failed to load selected teacher qualifications.",
          "error",
        );
        return;
      }

      setSelectedTeacherPreferences(selectedTeacher.preferences);
      setTeacherAQ(
        selectedTeacher.aqs.filter((aq) => aq.approved === "Approved"),
      );
      setTeacherPreferredSubjects(
        Array.isArray(selectedTeacher.preferences?.preferred_subjects)
          ? selectedTeacher.preferences.preferred_subjects
          : [],
      );
      const activeFcce = selectedTeacher.fcces.filter(
        (fcce) => fcce.archived !== true,
      );
      setTeacherFcce(activeFcce);
    } catch (error) {
      if (requestId === teacherQualificationLoadId.current) {
        console.error("Failed to load teacher qualifications:", error);
        triggerToast("Failed to load teacher qualifications.", "error");
      }
    } finally {
      if (requestId === teacherQualificationLoadId.current) {
        setIsTeacherAQLoading(false);
      }
    }
  }

  // Add Curriculum Helper
  const handleAddCurriculum = (input: CurriculumRecord) => {
    setCurriculaSearch("");
    setCurriculumAdd((prev) => [...prev, input]);
    setCurriculumYearSelections((previous) => ({
      ...previous,
      [input.curriculum_id]:
        previous[input.curriculum_id] ??
        getCurriculumYearOptions(input).map((option) => option.value),
    }));
  };

  const handleRemoveCurriculum = (curriculum: CurriculumRecord) => {
    setCurriculumAdd((previous) =>
      previous.filter(
        (item) => item.curriculum_id !== curriculum.curriculum_id,
      ),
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

  // Handle Opening Config Modal
  function handleOpenConfigModal() {
    setIsSubmittingConfig(false);
    setOpenConfigModal(true);
  }

  function getCurrentTemplateConfig(): PreassignmentTemplateConfig {
    return {
      active: initialTemplateConfig.active,
      tertiary_term: selectedTertiaryTerm,
      shs_term: selectedShsTerm,
      curricula: curriculumAdd.map((curriculum) => {
        const availableYears = getCurriculumYearOptions(curriculum).map(
          (option) => option.value,
        );
        const selectedYears =
          curriculumYearSelections[curriculum.curriculum_id] ?? availableYears;

        return {
          curriculum_id: curriculum.curriculum_id,
          curriculum_version: curriculum.curriculum_version,
          selected_year_levels: availableYears.filter((year) =>
            selectedYears.includes(year),
          ),
        };
      }),
    };
  }

  // Check if template configuration has changed
  const hasChanges = () => {
    return (
      JSON.stringify(getCurrentTemplateConfig()) !==
      JSON.stringify(initialTemplateConfig)
    );
  };

  /* MODAL CRUD FUNCTIONS */
  async function updateConfig() {
    if (isSubmittingConfig || !hasChanges()) return;

    setIsSubmittingConfig(true);
    const templateConfig = getCurrentTemplateConfig();

    const res = await updateTeacherPreassignmentConfig(
      preassignmentName,
      templateConfig,
    );

    if (res.success) {
      triggerToast("Pre-assignment config updated successfully!", "success");
      setInitialTemplateConfig(templateConfig);
      setOpenConfigModal(false);
      void loadData();
    } else {
      triggerToast(
        res.error || "Failed to update pre-assignments config.",
        "error",
      );
      setIsSubmittingConfig(false);
    }
  }

  // Actual submission handler
  const executeAddPreAssignment = async () => {
    if (
      !selectedTeacherID ||
      !selectedSubjectToAssign ||
      !selectedSectionCode
    ) {
      return;
    }

    setIsSubmittingAddPreAssignment(true);

    const res = await createTeacherPreassignment(
      preassignmentName,
      selectedTeacherID,
      selectedSubjectToAssign.subject_id,
      selectedSectionCode,
    );

    if (res.success) {
      const expectedOfferingKey = getSectionSubjectOfferingKey(
        selectedSectionCode,
        selectedSubjectToAssign.subject_id,
      );
      let isAssignmentConfirmed = false;
      let verificationError = "";
      try {
        const confirmedKeys = await fetchConfirmedSectionSubjectKeys(
          selectedTeacherID,
          new Set([expectedOfferingKey]),
        );
        isAssignmentConfirmed = confirmedKeys.has(expectedOfferingKey);
      } catch (error) {
        verificationError =
          error instanceof Error
            ? error.message
            : "Failed to verify the saved subject assignment.";
      }

      if (isAssignmentConfirmed) {
        setAssignedSectionSubjectKeys((previous) =>
          new Set([...previous, expectedOfferingKey]),
        );
        triggerToast("Subject pre-assigned successfully!", "success");
      } else {
        triggerToast(
          verificationError
            ? `The assignment was saved, but could not be verified. The subject remains in the unassigned list. ${verificationError}`
            : "The assignment was saved, but could not be confirmed. The subject remains in the unassigned list.",
          "warning",
        );
      }
      setOpenWarningModal(false);
      setOpenUnmetRequirementsWarningModal(false);
      setOpenNoAQAssignedWarningModal(false);
      closeAddModal();
      void loadData();
      void loadTeacherData(selectedTeacherID, selectedTeacherName);
    } else {
      triggerToast(
        res.error || "Failed to create teacher preassignment.",
        "error",
      );
    }

    setIsSubmittingAddPreAssignment(false);
  };

  const handleAutoAssignSubjects = async () => {
    if (isAutoAssigning) return;

    setOpenAutoAssignConfirmModal(false);
    setOpenAutoAssignProgressModal(true);
    setIsAutoAssigning(true);
    setAutoAssignProgress({
      status: "Fetching current teacher, curriculum, and workload data...",
      percentage: 5,
      completed: 0,
      total: 0,
      matched: 0,
      remaining: 0,
      saved: false,
      finished: false,
    });

    let matchedCount = 0;
    let unassignedCount = 0;
    let assignmentsSaved = false;

    try {
      const [teacherCountResponse, qualificationResponse, configResponse] =
        await Promise.all([
          fetchTeachersCountWithPreassignment(
            preassignmentName,
            null,
            "Active",
            departmentFilter,
          ),
          fetchTeachersWithAqFcceAndPreferences(),
          fetchFacultyLoadConfig(),
        ]);

      if (!teacherCountResponse.success) {
        throw new Error(
          teacherCountResponse.error || "Failed to fetch active teachers.",
        );
      }
      if (!qualificationResponse.success) {
        throw new Error(
          qualificationResponse.error ||
            "Failed to fetch teacher qualifications.",
        );
      }

      const activeConfig = configResponse.data?.[0] ?? config;
      if (!activeConfig) {
        throw new Error("Faculty load configuration is unavailable.");
      }

      const teacherPageSize = 100;
      const teacherPageCount = Math.ceil(
        Number(teacherCountResponse.count) / teacherPageSize,
      );
      const teacherPages = await Promise.all(
        Array.from({ length: teacherPageCount }, (_, index) =>
          fetchTeachersWithPreassignment(
            preassignmentName,
            null,
            "Active",
            departmentFilter,
            "surname",
            "ASC",
            teacherPageSize,
            index + 1,
          ),
        ),
      );
      const failedTeacherPage = teacherPages.find(
        (response) => !response.success,
      );
      if (failedTeacherPage && !failedTeacherPage.success) {
        throw new Error(
          failedTeacherPage.error || "Failed to fetch current teacher loads.",
        );
      }

      const teacherSummaries = teacherPages.flatMap((response) =>
        response.success ? response.data : [],
      );
      const summaryByTeacherId = new Map(
        teacherSummaries.map((teacher) => [teacher.teacher_id, teacher]),
      );
      const activeTeachers = qualificationResponse.data
        .filter(
          (teacher) =>
            summaryByTeacherId.has(teacher.teacher_id) &&
            matchesPreassignmentAutoAssignDepartment(
              teacher.department,
              departmentFilter,
            ) &&
            (!teacher.status || teacher.status.toLowerCase() !== "inactive"),
        )
        .map((teacher) => {
          const summary = summaryByTeacherId.get(teacher.teacher_id)!;
          return {
            ...teacher,
            employment_type: teacher.employment_type || summary.employment_type,
            currentLoad: Number(summary.total_load || 0),
          };
        });

      if (activeTeachers.length === 0) {
        throw new Error(
          "No active teachers are available for auto-assignment.",
        );
      }

      setAutoAssignProgress((previous) => ({
        ...previous,
        status:
          "Checking the latest preassignments and estimating subject units and preps...",
        percentage: 25,
      }));

      const teacherPreps = new Map<string, Set<string>>();
      let offset = 0;
      const assignmentPageSize = 100;
      while (true) {
        const response = await fetchTeacherPreassignments(
          "",
          preassignmentName,
          assignmentPageSize,
          offset,
        );
        if (!response.success || !response.data) {
          throw new Error(
            response.error || "Failed to fetch current preassignments.",
          );
        }

        response.data.forEach((assignment) => {
          if (assignment.is_active === false) return;
          const prepName = assignment.subject_name?.trim().toLowerCase();
          if (!prepName) return;

          const preps = teacherPreps.get(assignment.teacher_id) ?? new Set();
          preps.add(prepName);
          teacherPreps.set(assignment.teacher_id, preps);
        });
        if (response.data.length < assignmentPageSize) break;
        offset += assignmentPageSize;
      }

      const getTeacherLoadLimit = (employmentType: string | null) => {
        const normalized = (employmentType || "full_time").toLowerCase();
        if (
          normalized.includes("part-time full load") ||
          normalized.includes("part_time_full_load")
        ) {
          return Number(activeConfig.faculty_load?.part_time_full_load ?? 18);
        }
        if (normalized.includes("part")) {
          return Number(activeConfig.faculty_load?.part_time ?? 12);
        }
        return Number(activeConfig.faculty_load?.full_time ?? 21);
      };
      const effectivePrepLimits = getEffectivePrepLimits(
        activeConfig.prep_limits,
      );
      const getTeacherPrepLimit = (employmentType: string | null) => {
        const normalized = (employmentType || "full_time").toLowerCase();
        if (
          normalized.includes("part-time full load") ||
          normalized.includes("part_time_full_load")
        ) {
          return effectivePrepLimits.part_time_full_load;
        }
        if (normalized.includes("part")) {
          return effectivePrepLimits.part_time;
        }
        return effectivePrepLimits.full_time;
      };
      const overloadLimit = Number(activeConfig.overload_max ?? 3);
      const autoAssignResult = assignPreassignmentOfferings(
        unassignedSubjectOfferings.map(({ sectionCode, subject }) => ({
          subject,
          sectionCode,
          requiredAqs: Array.isArray(
            unassignedSubjectRequirementsById[subject.subject_id]?.required_aqs,
          )
            ? unassignedSubjectRequirementsById[subject.subject_id].required_aqs
            : [],
          units: calculateSectionOfferingLoad(subject),
        })),
        activeTeachers.map((teacher) => ({
          teacher_id: teacher.teacher_id,
          department: teacher.department,
          employment_type: teacher.employment_type,
          currentLoad: teacher.currentLoad,
          loadLimit: getTeacherLoadLimit(teacher.employment_type),
          overloadLimit,
          prepLimit: getTeacherPrepLimit(teacher.employment_type),
          preferences: teacher.preferences,
          aqs: teacher.aqs,
          fcces: teacher.fcces,
        })),
        teacherPreps,
        departmentFilter,
        allowAutoAssignOverload,
      );
      const assignments = autoAssignResult.assignments;
      unassignedCount = autoAssignResult.unassignedCount;

      matchedCount = assignments.length;
      setAutoAssignProgress((previous) => ({
        ...previous,
        status: `Matched ${matchedCount} subject${matchedCount === 1 ? "" : "s"}. Saving assignments...`,
        percentage: 75,
        completed: autoAssignResult.totalCount,
        total: autoAssignResult.totalCount,
        matched: matchedCount,
        remaining: unassignedCount,
      }));

      if (assignments.length > 0) {
        const saveResponse = await createTeacherPreassignments(
          preassignmentName,
          assignments.map(({ subject, sectionCode, teacherId }) => ({
            teacherId,
            subjectId: subject.subject_id,
            sectionCode,
          })),
        );
        if (!saveResponse.success) {
          throw new Error(
            saveResponse.error || "Failed to save teacher preassignments.",
          );
        }
        assignmentsSaved = true;
      }

      setAutoAssignProgress((previous) => ({
        ...previous,
        status: "Verifying saved assignments and refreshing teacher data...",
        percentage: 90,
        saved: assignmentsSaved,
      }));

      let confirmedAssignmentCount = 0;
      if (assignmentsSaved) {
        const expectedKeys = new Set(
          assignments.map(({ subject, sectionCode }) =>
            getSectionSubjectOfferingKey(sectionCode, subject.subject_id),
          ),
        );
        const confirmedKeys = await fetchConfirmedSectionSubjectKeys(
          "",
          expectedKeys,
        );
        confirmedAssignmentCount = Array.from(expectedKeys).filter((key) =>
          confirmedKeys.has(key),
        ).length;
        setAssignedSectionSubjectKeys((previous) =>
          new Set([...previous, ...confirmedKeys]),
        );
      }

      await Promise.all([
        loadData(),
        selectedTeacherID
          ? loadTeacherData(selectedTeacherID, selectedTeacherName)
          : Promise.resolve(),
      ]);
      router.refresh();

      setAutoAssignProgress((previous) => ({
        ...previous,
        status: assignmentsSaved
          ? `Saved ${matchedCount} teacher preassignment${matchedCount === 1 ? "" : "s"}; confirmed ${confirmedAssignmentCount} assignment${confirmedAssignmentCount === 1 ? "" : "s"}.`
          : autoAssignResult.totalCount === 0
            ? "No unassigned subject offerings match the selected department; data refreshed."
            : "No suitable teacher matches were found; data refreshed.",
        percentage: 100,
        matched: matchedCount,
        remaining: unassignedCount,
        saved: assignmentsSaved,
        finished: true,
      }));

      if (autoAssignResult.totalCount === 0) {
        triggerToast(
          "No unassigned subject offerings match the selected department.",
          "warning",
        );
      } else if (
        assignmentsSaved &&
        matchedCount > confirmedAssignmentCount
      ) {
        triggerToast(
          `Saved ${matchedCount} teacher preassignment${matchedCount === 1 ? "" : "s"}, but only ${confirmedAssignmentCount} could be confirmed. Unconfirmed offerings remain in the unassigned list.`,
          "warning",
        );
      } else if (unassignedCount > 0) {
        triggerToast(
          matchedCount > 0
            ? `Saved ${matchedCount} teacher preassignment${matchedCount === 1 ? "" : "s"}; ${unassignedCount} subject${unassignedCount === 1 ? " remains" : "s remain"} unassigned because no suitable match was found.`
            : `${unassignedCount} subject${unassignedCount === 1 ? " had" : "s had"} no suitable teacher match, so no preassignments were saved.`,
          "warning",
        );
      } else if (matchedCount === 0) {
        triggerToast(
          "No eligible teacher matches were found. No preassignments were saved.",
          "warning",
        );
      } else {
        triggerToast(
          `Saved teacher preassignments for ${matchedCount} subject${matchedCount === 1 ? "" : "s"}.`,
          "success",
        );
      }
    } catch (error) {
      console.error("Auto-assignment failed:", error);
      const errorMessage =
        error instanceof Error ? error.message : "Auto-assignment failed.";
      const status = assignmentsSaved
        ? `Assignments were saved, but refreshing data failed: ${errorMessage}`
        : errorMessage;
      setAutoAssignProgress((previous) => ({
        ...previous,
        status,
        percentage: 100,
        matched: matchedCount,
        remaining: unassignedCount,
        saved: assignmentsSaved,
        finished: true,
      }));
      triggerToast(status, assignmentsSaved ? "warning" : "error");
    } finally {
      setIsAutoAssigning(false);
    }
  };

  // Handle checking limits and triggering warning modal or saving directly
  const handlePreAssignmentSaveClick = () => {
    if (!selectedSubjectToAssign) return;

    const aqCompute = getAQMatchStatus();
    const hasNoAQsAssigned =
      subjectAQClusters.length === 0 ||
      subjectAQClusters.every((row) => {
        const aqs = aqCompute.parseList(row.aq_list);
        const clusterNames = aqCompute.parseList(row.cluster_names);
        return clusterNames.length === 0 && aqs.length === 0;
      });

    // If subject has no AQs assigned, trigger the No AQ Assigned warning modal
    if (hasNoAQsAssigned) {
      setOpenNoAQAssignedWarningModal(true);
      return;
    }

    // Check if regular AQ requirements are fully met or FCCE is unmet/failed
    const isFullyMatched = checkIsFullyMatched();
    const fcceStatus = getFCCEMatchStatus();
    const isFcceMet = fcceStatus.hasRecord && fcceStatus.passed;

    if (!isFullyMatched || !isFcceMet) {
      setOpenUnmetRequirementsWarningModal(true);
      return;
    }

    const selectedTeacher = teachers.find(
      (t) => t.teacher_id === selectedTeacherID,
    );
    if (!selectedTeacher) {
      void executeAddPreAssignment();
      return;
    }

    const { prepLimit, facultyLoadLimit, overloadMax } = getLimitsForTeacher(
      selectedTeacher.employment_type,
    );

    const newSubjectsCount = calculateProjectedPrepCount(
      selectedSubjectToAssign,
    );
    const subjectUnits = calculateSectionOfferingLoad(selectedSubjectToAssign);
    const newTotalLoad = Number(selectedTeacher.total_load || 0) + subjectUnits;

    if (newTotalLoad > overloadMax) {
      return;
    }

    if (newSubjectsCount > prepLimit || newTotalLoad > facultyLoadLimit) {
      setOpenWarningModal(true);
    } else {
      void executeAddPreAssignment();
    }
  };

  // Delete/Remove handler
  const executeDeletePreassignment = async () => {
    if (!subjectToDelete) return;
    setIsSubmittingDelete(true);

    const res = await deleteTeacherPreassignment(
      subjectToDelete.preassignment_id,
    );

    if (res.success) {
      triggerToast("Subject pre-assignment removed.", "success");
      setOpenDeleteModal(false);
      setSubjectToDelete(null);
      void loadData();
      void loadUnassignedSubjects();
      void loadTeacherData(selectedTeacherID, selectedTeacherName);
    } else {
      triggerToast(
        res.error || "Failed to remove subject pre-assignment.",
        "error",
      );
    }
    setIsSubmittingDelete(false);
  };

  // --- Delete Template Handler ---
  const executeDeleteTemplate = async () => {
    setIsDeletingTemplate(true);

    try {
      const res = await deletePreassignmentTemplate(preassignmentName);
      if (res.success) {
        triggerToast("Template deleted successfully!", "success");
        router.push("/teachers");
      }
      setOpenTemplateDeleteModal(false);
    } catch (err) {
      console.error("Error deleting template:", err);
      triggerToast("Failed to delete template.", "error");
    } finally {
      setIsDeletingTemplate(false);
    }
  };

  // Helper to count curricula assigned to a program, excluding its cross-track curricula.
  const programCurriculumCount = (programCode: string): number => {
    return filterCurriculaByProgram(curriculumAdd, programCode).length;
  };

  // Helper to get curricula filtered by program code, excluding cross-track curricula.
  const getCurriculaForProgram = (programCode: string): CurriculumRecord[] => {
    return filterCurriculaByProgram(curriculumAdd, programCode);
  };

  const availableCurriculumSearchResults = filterCurriculaByProgram(
    curricula,
    selectedCurriculumFilter,
  ).filter(
    (item) =>
      !curriculumAdd.some(
        (added) => added.curriculum_id === item.curriculum_id,
      ),
  );

  const assignableSubjectsById = new Map<string, SubjectRecord>(
    unassignedSubjects.map((subject) => [subject.subject_id, subject]),
  );
  const sectionProgramCodesByCode = new Map<string, string[]>();
  sectionSubjectAssignments.forEach(({ sectionCode, programCodes }) => {
    if (programCodes?.length) {
      sectionProgramCodesByCode.set(sectionCode, programCodes);
    }
  });
  Object.values(unassignedSubjectRequirementsById).forEach((requirement) => {
    if (!assignableSubjectsById.has(requirement.subject_id)) {
      assignableSubjectsById.set(requirement.subject_id, {
        ...requirement,
        lab_type_name: null,
      });
    }
  });

  const unassignedSubjectOfferingsByKey = new Map<
    string,
    { sectionCode: string; subject: AssignableSubjectRecord }
  >();
  sectionSubjectAssignments.forEach((sectionAssignment) => {
    sectionAssignment.subjects.forEach((sectionSubject) => {
      const subject = assignableSubjectsById.get(sectionSubject.subject_id);
      if (!subject) return;

      const key = getSectionSubjectOfferingKey(
        sectionAssignment.sectionCode,
        subject.subject_id,
      );
      if (assignedSectionSubjectKeys.has(key)) return;

      unassignedSubjectOfferingsByKey.set(key, {
        sectionCode: sectionAssignment.sectionCode,
        subject,
      });
    });
  });
  const unassignedSubjectOfferings = Array.from(
    unassignedSubjectOfferingsByKey.values(),
  );

  const normalizedDepartmentFilter = departmentFilter.trim().toLowerCase();
  const normalizedUnassignedSearch = unassignedSubjectsSearch
    .trim()
    .toLowerCase();
  const matchesDepartmentFilter = (subject: SubjectRecord) =>
    !normalizedDepartmentFilter ||
    normalizedDepartmentFilter === "all departments" ||
    subject.department?.trim().toLowerCase() === normalizedDepartmentFilter;
  const matchesUnassignedSubjectFilters = (subject: SubjectRecord) =>
    matchesDepartmentFilter(subject) &&
    (!normalizedUnassignedSearch ||
      `${subject.course_code} ${subject.course_name} ${subject.curriculum || ""}`
        .toLowerCase()
        .includes(normalizedUnassignedSearch));
  const filteredUnassignedSubjectOfferings = unassignedSubjectOfferings.filter(
    ({ subject }) => matchesUnassignedSubjectFilters(subject),
  );
  const availableUnassignedSubjectIds = new Set(
    filteredUnassignedSubjectOfferings.map(({ subject }) => subject.subject_id),
  );
  const filteredUnassignedSubjects = unassignedSubjects.filter(
    (subject) =>
      availableUnassignedSubjectIds.has(subject.subject_id) &&
      matchesUnassignedSubjectFilters(subject),
  );

  const compareSubjectGroupNames = (first: string, second: string) => {
    if (first === "SHS") return second === "SHS" ? 0 : -1;
    if (second === "SHS") return 1;
    return first.localeCompare(second, undefined, { sensitivity: "base" });
  };

  const groupedUnassignedSubjects = Array.from(
    filteredUnassignedSubjects
      .reduce((groups, subject) => {
        const parsedYearTerm = parseSubjectYearTerm(subject.year_term);
        const curriculum = parsedYearTerm?.isShs
          ? "SHS"
          : subject.curriculum || "Other curriculum";
        const term = parsedYearTerm?.isShs
          ? `SHS ${parsedYearTerm.yearLevel}`
          : subject.year_term || "Term not specified";
        let group = groups.get(curriculum);

        if (!group) {
          group = {
            curriculum,
            terms: new Map<string, AssignableSubjectRecord[]>(),
          };
          groups.set(curriculum, group);
        }

        const subjects = group.terms.get(term) || [];
        subjects.push(subject);
        group.terms.set(term, subjects);
        return groups;
      }, new Map<string, { curriculum: string; terms: Map<string, SubjectRecord[]> }>())
      .values(),
  ).sort((first, second) =>
    compareSubjectGroupNames(first.curriculum, second.curriculum),
  );

  const groupedTeacherPreassignments = Array.from(
    teacherPreassignments
      .reduce((groups, item) => {
        const parsedYearTerm = parseSubjectYearTerm(item.year_term);
        const category = parsedYearTerm?.isShs
          ? "SHS"
          : getProgramStrandLabel(item.program_code) ||
            item.department ||
            "Other curriculum";
        const term = parsedYearTerm?.isShs
          ? `SHS ${parsedYearTerm.yearLevel}`
          : item.year_term || "Term not specified";
        let group = groups.get(category);

        if (!group) {
          group = {
            category,
            terms: new Map<string, TeacherPreassignmentRecord[]>(),
          };
          groups.set(category, group);
        }

        const subjects = group.terms.get(term) || [];
        subjects.push(item);
        group.terms.set(term, subjects);
        return groups;
      }, new Map<string, { category: string; terms: Map<string, TeacherPreassignmentRecord[]> }>())
      .values(),
  ).sort((first, second) =>
    compareSubjectGroupNames(first.category, second.category),
  );

  const handleSelectUnassignedSubject = (
    subject: AssignableSubjectRecord,
    sectionCode: string,
  ) => {
    if (!selectedTeacherID) {
      triggerToast("Select a teacher before assigning a subject.", "warning");
      return;
    }

    setSelectedSubjectToAssign(subject);
    setSelectedSectionCode(sectionCode);
    setOpenAddModal(true);
  };

  const isQualificationDataReady =
    Boolean(selectedTeacherID) &&
    qualificationTeacherID === selectedTeacherID &&
    !isUnassignedSubjectAQLoading;
  const getUnassignedSubjectRequiredAqs = (subject: SubjectRecord) =>
    unassignedSubjectRequirementsById[subject.subject_id]?.required_aqs || [];
  const unassignedSubjectYearOrder = ["11", "12", "1", "2", "3", "4"];

  return (
    <div
      className={
        "flex w-full max-w-full scrollbar-thumb-gray-400 scrollbar-track-transparent overflow-x-hidden"
      }
    >
      {/* Main Div */}
      <div className="min-w-0 flex-1 space-y-4 p-4">
        {/* Page Header & Actions Bar */}
        <div className="flex items-start gap-4">
          <div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-white">
              Teachers Pre-assignment Summary
            </h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {preassignmentName ? (
                <>
                  Viewing pre-assignment metrics for template:{" "}
                  <b className="font-bold text-black dark:text-white">
                    {preassignmentName}
                  </b>
                </>
              ) : (
                "Overview of teacher teaching loads, subjects count, and pre-assignment status."
              )}
            </p>
          </div>
          <div className={"mt-2"}>
            <Dropdown
              label=""
              dismissOnClick={true}
              renderTrigger={() => (
                <button className="cursor-pointer text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200">
                  <HiDotsVertical className="h-4 w-4" />
                </button>
              )}
            >
              <DropdownItem
                disabled={
                  isAutoAssigning ||
                  constraintsLoading ||
                  isLoadingUnassignedSubjects ||
                  !preassignmentName ||
                  unassignedSubjectOfferings.length === 0 ||
                  Boolean(unassignedSubjectsError)
                }
                onClick={() => setOpenAutoAssignConfirmModal(true)}
              >
                Auto-assign Subjects
              </DropdownItem>
              {canDeleteTemplate && (
                <DropdownItem
                  className="text-red-600 dark:text-red-400"
                  onClick={() => {
                    setOpenTemplateDeleteModal(true);
                  }}
                >
                  Delete Pre-assignment
                </DropdownItem>
              )}
            </Dropdown>
          </div>
        </div>

        <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(18rem,0.85fr)_minmax(0,2fr)]">
          <section className="min-w-0 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-gray-900 dark:text-white">
                  Unassigned Subjects
                </h2>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {selectedTeacherID
                    ? `Choose a subject to assign to ${selectedTeacherName}.`
                    : "Select a teacher from the table to assign a subject."}
                </p>
              </div>
              <Badge color="warning">
                {filteredUnassignedSubjectOfferings.length}
              </Badge>
            </div>

            <TextInput
              id="unassigned-subject-search"
              icon={HiSearch}
              placeholder="Search subjects..."
              value={unassignedSubjectsSearch}
              onChange={(event) =>
                setUnassignedSubjectsSearch(event.target.value)
              }
            />

            <div className="max-h-[calc(100vh-22rem)] min-h-48 scrollbar-thin scrollbar-thumb-gray-400 scrollbar-track-transparent overflow-auto rounded-lg border border-gray-200 p-2 shadow-sm dark:border-gray-700">
              {isLoadingUnassignedSubjects ? (
                <div className="flex items-center justify-center gap-2 py-8 text-sm text-gray-500 dark:text-gray-400">
                  <Spinner size="sm" />
                  <span>Loading unassigned subjects...</span>
                </div>
              ) : unassignedSubjectsError ? (
                <div className="py-8 text-center text-sm text-red-600 dark:text-red-400">
                  {unassignedSubjectsError}
                </div>
              ) : curriculumAdd.length === 0 ? (
                <div className="py-8 text-center text-sm text-gray-500 dark:text-gray-400">
                  Add curriculum constraints to view available subjects.
                </div>
              ) : filteredUnassignedSubjectOfferings.length === 0 ? (
                <div className="py-8 text-center text-sm text-gray-500 dark:text-gray-400">
                  No unassigned subject offerings match the selected filters.
                </div>
              ) : filteredUnassignedSubjects.length === 0 ? (
                <div className="py-8 text-center text-sm text-gray-500 dark:text-gray-400">
                  {unassignedSubjects.length === 0
                    ? "No subjects match the configured curricula, year levels, and selected term."
                    : "No subjects match your search."}
                </div>
              ) : (
                <Accordion collapseAll className="space-y-2 border-none">
                  {groupedUnassignedSubjects.map((group) => {
                    const groupOfferings =
                      filteredUnassignedSubjectOfferings.filter(
                        ({ subject }) => {
                          const isShs = parseSubjectYearTerm(
                            subject.year_term,
                          )?.isShs;
                          const curriculum = isShs
                            ? "SHS"
                            : subject.curriculum || "Other curriculum";
                          return curriculum === group.curriculum;
                        },
                      );
                    const qualificationCounts = isQualificationDataReady
                      ? groupOfferings.reduce(
                          (counts, { subject }) => {
                            const fccePassed =
                              getFCCEMatchStatus(subject).passed;
                            const maqPassed = isSubjectRequirementAQQualified(
                              getUnassignedSubjectRequiredAqs(subject),
                            );

                            if (fccePassed && maqPassed) {
                              counts.viable += 1;
                            } else if (fccePassed || maqPassed) {
                              counts.partiallyViable += 1;
                            }

                            return counts;
                          },
                          { viable: 0, partiallyViable: 0 },
                        )
                      : null;

                    return (
                      <AccordionPanel key={group.curriculum}>
                        <AccordionTitle className="rounded-lg bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-800 dark:bg-gray-800 dark:text-gray-200">
                          <div className="flex w-full items-center justify-between gap-2 pr-2">
                            <span className="truncate">{group.curriculum}</span>
                            {qualificationCounts && (
                              <span className="flex shrink-0 items-center gap-1.5">
                                <span
                                  className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-semibold text-green-800 dark:bg-green-900/50 dark:text-green-200"
                                  title="Subjects that pass both FCCE and MAQ"
                                >
                                  +{qualificationCounts.viable}
                                </span>
                                <span
                                  className="rounded-full bg-yellow-100 px-2 py-0.5 text-[10px] font-semibold text-yellow-800 dark:bg-yellow-900/50 dark:text-yellow-200"
                                  title="Subjects that pass either FCCE or MAQ"
                                >
                                  +{qualificationCounts.partiallyViable}
                                </span>
                              </span>
                            )}
                          </div>
                        </AccordionTitle>
                        <AccordionContent className="bg-white p-2 dark:bg-gray-900">
                          <Accordion
                            collapseAll
                            className="space-y-2 border-none"
                          >
                            {Array.from(group.terms.entries())
                              .sort(([firstTerm], [secondTerm]) => {
                                const firstYear =
                                  parseSubjectYearTerm(firstTerm)?.yearLevel;
                                const secondYear =
                                  parseSubjectYearTerm(secondTerm)?.yearLevel;
                                const firstRank =
                                  unassignedSubjectYearOrder.indexOf(
                                    firstYear || "",
                                  );
                                const secondRank =
                                  unassignedSubjectYearOrder.indexOf(
                                    secondYear || "",
                                  );

                                return (
                                  (firstRank < 0
                                    ? unassignedSubjectYearOrder.length
                                    : firstRank) -
                                  (secondRank < 0
                                    ? unassignedSubjectYearOrder.length
                                    : secondRank)
                                );
                              })
                              .map(([term]) => {
                                const sectionGroupsForTerm =
                                  sectionSubjectAssignments.flatMap(
                                    (sectionAssignment) => {
                                      const subjectsById = new Map<
                                        string,
                                        SubjectRecord
                                      >();
                                      sectionAssignment.subjects.forEach(
                                        (sectionSubject) => {
                                          const subject =
                                            assignableSubjectsById.get(
                                              sectionSubject.subject_id,
                                            );
                                          if (!subject) return;
                                          if (
                                            assignedSectionSubjectKeys.has(
                                              getSectionSubjectOfferingKey(
                                                sectionAssignment.sectionCode,
                                                subject.subject_id,
                                              ),
                                            )
                                          ) {
                                            return;
                                          }

                                          const subjectCurriculum =
                                            parseSubjectYearTerm(
                                              subject.year_term,
                                            )?.isShs
                                              ? "SHS"
                                              : subject.curriculum ||
                                                "Other curriculum";
                                          const subjectTerm =
                                            subject.year_term ||
                                            "Term not specified";
                                          const parsedYearTerm =
                                            parseSubjectYearTerm(
                                              subject.year_term,
                                            );
                                          const subjectGroup =
                                            parsedYearTerm?.isShs
                                              ? `SHS ${parsedYearTerm.yearLevel}`
                                              : subjectTerm;
                                          const matchesSearch =
                                            !normalizedUnassignedSearch ||
                                            `${subject.course_code} ${subject.course_name} ${subject.curriculum || ""}`
                                              .toLowerCase()
                                              .includes(
                                                normalizedUnassignedSearch,
                                              );
                                          const matchesDepartment =
                                            matchesDepartmentFilter(subject);

                                          if (
                                            subjectCurriculum ===
                                              group.curriculum &&
                                            subjectGroup === term &&
                                            matchesSearch &&
                                            matchesDepartment
                                          ) {
                                            subjectsById.set(
                                              subject.subject_id,
                                              subject,
                                            );
                                          }
                                        },
                                      );

                                      const sectionSubjects = Array.from(
                                        subjectsById.values(),
                                      );
                                      return sectionSubjects.length > 0
                                        ? [
                                            {
                                              sectionCode:
                                                sectionAssignment.sectionCode,
                                              programCodes:
                                                sectionAssignment.programCodes,
                                              subjects: sectionSubjects,
                                            },
                                          ]
                                        : [];
                                    },
                                  );
                                const termOfferings =
                                  sectionGroupsForTerm.flatMap(
                                    ({ subjects }) => subjects,
                                  );
                                const termQualificationCounts =
                                  isQualificationDataReady
                                    ? termOfferings.reduce(
                                        (counts, subject) => {
                                          const fccePassed =
                                            getFCCEMatchStatus(subject).passed;
                                          const maqPassed =
                                            isSubjectRequirementAQQualified(
                                              getUnassignedSubjectRequiredAqs(
                                                subject,
                                              ),
                                            );

                                          if (fccePassed && maqPassed) {
                                            counts.viable += 1;
                                          } else if (fccePassed || maqPassed) {
                                            counts.partiallyViable += 1;
                                          }

                                          return counts;
                                        },
                                        { viable: 0, partiallyViable: 0 },
                                      )
                                    : null;

                                return (
                                  <AccordionPanel key={term}>
                                    <AccordionTitle className="rounded-lg bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-800 dark:bg-gray-800 dark:text-gray-200">
                                      <div className="flex w-full items-center justify-between gap-2 pr-2">
                                        <div className="min-w-0">
                                          <span className="block">{term}</span>
                                          <span className="mt-0.5 block text-[10px] font-normal text-gray-500 dark:text-gray-400">
                                            {termOfferings.length} subject
                                            {termOfferings.length === 1
                                              ? ""
                                              : "s"}
                                          </span>
                                        </div>
                                        {termQualificationCounts && (
                                          <span className="flex shrink-0 items-center gap-1.5">
                                            <span
                                              className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-semibold text-green-800 dark:bg-green-900/50 dark:text-green-200"
                                              title="Subjects that pass both FCCE and MAQ"
                                            >
                                              +{termQualificationCounts.viable}
                                            </span>
                                            <span
                                              className="rounded-full bg-yellow-100 px-2 py-0.5 text-[10px] font-semibold text-yellow-800 dark:bg-yellow-900/50 dark:text-yellow-200"
                                              title="Subjects that pass either FCCE or MAQ"
                                            >
                                              +
                                              {
                                                termQualificationCounts.partiallyViable
                                              }
                                            </span>
                                          </span>
                                        )}
                                      </div>
                                    </AccordionTitle>
                                    <AccordionContent className="bg-white p-2 dark:bg-gray-900">
                                      {sectionGroupsForTerm.length === 0 ? (
                                        <div className="py-4 text-center text-xs text-gray-500 dark:text-gray-400">
                                          No generated sections contain these
                                          subjects.
                                        </div>
                                      ) : (
                                        <Accordion
                                          collapseAll
                                          className="space-y-1.5 border-none"
                                        >
                                          {sectionGroupsForTerm.map(
                                            ({
                                              sectionCode,
                                              programCodes,
                                              subjects,
                                            }) => {
                                              const availableSubjects =
                                                subjects.filter(
                                                  (subject) =>
                                                    !assignedSectionSubjectKeys.has(
                                                      getSectionSubjectOfferingKey(
                                                        sectionCode,
                                                        subject.subject_id,
                                                      ),
                                                    ),
                                                );
                                              const sectionQualificationCounts =
                                                isQualificationDataReady
                                                  ? subjects.reduce(
                                                      (counts, subject) => {
                                                        const fccePassed =
                                                          getFCCEMatchStatus(
                                                            subject,
                                                          ).passed;
                                                        const maqPassed =
                                                          isSubjectRequirementAQQualified(
                                                            getUnassignedSubjectRequiredAqs(
                                                              subject,
                                                            ),
                                                          );

                                                        if (
                                                          fccePassed &&
                                                          maqPassed
                                                        ) {
                                                          counts.viable += 1;
                                                        } else if (
                                                          fccePassed ||
                                                          maqPassed
                                                        ) {
                                                          counts.partiallyViable += 1;
                                                        }

                                                        return counts;
                                                      },
                                                      {
                                                        viable: 0,
                                                        partiallyViable: 0,
                                                      },
                                                    )
                                                  : null;

                                              return (
                                                <AccordionPanel
                                                  key={sectionCode}
                                                >
                                                  <AccordionTitle className="rounded-lg bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-800 dark:bg-gray-800 dark:text-gray-200">
                                                    <div className="flex w-full items-center justify-between gap-2 pr-2">
                                                      <div className="min-w-0 flex-1">
                                                        <span className="block truncate">
                                                          {getShsSectionDisplayName(
                                                            sectionCode,
                                                            programCodes,
                                                          )}
                                                        </span>
                                                        <span className="mt-0.5 block text-[10px] font-normal text-gray-500 dark:text-gray-400">
                                                          {
                                                            availableSubjects.length
                                                          }{" "}
                                                          unassigned /{" "}
                                                          {subjects.length}{" "}
                                                          total
                                                        </span>
                                                      </div>
                                                      <span className="flex shrink-0 items-center gap-2">
                                                        {sectionQualificationCounts && (
                                                          <span className="flex items-center gap-1.5">
                                                            <span
                                                              className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-semibold text-green-800 dark:bg-green-900/50 dark:text-green-200"
                                                              title="Subjects that pass both FCCE and MAQ"
                                                            >
                                                              +
                                                              {
                                                                sectionQualificationCounts.viable
                                                              }
                                                            </span>
                                                            <span
                                                              className="rounded-full bg-yellow-100 px-2 py-0.5 text-[10px] font-semibold text-yellow-800 dark:bg-yellow-900/50 dark:text-yellow-200"
                                                              title="Subjects that pass either FCCE or MAQ"
                                                            >
                                                              +
                                                              {
                                                                sectionQualificationCounts.partiallyViable
                                                              }
                                                            </span>
                                                          </span>
                                                        )}
                                                      </span>
                                                    </div>
                                                  </AccordionTitle>
                                                  <AccordionContent className="bg-white p-2 dark:bg-gray-900">
                                                    {availableSubjects.length ===
                                                    0 ? (
                                                      <div className="py-3 text-center text-xs text-gray-500 dark:text-gray-400">
                                                        All subjects in this
                                                        section are assigned.
                                                      </div>
                                                    ) : (
                                                      <div className="space-y-1.5">
                                                        {availableSubjects.map(
                                                          (subject) => {
                                                            const fcceStatus =
                                                              isQualificationDataReady
                                                                ? getFCCEMatchStatus(
                                                                    subject,
                                                                  )
                                                                : null;
                                                            const maqPassed =
                                                              isQualificationDataReady &&
                                                              isSubjectRequirementAQQualified(
                                                                getUnassignedSubjectRequiredAqs(
                                                                  subject,
                                                                ),
                                                              );
                                                            const totalLoadUnits =
                                                              calculateSectionOfferingLoad(
                                                                subject,
                                                              );

                                                            return (
                                                              <div
                                                                key={
                                                                  subject.subject_id
                                                                }
                                                                className="rounded border border-gray-200 bg-gray-50/60 p-2 text-xs text-gray-800 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-200"
                                                              >
                                                                <div className="flex items-start justify-between gap-2">
                                                                  <div className="min-w-0">
                                                                    <div className="font-bold text-cyan-700 dark:text-cyan-400">
                                                                      {
                                                                        subject.course_code
                                                                      }
                                                                    </div>
                                                                    <div className="text-[11px]">
                                                                      {
                                                                        subject.course_name
                                                                      }
                                                                    </div>
                                                                    <div className="mt-1 text-[10px] text-gray-500 dark:text-gray-400">
                                                                      {
                                                                        subject.lecture_units
                                                                      }{" "}
                                                                      Lec /{" "}
                                                                      {
                                                                        subject.lab_units
                                                                      }{" "}
                                                                      Lab
                                                                    </div>
                                                                    <div className="mt-1 rounded bg-blue-50 px-1.5 py-1 text-[10px] font-medium text-blue-700 dark:bg-blue-900/30 dark:text-blue-200">
                                                                      Section
                                                                      load:{" "}
                                                                      {totalLoadUnits.toFixed(
                                                                        2,
                                                                      )}{" "}
                                                                      units
                                                                    </div>
                                                                    {fcceStatus && (
                                                                      <div className="mt-1.5 flex flex-wrap gap-1">
                                                                        <span
                                                                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                                                            fcceStatus.passed
                                                                              ? "bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-200"
                                                                              : "bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200"
                                                                          }`}
                                                                        >
                                                                          FCCE:{" "}
                                                                          {fcceStatus.passed
                                                                            ? "Pass"
                                                                            : fcceStatus.hasRecord
                                                                              ? "Not passed"
                                                                              : "No record"}
                                                                        </span>
                                                                        <span
                                                                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                                                            maqPassed
                                                                              ? "bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-200"
                                                                              : "bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200"
                                                                          }`}
                                                                        >
                                                                          MAQ:{" "}
                                                                          {maqPassed
                                                                            ? "Pass"
                                                                            : "Not matched"}
                                                                        </span>
                                                                      </div>
                                                                    )}
                                                                  </div>
                                                                  <Button
                                                                    color="purple"
                                                                    size="xs"
                                                                    disabled={
                                                                      !selectedTeacherID
                                                                    }
                                                                    onClick={() =>
                                                                      handleSelectUnassignedSubject(
                                                                        subject,
                                                                        sectionCode,
                                                                      )
                                                                    }
                                                                  >
                                                                    <HiUserAdd className="mr-1 h-4 w-4" />
                                                                    Assign
                                                                  </Button>
                                                                </div>
                                                              </div>
                                                            );
                                                          },
                                                        )}
                                                      </div>
                                                    )}
                                                  </AccordionContent>
                                                </AccordionPanel>
                                              );
                                            },
                                          )}
                                        </Accordion>
                                      )}
                                    </AccordionContent>
                                  </AccordionPanel>
                                );
                              })}
                          </Accordion>
                        </AccordionContent>
                      </AccordionPanel>
                    );
                  })}
                </Accordion>
              )}
            </div>
          </section>

          <div className="min-w-0 space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              {!department && (
                <div className={"sm:hidden"}>
                  <DisplayWarning count={unassignedCount} dm={isDarkMode} />
                </div>
              )}

              {/* Search Input */}
              <div className="w-full sm:w-64">
                <TextInput
                  id="search-teachers"
                  type="text"
                  placeholder="Search teachers..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  icon={HiSearch}
                />
              </div>

              {department && !canChooseDepartment ? (
                <div className="flex items-center rounded-lg border border-gray-200 px-3 text-sm text-gray-700 dark:border-gray-600 dark:text-gray-300">
                  Department: {department}
                </div>
              ) : (
                <div className="w-full sm:w-48">
                  <Select
                    value={departmentFilter}
                    onChange={(e) => {
                      setDepartmentFilter(e.target.value);
                      setCurrentPage(1);
                    }}
                  >
                    {!canChooseDepartment && (
                      <option value="All Departments">All Departments</option>
                    )}
                    {allDepartments.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </Select>
                </div>
              )}

              {!department && (
                <div className={"hidden sm:block"}>
                  <DisplayWarning count={unassignedCount} dm={isDarkMode} />
                </div>
              )}
            </div>

            {/* Table Section */}
            <div className="overflow-x-auto rounded-lg border border-gray-200 shadow-sm dark:border-gray-700">
              <Table hoverable>
                <TableHead>
                  <TableRow>
                    <TableHeadCell
                      className="cursor-pointer text-blue-500 select-none"
                      onClick={() => handleSorting("teacher_code")}
                    >
                      <div className="flex items-center gap-1">
                        <span>Teacher Code</span>
                        {sortBy === "teacher_code" &&
                          (sortDir === "ASC" ? (
                            <FaSortUp className="h-4 w-4" />
                          ) : (
                            <FaSortDown className="h-4 w-4" />
                          ))}
                      </div>
                    </TableHeadCell>
                    <TableHeadCell
                      className="cursor-pointer text-blue-500 select-none"
                      onClick={() => handleSorting("surname")}
                    >
                      <div className="flex items-center gap-1">
                        <span>Teacher Name</span>
                        {sortBy === "surname" &&
                          (sortDir === "ASC" ? (
                            <FaSortUp className="h-4 w-4" />
                          ) : (
                            <FaSortDown className="h-4 w-4" />
                          ))}
                      </div>
                    </TableHeadCell>
                    <TableHeadCell
                      className="cursor-pointer text-blue-500 select-none"
                      onClick={() => handleSorting("department")}
                    >
                      <div className="flex items-center gap-1">
                        <span>Department</span>
                        {sortBy === "department" &&
                          (sortDir === "ASC" ? (
                            <FaSortUp className="h-4 w-4" />
                          ) : (
                            <FaSortDown className="h-4 w-4" />
                          ))}
                      </div>
                    </TableHeadCell>
                    <TableHeadCell
                      className="cursor-pointer text-blue-500 select-none"
                      onClick={() => handleSorting("subjects_count")}
                    >
                      <div className="flex items-center gap-1">
                        <span>Subjects Assigned</span>
                        {sortBy === "subjects_count" &&
                          (sortDir === "ASC" ? (
                            <FaSortUp className="h-4 w-4" />
                          ) : (
                            <FaSortDown className="h-4 w-4" />
                          ))}
                      </div>
                    </TableHeadCell>
                    <TableHeadCell
                      className="cursor-pointer text-blue-500 select-none"
                      onClick={() => handleSorting("total_load")}
                    >
                      <div className="flex items-center gap-1">
                        <span>Total Load</span>
                        {sortBy === "total_load" &&
                          (sortDir === "ASC" ? (
                            <FaSortUp className="h-4 w-4" />
                          ) : (
                            <FaSortDown className="h-4 w-4" />
                          ))}
                      </div>
                    </TableHeadCell>
                  </TableRow>
                </TableHead>

                <TableBody className="divide-y">
                  {isLoading ? (
                    <TableRow>
                      <TableCell colSpan={5} className="py-8 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <Spinner size="sm" />
                          <span className="text-sm text-gray-500 dark:text-gray-400">
                            Fetching Teachers Summary...
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : teachers.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="py-8 text-center text-sm text-gray-500 dark:text-gray-400"
                      >
                        {searchTerm || departmentFilter !== "All Departments"
                          ? `No matching teachers found for the current filters.`
                          : "No teacher records found."}
                      </TableCell>
                    </TableRow>
                  ) : (
                    teachers.map((item, index) => {
                      const { prepLimit, facultyLoadLimit } =
                        getLimitsForTeacher(item.employment_type);
                      const teacherFullName =
                        item.full_name || `${item.surname}, ${item.f_name}`;

                      return (
                        <TableRow
                          key={`teacher-${item.teacher_id || index}`}
                          className="cursor-pointer bg-white dark:border-gray-700 dark:bg-gray-800"
                          onClick={() => {
                            const requestId =
                              ++teacherQualificationLoadId.current;
                            setQualificationTeacherID("");
                            void loadTeacherData(
                              item.teacher_id,
                              teacherFullName,
                            );
                            void fetchSelectedTeacherQualifications(
                              item.pscs_id,
                              requestId,
                            ).then(() => {
                              if (
                                requestId === teacherQualificationLoadId.current
                              ) {
                                setQualificationTeacherID(item.teacher_id);
                              }
                            });
                          }}
                        >
                          <TableCell className="text-gray-700 dark:text-gray-300">
                            {item.teacher_code}
                          </TableCell>
                          <TableCell className="font-medium text-gray-900 dark:text-white">
                            <div className="flex flex-col">
                              <span>{teacherFullName}</span>
                              <span className="text-xs text-gray-500">
                                {item.email}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="text-gray-700 dark:text-gray-300">
                            {item.department}
                          </TableCell>
                          <TableCell
                            className={`font-semibold ${
                              parseFloat(
                                Number(item.subjects_count || 0).toFixed(2),
                              ) > parseFloat(Number(prepLimit || 0).toFixed(2))
                                ? "text-red-500"
                                : parseFloat(
                                      Number(item.subjects_count || 0).toFixed(
                                        2,
                                      ),
                                    ) <
                                    parseFloat(
                                      Number(prepLimit || 0).toFixed(2),
                                    )
                                  ? "text-green-500"
                                  : "text-yellow-500 dark:text-yellow-300"
                            }`}
                          >
                            {parseFloat(
                              Number(item.subjects_count || 0).toFixed(2),
                            )}{" "}
                            / {parseFloat(Number(prepLimit || 0).toFixed(2))}
                          </TableCell>
                          <TableCell
                            className={`font-semibold ${
                              parseFloat(
                                Number(item.total_load || 0).toFixed(2),
                              ) >
                              parseFloat(
                                Number(facultyLoadLimit || 0).toFixed(2),
                              )
                                ? "text-red-500"
                                : parseFloat(
                                      Number(item.total_load || 0).toFixed(2),
                                    ) <
                                    parseFloat(
                                      Number(facultyLoadLimit || 0).toFixed(2),
                                    )
                                  ? "text-green-500"
                                  : "text-yellow-500 dark:text-yellow-300"
                            }`}
                          >
                            {parseFloat(
                              Number(item.total_load || 0).toFixed(2),
                            )}{" "}
                            /{" "}
                            {parseFloat(
                              Number(facultyLoadLimit || 0).toFixed(2),
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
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
          </div>
        </div>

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
                {toastType === "warning" && (
                  <HiExclamation className="h-5 w-5" />
                )}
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

      {/* Right Div */}
      <div
        className={`fixed inset-0 top-17 bottom-0 left-14 z-10 h-[calc(100vh-64px)] bg-white p-4 transition-all sm:static sm:z-0 sm:h-[calc(100vh-8rem)] sm:max-w-md sm:p-0 dark:bg-gray-900 ${
          !selectedTeacherID ? "hidden sm:block" : "block"
        }`}
      >
        <div className={"flex items-center justify-between gap-2"}>
          <div className={"block pt-0.5 sm:hidden"}>
            <Tooltip placement={"bottom"} content={"Close"}>
              <Button
                color={"alternative"}
                onClick={() => setSelectedTeacherID("")}
                size="sm"
              >
                <HiChevronLeft className="h-4 w-4" color={"gray"} />
              </Button>
            </Tooltip>
          </div>
          <div className={"flex items-start gap-3"}>
            <div className={"cursor-help"}>
              <Tooltip
                content={
                  "Filters to only show subjects from selected curricula"
                }
                placement={"bottom"}
              >
                <div
                  className={
                    "text-base leading-tight font-extrabold text-gray-900 sm:text-xl dark:text-white"
                  }
                >
                  Curriculum{" "}
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    Constraints
                    <HiQuestionMarkCircle className="h-5 w-5 shrink-0 text-gray-500" />
                  </span>
                </div>
              </Tooltip>
            </div>
          </div>

          {canManageCurriculumConstraints && (
            <Tooltip
              style={isDarkMode ? "dark" : "light"}
              placement={"bottom"}
              content={"Set Constraints for Selecting Subjects"}
            >
              <HiCog6Tooth
                className="h-7 w-7 shrink-0 cursor-pointer text-gray-500 hover:text-gray-700 sm:h-8 sm:w-8 dark:hover:text-gray-300"
                onClick={handleOpenConfigModal}
              />
            </Tooltip>
          )}
        </div>

        <div
          className={
            "mt-2 mb-4 flex max-h-12 scrollbar-thumb-gray-400 scrollbar-track-transparent gap-1.5 overflow-x-auto pb-2"
          }
        >
          {constraintsLoading
            ? "Constraints Loading..."
            : curriculumAdd.length > 0
              ? curriculumAdd.map((item) => {
                  return (
                    <Badge
                      key={item.curriculum_id}
                      className={"min-w-22 items-center justify-center"}
                      color={"gray"}
                    >
                      <span className={"inline-flex items-center"}>
                        {item.curriculum_version}
                      </span>
                    </Badge>
                  );
                })
              : "No Curriculum Constraints set"}
        </div>

        {/* Right Sidebar */}
        <div
          className={
            "overflow-y-auto rounded-2xl border border-gray-500/20 p-4 text-sm"
          }
        >
          <div>
            {!selectedTeacherID ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Click on a teacher from the table to view and manage their
                preassigned subjects.
              </p>
            ) : isPreassignmentLoading ? (
              <div className="flex items-center justify-center py-8">
                <Spinner size="sm" />
                <span className="ml-2 text-sm text-gray-500 dark:text-gray-400">
                  Loading pre-assignments...
                </span>
              </div>
            ) : (
              (() => {
                const selectedTeacher = teachers.find(
                  (t) => t.teacher_id === selectedTeacherID,
                );
                const { prepLimit, facultyLoadLimit } = selectedTeacher
                  ? getLimitsForTeacher(selectedTeacher.employment_type)
                  : { prepLimit: 0, facultyLoadLimit: 0 };

                const teacherSubjectsCount = Number(
                  selectedTeacher?.subjects_count || 0,
                );
                const teacherTotalLoad = Number(
                  selectedTeacher?.total_load || 0,
                );
                const preferences = selectedTeacherPreferences;
                const getPreferenceValues = (value: unknown) =>
                  Array.isArray(value)
                    ? value
                        .filter(
                          (item): item is string =>
                            typeof item === "string" && item.trim().length > 0,
                        )
                        .map((item) => item.trim())
                    : [];
                const preferenceGroups = [
                  {
                    label: "Years",
                    values: getPreferenceValues(preferences?.preferred_year),
                  },
                  {
                    label: "Subjects",
                    values: getPreferenceValues(
                      preferences?.preferred_subjects,
                    ),
                  },
                ];

                return (
                  <>
                    {/* Overview Card / Grid matching table metrics */}
                    <div>
                      <h5 className="m-0 text-base font-bold tracking-tight text-gray-900 dark:text-white">
                        {!selectedTeacherID
                          ? "Select A Teacher to assign Subjects"
                          : selectedTeacherName}
                      </h5>
                      <p className={"mb-3 text-gray-500 dark:text-gray-400"}>
                        {selectedTeacher?.email}
                      </p>
                    </div>

                    <div
                      className={
                        "my-4 flex w-full justify-center gap-4 sm:gap-8"
                      }
                    >
                      {/* Prep Meter */}
                      <div className={"flex w-40 justify-center"}>
                        <Tooltip
                          content={`${
                            selectedTeacher &&
                            (teacherSubjectsCount < prepLimit
                              ? "Underloaded"
                              : teacherSubjectsCount > prepLimit
                                ? "Overloaded"
                                : "At Capacity")
                          }`}
                          style={isDarkMode ? "dark" : "light"}
                        >
                          <div className={"cursor-help"}>
                            <div>Prep</div>
                            <div
                              className={`text-sm sm:text-lg ${
                                selectedTeacher &&
                                (teacherSubjectsCount < prepLimit
                                  ? "text-green-500"
                                  : teacherSubjectsCount > prepLimit
                                    ? "text-red-500"
                                    : "text-yellow-400")
                              }`}
                            >
                              {parseFloat(teacherSubjectsCount.toFixed(2))} /{" "}
                              {parseFloat(prepLimit.toFixed(2))}
                            </div>
                          </div>
                        </Tooltip>
                        <div
                          className={
                            "ml-2 border-l border-black pr-2 dark:border-white"
                          }
                        />
                        <HiBookOpen
                          className={"h-full w-auto"}
                          color={
                            teacherSubjectsCount < prepLimit
                              ? "green"
                              : teacherSubjectsCount > prepLimit
                                ? "red"
                                : "yellow"
                          }
                        />
                      </div>

                      {/* Load Meter */}
                      <div className={"flex w-40 justify-center"}>
                        <Tooltip
                          content={`${
                            selectedTeacher &&
                            (teacherTotalLoad < facultyLoadLimit
                              ? "Underloaded"
                              : teacherTotalLoad > facultyLoadLimit
                                ? "Overloaded"
                                : "At Capacity")
                          }`}
                          style={isDarkMode ? "dark" : "light"}
                        >
                          <div className={"cursor-help"}>
                            <div>Load</div>
                            <div
                              className={`text-sm sm:text-lg ${
                                selectedTeacher &&
                                (teacherTotalLoad < facultyLoadLimit
                                  ? "text-green-500"
                                  : teacherTotalLoad > facultyLoadLimit
                                    ? "text-red-500"
                                    : "text-yellow-400")
                              }`}
                            >
                              {parseFloat(teacherTotalLoad.toFixed(2))} /{" "}
                              {parseFloat(facultyLoadLimit.toFixed(2))}
                            </div>
                          </div>
                        </Tooltip>
                        <div
                          className={
                            "ml-2 border-l border-black pr-2 dark:border-white"
                          }
                        />
                        <HiClock
                          className={"h-full w-auto"}
                          color={
                            teacherTotalLoad < facultyLoadLimit
                              ? "green"
                              : teacherTotalLoad > facultyLoadLimit
                                ? "red"
                                : "yellow"
                          }
                        />
                      </div>
                    </div>

                    <div
                      className={
                        "mt-4 w-full border-t border-black p-2 text-gray-400 dark:border-white"
                      }
                    >
                      Displayed loads are calculated dynamically based on
                      current student enrollment records.
                    </div>

                    <div className="mb-2 rounded-lg border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-800">
                      <h6 className="mb-2 text-xs font-semibold text-gray-700 dark:text-gray-200">
                        Teacher Preferences
                      </h6>
                      {isTeacherAQLoading ? (
                        <div className="flex items-center gap-2 text-[10px] text-gray-500 dark:text-gray-400">
                          <Spinner size="xs" />
                          Loading teacher preferences...
                        </div>
                      ) : preferenceGroups.some(
                          (group) => group.values.length > 0,
                        ) ? (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {preferenceGroups.map((group) => (
                            <div key={group.label} className="min-w-0">
                              <p className="mb-1 text-[10px] font-medium text-gray-500 dark:text-gray-400">
                                {group.label}
                              </p>
                              <div className="flex flex-wrap gap-1">
                                {group.values.length > 0 ? (
                                  group.values.map((value, index) => (
                                    <span
                                      key={`${group.label}-${value}-${index}`}
                                      className="max-w-full rounded bg-white px-2 py-0.5 text-[10px] break-words text-gray-700 dark:bg-gray-900 dark:text-gray-200"
                                    >
                                      {value}
                                    </span>
                                  ))
                                ) : (
                                  <span className="text-[10px] text-gray-400 italic">
                                    None set
                                  </span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[10px] text-gray-400 italic">
                          No preferences set.
                        </p>
                      )}
                    </div>

                    {teacherPreassignments.length === 0 ? (
                      <p className="pt-2 text-sm text-gray-500 dark:text-gray-400">
                        No pre-assignments found for this teacher.
                      </p>
                    ) : (
                      <div className="h-96 scrollbar-thumb-gray-400 scrollbar-track-transparent space-y-3 overflow-y-auto pt-2">
                        <Accordion
                          collapseAll
                          className="space-y-2 border-none"
                        >
                          {groupedTeacherPreassignments.map((group) => {
                            const subjectCount = Array.from(
                              group.terms.values(),
                            ).reduce(
                              (count, subjects) => count + subjects.length,
                              0,
                            );

                            return (
                              <AccordionPanel key={group.category}>
                                <AccordionTitle className="rounded-lg bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-800 dark:bg-gray-800 dark:text-gray-200">
                                  <div className="flex w-full items-center justify-between gap-2 pr-2">
                                    <span className="truncate">
                                      {group.category}
                                    </span>
                                    <span className="shrink-0 text-[10px] font-normal text-gray-500 dark:text-gray-400">
                                      {subjectCount} subject
                                      {subjectCount === 1 ? "" : "s"}
                                    </span>
                                  </div>
                                </AccordionTitle>
                                <AccordionContent className="bg-white p-2 dark:bg-gray-900">
                                  <Accordion
                                    collapseAll
                                    className="space-y-2 border-none"
                                  >
                                    {Array.from(group.terms.entries())
                                      .sort(([firstTerm], [secondTerm]) => {
                                        const firstYear =
                                          parseSubjectYearTerm(
                                            firstTerm,
                                          )?.yearLevel;
                                        const secondYear =
                                          parseSubjectYearTerm(
                                            secondTerm,
                                          )?.yearLevel;
                                        const firstRank =
                                          unassignedSubjectYearOrder.indexOf(
                                            firstYear || "",
                                          );
                                        const secondRank =
                                          unassignedSubjectYearOrder.indexOf(
                                            secondYear || "",
                                          );

                                        return (
                                          (firstRank < 0
                                            ? unassignedSubjectYearOrder.length
                                            : firstRank) -
                                          (secondRank < 0
                                            ? unassignedSubjectYearOrder.length
                                            : secondRank)
                                        );
                                      })
                                      .map(([term, subjects]) => (
                                        <AccordionPanel key={term}>
                                          <AccordionTitle className="rounded-lg bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-800 dark:bg-gray-800 dark:text-gray-200">
                                            <div className="flex w-full items-center justify-between gap-2 pr-2">
                                              <div className="min-w-0">
                                                <span className="block">
                                                  {term}
                                                </span>
                                                <span className="mt-0.5 block text-[10px] font-normal text-gray-500 dark:text-gray-400">
                                                  {subjects.length} subject
                                                  {subjects.length === 1
                                                    ? ""
                                                    : "s"}
                                                </span>
                                              </div>
                                            </div>
                                          </AccordionTitle>
                                          <AccordionContent className="bg-white p-2 dark:bg-gray-900">
                                            <div className="space-y-3">
                                              {subjects.map((item, idx) => {
                                                const programStrandLabel =
                                                  getProgramStrandLabel(
                                                    item.program_code,
                                                  );
                                                const assignedUnits =
                                                  item.section_code
                                                    ? calculateSectionOfferingLoad(
                                                        item,
                                                      )
                                                    : calculateSubjectLoad(
                                                        item,
                                                      );
                                                const subjectRequirements =
                                                  unassignedSubjectRequirementsById[
                                                    item.subject_id
                                                  ];
                                                const aqPassed =
                                                  isQualificationDataReady &&
                                                  subjectRequirements !==
                                                    undefined &&
                                                  isSubjectRequirementAQQualified(
                                                    subjectRequirements.required_aqs,
                                                  );
                                                const fcceStatus =
                                                  isQualificationDataReady
                                                    ? getFCCEMatchStatus({
                                                        course_name:
                                                          item.subject_name ||
                                                          "",
                                                      })
                                                    : null;
                                                return (
                                                  <div
                                                    key={
                                                      item.preassignment_id ||
                                                      idx
                                                    }
                                                    className="flex flex-col gap-1 rounded-lg border border-gray-200 bg-gray-50 p-3 dark:border-gray-600 dark:bg-gray-700/50"
                                                  >
                                                    <div className="flex items-center justify-between">
                                                      <div className="flex items-center gap-2.5">
                                                        <span className="inline-flex shrink-0 items-center rounded-md bg-blue-100 px-2 py-1 text-xs font-bold text-blue-800 dark:bg-blue-900 dark:text-blue-200">
                                                          {parseFloat(
                                                            assignedUnits.toFixed(
                                                              2,
                                                            ),
                                                          )}{" "}
                                                          units
                                                        </span>
                                                        <span className="text-sm font-semibold text-gray-900 dark:text-white">
                                                          {item.subject_name ||
                                                            item.subject_id}
                                                        </span>
                                                      </div>
                                                      <div className="flex items-center gap-2">
                                                        <Dropdown
                                                          label=""
                                                          dismissOnClick={true}
                                                          renderTrigger={() => (
                                                            <button className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200">
                                                              <HiDotsVertical className="h-4 w-4" />
                                                            </button>
                                                          )}
                                                        >
                                                          <DropdownItem
                                                            className="text-red-600 dark:text-red-400"
                                                            onClick={() => {
                                                              setSubjectToDelete(
                                                                item,
                                                              );
                                                              setOpenDeleteModal(
                                                                true,
                                                              );
                                                            }}
                                                          >
                                                            Remove subject
                                                            pre-assignment
                                                          </DropdownItem>
                                                        </Dropdown>
                                                      </div>
                                                    </div>
                                                    <span className="text-xs text-gray-500 dark:text-gray-400">
                                                      {programStrandLabel
                                                        ? `Program/Strand: ${programStrandLabel}`
                                                        : item.department ||
                                                          "N/A"}
                                                      {item.section_code
                                                        ? ` | Section: ${getShsSectionDisplayName(item.section_code, sectionProgramCodesByCode.get(item.section_code))}`
                                                        : ""}{" "}
                                                      | Lec:{" "}
                                                      {parseFloat(
                                                        Number(
                                                          item.lecture_units ||
                                                            0,
                                                        ).toFixed(2),
                                                      )}{" "}
                                                      | Lab:{" "}
                                                      {parseFloat(
                                                        Number(
                                                          item.lab_units || 0,
                                                        ).toFixed(2),
                                                      )}
                                                    </span>
                                                    {isQualificationDataReady && (
                                                      <div className="mt-1 flex flex-wrap gap-1">
                                                        <span
                                                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                                            !subjectRequirements
                                                              ? "bg-gray-100 text-gray-600 dark:bg-gray-600 dark:text-gray-200"
                                                              : aqPassed
                                                                ? "bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-200"
                                                                : "bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200"
                                                          }`}
                                                        >
                                                          AQ:{" "}
                                                          {!subjectRequirements
                                                            ? "No data"
                                                            : aqPassed
                                                              ? "Pass"
                                                              : "Not matched"}
                                                        </span>
                                                        {fcceStatus && (
                                                          <span
                                                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                                              fcceStatus.passed
                                                                ? "bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-200"
                                                                : "bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200"
                                                            }`}
                                                          >
                                                            FCCE:{" "}
                                                            {fcceStatus.passed
                                                              ? "Pass"
                                                              : fcceStatus.hasRecord
                                                                ? "Not passed"
                                                                : "No record"}
                                                          </span>
                                                        )}
                                                      </div>
                                                    )}
                                                  </div>
                                                );
                                              })}
                                            </div>
                                          </AccordionContent>
                                        </AccordionPanel>
                                      ))}
                                  </Accordion>
                                </AccordionContent>
                              </AccordionPanel>
                            );
                          })}
                        </Accordion>
                      </div>
                    )}
                  </>
                );
              })()
            )}
          </div>
        </div>
      </div>

      {/* AUTO-ASSIGN MODALS */}
      <Modal
        show={openAutoAssignConfirmModal}
        onClose={() => setOpenAutoAssignConfirmModal(false)}
        size="lg"
      >
        <ModalHeader>Auto-assign Subjects</ModalHeader>
        <ModalBody>
          <div className="space-y-3 text-sm text-gray-600 dark:text-gray-300">
            <p>
              This will estimate each subject&apos;s units using the current
              program student counts and maximum students per section, then
              assign eligible subjects to active teachers using their current
              loads, preferences, approved AQs, and passed FCCE records.
            </p>
            <p>
              By default, teachers will not be assigned beyond their standard
              load limit. Prep limits are always a hard restriction: a teacher
              will only be assigned a new prep when they are below their
              configured limit.
            </p>
            <label
              htmlFor="allow-auto-assign-overload"
              className="flex cursor-pointer items-start gap-2 rounded-lg border border-gray-200 p-3 dark:border-gray-600"
            >
              <Checkbox
                id="allow-auto-assign-overload"
                checked={allowAutoAssignOverload}
                onChange={(event) =>
                  setAllowAutoAssignOverload(event.target.checked)
                }
              />
              <span>
                <span className="font-medium text-gray-800 dark:text-gray-200">
                  Allow overload
                </span>
                <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">
                  Permit assignments up to the configured maximum overload.
                </span>
              </span>
            </label>
            <p>
              Eligible teacher-subject matches will be saved as preassignments.
              Subjects without a suitable match will remain unassigned. This
              will not create schedules, rooms, or timetable entries. The
              assignments are based on current data and may change if that data
              changes.
            </p>
            <p className="font-medium text-gray-800 dark:text-gray-200">
              {unassignedSubjectOfferings.length} currently unassigned section
              offering
              {unassignedSubjectOfferings.length === 1 ? "" : "s"} will be
              considered.
            </p>
          </div>
        </ModalBody>
        <ModalFooter className="flex justify-end gap-2">
          <Button
            color="alternative"
            onClick={() => setOpenAutoAssignConfirmModal(false)}
          >
            Cancel
          </Button>
          <Button
            onClick={() => void handleAutoAssignSubjects()}
            disabled={
              isAutoAssigning || unassignedSubjectOfferings.length === 0
            }
          >
            Auto-assign Subjects
          </Button>
        </ModalFooter>
      </Modal>

      <Modal
        show={openAutoAssignProgressModal}
        size="md"
        popup
        dismissible={false}
      >
        <ModalBody className="p-6 text-center">
          <div className="space-y-4 py-4">
            {!isAutoAssigning && (
              <div className="flex w-full justify-center text-blue-600 dark:text-blue-400">
                <HiUserAdd className="h-12 w-12" />
              </div>
            )}
            <h3 className="text-lg font-medium text-gray-900 dark:text-white">
              {isAutoAssigning
                ? "Auto-assigning Subjects..."
                : "Auto-assignment Complete"}
            </h3>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {autoAssignProgress.status}
            </p>
            <div className="space-y-2 pt-2">
              <div className="flex justify-between text-xs font-medium text-blue-700 dark:text-blue-300">
                <span>Progress</span>
                <span>{autoAssignProgress.percentage}%</span>
              </div>
              <div
                role="progressbar"
                aria-label="Teacher assignment progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={autoAssignProgress.percentage}
                className="h-2.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700"
              >
                <div
                  className="relative h-full overflow-hidden rounded-full bg-blue-600 transition-[width] duration-300"
                  style={{ width: `${autoAssignProgress.percentage}%` }}
                >
                  {isAutoAssigning && (
                    <span
                      aria-hidden="true"
                      className="progress-glare absolute inset-y-0 left-[-25%] w-1/4 bg-gradient-to-r from-transparent via-white/70 to-transparent"
                    />
                  )}
                </div>
              </div>
            </div>
            {autoAssignProgress.finished && (
              <div className="space-y-1 text-sm text-gray-600 dark:text-gray-300">
                <p>Matched subjects: {autoAssignProgress.matched}</p>
                <p>
                  Subjects without a suitable match:{" "}
                  {autoAssignProgress.remaining}
                </p>
                <p>
                  {autoAssignProgress.saved
                    ? "Teacher preassignments were saved."
                    : "No teacher preassignments were saved."}
                </p>
              </div>
            )}
            {autoAssignProgress.finished && !isAutoAssigning && (
              <div className="flex justify-center pt-2">
                <Button onClick={() => setOpenAutoAssignProgressModal(false)}>
                  Close
                </Button>
              </div>
            )}
          </div>
        </ModalBody>
      </Modal>

      {/* CONFIG MODAL */}
      <Modal show={openConfigModal} onClose={closeConfigModal}>
        <ModalHeader>
          <div>Set Curriculum Constraints</div>
          <span className={"text-sm text-gray-500 dark:text-gray-300"}>
            Only Added Curricula are will be shown if there are any added into
            this list
          </span>
        </ModalHeader>
        <ModalBody className="max-h-[70vh] scrollbar-thin scrollbar-thumb-gray-400 scrollbar-track-transparent space-y-4 overflow-y-auto">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="preassignment-tertiary-term">
                Tertiary Term / Semester
              </Label>
              <Select
                id="preassignment-tertiary-term"
                value={selectedTertiaryTerm}
                onChange={(event) => {
                  setSelectedTertiaryTerm(event.target.value);
                }}
              >
                <option value="Semester 1">Semester 1</option>
                <option value="Semester 2">Semester 2</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="preassignment-shs-term">SHS Term</Label>
              <Select
                id="preassignment-shs-term"
                value={selectedShsTerm}
                onChange={(event) => {
                  setSelectedShsTerm(event.target.value);
                }}
              >
                <option value="Term 1">Term 1</option>
                <option value="Term 2">Term 2</option>
                <option value="Term 3">Term 3</option>
                <option value="Term 4">Term 4</option>
              </Select>
            </div>
          </div>

          <div className="rounded-xl border border-gray-200 p-4 dark:border-gray-700">
            <h3 className="mb-1 text-sm font-bold text-gray-900 dark:text-white">
              Subject Constraints (Curricula)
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
              {/* Left side - Main content area */}
              <div className="min-w-0 flex-1 rounded-l-lg border-t border-b border-l border-gray-500 p-4 dark:border-gray-300">
                {/* Total count */}
                <div className="flex items-center gap-2 pb-2">
                  <span className="text-xs font-bold dark:text-white">
                    Total Added Curriculum
                  </span>
                  <span className="text-xs font-extrabold dark:text-white">
                    ({curriculumAdd.length})
                  </span>
                </div>

                {/* Curriculum Search */}
                <Label>Curriculum Search</Label>
                <div className="relative">
                  <TextInput
                    value={curriculaSearch}
                    placeholder={"e.g. BSIT-22-01"}
                    onChange={(e) => setCurriculaSearch(e.target.value)}
                  />
                  {curriculaSearch.length >= 2 && (
                    <div className="absolute z-10 mt-1 max-h-24 w-full scrollbar-thumb-gray-400 scrollbar-track-transparent overflow-y-auto rounded border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                      {availableCurriculumSearchResults.length > 0 ? (
                        availableCurriculumSearchResults.map((item) => (
                          <div
                            key={item.curriculum_id}
                            onClick={() => handleAddCurriculum(item)}
                            className="cursor-pointer bg-black/5 p-2 py-1 text-xs hover:bg-black/10 dark:bg-white/10 dark:text-white"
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

                {/* Selected Curriculum display */}
                <div className="pt-3">
                  <div className="rounded-lg p-3">
                    <div className="pb-2 text-xs font-semibold text-gray-300">
                      Selected Curriculum:
                      {selectedCurriculumFilter !== "ALL" && (
                        <span className="pl-1 text-gray-400">
                          (Filtering by {selectedCurriculumFilter})
                        </span>
                      )}
                    </div>
                    <div className="min-h-[100px] rounded p-2">
                      {getCurriculaForProgram(selectedCurriculumFilter).length >
                      0 ? (
                        <Accordion
                          collapseAll
                          className="space-y-2 border-none"
                        >
                          {getCurriculaForProgram(selectedCurriculumFilter).map(
                            (curriculum) => {
                              const yearOptions =
                                getCurriculumYearOptions(curriculum);
                              const selectedYears =
                                curriculumYearSelections[
                                  curriculum.curriculum_id
                                ] ?? yearOptions.map((option) => option.value);

                              return (
                                <AccordionPanel key={curriculum.curriculum_id}>
                                  <AccordionTitle
                                    className={`h-10 rounded-lg px-3 text-xs font-semibold ${
                                      isShsCurriculum(curriculum)
                                        ? "!bg-yellow-500 !text-gray-950 hover:!bg-yellow-400 dark:!bg-yellow-500 dark:!text-gray-950 dark:hover:!bg-yellow-400"
                                        : "!bg-blue-600 !text-white dark:!bg-blue-600 dark:!text-white"
                                    }`}
                                  >
                                    {curriculum.curriculum_version}
                                  </AccordionTitle>
                                  <AccordionContent className="bg-white p-2 dark:bg-gray-900">
                                    <div className="flex flex-col gap-2">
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
                                      {yearOptions.map((option) => (
                                        <label
                                          key={option.value}
                                          htmlFor={`preassignment-curriculum-${curriculum.curriculum_id}-${option.value}`}
                                          className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-xs text-gray-700 dark:border-gray-600 dark:text-gray-200"
                                        >
                                          <Checkbox
                                            id={`preassignment-curriculum-${curriculum.curriculum_id}-${option.value}`}
                                            checked={selectedYears.includes(
                                              option.value,
                                            )}
                                            onChange={(event) => {
                                              setCurriculumYearSelections(
                                                (previous) => {
                                                  const current =
                                                    previous[
                                                      curriculum.curriculum_id
                                                    ] ??
                                                    yearOptions.map(
                                                      (year) => year.value,
                                                    );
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
                                  </AccordionContent>
                                </AccordionPanel>
                              );
                            },
                          )}
                        </Accordion>
                      ) : (
                        <div className="flex h-[80px] items-center justify-center text-xs text-gray-500 italic">
                          {selectedCurriculumFilter === "ALL"
                            ? "No curricula added yet. Please search and select at least one."
                            : `No curricula assigned to ${selectedCurriculumFilter}.`}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Right side - Program/Strand filter tabs */}
              <div className="flex w-[15%] min-w-[120px] shrink-0 flex-col gap-1.5">
                <div className="max-h-96 flex-1 scrollbar-thumb-gray-400 scrollbar-track-transparent overflow-y-auto">
                  {/* ALL tab */}
                  <button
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
                        const allCounts = programs.map((p) =>
                          programCurriculumCount(p.program_code),
                        );
                        const allHaveOne =
                          allCounts.length > 0 &&
                          allCounts.every((c) => c === 1);
                        const allHaveNone =
                          allCounts.length > 0 &&
                          allCounts.every((c) => c === 0);
                        if (allHaveOne)
                          return (
                            <Tooltip content="All courses have their curriculum">
                              <HiCheck className="h-4 w-4 shrink-0 cursor-help text-green-400" />
                            </Tooltip>
                          );
                        if (allHaveNone)
                          return (
                            <Tooltip content="No courses have their curriculum">
                              <HiX className="h-4 w-4 shrink-0 cursor-help text-red-400" />
                            </Tooltip>
                          );
                        return (
                          <Tooltip content="Some courses are missing or have extra curriculum">
                            <HiExclamation className="h-4 w-4 shrink-0 cursor-help text-yellow-400" />
                          </Tooltip>
                        );
                      })()}
                    </div>
                  </button>

                  {/* Program/Strand tabs */}
                  {programs.map((item) => {
                    const curriculumCount = programCurriculumCount(
                      item.program_code,
                    );
                    const isSelected =
                      selectedCurriculumFilter === item.program_code;
                    const isTertiary =
                      item.year_level?.toLowerCase() === "tertiary";

                    return (
                      <button
                        key={item.program_code}
                        onClick={() => {
                          setSelectedCurriculumFilter(item.program_code);
                          // Auto-search if no curriculum exists for this program
                          if (curriculumCount === 0) {
                            setCurriculaSearch(item.program_code);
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
                          <span className="truncate">{item.program_code}</span>
                          {curriculumCount === 0 ? (
                            <HiX className="h-4 w-4 shrink-0 text-red-400" />
                          ) : curriculumCount >= 2 ? (
                            <Tooltip content="has more than one curriculum">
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
          </div>
        </ModalBody>
        <ModalFooter className={"flex"}>
          <Button
            onClick={() => updateConfig()}
            disabled={!hasChanges() || isSubmittingConfig}
          >
            {isSubmittingConfig ? <Spinner size="sm" className="mr-2" /> : null}
            Save
          </Button>
          <Button color={"alternative"} onClick={() => closeConfigModal()}>
            Cancel
          </Button>
        </ModalFooter>
      </Modal>

      {/* DELETE TEMPLATE MODAL */}
      <Modal
        show={openTemplateDeleteModal}
        onClose={() => setOpenTemplateDeleteModal(false)}
        size="md"
      >
        <ModalHeader className="border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-2 text-red-500">
            <HiExclamation className="h-6 w-6" />
            <span className="font-bold text-gray-900 dark:text-white">
              Confirm Template Deletion
            </span>
          </div>
        </ModalHeader>
        <ModalBody className="max-h-[70vh] overflow-y-auto">
          <p className="max-w-prose text-sm leading-6 [overflow-wrap:anywhere] break-words text-gray-700 sm:text-base dark:text-gray-300">
            Permanently delete this pre-assignment template? This action cannot
            be undone and will redirect you to the teachers page.
          </p>
          <DeleteConfirmationDetails
            items={[
              { label: "Template", value: preassignmentName },
              {
                label: "Tertiary term",
                value: initialTemplateConfig.tertiary_term,
              },
              { label: "SHS term", value: initialTemplateConfig.shs_term },
              {
                label: "Curricula and year levels",
                value:
                  initialTemplateConfig.curricula
                    .map(
                      ({ curriculum_version, selected_year_levels }) =>
                        `${curriculum_version}: ${selected_year_levels.join(", ") || "No years selected"}`,
                    )
                    .join("; ") || "No curricula configured",
              },
            ]}
          />
        </ModalBody>
        <ModalFooter className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <DeleteConfirmationButton
            isOpen={openTemplateDeleteModal}
            onConfirm={executeDeleteTemplate}
            disabled={isDeletingTemplate}
            className="w-full sm:w-auto"
          >
            {isDeletingTemplate ? <Spinner size="sm" className="mr-2" /> : null}
            Confirm Deletion
          </DeleteConfirmationButton>
          <Button
            className="w-full sm:w-auto"
            color="gray"
            onClick={() => setOpenTemplateDeleteModal(false)}
            disabled={isDeletingTemplate}
          >
            Cancel
          </Button>
        </ModalFooter>
      </Modal>

      {/* ADD MODAL */}
      <Modal show={openAddModal} onClose={closeAddModal}>
        <ModalHeader>Assign Subject</ModalHeader>
        <ModalBody
          className={"scrollbar-thumb-gray-400 scrollbar-track-transparent"}
        >
          <div className="space-y-4">
            <div>
              <Label>Teacher</Label>
              <div className={"font-semibold text-gray-900 dark:text-white"}>
                {selectedTeacherName}
              </div>
            </div>

            <div>
              <Label>Preferred Subjects:</Label>
              <div className="flex w-full gap-2 overflow-x-auto">
                {isTeacherAQLoading ? (
                  <span className="dark:text-white">
                    Teacher preferences loading...
                  </span>
                ) : teacherPreferredSubjects.length > 0 ? (
                  teacherPreferredSubjects.map((subject, index) => (
                    <Badge key={`${subject}-${index}`}>{subject}</Badge>
                  ))
                ) : (
                  <span className="text-xs text-gray-400 italic">
                    No preferred subjects set.
                  </span>
                )}
              </div>
            </div>

            {selectedSubjectToAssign && (
              <>
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 shadow-sm dark:border-blue-900/50 dark:bg-blue-950/30">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold tracking-wide text-blue-700 uppercase dark:text-blue-400">
                      Selected Subject for Assignment
                    </span>
                    <span className="rounded bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800 dark:bg-blue-900 dark:text-blue-300">
                      {selectedSubjectToAssign.curriculum}
                    </span>
                  </div>
                  <div className="mt-1 text-sm font-bold text-gray-900 dark:text-white">
                    {selectedSubjectToAssign.course_name}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
                    <span className="font-mono font-medium">
                      {selectedSubjectToAssign.course_code}
                    </span>
                    <span>•</span>
                    <span>
                      {selectedSubjectToAssign.lecture_units} Lec /{" "}
                      {selectedSubjectToAssign.lab_units} Lab Units
                    </span>
                    {selectedSectionCode && (
                      <>
                        <span>•</span>
                        <span>Section {selectedSectionCode}</span>
                      </>
                    )}
                    {selectedSubjectToAssign.year_term && (
                      <>
                        <span>•</span>
                        <span>{selectedSubjectToAssign.year_term}</span>
                      </>
                    )}
                  </div>
                </div>

                {/* Projected Load & Subject Indicators inside Add Modal */}
                {(() => {
                  const selectedTeacher = teachers.find(
                    (t) => t.teacher_id === selectedTeacherID,
                  );
                  if (!selectedTeacher) return null;
                  const { prepLimit, facultyLoadLimit, overloadMax } =
                    getLimitsForTeacher(selectedTeacher.employment_type);

                  const newSubjectsCount = calculateProjectedPrepCount(
                    selectedSubjectToAssign,
                  );
                  const subjectUnits = calculateSectionOfferingLoad(
                    selectedSubjectToAssign,
                  );
                  const newTotalLoad =
                    Number(selectedTeacher.total_load || 0) + subjectUnits;

                  const isPrepExceeded = newSubjectsCount > prepLimit;
                  const isLoadExceeded = newTotalLoad > facultyLoadLimit;
                  const isHardLimitExceeded = newTotalLoad > overloadMax;

                  // Compute whether all AQs match the teacher's approved AQs
                  const aqCompute = getAQMatchStatus();
                  const fcceStatus = getFCCEMatchStatus();

                  const fcceCardColorClass = !fcceStatus.hasRecord
                    ? "border-red-300 bg-red-50/70 text-red-900 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200"
                    : fcceStatus.passed
                      ? "border-green-300 bg-green-50/70 text-green-900 dark:border-green-900/50 dark:bg-green-950/30 dark:text-green-200"
                      : "border-red-300 bg-red-50/70 text-red-900 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200";

                  return (
                    <div className="space-y-2">
                      <div className="my-2 flex w-full justify-center gap-6 rounded-lg bg-gray-50 p-3 dark:bg-gray-800">
                        {/* PROJECTED PREPARATION */}
                        <Tooltip
                          content={
                            <div>
                              Projected Prep: Estimated workload derived from
                              maximum possible subject assignments
                              post-generation.
                            </div>
                          }
                        >
                          <div className={"flex items-center justify-center"}>
                            <div>
                              <div className="text-xs text-gray-500">
                                Proj. Prep
                              </div>
                              <div
                                className={`text-lg font-bold ${
                                  isPrepExceeded
                                    ? "text-red-500"
                                    : "text-green-500"
                                }`}
                              >
                                {parseFloat(
                                  Number(newSubjectsCount).toFixed(2),
                                )}{" "}
                                / {parseFloat(Number(prepLimit).toFixed(2))}
                              </div>
                            </div>
                            <div className="ml-2 border-l border-gray-300 pl-2 dark:border-gray-600">
                              <HiBookOpen
                                className={`h-7 w-7 ${
                                  isPrepExceeded
                                    ? "text-red-500"
                                    : "text-green-500"
                                }`}
                              />
                            </div>
                          </div>
                        </Tooltip>

                        {/* PROJECTED LOAD */}
                        <Tooltip
                          content={
                            <div>
                              Projected Load: Estimated teaching hours derived
                              from maximum possible subject assignments
                              post-generation.
                            </div>
                          }
                        >
                          <div className={"flex items-center justify-center"}>
                            <div>
                              <div className="text-xs text-gray-500">
                                Proj. Load
                              </div>
                              <div
                                className={`text-lg font-bold ${
                                  isHardLimitExceeded
                                    ? "font-extrabold text-red-600"
                                    : isLoadExceeded
                                      ? "text-red-500"
                                      : "text-green-500"
                                }`}
                              >
                                {parseFloat(Number(newTotalLoad).toFixed(2))} /{" "}
                                {parseFloat(
                                  Number(facultyLoadLimit).toFixed(2),
                                )}
                              </div>
                            </div>
                            <div className="ml-2 border-l border-gray-300 pl-2 dark:border-gray-600">
                              <HiClock
                                className={`h-7 w-7 ${
                                  isHardLimitExceeded || isLoadExceeded
                                    ? "text-red-500"
                                    : "text-green-500"
                                }`}
                              />
                            </div>
                          </div>
                        </Tooltip>
                      </div>

                      {/* FCCE Status Display Section */}
                      <div
                        className={`rounded-lg border p-3 shadow-sm transition-all ${fcceCardColorClass}`}
                      >
                        <div className="mb-1 text-xs font-semibold tracking-wide uppercase">
                          {!fcceStatus.hasRecord
                            ? "No FCCE Record Found"
                            : fcceStatus.passed
                              ? "FCCE Passed"
                              : "FCCE Not Passed"}
                        </div>
                        <span className="text-xs opacity-75">
                          {!fcceStatus.hasRecord
                            ? "The teacher has no FCCE entry matching this course name and academic year/semester."
                            : fcceStatus.passed
                              ? "The teacher has successfully passed the FCCE requirement for this course."
                              : "The teacher has an FCCE entry for this course, but did not pass."}
                        </span>
                      </div>

                      {/* AQ Match Display Section */}
                      {(() => {
                        const hasNoAQsAssigned =
                          subjectAQClusters.length === 0 ||
                          subjectAQClusters.every((row) => {
                            const clusterNames = aqCompute.parseList(
                              row.cluster_names,
                            );
                            const aqs = aqCompute.parseList(row.aq_list);
                            return (
                              clusterNames.length === 0 && aqs.length === 0
                            );
                          });

                        let isNoAQRequired = false;
                        if (!hasNoAQsAssigned) {
                          isNoAQRequired = subjectAQClusters.every((row) => {
                            const aqs = aqCompute.parseList(row.aq_list);
                            return (
                              aqs.length === 1 &&
                              aqs[0].toUpperCase() === "NULL"
                            );
                          });
                        }

                        const cardColorClass = hasNoAQsAssigned
                          ? "border-yellow-300 bg-yellow-50/70 text-yellow-900 dark:border-yellow-900/50 dark:bg-yellow-950/30 dark:text-yellow-200"
                          : isNoAQRequired || aqCompute.isFullyMatched
                            ? "border-green-300 bg-green-50/70 text-green-900 dark:border-green-900/50 dark:bg-green-950/30 dark:text-green-200"
                            : "border-red-300 bg-red-50/70 text-red-900 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200";

                        return (
                          <div
                            className={`rounded-lg border p-3 shadow-sm transition-all ${cardColorClass}`}
                          >
                            <div className="mb-2 text-xs font-semibold tracking-wide uppercase">
                              {hasNoAQsAssigned
                                ? "No AQs Assigned to Subject"
                                : isNoAQRequired
                                  ? "No AQ Required for Subject"
                                  : aqCompute.isFullyMatched
                                    ? "Qualified to Teach"
                                    : "Missing Required AQ(s)"}
                            </div>
                            {isAQLoading ? (
                              <div className="flex items-center gap-2 text-xs opacity-75">
                                <Spinner size="sm" />
                                <span>Loading AQ clusters...</span>
                              </div>
                            ) : hasNoAQsAssigned ? (
                              <span className="text-xs italic opacity-75">
                                This subject has no AQs assigned to it.
                              </span>
                            ) : subjectAQClusters.length > 0 ? (
                              <div className="flex flex-col gap-2">
                                {subjectAQClusters.map((row, idx) => {
                                  const aqs = aqCompute.parseList(row.aq_list);
                                  const isNullRow =
                                    aqs.length === 1 &&
                                    aqs[0].toUpperCase() === "NULL";

                                  return (
                                    <div
                                      key={idx}
                                      className="flex flex-col gap-1 text-xs"
                                    >
                                      <div className="font-semibold">
                                        {row.course_name} ({row.program_code})
                                      </div>
                                      {isNullRow ? (
                                        <span className="font-medium text-green-700 dark:text-green-300">
                                          No AQ Required
                                        </span>
                                      ) : aqs.length > 0 ? (
                                        <div className="flex flex-wrap items-center gap-1">
                                          <span className="opacity-75">
                                            AQ List:
                                          </span>
                                          {aqs.map(
                                            (aq: string, aqIdx: number) => {
                                              const isMatched =
                                                aqCompute.teacherAQList.includes(
                                                  aq.trim().toLowerCase(),
                                                );
                                              return (
                                                <Badge
                                                  key={aqIdx}
                                                  color={
                                                    isMatched ? "green" : "red"
                                                  }
                                                  size="sm"
                                                >
                                                  {aq}
                                                </Badge>
                                              );
                                            },
                                          )}
                                        </div>
                                      ) : (
                                        <span className="opacity-75">
                                          AQ List: No AQ.
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="text-xs italic opacity-75">
                                No AQ clusters found for this subject.
                              </span>
                            )}
                          </div>
                        );
                      })()}

                      {isHardLimitExceeded && (
                        <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
                          <div className="flex items-center gap-1.5 font-semibold">
                            <HiExclamation className="h-5 w-5 shrink-0" />
                            <span>Hard Limit Exceeded</span>
                          </div>
                          <p className="mt-1 text-xs">
                            Total load (
                            {parseFloat(Number(newTotalLoad).toFixed(2))})
                            exceeds the absolute maximum overload limit (
                            {parseFloat(Number(overloadMax).toFixed(2))}). You
                            cannot proceed with this assignment.
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        </ModalBody>
        <ModalFooter className={"flex"}>
          {(() => {
            const selectedTeacher = teachers.find(
              (t) => t.teacher_id === selectedTeacherID,
            );
            const overloadMax = selectedTeacher
              ? getLimitsForTeacher(selectedTeacher.employment_type).overloadMax
              : 0;
            const subjectUnits = selectedSubjectToAssign
              ? calculateSectionOfferingLoad(selectedSubjectToAssign)
              : 0;
            const newTotalLoad =
              Number(selectedTeacher?.total_load || 0) + subjectUnits;
            const isHardLimitExceeded = newTotalLoad > overloadMax;

            return (
              <Button
                disabled={
                  !selectedSubjectToAssign ||
                  isSubmittingAddPreAssignment ||
                  isHardLimitExceeded
                }
                onClick={handlePreAssignmentSaveClick}
              >
                {isSubmittingAddPreAssignment ? (
                  <Spinner size="sm" className="mr-2" />
                ) : null}
                Save
              </Button>
            );
          })()}
          <Button color={"alternative"} onClick={() => closeAddModal()}>
            Cancel
          </Button>
        </ModalFooter>
      </Modal>

      {/* OVER-LIMIT WARNING CONFIRMATION MODAL */}
      <Modal
        show={openWarningModal}
        onClose={() => setOpenWarningModal(false)}
        size="md"
      >
        <ModalHeader className="border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-2 text-yellow-500">
            <HiExclamation className="h-6 w-6" />
            <span className="font-bold text-gray-900 dark:text-white">
              Limit Exceeded Warning
            </span>
          </div>
        </ModalHeader>
        <ModalBody>
          <div className="space-y-4">
            <p className="text-sm text-gray-600 dark:text-gray-300">
              Assigning this subject will cause <b>{selectedTeacherName}</b> to
              exceed their allowed maximum prep count or total load limit. Do
              you still want to proceed?
            </p>

            {(() => {
              const selectedTeacher = teachers.find(
                (t) => t.teacher_id === selectedTeacherID,
              );
              if (!selectedTeacher) return null;
              const { prepLimit, facultyLoadLimit } = getLimitsForTeacher(
                selectedTeacher.employment_type,
              );

              const newSubjectsCount = calculateProjectedPrepCount(
                selectedSubjectToAssign,
              );
              const subjectUnits = selectedSubjectToAssign
                ? calculateSectionOfferingLoad(selectedSubjectToAssign)
                : 0;
              const newTotalLoad =
                Number(selectedTeacher.total_load || 0) + subjectUnits;

              return (
                <div className="my-4 flex w-full justify-center gap-6 rounded-lg bg-gray-50 p-4 dark:bg-gray-800">
                  <div className={"flex items-center justify-center"}>
                    <div>
                      <div className="text-xs text-gray-500">Proj. Prep</div>
                      <div
                        className={`text-xl font-bold ${
                          parseFloat(Number(newSubjectsCount).toFixed(2)) >
                          parseFloat(Number(prepLimit).toFixed(2))
                            ? "text-red-500"
                            : "text-green-500"
                        }`}
                      >
                        {parseFloat(Number(newSubjectsCount).toFixed(2))} /{" "}
                        {parseFloat(Number(prepLimit).toFixed(2))}
                      </div>
                    </div>
                    <div className="ml-2 border-l border-gray-300 pl-2 dark:border-gray-600">
                      <HiBookOpen className={"h-8 w-8 text-red-500"} />
                    </div>
                  </div>

                  <div className={"flex items-center justify-center"}>
                    <div>
                      <div className="text-xs text-gray-500">Proj. Load</div>
                      <div
                        className={`text-xl font-bold ${
                          parseFloat(Number(newTotalLoad).toFixed(2)) >
                          parseFloat(Number(facultyLoadLimit).toFixed(2))
                            ? "text-red-500"
                            : "text-green-500"
                        }`}
                      >
                        {parseFloat(Number(newTotalLoad).toFixed(2))} /{" "}
                        {parseFloat(Number(facultyLoadLimit).toFixed(2))}
                      </div>
                    </div>
                    <div className="ml-2 border-l border-gray-300 pl-2 dark:border-gray-600">
                      <HiClock className={"h-8 w-8 text-red-500"} />
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </ModalBody>
        <ModalFooter className="flex justify-end gap-2">
          <Button
            color="red"
            onClick={executeAddPreAssignment}
            disabled={isSubmittingAddPreAssignment}
          >
            {isSubmittingAddPreAssignment ? (
              <Spinner size="sm" className="mr-2" />
            ) : null}
            Proceed Anyway
          </Button>
          <Button
            color="gray"
            onClick={() => setOpenWarningModal(false)}
            disabled={isSubmittingAddPreAssignment}
          >
            Cancel
          </Button>
        </ModalFooter>
      </Modal>

      {/* UNMET REQUIREMENTS (AQ & FCCE) WARNING CONFIRMATION MODAL */}
      <Modal
        show={openUnmetRequirementsWarningModal}
        onClose={() => setOpenUnmetRequirementsWarningModal(false)}
        size="md"
      >
        <ModalHeader className="border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-2 text-yellow-500">
            <HiExclamation className="h-6 w-6" />
            <span className="font-bold text-gray-900 dark:text-white">
              Unmet Requirements Warning
            </span>
          </div>
        </ModalHeader>
        <ModalBody>
          {(() => {
            const isFullyMatched = checkIsFullyMatched();
            const fcceStatus = getFCCEMatchStatus();
            const isFcceMet = fcceStatus.hasRecord && fcceStatus.passed;

            let missingMessage = "";
            if (!isFullyMatched && !isFcceMet) {
              missingMessage =
                "both the required Academic Qualifications (AQ) and the Faculty Course Competency Evaluation (FCCE) requirements";
            } else if (!isFullyMatched) {
              missingMessage = "the required Academic Qualifications (AQ)";
            } else if (!isFcceMet) {
              missingMessage =
                "the required Faculty Course Competency Evaluation (FCCE) requirement";
            }

            return (
              <p className="text-sm text-gray-600 dark:text-gray-300">
                <b>{selectedTeacherName}</b> does not meet {missingMessage} for
                this subject. Do you still want to proceed with this assignment?
              </p>
            );
          })()}
        </ModalBody>
        <ModalFooter className="flex justify-end gap-2">
          <Button
            color="red"
            onClick={executeAddPreAssignment}
            disabled={isSubmittingAddPreAssignment}
          >
            {isSubmittingAddPreAssignment ? (
              <Spinner size="sm" className="mr-2" />
            ) : null}
            Proceed Anyway
          </Button>
          <Button
            color="alternative"
            onClick={() => setOpenUnmetRequirementsWarningModal(false)}
            disabled={isSubmittingAddPreAssignment}
          >
            Cancel
          </Button>
        </ModalFooter>
      </Modal>

      {/* NO AQ ASSIGNED WARNING CONFIRMATION MODAL */}
      <Modal
        show={openNoAQAssignedWarningModal}
        onClose={() => setOpenNoAQAssignedWarningModal(false)}
        size="md"
      >
        <ModalHeader className="border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-2 text-yellow-500">
            <HiExclamation className="h-6 w-6" />
            <span className="font-bold text-gray-900 dark:text-white">
              No AQs Assigned Warning
            </span>
          </div>
        </ModalHeader>
        <ModalBody>
          <p className="max-w-prose text-sm leading-6 [overflow-wrap:anywhere] break-words text-gray-700 sm:text-base dark:text-gray-300">
            This subject has <b>no Academic Qualifications (AQs) assigned</b> to
            it in the system. Are you sure you want to assign{" "}
            <b>{selectedSubjectToAssign?.course_name}</b> to{" "}
            <b>{selectedTeacherName}</b>?
          </p>
        </ModalBody>
        <ModalFooter className="flex justify-end gap-2">
          <Button
            color="red"
            onClick={() => {
              setOpenNoAQAssignedWarningModal(false);
              void executeAddPreAssignment();
            }}
            disabled={isSubmittingAddPreAssignment}
          >
            {isSubmittingAddPreAssignment ? (
              <Spinner size="sm" className="mr-2" />
            ) : null}
            Proceed Anyway
          </Button>
          <Button
            color="alternative"
            onClick={() => setOpenNoAQAssignedWarningModal(false)}
            disabled={isSubmittingAddPreAssignment}
          >
            Cancel
          </Button>
        </ModalFooter>
      </Modal>

      {/* REMOVE SUBJECT PRE-ASSIGNMENT CONFIRMATION MODAL */}
      <Modal
        show={openDeleteModal}
        onClose={() => setOpenDeleteModal(false)}
        size="md"
      >
        <ModalHeader className="border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-2 text-red-500">
            <HiExclamation className="h-6 w-6" />
            <span className="font-bold text-gray-900 dark:text-white">
              Confirm Subject Pre-assignment Removal
            </span>
          </div>
        </ModalHeader>
        <ModalBody className="max-h-[70vh] overflow-y-auto">
          <p className="max-w-prose text-sm leading-6 [overflow-wrap:anywhere] break-words text-gray-700 sm:text-base dark:text-gray-300">
            Remove this subject pre-assignment?
          </p>
          <DeleteConfirmationDetails
            items={[
              {
                label: "Subject",
                value: subjectToDelete?.subject_name,
              },
              { label: "Teacher", value: selectedTeacherName },
              { label: "Pre-assignment", value: preassignmentName },
              { label: "Department", value: subjectToDelete?.department },
              { label: "Year / term", value: subjectToDelete?.year_term },
              { label: "Lecture units", value: subjectToDelete?.lecture_units },
              { label: "Lab units", value: subjectToDelete?.lab_units },
            ]}
          />
        </ModalBody>
        <ModalFooter className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <DeleteConfirmationButton
            isOpen={openDeleteModal}
            onConfirm={executeDeletePreassignment}
            disabled={isSubmittingDelete}
            className="w-full sm:w-auto"
          >
            {isSubmittingDelete ? <Spinner size="sm" className="mr-2" /> : null}
            Confirm Removal
          </DeleteConfirmationButton>
          <Button
            className="w-full sm:w-auto"
            color="gray"
            onClick={() => setOpenDeleteModal(false)}
            disabled={isSubmittingDelete}
          >
            Cancel
          </Button>
        </ModalFooter>
      </Modal>

      {/* Template Does Not Exist Modal */}
      <Modal
        show={!templateExists && !constraintsLoading}
        size="md"
        onClose={() => {}}
        popup
      >
        <ModalHeader />
        <ModalBody>
          <div className="text-center">
            <HiExclamation className="mx-auto mb-4 h-14 w-14 text-red-400 dark:text-red-500" />
            <h3 className="mb-2 text-lg font-bold text-gray-900 dark:text-white">
              Template Not Found
            </h3>
            <p className="mb-5 text-sm text-gray-500 dark:text-gray-400">
              The pre-assignment template{" "}
              <span className="font-semibold">{preassignmentName}</span> does
              not exist or may have been deleted.
            </p>
            <div className="flex justify-center">
              <button
                className="flex items-center rounded-lg border border-gray-300 bg-white px-4 py-2 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-white dark:hover:bg-gray-700"
                onClick={() => router.push("/teachers")}
              >
                <HiChevronLeft className="mr-1.5 h-4 w-4" /> Back to Teachers
              </button>
            </div>
          </div>
        </ModalBody>
      </Modal>
    </div>
  );
}

function DisplayWarning({ count, dm }: DisplayWarningProps) {
  return (
    <>
      {count > 0 && (
        <Tooltip
          placement={"bottom"}
          className={"hidden sm:block"}
          style={dm ? "dark" : "light"}
          content={`${count} teacher(s) without assigned subjects`}
        >
          <Button outline color={"alternative"} className={"gap-2 border-0"}>
            <HiExclamation className={"h-8 w-8 text-yellow-400"} />
            <span className={"sm:hidden"}>
              {count} teacher(s) without assigned subjects
            </span>
          </Button>
        </Tooltip>
      )}
    </>
  );
}
