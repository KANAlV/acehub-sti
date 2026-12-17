"use server";

import { randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import type {
  CpSatBreakPeriod,
  CpSatRoomOption,
  CpSatPlacementCandidate,
  CpSatSchedulingEntry,
} from "@/utils/cpSatSchedule";
import type {
  TeacherAvailabilityWindow,
  TeacherEmploymentCategory,
} from "@/utils/teacherAvailability";

export interface CpSatScheduleAssignment extends CpSatPlacementCandidate {
  id: string;
  teacherId: string | null;
}

export interface CpSatStagedEntrySummary {
  id: string;
  sectionCode: string;
  subjectId: string;
  durationMinutes: number;
}

export interface CpSatStagedEntriesReference {
  solverRequestId: string;
}

export interface CpSatSolveResult {
  success: boolean;
  status?: "OPTIMAL" | "FEASIBLE" | "INFEASIBLE" | "UNKNOWN" | "MODEL_INVALID";
  assignments?: CpSatScheduleAssignment[];
  stagedEntries?: CpSatStagedEntrySummary[];
  objective?: number;
  yearRoomPreferenceMatches?: number;
  yearRoomPreferenceMisses?: number;
  teacherRoomPreferenceMatches?: number;
  teacherRoomPreferenceMisses?: number;
  teacherTimePreferenceMatches?: number;
  teacherTimePreferenceMisses?: number;
  teacherPreferenceSlotCollisions?: number;
  entryDiagnostics?: CpSatEntryDiagnostics;
  diagnosisContext?: CpSatDiagnosisContext;
  error?: string;
}

export interface CpSatTeacherPreference {
  preferredRoomIds: string[];
  preferredTimeWindows: {
    day: string;
    startMinute: number;
    endMinute: number;
  }[];
}

export type CpSatTeacherPreferencesByEntry = Record<
  string,
  Record<string, CpSatTeacherPreference>
>;

export interface CpSatEntryDiagnostic {
  id: string;
  sectionCode: string;
  subjectId: string;
  teacherId: string | null;
  durationMinutes: number;
  sectionConflictGroups: string[];
  candidateCount: number;
  availableCandidates: number;
}

export interface CpSatEntryDiagnostics {
  entries: CpSatEntryDiagnostic[];
  zeroAvailableEntries: CpSatEntryDiagnostic[];
  mostConstrainedEntries: CpSatEntryDiagnostic[];
  availabilityFilteredCandidates: number;
}

export interface CpSatRoomTypeInfo {
  roomTypeId: string;
  roomTypeName: string;
}

export interface CpSatRoomRecommendation {
  roomTypeId: string;
  roomTypeName: string;
  count: number;
}

export interface CpSatTeacherReassignmentRecommendation {
  status: "POTENTIALLY_HELPFUL";
  conflicts: {
    teacherId: string;
    entryIds: string[];
    sectionCodes: string[];
  }[];
  message: string;
}

export interface CpSatRecommendations {
  status: string;
  additionalRooms: CpSatRoomRecommendation[];
  constraintChecks: CpSatConstraintCheck[];
  conflictingEntryCount?: number;
  teacherReassignment?: CpSatTeacherReassignmentRecommendation;
}

export interface CpSatConstraintCheck {
  constraint:
    | "teacher-availability"
    | "section-overlap"
    | "teacher-overlap"
    | "room-overlap"
    | "section-conflict-group";
  status: "OPTIMAL" | "FEASIBLE" | "INFEASIBLE" | "UNKNOWN" | "MODEL_INVALID";
  conflicts: {
    entryIds: string[];
    sectionCodes: string[];
    day: string;
    startMinute: number;
    endMinute: number;
    teacherId?: string;
    roomId?: string;
    groupIds?: string[];
  }[];
  conflictingEntryCount?: number;
}

export interface CpSatDiagnosisContext {
  version: 1;
  entries: {
    id: string;
    sectionCode: string;
    subjectId: string;
    teacherId: string | null;
    isShs?: boolean;
    teacherOptions?: string[];
    durationMinutes: number;
    sectionConflictGroups: string[];
    requiredRoomTypeId?: string;
    candidates: {
      day: string;
      startMinute: number;
      roomId: string | null;
      eligibleTeacherIds?: string[];
    }[];
  }[];
  teacherAvailability: CpSatTeacherAvailability;
  teacherEmploymentCategories: CpSatTeacherEmploymentCategories;
  roomTypeByRoomId: Record<string, CpSatRoomTypeInfo>;
  rooms?: CpSatRoomOption[];
}

export type CpSatTeacherAvailability = Record<
  string,
  TeacherAvailabilityWindow[]
>;
export type CpSatTeacherEmploymentCategories = Record<
  string,
  TeacherEmploymentCategory
>;

const DEFAULT_SOLVER_URL = "https://cp-sat-acehub.vercel.app";
const CP_SAT_REQUEST_TIMEOUT_MS = 300_000;
const CP_SAT_DIAGNOSIS_TIMEOUT_MS = 60_000;
const MAX_ENTRIES = 1_000;
const MAX_CANDIDATES = 30_000;
const MAX_STAGED_ENTRY_BATCH_ENTRIES = 100;
const MAX_STAGED_ENTRY_BATCH_BYTES = 1024 * 1024;
const MAX_SECTION_CONFLICT_GROUPS = 64;
const MAX_SECTION_CONFLICT_GROUP_ID_LENGTH = 512;
const MAX_REQUEST_BYTES = 10 * 1024 * 1024;
const MAX_COMPRESSED_REQUEST_BYTES = 4 * 1024 * 1024;
const VALID_DAYS = new Set([
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
]);

interface CpSatEntryPersistence {
  create(
    solverRequestId: string,
    entries: CpSatSchedulingEntry[],
  ): Promise<void>;
  read(solverRequestId: string): Promise<CpSatSchedulingEntry[]>;
  delete(solverRequestId: string): Promise<void>;
}

const databaseCpSatEntryPersistence: CpSatEntryPersistence = {
  async create(solverRequestId, entries) {
    const { default: sql } = await import("@/lib/database");
    await sql`
      SELECT public.cp_sat_entries_create(
        ${solverRequestId}::UUID,
        ${sql.json(entries as unknown as Parameters<typeof sql.json>[0])}::JSONB
      );
    `;
  },
  async read(solverRequestId) {
    const { default: sql } = await import("@/lib/database");
    const result = await sql`
      SELECT public.cp_sat_entries_read(${solverRequestId}::UUID) AS entries;
    `;
    const entries = result[0]?.entries;
    if (!Array.isArray(entries)) {
      throw new Error("PostgreSQL returned invalid staged CP-SAT entries.");
    }
    return entries as CpSatSchedulingEntry[];
  },
  async delete(solverRequestId) {
    const { default: sql } = await import("@/lib/database");
    await sql`
      SELECT public.cp_sat_entries_delete(${solverRequestId}::UUID);
    `;
  },
};

function isValidSolverRequestId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  );
}

function getStagedEntriesReadErrorMessage(
  error: unknown,
  fallbackMessage: string,
): string {
  const code =
    error && typeof error === "object" && "code" in error
      ? error.code
      : undefined;

  if (code === "42501") {
    return "The app database role cannot execute public.cp_sat_entries_read(UUID). Grant EXECUTE on this function to the role used by the app's DATABASE_URL.";
  }
  if (code === "42883") {
    return "The PostgreSQL function public.cp_sat_entries_read(UUID) is missing. Apply the CP-SAT entries SQL setup.";
  }

  return fallbackMessage;
}

export async function createCpSatStagingRequest(): Promise<string> {
  return randomUUID();
}

export async function stageCpSatEntryBatch(
  solverRequestId: string,
  entries: CpSatSchedulingEntry[],
): Promise<{ success: boolean; error?: string }> {
  if (
    !isValidSolverRequestId(solverRequestId) ||
    !Array.isArray(entries) ||
    entries.length === 0 ||
    entries.length > MAX_STAGED_ENTRY_BATCH_ENTRIES
  ) {
    return { success: false, error: "The CP-SAT entry batch is invalid." };
  }

  let serializedEntries: string;
  try {
    serializedEntries = JSON.stringify(entries);
  } catch {
    return { success: false, error: "The CP-SAT entry batch is invalid." };
  }
  if (
    Buffer.byteLength(serializedEntries, "utf8") > MAX_STAGED_ENTRY_BATCH_BYTES
  ) {
    return {
      success: false,
      error: "The CP-SAT entry batch exceeds the upload size limit.",
    };
  }

  try {
    await databaseCpSatEntryPersistence.create(solverRequestId, entries);
    return { success: true };
  } catch (error) {
    console.error("Failed to stage a CP-SAT entry batch:", error);
    return {
      success: false,
      error: "Failed to stage scheduling entries for the CP-SAT service.",
    };
  }
}

export async function deleteCpSatStagedEntries(
  solverRequestId: string,
): Promise<void> {
  if (!isValidSolverRequestId(solverRequestId)) return;

  try {
    await databaseCpSatEntryPersistence.delete(solverRequestId);
  } catch (error) {
    console.error("Failed to clean up staged CP-SAT entries:", error);
  }
}

function compressRequestPayload(payload: string): ArrayBuffer | undefined {
  if (Buffer.byteLength(payload, "utf8") > MAX_REQUEST_BYTES) {
    return undefined;
  }

  const compressedBytes = gzipSync(payload, { level: 9 });
  if (compressedBytes.byteLength > MAX_COMPRESSED_REQUEST_BYTES) {
    return undefined;
  }

  const compressedPayload = new ArrayBuffer(compressedBytes.byteLength);
  new Uint8Array(compressedPayload).set(compressedBytes);
  return compressedPayload;
}

function isValidCandidate(
  candidate: unknown,
): candidate is CpSatPlacementCandidate {
  if (!candidate || typeof candidate !== "object") return false;
  const placement = candidate as Partial<CpSatPlacementCandidate>;
  const teacherPenalties = placement.teacherPenalties;
  const eligibleTeacherIds = placement.eligibleTeacherIds;
  return (
    typeof placement.day === "string" &&
    VALID_DAYS.has(placement.day) &&
    Number.isInteger(placement.startMinute) &&
    placement.startMinute! >= 7 * 60 &&
    placement.startMinute! < 22 * 60 &&
    placement.startMinute! % 30 === 0 &&
    (placement.roomId === null ||
      (typeof placement.roomId === "string" &&
        placement.roomId.length > 0 &&
        placement.roomId.length <= 128)) &&
    typeof placement.roomName === "string" &&
    placement.roomName.length <= 256 &&
    (placement.preferredRoomId === undefined ||
      placement.preferredRoomId === null ||
      (typeof placement.preferredRoomId === "string" &&
        placement.preferredRoomId.length <= 128)) &&
    (placement.preferredTeacherId === undefined ||
      (typeof placement.preferredTeacherId === "string" &&
        placement.preferredTeacherId.length > 0 &&
        placement.preferredTeacherId.length <= 128)) &&
    (placement.isSeedPlacement === undefined ||
      typeof placement.isSeedPlacement === "boolean") &&
    Number.isInteger(placement.penalty) &&
    placement.penalty! >= 0 &&
    placement.penalty! <= 1_000_000 &&
    (teacherPenalties === undefined ||
      (teacherPenalties !== null &&
        typeof teacherPenalties === "object" &&
        !Array.isArray(teacherPenalties) &&
        Object.values(teacherPenalties).every(
          (penalty) =>
            Number.isInteger(penalty) && penalty >= 0 && penalty <= 1_000_000,
        ))) &&
    (eligibleTeacherIds === undefined ||
      (Array.isArray(eligibleTeacherIds) &&
        eligibleTeacherIds.length <= 128 &&
        new Set(eligibleTeacherIds).size === eligibleTeacherIds.length &&
        eligibleTeacherIds.every(
          (teacherId) =>
            typeof teacherId === "string" &&
            teacherId.length > 0 &&
            teacherId.length <= 128,
        )))
  );
}

function isValidTeacherOptions(
  value: unknown,
  teacherId: unknown,
): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= 128 &&
    typeof teacherId === "string" &&
    value.includes(teacherId) &&
    new Set(value).size === value.length &&
    value.every(
      (option) =>
        typeof option === "string" && option.length > 0 && option.length <= 128,
    )
  );
}

function parseEntryDiagnostics(
  value: unknown,
): CpSatEntryDiagnostics | undefined {
  if (!value || typeof value !== "object") return undefined;
  const diagnostics = value as Partial<CpSatEntryDiagnostics>;
  const availabilityFilteredCandidates =
    diagnostics.availabilityFilteredCandidates;
  const isDiagnosticList = (list: unknown): list is CpSatEntryDiagnostic[] =>
    Array.isArray(list) &&
    list.length <= MAX_ENTRIES &&
    list.every(
      (item) =>
        item &&
        typeof item === "object" &&
        typeof item.id === "string" &&
        typeof item.sectionCode === "string" &&
        typeof item.subjectId === "string" &&
        (item.teacherId === null || typeof item.teacherId === "string") &&
        Number.isInteger(item.durationMinutes) &&
        Array.isArray(item.sectionConflictGroups) &&
        item.sectionConflictGroups.every(
          (groupId: unknown) => typeof groupId === "string",
        ) &&
        Number.isInteger(item.candidateCount) &&
        Number.isInteger(item.availableCandidates) &&
        item.candidateCount >= 0 &&
        item.availableCandidates >= 0 &&
        item.availableCandidates <= item.candidateCount,
    );

  if (
    !isDiagnosticList(diagnostics.entries) ||
    !isDiagnosticList(diagnostics.zeroAvailableEntries) ||
    !isDiagnosticList(diagnostics.mostConstrainedEntries) ||
    !Number.isInteger(availabilityFilteredCandidates) ||
    availabilityFilteredCandidates! < 0
  ) {
    return undefined;
  }

  return {
    entries: diagnostics.entries,
    zeroAvailableEntries: diagnostics.zeroAvailableEntries,
    mostConstrainedEntries: diagnostics.mostConstrainedEntries,
    availabilityFilteredCandidates: availabilityFilteredCandidates!,
  };
}

function parseDiagnosisContext(
  value: unknown,
): CpSatDiagnosisContext | undefined {
  if (!value || typeof value !== "object") return undefined;
  const context = value as Partial<CpSatDiagnosisContext>;
  if (
    context.version !== 1 ||
    !Array.isArray(context.entries) ||
    context.entries.length === 0 ||
    context.entries.length > MAX_ENTRIES ||
    !context.teacherAvailability ||
    typeof context.teacherAvailability !== "object" ||
    Array.isArray(context.teacherAvailability) ||
    !context.roomTypeByRoomId ||
    typeof context.roomTypeByRoomId !== "object" ||
    Array.isArray(context.roomTypeByRoomId) ||
    (context.rooms !== undefined &&
      (!Array.isArray(context.rooms) ||
        context.rooms.length === 0 ||
        context.rooms.length > 512 ||
        !context.rooms.every(
          (room) =>
            room &&
            typeof room.roomId === "string" &&
            room.roomId.length > 0 &&
            typeof room.roomName === "string" &&
            (room.roomTypeId === undefined ||
              room.roomTypeId === null ||
              typeof room.roomTypeId === "string"),
        )))
  ) {
    return undefined;
  }

  const entryIds = new Set<string>();
  let candidateCount = 0;
  for (const value of context.entries) {
    if (!value || typeof value !== "object") return undefined;
    const entry = value as CpSatDiagnosisContext["entries"][number];
    if (
      typeof entry.id !== "string" ||
      !entry.id ||
      entryIds.has(entry.id) ||
      typeof entry.sectionCode !== "string" ||
      !entry.sectionCode ||
      typeof entry.subjectId !== "string" ||
      !entry.subjectId ||
      (entry.teacherId !== null && typeof entry.teacherId !== "string") ||
      (entry.isShs !== undefined && typeof entry.isShs !== "boolean") ||
      (entry.teacherOptions !== undefined &&
        !isValidTeacherOptions(entry.teacherOptions, entry.teacherId)) ||
      !Number.isInteger(entry.durationMinutes) ||
      entry.durationMinutes < 30 ||
      entry.durationMinutes > 240 ||
      entry.durationMinutes % 30 !== 0 ||
      (entry.requiredRoomTypeId !== undefined &&
        (typeof entry.requiredRoomTypeId !== "string" ||
          !entry.requiredRoomTypeId)) ||
      !Array.isArray(entry.sectionConflictGroups) ||
      entry.sectionConflictGroups.length > MAX_SECTION_CONFLICT_GROUPS ||
      !entry.sectionConflictGroups.every(
        (groupId) => typeof groupId === "string" && groupId.length > 0,
      ) ||
      !Array.isArray(entry.candidates) ||
      entry.candidates.length === 0
    ) {
      return undefined;
    }
    entryIds.add(entry.id);
    candidateCount +=
      entry.candidates.length * (entry.teacherOptions?.length ?? 1);
    if (
      candidateCount > MAX_CANDIDATES ||
      !entry.candidates.every(
        (candidate) =>
          candidate &&
          typeof candidate.day === "string" &&
          VALID_DAYS.has(candidate.day) &&
          Number.isInteger(candidate.startMinute) &&
          candidate.startMinute >= 7 * 60 &&
          candidate.startMinute + entry.durationMinutes <= 22 * 60 &&
          (!entry.isShs ||
            candidate.startMinute + entry.durationMinutes <= 18 * 60) &&
          candidate.startMinute % 30 === 0 &&
          (candidate.roomId === null ||
            (typeof candidate.roomId === "string" &&
              candidate.roomId.length > 0 &&
              candidate.roomId.length <= 128)) &&
          (candidate.eligibleTeacherIds === undefined ||
            (Array.isArray(candidate.eligibleTeacherIds) &&
              candidate.eligibleTeacherIds.length <= 128 &&
              new Set(candidate.eligibleTeacherIds).size ===
                candidate.eligibleTeacherIds.length &&
              candidate.eligibleTeacherIds.every(
                (teacherId) =>
                  typeof teacherId === "string" &&
                  teacherId.length > 0 &&
                  teacherId.length <= 128 &&
                  [entry.teacherId, ...(entry.teacherOptions ?? [])].includes(
                    teacherId,
                  ),
              ))),
      )
    ) {
      return undefined;
    }
  }

  const teacherIds = new Set(
    context.entries.flatMap((entry) => [
      ...(entry.teacherId ? [entry.teacherId] : []),
      ...(entry.teacherOptions ?? []),
    ]),
  );
  const teacherAvailability: CpSatTeacherAvailability = {};
  for (const [teacherId, value] of Object.entries(
    context.teacherAvailability,
  )) {
    if (
      !teacherIds.has(teacherId) ||
      !Array.isArray(value) ||
      value.length === 0
    ) {
      return undefined;
    }
    const windows = value as CpSatTeacherAvailability[string];
    if (
      !windows.every(
        (window) =>
          Array.isArray(window.days) &&
          window.days.length > 0 &&
          window.days.length <= VALID_DAYS.size &&
          window.days.every((day) => VALID_DAYS.has(day)) &&
          Number.isInteger(window.startMinutes) &&
          window.startMinutes >= 0 &&
          window.startMinutes < 24 * 60 &&
          Number.isInteger(window.endMinutes) &&
          window.endMinutes > window.startMinutes &&
          window.endMinutes <= 24 * 60,
      )
    ) {
      return undefined;
    }
    teacherAvailability[teacherId] = windows;
  }
  if (teacherIds.size !== Object.keys(teacherAvailability).length) {
    return undefined;
  }

  const employmentCategories = context.teacherEmploymentCategories;
  const validEmploymentCategories = new Set([
    "full_time",
    "part_time_full_load",
    "part_time",
  ]);
  if (
    !employmentCategories ||
    typeof employmentCategories !== "object" ||
    Array.isArray(employmentCategories) ||
    teacherIds.size !== Object.keys(employmentCategories).length ||
    [...teacherIds].some(
      (teacherId) =>
        !validEmploymentCategories.has(employmentCategories[teacherId]),
    )
  ) {
    return undefined;
  }

  const roomTypeByRoomId = context.roomTypeByRoomId as Record<
    string,
    CpSatRoomTypeInfo
  >;
  if (
    Object.entries(roomTypeByRoomId).some(
      ([roomId, roomType]) =>
        !roomId ||
        roomId.length > 128 ||
        !roomType ||
        typeof roomType.roomTypeId !== "string" ||
        !roomType.roomTypeId ||
        typeof roomType.roomTypeName !== "string" ||
        !roomType.roomTypeName,
    )
  ) {
    return undefined;
  }

  return {
    version: 1,
    entries: context.entries,
    teacherAvailability,
    teacherEmploymentCategories: employmentCategories,
    roomTypeByRoomId,
    ...(context.rooms ? { rooms: context.rooms } : {}),
  };
}

function parseRecommendations(
  value: unknown,
): CpSatRecommendations | undefined {
  if (!value || typeof value !== "object") return undefined;
  const recommendations = value as Partial<CpSatRecommendations>;
  if (
    typeof recommendations.status !== "string" ||
    (recommendations.conflictingEntryCount !== undefined &&
      (!Number.isInteger(recommendations.conflictingEntryCount) ||
        recommendations.conflictingEntryCount < 0)) ||
    !Array.isArray(recommendations.additionalRooms) ||
    recommendations.additionalRooms.length > 128 ||
    !recommendations.additionalRooms.every(
      (room) =>
        room &&
        typeof room.roomTypeId === "string" &&
        typeof room.roomTypeName === "string" &&
        Number.isInteger(room.count) &&
        room.count > 0,
    )
  ) {
    return undefined;
  }

  const teacherReassignment = recommendations.teacherReassignment;
  if (
    teacherReassignment &&
    (teacherReassignment.status !== "POTENTIALLY_HELPFUL" ||
      typeof teacherReassignment.message !== "string" ||
      !Array.isArray(teacherReassignment.conflicts) ||
      teacherReassignment.conflicts.length > 10 ||
      !teacherReassignment.conflicts.every(
        (conflict) =>
          conflict &&
          typeof conflict.teacherId === "string" &&
          Array.isArray(conflict.entryIds) &&
          conflict.entryIds.every((id) => typeof id === "string") &&
          Array.isArray(conflict.sectionCodes) &&
          conflict.sectionCodes.every((section) => typeof section === "string"),
      ))
  ) {
    return undefined;
  }

  const validConstraints = new Set([
    "teacher-availability",
    "section-overlap",
    "teacher-overlap",
    "room-overlap",
    "section-conflict-group",
  ]);
  const validStatuses = new Set([
    "OPTIMAL",
    "FEASIBLE",
    "INFEASIBLE",
    "UNKNOWN",
    "MODEL_INVALID",
  ]);
  const constraintChecks = recommendations.constraintChecks;
  if (
    !Array.isArray(constraintChecks) ||
    constraintChecks.length > validConstraints.size ||
    !constraintChecks.every(
      (check) =>
        check &&
        validConstraints.has(check.constraint) &&
        validStatuses.has(check.status) &&
        (check.conflictingEntryCount === undefined ||
          (Number.isInteger(check.conflictingEntryCount) &&
            check.conflictingEntryCount >= 0)) &&
        Array.isArray(check.conflicts) &&
        check.conflicts.length <= 10 &&
        check.conflicts.every(
          (conflict) =>
            conflict &&
            Array.isArray(conflict.entryIds) &&
            conflict.entryIds.length >= 1 &&
            conflict.entryIds.length <= 2 &&
            conflict.entryIds.every((id) => typeof id === "string") &&
            Array.isArray(conflict.sectionCodes) &&
            conflict.sectionCodes.length === conflict.entryIds.length &&
            conflict.sectionCodes.every(
              (section) => typeof section === "string",
            ) &&
            typeof conflict.day === "string" &&
            VALID_DAYS.has(conflict.day) &&
            Number.isInteger(conflict.startMinute) &&
            Number.isInteger(conflict.endMinute) &&
            conflict.startMinute >= 0 &&
            conflict.startMinute < conflict.endMinute &&
            conflict.endMinute <= 24 * 60 &&
            (conflict.teacherId === undefined ||
              typeof conflict.teacherId === "string") &&
            (conflict.roomId === undefined ||
              typeof conflict.roomId === "string") &&
            (conflict.groupIds === undefined ||
              (Array.isArray(conflict.groupIds) &&
                conflict.groupIds.every(
                  (groupId) => typeof groupId === "string",
                ))),
        ),
    )
  ) {
    return undefined;
  }

  return {
    status: recommendations.status,
    additionalRooms: recommendations.additionalRooms,
    constraintChecks,
    ...(recommendations.conflictingEntryCount !== undefined
      ? { conflictingEntryCount: recommendations.conflictingEntryCount }
      : {}),
    ...(teacherReassignment ? { teacherReassignment } : {}),
  };
}

export async function solveScheduleWithCpSat(
  entriesOrReference: CpSatSchedulingEntry[] | CpSatStagedEntriesReference,
  teacherAvailability: CpSatTeacherAvailability = {},
  roomTypeByRoomId: Record<string, CpSatRoomTypeInfo> = {},
  options: {
    allowSectionTeacherSwapping?: boolean;
    optimizeTeacherAssignments?: boolean;
    teacherEmploymentCategories?: CpSatTeacherEmploymentCategories;
    overlapOnly?: boolean;
    phase?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
    roomPool?: CpSatRoomOption[];
    breakPeriods?: CpSatBreakPeriod[];
    yearRoomPreferenceIdsByEntry?: Record<string, string[]>;
    teacherPreferencesByEntry?: CpSatTeacherPreferencesByEntry;
    solveTimeLimitSeconds?: number;
    logSearchProgress?: boolean;
  } = {},
  entryPersistence: CpSatEntryPersistence = databaseCpSatEntryPersistence,
): Promise<CpSatSolveResult> {
  const isDirectEntries = Array.isArray(entriesOrReference);
  let solverRequestId: string;
  let entries: CpSatSchedulingEntry[];
  if (isDirectEntries) {
    entries = entriesOrReference;
    solverRequestId = randomUUID();
  } else {
    solverRequestId = entriesOrReference.solverRequestId;
    if (!isValidSolverRequestId(solverRequestId)) {
      return {
        success: false,
        error: "The CP-SAT request has an invalid staging reference.",
      };
    }
    try {
      entries = await entryPersistence.read(solverRequestId);
    } catch (error) {
      console.error(
        "Failed to read staged CP-SAT entries before solving:",
        error,
      );
      return {
        success: false,
        error: getStagedEntriesReadErrorMessage(
          error,
          "Failed to load staged schedule entries.",
        ),
      };
    }
  }

  if (
    !Array.isArray(entries) ||
    entries.length === 0 ||
    entries.length > MAX_ENTRIES
  ) {
    return {
      success: false,
      error: "The CP-SAT request has an invalid entry count.",
    };
  }

  const ids = new Set<string>();
  const teacherIds = new Set<string>();
  const roomPool = options.roomPool;
  const maxSolveTimeSecondsByPhase = {
    0: 60,
    1: 90,
    2: 240,
    3: 240,
    4: 30,
    5: 90,
    6: 120,
  } as const;
  const phase = options.phase ?? 0;
  const breakPeriods = options.breakPeriods;
  const yearRoomPreferenceIdsByEntry = options.yearRoomPreferenceIdsByEntry;
  const teacherPreferencesByEntry = options.teacherPreferencesByEntry;
  const roomIds = new Set(
    Array.isArray(roomPool) ? roomPool.map((room) => room?.roomId) : [],
  );
  if (
    ((phase === 4 || phase === 5 || phase === 6) &&
      ((options.overlapOnly && !roomPool) || !Array.isArray(breakPeriods))) ||
    (phase !== 4 && phase !== 5 && phase !== 6 && breakPeriods !== undefined) ||
    ((phase === 5 || phase === 6) &&
      (!yearRoomPreferenceIdsByEntry ||
        typeof yearRoomPreferenceIdsByEntry !== "object" ||
        Array.isArray(yearRoomPreferenceIdsByEntry))) ||
    (phase !== 5 &&
      phase !== 6 &&
      yearRoomPreferenceIdsByEntry !== undefined) ||
    (phase === 6 &&
      (!teacherPreferencesByEntry ||
        typeof teacherPreferencesByEntry !== "object" ||
        Array.isArray(teacherPreferencesByEntry))) ||
    (phase !== 6 && teacherPreferencesByEntry !== undefined) ||
    (breakPeriods !== undefined &&
      (breakPeriods.length > 512 ||
        !breakPeriods.every(
          (period) =>
            period &&
            Number.isInteger(period.dayOfWeek) &&
            period.dayOfWeek >= 0 &&
            period.dayOfWeek <= 7 &&
            Number.isInteger(period.startMinute) &&
            period.startMinute >= 0 &&
            period.startMinute < 24 * 60 &&
            Number.isInteger(period.endMinute) &&
            period.endMinute > period.startMinute &&
            period.endMinute <= 24 * 60,
        )))
  ) {
    return {
      success: false,
      error: "The CP-SAT request has invalid break-period data.",
    };
  }
  if (
    options.solveTimeLimitSeconds !== undefined &&
    (!Number.isInteger(options.solveTimeLimitSeconds) ||
      options.solveTimeLimitSeconds < 1 ||
      options.solveTimeLimitSeconds > maxSolveTimeSecondsByPhase[phase])
  ) {
    return {
      success: false,
      error: "The CP-SAT request has an invalid solve time limit.",
    };
  }
  if (
    roomPool !== undefined &&
    (!Array.isArray(roomPool) ||
      roomPool.length === 0 ||
      roomPool.length > 512 ||
      new Set(roomPool.map((room) => room?.roomId)).size !== roomPool.length ||
      !roomPool.every(
        (room) =>
          room &&
          typeof room.roomId === "string" &&
          room.roomId.length > 0 &&
          room.roomId.length <= 128 &&
          typeof room.roomName === "string" &&
          room.roomName.length <= 256 &&
          (room.roomTypeId === undefined ||
            room.roomTypeId === null ||
            (typeof room.roomTypeId === "string" &&
              room.roomTypeId.length <= 128)),
      ))
  ) {
    return {
      success: false,
      error: "The CP-SAT request has invalid room inventory data.",
    };
  }
  const roomPoolById = new Map(
    (roomPool ?? []).map((room) => [room.roomId!, room]),
  );
  let totalCandidates = 0;
  for (const entry of entries) {
    const candidateTeacherIds = new Set(
      entry?.teacherOptions ?? (entry?.teacherId ? [entry.teacherId] : []),
    );
    if (
      !entry ||
      typeof entry.id !== "string" ||
      !entry.id.trim() ||
      entry.id.length > 256 ||
      ids.has(entry.id) ||
      typeof entry.sectionCode !== "string" ||
      !entry.sectionCode ||
      entry.sectionCode.length > 128 ||
      typeof entry.subjectId !== "string" ||
      !entry.subjectId ||
      entry.subjectId.length > 128 ||
      (entry.requiredRoomTypeId !== undefined &&
        (typeof entry.requiredRoomTypeId !== "string" ||
          !entry.requiredRoomTypeId ||
          entry.requiredRoomTypeId.length > 128)) ||
      (entry.isShs !== undefined && typeof entry.isShs !== "boolean") ||
      (entry.componentType !== undefined &&
        entry.componentType !== "LECTURE" &&
        entry.componentType !== "LABORATORY") ||
      (entry.sectionConflictGroups !== undefined &&
        (!Array.isArray(entry.sectionConflictGroups) ||
          entry.sectionConflictGroups.length > MAX_SECTION_CONFLICT_GROUPS ||
          new Set(entry.sectionConflictGroups).size !==
            entry.sectionConflictGroups.length ||
          !entry.sectionConflictGroups.every(
            (groupId) =>
              typeof groupId === "string" &&
              groupId.length > 0 &&
              groupId.length <= MAX_SECTION_CONFLICT_GROUP_ID_LENGTH,
          ))) ||
      (entry.teacherId !== null &&
        (typeof entry.teacherId !== "string" ||
          !entry.teacherId ||
          entry.teacherId.length > 128)) ||
      (entry.teacherOptions !== undefined &&
        !isValidTeacherOptions(entry.teacherOptions, entry.teacherId)) ||
      !Number.isInteger(entry.durationMinutes) ||
      entry.durationMinutes < 30 ||
      entry.durationMinutes > 240 ||
      entry.durationMinutes % 30 !== 0 ||
      !Array.isArray(entry.candidates) ||
      entry.candidates.length === 0 ||
      entry.candidates.length > 128 ||
      !entry.candidates.every(
        (candidate) =>
          isValidCandidate(candidate) &&
          candidate.startMinute + entry.durationMinutes <= 22 * 60 &&
          (options.overlapOnly !== true ||
            phase < 3 ||
            !entry.isShs ||
            (candidate.day !== "Saturday" &&
              candidate.day !== "Sunday" &&
              candidate.startMinute >= 7 * 60 &&
              candidate.startMinute + entry.durationMinutes <= 18 * 60)) &&
          (options.overlapOnly ||
            !entry.isShs ||
            candidate.startMinute + entry.durationMinutes <= 18 * 60) &&
          (candidate.eligibleTeacherIds === undefined ||
            candidate.eligibleTeacherIds.every((teacherId) =>
              candidateTeacherIds.has(teacherId),
            )) &&
          (candidate.preferredTeacherId === undefined ||
            candidateTeacherIds.has(candidate.preferredTeacherId)) &&
          (candidate.teacherPenalties === undefined ||
            (Object.keys(candidate.teacherPenalties).length ===
              candidateTeacherIds.size &&
              Object.keys(candidate.teacherPenalties).every((teacherId) =>
                candidateTeacherIds.has(teacherId),
              ))) &&
          (candidate.preferredRoomId === undefined ||
            candidate.preferredRoomId === null ||
            (typeof candidate.preferredRoomId === "string" &&
              candidate.preferredRoomId.length <= 128)) &&
          (roomPool === undefined || candidate.roomId === null),
      )
    ) {
      return {
        success: false,
        error: "The CP-SAT request contains invalid entries.",
      };
    }
    ids.add(entry.id);
    if (entry.teacherId) teacherIds.add(entry.teacherId);
    entry.teacherOptions?.forEach((teacherId) => teacherIds.add(teacherId));
    totalCandidates +=
      entry.candidates.length * (entry.teacherOptions?.length ?? 1);
  }

  if (
    !teacherAvailability ||
    typeof teacherAvailability !== "object" ||
    Array.isArray(teacherAvailability)
  ) {
    return {
      success: false,
      error: "The CP-SAT request has invalid teacher availability data.",
    };
  }
  const teacherEmploymentCategories = options.teacherEmploymentCategories;
  const validEmploymentCategories = new Set([
    "full_time",
    "part_time_full_load",
    "part_time",
  ]);
  if (
    !teacherEmploymentCategories ||
    typeof teacherEmploymentCategories !== "object" ||
    Array.isArray(teacherEmploymentCategories) ||
    teacherIds.size !== Object.keys(teacherEmploymentCategories).length ||
    [...teacherIds].some(
      (teacherId) =>
        !validEmploymentCategories.has(teacherEmploymentCategories[teacherId]),
    )
  ) {
    return {
      success: false,
      error: "The CP-SAT request has invalid teacher employment categories.",
    };
  }
  if (
    !roomTypeByRoomId ||
    typeof roomTypeByRoomId !== "object" ||
    Array.isArray(roomTypeByRoomId) ||
    Object.entries(roomTypeByRoomId).some(
      ([roomId, roomType]) =>
        !roomId ||
        roomId.length > 128 ||
        !roomType ||
        typeof roomType.roomTypeId !== "string" ||
        !roomType.roomTypeId ||
        roomType.roomTypeId.length > 128 ||
        typeof roomType.roomTypeName !== "string" ||
        !roomType.roomTypeName ||
        roomType.roomTypeName.length > 256,
    )
  ) {
    return {
      success: false,
      error: "The CP-SAT request has invalid room type data.",
    };
  }
  if (
    yearRoomPreferenceIdsByEntry !== undefined &&
    Object.entries(yearRoomPreferenceIdsByEntry).some(
      ([entryId, preferredRoomIds]) =>
        !ids.has(entryId) ||
        entries.find((entry) => entry.id === entryId)?.componentType !==
          "LECTURE" ||
        !Array.isArray(preferredRoomIds) ||
        preferredRoomIds.length > 512 ||
        new Set(preferredRoomIds).size !== preferredRoomIds.length ||
        preferredRoomIds.some(
          (roomId) =>
            typeof roomId !== "string" ||
            roomId.length === 0 ||
            roomId.length > 128 ||
            !roomIds.has(roomId),
        ),
    )
  ) {
    return {
      success: false,
      error: "The CP-SAT request has invalid year room preferences.",
    };
  }
  if (
    teacherPreferencesByEntry !== undefined &&
    Object.entries(teacherPreferencesByEntry).some(
      ([entryId, preferencesByTeacher]) => {
        const entry = entries.find((item) => item.id === entryId);
        const allowedTeacherIds = new Set(
          entry?.teacherOptions ?? (entry?.teacherId ? [entry.teacherId] : []),
        );
        return (
          !entry ||
          !preferencesByTeacher ||
          typeof preferencesByTeacher !== "object" ||
          Array.isArray(preferencesByTeacher) ||
          Object.keys(preferencesByTeacher).length === 0 ||
          Object.entries(preferencesByTeacher).some(
            ([teacherId, preferences]) =>
              !allowedTeacherIds.has(teacherId) ||
              !preferences ||
              typeof preferences !== "object" ||
              !Array.isArray(preferences.preferredRoomIds) ||
              preferences.preferredRoomIds.length > 512 ||
              new Set(preferences.preferredRoomIds).size !==
                preferences.preferredRoomIds.length ||
              preferences.preferredRoomIds.some(
                (roomId) =>
                  typeof roomId !== "string" ||
                  roomId.length === 0 ||
                  roomId.length > 128 ||
                  !roomIds.has(roomId),
              ) ||
              !Array.isArray(preferences.preferredTimeWindows) ||
              preferences.preferredTimeWindows.length > 128 ||
              preferences.preferredTimeWindows.some(
                (window) =>
                  !window ||
                  typeof window.day !== "string" ||
                  !VALID_DAYS.has(window.day) ||
                  !Number.isInteger(window.startMinute) ||
                  window.startMinute < 0 ||
                  window.startMinute >= 24 * 60 ||
                  !Number.isInteger(window.endMinute) ||
                  window.endMinute <= window.startMinute ||
                  window.endMinute > 24 * 60,
              ) ||
              (preferences.preferredRoomIds.length === 0 &&
                preferences.preferredTimeWindows.length === 0),
          )
        );
      },
    )
  ) {
    return {
      success: false,
      error: "The CP-SAT request has invalid teacher preferences.",
    };
  }
  for (const teacherId of teacherIds) {
    const windows = teacherAvailability[teacherId];
    if (
      !Object.hasOwn(teacherAvailability, teacherId) ||
      !Array.isArray(windows) ||
      windows.length === 0 ||
      windows.length > 64 ||
      !windows.every(
        (window) =>
          window &&
          Array.isArray(window.days) &&
          window.days.length > 0 &&
          window.days.length <= VALID_DAYS.size &&
          window.days.every(
            (day) => typeof day === "string" && VALID_DAYS.has(day),
          ) &&
          Number.isInteger(window.startMinutes) &&
          window.startMinutes >= 0 &&
          window.startMinutes < 24 * 60 &&
          Number.isInteger(window.endMinutes) &&
          window.endMinutes > window.startMinutes &&
          window.endMinutes <= 24 * 60,
      )
    ) {
      return {
        success: false,
        error: "The CP-SAT request has invalid teacher availability data.",
      };
    }
  }

  if (totalCandidates > MAX_CANDIDATES) {
    return {
      success: false,
      error: "The CP-SAT request exceeds the candidate limit.",
    };
  }

  const endpoint = process.env.CP_SAT_SOLVER_URL?.trim() || DEFAULT_SOLVER_URL;
  const token = process.env.CP_SAT_API_TOKEN?.trim();
  if (!token) {
    return {
      success: false,
      error: "CP-SAT service authentication is not configured.",
    };
  }

  let parsedEndpoint: URL;
  try {
    parsedEndpoint = new URL(endpoint);
  } catch {
    return { success: false, error: "CP_SAT_SOLVER_URL must be a valid URL." };
  }
  if (
    parsedEndpoint.protocol !== "https:" &&
    !(
      parsedEndpoint.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(parsedEndpoint.hostname)
    )
  ) {
    return { success: false, error: "The CP-SAT service URL must use HTTPS." };
  }

  const relevantTeacherAvailability = Object.fromEntries(
    Object.entries(teacherAvailability).filter(([teacherId]) =>
      teacherIds.has(teacherId),
    ),
  );
  const payload = JSON.stringify({
    version: 1,
    phase,
    ...(options.solveTimeLimitSeconds !== undefined
      ? { solveTimeLimitSeconds: options.solveTimeLimitSeconds }
      : {}),
    ...(options.logSearchProgress ? { logSearchProgress: true } : {}),
    ...(phase === 4 || phase === 5 || phase === 6 ? { breakPeriods } : {}),
    ...(phase === 5 || phase === 6 ? { yearRoomPreferenceIdsByEntry } : {}),
    ...(phase === 6 ? { teacherPreferencesByEntry } : {}),
    solverRequestId,
    ...(roomPool ? { rooms: roomPool } : {}),
    teacherAvailability: relevantTeacherAvailability,
    teacherEmploymentCategories,
    roomTypeByRoomId,
    allowSectionTeacherSwapping: options.allowSectionTeacherSwapping ?? false,
    overlapOnly: options.overlapOnly ?? false,
    ...(options.optimizeTeacherAssignments
      ? { optimizeTeacherAssignments: true }
      : {}),
  });
  const compressedPayload = compressRequestPayload(payload);
  if (!compressedPayload) {
    return {
      success: false,
      error: "The CP-SAT request exceeds the payload limit.",
    };
  }

  try {
    if (isDirectEntries) {
      await entryPersistence.create(solverRequestId, entries);
    }
  } catch (error) {
    console.error("Failed to stage CP-SAT entries:", error);
    return {
      success: false,
      error: "Failed to stage scheduling entries for the CP-SAT service.",
    };
  }

  try {
    const response = await fetch(parsedEndpoint, {
      method: "POST",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "Content-Encoding": "gzip",
        Authorization: `Bearer ${token}`,
      },
      body: compressedPayload,
      signal: AbortSignal.timeout(CP_SAT_REQUEST_TIMEOUT_MS),
    });
    const body = (await response.json().catch(() => null)) as {
      version?: unknown;
      status?: unknown;
      assignments?: unknown;
      objective?: unknown;
      error?: unknown;
      entryDiagnostics?: unknown;
      diagnosisContext?: unknown;
    } | null;
    if (response.status === 409 && body) {
      const entryDiagnostics = parseEntryDiagnostics(body.entryDiagnostics);
      const diagnosisContext = parseDiagnosisContext(body.diagnosisContext);
      if (body.status === "INFEASIBLE") {
        return {
          success: false,
          status: "INFEASIBLE",
          error:
            typeof body.error === "string"
              ? body.error
              : "CP-SAT did not find a feasible schedule.",
          entryDiagnostics,
          diagnosisContext,
        };
      }
      if (body.status === "UNKNOWN") {
        return {
          success: false,
          status: "UNKNOWN",
          error:
            "CP-SAT reached its search limit without finding a schedule; this is inconclusive, not proof of infeasibility.",
          entryDiagnostics,
        };
      }
      if (body.status === "FEASIBLE") {
        return {
          success: false,
          status: "FEASIBLE",
          error:
            typeof body.error === "string"
              ? body.error
              : "CP-SAT reported a feasible status but did not return its saved assignments; no schedule was accepted.",
          entryDiagnostics,
        };
      }
      if (body.status === "MODEL_INVALID") {
        return {
          success: false,
          status: "MODEL_INVALID",
          error: "CP-SAT rejected the generated scheduling model as invalid.",
          entryDiagnostics,
        };
      }
    }
    if (!response.ok || !body || body.version !== 1) {
      return {
        success: false,
        ...(typeof body?.status === "string" &&
        [
          "OPTIMAL",
          "FEASIBLE",
          "INFEASIBLE",
          "UNKNOWN",
          "MODEL_INVALID",
        ].includes(body.status)
          ? {
              status: body.status as CpSatSolveResult["status"],
            }
          : {}),
        error:
          typeof body?.error === "string"
            ? body.error
            : `CP-SAT service returned HTTP ${response.status}.`,
      };
    }
    if (body.status !== "OPTIMAL" && body.status !== "FEASIBLE") {
      return {
        success: false,
        error: "CP-SAT did not find a feasible schedule.",
      };
    }
    if (
      !Array.isArray(body.assignments) ||
      body.assignments.length !== entries.length
    ) {
      return {
        success: false,
        error: "CP-SAT returned an incomplete schedule.",
      };
    }

    let stagedEntries: CpSatSchedulingEntry[];
    try {
      stagedEntries = await entryPersistence.read(solverRequestId);
    } catch (error) {
      console.error(
        "Failed to fetch staged CP-SAT entries after solving:",
        error,
      );
      return {
        success: false,
        error: getStagedEntriesReadErrorMessage(
          error,
          "Failed to fetch the complete schedule entries after solving.",
        ),
      };
    }
    const stagedEntryIds = new Set(stagedEntries.map((entry) => entry.id));
    if (
      stagedEntries.length !== entries.length ||
      stagedEntryIds.size !== stagedEntries.length ||
      entries.some((entry) => !stagedEntryIds.has(entry.id))
    ) {
      return {
        success: false,
        error:
          "The database returned an incomplete set of staged schedule entries.",
      };
    }

    const submittedEntries = new Map(
      stagedEntries.map((entry) => [
        entry.id,
        {
          entry,
          candidates: new Set(
            entry.candidates.map((candidate) =>
              JSON.stringify([
                candidate.day,
                candidate.startMinute,
                candidate.roomId,
                candidate.roomName,
              ]),
            ),
          ),
          candidateTimes: new Set(
            entry.candidates.map((candidate) =>
              JSON.stringify([candidate.day, candidate.startMinute]),
            ),
          ),
        },
      ]),
    );
    const returnedIds = new Set<string>();
    const assignments: CpSatScheduleAssignment[] = [];
    for (const value of body.assignments) {
      if (!value || typeof value !== "object") {
        return {
          success: false,
          error: "CP-SAT returned an invalid assignment.",
        };
      }
      const assignment = value as CpSatScheduleAssignment;
      const submitted = submittedEntries.get(assignment.id);
      const selectedTeacherId =
        assignment.teacherId === undefined
          ? submitted?.entry.teacherId
          : assignment.teacherId;
      const isValidSelectedTeacher = submitted?.entry.teacherOptions
        ? typeof selectedTeacherId === "string" &&
          submitted.entry.teacherOptions.includes(selectedTeacherId)
        : selectedTeacherId === submitted?.entry.teacherId;
      const selectedRoom =
        typeof assignment.roomId === "string"
          ? roomPoolById.get(assignment.roomId)
          : undefined;
      const matchesSubmittedPlacement = roomPool
        ? submitted?.candidateTimes.has(
            JSON.stringify([assignment.day, assignment.startMinute]),
          ) &&
          selectedRoom !== undefined &&
          selectedRoom.roomName === assignment.roomName &&
          (!submitted.entry.requiredRoomTypeId ||
            selectedRoom.roomTypeId === submitted.entry.requiredRoomTypeId)
        : submitted?.candidates.has(
            JSON.stringify([
              assignment.day,
              assignment.startMinute,
              assignment.roomId,
              assignment.roomName,
            ]),
          );
      if (
        !submitted ||
        returnedIds.has(assignment.id) ||
        !isValidCandidate(assignment) ||
        !isValidSelectedTeacher ||
        (selectedTeacherId !== null && typeof selectedTeacherId !== "string") ||
        !matchesSubmittedPlacement
      ) {
        return {
          success: false,
          error: "CP-SAT returned an unexpected assignment.",
        };
      }
      returnedIds.add(assignment.id);
      assignments.push({ ...assignment, teacherId: selectedTeacherId! });
    }

    return {
      success: true,
      status: body.status,
      assignments,
      stagedEntries: stagedEntries.map(
        ({ id, sectionCode, subjectId, durationMinutes }) => ({
          id,
          sectionCode,
          subjectId,
          durationMinutes,
        }),
      ),
      ...(typeof body.objective === "number" && Number.isFinite(body.objective)
        ? { objective: body.objective }
        : {}),
    };
  } catch (error) {
    console.warn("CP-SAT service request failed.", error);
    if (error instanceof Error && error.name === "TimeoutError") {
      return {
        success: false,
        error: `CP-SAT service request timed out after ${CP_SAT_REQUEST_TIMEOUT_MS / 1000} seconds.`,
      };
    }
    return { success: false, error: "CP-SAT service is unavailable." };
  } finally {
    try {
      await entryPersistence.delete(solverRequestId);
    } catch (error) {
      console.error("Failed to clean up staged CP-SAT entries:", error);
    }
  }
}

export async function getCpSatRecommendations(
  diagnosisContext: CpSatDiagnosisContext | undefined,
): Promise<CpSatRecommendations | undefined> {
  if (!diagnosisContext) return undefined;

  const payload = JSON.stringify({
    version: 1,
    diagnosisContext,
  });
  const compressedPayload = compressRequestPayload(payload);
  if (!compressedPayload) {
    return undefined;
  }

  const endpoint = process.env.CP_SAT_SOLVER_URL?.trim() || DEFAULT_SOLVER_URL;
  const token = process.env.CP_SAT_API_TOKEN?.trim();
  if (!token) return undefined;

  let diagnosisEndpoint: URL;
  try {
    const parsedEndpoint = new URL(endpoint);
    if (
      parsedEndpoint.protocol !== "https:" &&
      !(
        parsedEndpoint.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(parsedEndpoint.hostname)
      )
    ) {
      return undefined;
    }

    const solvePath = parsedEndpoint.pathname.replace(/\/+$/, "");
    const solvePathParts = solvePath.split("/");
    if (solvePathParts[solvePathParts.length - 1] === "solve") {
      solvePathParts[solvePathParts.length - 1] = "diagnose";
      parsedEndpoint.pathname = solvePathParts.join("/");
    } else {
      parsedEndpoint.pathname = `${solvePath}/diagnose`;
    }
    parsedEndpoint.search = "";
    parsedEndpoint.hash = "";
    diagnosisEndpoint = parsedEndpoint;
  } catch {
    return undefined;
  }

  try {
    const response = await fetch(diagnosisEndpoint, {
      method: "POST",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "Content-Encoding": "gzip",
        Authorization: `Bearer ${token}`,
      },
      body: compressedPayload,
      signal: AbortSignal.timeout(CP_SAT_DIAGNOSIS_TIMEOUT_MS),
    });
    const body = (await response.json().catch(() => null)) as {
      version?: unknown;
      recommendations?: unknown;
    } | null;
    if (!response.ok || body?.version !== 1) return undefined;
    return parseRecommendations(body.recommendations);
  } catch (error) {
    console.warn("CP-SAT recommendation request failed.", error);
    return undefined;
  }
}
