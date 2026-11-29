export function getFriendlyScheduleGenerationError(error: unknown): string {
  const message =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : "";
  const normalizedMessage = message.toLowerCase();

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
    normalizedMessage.includes("could not place every")
  ) {
    return "We couldn't fit every class into the timetable without conflicts. Review the selected curricula, teacher availability, and room/time options, then try again.";
  }

  return "Schedule generation couldn't finish. Please try again; if the problem continues, contact your schedule administrator.";
}