export function formatCpSatEntryDiagnostic({
  sectionCode,
  courseCode,
  courseName,
  componentType,
  teacherName,
  availableCandidates,
  candidateCount,
  entryId,
}: {
  sectionCode: string;
  courseCode: string;
  courseName: string;
  componentType: string;
  teacherName: string;
  availableCandidates: number;
  candidateCount: number;
  entryId: string;
}): string {
  const meetingIndex = entryId.split("|").at(-1) || "0";
  const displayEntryId = `${sectionCode}|${courseCode}|${componentType.toUpperCase()}|${meetingIndex}`;
  return `${sectionCode}: ${courseCode} — ${courseName} (${componentType.toLowerCase()}; teacher: ${teacherName}; ${availableCandidates}/${candidateCount} candidate placements available; entry: ${displayEntryId})`;
}

export function getCpSatTeacherCapacityShortfallLines(
  error: unknown,
  getTeacherName: (teacherId: string) => string | undefined,
): string[] {
  const message =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : "";
  const shortfallPattern =
    /Teacher\s+([^\s:]+):\s*CAPACITY SHORTFALL\s*[—-]\s*(\d+) minutes are required, but the submitted candidates expose only (\d+) resource-minutes across (\d+) reachable half-hour cells/gi;
  const shortfallLinesByTeacher = new Map<string, string>();
  const formatMinutes = (minutes: number) =>
    `${minutes.toLocaleString("en-US")} minutes${minutes % 60 === 0 ? ` (${minutes / 60} hours)` : ""}`;

  for (const match of message.matchAll(shortfallPattern)) {
    const [
      ,
      teacherId,
      requiredMinutesValue,
      availableMinutesValue,
      cellCountValue,
    ] = match;
    const teacherName = getTeacherName(teacherId);
    const requiredMinutes = Number(requiredMinutesValue);
    const availableMinutes = Number(availableMinutesValue);
    const cellCount = Number(cellCountValue);
    shortfallLinesByTeacher.set(
      teacherId,
      `Teacher ${teacherName || teacherId} has an availability capacity shortfall: ${formatMinutes(requiredMinutes)} required, but only ${formatMinutes(availableMinutes)} are reachable across ${cellCount} half-hour cells.`,
    );
  }

  return [...shortfallLinesByTeacher.values()];
}

export function getFriendlyScheduleGenerationError(error: unknown): string {
  const message =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : "";
  const normalizedMessage = message.toLowerCase();
  const candidateIssueMatch = message.match(
    /No valid time and room options were found for (\d+) class meetings?\. Candidate issue counts: no teacher assigned=(\d+); missing teacher=(\d+); unavailable teacher time=(\d+); no compatible room=(\d+); other=(\d+)\./i,
  );

  if (candidateIssueMatch) {
    const [
      meetingCount,
      unassignedTeacherCount,
      missingTeacherCount,
      unavailableTimeCount,
      noRoomCount,
      otherCount,
    ] = candidateIssueMatch.slice(1).map(Number);
    const reasons: string[] = [];
    if (unassignedTeacherCount > 0) {
      reasons.push(
        `${unassignedTeacherCount} class meeting${unassignedTeacherCount === 1 ? " has" : "s have"} no teacher assigned`,
      );
    }
    if (missingTeacherCount > 0) {
      reasons.push(
        `${missingTeacherCount} assigned teacher${missingTeacherCount === 1 ? " could not" : "s could not"} be found in the teacher list`,
      );
    }
    if (unavailableTimeCount > 0) {
      reasons.push(
        `${unavailableTimeCount} class meeting${unavailableTimeCount === 1 ? " has" : "s have"} no time that fits the assigned teacher's availability`,
      );
    }
    if (noRoomCount > 0) {
      reasons.push(
        `${noRoomCount} class meeting${noRoomCount === 1 ? " has" : "s have"} no available room that meets its room requirements`,
      );
    }
    if (otherCount > 0) {
      reasons.push(
        `${otherCount} class meeting${otherCount === 1 ? " has" : "s have"} no time-and-room option under the selected scheduling rules`,
      );
    }

    return `We couldn't find a valid time and room for ${meetingCount} class meeting${meetingCount === 1 ? "" : "s"}. ${reasons.join("; ")}. Check teacher assignments and availability, and confirm rooms of the required type are available.`;
  }

  const candidateCountMatch = normalizedMessage.match(
    /could not create placement candidates for (\d+) required schedule entr(?:y|ies)/,
  );
  if (candidateCountMatch) {
    const count = Number(candidateCountMatch[1]);
    return `We couldn't find valid times and rooms for ${count} class meeting${count === 1 ? "" : "s"}. Check teacher availability and make sure rooms of the required type are available.`;
  }

  if (
    normalizedMessage.includes(
      "saved feasible solution failed independent hard-constraint validation",
    )
  ) {
    return "The solver found a feasible arrangement, but the final check detected a section, teacher, or room conflict. No schedule was returned; review the conflict details and retry.";
  }

  if (
    normalizedMessage.includes("search limit") ||
    normalizedMessage.includes("timed out")
  ) {
    return "The CP-SAT solver reached its search limit without finding a schedule. This result is inconclusive, not proof that the timetable is infeasible. Try again with fewer entries or a smaller candidate set.";
  }

  if (normalizedMessage.includes("generated scheduling model as invalid")) {
    return "The scheduler generated a model that CP-SAT could not validate. Please contact your schedule administrator.";
  }

  const capacityShortfallMatch = message.match(
    /CAPACITY SHORTFALL\s*[—-]\s*(\d+) minutes are required, but the submitted candidates expose only (\d+) resource-minutes across (\d+) reachable half-hour cells/i,
  );
  if (capacityShortfallMatch) {
    return "The submitted scheduling candidates cannot meet one or more teachers' availability capacity. See Constraint diagnosis for each affected teacher and their required versus reachable time.";
  }

  if (normalizedMessage.includes("did not find a feasible schedule")) {
    return "CP-SAT proved that no complete schedule fits the time and room candidates submitted while satisfying the active hard rules. The failure details show any successful rule-relaxation checks with concrete witness entries and times. If no single-rule relaxation succeeds, multiple rules may interact or required candidates may be missing; a relaxed witness is not a valid schedule.";
  }

  if (normalizedMessage.includes("http 409")) {
    return "The scheduling service returned a conflict response without a solver status. Check the failure details or contact your schedule administrator.";
  }

  if (
    normalizedMessage.includes("cp-sat service is unavailable") ||
    normalizedMessage.includes("service returned http 5")
  ) {
    return "The scheduling service is temporarily unavailable. Please try again in a few minutes; if it continues, contact your schedule administrator.";
  }

  if (normalizedMessage.includes("service returned http 4")) {
    return "The scheduling service couldn't process this request. Check the selected classes and schedule settings; if the problem continues, contact your schedule administrator.";
  }

  if (normalizedMessage.includes("no valid time and room options")) {
    return "We couldn't find a valid time and room for one or more classes. Check teacher availability and make sure rooms of the required type are available.";
  }

  if (normalizedMessage.includes("no longer active")) {
    return "The selected template includes a teacher who is no longer active. Update the teacher assignment or choose another teacher, then try again.";
  }

  const issueCounts = [
    {
      pattern: /(\d+)\s+required class components?\s+(?:are|is)\s+missing/i,
      describe: (count: number) =>
        `${count} class meeting${count === 1 ? "" : "s"} could not be scheduled`,
    },
    {
      pattern: /(\d+)\s+teacher time conflicts?/i,
      describe: (count: number) =>
        `${count} teacher time overlap${count === 1 ? " remains" : "s remain"}`,
    },
    {
      pattern: /(\d+)\s+section time conflicts?/i,
      describe: (count: number) =>
        `${count} section time overlap${count === 1 ? " remains" : "s remain"}`,
    },
    {
      pattern: /(\d+)\s+room time conflicts?/i,
      describe: (count: number) =>
        `${count} room time overlap${count === 1 ? " remains" : "s remain"}`,
    },
    {
      pattern: /(\d+)\s+class(?:es)?\s+(?:have|has) invalid time(?:s)?/i,
      describe: (count: number) =>
        `${count} class${count === 1 ? "" : "es"} has an invalid time`,
    },
    {
      pattern: /(\d+)\s+class(?:es)?\s+(?:have|has) no assigned teacher/i,
      describe: (count: number) =>
        `${count} class${count === 1 ? "" : "es"} need a teacher assignment`,
    },
  ];
  const issues = issueCounts.flatMap(({ pattern, describe }) => {
    const count = Number(normalizedMessage.match(pattern)?.[1] ?? 0);
    return count > 0 ? [describe(count)] : [];
  });

  if (issues.length > 0) {
    return `We couldn't finish the schedule: ${issues.join("; ")}. Review the selected curricula, teacher availability, and room/time options, then try again.`;
  }

  if (
    normalizedMessage.includes("no subjects match") ||
    normalizedMessage.includes("no subjects were found")
  ) {
    return "No subjects matched your curriculum, year/grade level, and term selections. Check those selections and try again.";
  }

  if (
    normalizedMessage.includes("subject requirements") ||
    normalizedMessage.includes("fetch subjects")
  ) {
    return "We couldn't load subject information for the selected curricula. Check your connection and try again.";
  }

  if (
    normalizedMessage.includes("program sections") ||
    normalizedMessage.includes("generate sections")
  ) {
    return "We couldn't create sections for the selected programs. Check that enrollment information is available for the selected year levels, then try again.";
  }

  if (
    normalizedMessage.includes("persist schedule") ||
    normalizedMessage.includes("save generated schedule") ||
    normalizedMessage.includes("database") ||
    normalizedMessage.includes("transaction")
  ) {
    return "The schedule couldn't be saved. Please try again; if the problem continues, contact your schedule administrator.";
  }

  if (normalizedMessage.includes("teacher")) {
    return "We couldn't complete automatic teacher assignment. Check teacher availability and qualifications, or try semi-auto generation.";
  }

  if (
    normalizedMessage.includes("schedule validation failed") ||
    normalizedMessage.includes("required class component") ||
    normalizedMessage.includes("could not place every") ||
    normalizedMessage.includes("incomplete schedule") ||
    normalizedMessage.includes("invalid assignment") ||
    normalizedMessage.includes("unexpected assignment")
  ) {
    return "We couldn't fit every class into the timetable without conflicts. Review the selected curricula, teacher availability, and room/time options, then try again.";
  }

  if (
    normalizedMessage.includes("cp_sat_solver_url") ||
    normalizedMessage.includes("cp-sat service url") ||
    normalizedMessage.includes("cp-sat request exceeds")
  ) {
    return "The scheduling service is not configured to handle this request. Please contact your schedule administrator.";
  }

  return "Schedule generation couldn't finish because of an unexpected problem. Please try again; if the problem continues, contact your schedule administrator.";
}

export function getScheduleGenerationErrorDetails(error: unknown): {
  summary: string;
  explanation: string;
  roomIssues: { reason: string; entry: string }[];
  entryIssues: string[];
  recommendationIssues: string[];
} {
  const message =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : "";
  const sectionPattern =
    /\n\n(Recommendations|Most constrained entries(?: \(showing \d+ of \d+\))?|CP-SAT entries evaluated(?: \(showing \d+ of \d+\))?|Subjects without a compatible room):\n/g;
  const sections: { name: string; start: number; end: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = sectionPattern.exec(message)) !== null) {
    sections.push({
      name: match[1],
      start: match.index + match[0].length,
      end: message.length,
    });
  }
  sections.forEach((section, index) => {
    const nextSection = sections[index + 1];
    if (nextSection)
      section.end = nextSection.start - nextSection.name.length - 4;
  });

  const sectionContent = (name: string) => {
    const section = sections.find(
      (item) => item.name === name || item.name.startsWith(name),
    );
    return section
      ? message
          .slice(section.start, section.end)
          .split("\n")
          .map((line) => line.replace(/^[-•]\s*/, "").trim())
          .filter(Boolean)
      : [];
  };
  const firstSectionStart = sections[0]
    ? message.lastIndexOf("\n\n", sections[0].start - 1)
    : -1;
  const explanationMessage =
    firstSectionStart < 0 ? message : message.slice(0, firstSectionStart);
  const recommendationIssues = sectionContent("Recommendations");
  const entryIssues = [
    ...sectionContent("Most constrained entries"),
    ...sectionContent("CP-SAT entries evaluated"),
  ];
  const roomIssues = sectionContent("Subjects without a compatible room").map(
    (issue) => {
      const reasonStart = issue.lastIndexOf(" (");
      if (reasonStart < 0 || !issue.endsWith(")")) {
        return {
          reason: "No compatible room meets the subject requirements",
          entry: issue,
        };
      }

      return {
        reason: issue.slice(reasonStart + 2, -1),
        entry: issue.slice(0, reasonStart),
      };
    },
  );

  return {
    summary: "Schedule generation failed.",
    explanation: getFriendlyScheduleGenerationError(explanationMessage),
    roomIssues,
    entryIssues,
    recommendationIssues,
  };
}
