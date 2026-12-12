"use server";

import type {
  CpSatPlacementCandidate,
  CpSatSchedulingEntry,
} from "@/utils/cpSatSchedule";
import type { TeacherAvailabilityWindow } from "@/utils/teacherAvailability";

export interface CpSatScheduleAssignment extends CpSatPlacementCandidate {
  id: string;
  teacherId: string | null;
}

export interface CpSatSolveResult {
  success: boolean;
  status?: "OPTIMAL" | "FEASIBLE" | "INFEASIBLE";
  assignments?: CpSatScheduleAssignment[];
  objective?: number;
  entryDiagnostics?: CpSatEntryDiagnostics;
  diagnosisContext?: CpSatDiagnosisContext;
  error?: string;
}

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
  teacherReassignment?: CpSatTeacherReassignmentRecommendation;
}

export interface CpSatDiagnosisContext {
  version: 1;
  entries: {
    id: string;
    sectionCode: string;
    subjectId: string;
    teacherId: string | null;
    teacherOptions?: string[];
    durationMinutes: number;
    sectionConflictGroups: string[];
    candidates: {
      day: string;
      startMinute: number;
      roomId: string | null;
      eligibleTeacherIds?: string[];
    }[];
  }[];
  teacherAvailability: CpSatTeacherAvailability;
  roomTypeByRoomId: Record<string, CpSatRoomTypeInfo>;
}

export type CpSatTeacherAvailability = Record<
  string,
  TeacherAvailabilityWindow[]
>;

const DEFAULT_SOLVER_URL = "https://cp-sat-acehub.vercel.app";
const CP_SAT_REQUEST_TIMEOUT_MS = 210_000;
const CP_SAT_DIAGNOSIS_TIMEOUT_MS = 60_000;
const MAX_ENTRIES = 1_000;
const MAX_CANDIDATES = 30_000;
const MAX_SECTION_CONFLICT_GROUPS = 64;
const MAX_SECTION_CONFLICT_GROUP_ID_LENGTH = 512;
const MAX_REQUEST_BYTES = 4 * 1024 * 1024;
const VALID_DAYS = new Set([
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
]);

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
    Array.isArray(context.roomTypeByRoomId)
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
      (entry.teacherOptions !== undefined &&
        !isValidTeacherOptions(entry.teacherOptions, entry.teacherId)) ||
      !Number.isInteger(entry.durationMinutes) ||
      entry.durationMinutes < 30 ||
      entry.durationMinutes > 240 ||
      entry.durationMinutes % 30 !== 0 ||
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
    roomTypeByRoomId,
  };
}

function parseRecommendations(
  value: unknown,
): CpSatRecommendations | undefined {
  if (!value || typeof value !== "object") return undefined;
  const recommendations = value as Partial<CpSatRecommendations>;
  if (
    typeof recommendations.status !== "string" ||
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

  return {
    status: recommendations.status,
    additionalRooms: recommendations.additionalRooms,
    ...(teacherReassignment ? { teacherReassignment } : {}),
  };
}

export async function solveScheduleWithCpSat(
  entries: CpSatSchedulingEntry[],
  teacherAvailability: CpSatTeacherAvailability = {},
  roomTypeByRoomId: Record<string, CpSatRoomTypeInfo> = {},
  options: { optimizeTeacherAssignments?: boolean } = {},
): Promise<CpSatSolveResult> {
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
          (candidate.eligibleTeacherIds === undefined ||
            candidate.eligibleTeacherIds.every((teacherId) =>
              candidateTeacherIds.has(teacherId),
            )) &&
          (candidate.teacherPenalties === undefined ||
            (Object.keys(candidate.teacherPenalties).length ===
              candidateTeacherIds.size &&
              Object.keys(candidate.teacherPenalties).every((teacherId) =>
                candidateTeacherIds.has(teacherId),
              ))),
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

  const payload = JSON.stringify({
    version: 1,
    entries,
    teacherAvailability,
    roomTypeByRoomId,
    ...(options.optimizeTeacherAssignments
      ? { optimizeTeacherAssignments: true }
      : {}),
  });
  if (Buffer.byteLength(payload, "utf8") > MAX_REQUEST_BYTES) {
    return {
      success: false,
      error: "The CP-SAT request exceeds the payload limit.",
    };
  }

  try {
    const response = await fetch(parsedEndpoint, {
      method: "POST",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: payload,
      signal: AbortSignal.timeout(CP_SAT_REQUEST_TIMEOUT_MS),
    });
    const body = (await response.json().catch(() => null)) as {
      version?: unknown;
      status?: unknown;
      assignments?: unknown;
      objective?: unknown;
      entryDiagnostics?: unknown;
      diagnosisContext?: unknown;
    } | null;
    if (
      response.status === 409 &&
      body?.version === 1 &&
      body.status === "INFEASIBLE"
    ) {
      return {
        success: false,
        status: "INFEASIBLE",
        error: "CP-SAT did not find a feasible schedule.",
        entryDiagnostics: parseEntryDiagnostics(body.entryDiagnostics),
        diagnosisContext: parseDiagnosisContext(body.diagnosisContext),
      };
    }
    if (!response.ok || !body || body.version !== 1) {
      return {
        success: false,
        error: `CP-SAT service returned HTTP ${response.status}.`,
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

    const submittedEntries = new Map(
      entries.map((entry) => [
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
      if (
        !submitted ||
        returnedIds.has(assignment.id) ||
        !isValidCandidate(assignment) ||
        !isValidSelectedTeacher ||
        (selectedTeacherId !== null && typeof selectedTeacherId !== "string") ||
        !submitted.candidates.has(
          JSON.stringify([
            assignment.day,
            assignment.startMinute,
            assignment.roomId,
            assignment.roomName,
          ]),
        )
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
  if (Buffer.byteLength(payload, "utf8") > MAX_REQUEST_BYTES) {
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
        Authorization: `Bearer ${token}`,
      },
      body: payload,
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
