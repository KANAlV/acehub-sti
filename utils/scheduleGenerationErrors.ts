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
    normalizedMessage.includes("did not find a feasible schedule") ||
    normalizedMessage.includes("http 409")
  ) {
    return "The scheduler couldn't find a way to fit every class while respecting teacher availability and avoiding overlaps for teachers, sections, and rooms. It couldn't identify one specific class or rule as the cause. Check teacher availability, room requirements, and the selected classes, then try again.";
  }

  if (normalizedMessage.includes("timed out")) {
    return "The scheduling process took too long to find a complete timetable. Try generating fewer programs or classes at once, or contact your schedule administrator if this keeps happening.";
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
