import type {
  AffectedClassPlan,
  AvailabilitySlot,
  ConflictCheckResult,
  Faculty,
  ParsedDisruption,
  ReplacementCandidate,
  ReschedulingPlan,
  Room,
  TimetableEntry,
  UnavailableConstraint,
} from '../src/types';

export const DAY_START_MINUTES = 10 * 60; // 10:00
export const DAY_END_MINUTES = 13 * 60;   // 13:00
export const STANDARD_SLOTS: Array<{ startTime: string; endTime: string; label: string }> = [
  { startTime: '10:00', endTime: '11:00', label: '10–11' },
  { startTime: '11:00', endTime: '12:00', label: '11–12' },
  { startTime: '12:00', endTime: '13:00', label: '12–1' },
];

export function parseTimeToMinutes(value: string): number {
  const normalized = value.trim().toLowerCase();
  if (normalized === 'start_of_day') return DAY_START_MINUTES;
  if (normalized === 'end_of_day') return DAY_END_MINUTES;

  const match24 = normalized.match(/^(\d{1,2}):(\d{2})$/);
  if (match24) {
    const h = Number(match24[1]);
    const m = Number(match24[2]);
    // Academic college schedule context: hours 1..6 without suffix refer to PM (13:00..18:00)
    const adjustedH = h >= 1 && h <= 6 ? h + 12 : h;
    return adjustedH * 60 + m;
  }

  const match12 = normalized.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (match12) {
    let h = Number(match12[1]);
    const m = Number(match12[2] ?? '0');
    const suffix = match12[3];
    if (suffix === 'pm' && h < 12) h += 12;
    else if (suffix === 'am' && h === 12) h = 0;
    else if (!suffix && h >= 1 && h <= 6) h += 12;
    return h * 60 + m;
  }

  return -1;
}

export function formatMinutesTo24h(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatTime12h(time24: string): string {
  const mins = parseTimeToMinutes(time24);
  if (mins < 0) return time24;
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function formatRangeShort(startTime: string, endTime: string): string {
  const s = parseTimeToMinutes(startTime);
  const e = parseTimeToMinutes(endTime);
  if (s < 0 || e < 0) return `${startTime}–${endTime}`;
  const sh = Math.floor(s / 60) % 12 || 12;
  const eh = Math.floor(e / 60) % 12 || 12;
  return `${sh}–${eh}`;
}

export function formatRange12h(startTime: string, endTime: string): string {
  return `${formatTime12h(startTime)} to ${formatTime12h(endTime)}`;
}

export function rangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  const s1 = parseTimeToMinutes(aStart);
  const e1 = parseTimeToMinutes(aEnd);
  const s2 = parseTimeToMinutes(bStart);
  const e2 = parseTimeToMinutes(bEnd);
  if (s1 < 0 || e1 < 0 || s2 < 0 || e2 < 0) return false;
  return s1 < e2 && s2 < e1;
}

function coversInterval(
  slotStart: string,
  slotEnd: string,
  reqStart: string,
  reqEnd: string,
): boolean {
  const ss = parseTimeToMinutes(slotStart);
  const se = parseTimeToMinutes(slotEnd);
  const rs = parseTimeToMinutes(reqStart);
  const re = parseTimeToMinutes(reqEnd);
  if (ss < 0 || se < 0 || rs < 0 || re < 0) return false;
  return ss <= rs && se >= re;
}

function normalizeName(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b(prof\.?|professor|dr\.?|mr\.?|mrs\.?|ms\.?|sir|madam|ma'am|mam|faculty|teacher)\b/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function resolveResourceFromParsed(
  parsed: ParsedDisruption,
  faculty: Faculty[],
  rooms: Room[],
): { id: string; name: string; type: 'faculty' | 'room' | 'lab' } | null {
  const query = normalizeName(parsed.resource);
  if (!query) return null;

  if (parsed.resourceType === 'faculty') {
    const exact = faculty.find(
      (f) => normalizeName(f.name) === query || normalizeName(f.displayName) === query,
    );
    if (exact) return { id: exact.id, name: exact.name, type: 'faculty' };
    const partial = faculty.find(
      (f) =>
        normalizeName(f.name).includes(query) ||
        query.includes(normalizeName(f.name)) ||
        normalizeName(f.displayName).includes(query),
    );
    if (partial) return { id: partial.id, name: partial.name, type: 'faculty' };
  } else {
    const exactRoom = rooms.find(
      (r) =>
        normalizeName(r.name) === query ||
        normalizeName(r.name).replace('room ', '') === query.replace('room ', ''),
    );
    if (exactRoom) {
      return {
        id: exactRoom.id,
        name: exactRoom.name,
        type: exactRoom.type === 'lab' ? 'lab' : 'room',
      };
    }
    const partialRoom = rooms.find((r) => {
      const rn = normalizeName(r.name);
      return rn.includes(query) || query.includes(rn);
    });
    if (partialRoom) {
      return {
        id: partialRoom.id,
        name: partialRoom.name,
        type: partialRoom.type === 'lab' ? 'lab' : 'room',
      };
    }
  }

  // Cross-type fallback in case parser picked 'room' for 'lab' or vice versa
  const anyRoom = rooms.find((r) => {
    const rn = normalizeName(r.name);
    return rn === query || rn.includes(query) || query.includes(rn);
  });
  if (anyRoom) {
    return { id: anyRoom.id, name: anyRoom.name, type: anyRoom.type === 'lab' ? 'lab' : 'room' };
  }

  const anyFaculty = faculty.find((f) => {
    const fn = normalizeName(f.name);
    return fn === query || fn.includes(query) || query.includes(fn);
  });
  if (anyFaculty) {
    return { id: anyFaculty.id, name: anyFaculty.name, type: 'faculty' };
  }

  return null;
}

export function getResourceFreeWindowsLabel(
  resourceId: string,
  resourceType: 'faculty' | 'room',
  availability: AvailabilitySlot[],
): string {
  const slots = availability
    .filter((s) => s.resourceId === resourceId && s.resourceType === resourceType && s.isFree)
    .sort((a, b) => parseTimeToMinutes(a.startTime) - parseTimeToMinutes(b.startTime));

  if (slots.length === 0) return 'No recorded free period';
  return slots.map((s) => `${formatRangeShort(s.startTime, s.endTime)}`).join(', ');
}

/**
 * Checks whether a faculty member is explicitly available during [startTime, endTime]
 * and has no overlapping scheduled class or active unavailability constraint.
 */
export function checkFacultyAvailability(params: {
  facultyId: string;
  startTime: string;
  endTime: string;
  timetable: TimetableEntry[];
  availability: AvailabilitySlot[];
  unavailableConstraints: UnavailableConstraint[];
  excludeEntryId?: string;
}): { available: boolean; reason: string; hasConflict: boolean } {
  const {
    facultyId,
    startTime,
    endTime,
    timetable,
    availability,
    unavailableConstraints,
    excludeEntryId,
  } = params;

  const activeLeave = unavailableConstraints.find(
    (c) =>
      c.resourceType === 'faculty' &&
      c.resourceId === facultyId &&
      rangesOverlap(c.unavailableFrom, c.unavailableUntil, startTime, endTime),
  );
  if (activeLeave) {
    return {
      available: false,
      hasConflict: false,
      reason: `Unavailable (${activeLeave.reason}, ${formatRangeShort(
        activeLeave.unavailableFrom,
        activeLeave.unavailableUntil,
      )})`,
    };
  }

  const clash = timetable.find(
    (e) =>
      e.id !== excludeEntryId &&
      e.facultyId === facultyId &&
      rangesOverlap(e.startTime, e.endTime, startTime, endTime),
  );
  if (clash) {
    return {
      available: false,
      hasConflict: true,
      reason: `Already assigned to ${clash.className} ${clash.subjectName} (${formatRangeShort(
        clash.startTime,
        clash.endTime,
      )})`,
    };
  }

  const explicitlyFree = availability.some(
    (slot) =>
      slot.resourceType === 'faculty' &&
      slot.resourceId === facultyId &&
      slot.isFree &&
      coversInterval(slot.startTime, slot.endTime, startTime, endTime),
  );

  // Also treat a faculty member's own vacated original slot as available if they are being checked
  // for their own time-shifted class — handled cleanly because we pass excludeEntryId and only
  // mark explicit free slots in availability table.
  if (!explicitlyFree) {
    const windowLabel = getResourceFreeWindowsLabel(facultyId, 'faculty', availability);
    return {
      available: false,
      hasConflict: false,
      reason: `Not free during ${formatRangeShort(startTime, endTime)} (free: ${windowLabel})`,
    };
  }

  return {
    available: true,
    hasConflict: false,
    reason: `Free during ${formatRangeShort(startTime, endTime)} with no faculty conflict`,
  };
}

/**
 * Checks whether a classroom or laboratory is explicitly available during [startTime, endTime],
 * matches the required room type (labs MUST use labs), and has no overlapping booking.
 */
export function checkRoomAvailability(params: {
  room: Room;
  requiredType: 'classroom' | 'lab';
  startTime: string;
  endTime: string;
  timetable: TimetableEntry[];
  availability: AvailabilitySlot[];
  unavailableConstraints: UnavailableConstraint[];
  excludeEntryId?: string;
}): { available: boolean; reason: string; hasConflict: boolean; roomTypeMismatch: boolean } {
  const {
    room,
    requiredType,
    startTime,
    endTime,
    timetable,
    availability,
    unavailableConstraints,
    excludeEntryId,
  } = params;

  if (requiredType === 'lab' && room.type !== 'lab') {
    return {
      available: false,
      hasConflict: false,
      roomTypeMismatch: true,
      reason: `${room.name} is a classroom, not a laboratory. Lab sessions require a lab.`,
    };
  }

  const activeOutage = unavailableConstraints.find(
    (c) =>
      (c.resourceType === 'room' || c.resourceType === 'lab') &&
      c.resourceId === room.id &&
      rangesOverlap(c.unavailableFrom, c.unavailableUntil, startTime, endTime),
  );
  if (activeOutage) {
    return {
      available: false,
      hasConflict: false,
      roomTypeMismatch: false,
      reason: `Unavailable (${activeOutage.reason}, ${formatRangeShort(
        activeOutage.unavailableFrom,
        activeOutage.unavailableUntil,
      )})`,
    };
  }

  const clash = timetable.find(
    (e) =>
      e.id !== excludeEntryId &&
      e.roomId === room.id &&
      rangesOverlap(e.startTime, e.endTime, startTime, endTime),
  );
  if (clash) {
    return {
      available: false,
      hasConflict: true,
      roomTypeMismatch: false,
      reason: `Occupied by ${clash.className} ${clash.subjectName} (${formatRangeShort(
        clash.startTime,
        clash.endTime,
      )})`,
    };
  }

  const explicitlyFree = availability.some(
    (slot) =>
      slot.resourceType === 'room' &&
      slot.resourceId === room.id &&
      slot.isFree &&
      coversInterval(slot.startTime, slot.endTime, startTime, endTime),
  );

  if (!explicitlyFree) {
    const windowLabel = getResourceFreeWindowsLabel(room.id, 'room', availability);
    return {
      available: false,
      hasConflict: false,
      roomTypeMismatch: false,
      reason: `Not available during ${formatRangeShort(startTime, endTime)} (available only: ${windowLabel})`,
    };
  }

  return {
    available: true,
    hasConflict: false,
    roomTypeMismatch: false,
    reason: `Free during ${formatRangeShort(startTime, endTime)} with no room conflict`,
  };
}

/**
 * Checks whether a student class (e.g., SY-A) already has another lecture in [startTime, endTime].
 */
export function checkClassConflict(params: {
  classId: string;
  startTime: string;
  endTime: string;
  timetable: TimetableEntry[];
  excludeEntryId?: string;
}): { hasConflict: boolean; reason: string | null } {
  const clash = params.timetable.find(
    (e) =>
      e.id !== params.excludeEntryId &&
      e.classId === params.classId &&
      rangesOverlap(e.startTime, e.endTime, params.startTime, params.endTime),
  );
  if (clash) {
    return {
      hasConflict: true,
      reason: `${clash.className} already has ${clash.subjectName} (${formatRangeShort(
        clash.startTime,
        clash.endTime,
      )})`,
    };
  }
  return { hasConflict: false, reason: null };
}

/**
 * Validates the entire timetable for all three hard conflicts plus lab-room rule
 * and active unavailability constraints.
 */
export function validateTimetable(
  timetable: TimetableEntry[],
  rooms: Room[],
  unavailableConstraints: UnavailableConstraint[] = [],
): { valid: boolean; conflicts: string[] } {
  const conflicts: string[] = [];
  const roomMap = new Map(rooms.map((r) => [r.id, r]));

  for (let i = 0; i < timetable.length; i++) {
    const a = timetable[i];
    const roomA = roomMap.get(a.roomId);

    // Lab must be assigned to a lab room
    if (a.subjectType === 'lab' && roomA && roomA.type !== 'lab') {
      conflicts.push(
        `Lab rule violation: ${a.className} ${a.subjectName} is assigned to non-lab room ${a.roomName}.`,
      );
    }

    // Active unavailability checks (skip entries explicitly marked Conflict as unresolved)
    if (a.status !== 'Conflict') {
      for (const c of unavailableConstraints) {
        if (!rangesOverlap(c.unavailableFrom, c.unavailableUntil, a.startTime, a.endTime)) continue;
        if (c.resourceType === 'faculty' && a.facultyId === c.resourceId) {
          conflicts.push(
            `Unavailable faculty: ${a.facultyName} cannot take ${a.className} ${a.subjectName} (${formatRangeShort(
              a.startTime,
              a.endTime,
            )}).`,
          );
        }
        if ((c.resourceType === 'room' || c.resourceType === 'lab') && a.roomId === c.resourceId) {
          conflicts.push(
            `Unavailable room: ${a.roomName} cannot host ${a.className} ${a.subjectName} (${formatRangeShort(
              a.startTime,
              a.endTime,
            )}).`,
          );
        }
      }
    }

    for (let j = i + 1; j < timetable.length; j++) {
      const b = timetable[j];
      if (!rangesOverlap(a.startTime, a.endTime, b.startTime, b.endTime)) continue;

      if (a.facultyId === b.facultyId) {
        conflicts.push(
          `Faculty conflict: ${a.facultyName} assigned to both ${a.className} (${a.subjectName}) and ${b.className} (${b.subjectName}) during ${formatRangeShort(
            a.startTime,
            a.endTime,
          )}.`,
        );
      }
      if (a.classId === b.classId) {
        conflicts.push(
          `Class conflict: ${a.className} has both ${a.subjectName} and ${b.subjectName} during ${formatRangeShort(
            a.startTime,
            a.endTime,
          )}.`,
        );
      }
      if (a.roomId === b.roomId) {
        conflicts.push(
          `Room conflict: ${a.roomName} booked for both ${a.className} (${a.subjectName}) and ${b.className} (${b.subjectName}) during ${formatRangeShort(
            a.startTime,
            a.endTime,
          )}.`,
        );
      }
    }
  }

  return { valid: conflicts.length === 0, conflicts };
}

export function validateSingleChange(params: {
  entry: TimetableEntry;
  proposedFacultyId: string;
  proposedFacultyName: string;
  proposedRoom: Room;
  proposedStartTime: string;
  proposedEndTime: string;
  timetable: TimetableEntry[];
  availability: AvailabilitySlot[];
  unavailableConstraints: UnavailableConstraint[];
  checkExplicitFacultyFree: boolean;
  checkExplicitRoomFree: boolean;
}): ConflictCheckResult {
  const {
    entry,
    proposedFacultyId,
    proposedRoom,
    proposedStartTime,
    proposedEndTime,
    timetable,
    availability,
    unavailableConstraints,
    checkExplicitFacultyFree,
    checkExplicitRoomFree,
  } = params;

  const classCheck = checkClassConflict({
    classId: entry.classId,
    startTime: proposedStartTime,
    endTime: proposedEndTime,
    timetable,
    excludeEntryId: entry.id,
  });

  const facultyClash = timetable.find(
    (e) =>
      e.id !== entry.id &&
      e.facultyId === proposedFacultyId &&
      rangesOverlap(e.startTime, e.endTime, proposedStartTime, proposedEndTime),
  );

  const facultyLeave = unavailableConstraints.find(
    (c) =>
      c.resourceType === 'faculty' &&
      c.resourceId === proposedFacultyId &&
      rangesOverlap(c.unavailableFrom, c.unavailableUntil, proposedStartTime, proposedEndTime),
  );

  const roomClash = timetable.find(
    (e) =>
      e.id !== entry.id &&
      e.roomId === proposedRoom.id &&
      rangesOverlap(e.startTime, e.endTime, proposedStartTime, proposedEndTime),
  );

  const roomOutage = unavailableConstraints.find(
    (c) =>
      (c.resourceType === 'room' || c.resourceType === 'lab') &&
      c.resourceId === proposedRoom.id &&
      rangesOverlap(c.unavailableFrom, c.unavailableUntil, proposedStartTime, proposedEndTime),
  );

  const roomTypeMismatch = entry.subjectType === 'lab' && proposedRoom.type !== 'lab';

  let availabilityIssue = false;
  const availabilityDetails: string[] = [];

  if (facultyLeave) {
    availabilityIssue = true;
    availabilityDetails.push(
      `Faculty unavailable (${facultyLeave.reason}, ${formatRangeShort(
        facultyLeave.unavailableFrom,
        facultyLeave.unavailableUntil,
      )})`,
    );
  } else if (checkExplicitFacultyFree) {
    const isFree = availability.some(
      (slot) =>
        slot.resourceType === 'faculty' &&
        slot.resourceId === proposedFacultyId &&
        slot.isFree &&
        coversInterval(slot.startTime, slot.endTime, proposedStartTime, proposedEndTime),
    );
    if (!isFree) {
      availabilityIssue = true;
      const win = getResourceFreeWindowsLabel(proposedFacultyId, 'faculty', availability);
      availabilityDetails.push(
        `Faculty not free at ${formatRangeShort(proposedStartTime, proposedEndTime)} (free: ${win})`,
      );
    }
  }

  if (roomOutage) {
    availabilityIssue = true;
    availabilityDetails.push(
      `Room unavailable (${roomOutage.reason}, ${formatRangeShort(
        roomOutage.unavailableFrom,
        roomOutage.unavailableUntil,
      )})`,
    );
  } else if (checkExplicitRoomFree) {
    const isFree = availability.some(
      (slot) =>
        slot.resourceType === 'room' &&
        slot.resourceId === proposedRoom.id &&
        slot.isFree &&
        coversInterval(slot.startTime, slot.endTime, proposedStartTime, proposedEndTime),
    );
    if (!isFree) {
      availabilityIssue = true;
      const win = getResourceFreeWindowsLabel(proposedRoom.id, 'room', availability);
      availabilityDetails.push(
        `${proposedRoom.name} available only during ${win}`,
      );
    }
  }

  const facultyConflict = Boolean(facultyClash);
  const classConflict = classCheck.hasConflict;
  const roomConflict = Boolean(roomClash);

  const isValid =
    !facultyConflict && !classConflict && !roomConflict && !roomTypeMismatch && !availabilityIssue;

  const issues: string[] = [];
  if (facultyConflict && facultyClash) {
    issues.push(`Faculty conflict with ${facultyClash.className} ${facultyClash.subjectName}`);
  }
  if (classConflict && classCheck.reason) issues.push(classCheck.reason);
  if (roomConflict && roomClash) {
    issues.push(`Room conflict with ${roomClash.className} ${roomClash.subjectName}`);
  }
  if (roomTypeMismatch) issues.push('Lab session requires a laboratory');
  if (availabilityIssue) issues.push(...availabilityDetails);

  return {
    facultyConflict,
    facultyConflictDetail: facultyClash
      ? `Already teaching ${facultyClash.className} ${facultyClash.subjectName} (${formatRangeShort(
          facultyClash.startTime,
          facultyClash.endTime,
        )})`
      : null,
    classConflict,
    classConflictDetail: classCheck.reason,
    roomConflict,
    roomConflictDetail: roomClash
      ? `Occupied by ${roomClash.className} ${roomClash.subjectName} (${formatRangeShort(
          roomClash.startTime,
          roomClash.endTime,
        )})`
      : null,
    roomTypeMismatch,
    roomTypeMismatchDetail: roomTypeMismatch
      ? `${proposedRoom.name} is a regular classroom, not a laboratory`
      : null,
    availabilityIssue,
    availabilityIssueDetail: availabilityDetails.length > 0 ? availabilityDetails.join('; ') : null,
    isValid,
    summary: isValid ? 'Passed all conflict & availability checks' : issues.join(' · '),
  };
}

export function findAvailableFaculty(params: {
  entry: TimetableEntry;
  faculty: Faculty[];
  rooms: Room[];
  timetable: TimetableEntry[];
  availability: AvailabilitySlot[];
  unavailableConstraints: UnavailableConstraint[];
}): ReplacementCandidate[] {
  const { entry, faculty, rooms, timetable, availability, unavailableConstraints } = params;
  const currentRoom = rooms.find((r) => r.id === entry.roomId);
  if (!currentRoom) return [];

  const candidates: ReplacementCandidate[] = [];

  for (const fac of faculty) {
    if (fac.id === entry.facultyId) continue;

    const validation = validateSingleChange({
      entry,
      proposedFacultyId: fac.id,
      proposedFacultyName: fac.name,
      proposedRoom: currentRoom,
      proposedStartTime: entry.startTime,
      proposedEndTime: entry.endTime,
      timetable,
      availability,
      unavailableConstraints,
      checkExplicitFacultyFree: true,
      checkExplicitRoomFree: false,
    });

    const freeLabel = getResourceFreeWindowsLabel(fac.id, 'faculty', availability);
    const existingLoad = timetable.filter((t) => t.facultyId === fac.id).length;

    // Scoring prefers: valid > fewer existing classes today (balanced load) > matching department > longer free buffer
    let score = 0;
    const reasons: string[] = [];
    if (validation.isValid) {
      score += 100;
      reasons.push(`Free during ${freeLabel}`);
      if (existingLoad === 0) {
        score += 20;
        reasons.push('no other scheduled lectures today (balanced workload)');
      } else {
        score += Math.max(0, 12 - existingLoad * 5);
        reasons.push(`currently assigned ${existingLoad} lecture today`);
      }
      if (fac.specialization.toLowerCase().includes('algorithm') || fac.specialization.toLowerCase().includes('data')) {
        score += 8;
      }
      // Prefer full 11–13 buffer when replacing 11–12 after leave
      const freeWindowMinutes = availability
        .filter((s) => s.resourceId === fac.id && s.resourceType === 'faculty' && s.isFree)
        .reduce((sum, s) => sum + (parseTimeToMinutes(s.endTime) - parseTimeToMinutes(s.startTime)), 0);
      if (freeWindowMinutes >= 120 && existingLoad === 0) score += 10;
    }

    candidates.push({
      id: `cand-fac-${entry.id}-${fac.id}`,
      kind: 'faculty',
      resourceId: fac.id,
      resourceName: fac.displayName,
      proposedFacultyId: fac.id,
      proposedFacultyName: fac.name,
      proposedRoomId: currentRoom.id,
      proposedRoomName: currentRoom.name,
      proposedStartTime: entry.startTime,
      proposedEndTime: entry.endTime,
      availabilityLabel: `Free ${freeLabel}`,
      available: validation.isValid,
      isRecommended: false,
      isTimeShift: false,
      score,
      reason: validation.isValid
        ? `${fac.displayName} is ${reasons.join(', ')}, and passes faculty, class, and room conflict checks.`
        : validation.summary,
      validation,
    });
  }

  candidates.sort((a, b) => {
    if (a.available !== b.available) return a.available ? -1 : 1;
    return b.score - a.score;
  });

  if (candidates.length > 0 && candidates[0].available) {
    candidates[0].isRecommended = true;
  }

  return candidates;
}

export function findAvailableRoom(params: {
  entry: TimetableEntry;
  rooms: Room[];
  timetable: TimetableEntry[];
  availability: AvailabilitySlot[];
  unavailableConstraints: UnavailableConstraint[];
}): { sameSlotCandidates: ReplacementCandidate[]; timeShiftCandidates: ReplacementCandidate[] } {
  const { entry, rooms, timetable, availability, unavailableConstraints } = params;
  const requiredRoomType: 'classroom' | 'lab' = entry.subjectType === 'lab' ? 'lab' : 'classroom';
  const sameSlotCandidates: ReplacementCandidate[] = [];
  const timeShiftCandidates: ReplacementCandidate[] = [];

  for (const room of rooms) {
    if (room.id === entry.roomId) continue;

    // For lab subjects, still include alternative labs and clearly list classrooms as rejected if needed
    if (requiredRoomType === 'lab' && room.type !== 'lab') {
      continue;
    }

    const freeLabel = getResourceFreeWindowsLabel(room.id, 'room', availability);
    const validation = validateSingleChange({
      entry,
      proposedFacultyId: entry.facultyId,
      proposedFacultyName: entry.facultyName,
      proposedRoom: room,
      proposedStartTime: entry.startTime,
      proposedEndTime: entry.endTime,
      timetable,
      availability,
      unavailableConstraints,
      checkExplicitFacultyFree: false,
      checkExplicitRoomFree: true,
    });

    sameSlotCandidates.push({
      id: `cand-room-${entry.id}-${room.id}`,
      kind: 'room',
      resourceId: room.id,
      resourceName: room.name,
      proposedFacultyId: entry.facultyId,
      proposedFacultyName: entry.facultyName,
      proposedRoomId: room.id,
      proposedRoomName: room.name,
      proposedStartTime: entry.startTime,
      proposedEndTime: entry.endTime,
      availabilityLabel: `Free ${freeLabel}`,
      available: validation.isValid,
      isRecommended: false,
      isTimeShift: false,
      score: validation.isValid ? 100 + room.capacity : 0,
      reason: validation.isValid
        ? `${room.name} (${room.type}) is available during ${formatRangeShort(
            entry.startTime,
            entry.endTime,
          )} with no conflicts.`
        : validation.summary,
      validation,
    });

    // If not available in same slot, check if this valid matching room type supports a clean time shift
    if (!validation.isValid) {
      for (const slot of STANDARD_SLOTS) {
        if (slot.startTime === entry.startTime && slot.endTime === entry.endTime) continue;
        const shiftValidation = validateSingleChange({
          entry,
          proposedFacultyId: entry.facultyId,
          proposedFacultyName: entry.facultyName,
          proposedRoom: room,
          proposedStartTime: slot.startTime,
          proposedEndTime: slot.endTime,
          timetable,
          availability,
          unavailableConstraints,
          checkExplicitFacultyFree: true,
          checkExplicitRoomFree: true,
        });

        if (shiftValidation.isValid) {
          timeShiftCandidates.push({
            id: `cand-shift-${entry.id}-${room.id}-${slot.startTime}`,
            kind: 'time-shift',
            resourceId: `${room.id}@${slot.startTime}`,
            resourceName: `${room.name} (${formatRangeShort(slot.startTime, slot.endTime)})`,
            proposedFacultyId: entry.facultyId,
            proposedFacultyName: entry.facultyName,
            proposedRoomId: room.id,
            proposedRoomName: room.name,
            proposedStartTime: slot.startTime,
            proposedEndTime: slot.endTime,
            availabilityLabel: `${room.name} & ${entry.facultyName} free ${formatRangeShort(
              slot.startTime,
              slot.endTime,
            )}`,
            available: true,
            isRecommended: false,
            isTimeShift: true,
            score: 70,
            reason: `No same-slot lab exists at ${formatRangeShort(
              entry.startTime,
              entry.endTime,
            )}, but shifting to ${formatRange12h(slot.startTime, slot.endTime)} in ${room.name} satisfies all faculty, class, room, and lab constraints.`,
            validation: shiftValidation,
          });
        }
      }
    }
  }

  sameSlotCandidates.sort((a, b) => {
    if (a.available !== b.available) return a.available ? -1 : 1;
    return b.score - a.score;
  });

  if (sameSlotCandidates.length > 0 && sameSlotCandidates[0].available) {
    sameSlotCandidates[0].isRecommended = true;
  }

  return { sameSlotCandidates, timeShiftCandidates };
}

export function generateReschedulingPlan(params: {
  parsed: ParsedDisruption;
  faculty: Faculty[];
  rooms: Room[];
  timetable: TimetableEntry[];
  availability: AvailabilitySlot[];
  unavailableConstraints: UnavailableConstraint[];
}): ReschedulingPlan {
  const { parsed, faculty, rooms, timetable, availability, unavailableConstraints } = params;

  const timetableHealthBefore = validateTimetable(timetable, rooms, unavailableConstraints);

  if (parsed.intent === 'no_disruption') {
    return {
      parsed,
      resolvedResource: null,
      affectedPlans: [],
      overallStatus: 'no_disruption',
      summaryMessage:
        'No disruption needed. Today’s timetable remains unchanged with all scheduled classes preserved.',
      totalAffected: 0,
      totalResolvableSameSlot: 0,
      totalUnresolvableSameSlot: 0,
      timetableHealthBefore,
    };
  }

  if (parsed.needsClarification) {
    return {
      parsed,
      resolvedResource: null,
      affectedPlans: [],
      overallStatus: 'needs_clarification',
      summaryMessage: parsed.clarificationQuestion || 'Please clarify the disruption details.',
      totalAffected: 0,
      totalResolvableSameSlot: 0,
      totalUnresolvableSameSlot: 0,
      timetableHealthBefore,
    };
  }

  const fromStr =
    parsed.unavailableFrom === 'start_of_day'
      ? '10:00'
      : parseTimeToMinutes(parsed.unavailableFrom) >= 0
        ? formatMinutesTo24h(parseTimeToMinutes(parsed.unavailableFrom))
        : '10:00';
  const untilStr =
    parsed.unavailableUntil === 'end_of_day'
      ? '13:00'
      : parseTimeToMinutes(parsed.unavailableUntil) >= 0
        ? formatMinutesTo24h(parseTimeToMinutes(parsed.unavailableUntil))
        : '13:00';

  // Intent: Direct Reschedule Request ("Move SY-B DSA to Room 303", "Shift DBMS Lab to Lab 1 at 12", etc.)
  if (parsed.intent === 'reschedule') {
    const targetEntry = timetable.find((e) => {
      const classOk = !parsed.targetClass
        ? true
        : e.className.toLowerCase() === parsed.targetClass.trim().toLowerCase();
      const subjOk = !parsed.targetSubject
        ? true
        : e.subjectName.toLowerCase().includes(parsed.targetSubject.trim().toLowerCase()) ||
          parsed.targetSubject.trim().toLowerCase().includes(e.subjectName.toLowerCase());
      return classOk && subjOk;
    });

    if (!targetEntry) {
      return {
        parsed,
        resolvedResource: null,
        affectedPlans: [],
        overallStatus: 'needs_clarification',
        summaryMessage:
          'Which scheduled class would you like to move or reassign? (e.g., SY-A DSA, SY-A DBMS Lab, SY-B DSA, or SY-B Maths)',
        totalAffected: 0,
        totalResolvableSameSlot: 0,
        totalUnresolvableSameSlot: 0,
        timetableHealthBefore,
      };
    }

    const nextFac = parsed.targetFaculty
      ? faculty.find(
          (f) =>
            normalizeName(f.name) === normalizeName(parsed.targetFaculty!) ||
            normalizeName(f.displayName).includes(normalizeName(parsed.targetFaculty!)),
        )
      : faculty.find((f) => f.id === targetEntry.facultyId);

    const nextRoom = parsed.targetRoom
      ? rooms.find(
          (r) =>
            normalizeName(r.name) === normalizeName(parsed.targetRoom!) ||
            normalizeName(r.name).includes(normalizeName(parsed.targetRoom!)),
        )
      : rooms.find((r) => r.id === targetEntry.roomId);

    if (!nextFac || !nextRoom) {
      return {
        parsed,
        resolvedResource: null,
        affectedPlans: [],
        overallStatus: 'needs_clarification',
        summaryMessage: `Could not match the requested faculty or room (${parsed.targetFaculty || parsed.targetRoom || ''}) in today's directory.`,
        totalAffected: 0,
        totalResolvableSameSlot: 0,
        totalUnresolvableSameSlot: 0,
        timetableHealthBefore,
      };
    }

    const reqStart =
      parsed.targetStartTime && parseTimeToMinutes(parsed.targetStartTime) >= 0
        ? formatMinutesTo24h(parseTimeToMinutes(parsed.targetStartTime))
        : targetEntry.startTime;
    const reqEnd =
      parsed.targetEndTime && parseTimeToMinutes(parsed.targetEndTime) > parseTimeToMinutes(reqStart)
        ? formatMinutesTo24h(parseTimeToMinutes(parsed.targetEndTime))
        : parsed.targetStartTime
          ? formatMinutesTo24h(parseTimeToMinutes(reqStart) + 60)
          : targetEntry.endTime;

    const timeChanged = reqStart !== targetEntry.startTime || reqEnd !== targetEntry.endTime;
    const facultyChanged = nextFac.id !== targetEntry.facultyId;
    const roomChanged = nextRoom.id !== targetEntry.roomId;

    const validation = validateSingleChange({
      entry: targetEntry,
      proposedFacultyId: nextFac.id,
      proposedFacultyName: nextFac.name,
      proposedRoom: nextRoom,
      proposedStartTime: reqStart,
      proposedEndTime: reqEnd,
      timetable,
      availability,
      unavailableConstraints,
      checkExplicitFacultyFree: facultyChanged || timeChanged,
      checkExplicitRoomFree: roomChanged || timeChanged,
    });

    const isTimeShift = timeChanged;
    const labelParts: string[] = [];
    if (facultyChanged) labelParts.push(nextFac.displayName);
    if (roomChanged) labelParts.push(nextRoom.name);
    if (timeChanged) labelParts.push(formatRange12h(reqStart, reqEnd));
    const changeLabel = labelParts.length > 0 ? labelParts.join(' · ') : 'No change requested';

    const cand: ReplacementCandidate = {
      id: `cand-direct-${targetEntry.id}`,
      kind: timeChanged ? 'time-shift' : roomChanged ? 'room' : 'faculty',
      resourceId: roomChanged ? nextRoom.id : nextFac.id,
      resourceName: changeLabel,
      proposedFacultyId: nextFac.id,
      proposedFacultyName: nextFac.name,
      proposedRoomId: nextRoom.id,
      proposedRoomName: nextRoom.name,
      proposedStartTime: reqStart,
      proposedEndTime: reqEnd,
      availabilityLabel: `${formatRangeShort(reqStart, reqEnd)}`,
      available: validation.isValid,
      isRecommended: validation.isValid,
      isTimeShift,
      score: validation.isValid ? 100 : 0,
      reason: validation.isValid
        ? `Requested change (${changeLabel}) passes faculty, class, room, and lab constraints.`
        : validation.summary,
      validation,
    };

    return {
      parsed: {
        ...parsed,
        resource: `${targetEntry.className} ${targetEntry.subjectName}`,
        resourceType: targetEntry.subjectType === 'lab' ? 'lab' : roomChanged ? 'room' : 'faculty',
        unavailableFrom: reqStart,
        unavailableUntil: reqEnd,
        affectedClasses: [
          `${targetEntry.className} ${targetEntry.subjectName} (${formatRangeShort(
            targetEntry.startTime,
            targetEntry.endTime,
          )})`,
        ],
      },
      resolvedResource: {
        id: roomChanged ? nextRoom.id : nextFac.id,
        name: `${targetEntry.className} ${targetEntry.subjectName}`,
        type: roomChanged ? (nextRoom.type === 'lab' ? 'lab' : 'room') : 'faculty',
      },
      affectedPlans: [
        {
          entry: targetEntry,
          issueSummary: `Direct reschedule request: update ${targetEntry.className} ${targetEntry.subjectName} to ${changeLabel}.`,
          sameSlotCandidates: [cand],
          timeShiftCandidates: [],
          recommendedCandidate: validation.isValid ? cand : null,
          canRescheduleSameSlot: validation.isValid,
          unresolvedReason: validation.isValid ? null : `Requested change blocked: ${validation.summary}`,
        },
      ],
      overallStatus: validation.isValid ? 'resolvable' : 'unresolvable',
      summaryMessage: validation.isValid
        ? `Requested change for ${targetEntry.className} ${targetEntry.subjectName} passed all conflict checks.`
        : `Cannot apply requested change: ${validation.summary}`,
      totalAffected: 1,
      totalResolvableSameSlot: validation.isValid ? 1 : 0,
      totalUnresolvableSameSlot: validation.isValid ? 0 : 1,
      timetableHealthBefore,
    };
  }

  const resolvedResource = resolveResourceFromParsed(parsed, faculty, rooms);
  if (!resolvedResource) {
    return {
      parsed,
      resolvedResource: null,
      affectedPlans: [],
      overallStatus: 'needs_clarification',
      summaryMessage: `Could not match "${parsed.resource}" to any faculty member, classroom, or laboratory in today's directory. Available faculty: ${faculty
        .map((f) => f.name)
        .join(', ')}. Rooms & labs: ${rooms.map((r) => r.name).join(', ')}.`,
      totalAffected: 0,
      totalResolvableSameSlot: 0,
      totalUnresolvableSameSlot: 0,
      timetableHealthBefore,
    };
  }

  // Normalize parsed times cleanly for downstream display & storage
  const normalizedParsed: ParsedDisruption = {
    ...parsed,
    resource: resolvedResource.name,
    resourceType: resolvedResource.type,
    unavailableFrom: fromStr,
    unavailableUntil: untilStr,
  };

  // Intent: Availability Report / Restoration ("Patil sir is available today", "Lab 2 is working again", etc.)
  if (parsed.intent === 'availability') {
    const activeConstraintsToClear = unavailableConstraints.filter(
      (c) =>
        c.resourceId === resolvedResource.id &&
        rangesOverlap(c.unavailableFrom, c.unavailableUntil, fromStr, untilStr),
    );

    const scheduledClassesForResource = timetable.filter((entry) => {
      if (!rangesOverlap(entry.startTime, entry.endTime, fromStr, untilStr)) return false;
      return resolvedResource.type === 'faculty'
        ? entry.facultyId === resolvedResource.id
        : entry.roomId === resolvedResource.id;
    });

    const availResourceType: 'faculty' | 'room' =
      resolvedResource.type === 'faculty' ? 'faculty' : 'room';

    const unbookedSlotsToMarkFree = STANDARD_SLOTS.filter((slot) => {
      if (!rangesOverlap(slot.startTime, slot.endTime, fromStr, untilStr)) return false;
      const isBooked = scheduledClassesForResource.some((e) =>
        rangesOverlap(e.startTime, e.endTime, slot.startTime, slot.endTime),
      );
      if (isBooked) return false;
      const alreadyRecorded = availability.some(
        (a) =>
          a.resourceType === availResourceType &&
          a.resourceId === resolvedResource.id &&
          a.isFree &&
          coversInterval(a.startTime, a.endTime, slot.startTime, slot.endTime),
      );
      return !alreadyRecorded;
    }).map((s) => ({ startTime: s.startTime, endTime: s.endTime }));

    const alreadyAvailable =
      activeConstraintsToClear.length === 0 && unbookedSlotsToMarkFree.length === 0;

    let summaryMessage: string;
    if (activeConstraintsToClear.length > 0) {
      summaryMessage = `${resolvedResource.name} is currently marked unavailable. You can restore availability and clear the active leave/outage restriction below.`;
    } else if (unbookedSlotsToMarkFree.length > 0) {
      summaryMessage = `${resolvedResource.name} has no active leave/outage. You can also record ${unbookedSlotsToMarkFree
        .map((s) => formatRangeShort(s.startTime, s.endTime))
        .join(', ')} as verified free time for substitution use.`;
    } else {
      summaryMessage = `${resolvedResource.name} is already available as scheduled during ${formatRange12h(
        fromStr,
        untilStr,
      )}. No disruption action is required.`;
    }

    return {
      parsed: normalizedParsed,
      resolvedResource,
      affectedPlans: [],
      availabilityUpdate: {
        resourceId: resolvedResource.id,
        resourceName: resolvedResource.name,
        resourceType: resolvedResource.type,
        fromTime: fromStr,
        untilTime: untilStr,
        activeConstraintsToClear,
        scheduledClassesForResource,
        unbookedSlotsToMarkFree,
        alreadyAvailable,
      },
      overallStatus: 'availability_update',
      summaryMessage,
      totalAffected: 0,
      totalResolvableSameSlot: 0,
      totalUnresolvableSameSlot: 0,
      timetableHealthBefore,
    };
  }

  const tempConstraint: UnavailableConstraint = {
    id: 'preview-constraint',
    disruptionId: 'preview',
    resourceId: resolvedResource.id,
    resourceName: resolvedResource.name,
    resourceType: resolvedResource.type,
    unavailableFrom: fromStr,
    unavailableUntil: untilStr,
    reason: parsed.reason || 'Unavailable',
  };

  const combinedConstraints = [...unavailableConstraints, tempConstraint];

  const affectedEntries = timetable.filter((entry) => {
    if (!rangesOverlap(entry.startTime, entry.endTime, fromStr, untilStr)) return false;
    if (resolvedResource.type === 'faculty') {
      return entry.facultyId === resolvedResource.id;
    }
    return entry.roomId === resolvedResource.id;
  });

  normalizedParsed.affectedClasses = affectedEntries.map(
    (e) => `${e.className} ${e.subjectName} (${formatRangeShort(e.startTime, e.endTime)})`,
  );

  if (affectedEntries.length === 0) {
    return {
      parsed: normalizedParsed,
      resolvedResource,
      affectedPlans: [],
      overallStatus: 'no_impact',
      summaryMessage: `${resolvedResource.name} has no scheduled classes during ${formatRange12h(
        fromStr,
        untilStr,
      )}. No timetable updates are required.`,
      totalAffected: 0,
      totalResolvableSameSlot: 0,
      totalUnresolvableSameSlot: 0,
      timetableHealthBefore,
    };
  }

  // Clone working timetable when resolving multiple affected entries sequentially
  // so that two affected classes never get assigned the exact same replacement!
  const workingTimetable = timetable.map((e) => ({ ...e }));
  const affectedPlans: AffectedClassPlan[] = [];

  for (const entry of affectedEntries) {
    if (resolvedResource.type === 'faculty') {
      const sameSlotCandidates = findAvailableFaculty({
        entry,
        faculty,
        rooms,
        timetable: workingTimetable,
        availability,
        unavailableConstraints: combinedConstraints,
      });

      const recommended = sameSlotCandidates.find((c) => c.isRecommended) ?? null;
      if (recommended) {
        const idx = workingTimetable.findIndex((e) => e.id === entry.id);
        if (idx >= 0) {
          workingTimetable[idx] = {
            ...workingTimetable[idx],
            facultyId: recommended.proposedFacultyId,
            facultyName: recommended.proposedFacultyName,
          };
        }
      }

      affectedPlans.push({
        entry,
        issueSummary: `${resolvedResource.name} is unavailable (${parsed.reason}) during ${formatRange12h(
          entry.startTime,
          entry.endTime,
        )}.`,
        sameSlotCandidates,
        timeShiftCandidates: [],
        recommendedCandidate: recommended,
        canRescheduleSameSlot: Boolean(recommended),
        unresolvedReason: recommended
          ? null
          : `No available faculty member is free during ${formatRange12h(
              entry.startTime,
              entry.endTime,
            )} without causing a conflict.`,
      });
    } else {
      const { sameSlotCandidates, timeShiftCandidates } = findAvailableRoom({
        entry,
        rooms,
        timetable: workingTimetable,
        availability,
        unavailableConstraints: combinedConstraints,
      });

      const recommended = sameSlotCandidates.find((c) => c.isRecommended) ?? null;
      if (recommended) {
        const idx = workingTimetable.findIndex((e) => e.id === entry.id);
        if (idx >= 0) {
          workingTimetable[idx] = {
            ...workingTimetable[idx],
            roomId: recommended.proposedRoomId,
            roomName: recommended.proposedRoomName,
          };
        }
      }

      const requiredKind = entry.subjectType === 'lab' ? 'laboratory' : 'classroom';
      const availDetails = sameSlotCandidates
        .map((c) => `${c.resourceName} (${c.availabilityLabel.toLowerCase()})`)
        .join(', ');

      affectedPlans.push({
        entry,
        issueSummary: `${resolvedResource.name} is unavailable (${parsed.reason}) during ${formatRange12h(
          entry.startTime,
          entry.endTime,
        )}.`,
        sameSlotCandidates,
        timeShiftCandidates,
        recommendedCandidate: recommended,
        canRescheduleSameSlot: Boolean(recommended),
        unresolvedReason: recommended
          ? null
          : `Cannot reschedule ${entry.className} ${entry.subjectName} in the ${formatRange12h(
              entry.startTime,
              entry.endTime,
            )} slot: no alternative ${requiredKind} is available during that period.${
              availDetails ? ` Checked: ${availDetails}.` : ''
            }`,
      });
    }
  }

  const totalAffected = affectedPlans.length;
  const totalResolvableSameSlot = affectedPlans.filter((p) => p.canRescheduleSameSlot).length;
  const totalUnresolvableSameSlot = totalAffected - totalResolvableSameSlot;

  let overallStatus: ReschedulingPlan['overallStatus'];
  let summaryMessage: string;

  if (totalResolvableSameSlot === totalAffected) {
    overallStatus = 'resolvable';
    summaryMessage = `Identified ${totalAffected} affected class${
      totalAffected > 1 ? 'es' : ''
    } and found conflict-free replacement${totalAffected > 1 ? 's' : ''} within the original time slot.`;
  } else if (totalResolvableSameSlot > 0) {
    overallStatus = 'partial';
    summaryMessage = `${totalResolvableSameSlot} of ${totalAffected} affected classes have valid same-slot replacements; ${totalUnresolvableSameSlot} require manual review or a time shift.`;
  } else {
    overallStatus = 'unresolvable';
    summaryMessage = affectedPlans[0]?.unresolvedReason || 'No valid same-slot replacement found.';
  }

  return {
    parsed: normalizedParsed,
    resolvedResource,
    affectedPlans,
    overallStatus,
    summaryMessage,
    totalAffected,
    totalResolvableSameSlot,
    totalUnresolvableSameSlot,
    timetableHealthBefore,
  };
}

export function buildNotificationMessage(params: {
  className: string;
  subjectName: string;
  originalStartTime: string;
  originalEndTime: string;
  newStartTime: string;
  newEndTime: string;
  originalFaculty: string;
  newFaculty: string;
  originalRoom: string;
  newRoom: string;
  isUnresolved?: boolean;
  reason?: string;
}): string {
  const origRange = formatRange12h(params.originalStartTime, params.originalEndTime);
  const newRange = formatRange12h(params.newStartTime, params.newEndTime);

  if (params.isUnresolved) {
    return `NOTICE: ${params.className} students are informed that today's ${params.subjectName} scheduled from ${origRange} in ${params.originalRoom} is currently affected due to ${
      params.reason || 'a resource outage'
    } and no replacement ${
      params.subjectName.toLowerCase().includes('lab') ? 'laboratory' : 'room'
    } is available in the same slot. Further updates will be shared by the coordinator.`;
  }

  const timeChanged =
    params.originalStartTime !== params.newStartTime || params.originalEndTime !== params.newEndTime;
  const facultyChanged = params.originalFaculty !== params.newFaculty;
  const roomChanged = params.originalRoom !== params.newRoom;

  const updates: string[] = [];
  if (timeChanged) updates.push(`rescheduled to ${newRange}`);
  if (roomChanged) updates.push(`shifted to ${params.newRoom}`);
  if (facultyChanged) updates.push(`reassigned to ${params.newFaculty}`);

  const detail = updates.length > 0 ? updates.join(' and ') : 'confirmed as scheduled';

  return `NOTICE: ${params.className} students are informed that today's ${params.subjectName} scheduled from ${origRange} has been ${detail}. Please follow the updated timetable.`;
}

/**
 * Transparent deterministic fallback parser used ONLY when Gemini API is unavailable
 * or GEMINI_API_KEY is not configured.
 */
export function fallbackParseDisruption(
  rawInput: string,
  faculty: Faculty[],
  rooms: Room[],
  _timetable?: TimetableEntry[],
): ParsedDisruption {
  const text = rawInput.trim();
  const lower = text.toLowerCase();

  if (/^no disruption( needed)?\.?$|all good|never ?mind|nothing to change/i.test(text)) {
    return {
      intent: 'no_disruption',
      resource: '',
      resourceType: 'faculty',
      unavailableFrom: '10:00',
      unavailableUntil: '13:00',
      reason: 'No disruption needed',
      affectedClasses: [],
      needsClarification: false,
      confidenceNote: 'Parsed by deterministic fallback parser.',
    };
  }

  if (text.length < 4) {
    return {
      intent: 'unavailability',
      resource: '',
      resourceType: 'faculty',
      unavailableFrom: '10:00',
      unavailableUntil: '13:00',
      reason: 'Unspecified',
      affectedClasses: [],
      needsClarification: true,
      clarificationQuestion:
        'Please describe which faculty member, classroom, or laboratory is affected and during which time.',
      clarificationOptions: [
        'Patil sir is on leave after 11.',
        'Lab 2 computers are down today.',
        'Kulkarni sir is unavailable today.',
      ],
    };
  }

  // Detect direct reschedule requests ("Move SY-B DSA to Room 303", "Shift DBMS Lab to Lab 1 from 12 to 1", "Assign Joshi to SY-B DSA")
  const isRescheduleCommand = /\b(move|shift|swap|reassign|change|reschedule|assign)\b/.test(lower);
  if (isRescheduleCommand) {
    const classMatch = text.match(/\b(SY-A|SY-B)\b/i);
    const subjMatch = lower.includes('dbms')
      ? 'DBMS Lab'
      : lower.includes('maths') || lower.includes('math')
        ? 'Maths'
        : lower.includes('dsa')
          ? 'DSA'
          : undefined;

    if (classMatch || subjMatch) {
      let targetRoom: string | undefined;
      for (const room of rooms) {
        const rn = room.name.toLowerCase();
        const num = rn.match(/\d+/)?.[0];
        if (
          lower.includes(rn) ||
          lower.replace(/\s+/g, '').includes(rn.replace(/\s+/g, '')) ||
          (room.type === 'classroom' && num && new RegExp(`\\b(?:room\\s*)?${num}\\b`).test(lower))
        ) {
          targetRoom = room.name;
        }
      }

      let targetFaculty: string | undefined;
      const toFacMatch = lower.match(/\b(?:to|with|by)\s+(?:prof\.?\s*)?([a-z]+)\b/g) ?? [];
      for (const fac of faculty) {
        const fn = fac.name.toLowerCase();
        if (toFacMatch.some((m) => m.includes(fn))) {
          targetFaculty = fac.name;
        }
      }
      if (!targetFaculty && !targetRoom) {
        const fallbackFac = faculty.find((f) => lower.includes(f.name.toLowerCase()));
        if (fallbackFac) targetFaculty = fallbackFac.name;
      }

      const rangeM = lower.match(
        /(?:from|between|at)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)(?:\s*(?:to|and|-|–)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?))?/,
      );
      let targetStartTime: string | undefined;
      let targetEndTime: string | undefined;
      if (rangeM) {
        const s = parseTimeToMinutes(rangeM[1]);
        if (s >= 0) {
          targetStartTime = formatMinutesTo24h(s);
          const e = rangeM[2] ? parseTimeToMinutes(rangeM[2]) : s + 60;
          if (e > s) targetEndTime = formatMinutesTo24h(e);
        }
      }

      return {
        intent: 'reschedule',
        resource: targetRoom || targetFaculty || `${classMatch?.[1] ?? ''} ${subjMatch ?? ''}`.trim(),
        resourceType: targetRoom
          ? rooms.find((r) => r.name === targetRoom)?.type === 'lab'
            ? 'lab'
            : 'room'
          : 'faculty',
        unavailableFrom: targetStartTime || '10:00',
        unavailableUntil: targetEndTime || '13:00',
        reason: 'Manual reschedule request',
        affectedClasses: [],
        targetClass: classMatch ? classMatch[1].toUpperCase() : undefined,
        targetSubject: subjMatch,
        targetFaculty,
        targetRoom,
        targetStartTime,
        targetEndTime,
        needsClarification: false,
        confidenceNote: 'Parsed by deterministic fallback parser.',
      };
    }
  }

  // Match room / lab first if explicitly mentioned
  let matchedResource: { name: string; type: 'faculty' | 'room' | 'lab' } | null = null;

  for (const room of rooms) {
    const rn = room.name.toLowerCase();
    const compact = rn.replace(/\s+/g, '');
    const roomNumMatch = rn.match(/\d+/);
    if (
      lower.includes(rn) ||
      lower.replace(/\s+/g, '').includes(compact) ||
      (room.type === 'classroom' && roomNumMatch && new RegExp(`\\b${roomNumMatch[0]}\\b`).test(lower))
    ) {
      matchedResource = { name: room.name, type: room.type === 'lab' ? 'lab' : 'room' };
      break;
    }
  }

  if (!matchedResource) {
    for (const fac of faculty) {
      if (lower.includes(fac.name.toLowerCase())) {
        matchedResource = { name: fac.name, type: 'faculty' };
        break;
      }
    }
  }

  // Detect ambiguous messages (no specific name/room identified)
  if (!matchedResource) {
    if (/\b(lab|laboratory)\b/.test(lower)) {
      return {
        resource: '',
        resourceType: 'lab',
        unavailableFrom: '10:00',
        unavailableUntil: '13:00',
        reason: 'Equipment issue',
        affectedClasses: [],
        needsClarification: true,
        clarificationQuestion: 'Which laboratory is affected, and for which time period?',
        clarificationOptions: [
          'Lab 2 computers are down today.',
          'Lab 1 is unavailable from 12 to 1.',
        ],
      };
    }
    if (/\b(room|classroom|class)\b/.test(lower)) {
      return {
        resource: '',
        resourceType: 'room',
        unavailableFrom: '10:00',
        unavailableUntil: '13:00',
        reason: 'Unavailable',
        affectedClasses: [],
        needsClarification: true,
        clarificationQuestion: 'Which classroom number is unavailable, and between what hours?',
        clarificationOptions: [
          'Room 301 is unavailable from 10 to 11.',
          'Room 302 is unavailable from 11 to 12.',
          'Room 303 is unavailable today.',
        ],
      };
    }
    if (/\b(sir|madam|mam|prof|professor|faculty|teacher|leave|absent|unavailable)\b/.test(lower)) {
      return {
        resource: '',
        resourceType: 'faculty',
        unavailableFrom: '10:00',
        unavailableUntil: '13:00',
        reason: 'Leave',
        affectedClasses: [],
        needsClarification: true,
        clarificationQuestion:
          'Which faculty member is unavailable, and from what time? (e.g., Patil, Kulkarni, Joshi, or Deshmukh)',
        clarificationOptions: [
          'Patil sir is on leave after 11.',
          'Kulkarni sir is unavailable today.',
          'Joshi sir is on leave after 12.',
        ],
      };
    }
    return {
      resource: '',
      resourceType: 'faculty',
      unavailableFrom: '10:00',
      unavailableUntil: '13:00',
      reason: 'Unspecified',
      affectedClasses: [],
      needsClarification: true,
      clarificationQuestion:
        'I could not identify the affected faculty member, classroom, or laboratory. Please specify who or which room is unavailable and the time window.',
      clarificationOptions: [
        'Patil sir is on leave after 11.',
        'Lab 2 computers are down today.',
        'Deshmukh sir cannot take lectures after 12 PM.',
      ],
    };
  }

  // Extract time range
  let unavailableFrom = '10:00';
  let unavailableUntil = '13:00';

  const rangeMatch = lower.match(
    /(?:from|between)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:to|and|-|–)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/,
  );
  const afterMatch = lower.match(
    /(?:after|from|post|starting|onwards(?:\s+from)?)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/,
  );
  const beforeMatch = lower.match(
    /(?:before|until|till)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/,
  );

  if (rangeMatch) {
    const startM = parseTimeToMinutes(rangeMatch[1]);
    const endM = parseTimeToMinutes(rangeMatch[2]);
    if (startM >= 0 && endM > startM) {
      unavailableFrom = formatMinutesTo24h(startM);
      unavailableUntil = formatMinutesTo24h(endM);
    }
  } else if (afterMatch) {
    const startM = parseTimeToMinutes(afterMatch[1]);
    if (startM >= 0) {
      unavailableFrom = formatMinutesTo24h(startM);
      unavailableUntil = '13:00';
    }
  } else if (beforeMatch) {
    const endM = parseTimeToMinutes(beforeMatch[1]);
    if (endM >= 0) {
      unavailableFrom = '10:00';
      unavailableUntil = formatMinutesTo24h(endM);
    }
  }

  const isPositiveAvailability =
    /\b(is available|are available|available today|back from leave|is free|are free|free from|free after|working again|is fixed|are fixed|repaired|reopened|operational|restored)\b/.test(
      lower,
    ) && !/\b(not available|unavailable|not free|not working|cannot|can't|won't)\b/.test(lower);

  if (isPositiveAvailability) {
    return {
      intent: 'availability',
      resource: matchedResource.name,
      resourceType: matchedResource.type,
      unavailableFrom,
      unavailableUntil,
      reason: matchedResource.type === 'faculty' ? 'Available' : 'Restored / Operational',
      affectedClasses: [],
      needsClarification: false,
      confidenceNote: 'Parsed by deterministic fallback parser.',
    };
  }

  let reason = 'Unavailable';
  if (/computer|pc|system|hardware|projector|power|network|wifi|not working|down|broken|fault|maintenance/.test(lower)) {
    reason = matchedResource.type === 'lab' ? 'Lab equipment outage' : 'Room maintenance / outage';
  } else if (/leave|absent|sick|emergency|personal|medical/.test(lower)) {
    reason = 'Leave';
  } else if (/meeting|seminar|workshop|exam|duty|conference/.test(lower)) {
    reason = 'Official duty';
  }

  return {
    intent: 'unavailability',
    resource: matchedResource.name,
    resourceType: matchedResource.type,
    unavailableFrom,
    unavailableUntil,
    reason,
    affectedClasses: [],
    needsClarification: false,
    confidenceNote: 'Parsed by deterministic fallback parser.',
  };
}
