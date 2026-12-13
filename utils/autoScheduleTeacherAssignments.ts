export interface SectionSubjectOffering<Subject> {
  key: string;
  sectionCode: string;
  subject: Subject;
}

interface TeacherScheduleMeeting {
  day: string;
  startTime: string;
  endTime: string;
  teacherId?: string | null;
}

export interface TeacherOfferingMatchCandidate {
  teacherId: string;
  matchTier: number;
  scheduleRank?: number;
  preferenceScore?: number;
}

export interface TeacherOfferingForMatching {
  key: string;
  units: number;
  meetings?: readonly TeacherScheduleMeeting[];
  candidates: readonly TeacherOfferingMatchCandidate[];
}

export interface TeacherLoadCapacity {
  teacherId: string;
  maxLoad: number;
}

export interface TeacherOfferingMatchingResult {
  assignments: Map<string, string>;
  loads: Map<string, number>;
  unassignedOfferingKeys: string[];
  unusedTeacherIds: string[];
  reassignmentSearchNodes: number;
}

interface MatchingState {
  assignments: Map<string, string>;
  loads: Map<string, number>;
  assignmentCounts: Map<string, number>;
}

interface MatchingSearchBudget {
  remaining: number;
  explored: number;
}

function parseScheduleTime(value: string): number | null {
  const match = value.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;

  return hours * 60 + minutes;
}

export function getSectionSubjectOfferingKey(
  sectionCode: string,
  subjectId: string,
): string {
  return `${sectionCode}|${subjectId}`;
}

export function getSectionSubjectOfferings<
  Subject extends { subject_id: string },
>(
  assignments: Array<{ sectionCode: string; subjects: Subject[] }>,
): SectionSubjectOffering<Subject>[] {
  const offerings = new Map<string, SectionSubjectOffering<Subject>>();

  for (const assignment of assignments) {
    for (const subject of assignment.subjects) {
      const key = getSectionSubjectOfferingKey(
        assignment.sectionCode,
        subject.subject_id,
      );
      if (!offerings.has(key)) {
        offerings.set(key, {
          key,
          sectionCode: assignment.sectionCode,
          subject,
        });
      }
    }
  }

  return [...offerings.values()];
}

export function rankTeachersByScheduleConflicts<
  Teacher extends { teacher_id: string },
>(
  teachers: readonly Teacher[],
  offeringMeetings: readonly TeacherScheduleMeeting[],
  assignedMeetings: readonly TeacherScheduleMeeting[],
): Teacher[] {
  return teachers
    .map((teacher, index) => {
      const teacherMeetings = assignedMeetings.filter(
        (meeting) => meeting.teacherId === teacher.teacher_id,
      );
      let conflicts = 0;

      for (const offeringMeeting of offeringMeetings) {
        const start = parseScheduleTime(offeringMeeting.startTime);
        const end = parseScheduleTime(offeringMeeting.endTime);
        if (start === null || end === null || end <= start) continue;

        for (const assignedMeeting of teacherMeetings) {
          if (
            offeringMeeting.day.trim().toLowerCase() !==
            assignedMeeting.day.trim().toLowerCase()
          ) {
            continue;
          }

          const assignedStart = parseScheduleTime(assignedMeeting.startTime);
          const assignedEnd = parseScheduleTime(assignedMeeting.endTime);
          if (
            assignedStart !== null &&
            assignedEnd !== null &&
            start < assignedEnd &&
            assignedStart < end
          ) {
            conflicts++;
          }
        }
      }

      return { teacher, index, conflicts };
    })
    .sort(
      (first, second) =>
        first.conflicts - second.conflicts || first.index - second.index,
    )
    .map(({ teacher }) => teacher);
}

function cloneMatchingState(state: MatchingState): MatchingState {
  return {
    assignments: new Map(state.assignments),
    loads: new Map(state.loads),
    assignmentCounts: new Map(state.assignmentCounts),
  };
}

function updateMatchingAssignment(
  state: MatchingState,
  offering: TeacherOfferingForMatching,
  teacherId: string | null,
): void {
  const previousTeacherId = state.assignments.get(offering.key);
  if (previousTeacherId) {
    state.assignments.delete(offering.key);
    state.loads.set(
      previousTeacherId,
      (state.loads.get(previousTeacherId) ?? 0) - offering.units,
    );
    state.assignmentCounts.set(
      previousTeacherId,
      (state.assignmentCounts.get(previousTeacherId) ?? 0) - 1,
    );
  }

  if (!teacherId) return;

  state.assignments.set(offering.key, teacherId);
  state.loads.set(
    teacherId,
    (state.loads.get(teacherId) ?? 0) + offering.units,
  );
  state.assignmentCounts.set(
    teacherId,
    (state.assignmentCounts.get(teacherId) ?? 0) + 1,
  );
}

function getTeacherScheduleConflictCount(
  offering: TeacherOfferingForMatching,
  teacherId: string,
  state: MatchingState,
  offeringsByKey: ReadonlyMap<string, TeacherOfferingForMatching>,
): number {
  let conflicts = 0;
  for (const [assignedOfferingKey, assignedTeacherId] of state.assignments) {
    if (
      assignedTeacherId !== teacherId ||
      assignedOfferingKey === offering.key
    ) {
      continue;
    }

    const assignedOffering = offeringsByKey.get(assignedOfferingKey);
    if (!assignedOffering) continue;

    for (const offeringMeeting of offering.meetings ?? []) {
      const start = parseScheduleTime(offeringMeeting.startTime);
      const end = parseScheduleTime(offeringMeeting.endTime);
      if (start === null || end === null || end <= start) continue;

      for (const assignedMeeting of assignedOffering.meetings ?? []) {
        if (
          offeringMeeting.day.trim().toLowerCase() !==
          assignedMeeting.day.trim().toLowerCase()
        ) {
          continue;
        }

        const assignedStart = parseScheduleTime(assignedMeeting.startTime);
        const assignedEnd = parseScheduleTime(assignedMeeting.endTime);
        if (
          assignedStart !== null &&
          assignedEnd !== null &&
          start < assignedEnd &&
          assignedStart < end
        ) {
          conflicts++;
        }
      }
    }
  }

  return conflicts;
}

function getRankedOfferingCandidates(
  offering: TeacherOfferingForMatching,
  state: MatchingState,
  offeringsByKey: ReadonlyMap<string, TeacherOfferingForMatching>,
  excludedTeacherIds: ReadonlySet<string> = new Set(),
): TeacherOfferingMatchCandidate[] {
  return offering.candidates
    .map((candidate, index) => ({
      candidate,
      index,
      conflicts: getTeacherScheduleConflictCount(
        offering,
        candidate.teacherId,
        state,
        offeringsByKey,
      ),
    }))
    .filter(
      ({ candidate, conflicts }) =>
        conflicts === 0 && !excludedTeacherIds.has(candidate.teacherId),
    )
    .sort(
      (first, second) =>
        first.candidate.matchTier - second.candidate.matchTier ||
        first.conflicts - second.conflicts ||
        Number(
          (state.assignmentCounts.get(first.candidate.teacherId) ?? 0) > 0,
        ) -
          Number(
            (state.assignmentCounts.get(second.candidate.teacherId) ?? 0) > 0,
          ) ||
        (second.candidate.preferenceScore ?? 0) -
          (first.candidate.preferenceScore ?? 0) ||
        (first.candidate.scheduleRank ?? first.index) -
          (second.candidate.scheduleRank ?? second.index) ||
        first.index - second.index,
    )
    .map(({ candidate }) => candidate);
}

/**
 * Improves a greedy offering-to-teacher match by resolving constrained offerings
 * first, relocating assigned offerings when capacity is tight, then using
 * reassignment chains to avoid leaving eligible teachers idle.
 */
export function optimizeTeacherOfferingAssignments(
  offerings: readonly TeacherOfferingForMatching[],
  capacities: readonly TeacherLoadCapacity[],
  initialAssignments: ReadonlyMap<string, string> = new Map(),
): TeacherOfferingMatchingResult {
  const offeringsByKey = new Map(
    offerings.map((offering) => [offering.key, offering]),
  );
  const capacityByTeacher = new Map(
    capacities.map(({ teacherId, maxLoad }) => [teacherId, maxLoad]),
  );
  const state: MatchingState = {
    assignments: new Map(),
    loads: new Map(capacities.map(({ teacherId }) => [teacherId, 0])),
    assignmentCounts: new Map(
      capacities.map(({ teacherId }) => [teacherId, 0]),
    ),
  };

  for (const offering of offerings) {
    const initialTeacherId = initialAssignments.get(offering.key);
    if (
      !initialTeacherId ||
      !capacityByTeacher.has(initialTeacherId) ||
      !offering.candidates.some(
        (candidate) => candidate.teacherId === initialTeacherId,
      )
    ) {
      continue;
    }

    const maxLoad = capacityByTeacher.get(initialTeacherId) ?? 0;
    if (
      (state.loads.get(initialTeacherId) ?? 0) + offering.units >
        maxLoad + 1e-6 ||
      getTeacherScheduleConflictCount(
        offering,
        initialTeacherId,
        state,
        offeringsByKey,
      ) > 0
    ) {
      continue;
    }

    updateMatchingAssignment(state, offering, initialTeacherId);
  }

  const getBestTierCandidateCount = (offering: TeacherOfferingForMatching) => {
    const candidateTiers = offering.candidates.map(
      ({ matchTier }) => matchTier,
    );
    const bestTier = candidateTiers.length
      ? Math.min(...candidateTiers)
      : Infinity;
    return offering.candidates.filter(({ matchTier }) => matchTier === bestTier)
      .length;
  };

  const searchBudget: MatchingSearchBudget = {
    remaining: Math.max(1000, Math.min(30000, offerings.length * 100)),
    explored: 0,
  };

  function tryAssignOffering(
    offering: TeacherOfferingForMatching,
    currentState: MatchingState,
    excludedTeacherIds: ReadonlySet<string>,
    visitedOfferingKeys: ReadonlySet<string>,
    depth: number,
  ): MatchingState | null {
    if (
      searchBudget.remaining <= 0 ||
      depth < 0 ||
      visitedOfferingKeys.has(offering.key)
    ) {
      return null;
    }
    searchBudget.remaining--;
    searchBudget.explored++;

    const baseState = cloneMatchingState(currentState);
    updateMatchingAssignment(baseState, offering, null);
    const nextVisitedOfferingKeys = new Set(visitedOfferingKeys);
    nextVisitedOfferingKeys.add(offering.key);

    const candidates = getRankedOfferingCandidates(
      offering,
      baseState,
      offeringsByKey,
      excludedTeacherIds,
    );

    for (const candidate of candidates) {
      const candidateCapacity = capacityByTeacher.get(candidate.teacherId) ?? 0;
      if (offering.units > candidateCapacity + 1e-6) continue;

      const candidateState = cloneMatchingState(baseState);
      const readyState = freeTeacherCapacity(
        candidate.teacherId,
        offering.units,
        candidateState,
        nextVisitedOfferingKeys,
        new Set(excludedTeacherIds),
        depth,
      );
      if (!readyState) continue;

      updateMatchingAssignment(readyState, offering, candidate.teacherId);
      return readyState;
    }

    return null;
  }

  function freeTeacherCapacity(
    teacherId: string,
    requiredUnits: number,
    currentState: MatchingState,
    visitedOfferingKeys: ReadonlySet<string>,
    excludedTeacherIds: ReadonlySet<string>,
    depth: number,
  ): MatchingState | null {
    const maxLoad = capacityByTeacher.get(teacherId) ?? 0;
    if (
      maxLoad - (currentState.loads.get(teacherId) ?? 0) >=
      requiredUnits - 1e-6
    ) {
      return currentState;
    }
    if (depth <= 0 || searchBudget.remaining <= 0) return null;

    const blockers = [...currentState.assignments.entries()]
      .filter(([, assignedTeacherId]) => assignedTeacherId === teacherId)
      .map(([offeringKey]) => offeringsByKey.get(offeringKey))
      .filter(
        (blocker): blocker is TeacherOfferingForMatching =>
          blocker !== undefined && !visitedOfferingKeys.has(blocker.key),
      )
      .sort((first, second) => {
        const firstAlternatives = first.candidates.filter(
          ({ teacherId: candidateTeacherId }) =>
            candidateTeacherId !== teacherId,
        ).length;
        const secondAlternatives = second.candidates.filter(
          ({ teacherId: candidateTeacherId }) =>
            candidateTeacherId !== teacherId,
        ).length;
        return (
          secondAlternatives - firstAlternatives || first.units - second.units
        );
      });

    for (const blocker of blockers) {
      if (searchBudget.remaining <= 0) break;

      const blockerState = cloneMatchingState(currentState);
      updateMatchingAssignment(blockerState, blocker, null);
      const forbiddenTeachers = new Set(excludedTeacherIds);
      forbiddenTeachers.add(teacherId);
      const relocatedState = tryAssignOffering(
        blocker,
        blockerState,
        forbiddenTeachers,
        visitedOfferingKeys,
        depth - 1,
      );
      if (!relocatedState) continue;

      const readyState = freeTeacherCapacity(
        teacherId,
        requiredUnits,
        relocatedState,
        new Set([...visitedOfferingKeys, blocker.key]),
        excludedTeacherIds,
        depth - 1,
      );
      if (readyState) return readyState;
    }

    return null;
  }

  const offeringsToPlace = [...offerings]
    .filter((offering) => !state.assignments.has(offering.key))
    .sort(
      (first, second) =>
        getBestTierCandidateCount(first) - getBestTierCandidateCount(second) ||
        Math.min(
          ...first.candidates.map(({ matchTier }) => matchTier),
          Infinity,
        ) -
          Math.min(
            ...second.candidates.map(({ matchTier }) => matchTier),
            Infinity,
          ) ||
        first.candidates.length - second.candidates.length ||
        second.units - first.units,
    );

  const maxSearchDepth = Math.min(12, Math.max(1, capacities.length));
  for (const offering of offeringsToPlace) {
    const improvedState = tryAssignOffering(
      offering,
      state,
      new Set(),
      new Set(),
      maxSearchDepth,
    );
    if (improvedState) {
      state.assignments = improvedState.assignments;
      state.loads = improvedState.loads;
      state.assignmentCounts = improvedState.assignmentCounts;
    }
  }

  function activateTeacher(
    teacherId: string,
    currentState: MatchingState,
    visitedTeacherIds: ReadonlySet<string>,
    visitedOfferingKeys: ReadonlySet<string>,
  ): MatchingState | null {
    if ((currentState.assignmentCounts.get(teacherId) ?? 0) > 0) {
      return currentState;
    }
    if (visitedTeacherIds.has(teacherId)) return null;

    const teacherCapacity = capacityByTeacher.get(teacherId) ?? 0;
    const possibleOfferings = offerings
      .filter(
        (offering) =>
          !visitedOfferingKeys.has(offering.key) &&
          offering.units <= teacherCapacity + 1e-6 &&
          offering.candidates.some(
            (candidate) => candidate.teacherId === teacherId,
          ) &&
          getTeacherScheduleConflictCount(
            offering,
            teacherId,
            currentState,
            offeringsByKey,
          ) === 0,
      )
      .sort((first, second) => {
        const firstCandidate = first.candidates.find(
          (candidate) => candidate.teacherId === teacherId,
        )!;
        const secondCandidate = second.candidates.find(
          (candidate) => candidate.teacherId === teacherId,
        )!;
        const firstOwner = currentState.assignments.get(first.key);
        const secondOwner = currentState.assignments.get(second.key);
        const firstOwnerCount = firstOwner
          ? (currentState.assignmentCounts.get(firstOwner) ?? 0)
          : Infinity;
        const secondOwnerCount = secondOwner
          ? (currentState.assignmentCounts.get(secondOwner) ?? 0)
          : Infinity;
        const firstConflictCount = getTeacherScheduleConflictCount(
          first,
          teacherId,
          currentState,
          offeringsByKey,
        );
        const secondConflictCount = getTeacherScheduleConflictCount(
          second,
          teacherId,
          currentState,
          offeringsByKey,
        );

        return (
          Number(firstOwnerCount <= 1) - Number(secondOwnerCount <= 1) ||
          firstCandidate.matchTier - secondCandidate.matchTier ||
          firstConflictCount - secondConflictCount ||
          (firstCandidate.scheduleRank ?? 0) -
            (secondCandidate.scheduleRank ?? 0) ||
          first.units - second.units
        );
      });

    const nextVisitedTeacherIds = new Set(visitedTeacherIds);
    nextVisitedTeacherIds.add(teacherId);

    for (const offering of possibleOfferings) {
      const candidateState = cloneMatchingState(currentState);
      const previousTeacherId = candidateState.assignments.get(offering.key);
      if (previousTeacherId === teacherId) continue;
      updateMatchingAssignment(candidateState, offering, teacherId);

      if (!previousTeacherId) return candidateState;
      if ((candidateState.assignmentCounts.get(previousTeacherId) ?? 0) > 0) {
        return candidateState;
      }

      const nextVisitedOfferingKeys = new Set(visitedOfferingKeys);
      nextVisitedOfferingKeys.add(offering.key);
      const completedState = activateTeacher(
        previousTeacherId,
        candidateState,
        nextVisitedTeacherIds,
        nextVisitedOfferingKeys,
      );
      if (completedState) return completedState;
    }

    return null;
  }

  const teacherIdsByScarcity = capacities
    .map(({ teacherId }) => ({
      teacherId,
      candidateOfferingCount: offerings.filter((offering) =>
        offering.candidates.some(
          (candidate) => candidate.teacherId === teacherId,
        ),
      ).length,
    }))
    .sort(
      (first, second) =>
        first.candidateOfferingCount - second.candidateOfferingCount,
    );

  for (const { teacherId } of teacherIdsByScarcity) {
    if ((state.assignmentCounts.get(teacherId) ?? 0) > 0) continue;
    const improvedState = activateTeacher(
      teacherId,
      state,
      new Set(),
      new Set(),
    );
    if (improvedState) {
      state.assignments = improvedState.assignments;
      state.loads = improvedState.loads;
      state.assignmentCounts = improvedState.assignmentCounts;
    }
  }

  return {
    assignments: state.assignments,
    loads: state.loads,
    unassignedOfferingKeys: offerings
      .filter((offering) => !state.assignments.has(offering.key))
      .map(({ key }) => key),
    unusedTeacherIds: capacities
      .filter(
        ({ teacherId }) => (state.assignmentCounts.get(teacherId) ?? 0) === 0,
      )
      .map(({ teacherId }) => teacherId),
    reassignmentSearchNodes: searchBudget.explored,
  };
}
