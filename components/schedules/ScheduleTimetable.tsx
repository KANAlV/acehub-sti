"use client";

import React, {
  useEffect,
  useState,
  useCallback,
  useRef,
  useMemo,
  ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  Card,
  Modal,
  ModalBody,
  ModalHeader,
  ModalFooter,
  Spinner,
  Select,
  Accordion,
  AccordionPanel,
  AccordionTitle,
  AccordionContent,
  Badge,
  Tooltip,
  useThemeMode,
  TextInput,
  Dropdown,
} from "flowbite-react";
import {
  HiArrowLeft,
  HiOutlineExternalLink,
  HiOutlineExclamationCircle,
  HiPencil,
  HiX,
  HiRefresh,
  HiLocationMarker,
  HiScissors,
  HiDotsVertical,
  HiUserAdd,
  HiExclamationCircle,
  HiClock,
  HiSearch,
} from "react-icons/hi";
import { FaFileExcel } from "react-icons/fa6";
import {
  fetchScheduleByName,
  fetchTimetableEntriesByScheduleId,
  fetchBreakPeriods,
  fetchBreakPeriodsCount,
  fetchSubjectsUnitsByIds,
  getRoomsForGeneration,
  fetchRoomTypeList,
  fetchFacultyLoadConfig,
  saveScheduleEntries,
  getTeachersWithAqAndFcce,
  Configuration,
  TimetableEntryRecord,
  SubjectUnitsRecord,
  RoomForGeneration,
  RoomType,
} from "@/app/actions/system";
import { HiCheck, HiExclamationTriangle } from "react-icons/hi2";
import TeacherAssignmentModal from "@/components/schedules/TeacherAssignmentModal";
import { GiCoffeeCup } from "react-icons/gi";
import {
  exportByFloor,
  exportByProgram,
  exportByYear,
  exportBySection,
  exportByTeacher,
  getUniqueFloors,
  getUniquePrograms,
  getUniqueYears,
  getUniqueSections,
  getSectionsByProgram,
  getUniqueTeachers,
} from "@/utils/timetableExport";
import { generateSubjectAbv } from "@/utils/NameAbbreviator";

interface RoomAccordionDropdownProps {
  allRooms: RoomForGeneration[];
  selectedRoom: string;
  allRoomsLabel: string;
  selectedSection: string;
  onRoomChange: (value: string) => void;
  open: boolean;
  onToggleOpen: () => void;
  hideAll?: boolean;
}

function RoomAccordionDropdown({
  allRooms,
  selectedRoom,
  allRoomsLabel,
  selectedSection,
  onRoomChange,
  open,
  onToggleOpen,
  hideAll = false,
}: RoomAccordionDropdownProps) {
  const [expandedFloors, setExpandedFloors] = useState<Set<string>>(new Set());
  const dropdownRef = useRef<HTMLDivElement>(null);

  const sortAlphanumeric = (a: string, b: string) => {
    const numA = parseInt(a, 10);
    const numB = parseInt(b, 10);
    if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
    if (!isNaN(numA)) return -1;
    if (!isNaN(numB)) return 1;
    return a.localeCompare(b);
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        if (open) onToggleOpen();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open, onToggleOpen]);

  const floorRooms = allRooms
    .filter((r) => r.floor_level !== null && r.floor_level > 0)
    .sort((a, b) => {
      const floorDiff = (a.floor_level || 0) - (b.floor_level || 0);
      if (floorDiff !== 0) return floorDiff;
      return sortAlphanumeric(a.room_name ?? "", b.room_name ?? "");
    })
    .reduce<Record<number, RoomForGeneration[]>>((acc, room) => {
      const floor = room.floor_level!;
      if (!acc[floor]) acc[floor] = [];
      acc[floor].push(room);
      return acc;
    }, {});

  const unassignedRooms = allRooms
    .filter((r) => r.floor_level === null || r.floor_level <= 0)
    .sort((a, b) => sortAlphanumeric(a.room_name ?? "", b.room_name ?? ""));

  const toggleFloor = (floor: string) => {
    setExpandedFloors((prev) => {
      if (prev.has(floor)) {
        return new Set();
      }
      return new Set([floor]);
    });
  };

  const handleRoomChange = (val: string) => {
    if (val === "ALL" && selectedSection === "ALL") return;
    onRoomChange(val);
    onToggleOpen();
  };

  const displayLabel = selectedRoom === allRoomsLabel ? "-- All Rooms --" : selectedRoom;

  return (
    <div className="relative w-full sm:w-44" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => onToggleOpen()}
        className="flex w-full items-center justify-between rounded-lg border border-gray-300 bg-white px-3 py-2 text-left text-xs text-gray-700 shadow-sm transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
      >
        <span className="truncate">{displayLabel}</span>
        <svg
          className={`ml-2 h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-gray-300 bg-white p-2 shadow-lg dark:border-gray-600 dark:bg-gray-800">
          {!hideAll && (
            <button
              type="button"
              onClick={() => handleRoomChange(allRoomsLabel)}
              className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors ${
                selectedRoom === allRoomsLabel
                  ? "bg-blue-100 font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300"
                  : "hover:bg-gray-100 text-gray-700 dark:hover:bg-gray-700 dark:text-gray-300"
              }`}
            >
              -- All Rooms --
              {selectedRoom === allRoomsLabel && (
                <HiCheck className="ml-auto h-4 w-4 text-blue-600 dark:text-blue-400" />
              )}
            </button>
          )}

          {Object.entries(floorRooms)
            .sort(([a], [b]) => Number(a) - Number(b))
            .map(([floor, rooms]) => (
              <div key={floor} className="mt-1">
                <button
                  type="button"
                  onClick={() => toggleFloor(floor)}
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700"
                >
                  <span>Floor {floor}</span>
                  <div className="flex items-center gap-1">
                    <span className="text-gray-500 dark:text-gray-500">{rooms.length}</span>
                    <svg
                      className={`h-3 w-3 transition-transform ${expandedFloors.has(floor) ? "rotate-90" : ""}`}
                      fill="currentColor"
                      viewBox="0 0 20 20"
                    >
                      <path fillRule="evenodd" d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z" clipRule="evenodd" />
                    </svg>
                  </div>
                </button>
                {expandedFloors.has(floor) && (
                  <div className="ml-2 mt-1 space-y-0.5 border-l-2 border-gray-200 pl-2 dark:border-gray-600">
                    {rooms.map((room) => (
                      <button
                        key={room.room_id}
                        type="button"
                        onClick={() => handleRoomChange(room.room_name ?? "")}
                        className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs transition-colors ${
                          selectedRoom === (room.room_name ?? "")
                            ? "bg-blue-100 font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300"
                            : "hover:bg-gray-100 text-gray-700 dark:hover:bg-gray-700 dark:text-gray-300"
                        }`}
                      >
                        {room.room_name}
                        {selectedRoom === (room.room_name ?? "") && (
                          <HiCheck className="ml-auto h-4 w-4 text-blue-600 dark:text-blue-400" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

          {unassignedRooms.length > 0 && (
            <div className="mt-1">
              <button
                type="button"
                onClick={() => toggleFloor("unassigned")}
                className="flex w-full items-center justify-between rounded px-2 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700"
              >
                <span>Unassigned Floor</span>
                <div className="flex items-center gap-1">
                  <span className="text-gray-500 dark:text-gray-500">{unassignedRooms.length}</span>
                  <svg
                    className={`h-3 w-3 transition-transform ${expandedFloors.has("unassigned") ? "rotate-90" : ""}`}
                    fill="currentColor"
                    viewBox="0 0 20 20"
                  >
                    <path fillRule="evenodd" d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z" clipRule="evenodd" />
                  </svg>
                </div>
              </button>
              {expandedFloors.has("unassigned") && (
                <div className="ml-2 mt-1 space-y-0.5 border-l-2 border-gray-200 pl-2 dark:border-gray-600">
                  {unassignedRooms.map((room) => (
                    <button
                      key={room.room_id}
                      type="button"
                      onClick={() => handleRoomChange(room.room_name ?? "")}
                      className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs transition-colors ${
                        selectedRoom === (room.room_name ?? "")
                          ? "bg-blue-100 font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300"
                          : "hover:bg-gray-100 text-gray-700 dark:hover:bg-gray-700 dark:text-gray-300"
                      }`}
                    >
                      {room.room_name}
                      {selectedRoom === (room.room_name ?? "") && (
                        <HiCheck className="ml-auto h-4 w-4 text-blue-600 dark:text-blue-400" />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface SectionAccordionDropdownProps {
  sections: { section: string; courseCode: string }[];
  selectedSection: string;
  onSectionChange: (value: string) => void;
  open: boolean;
  onToggleOpen: () => void;
  hideAll?: boolean;
}

function SectionAccordionDropdown({
  sections,
  selectedSection,
  onSectionChange,
  open,
  onToggleOpen,
  hideAll = false,
}: SectionAccordionDropdownProps) {
  const [expandedCourses, setExpandedCourses] = useState<Set<string>>(new Set());
  const dropdownRef = useRef<HTMLDivElement>(null);

  const sortAlphanumeric = (a: string, b: string) => {
    const numA = parseInt(a, 10);
    const numB = parseInt(b, 10);
    if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
    if (!isNaN(numA)) return -1;
    if (!isNaN(numB)) return 1;
    return a.localeCompare(b);
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        if (open) onToggleOpen();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open, onToggleOpen]);

  const getCoursePrefix = (sectionName: string): string => {
    const match = sectionName.match(/^([A-Za-z]+)/);
    return match ? match[1].toUpperCase() : sectionName;
  };

  const courseSections = sections
    .sort((a, b) => {
      const prefixA = getCoursePrefix(a.section);
      const prefixB = getCoursePrefix(b.section);
      const prefixDiff = prefixA.localeCompare(prefixB);
      if (prefixDiff !== 0) return prefixDiff;
      return sortAlphanumeric(a.section, b.section);
    })
    .reduce<Record<string, string[]>>((acc, s) => {
      const prefix = getCoursePrefix(s.section);
      if (!acc[prefix]) acc[prefix] = [];
      acc[prefix].push(s.section);
      return acc;
    }, {});

  const toggleCourse = (course: string) => {
    setExpandedCourses((prev) => {
      if (prev.has(course)) {
        return new Set();
      }
      return new Set([course]);
    });
  };

  const handleSectionChange = (val: string) => {
    onSectionChange(val);
    onToggleOpen();
  };

  const displayLabel = selectedSection === "ALL" ? "-- All Sections --" : selectedSection;

  return (
    <div className="relative w-full sm:w-44" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => onToggleOpen()}
        className="flex w-full items-center justify-between rounded-lg border border-gray-300 bg-white px-3 py-2 text-left text-xs text-gray-700 shadow-sm transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
      >
        <span className="truncate">{displayLabel}</span>
        <svg
          className={`ml-2 h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-gray-300 bg-white p-2 shadow-lg dark:border-gray-600 dark:bg-gray-800">
          {!hideAll && (
            <button
              type="button"
              onClick={() => handleSectionChange("ALL")}
              className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors ${
                selectedSection === "ALL"
                  ? "bg-blue-100 font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300"
                  : "hover:bg-gray-100 text-gray-700 dark:hover:bg-gray-700 dark:text-gray-300"
              }`}
            >
              -- All Sections --
              {selectedSection === "ALL" && (
                <HiCheck className="ml-auto h-4 w-4 text-blue-600 dark:text-blue-400" />
              )}
            </button>
          )}

          {Object.entries(courseSections)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([course, secList]) => (
              <div key={course} className="mt-1">
                <button
                  type="button"
                  onClick={() => toggleCourse(course)}
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700"
                >
                  <span>{course}</span>
                  <div className="flex items-center gap-1">
                    <span className="text-gray-500 dark:text-gray-500">{secList.length}</span>
                    <svg
                      className={`h-3 w-3 transition-transform ${expandedCourses.has(course) ? "rotate-90" : ""}`}
                      fill="currentColor"
                      viewBox="0 0 20 20"
                    >
                      <path fillRule="evenodd" d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z" clipRule="evenodd" />
                    </svg>
                  </div>
                </button>
                {expandedCourses.has(course) && (
                  <div className="ml-2 mt-1 space-y-0.5 border-l-2 border-gray-200 pl-2 dark:border-gray-600">
                    {secList.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => handleSectionChange(sec)}
                        className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs transition-colors ${
                          selectedSection === sec
                            ? "bg-blue-100 font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300"
                            : "hover:bg-gray-100 text-gray-700 dark:hover:bg-gray-700 dark:text-gray-300"
                        }`}
                      >
                        {sec}
                        {selectedSection === sec && (
                          <HiCheck className="ml-auto h-4 w-4 text-blue-600 dark:text-blue-400" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

interface TimetableTeacherOption {
  teacher_id: string;
  full_name: string;
  teacher_code: string | null;
}

interface TeacherSearchDropdownProps {
  teachers: TimetableTeacherOption[];
  selectedTeacher: string;
  onTeacherChange: (value: string) => void;
  open: boolean;
  onToggleOpen: () => void;
  allowAll: boolean;
}

function TeacherSearchDropdown({
  teachers,
  selectedTeacher,
  onTeacherChange,
  open,
  onToggleOpen,
  allowAll,
}: TeacherSearchDropdownProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setDebouncedSearchQuery(searchQuery.trim());
    }, 1500);

    return () => window.clearTimeout(timeoutId);
  }, [searchQuery]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        if (open) onToggleOpen();
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open, onToggleOpen]);

  const selectedTeacherRecord = teachers.find(
    (teacher) => teacher.teacher_id === selectedTeacher,
  );
  const isDebouncing = searchQuery.trim() !== debouncedSearchQuery;
  const visibleTeachers = teachers
    .filter((teacher) => {
      const query = debouncedSearchQuery.toLowerCase();
      return (
        !query ||
        teacher.full_name.toLowerCase().includes(query) ||
        (teacher.teacher_code ?? "").toLowerCase().includes(query)
      );
    })
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  const selectTeacher = (teacherId: string) => {
    onTeacherChange(teacherId);
    setSearchQuery("");
    setDebouncedSearchQuery("");
    onToggleOpen();
  };

  return (
    <div className="relative w-full sm:w-64" ref={dropdownRef}>
      <TextInput
        id="timetable-teacher-filter"
        icon={HiSearch}
        sizing="sm"
        value={searchQuery}
        placeholder={
          selectedTeacherRecord
            ? `${selectedTeacherRecord.full_name}${selectedTeacherRecord.teacher_code ? ` (${selectedTeacherRecord.teacher_code})` : ""}`
            : selectedTeacher === "ALL"
              ? "All teachers"
              : "Search teachers..."
        }
        aria-label="Search teachers"
        aria-expanded={open}
        onFocus={() => {
          if (!open) onToggleOpen();
        }}
        onChange={(event) => setSearchQuery(event.target.value)}
      />
      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white p-1 shadow-lg dark:border-gray-700 dark:bg-gray-800">
          {isDebouncing ? (
            <p className="px-3 py-2 text-xs text-gray-500 dark:text-gray-400">
              Searching...
            </p>
          ) : (
            <>
              {allowAll && (
                <button
                  type="button"
                  onClick={() => selectTeacher("ALL")}
                  className={`flex w-full items-center rounded px-3 py-2 text-left text-xs transition-colors ${
                    selectedTeacher === "ALL"
                      ? "bg-blue-100 font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300"
                      : "text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700"
                  }`}
                >
                  All Teachers
                  {selectedTeacher === "ALL" && (
                    <HiCheck className="ml-auto h-4 w-4 text-blue-600 dark:text-blue-400" />
                  )}
                </button>
              )}
              {visibleTeachers.map((teacher) => (
                <button
                  key={teacher.teacher_id}
                  type="button"
                  onClick={() => selectTeacher(teacher.teacher_id)}
                  className={`flex w-full items-center rounded px-3 py-2 text-left text-xs transition-colors ${
                    selectedTeacher === teacher.teacher_id
                      ? "bg-blue-100 font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300"
                      : "text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700"
                  }`}
                >
                  <span className="truncate">{teacher.full_name}</span>
                  {teacher.teacher_code && (
                    <span className="ml-1 shrink-0 text-gray-500 dark:text-gray-400">
                      ({teacher.teacher_code})
                    </span>
                  )}
                  {selectedTeacher === teacher.teacher_id && (
                    <HiCheck className="ml-auto h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                  )}
                </button>
              ))}
              {visibleTeachers.length === 0 && (
                <p className="px-3 py-2 text-xs text-gray-500 dark:text-gray-400">
                  No teachers found.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

interface ScheduleTimetableClientProps {
  scheduleName: string;
}

interface BreakPeriodRecord {
  break_id: string;
  break_description: string;
  day_of_week: string | number;
  start_time: string;
  end_time: string;
}

export interface LocalTimetableEntry extends Omit<
  TimetableEntryRecord,
  | "subject_id"
  | "teacher_id"
  | "room_id"
  | "lecture_units"
  | "lab_units"
  | "teacher_code"
  | "type"
> {
  subject_id: string | null;
  teacher_id: string | null;
  room_id: string | null;
  lecture_units: number;
  lab_units: number;
  teacher_code: string;
  type?: string; // "Lecture" | "Laboratory"
  originalDuration?: number;
}

interface DragPayload {
  type: "new" | "existing";
  scheduleEntryId?: string;
  courseCode?: string;
  courseName?: string;
  section: string;
  roomName?: string | null;
  subjectId?: string | null;
  roomId?: string | null;
  teacherId?: string | null;
  entryType?: string;
  duration?: number;
  lectureUnits?: number;
  labUnits?: number;
  originalDay?: string;
  originalStartTime?: number;
  originalEndTime?: number;
}

interface DropOverrides {
  allowRoomTypeMismatch?: boolean;
  allowConsecutiveTeaching?: boolean;
  allowLectureInLabRoom?: boolean;
  allowBreakConflict?: boolean;
}

export default function ScheduleTimetableClient({
                                                  scheduleName,
                                                }: ScheduleTimetableClientProps) {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(true);

  // --- Dark Mode ---
  const { computedMode } = useThemeMode();
  const isDarkMode = computedMode === "dark";

  // --- Staging States for Local Edits --- //
  const [originalEntries, setOriginalEntries] = useState<LocalTimetableEntry[]>(
    [],
  );
  const [changedSchedules, setChangedSchedules] = useState<
    LocalTimetableEntry[]
  >([]);

  // --- Timetable Controls --- //
  const [currentRoom, setCurrentRoom] = useState("ALL");

  // --- Config & Limits State --- //
  const [config, setConfig] = useState<Configuration | null>(null);
  const [teacherEmploymentMap, setTeacherEmploymentMap] = useState<
    Map<string, string>
  >(new Map());
  const [timetableTeachers, setTimetableTeachers] = useState<
    TimetableTeacherOption[]
  >([]);

  // --- Rooms, Room Types & Subject Metadata Maps --- //
  const [allRooms, setAllRooms] = useState<RoomForGeneration[]>([]);
  const [roomTypesList, setRoomTypesList] = useState<RoomType[]>([]);
  const [subjectUnitsMap, setSubjectUnitsMap] = useState<
    Map<string, { lecture_units: number; lab_units: number; lab_type: string }>
  >(new Map());

  const [error, setError] = useState<string | null>(null);
  const [scheduleID, setScheduleID] = useState<string | null>(null);
  const [scheduleExists, setScheduleExists] = useState<boolean>(true);

  // --- Edit Mode & Sidepanel State --- //
  const [isEditMode, setIsEditMode] = useState<boolean>(false);
  const [sidebarViewMode, setSidebarViewMode] = useState<"section" | "teacher">(
    "section",
  );
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [conflictModalData, setConflictModalData] = useState<{
    show: boolean;
    title: string;
    message: ReactNode;
  }>({ show: false, title: "", message: "" });

  // --- Item-Level Action Menu Popup State (Dismissible by clicking outside) --- //
  const [activeMenuEntryId, setActiveMenuEntryId] = useState<string | null>(
    null,
  );

  // --- Teacher Assignment Modal State --- //
  const [teacherAssignModalData, setTeacherAssignModalData] = useState<{
    show: boolean;
    entry: LocalTimetableEntry | null;
    subjectEntries: LocalTimetableEntry[];
  }>({ show: false, entry: null, subjectEntries: [] });

  // --- Split Modal State & Duplicate Scanning --- //
  const [splitModalData, setSplitModalData] = useState<{
    show: boolean;
    entry: LocalTimetableEntry | null;
    splitDurations: number[]; // in minutes
    matchingDuplicates: LocalTimetableEntry[];
  }>({
    show: false,
    entry: null,
    splitDurations: [60, 60],
    matchingDuplicates: [],
  });

  // --- Confirmation Modal State for Room Type, Break & 4-Hour Overrides --- //
  const [confirmModalData, setConfirmModalData] = useState<{
    show: boolean;
    title: string;
    message: ReactNode;
    onConfirm: () => void;
  }>({ show: false, title: "", message: "", onConfirm: () => {} });

  // --- Dragging State & Highlight --- //
  const [draggedEntryId, setDraggedEntryId] = useState<string | null>(null);
  const [dragSourceInfo, setDragSourceInfo] = useState<{
    day: string;
    start_time: number;
    duration: number;
    course_code: string;
  } | null>(null);
  const [dragOverCell, setDragOverCell] = useState<{
    day: string;
    timeSlot: string;
    duration: number;
  } | null>(null);

  const hasDroppedRef = useRef<boolean>(false);
  const draggedDurationRef = useRef<number>(60); // Tracks precise duration during drag

  // --- Break Periods State --- //
  const [breakPeriods, setBreakPeriods] = useState<BreakPeriodRecord[]>([]);
  const [breakPeriodCount, setBreakPeriodCount] = useState(0);

  // --- Display & Filter States --- //
  const [selectedTimetableSection, setSelectedTimetableSection] =
    useState<string>("ALL");
  const [timetableFilterMode, setTimetableFilterMode] = useState<
    "section" | "teacher"
  >("section");
  const [selectedTimetableTeacher, setSelectedTimetableTeacher] =
    useState<string>("ALL");
  const [selectedTimetableRoom, setSelectedTimetableRoom] =
    useState<string>("ALL");

  // --- Dropdown open state for mutual exclusion ---
  const [activeDropdown, setActiveDropdown] = useState<
    "section" | "teacher" | "room" | null
  >(null);
  const toggleSectionDropdown = () => setActiveDropdown(prev => prev === "section" ? null : "section");
  const toggleTeacherDropdown = () => setActiveDropdown(prev => prev === "teacher" ? null : "teacher");
  const toggleRoomDropdown = () => setActiveDropdown(prev => prev === "room" ? null : "room");

  const [flashingEntryId, setFlashingEntryId] = useState<string | null>(null);

  // --- Excel Export Modal State --- //
  const [openExportModal, setOpenExportModal] = useState(false);
  const [exportTab, setExportTab] = useState<
    "floor" | "program" | "year" | "section" | "teacher"
  >("section");
  const [isExporting, setIsExporting] = useState(false);

  // Floor checkboxes
  const [selectedFloors, setSelectedFloors] = useState<number[]>([]);

  // Program selection
  const [selectedPrograms, setSelectedPrograms] = useState<string[]>([]);

  // Year checkboxes
  const [selectedYears, setSelectedYears] = useState<string[]>([]);

  // Section checkboxes
  const [selectedExportSections, setSelectedExportSections] = useState<
    string[]
  >([]);
  const [sectionSearchQuery, setSectionSearchQuery] = useState("");

  // Teacher checkboxes
  const [selectedTeachers, setSelectedTeachers] = useState<string[]>([]);

  const sectionSearchTerm = sectionSearchQuery.trim().toLowerCase();
  const filteredSectionGroups = useMemo(
    () =>
      getSectionsByProgram(changedSchedules)
        .map((group) => {
          if (
            !sectionSearchTerm ||
            group.program.toLowerCase().includes(sectionSearchTerm)
          ) {
            return group;
          }

          return {
            ...group,
            years: group.years
              .map((yearGroup) => {
                if (yearGroup.year.toLowerCase().includes(sectionSearchTerm)) {
                  return yearGroup;
                }
                return {
                  ...yearGroup,
                  sections: yearGroup.sections.filter((section) =>
                    section.toLowerCase().includes(sectionSearchTerm),
                  ),
                };
              })
              .filter((yearGroup) => yearGroup.sections.length > 0),
          };
        })
        .filter((group) => group.years.length > 0),
    [changedSchedules, sectionSearchTerm],
  );

  const DAYS_CONFIG = [
    { id: 0, name: "Whole Week" },
    { id: 7, name: "Weekdays" },
    { id: 1, name: "Monday" },
    { id: 2, name: "Tuesday" },
    { id: 3, name: "Wednesday" },
    { id: 4, name: "Thursday" },
    { id: 5, name: "Friday" },
    { id: 6, name: "Saturday" },
  ];

  const daysOfWeek = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];
  const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
  const wholeWeek = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];

  // 12-hour format time slots grid (7:00 AM to 9:30 PM in 30-minute increments)
  const timeSlotsGrid = [
    "07:00 AM",
    "07:30 AM",
    "08:00 AM",
    "08:30 AM",
    "09:00 AM",
    "09:30 AM",
    "10:00 AM",
    "10:30 AM",
    "11:00 AM",
    "11:30 AM",
    "12:00 PM",
    "12:30 PM",
    "01:00 PM",
    "01:30 PM",
    "02:00 PM",
    "02:30 PM",
    "03:00 PM",
    "03:30 PM",
    "04:00 PM",
    "04:30 PM",
    "05:00 PM",
    "05:30 PM",
    "06:00 PM",
    "06:30 PM",
    "07:00 PM",
    "07:30 PM",
    "08:00 PM",
    "08:30 PM",
    "09:00 PM",
    "09:30 PM",
  ];

  const GRID_START_MINS = 7 * 60; // 7:00 AM in minutes
  const ROW_HEIGHT_PX = 44; // matches h-11 (44px)

  // --- Strict Type-Safe Room Type Fetcher --- //
  const roomTypeFetcher = (typeId: string | null | undefined): string => {
    if (!typeId) return "Standard Room";
    const cleanedId: string = typeId.trim().toLowerCase();

    if (roomTypesList && roomTypesList.length > 0) {
      const found = roomTypesList.find(
        (rt: RoomType) => rt.room_type_id?.trim().toLowerCase() === cleanedId,
      );
      if (found) return found.value;
    }

    return cleanedId;
  };

  // --- Break Period Count Fetcher --- //
  const getBreakPeriodCount = useCallback(async (search?: string | null) => {
    try {
      const response = await fetchBreakPeriodsCount(search);
      if (response?.success) {
        setBreakPeriodCount(response.count);
      } else {
        setBreakPeriodCount(0);
      }
    } catch (err) {
      console.error("Failed to fetch break period count:", err);
      setBreakPeriodCount(0);
    }
  }, []);

  const getBreakPeriods = useCallback(
    async (
      search?: string | null,
      sortby?: string,
      sortdir?: string,
      limit?: number,
      page?: number,
    ) => {
      const response = await fetchBreakPeriods(
        search,
        sortby,
        sortdir,
        -1,
        page,
      );

      if (response.success && response.data) {
        setBreakPeriods(response.data as BreakPeriodRecord[]);
      } else {
        setBreakPeriods([]);
      }

      await getBreakPeriodCount(search);
    },
    [getBreakPeriodCount],
  );

  useEffect(() => {
    void getBreakPeriods();

    async function loadMasterData() {
      try {
        const [roomRes, roomTypesRes, configRes, teachersRes] = await Promise.all([
          getRoomsForGeneration(),
          fetchRoomTypeList(null, "ASC", -1),
          fetchFacultyLoadConfig(),
          getTeachersWithAqAndFcce({ search: null }),
        ]);

        if (roomRes.success && roomRes.data) {
          setAllRooms(roomRes.data);
        }
        if (roomTypesRes.success && roomTypesRes.data) {
          setRoomTypesList(roomTypesRes.data);
        }
        if (configRes.success && configRes.data && configRes.data.length > 0) {
          setConfig(configRes.data[0]);
        }
        if (teachersRes.success && teachersRes.data) {
          setTimetableTeachers(teachersRes.data as TimetableTeacherOption[]);
          const empMap = new Map<string, string>();
          (teachersRes.data as Array<{ teacher_id: string; employment_type?: string }>).forEach((t) => {
            if (t.teacher_id && t.employment_type) {
              empMap.set(t.teacher_id, t.employment_type);
            }
          });
          setTeacherEmploymentMap(empMap);
        }
      } catch (err) {
        console.error("Error loading master data:", err);
      }
    }
    void loadMasterData();
  }, [getBreakPeriods]);

  useEffect(() => {
    document.title = "AceHub | Timetable";

    async function fetchScheduleData() {
      setIsLoading(true);
      const res = await fetchScheduleByName(scheduleName);

      if (res.success && res.data) {
        setScheduleExists(true);
        const scheduleData = Array.isArray(res.data) ? res.data[0] : res.data;
        if (scheduleData) {
          setScheduleID(scheduleData.schedule_id);
        } else {
          setScheduleExists(false);
          setIsLoading(false);
        }
      } else {
        setScheduleExists(false);
        setIsLoading(false);
      }
    }

    if (scheduleName) {
      void fetchScheduleData();
    }
  }, [scheduleName]);

  useEffect(() => {
    async function loadTimetableEntries() {
      if (!scheduleID) return;
      setIsLoading(true);
      try {
        const res = await fetchTimetableEntriesByScheduleId(scheduleID);
        if (res.success && res.data) {
          const loadedData = res.data as LocalTimetableEntry[];

          const uniqueSubjectIds = Array.from(
            new Set(
              loadedData
                .map((e) => e.subject_id)
                .filter((id): id is string => Boolean(id)),
            ),
          );

          const unitsMap = new Map<
            string,
            { lecture_units: number; lab_units: number; lab_type: string }
          >();
          if (uniqueSubjectIds.length > 0) {
            const unitsRes = await fetchSubjectsUnitsByIds(uniqueSubjectIds);
            if (unitsRes.success && unitsRes.data) {
              unitsRes.data.forEach((subjRecord: SubjectUnitsRecord) => {
                unitsMap.set(subjRecord.subject_id, {
                  lecture_units: subjRecord.lecture_units || 0,
                  lab_units: subjRecord.lab_units || 0,
                  lab_type: subjRecord.lab_type || "",
                });
              });
            }
          }
          setSubjectUnitsMap(unitsMap);

          const processedData = loadedData.map((entry) => {
            let computedDuration = 60;
            const isLab = entry.type?.toLowerCase() === "laboratory";

            if (entry.subject_id && unitsMap.has(entry.subject_id)) {
              const u = unitsMap.get(entry.subject_id)!;
              const targetUnits = isLab
                ? u.lab_units || 0
                : u.lecture_units || 0;

              if (targetUnits > 0) {
                computedDuration = targetUnits * 60;
              } else {
                const totalUnits = (u.lecture_units || 0) + (u.lab_units || 0);
                if (totalUnits > 0) computedDuration = totalUnits * 60;
              }
            } else if (
              entry.end_time &&
              entry.start_time &&
              entry.end_time > entry.start_time
            ) {
              computedDuration = entry.end_time - entry.start_time;
            }

            return {
              ...entry,
              type: isLab ? "Laboratory" : "Lecture",
              originalDuration: computedDuration,
            };
          });

          setOriginalEntries(processedData);
          setChangedSchedules(processedData);
          setError(null);

          const firstAssignedTeacherId = processedData.find(
            (entry) => entry.teacher_id,
          )?.teacher_id;
          setSelectedTimetableTeacher(firstAssignedTeacherId ?? "ALL");

          const sections = Array.from(
            new Set(processedData.map((e) => e.section).filter(Boolean)),
          );
          if (sections.length > 0) {
            setSelectedTimetableSection(sections[0]);
            setSelectedTimetableRoom("ALL");
          } else {
            setSelectedTimetableSection("ALL");
            const rooms = Array.from(
              new Set(processedData.map((e) => e.room_name).filter(Boolean)),
            );
            setSelectedTimetableRoom(rooms[0] || "ALL");
          }
        } else {
          setError(res.error || "Failed to load schedule timetable entries.");
        }
      } catch (err) {
        setError(
          "An unexpected error occurred while fetching schedule entries.",
        );
      } finally {
        setIsLoading(false);
      }
    }

    if (scheduleID) {
      void loadTimetableEntries();
    }
  }, [scheduleID]);

  const handleDiscardChanges = () => {
    setChangedSchedules(originalEntries);
    setDragSourceInfo(null);
    setDraggedEntryId(null);
  };

  const handleSaveChanges = async () => {
    if (!scheduleID || hasAnyConflicts) return;
    setIsSaving(true);
    try {
      const result = await saveScheduleEntries(scheduleID, changedSchedules);
      if (result.success) {
        setChangedSchedules(changedSchedules);
        setOriginalEntries(changedSchedules);
      } else {
        setConflictModalData({
          show: true,
          title: "Save Failed",
          message: result.error || "Failed to save schedule changes. Please try again.",
        });
      }
    } catch (err) {
      setConflictModalData({
        show: true,
        title: "Save Failed",
        message: "An unexpected error occurred while saving. Please try again.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const formatMinutesToTimeStr = (totalMinutes: number): string => {
    const hours24 = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    const period = hours24 >= 12 ? "PM" : "AM";
    const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
    return `${String(hours12).padStart(2, "0")}:${String(mins).padStart(2, "0")} ${period}`;
  };

  const timeStrToMinutes = (timeStr: string): number => {
    if (!timeStr) return 0;
    const parts = timeStr.split(":");
    let hours = parseInt(parts[0] || "0", 10);
    const minPart = parts[1] || "00 AM";
    const mins = parseInt(minPart.substring(0, 2), 10);
    const isPM = minPart.toUpperCase().includes("PM");
    const isAM = minPart.toUpperCase().includes("AM");

    if (isPM && hours < 12) hours += 12;
    if (isAM && hours === 12) hours = 0;

    return hours * 60 + mins;
  };

  const formatTime = (minutes: number) => {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    const period = hours >= 12 ? "PM" : "AM";
    const formattedHours = hours % 12 === 0 ? 12 : hours % 12;
    const formattedMins = mins < 10 ? `0${mins}` : mins;
    return `${formattedHours}:${formattedMins} ${period}`;
  };

  const getExpandedBreaks = () => {
    const expanded: Array<{
      day: string;
      start_time: number;
      end_time: number;
      break_description: string;
    }> = [];

    breakPeriods.forEach((bp) => {
      let targetDays: string[] = [];
      const dayVal = bp.day_of_week;

      if (dayVal === 0 || dayVal === "0" || dayVal === "Whole Week") {
        targetDays = wholeWeek;
      } else if (dayVal === 7 || dayVal === "7" || dayVal === "Weekdays") {
        targetDays = weekdays;
      } else {
        const found = DAYS_CONFIG.find(
          (d) =>
            d.id.toString() === String(dayVal) ||
            d.name.toLowerCase() === String(dayVal).toLowerCase(),
        );
        if (found) {
          targetDays = [found.name];
        } else if (typeof dayVal === "string") {
          targetDays = [dayVal];
        }
      }

      const startMins = timeStrToMinutes(bp.start_time);
      const endMins = timeStrToMinutes(bp.end_time);

      targetDays.forEach((d) => {
        expanded.push({
          day: d,
          start_time: startMins,
          end_time: endMins,
          break_description: bp.break_description || "Break Period",
        });
      });
    });

    return expanded.sort((a, b) => {
      if (a.day !== b.day) return a.day.localeCompare(b.day);
      if (a.start_time !== b.start_time) return a.start_time - b.start_time;
      return b.end_time - a.end_time;
    });
  };

  const expandedBreaks = getExpandedBreaks();

  const matchesTimetableFilters = (entry: LocalTimetableEntry) => {
    const matchesPrimaryFilter =
      timetableFilterMode === "section"
        ? selectedTimetableSection === "ALL" ||
          entry.section === selectedTimetableSection
        : selectedTimetableTeacher === "ALL" ||
          entry.teacher_id === selectedTimetableTeacher;
    const matchesRoom =
      selectedTimetableRoom === "ALL" ||
      entry.room_name === selectedTimetableRoom;
    return matchesPrimaryFilter && matchesRoom;
  };

  const filteredTimetableEntries = changedSchedules.filter((entry) => {
    if (!entry.day || entry.start_time === undefined || entry.start_time <= 0) {
      return false;
    }
    return matchesTimetableFilters(entry);
  });

  // --- Sort helper: numbers 1-9 first, then letters A-Z --- //
  const sortAlphanumeric = (a: string, b: string) => {
    const numA = parseInt(a, 10);
    const numB = parseInt(b, 10);
    if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
    if (!isNaN(numA)) return -1;
    if (!isNaN(numB)) return 1;
    return a.localeCompare(b);
  };

  const availableTimetableSections: { section: string; courseCode: string }[] = Array.from(
    new Map(
      originalEntries
        .filter((e) => e.section)
        .map((e) => [e.section as string, e.course_code as string])
    ).entries()
  )
    .map(([section, courseCode]) => ({ section, courseCode: courseCode ?? "" }))
    .sort((a, b) => {
      const courseDiff = a.courseCode.localeCompare(b.courseCode);
      if (courseDiff !== 0) return courseDiff;
      return sortAlphanumeric(a.section, b.section);
    });

  const timetableSectionsByProgram = availableTimetableSections.reduce<
    Record<string, typeof availableTimetableSections>
  >((groups, section) => {
    const programCode = section.section.match(/^([A-Za-z]+)/)?.[1].toUpperCase() ?? section.section;
    (groups[programCode] ??= []).push(section);
    return groups;
  }, {});

  type SidebarAccordionGroup = {
    key: string;
    title: string;
    detail: string;
    sections: { section: string; entries: LocalTimetableEntry[] }[];
  };

  const sectionSidebarGroups: SidebarAccordionGroup[] = Object.entries(
    timetableSectionsByProgram,
  )
    .sort(([programA], [programB]) => programA.localeCompare(programB))
    .map(([programCode, programSections]) => ({
      key: programCode,
      title: programCode,
      detail: `${programSections.length} section${programSections.length === 1 ? "" : "s"}`,
      sections: programSections.map(({ section }) => ({
        section,
        entries: changedSchedules.filter((entry) => entry.section === section),
      })),
    }));

  const assignedEntriesByTeacher = new Map<
    string,
    {
      fallbackEntry: LocalTimetableEntry;
      sections: Map<string, LocalTimetableEntry[]>;
    }
  >();
  changedSchedules.forEach((entry) => {
    if (!entry.teacher_id || !entry.section) return;

    let teacherGroup = assignedEntriesByTeacher.get(entry.teacher_id);
    if (!teacherGroup) {
      teacherGroup = { fallbackEntry: entry, sections: new Map() };
      assignedEntriesByTeacher.set(entry.teacher_id, teacherGroup);
    }

    const sectionEntries = teacherGroup.sections.get(entry.section) ?? [];
    sectionEntries.push(entry);
    teacherGroup.sections.set(entry.section, sectionEntries);
  });

  const timetableTeachersById = new Map(
    timetableTeachers.map((teacher) => [teacher.teacher_id, teacher]),
  );
  const teacherSidebarGroups: SidebarAccordionGroup[] = Array.from(
    assignedEntriesByTeacher.entries(),
  )
    .map(([teacherId, teacherGroup]) => {
      const teacher = timetableTeachersById.get(teacherId);
      const sections = Array.from(teacherGroup.sections.entries())
        .sort(([sectionA], [sectionB]) => sectionA.localeCompare(sectionB))
        .map(([section, entries]) => ({ section, entries }));

      return {
        key: teacherId,
        title:
          teacher?.full_name ||
          teacherGroup.fallbackEntry.teacher_name ||
          teacherGroup.fallbackEntry.teacher_code ||
          "Unknown teacher",
        detail: [
          teacher?.teacher_code || teacherGroup.fallbackEntry.teacher_code,
          `${sections.length} section${sections.length === 1 ? "" : "s"}`,
        ]
          .filter(Boolean)
          .join(" • "),
        sections,
      };
    })
    .sort((teacherA, teacherB) => teacherA.title.localeCompare(teacherB.title));

  const sidebarAccordionGroups =
    sidebarViewMode === "section" ? sectionSidebarGroups : teacherSidebarGroups;

  const unassignedBlocksCount = changedSchedules.filter(
    (e) => !e.day || e.start_time === undefined || e.start_time <= 0,
  ).length;

  const unassignedTeacherBlocksCount = changedSchedules.filter(
    (e) => !e.teacher_id,
  ).length;

  const handleUnassignEntry = (scheduleEntryId: string) => {
    setChangedSchedules(
      (prev) =>
        prev.map((e) => {
          if (e.schedule_entry_id === scheduleEntryId) {
            return {
              ...e,
              day: "",
              room_name: "",
              start_time: 0,
              end_time: 0,
            };
          }
          return e;
        }) as LocalTimetableEntry[],
    );
  };

  const executeDropPlacement = (
    targetDay: string,
    targetStartMins: number,
    duration: number,
    droppedData: DragPayload,
    activeRoom: string | null | undefined,
  ) => {
    const targetEntryId = droppedData.scheduleEntryId;

    setChangedSchedules(
      (prev) =>
        prev.map((e) => {
          if (e.schedule_entry_id === targetEntryId) {
            const newRoomName =
              selectedTimetableRoom !== "ALL"
                ? selectedTimetableRoom
                : activeRoom || e.room_name;
            // Look up the room_id from allRooms based on the new room name
            const matchedRoom = allRooms.find(
              (r) => r.room_name?.toLowerCase() === newRoomName?.toLowerCase(),
            );
            return {
              ...e,
              day: targetDay,
              start_time: targetStartMins,
              end_time: targetStartMins + duration,
              originalDuration: duration,
              room_name: newRoomName,
              room_id: matchedRoom?.room_id || e.room_id,
            };
          }
          return e;
        }) as LocalTimetableEntry[],
    );
  };

  const handleDropToSlot = (
    targetDay: string,
    targetTimeSlot: string,
    droppedData: DragPayload,
    overrides: DropOverrides = {},
  ) => {
    hasDroppedRef.current = true;
    setDragOverCell(null);
    setDraggedEntryId(null);
    setDragSourceInfo(null);
    const targetStartMins = timeStrToMinutes(targetTimeSlot);

    const targetEntryId = droppedData.scheduleEntryId;
    let duration = droppedData.duration || draggedDurationRef.current || 60;

    const activeRoom =
      selectedTimetableRoom !== "ALL"
        ? selectedTimetableRoom
        : droppedData.roomName;

    if (targetEntryId) {
      const match = changedSchedules.find(
        (e) => e.schedule_entry_id === targetEntryId,
      );
      if (match && match.originalDuration) {
        duration = match.originalDuration;
      }
    }

    const targetEndMins = targetStartMins + duration;
    const MAX_DAY_LIMIT = 22 * 60;

    if (targetEndMins > MAX_DAY_LIMIT) {
      setConflictModalData({
        show: true,
        title: `Scheduling Conflict`,
        message: `Class cannot end past 10:00 PM (Attempted end time: ${formatTime(targetEndMins)}).`,
      });
      return;
    }

    // --- Teacher 4-Hour Straight Teaching & Absolute Load Check on Drop ---
    const assignedTeacherId = droppedData.teacherId;
    if (assignedTeacherId) {
      // --- Teacher Double-Booking Check on Drop ---
      const teacherOverlap = changedSchedules.find((e) => {
        if (!e.day || e.start_time <= 0) return false;
        if (e.teacher_id !== assignedTeacherId) return false;
        if (e.day.toLowerCase() !== targetDay.toLowerCase()) return false;
        if (
          droppedData.scheduleEntryId &&
          e.schedule_entry_id === droppedData.scheduleEntryId
        )
          return false;

        return targetStartMins < e.end_time && targetEndMins > e.start_time;
      });

      if (teacherOverlap) {
        setConflictModalData({
          show: true,
          title: `Teacher Conflict`,
          message: `Instructor is already booked during this time slot for Section [${teacherOverlap.section}] (${teacherOverlap.course_code}) from ${formatTime(teacherOverlap.start_time)} to ${formatTime(teacherOverlap.end_time)}.`,
        });
        return;
      }

      const draggedEntry = changedSchedules.find(
        (e) => e.schedule_entry_id === targetEntryId,
      );
      const teacherEntries = changedSchedules.filter(
        (e) =>
          e.teacher_id === assignedTeacherId &&
          e.day &&
          e.start_time > 0 &&
          e.schedule_entry_id !== targetEntryId,
      );

      const simulatedTeacherEntries = [
        ...teacherEntries,
        {
          ...droppedData,
          schedule_entry_id: targetEntryId || "temp",
          teacher_id: assignedTeacherId,
          day: targetDay,
          start_time: targetStartMins,
          end_time: targetEndMins,
          lecture_units: Number(
            draggedEntry?.lecture_units ?? droppedData.lectureUnits ?? 0,
          ),
          lab_units: Number(draggedEntry?.lab_units ?? droppedData.labUnits ?? 0),
        } as unknown as LocalTimetableEntry,
      ];

      const employmentType = teacherEmploymentMap.get(assignedTeacherId);
      const normalized = (employmentType || "full_time").toLowerCase();
      const facultyLoad = config?.faculty_load ?? {
        full_time: 21,
        part_time: 12,
        part_time_full_load: 18,
      };
      let facultyLoadLimit: number;
      if (
        normalized.includes("part-time full load") ||
        normalized.includes("part_time_full_load")
      ) {
        facultyLoadLimit = Number(facultyLoad.part_time_full_load ?? 18);
      } else if (normalized.includes("part")) {
        facultyLoadLimit = Number(facultyLoad.part_time ?? 12);
      } else {
        facultyLoadLimit = Number(facultyLoad.full_time ?? 21);
      }
      const overloadMax = Number(config?.overload_max ?? 3);
      const absoluteMaxLoad = facultyLoadLimit + overloadMax;

      const totalTeacherLoad = simulatedTeacherEntries.reduce((sum, item) => {
        return (
          sum + Number(item.lecture_units || 0) + Number(item.lab_units || 0)
        );
      }, 0);

      if (totalTeacherLoad > absoluteMaxLoad && droppedData.type === "new") {
        setConflictModalData({
          show: true,
          title: `Hard Limit Violation`,
          message: `Moving this block exceeds the teacher's absolute maximum load limit (${totalTeacherLoad}/${absoluteMaxLoad} units) for ${employmentType || "full-time"} employment type. The block has been unassigned.`,
        });
        if (targetEntryId) handleUnassignEntry(targetEntryId);
        return;
      }

      const dayBlocks = simulatedTeacherEntries
        .filter(
          (e) =>
            e.day?.toLowerCase() === targetDay.toLowerCase() &&
            e.start_time > 0,
        )
        .sort((a, b) => a.start_time - b.start_time);

      let consecutiveMinutes =
        dayBlocks.length > 0
          ? dayBlocks[0].end_time - dayBlocks[0].start_time
          : 0;
      let hasConsecutiveViolation = false;

      for (let i = 1; i < dayBlocks.length; i++) {
        const prev = dayBlocks[i - 1];
        const curr = dayBlocks[i];
        const gap = curr.start_time - prev.end_time;

        if (gap < 30) {
          consecutiveMinutes += curr.end_time - curr.start_time;
        } else {
          consecutiveMinutes = curr.end_time - curr.start_time;
        }

        if (consecutiveMinutes > 240 && dayBlocks.length > 1) {
          hasConsecutiveViolation = true;
          break;
        }
      }

      if (hasConsecutiveViolation && !overrides.allowConsecutiveTeaching) {
        setConfirmModalData({
          show: true,
          title: "Continuous Teaching Limit Exceeded!",
          message: (
              <>
                This creates a 4+ hour consecutive teaching on {targetDay} without a break.
                <br />
                Proceed anyway?
              </>
          ),
          onConfirm: () => {
            setConfirmModalData({
              show: false,
              title: "",
              message: "",
              onConfirm: () => {},
            });
            handleDropToSlot(targetDay, targetTimeSlot, droppedData, {
              ...overrides,
              allowConsecutiveTeaching: true,
            });
          },
        });
        return;
      }
    }

    if (activeRoom && activeRoom !== "ALL" && droppedData.subjectId) {
      const targetRoomObj = allRooms.find(
        (r) => r.room_name?.toLowerCase() === activeRoom.toLowerCase(),
      );
      const subjectMeta = subjectUnitsMap.get(droppedData.subjectId);
      const isLabBlock = droppedData.entryType?.toLowerCase() === "laboratory";

      if (targetRoomObj && subjectMeta) {
        const roomTypeUuid = targetRoomObj.room_type
          ? String(targetRoomObj.room_type).trim()
          : "";
        const requiredLabTypeUuid = subjectMeta.lab_type
          ? String(subjectMeta.lab_type).trim()
          : "";

        const roomTypeName = roomTypeFetcher(roomTypeUuid);
        const requiredLabTypeName = roomTypeFetcher(requiredLabTypeUuid);

        if (isLabBlock) {
          const isMatch =
            roomTypeUuid === requiredLabTypeUuid ||
            roomTypeName.toLowerCase() === requiredLabTypeName.toLowerCase();

          if (
            requiredLabTypeUuid &&
            roomTypeUuid &&
            !isMatch &&
            !overrides.allowRoomTypeMismatch
          ) {
            setConfirmModalData({
              show: true,
              title: "Laboratory Room Type Mismatch",
              message: (
                <>
                  This laboratory block requires a {requiredLabTypeName} room,
                  but {activeRoom} is classified as {roomTypeName}.
                  <br />
                  Do you want to override this restriction and continue?
                </>
              ),
              onConfirm: () => {
                setConfirmModalData({
                  show: false,
                  title: "",
                  message: "",
                  onConfirm: () => {},
                });
                handleDropToSlot(targetDay, targetTimeSlot, droppedData, {
                  ...overrides,
                  allowRoomTypeMismatch: true,
                });
              },
            });
            return;
          }
        } else {
          const isLabRoom =
            roomTypeName.toLowerCase().includes("lab") ||
            roomTypeName.toLowerCase().includes("kitchen") ||
            roomTypeName.toLowerCase().includes("bar") ||
            roomTypeName.toLowerCase().includes("gym") ||
            roomTypeName.toLowerCase().includes("avr");

          if (
            isLabRoom &&
            !roomTypeName.toLowerCase().includes("lecture") &&
            !overrides.allowLectureInLabRoom
          ) {
            setConfirmModalData({
              show: true,
              title: "Assign Lecture to Laboratory Room",
              message: (
                <>
                  Assigning a Lecture class to {activeRoom} ({roomTypeName}, a laboratory).
                  <br />
                  Do you want to continue?
                </>
              ),
              onConfirm: () => {
                setConfirmModalData({
                  show: false,
                  title: "",
                  message: "",
                  onConfirm: () => {},
                });
                handleDropToSlot(targetDay, targetTimeSlot, droppedData, {
                  ...overrides,
                  allowLectureInLabRoom: true,
                });
              },
            });
            return;
          }
        }
      }
    }

    // --- Room Overlap Check: Prevent dropping on top of another block in the same room ---
    const roomOverlap = changedSchedules.find((e) => {
      if (!e.day || e.start_time <= 0) return false;
      if (e.day.toLowerCase() !== targetDay.toLowerCase()) return false;
      // Skip the block being dragged itself
      if (droppedData.scheduleEntryId && e.schedule_entry_id === droppedData.scheduleEntryId) {
        return false;
      }
      // Only conflict if the same room is already occupied
      if (!e.room_name || !activeRoom || e.room_name.toLowerCase() !== activeRoom.toLowerCase()) return false;
      return targetStartMins < e.end_time && targetEndMins > e.start_time;
    });

    if (roomOverlap) {
      setConflictModalData({
        show: true,
        title: `Schedule Conflict`,
        message: `Another class [${roomOverlap.course_code}] (${roomOverlap.section}) is already scheduled in ${roomOverlap.room_name} during this time slot from ${formatTime(roomOverlap.start_time)} to ${formatTime(roomOverlap.end_time)}.`,
      });
      return;
    }

    const breakConflict = expandedBreaks.find((bp) => {
      if (bp.day.toLowerCase() !== targetDay.toLowerCase()) return false;
      return targetStartMins < bp.end_time && targetEndMins > bp.start_time;
    });

    if (breakConflict && !overrides.allowBreakConflict) {
      setConfirmModalData({
        show: true,
        title: "Break Period Conflict Override",
        message: (
          <>
            Attempting to place class during break period [{breakConflict.break_description}] ({formatTime(breakConflict.start_time)} - {formatTime(breakConflict.end_time)}).
            <br />
            Do you wish to override and assign over this break?
          </>
        ),
        onConfirm: () => {
          setConfirmModalData({
            show: false,
            title: "",
            message: "",
            onConfirm: () => {},
          });
          handleDropToSlot(targetDay, targetTimeSlot, droppedData, {
            ...overrides,
            allowBreakConflict: true,
          });
        },
      });
      return;
    }

    executeDropPlacement(
      targetDay,
      targetStartMins,
      duration,
      droppedData,
      activeRoom,
    );
  };

  const handleOpenSplitModal = (subj: LocalTimetableEntry) => {
    setActiveMenuEntryId(null);
    const existingDuplicates = changedSchedules.filter(
      (e) =>
        e.section.toLowerCase() === subj.section.toLowerCase() &&
        (e.subject_id === subj.subject_id ||
          e.course_code === subj.course_code) &&
        e.type?.toLowerCase() === subj.type?.toLowerCase(),
    );

    const totalCombinedDuration = existingDuplicates.reduce(
      (sum, item) =>
        sum + (item.originalDuration || item.end_time - item.start_time || 60),
      0,
    );

    const baseDuration =
      totalCombinedDuration > 0
        ? totalCombinedDuration
        : subj.originalDuration || 180;
    const initialSplit =
      baseDuration >= 120 ? [60, baseDuration - 60] : [baseDuration];

    setSplitModalData({
      show: true,
      entry: subj,
      splitDurations: initialSplit,
      matchingDuplicates: existingDuplicates,
    });
  };

  const currentSplitSum = splitModalData.splitDurations.reduce(
    (a, b) => a + b,
    0,
  );

  const computedTargetDuration =
    splitModalData.matchingDuplicates.length > 0
      ? splitModalData.matchingDuplicates.reduce(
        (sum, item) =>
          sum + (item.originalDuration || (item.end_time - item.start_time) || 60),
        0,
      )
      : splitModalData.entry?.originalDuration || 60;

  const isSplitValid =
    currentSplitSum === computedTargetDuration &&
    !splitModalData.splitDurations.some((d) => d < 60);

  const handleSaveSplits = () => {
    const targetEntry = splitModalData.entry;
    if (!targetEntry || !isSplitValid) return;

    setChangedSchedules((prev) => {
      let workingList = [...prev];

      const duplicateIds = splitModalData.matchingDuplicates.map(
        (d) => d.schedule_entry_id,
      );
      workingList = workingList.filter(
        (e) => !duplicateIds.includes(e.schedule_entry_id),
      );

      workingList = workingList.filter(
        (e) => e.schedule_entry_id !== targetEntry.schedule_entry_id,
      );

      const newEntries: LocalTimetableEntry[] =
        splitModalData.splitDurations.map((dur, idx) => ({
          ...targetEntry,
          schedule_entry_id: `${targetEntry.schedule_entry_id}_split_${idx}_${Date.now()}`,
          originalDuration: dur,
          day: "",
          start_time: 0,
          end_time: 0,
        }));

      workingList.push(...newEntries);
      return workingList;
    });

    setSplitModalData({
      show: false,
      entry: null,
      splitDurations: [60, 60],
      matchingDuplicates: [],
    });
  };

  const hasAnyConflicts = React.useMemo(() => {
    for (let i = 0; i < changedSchedules.length; i++) {
      const entryA = changedSchedules[i];
      if (!entryA.day || !entryA.start_time || entryA.start_time <= 0) continue;

      for (let j = 0; j < changedSchedules.length; j++) {
        if (i === j) continue;
        const entryB = changedSchedules[j];
        if (!entryB.day || !entryB.start_time || entryB.start_time <= 0)
          continue;
        if (entryB.day.toLowerCase() !== entryA.day.toLowerCase()) continue;

        const isOverlapping =
          entryA.start_time < entryB.end_time &&
          entryA.end_time > entryB.start_time;

        if (!isOverlapping) continue;

        if (entryA.section.toLowerCase() === entryB.section.toLowerCase()) {
          return true;
        }
        if (
          entryA.room_name &&
          entryB.room_name &&
          entryA.room_name.toLowerCase() === entryB.room_name.toLowerCase()
        ) {
          return true;
        }
        if (
          entryA.teacher_id &&
          entryB.teacher_id &&
          entryA.teacher_id === entryB.teacher_id
        ) {
          return true;
        }
      }
    }
    return false;
  }, [changedSchedules]);

  const hasEntryConflict = (entryA: LocalTimetableEntry) => {
    if (!entryA.day || !entryA.start_time || entryA.start_time <= 0)
      return false;

    for (const entryB of changedSchedules) {
      if (entryB.schedule_entry_id === entryA.schedule_entry_id) continue;
      if (!entryB.day || !entryB.start_time || entryB.start_time <= 0)
        continue;
      if (entryB.day.toLowerCase() !== entryA.day.toLowerCase()) continue;

      const isOverlapping =
        entryA.start_time < entryB.end_time &&
        entryA.end_time > entryB.start_time;

      if (!isOverlapping) continue;

      if (entryA.section.toLowerCase() === entryB.section.toLowerCase()) {
        return true;
      }
      if (
        entryA.room_name &&
        entryB.room_name &&
        entryA.room_name.toLowerCase() === entryB.room_name.toLowerCase()
      ) {
        return true;
      }
      if (
        entryA.teacher_id &&
        entryB.teacher_id &&
        entryA.teacher_id === entryB.teacher_id
      ) {
        return true;
      }
    }
    return false;
  };

  const checkFatigueRisk = (entry: LocalTimetableEntry) => {
    if (!entry.teacher_id || !entry.day || !entry.start_time || entry.start_time <= 0)
      return false;
    const teacherAllEntries = changedSchedules.filter(
      (e) => e.teacher_id === entry.teacher_id && e.day && e.start_time > 0,
    );
    const dayBlocks = teacherAllEntries
      .filter((e) => e.day?.toLowerCase() === entry.day?.toLowerCase())
      .sort((a, b) => a.start_time - b.start_time);

    if (dayBlocks.length <= 1) return false;

    let consecutiveMinutes = dayBlocks[0].end_time - dayBlocks[0].start_time;
    for (let i = 1; i < dayBlocks.length; i++) {
      const prev = dayBlocks[i - 1];
      const curr = dayBlocks[i];
      const gap = curr.start_time - prev.end_time;

      if (gap < 30) {
        consecutiveMinutes += curr.end_time - curr.start_time;
      } else {
        consecutiveMinutes = curr.end_time - curr.start_time;
      }

      if (consecutiveMinutes > 240) return true;
    }
    return false;
  };

  if (error) {
    return (
      <div className="mx-auto mt-12 max-w-lg">
        <Card>
          <div className="py-6 text-center">
            <HiOutlineExclamationCircle className="mx-auto mb-4 h-14 w-14 text-red-400 dark:text-red-500" />
            <h3 className="mb-2 text-lg font-bold text-gray-900 dark:text-white">
              Unable to Load Timetable
            </h3>
            <p className="mb-6 text-sm text-gray-500 dark:text-gray-400">
              {error}
            </p>
            <Button
              color="gray"
              size="sm"
              onClick={() => router.push("/schedules")}
              className="mx-auto cursor-pointer"
            >
              <HiArrowLeft className="mr-2 h-4 w-4" /> Back to Schedules
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <>
      <style>{`
        @keyframes flash-border {
          0%, 100% { border-color: transparent; }
          25% { border-color: black; }
          50% { border-color: transparent; }
          75% { border-color: black; }
        }
        .dark .animate-flash-border {
          animation: flash-border-dark 1.5s ease-in-out;
        }
        @keyframes flash-border-dark {
          0%, 100% { border-color: transparent; }
          25% { border-color: white; }
          50% { border-color: transparent; }
          75% { border-color: white; }
        }
        .animate-flash-border {
          animation: flash-border 1.5s ease-in-out;
        }
      `}</style>
      <div className="scrollbar-track-transparent relative flex scrollbar-thumb-gray-400 overflow-y-auto">
      {/* --- Main Div --- */}
      <div className="scrollbar-track-transparent flex-1 scrollbar-thumb-gray-400 space-y-4 overflow-y-auto p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Button
              color="alternative"
              size="xs"
              onClick={() => router.push(`/schedules/${scheduleName}`)}
              className="mb-2 cursor-pointer"
            >
              <HiArrowLeft className="mr-1.5 h-3.5 w-3.5" /> Back to Schedules
            </Button>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
                Timetable: {scheduleName}
              </h1>
              {unassignedBlocksCount > 0 && (
                <Badge color="warning" size="sm" icon={HiExclamationCircle}>
                  {unassignedBlocksCount} Unassigned Rooms
                </Badge>
              )}
              {unassignedTeacherBlocksCount > 0 && (
                <Badge color="failure" size="sm" icon={HiExclamationTriangle}>
                  {unassignedTeacherBlocksCount} Entr
                  {unassignedTeacherBlocksCount > 1 ? "ies" : "y"} Missing Teachers
                </Badge>
              )}
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Comprehensive overview of class schedules, rooms, and sections.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              color={isEditMode ? "failure" : "purple"}
              size="sm"
              className="cursor-pointer"
              onClick={() => setIsEditMode(!isEditMode)}
              hidden={
                JSON.stringify(changedSchedules) !==
                JSON.stringify(originalEntries)
              }
            >
              <HiPencil className="mr-1.5 h-4 w-4" />
              {isEditMode ? "Close Editor" : "Edit Timetable"}
            </Button>
            <Button
              color="blue"
              size="sm"
              className="cursor-pointer bg-cyan-600 text-white hover:bg-cyan-700"
              hidden={isEditMode}
              onClick={() => {
                // Initialize selections with all options
                setSelectedFloors(getUniqueFloors(allRooms));
                setSelectedPrograms(getUniquePrograms(changedSchedules));
                setSelectedYears(getUniqueYears(changedSchedules));
                setSelectedExportSections(getUniqueSections(changedSchedules));
                setOpenExportModal(true);
              }}
            >
              <HiOutlineExternalLink className="mr-1.5 h-4 w-4" />
              Export Timetable
            </Button>
          </div>
        </div>

        {JSON.stringify(changedSchedules) !==
          JSON.stringify(originalEntries) && (
            <div className="flex flex-col items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 shadow-sm sm:flex-row dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <div className="flex flex-col">
              <span className="font-medium">
                You have unsaved changes in this session.
              </span>
                {hasAnyConflicts && (
                  <span className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                  ⚠️ Cannot save: Unresolved conflicts detected in the
                  timetable.
                </span>
                )}
              </div>
              <div className="flex space-x-2">
                <Button
                  color={hasAnyConflicts ? "gray" : "green"}
                  size="xs"
                  disabled={hasAnyConflicts || isSaving}
                  onClick={handleSaveChanges}
                  className={`flex items-center gap-1 ${hasAnyConflicts ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
                >
                  {isSaving ? (
                    <Spinner size="xs" />
                  ) : (
                    <HiCheck className="h-3.5 w-3.5" />
                  )}
                  {isSaving ? "Saving..." : "Save Changes"}
                </Button>
                <Button
                  color="alternative"
                  size="xs"
                  onClick={handleDiscardChanges}
                  className="flex cursor-pointer items-center gap-1 border-amber-300 bg-white hover:bg-amber-100 dark:border-amber-700 dark:bg-gray-800 dark:hover:bg-gray-700"
                >
                  <HiRefresh className="h-3.5 w-3.5" /> Discard Changes
                </Button>
              </div>
            </div>
          )}

        <div className="flex flex-col gap-4 rounded-xl border border-gray-200 bg-gray-50 p-4 lg:flex-row lg:items-center lg:justify-between dark:border-gray-700 dark:bg-gray-800">
          {/* --- Legend --- */}
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-gray-600 dark:text-gray-300 lg:flex-1">
            <div className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded border border-blue-300 bg-blue-100 dark:border-blue-700 dark:bg-blue-950"></span>
              <span>Lecture</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded border border-emerald-300 bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950"></span>
              <span>Laboratory</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded border border-violet-300 bg-violet-100 dark:border-violet-700 dark:bg-violet-950"></span>
              <span>Break Periods</span>
            </div>
            <Tooltip
              placement={"bottom"}
              style={`${isDarkMode ? "dark" : "light"}`}
              content={
                "Indicates teachers exceeding 4 hours of consecutive teaching without a 30-minute break."
              }
            >
              <div className="flex cursor-pointer items-center gap-1.5">
                <span className="inline-block h-3 w-3 rounded border border-amber-300 bg-amber-100 dark:border-amber-700 dark:bg-amber-950"></span>
                <span>Fatigue Risk</span>
              </div>
            </Tooltip>
            <div className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded border border-red-300 bg-red-100 dark:border-red-700 dark:bg-red-950"></span>
              <span>Schedule Conflict</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded border border-gray-300 bg-gray-100 opacity-75 dark:border-gray-600 dark:bg-gray-800"></span>
              <span>Other Section / Room</span>
            </div>
          </div>

          <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center lg:shrink-0">
            <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
              <div
                className="inline-flex rounded-lg border border-gray-300 p-0.5 dark:border-gray-600"
                role="group"
                aria-label="Filter timetable by"
              >
                {(["section", "teacher"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setTimetableFilterMode(mode);
                      setActiveDropdown(null);
                    }}
                    aria-pressed={timetableFilterMode === mode}
                    className={`rounded-md px-2.5 py-1.5 text-xs font-semibold capitalize transition-colors ${
                      timetableFilterMode === mode
                        ? "bg-cyan-600 text-white shadow-sm"
                        : "text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700"
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              {timetableFilterMode === "section" ? (
                <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                  <span className="text-xs font-bold text-gray-700 dark:text-gray-300">
                    Section:
                  </span>
                  <SectionAccordionDropdown
                    sections={availableTimetableSections}
                    selectedSection={selectedTimetableSection}
                    onSectionChange={(val) => {
                      if (val === "ALL" && selectedTimetableRoom === "ALL") {
                        return;
                      }
                      setSelectedTimetableSection(val);
                    }}
                    open={activeDropdown === "section"}
                    onToggleOpen={toggleSectionDropdown}
                    hideAll={selectedTimetableRoom === "ALL"}
                  />
                </div>
              ) : (
                <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                  <span className="text-xs font-bold text-gray-700 dark:text-gray-300">
                    Teacher:
                  </span>
                  <TeacherSearchDropdown
                    teachers={timetableTeachers}
                    selectedTeacher={selectedTimetableTeacher}
                    onTeacherChange={(value) => {
                      if (value === "ALL" && selectedTimetableRoom === "ALL") {
                        return;
                      }
                      setSelectedTimetableTeacher(value);
                    }}
                    open={activeDropdown === "teacher"}
                    onToggleOpen={toggleTeacherDropdown}
                    allowAll={selectedTimetableRoom !== "ALL"}
                  />
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
              <span className="text-xs font-bold text-gray-700 dark:text-gray-300">
                Room:
              </span>
              <RoomAccordionDropdown
                allRooms={allRooms}
                selectedRoom={selectedTimetableRoom}
                allRoomsLabel={currentRoom}
                selectedSection={
                  timetableFilterMode === "section"
                    ? selectedTimetableSection
                    : selectedTimetableTeacher
                }
                onRoomChange={setSelectedTimetableRoom}
                open={activeDropdown === "room"}
                onToggleOpen={toggleRoomDropdown}
                hideAll={
                  (timetableFilterMode === "section"
                    ? selectedTimetableSection
                    : selectedTimetableTeacher) === "ALL"
                }
              />
            </div>
          </div>
        </div>

        {/* --- Timetable Grid Container with Absolute Overlay Layer --- */}
        <div className="relative max-h-150 scrollbar-thumb-gray-400 scrollbar-track-transparent overflow-x-auto overflow-y-auto rounded-xl border border-gray-300 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-900">

          {/* --- Background Skeleton Table --- */}
          <div className="relative min-w-212.5">
          
          {/* --- ABSOLUTE OVERLAY ENGINE FOR NORMAL BLOCKS, GHOSTS, & CONFLICTS --- */}
          <div className="absolute inset-0 pointer-events-none">
          {(() => {
          const DAY_COLUMNS = [
            "monday",
            "tuesday",
            "wednesday",
            "thursday",
            "friday",
            "saturday",
          ];

          const entriesToRender = changedSchedules.filter((entry) => {
            if (!entry.day || entry.start_time === undefined || entry.start_time <= 0) {
              return false;
            }
            if (matchesTimetableFilters(entry)) return true;

            const draggedEntry = changedSchedules.find(
              (e) => e.schedule_entry_id === draggedEntryId,
            );
            const isSameSection =
              draggedEntry &&
              entry.section.toLowerCase() === draggedEntry.section.toLowerCase();
            const matchesActiveRoom =
              selectedTimetableRoom !== "ALL" &&
              entry.room_name?.toLowerCase() === selectedTimetableRoom.toLowerCase();
            const isSameTeacher =
              draggedEntry &&
              draggedEntry.teacher_id &&
              entry.teacher_id === draggedEntry.teacher_id;

            return isSameSection || matchesActiveRoom || isSameTeacher;
          });

          if (entriesToRender.length === 0) return null;

          return entriesToRender.map((entry) => {
            const dayLower = entry.day.toLowerCase();
            const dayIndex = DAY_COLUMNS.indexOf(dayLower);
            if (dayIndex === -1) return null;

            const durationMins =
              entry.end_time - entry.start_time || entry.originalDuration || 60;
            const topOffsetPx =
              ((entry.start_time - GRID_START_MINS) / 30) * ROW_HEIGHT_PX;
            const heightPx = Math.max(
              ROW_HEIGHT_PX,
              (durationMins / 30) * ROW_HEIGHT_PX,
            );

            const isConflict = hasEntryConflict(entry);
            const isFatigue = checkFatigueRisk(entry);
            const isLabType = entry.type?.toLowerCase() === "laboratory";
            const isBeingDragged = draggedEntryId === entry.schedule_entry_id;

            const matchesDirectFilter = matchesTimetableFilters(entry);
            const isGhost = !matchesDirectFilter;

            let blockStyle = "bg-blue-50/90 text-blue-950 border-blue-300 dark:bg-blue-950/80 dark:text-blue-200 dark:border-blue-700";
            let zIndexClass = "z-10";

            if (isConflict) {
              blockStyle = "bg-red-100 text-red-950 border-red-500 dark:bg-red-950/90 dark:text-red-100 dark:border-red-600 shadow-lg";
              zIndexClass = "z-20";
            } else if (isFatigue) {
              blockStyle = "bg-amber-100 text-amber-950 border-amber-400 dark:bg-amber-950/80 dark:text-amber-200 dark:border-amber-700";
            } else if (isLabType) {
              blockStyle = "bg-emerald-50/90 text-emerald-950 border-emerald-300 dark:bg-emerald-950/80 dark:text-emerald-200 dark:border-emerald-700";
            }

            if (isGhost) {
              blockStyle = "bg-gray-100 text-gray-500 border-gray-300 opacity-50 dark:bg-gray-800 dark:text-gray-400 dark:border-gray-700";
              zIndexClass = "z-5";
            }

            return (
              <div
                key={entry.schedule_entry_id}
                data-entry-id={entry.schedule_entry_id}
                draggable={isEditMode && !isGhost}
                onDragStart={(e) => {
                  if (isGhost) return;
                  hasDroppedRef.current = false;
                  setDraggedEntryId(entry.schedule_entry_id);
                  draggedDurationRef.current = durationMins;
                  setDragSourceInfo({
                    day: entry.day,
                    start_time: entry.start_time,
                    duration: durationMins,
                    course_code: entry.course_code,
                  });
                  if (entry.room_name) {
                    setSelectedTimetableRoom(entry.room_name);
                  }

                  // --- Original Position Marker Preview Image Setup ---
                  const dragPreview = document.createElement("div");
                  dragPreview.style.position = "absolute";
                  dragPreview.style.top = "-9999px";
                  dragPreview.style.left = "-9999px";
                  dragPreview.style.width = `${e.currentTarget.clientWidth}px`;
                  dragPreview.style.height = `${heightPx - 12}px`;
                  dragPreview.className = `flex flex-col gap-1 rounded p-2 shadow-lg font-sans bg-cyan-100 text-cyan-950 border border-cyan-300 dark:bg-cyan-950 dark:text-cyan-100 dark:border-cyan-700`;
                  dragPreview.innerHTML = `
                    <div>
                      <div class="flex items-center justify-between">
                        <div class="text-xs font-bold truncate">${generateSubjectAbv(entry.course_name)}</div>
                        <span class="rounded px-1.5 py-0.5 text-[9px] font-bold uppercase bg-cyan-200 text-cyan-900">${entry.type || "Lecture"}</span>
                      </div>
                      <div class="text-[10px] font-medium opacity-80 truncate">${entry.course_name}</div>
                    </div>
                    <div class="space-y-0.5 text-[10px] font-semibold opacity-90">
                      <div>Sec: ${entry.section}</div>
                      <div>Room: ${entry.room_name || "TBA"}</div>
                      <div class="font-mono">${formatTime(entry.start_time)} - ${formatTime(entry.end_time)}</div>
                    </div>
                  `;
                  document.body.appendChild(dragPreview);
                  if (e.dataTransfer.setDragImage) {
                    e.dataTransfer.setDragImage(dragPreview, 20, 20);
                  }
                  setTimeout(() => {
                    document.body.removeChild(dragPreview);
                  }, 0);

                  e.dataTransfer.setData(
                    "text/plain",
                    JSON.stringify({
                      type: "existing",
                      scheduleEntryId: entry.schedule_entry_id,
                      section: entry.section,
                      roomName: entry.room_name,
                      subjectId: entry.subject_id,
                      roomId: entry.room_id,
                      teacherId: entry.teacher_id,
                      entryType: entry.type,
                      duration: durationMins,
                      lectureUnits: entry.lecture_units,
                      labUnits: entry.lab_units,
                      originalDay: entry.day,
                      originalStartTime: entry.start_time,
                      originalEndTime: entry.end_time,
                    } as DragPayload),
                  );
                }}
                onDragEnd={() => {
                  setDraggedEntryId(null);
                  setDragSourceInfo(null);
                  setDragOverCell(null);
                }}
                className={`absolute flex flex-col overflow-hidden rounded border p-2 backdrop-blur-xs transition-all ${zIndexClass} ${
                  flashingEntryId === entry.schedule_entry_id
                    ? "animate-flash-border border-2"
                    : isBeingDragged
                      ? "border-dashed border-cyan-400 bg-cyan-50/50 opacity-30"
                      : ""
                } ${blockStyle} ${isEditMode && !isGhost ? "cursor-grab active:cursor-grabbing" : ""}`}
                style={{
                  top: `${topOffsetPx + 45}px`,
                  left: `calc(96px + (${dayIndex} * ((100% - 96px) / 6)))`,
                  width: `calc((100% - 96px) / 6 - 6px)`,
                  height: `${heightPx - 4}px`,
                  pointerEvents: isBeingDragged ? "none" : "auto",
                }}
              >
                {/* --- Original Position Marker Banner when Dragging --- */}
                {isBeingDragged && (
                  <div className="pointer-events-none absolute inset-0 z-35 flex items-center justify-center gap-1 bg-cyan-100/90 p-1 text-center text-[10px] font-semibold text-cyan-800 dark:bg-cyan-900/90 dark:text-cyan-200">
                    <HiLocationMarker className="h-3.5 w-3.5 animate-bounce" />
                    <span>Original Position (Drop here)</span>
                  </div>
                )}

                {isEditMode && !isGhost && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleUnassignEntry(entry.schedule_entry_id);
                    }}
                    title="Unassign / Return to Sidebar"
                    className="absolute top-1 right-1 z-30 rounded-full bg-gray-200/80 p-0.5 text-gray-700 hover:bg-red-200 hover:text-red-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-red-900"
                  >
                    <HiX className="h-3.5 w-3.5" />
                  </button>
                )}
                <div className="flex items-center justify-between pr-4">
                  <div className="truncate text-sm font-bold">
                    {generateSubjectAbv(entry.course_name)}
                  </div>
                </div>
                <div className="truncate text-[10px] font-medium opacity-90">
                  {entry.course_name} {isGhost ? "(Other Section/Room)" : ""}
                </div>
                <div className="mt-auto space-y-0.5 text-[10px] font-semibold opacity-90">
                  <div className={"text-xs"}>
                    Teacher: {entry.teacher_code || "Unassigned"}
                  </div>
                  <div className={"text-xs"}>Sec: {entry.section}</div>
                  <div className={"text-xs"}>
                    Room: {entry.room_name || "TBA"}
                  </div>
                  <div className="font-mono">
                    {formatTime(entry.start_time)} -{" "}
                    {formatTime(entry.end_time)}
                  </div>
                </div>
              </div>
            );
          });
        })()}
          </div>

          <table className="w-full border-collapse text-left text-xs pointer-events-auto" style={{ tableLayout: "fixed" }}>
          <thead>
          <tr className="bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300">
            <th className="sticky left-0 z-30 w-24 border-r border-b bg-gray-100 p-3 text-center font-bold dark:bg-gray-800">
              Time
            </th>
            {daysOfWeek.map((day) => (
              <th
                key={day}
                className="min-w-30 border-r border-b p-3 text-center font-bold"
              >
                <span className="sm:hidden">
                  {day.substring(0, 3).toUpperCase()}
                </span>
                <span className="hidden sm:inline">
                  {day.toUpperCase()}
                </span>
              </th>
            ))}
          </tr>
          </thead>
            <tbody>
            {timeSlotsGrid.map((timeSlot, tIdx) => {
              const slotTotalMins = timeStrToMinutes(timeSlot);

              return (
                <tr key={tIdx} className="h-11 border-b dark:border-gray-800">
                  <td className="sticky left-0 z-30 w-24 border-r bg-gray-50 p-2 text-center font-mono text-[11px] font-medium text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                    {timeSlot}
                  </td>
                  {daysOfWeek.map((day) => {
                    const matchedBreak = expandedBreaks.find((bp) => {
                      if (bp.day.toLowerCase() !== day.toLowerCase())
                        return false;
                      return (
                        slotTotalMins >= bp.start_time &&
                        slotTotalMins < bp.end_time
                      );
                    });

                    let isHighlighted = false;
                    if (
                      dragOverCell &&
                      dragOverCell.day.toLowerCase() === day.toLowerCase()
                    ) {
                      const hoverStartMins = timeStrToMinutes(
                        dragOverCell.timeSlot,
                      );
                      const hoverDuration = dragOverCell.duration || 60;
                      const hoverEndMins = hoverStartMins + hoverDuration;

                      if (
                        slotTotalMins >= hoverStartMins &&
                        slotTotalMins < hoverEndMins
                      ) {
                        isHighlighted = true;
                      }
                    }

                    return (
                      <td
                        key={day}
                        onDragOver={(e) => {
                          e.preventDefault();
                          const dragDuration =
                            draggedDurationRef.current || 60;

                          if (
                            !dragOverCell ||
                            dragOverCell.day !== day ||
                            dragOverCell.timeSlot !== timeSlot ||
                            dragOverCell.duration !== dragDuration
                          ) {
                            setDragOverCell({
                              day,
                              timeSlot,
                              duration: dragDuration,
                            });
                          }
                        }}
                        onDragLeave={() => {
                          if (
                            dragOverCell?.day === day &&
                            dragOverCell?.timeSlot === timeSlot
                          ) {
                            setDragOverCell(null);
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const rawData =
                            e.dataTransfer.getData("text/plain");
                          if (!rawData) return;
                          try {
                            const parsed = JSON.parse(rawData) as DragPayload;
                            handleDropToSlot(day, timeSlot, parsed);
                          } catch (err) {
                            console.error("Drop parse error", err);
                          }
                        }}
                        className={`relative border-r p-1 text-center transition-colors ${
                          isHighlighted
                            ? "z-5 border-dashed border-cyan-400 bg-cyan-100/70 dark:bg-cyan-950/65"
                            : matchedBreak
                              ? "border-violet-200 bg-violet-50/80 text-violet-950 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-200"
                              : "text-gray-300 hover:bg-cyan-50/50 dark:border-gray-800 dark:hover:bg-cyan-950/20"
                        }`}
                      >
                        {matchedBreak &&
                          slotTotalMins === matchedBreak.start_time && (
                            <div
                              className="absolute inset-1.5 z-5 flex flex-col items-center justify-center overflow-hidden rounded bg-violet-100/90 p-1 text-center shadow-xs dark:bg-violet-900/80"
                              style={{
                                height: `${((matchedBreak.end_time - matchedBreak.start_time) / 30) * ROW_HEIGHT_PX - 12}px`,
                              }}
                            >
                              <div className="flex w-full justify-center space-x-2 truncate text-sm font-bold text-violet-900 dark:text-violet-100">
                                <GiCoffeeCup />
                                <div>{matchedBreak.break_description}</div>
                              </div>
                              <div className="font-mono text-[9px] text-violet-700 dark:text-violet-300">
                                {formatTime(matchedBreak.start_time)} -{" "}
                                {formatTime(matchedBreak.end_time)}
                              </div>
                            </div>
                          )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            </tbody>
          </table>
          </div>
        </div>
      </div>

      {/* --- EDIT SIDE-PANEL DRAWER --- */}
      {isEditMode && (
        <aside className="scrollbar-track-transparent fixed inset-y-0 right-0 w-80 shrink-0 scrollbar-thumb-gray-400 overflow-y-auto border-l border-gray-200 bg-white p-4 shadow-2xl lg:static lg:h-auto lg:shadow-none dark:border-gray-700 dark:bg-gray-900">
          <div className="mb-4 flex items-center justify-between border-b border-gray-200 pb-3 dark:border-gray-700">
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">
              Sections & Subjects Palette
            </h3>
            <button
              onClick={() => setIsEditMode(false)}
              className="text-gray-400 hover:text-gray-600 md:hidden dark:hover:text-white"
            >
              <HiX className="h-5 w-5" />
            </button>
          </div>

          {selectedTimetableRoom == "ALL" ? (
            <div className="mb-3 w-full rounded-md border border-amber-300 bg-amber-100 p-2 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
              <div className="flex items-center gap-2">
                <HiExclamationTriangle className="h-4 w-4 shrink-0" />
                <span>Select a room to enable dragging</span>
              </div>
            </div>
          ) : (
            <p className="mb-3 text-[11px] text-gray-500 dark:text-gray-400">
              Drag items into timetable slots. Click the three dots on any card
              to open the action popup.
            </p>
          )}

          <div
            className="mb-3 inline-flex w-full rounded-lg border border-gray-300 p-0.5 dark:border-gray-600"
            role="group"
            aria-label="Show sidebar subjects by"
          >
            {(["section", "teacher"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setSidebarViewMode(mode)}
                aria-pressed={sidebarViewMode === mode}
                className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-semibold capitalize transition-colors ${
                  sidebarViewMode === mode
                    ? "bg-cyan-600 text-white shadow-sm"
                    : "text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <Accordion collapseAll className="space-y-2 border-none">
            {sidebarAccordionGroups.map((group) => {
              const groupNeedsRoomCount = group.sections.reduce(
                (count, { entries }) =>
                  count +
                  entries.filter(
                    (entry) =>
                      !entry.day ||
                      entry.start_time === undefined ||
                      entry.start_time <= 0,
                  ).length,
                0,
              );
              const groupConflictCount = group.sections.reduce(
                (count, { entries }) =>
                  count + entries.filter((entry) => hasEntryConflict(entry)).length,
                0,
              );
              const groupMissingTeacherCount = group.sections.reduce(
                (count, { entries }) =>
                  count + entries.filter((entry) => !entry.teacher_id).length,
                0,
              );

              return (
                <AccordionPanel key={group.key}>
                  <AccordionTitle className="rounded-lg bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-800 dark:bg-gray-800 dark:text-gray-200">
                    <div className="flex w-full flex-col items-start gap-0.5 pr-2">
                      <div className="flex w-full flex-wrap items-center justify-between gap-1.5">
                        <span className="font-mono text-cyan-700 dark:text-cyan-400">
                          {group.title}
                        </span>
                        <span className="text-[10px] text-gray-500 dark:text-gray-400">
                          {group.detail}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {groupNeedsRoomCount > 0 && (
                          <Badge color="warning" size="xs">
                            {groupNeedsRoomCount} Needs Room
                          </Badge>
                        )}
                        {groupConflictCount > 0 && (
                          <Badge color="failure" size="xs">
                            {groupConflictCount} Conflict{groupConflictCount > 1 ? "s" : ""}
                          </Badge>
                        )}
                        {groupMissingTeacherCount > 0 && (
                          <Badge color="failure" size="xs">
                            {groupMissingTeacherCount} Missing Teacher
                            {groupMissingTeacherCount > 1 ? "s" : ""}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </AccordionTitle>
                  <AccordionContent className="bg-white p-2 dark:bg-gray-900">
                    <Accordion collapseAll className="space-y-2 border-none">
                      {group.sections.map(({ section: secCode, entries: sectionEntries }) => {
                        const unassignedCount = sectionEntries.filter(
                          (e) =>
                            !e.day || e.start_time === undefined || e.start_time <= 0,
                        ).length;
                        const missingTeacherCount = sectionEntries.filter(
                          (entry) => !entry.teacher_id,
                        ).length;

                        const conflictEntries = sectionEntries.filter((e) => hasEntryConflict(e));
                        const conflictCount = conflictEntries.length;

                        const fatigueEntries = sectionEntries.filter((e) => checkFatigueRisk(e));
                        const fatigueCount = fatigueEntries.length;

                        return (
                          <AccordionPanel key={secCode}>
                            <AccordionTitle className="rounded-lg bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-800 dark:bg-gray-800 dark:text-gray-200">
                              <div className="flex w-full items-center justify-between pr-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono text-cyan-700 dark:text-cyan-400">
                                    {secCode}
                                  </span>
                                  {unassignedCount > 0 && (
                                    <Badge color="warning" size="xs">
                                      {unassignedCount} Needs Room
                                    </Badge>
                                  )}
                                  {conflictCount > 0 && (
                                    <Badge color="failure" size="xs">
                                      {conflictCount} Conflict{conflictCount > 1 ? "s" : ""}
                                    </Badge>
                                  )}
                                  {missingTeacherCount > 0 && (
                                    <Badge color="failure" size="xs">
                                      {missingTeacherCount} Missing Teacher
                                      {missingTeacherCount > 1 ? "s" : ""}
                                    </Badge>
                                  )}
                                  {fatigueCount > 0 && (
                                    <span className="inline-flex items-center rounded px-2 py-0.5 text-[10px] font-medium border border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
                                      {fatigueCount} Fatigue Risk{fatigueCount > 1 ? "s" : ""}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </AccordionTitle>
                            <AccordionContent className="bg-white p-2 dark:bg-gray-900">
                              <div className="space-y-1.5">
                                {sectionEntries.length > 0 ? (
                                  sectionEntries.map((subj, subIdx) => {
                                    const scheduleEntryId = subj.schedule_entry_id;
                                    const isPlaced = changedSchedules.some((e) => {
                                      return (
                                        e.schedule_entry_id === scheduleEntryId &&
                                        e.day !== null &&
                                        e.day !== "" &&
                                        e.start_time !== undefined &&
                                        e.start_time > 0
                                      );
                                    });

                                    const itemDuration = subj.originalDuration || 60;
                                    const isLabType =
                                      subj.type?.toLowerCase() === "laboratory";
                                    const isMenuOpen =
                                      activeMenuEntryId === scheduleEntryId;
                                    const hasConflict = hasEntryConflict(subj);
                                    const hasFatigue = checkFatigueRisk(subj);

                                    return (
                                      <div
                                        key={subIdx}
                                        draggable={
                                          selectedTimetableRoom !== "ALL" && !isPlaced
                                        }
                                        onDragStart={(e) => {
                                          if (selectedTimetableRoom === "ALL" || isPlaced) {
                                            e.preventDefault();
                                            return;
                                          }
                                          draggedDurationRef.current = itemDuration;
                                          setDraggedEntryId(scheduleEntryId);
                                          e.dataTransfer.setData(
                                            "text/plain",
                                            JSON.stringify({
                                              type: "existing",
                                              scheduleEntryId: scheduleEntryId,
                                              courseCode: subj.course_code,
                                              courseName: subj.course_name,
                                              section: secCode,
                                              roomName: subj.room_name,
                                              subjectId: subj.subject_id,
                                              roomId: subj.room_id,
                                              teacherId: subj.teacher_id,
                                              entryType: subj.type,
                                              duration: itemDuration,
                                              lectureUnits: subj.lecture_units,
                                              labUnits: subj.lab_units,
                                            } as DragPayload),
                                          );
                                        }}
                                        onDragEnd={() => {
                                          setDraggedEntryId(null);
                                          setDragSourceInfo(null);
                                          setDragOverCell(null);
                                        }}
                                        onClick={() => {
                                          setSelectedTimetableSection(secCode);
                                          if (subj.room_name) {
                                            setSelectedTimetableRoom(subj.room_name);
                                          }
                                          const blockElement = document.querySelector(`[data-entry-id="${scheduleEntryId}"]`);
                                          if (blockElement) {
                                            blockElement.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
                                          }
                                          // Trigger flash animation on grid block
                                          setFlashingEntryId(scheduleEntryId);
                                          setTimeout(() => setFlashingEntryId(null), 1500);
                                        }}
                                        className={`relative rounded border-2 p-2 text-xs ${
                                          hasConflict
                                              ? "cursor-pointer border-red-500 bg-red-50/50 hover:bg-red-100/50 dark:border-red-400 dark:bg-red-950/20 text-gray-800 dark:text-gray-200"
                                              : hasFatigue
                                                ? "cursor-pointer border-amber-500 bg-amber-50/50 hover:bg-amber-100/50 dark:border-amber-400 dark:bg-amber-950/20 text-gray-800 dark:text-gray-200"
                                                : selectedTimetableRoom === "ALL" || isPlaced
                                                  ? "cursor-pointer border-gray-200 bg-gray-100/60 text-gray-400 hover:bg-gray-200/60 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-500 dark:hover:bg-gray-700/60"
                                                  : `cursor-grab ${isLabType ? "border-emerald-200 bg-emerald-50/60 hover:bg-emerald-100/80 dark:border-emerald-800 dark:bg-emerald-950/20" : "border-blue-200 bg-blue-50/60 hover:bg-blue-100/80 dark:border-blue-800 dark:bg-blue-950/20"} text-gray-800 dark:text-gray-200`
                                        }`}
                                      >
                                        <div className="flex items-center justify-between">
                                          <div
                                            className={`font-bold`}
                                          >
                                            {generateSubjectAbv(subj.course_name)}
                                          </div>
                                          <div className="relative flex items-center gap-1">
                                            <span
                                              className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${isLabType ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200" : "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200"}`}
                                            >
                                              {subj.type || "Lecture"}
                                            </span>

                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setActiveMenuEntryId(
                                                  isMenuOpen ? null : scheduleEntryId,
                                                );
                                              }}
                                              className="rounded p-1 text-gray-700 hover:bg-gray-200 dark:text-white dark:hover:bg-gray-500"
                                            >
                                              <HiDotsVertical className="h-3.5 w-3.5" />
                                            </button>

                                            {isMenuOpen && (
                                              <>
                                                <div
                                                  className="fixed inset-0 z-30"
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    setActiveMenuEntryId(null);
                                                  }}
                                                ></div>
                                                <div className="absolute top-6 right-0 z-40 w-36 rounded-lg border border-gray-200 bg-white py-1 shadow-lg dark:border-gray-700 dark:bg-gray-800">
                                                  <button
                                                    type="button"
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      handleOpenSplitModal(subj);
                                                    }}
                                                    className="flex w-full items-center px-3 py-1.5 text-left text-[11px] font-medium text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700"
                                                  >
                                                    <HiScissors className="mr-2 h-3.5 w-3.5 text-cyan-600" />{" "}
                                                    Split Block
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      setActiveMenuEntryId(null);
                                                      // Fetch all entries for the clicked subject regardless of section
                                                      const subjectEntries = changedSchedules.filter(
                                                        (entry) =>
                                                          entry.subject_id === subj.subject_id ||
                                                          entry.course_code === subj.course_code,
                                                      );
                                                      setTeacherAssignModalData({
                                                        show: true,
                                                        entry: subj,
                                                        subjectEntries,
                                                      });
                                                    }}
                                                    className="flex w-full items-center px-3 py-1.5 text-left text-[11px] font-medium text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700"
                                                  >
                                                    <HiUserAdd className="mr-2 h-3.5 w-3.5 text-purple-600" />{" "}
                                                    Assign Teacher
                                                  </button>
                                                </div>
                                              </>
                                            )}
                                          </div>
                                        </div>
                                        <div
                                          className={`truncate text-[10px]`}
                                        >
                                          {subj.course_name}
                                        </div>
                                        <div
                                          className={`mt-0.5 text-[9px] font-medium text-gray-600 dark:text-gray-400`}
                                        >
                                          Teacher: {subj.teacher_code || "Unassigned"}
                                        </div>
                                        <div className="mt-1 flex items-center justify-between text-[9px]">
                                          <span
                                            className={`font-mono text-gray-500`}
                                          >
                                            {itemDuration / 60} hr
                                            {itemDuration > 60 ? "s" : ""}{" "}
                                            {subj.room_name ? `• ${subj.room_name}` : ""}
                                          </span>
                                          {isPlaced ? (
                                            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                              ✓ Placed
                                            </span>
                                          ) : (
                                            <span className="font-semibold text-amber-600 dark:text-amber-400">
                                              ⚠️ Unassigned
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })
                                ) : (
                                  <p className="py-2 text-center text-[10px] text-gray-400 italic">
                                    No subjects listed under this section.
                                  </p>
                                )}
                              </div>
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
        </aside>
      )}

      {/* --- TEACHER ASSIGNMENT MODAL COMPONENT --- */}
      <TeacherAssignmentModal
        show={teacherAssignModalData.show}
        onClose={() => setTeacherAssignModalData({ show: false, entry: null, subjectEntries: [] })}
        entry={teacherAssignModalData.entry}
        changedSchedules={changedSchedules}
        subjectEntries={teacherAssignModalData.subjectEntries}
        onAssignTeacher={(selectedTeacher, applyToAllSections) => {
          const currentEntry = teacherAssignModalData.entry;
          if (!currentEntry) return;

          setChangedSchedules((prev) =>
            prev.map((e) => {
              const matchesSubject =
                e.subject_id === currentEntry.subject_id ||
                e.course_code === currentEntry.course_code;

              const matchesSection =
                applyToAllSections || e.section === currentEntry.section;

              if (matchesSubject && matchesSection) {
                return {
                  ...e,
                  teacher_id: selectedTeacher.teacher_id,
                  teacher_code:
                    selectedTeacher.teacher_code || selectedTeacher.full_name,
                };
              }
              return e;
            }),
          );

          setTeacherAssignModalData({ show: false, entry: null, subjectEntries: [] });
        }}
      />

      {/* --- SUBJECT SPLIT / MERGE MODAL --- */}
      <Modal
        show={splitModalData.show}
        onClose={() =>
          setSplitModalData({
            show: false,
            entry: null,
            splitDurations: [60, 60],
            matchingDuplicates: [],
          })
        }
        size="md"
        popup
      >
        <ModalHeader />
        <ModalBody>
          <div className="space-y-4">
            <div className="text-center">
              <HiScissors className="mx-auto mb-2 h-10 w-10 text-cyan-600 dark:text-cyan-400" />
              <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                Split Subject Block
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {splitModalData.entry?.course_code}:{" "}
                {splitModalData.entry?.course_name} (Total Target:{" "}
                {(computedTargetDuration / 60).toFixed(1)} hrs)
              </p>
            </div>

            <div className="space-y-3 rounded-lg bg-gray-50 p-3 dark:bg-gray-800">
              <div className="flex items-center justify-between text-xs font-semibold text-gray-700 dark:text-gray-300">
                <span>
                  Split Part Allocations (30 min increments, min 1 hr):
                </span>
                <span
                  className={`font-mono ${currentSplitSum === computedTargetDuration ? "font-bold text-emerald-600 dark:text-emerald-400" : "font-bold text-amber-600 dark:text-amber-400"}`}
                >
                  Total: {(currentSplitSum / 60).toFixed(1)} /{" "}
                  {(computedTargetDuration / 60).toFixed(1)} hrs
                </span>
              </div>

              {splitModalData.splitDurations.map((durationMins, idx) => {
                const otherSum = splitModalData.splitDurations.reduce(
                  (acc, val, i) => (i === idx ? acc : acc + val),
                  0,
                );
                const maxAvailableForThis = computedTargetDuration - otherSum;

                return (
                  <div key={idx} className="flex items-center gap-2">
                    <span className="w-16 text-xs font-bold text-gray-600 dark:text-gray-400">
                      Part {idx + 1}:
                    </span>
                    <Select
                      className="flex-1 text-xs"
                      value={durationMins}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        const updated = [...splitModalData.splitDurations];
                        updated[idx] = val;
                        setSplitModalData({
                          ...splitModalData,
                          splitDurations: updated,
                        });
                      }}
                    >
                      {Array.from({
                        length: Math.floor(computedTargetDuration / 30),
                      }).map((_, i) => {
                        const mins = (i + 1) * 30;
                        if (mins < 60 || mins > maxAvailableForThis)
                          return null;
                        return (
                          <option key={mins} value={mins}>
                            {mins / 60} hr{mins > 60 ? "s" : ""} ({mins} mins)
                          </option>
                        );
                      })}
                    </Select>
                    {splitModalData.splitDurations.length > 1 && (
                      <Button
                        color="failure"
                        size="xs"
                        onClick={() => {
                          const updated = splitModalData.splitDurations.filter(
                            (_, i) => i !== idx,
                          );
                          setSplitModalData({
                            ...splitModalData,
                            splitDurations: updated,
                          });
                        }}
                      >
                        <HiX className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                );
              })}

              <div className="flex justify-between pt-2">
                {currentSplitSum < computedTargetDuration && (
                  <Button
                    color="gray"
                    size="xs"
                    onClick={() => {
                      const remainder =
                        computedTargetDuration - currentSplitSum;
                      const addAmount = remainder >= 60 ? 60 : remainder;
                      if (addAmount >= 60) {
                        setSplitModalData({
                          ...splitModalData,
                          splitDurations: [
                            ...splitModalData.splitDurations,
                            addAmount,
                          ],
                        });
                      }
                    }}
                  >
                    + Add Split Part
                  </Button>
                )}
              </div>
            </div>

            <div className="flex justify-center gap-4 pt-2">
              <Button
                color="cyan"
                size="sm"
                onClick={handleSaveSplits}
                disabled={!isSplitValid}
                className={`cursor-pointer bg-cyan-600 text-white hover:bg-cyan-700 ${!isSplitValid ? "cursor-not-allowed opacity-50" : ""}`}
              >
                Save & Update Splits
              </Button>
              <Button
                color="alternative"
                size="sm"
                onClick={() =>
                  setSplitModalData({
                    show: false,
                    entry: null,
                    splitDurations: [60, 60],
                    matchingDuplicates: [],
                  })
                }
                className="cursor-pointer"
              >
                Cancel
              </Button>
            </div>
          </div>
        </ModalBody>
      </Modal>

      {/* --- CONFLICT WARNING MODAL --- */}
      <Modal
        show={conflictModalData.show}
        onClose={() =>
          setConflictModalData({ show: false, title: "", message: "" })
        }
        size="md"
        popup
      >
        <ModalHeader />
        <ModalBody>
          <div className="text-center">
            <HiOutlineExclamationCircle className="mx-auto mb-4 h-14 w-14 text-amber-500 dark:text-amber-400" />
            <h3 className="mb-2 text-lg font-bold text-gray-900 dark:text-white">
              {conflictModalData.title}
            </h3>
            <p className="mb-6 text-sm text-gray-500 dark:text-gray-400">
              {conflictModalData.message}
            </p>
            <Button
              color="alternative"
              size="sm"
              onClick={() =>
                setConflictModalData({ show: false, title: "", message: "" })
              }
              className="mx-auto cursor-pointer"
            >
              Understand & Go Back
            </Button>
          </div>
        </ModalBody>
      </Modal>

      {/* --- CONFIRMATION MODAL FOR LECTURE IN LAB ROOM & BREAK OVERRIDES --- */}
      <Modal
        show={confirmModalData.show}
        onClose={() =>
          setConfirmModalData({
            show: false,
            title: "",
            message: "",
            onConfirm: () => {},
          })
        }
        size="md"
        popup
      >
        <ModalHeader />
        <ModalBody>
          <div className="text-center">
            <HiOutlineExclamationCircle className="mx-auto mb-4 h-14 w-14 text-amber-500 dark:text-amber-400" />
            <h3 className="mb-2 text-lg font-bold text-gray-900 dark:text-white">
              {confirmModalData.title}
            </h3>
            <p className="mb-6 text-sm text-gray-500 dark:text-gray-400">
              {confirmModalData.message}
            </p>
            <div className="flex justify-center gap-4">
              <Button
                color="purple"
                size="sm"
                onClick={confirmModalData.onConfirm}
                className="cursor-pointer"
              >
                Yes, Continue
              </Button>
              <Button
                color="alternative"
                size="sm"
                onClick={() => {
                  setConfirmModalData({
                    show: false,
                    title: "",
                    message: "",
                    onConfirm: () => {},
                  });
                }}
                className="cursor-pointer"
              >
                Cancel
              </Button>
            </div>
          </div>
        </ModalBody>
      </Modal>

      {/* Loading Spinner Overlay */}
      {isLoading && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-white/70 backdrop-blur-sm dark:bg-gray-900/70">
          <Spinner size="xl" />
          <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
            Fetching schedules
          </p>
        </div>
      )}

      {/* Page Does Not Exist Modal */}
      <Modal
        show={!scheduleExists && !isLoading}
        size="md"
        onClose={() => {}}
        popup
      >
        <ModalHeader />
        <ModalBody>
          <div className="text-center">
            <HiOutlineExclamationCircle className="mx-auto mb-4 h-14 w-14 text-red-400 dark:text-red-500" />
            <h3 className="mb-2 text-lg font-bold text-gray-900 dark:text-white">
              Schedule Not Found
            </h3>
            <p className="mb-5 text-sm text-gray-500 dark:text-gray-400">
              The schedule <span className="font-semibold">{scheduleName}</span>{" "}
              does not exist or may have been deleted.
            </p>
            <div className="flex justify-center">
              <button
                className="flex items-center rounded-lg border border-gray-300 bg-white px-4 py-2 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-white dark:hover:bg-gray-700"
                onClick={() => router.push("/schedules")}
              >
                <HiArrowLeft className="mr-1.5 h-4 w-4" /> Back to Schedules
              </button>
            </div>
          </div>
        </ModalBody>
      </Modal>

      {/* --- EXCEL EXPORT MODAL --- */}
      <Modal
        show={openExportModal}
        onClose={() => setOpenExportModal(false)}
        size="xl"
      >
        <ModalHeader>
          <div className="flex items-center gap-2">
            <FaFileExcel className="text-green-600 h-5 w-5" />
            <span>Export Timetable to Excel</span>
          </div>
        </ModalHeader>
        <ModalBody>
          <div className="flex flex-col gap-5">
            {/* Tab switcher */}
            <div className="grid grid-cols-4 gap-2">
              {(
                [
                  { key: "floor", label: "By Floor" },
                  { key: "program", label: "By Program" },
                  { key: "year", label: "By Year" },
                  { key: "section", label: "By Section" },
                  { key: "teacher", label: "By Teacher" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setExportTab(tab.key)}
                  className={`rounded-lg border p-3 text-center text-sm font-medium transition-all ${
                    exportTab === tab.key
                      ? "border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
                      : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* TAB: By Floor */}
            {exportTab === "floor" && (
              <div className="space-y-4">
                <div>
                  <h4 className="text-sm font-bold text-gray-900 dark:text-white">
                    Select Floors
                  </h4>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Each selected floor will be exported as a separate sheet
                    containing the rooms assigned to it.
                  </p>
                </div>
                <div className="max-h-60 overflow-y-auto rounded-lg border border-gray-200 p-3 dark:border-gray-700">
                  <div className="grid grid-cols-4 gap-2 select-none">
                    {getUniqueFloors(allRooms).map((floor) => (
                      <label
                        key={floor}
                        className="flex items-center gap-2 text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={selectedFloors.includes(floor)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedFloors((prev) => [
                                ...prev,
                                floor,
                              ]);
                            } else {
                              setSelectedFloors((prev) =>
                                prev.filter((f) => f !== floor),
                              );
                            }
                          }}
                          className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span className="text-gray-700 dark:text-gray-300">
                          Floor {floor}
                        </span>
                      </label>
                    ))}
                </div>
                </div>
              </div>
            )}

            {/* TAB: By Program/Strand */}
            {exportTab === "program" && (
              <div className="space-y-4">
                <div>
                  <h4 className="text-sm font-bold text-gray-900 dark:text-white">
                    Select Programs / Strands
                  </h4>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Each selected program will be exported as a separate sheet.
                  </p>
                </div>
                <div className="max-h-60 overflow-y-auto rounded-lg border border-gray-200 p-3 dark:border-gray-700">
                  <div className="grid grid-cols-4 gap-2 select-none">
                    {getUniquePrograms(changedSchedules).map((program) => (
                      <label
                        key={program}
                        className="flex items-center gap-2 text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={selectedPrograms.includes(program)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedPrograms((prev) => [
                                ...prev,
                                program,
                              ]);
                            } else {
                              setSelectedPrograms((prev) =>
                                prev.filter((p) => p !== program),
                              );
                            }
                          }}
                          className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span className="text-gray-700 dark:text-gray-300">
                          {program}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* TAB: By Year */}
            {exportTab === "year" && (
              <div className="space-y-4">
                <div>
                  <h4 className="text-sm font-bold text-gray-900 dark:text-white">
                    Select Year Levels
                  </h4>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Each selected year level will be exported as a separate
                    sheet.
                  </p>
                </div>
                <div className="max-h-60 overflow-y-auto rounded-lg border border-gray-200 p-3 dark:border-gray-700">
                  <div className="grid grid-cols-4 gap-2 select-none">
                    {getUniqueYears(changedSchedules).map((year) => (
                      <label
                        key={year}
                        className="flex items-center gap-2 text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={selectedYears.includes(year)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedYears((prev) => [...prev, year]);
                            } else {
                              setSelectedYears((prev) =>
                                prev.filter((y) => y !== year),
                              );
                            }
                          }}
                          className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span className="text-gray-700 dark:text-gray-300">
                          {year}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* TAB: By Section */}
            {exportTab === "section" && (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold text-gray-900 dark:text-white">
                      Select Sections
                    </h4>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      Each selected section will be exported as a separate sheet
                      with one timetable.
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedExportSections(
                          getUniqueSections(changedSchedules),
                        )
                      }
                      className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedExportSections([])}
                      className="text-xs font-medium text-gray-600 hover:underline dark:text-gray-400"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <TextInput
                  id="export-section-search"
                  icon={HiSearch}
                  sizing="sm"
                  placeholder="Search program, year, or section..."
                  value={sectionSearchQuery}
                  onChange={(event) => setSectionSearchQuery(event.target.value)}
                />
                <div className="max-h-80 overflow-y-auto rounded-lg border border-gray-200 p-3 dark:border-gray-700">
                  {filteredSectionGroups.length > 0 ? (
                    <Accordion collapseAll className="space-y-2 border-none">
                      {filteredSectionGroups.map((group) => (
                        <AccordionPanel key={group.program}>
                          <AccordionTitle className="rounded-lg bg-gray-50 px-3 py-2 text-sm font-semibold text-gray-800 dark:bg-gray-800 dark:text-gray-200">
                            <div className="flex w-full items-center justify-between gap-2 pr-2">
                              <span>{group.program}</span>
                              <span className="text-xs font-normal text-gray-500 dark:text-gray-400">
                                {group.years.reduce(
                                  (total, yearGroup) =>
                                    total + yearGroup.sections.length,
                                  0,
                                )} sections
                              </span>
                            </div>
                          </AccordionTitle>
                          <AccordionContent className="bg-white p-2 dark:bg-gray-900">
                            <div className="space-y-4">
                              {group.years.map((yearGroup) => {
                                const selectedCount =
                                  yearGroup.sections.filter((section) =>
                                    selectedExportSections.includes(section),
                                  ).length;
                                const allSelected =
                                  selectedCount === yearGroup.sections.length;

                                return (
                                  <div key={yearGroup.year} className="space-y-2">
                                    <div className="flex items-center justify-between border-b border-gray-100 pb-1 dark:border-gray-700">
                                      <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-gray-700 dark:text-gray-200">
                                        <input
                                          type="checkbox"
                                          checked={allSelected}
                                          onChange={(event) => {
                                            if (event.target.checked) {
                                              setSelectedExportSections((prev) =>
                                                Array.from(
                                                  new Set([
                                                    ...prev,
                                                    ...yearGroup.sections,
                                                  ]),
                                                ),
                                              );
                                            } else {
                                              setSelectedExportSections((prev) =>
                                                prev.filter(
                                                  (section) =>
                                                    !yearGroup.sections.includes(
                                                      section,
                                                    ),
                                                ),
                                              );
                                            }
                                          }}
                                          className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                        />
                                        {yearGroup.year}
                                      </label>
                                      <span className="text-xs text-gray-500 dark:text-gray-400">
                                        {selectedCount}/
                                        {yearGroup.sections.length} selected
                                      </span>
                                    </div>
                                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                      {yearGroup.sections.map((section) => (
                                        <label
                                          key={section}
                                          className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-gray-50 dark:hover:bg-gray-800"
                                        >
                                          <input
                                            type="checkbox"
                                            checked={selectedExportSections.includes(
                                              section,
                                            )}
                                            onChange={(event) => {
                                              if (event.target.checked) {
                                                setSelectedExportSections((prev) =>
                                                  prev.includes(section)
                                                    ? prev
                                                    : [...prev, section],
                                                );
                                              } else {
                                                setSelectedExportSections((prev) =>
                                                  prev.filter(
                                                    (selected) =>
                                                      selected !== section,
                                                  ),
                                                );
                                              }
                                            }}
                                            className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                          />
                                          <span className="text-gray-700 dark:text-gray-300">
                                            {section}
                                          </span>
                                        </label>
                                      ))}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </AccordionContent>
                        </AccordionPanel>
                      ))}
                    </Accordion>
                  ) : (
                    <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">
                      No programs or sections match your search.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* TAB: By Teacher */}
            {exportTab === "teacher" && (
              <div className="space-y-4">
                <div>
                  <h4 className="text-sm font-bold text-gray-900 dark:text-white">
                    Select Teachers
                  </h4>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Each selected teacher will be exported as a separate sheet
                    with their timetable.
                  </p>
                </div>
                <div className="max-h-60 overflow-y-auto rounded-lg border border-gray-200 p-3 dark:border-gray-700">
                  <div className="grid grid-cols-4 gap-2 select-none">
                    {getUniqueTeachers(changedSchedules).map((teacher) => (
                      <label
                        key={teacher}
                        className="flex items-center gap-2 text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={selectedTeachers.includes(teacher)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedTeachers((prev) => [
                                ...prev,
                                teacher,
                              ]);
                            } else {
                              setSelectedTeachers((prev) =>
                                prev.filter((t) => t !== teacher),
                              );
                            }
                          }}
                          className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span className="text-gray-700 dark:text-gray-300">
                          {teacher}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </ModalBody>
        <ModalFooter>
          <Button
            color="green"
            onClick={async () => {
              setIsExporting(true);
              try {
                const entries = changedSchedules.filter(
                  (e) => e.day && e.start_time && e.start_time > 0,
                );
                if (exportTab === "floor") {
                  await exportByFloor(
                    entries,
                    allRooms,
                    selectedFloors,
                    scheduleName,
                  );
                } else if (exportTab === "program") {
                  await exportByProgram(
                    entries,
                    selectedPrograms,
                    scheduleName,
                  );
                } else if (exportTab === "year") {
                  await exportByYear(entries, selectedYears, scheduleName);
                } else if (exportTab === "section") {
                  await exportBySection(
                    entries,
                    selectedExportSections,
                    scheduleName,
                  );
                } else if (exportTab === "teacher") {
                  await exportByTeacher(
                    entries,
                    selectedTeachers,
                    scheduleName,
                  );
                }
                setOpenExportModal(false);
              } finally {
                setIsExporting(false);
              }
            }}
            disabled={isExporting}
          >
            {isExporting ? (
              <>
                <Spinner size="sm" className="mr-2" />
                Generating Excel...
              </>
            ) : (
              <>
                <FaFileExcel className="mr-2 h-4 w-4" />
                Export to Excel
              </>
            )}
          </Button>
          <Button color="alternative" onClick={() => setOpenExportModal(false)}>
            Cancel
          </Button>
        </ModalFooter>
      </Modal>
    </div>
    </>
  );
}