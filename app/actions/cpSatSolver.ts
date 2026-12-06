"use server";

import type {
  CpSatPlacementCandidate,
  CpSatSchedulingEntry,
} from "@/utils/cpSatSchedule";
import type { TeacherAvailabilityWindow } from "@/utils/teacherAvailability";

export interface CpSatScheduleAssignment extends CpSatPlacementCandidate {
  id: string;
}

export interface CpSatSolveResult {
  success: boolean;
  status?: "OPTIMAL" | "FEASIBLE";
  assignments?: CpSatScheduleAssignment[];
  error?: string;
}

export type CpSatTeacherAvailability = Record<
  string,
  TeacherAvailabilityWindow[]
>;

const DEFAULT_SOLVER_URL = "http://cp-sat-acehub.vercel.app";
const CP_SAT_REQUEST_TIMEOUT_MS = 210_000;
const MAX_ENTRIES = 1_000;
const MAX_CANDIDATES = 30_000;
const MAX_REQUEST_BYTES = 3 * 1024 * 1024;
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
    placement.penalty! <= 1_000_000
  );
}

export async function solveScheduleWithCpSat(
  entries: CpSatSchedulingEntry[],
  teacherAvailability: CpSatTeacherAvailability = {},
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
      (entry.teacherId !== null &&
        (typeof entry.teacherId !== "string" ||
          !entry.teacherId ||
          entry.teacherId.length > 128)) ||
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
          candidate.startMinute + entry.durationMinutes <= 22 * 60,
      )
    ) {
      return {
        success: false,
        error: "The CP-SAT request contains invalid entries.",
      };
    }
    ids.add(entry.id);
    if (entry.teacherId) teacherIds.add(entry.teacherId);
    totalCandidates += entry.candidates.length;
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

  const payload = JSON.stringify({ version: 1, entries, teacherAvailability });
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
    } | null;
    if (
      response.status === 409 &&
      body?.version === 1 &&
      body.status === "INFEASIBLE"
    ) {
      return {
        success: false,
        error: "CP-SAT did not find a feasible schedule.",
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

    const submittedCandidates = new Map(
      entries.map((entry) => [
        entry.id,
        new Set(
          entry.candidates.map((candidate) =>
            JSON.stringify([
              candidate.day,
              candidate.startMinute,
              candidate.roomId,
              candidate.roomName,
            ]),
          ),
        ),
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
      const candidates = submittedCandidates.get(assignment.id);
      if (
        !candidates ||
        returnedIds.has(assignment.id) ||
        !isValidCandidate(assignment) ||
        !candidates.has(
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
      assignments.push(assignment);
    }

    return {
      success: true,
      status: body.status,
      assignments,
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
