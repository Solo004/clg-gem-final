// server.ts
import "dotenv/config";
import express from "express";
import crypto from "node:crypto";
import path2 from "node:path";
import fs2 from "node:fs";
import { createServer as createViteServer } from "vite";

// server/db.ts
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

// server/schedulingEngine.ts
var DAY_START_MINUTES = 10 * 60;
var DAY_END_MINUTES = 13 * 60;
var STANDARD_SLOTS = [
  { startTime: "10:00", endTime: "11:00", label: "10\u201311" },
  { startTime: "11:00", endTime: "12:00", label: "11\u201312" },
  { startTime: "12:00", endTime: "13:00", label: "12\u20131" }
];
function parseTimeToMinutes(value) {
  const normalized = value.trim().toLowerCase();
  if (normalized === "start_of_day") return DAY_START_MINUTES;
  if (normalized === "end_of_day") return DAY_END_MINUTES;
  const match24 = normalized.match(/^(\d{1,2}):(\d{2})$/);
  if (match24) {
    const h = Number(match24[1]);
    const m = Number(match24[2]);
    const adjustedH = h >= 1 && h <= 6 ? h + 12 : h;
    return adjustedH * 60 + m;
  }
  const match12 = normalized.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (match12) {
    let h = Number(match12[1]);
    const m = Number(match12[2] ?? "0");
    const suffix = match12[3];
    if (suffix === "pm" && h < 12) h += 12;
    else if (suffix === "am" && h === 12) h = 0;
    else if (!suffix && h >= 1 && h <= 6) h += 12;
    return h * 60 + m;
  }
  return -1;
}
function formatMinutesTo24h(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
function formatTime12h(time24) {
  const mins = parseTimeToMinutes(time24);
  if (mins < 0) return time24;
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const suffix = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}
function formatRangeShort(startTime, endTime) {
  const s = parseTimeToMinutes(startTime);
  const e = parseTimeToMinutes(endTime);
  if (s < 0 || e < 0) return `${startTime}\u2013${endTime}`;
  const sh = Math.floor(s / 60) % 12 || 12;
  const eh = Math.floor(e / 60) % 12 || 12;
  return `${sh}\u2013${eh}`;
}
function formatRange12h(startTime, endTime) {
  return `${formatTime12h(startTime)} to ${formatTime12h(endTime)}`;
}
function rangesOverlap(aStart, aEnd, bStart, bEnd) {
  const s1 = parseTimeToMinutes(aStart);
  const e1 = parseTimeToMinutes(aEnd);
  const s2 = parseTimeToMinutes(bStart);
  const e2 = parseTimeToMinutes(bEnd);
  if (s1 < 0 || e1 < 0 || s2 < 0 || e2 < 0) return false;
  return s1 < e2 && s2 < e1;
}
function coversInterval(slotStart, slotEnd, reqStart, reqEnd) {
  const ss = parseTimeToMinutes(slotStart);
  const se = parseTimeToMinutes(slotEnd);
  const rs = parseTimeToMinutes(reqStart);
  const re = parseTimeToMinutes(reqEnd);
  if (ss < 0 || se < 0 || rs < 0 || re < 0) return false;
  return ss <= rs && se >= re;
}
function normalizeName(text) {
  return text.toLowerCase().replace(/\b(prof\.?|professor|dr\.?|mr\.?|mrs\.?|ms\.?|sir|madam|ma'am|mam|faculty|teacher)\b/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}
function resolveResourceFromParsed(parsed, faculty, rooms) {
  const query = normalizeName(parsed.resource);
  if (!query) return null;
  if (parsed.resourceType === "faculty") {
    const exact = faculty.find(
      (f) => normalizeName(f.name) === query || normalizeName(f.displayName) === query
    );
    if (exact) return { id: exact.id, name: exact.name, type: "faculty" };
    const partial = faculty.find(
      (f) => normalizeName(f.name).includes(query) || query.includes(normalizeName(f.name)) || normalizeName(f.displayName).includes(query)
    );
    if (partial) return { id: partial.id, name: partial.name, type: "faculty" };
  } else {
    const exactRoom = rooms.find(
      (r) => normalizeName(r.name) === query || normalizeName(r.name).replace("room ", "") === query.replace("room ", "")
    );
    if (exactRoom) {
      return {
        id: exactRoom.id,
        name: exactRoom.name,
        type: exactRoom.type === "lab" ? "lab" : "room"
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
        type: partialRoom.type === "lab" ? "lab" : "room"
      };
    }
  }
  const anyRoom = rooms.find((r) => {
    const rn = normalizeName(r.name);
    return rn === query || rn.includes(query) || query.includes(rn);
  });
  if (anyRoom) {
    return { id: anyRoom.id, name: anyRoom.name, type: anyRoom.type === "lab" ? "lab" : "room" };
  }
  const anyFaculty = faculty.find((f) => {
    const fn = normalizeName(f.name);
    return fn === query || fn.includes(query) || query.includes(fn);
  });
  if (anyFaculty) {
    return { id: anyFaculty.id, name: anyFaculty.name, type: "faculty" };
  }
  return null;
}
function getResourceFreeWindowsLabel(resourceId, resourceType, availability) {
  const slots = availability.filter((s) => s.resourceId === resourceId && s.resourceType === resourceType && s.isFree).sort((a, b) => parseTimeToMinutes(a.startTime) - parseTimeToMinutes(b.startTime));
  if (slots.length === 0) return "No recorded free period";
  return slots.map((s) => `${formatRangeShort(s.startTime, s.endTime)}`).join(", ");
}
function checkClassConflict(params) {
  const clash = params.timetable.find(
    (e) => e.id !== params.excludeEntryId && e.classId === params.classId && rangesOverlap(e.startTime, e.endTime, params.startTime, params.endTime)
  );
  if (clash) {
    return {
      hasConflict: true,
      reason: `${clash.className} already has ${clash.subjectName} (${formatRangeShort(
        clash.startTime,
        clash.endTime
      )})`
    };
  }
  return { hasConflict: false, reason: null };
}
function validateTimetable(timetable, rooms, unavailableConstraints = []) {
  const conflicts = [];
  const roomMap = new Map(rooms.map((r) => [r.id, r]));
  for (let i = 0; i < timetable.length; i++) {
    const a = timetable[i];
    const roomA = roomMap.get(a.roomId);
    if (a.subjectType === "lab" && roomA && roomA.type !== "lab") {
      conflicts.push(
        `Lab rule violation: ${a.className} ${a.subjectName} is assigned to non-lab room ${a.roomName}.`
      );
    }
    if (a.status !== "Conflict") {
      for (const c of unavailableConstraints) {
        if (!rangesOverlap(c.unavailableFrom, c.unavailableUntil, a.startTime, a.endTime)) continue;
        if (c.resourceType === "faculty" && a.facultyId === c.resourceId) {
          conflicts.push(
            `Unavailable faculty: ${a.facultyName} cannot take ${a.className} ${a.subjectName} (${formatRangeShort(
              a.startTime,
              a.endTime
            )}).`
          );
        }
        if ((c.resourceType === "room" || c.resourceType === "lab") && a.roomId === c.resourceId) {
          conflicts.push(
            `Unavailable room: ${a.roomName} cannot host ${a.className} ${a.subjectName} (${formatRangeShort(
              a.startTime,
              a.endTime
            )}).`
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
            a.endTime
          )}.`
        );
      }
      if (a.classId === b.classId) {
        conflicts.push(
          `Class conflict: ${a.className} has both ${a.subjectName} and ${b.subjectName} during ${formatRangeShort(
            a.startTime,
            a.endTime
          )}.`
        );
      }
      if (a.roomId === b.roomId) {
        conflicts.push(
          `Room conflict: ${a.roomName} booked for both ${a.className} (${a.subjectName}) and ${b.className} (${b.subjectName}) during ${formatRangeShort(
            a.startTime,
            a.endTime
          )}.`
        );
      }
    }
  }
  return { valid: conflicts.length === 0, conflicts };
}
function validateSingleChange(params) {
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
    checkExplicitRoomFree
  } = params;
  const classCheck = checkClassConflict({
    classId: entry.classId,
    startTime: proposedStartTime,
    endTime: proposedEndTime,
    timetable,
    excludeEntryId: entry.id
  });
  const facultyClash = timetable.find(
    (e) => e.id !== entry.id && e.facultyId === proposedFacultyId && rangesOverlap(e.startTime, e.endTime, proposedStartTime, proposedEndTime)
  );
  const facultyLeave = unavailableConstraints.find(
    (c) => c.resourceType === "faculty" && c.resourceId === proposedFacultyId && rangesOverlap(c.unavailableFrom, c.unavailableUntil, proposedStartTime, proposedEndTime)
  );
  const roomClash = timetable.find(
    (e) => e.id !== entry.id && e.roomId === proposedRoom.id && rangesOverlap(e.startTime, e.endTime, proposedStartTime, proposedEndTime)
  );
  const roomOutage = unavailableConstraints.find(
    (c) => (c.resourceType === "room" || c.resourceType === "lab") && c.resourceId === proposedRoom.id && rangesOverlap(c.unavailableFrom, c.unavailableUntil, proposedStartTime, proposedEndTime)
  );
  const roomTypeMismatch = entry.subjectType === "lab" && proposedRoom.type !== "lab";
  let availabilityIssue = false;
  const availabilityDetails = [];
  if (facultyLeave) {
    availabilityIssue = true;
    availabilityDetails.push(
      `Faculty unavailable (${facultyLeave.reason}, ${formatRangeShort(
        facultyLeave.unavailableFrom,
        facultyLeave.unavailableUntil
      )})`
    );
  } else if (checkExplicitFacultyFree) {
    const isFree = availability.some(
      (slot) => slot.resourceType === "faculty" && slot.resourceId === proposedFacultyId && slot.isFree && coversInterval(slot.startTime, slot.endTime, proposedStartTime, proposedEndTime)
    );
    if (!isFree) {
      availabilityIssue = true;
      const win = getResourceFreeWindowsLabel(proposedFacultyId, "faculty", availability);
      availabilityDetails.push(
        `Faculty not free at ${formatRangeShort(proposedStartTime, proposedEndTime)} (free: ${win})`
      );
    }
  }
  if (roomOutage) {
    availabilityIssue = true;
    availabilityDetails.push(
      `Room unavailable (${roomOutage.reason}, ${formatRangeShort(
        roomOutage.unavailableFrom,
        roomOutage.unavailableUntil
      )})`
    );
  } else if (checkExplicitRoomFree) {
    const isFree = availability.some(
      (slot) => slot.resourceType === "room" && slot.resourceId === proposedRoom.id && slot.isFree && coversInterval(slot.startTime, slot.endTime, proposedStartTime, proposedEndTime)
    );
    if (!isFree) {
      availabilityIssue = true;
      const win = getResourceFreeWindowsLabel(proposedRoom.id, "room", availability);
      availabilityDetails.push(
        `${proposedRoom.name} available only during ${win}`
      );
    }
  }
  const facultyConflict = Boolean(facultyClash);
  const classConflict = classCheck.hasConflict;
  const roomConflict = Boolean(roomClash);
  const isValid = !facultyConflict && !classConflict && !roomConflict && !roomTypeMismatch && !availabilityIssue;
  const issues = [];
  if (facultyConflict && facultyClash) {
    issues.push(`Faculty conflict with ${facultyClash.className} ${facultyClash.subjectName}`);
  }
  if (classConflict && classCheck.reason) issues.push(classCheck.reason);
  if (roomConflict && roomClash) {
    issues.push(`Room conflict with ${roomClash.className} ${roomClash.subjectName}`);
  }
  if (roomTypeMismatch) issues.push("Lab session requires a laboratory");
  if (availabilityIssue) issues.push(...availabilityDetails);
  return {
    facultyConflict,
    facultyConflictDetail: facultyClash ? `Already teaching ${facultyClash.className} ${facultyClash.subjectName} (${formatRangeShort(
      facultyClash.startTime,
      facultyClash.endTime
    )})` : null,
    classConflict,
    classConflictDetail: classCheck.reason,
    roomConflict,
    roomConflictDetail: roomClash ? `Occupied by ${roomClash.className} ${roomClash.subjectName} (${formatRangeShort(
      roomClash.startTime,
      roomClash.endTime
    )})` : null,
    roomTypeMismatch,
    roomTypeMismatchDetail: roomTypeMismatch ? `${proposedRoom.name} is a regular classroom, not a laboratory` : null,
    availabilityIssue,
    availabilityIssueDetail: availabilityDetails.length > 0 ? availabilityDetails.join("; ") : null,
    isValid,
    summary: isValid ? "Passed all conflict & availability checks" : issues.join(" \xB7 ")
  };
}
function findAvailableFaculty(params) {
  const { entry, faculty, rooms, timetable, availability, unavailableConstraints } = params;
  const currentRoom = rooms.find((r) => r.id === entry.roomId);
  if (!currentRoom) return [];
  const candidates = [];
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
      checkExplicitRoomFree: false
    });
    const freeLabel = getResourceFreeWindowsLabel(fac.id, "faculty", availability);
    const existingLoad = timetable.filter((t) => t.facultyId === fac.id).length;
    let score = 0;
    const reasons = [];
    if (validation.isValid) {
      score += 100;
      reasons.push(`Free during ${freeLabel}`);
      if (existingLoad === 0) {
        score += 20;
        reasons.push("no other scheduled lectures today (balanced workload)");
      } else {
        score += Math.max(0, 12 - existingLoad * 5);
        reasons.push(`currently assigned ${existingLoad} lecture today`);
      }
      if (fac.specialization.toLowerCase().includes("algorithm") || fac.specialization.toLowerCase().includes("data")) {
        score += 8;
      }
      const freeWindowMinutes = availability.filter((s) => s.resourceId === fac.id && s.resourceType === "faculty" && s.isFree).reduce((sum, s) => sum + (parseTimeToMinutes(s.endTime) - parseTimeToMinutes(s.startTime)), 0);
      if (freeWindowMinutes >= 120 && existingLoad === 0) score += 10;
    }
    candidates.push({
      id: `cand-fac-${entry.id}-${fac.id}`,
      kind: "faculty",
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
      reason: validation.isValid ? `${fac.displayName} is ${reasons.join(", ")}, and passes faculty, class, and room conflict checks.` : validation.summary,
      validation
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
function findAvailableRoom(params) {
  const { entry, rooms, timetable, availability, unavailableConstraints } = params;
  const requiredRoomType = entry.subjectType === "lab" ? "lab" : "classroom";
  const sameSlotCandidates = [];
  const timeShiftCandidates = [];
  for (const room of rooms) {
    if (room.id === entry.roomId) continue;
    if (requiredRoomType === "lab" && room.type !== "lab") {
      continue;
    }
    const freeLabel = getResourceFreeWindowsLabel(room.id, "room", availability);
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
      checkExplicitRoomFree: true
    });
    sameSlotCandidates.push({
      id: `cand-room-${entry.id}-${room.id}`,
      kind: "room",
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
      reason: validation.isValid ? `${room.name} (${room.type}) is available during ${formatRangeShort(
        entry.startTime,
        entry.endTime
      )} with no conflicts.` : validation.summary,
      validation
    });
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
          checkExplicitRoomFree: true
        });
        if (shiftValidation.isValid) {
          timeShiftCandidates.push({
            id: `cand-shift-${entry.id}-${room.id}-${slot.startTime}`,
            kind: "time-shift",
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
              slot.endTime
            )}`,
            available: true,
            isRecommended: false,
            isTimeShift: true,
            score: 70,
            reason: `No same-slot lab exists at ${formatRangeShort(
              entry.startTime,
              entry.endTime
            )}, but shifting to ${formatRange12h(slot.startTime, slot.endTime)} in ${room.name} satisfies all faculty, class, room, and lab constraints.`,
            validation: shiftValidation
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
function generateReschedulingPlan(params) {
  const { parsed, faculty, rooms, timetable, availability, unavailableConstraints } = params;
  const timetableHealthBefore = validateTimetable(timetable, rooms, unavailableConstraints);
  if (parsed.intent === "no_disruption") {
    return {
      parsed,
      resolvedResource: null,
      affectedPlans: [],
      overallStatus: "no_disruption",
      summaryMessage: "No disruption needed. Today\u2019s timetable remains unchanged with all scheduled classes preserved.",
      totalAffected: 0,
      totalResolvableSameSlot: 0,
      totalUnresolvableSameSlot: 0,
      timetableHealthBefore
    };
  }
  if (parsed.needsClarification) {
    return {
      parsed,
      resolvedResource: null,
      affectedPlans: [],
      overallStatus: "needs_clarification",
      summaryMessage: parsed.clarificationQuestion || "Please clarify the disruption details.",
      totalAffected: 0,
      totalResolvableSameSlot: 0,
      totalUnresolvableSameSlot: 0,
      timetableHealthBefore
    };
  }
  const fromStr = parsed.unavailableFrom === "start_of_day" ? "10:00" : parseTimeToMinutes(parsed.unavailableFrom) >= 0 ? formatMinutesTo24h(parseTimeToMinutes(parsed.unavailableFrom)) : "10:00";
  const untilStr = parsed.unavailableUntil === "end_of_day" ? "13:00" : parseTimeToMinutes(parsed.unavailableUntil) >= 0 ? formatMinutesTo24h(parseTimeToMinutes(parsed.unavailableUntil)) : "13:00";
  if (parsed.intent === "reschedule") {
    const targetEntry = timetable.find((e) => {
      const classOk = !parsed.targetClass ? true : e.className.toLowerCase() === parsed.targetClass.trim().toLowerCase();
      const subjOk = !parsed.targetSubject ? true : e.subjectName.toLowerCase().includes(parsed.targetSubject.trim().toLowerCase()) || parsed.targetSubject.trim().toLowerCase().includes(e.subjectName.toLowerCase());
      return classOk && subjOk;
    });
    if (!targetEntry) {
      return {
        parsed,
        resolvedResource: null,
        affectedPlans: [],
        overallStatus: "needs_clarification",
        summaryMessage: "Which scheduled class would you like to move or reassign? (e.g., SY-A DSA, SY-A DBMS Lab, SY-B DSA, or SY-B Maths)",
        totalAffected: 0,
        totalResolvableSameSlot: 0,
        totalUnresolvableSameSlot: 0,
        timetableHealthBefore
      };
    }
    const nextFac = parsed.targetFaculty ? faculty.find(
      (f) => normalizeName(f.name) === normalizeName(parsed.targetFaculty) || normalizeName(f.displayName).includes(normalizeName(parsed.targetFaculty))
    ) : faculty.find((f) => f.id === targetEntry.facultyId);
    const nextRoom = parsed.targetRoom ? rooms.find(
      (r) => normalizeName(r.name) === normalizeName(parsed.targetRoom) || normalizeName(r.name).includes(normalizeName(parsed.targetRoom))
    ) : rooms.find((r) => r.id === targetEntry.roomId);
    if (!nextFac || !nextRoom) {
      return {
        parsed,
        resolvedResource: null,
        affectedPlans: [],
        overallStatus: "needs_clarification",
        summaryMessage: `Could not match the requested faculty or room (${parsed.targetFaculty || parsed.targetRoom || ""}) in today's directory.`,
        totalAffected: 0,
        totalResolvableSameSlot: 0,
        totalUnresolvableSameSlot: 0,
        timetableHealthBefore
      };
    }
    const reqStart = parsed.targetStartTime && parseTimeToMinutes(parsed.targetStartTime) >= 0 ? formatMinutesTo24h(parseTimeToMinutes(parsed.targetStartTime)) : targetEntry.startTime;
    const reqEnd = parsed.targetEndTime && parseTimeToMinutes(parsed.targetEndTime) > parseTimeToMinutes(reqStart) ? formatMinutesTo24h(parseTimeToMinutes(parsed.targetEndTime)) : parsed.targetStartTime ? formatMinutesTo24h(parseTimeToMinutes(reqStart) + 60) : targetEntry.endTime;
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
      checkExplicitRoomFree: roomChanged || timeChanged
    });
    const isTimeShift = timeChanged;
    const labelParts = [];
    if (facultyChanged) labelParts.push(nextFac.displayName);
    if (roomChanged) labelParts.push(nextRoom.name);
    if (timeChanged) labelParts.push(formatRange12h(reqStart, reqEnd));
    const changeLabel = labelParts.length > 0 ? labelParts.join(" \xB7 ") : "No change requested";
    const cand = {
      id: `cand-direct-${targetEntry.id}`,
      kind: timeChanged ? "time-shift" : roomChanged ? "room" : "faculty",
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
      reason: validation.isValid ? `Requested change (${changeLabel}) passes faculty, class, room, and lab constraints.` : validation.summary,
      validation
    };
    return {
      parsed: {
        ...parsed,
        resource: `${targetEntry.className} ${targetEntry.subjectName}`,
        resourceType: targetEntry.subjectType === "lab" ? "lab" : roomChanged ? "room" : "faculty",
        unavailableFrom: reqStart,
        unavailableUntil: reqEnd,
        affectedClasses: [
          `${targetEntry.className} ${targetEntry.subjectName} (${formatRangeShort(
            targetEntry.startTime,
            targetEntry.endTime
          )})`
        ]
      },
      resolvedResource: {
        id: roomChanged ? nextRoom.id : nextFac.id,
        name: `${targetEntry.className} ${targetEntry.subjectName}`,
        type: roomChanged ? nextRoom.type === "lab" ? "lab" : "room" : "faculty"
      },
      affectedPlans: [
        {
          entry: targetEntry,
          issueSummary: `Direct reschedule request: update ${targetEntry.className} ${targetEntry.subjectName} to ${changeLabel}.`,
          sameSlotCandidates: [cand],
          timeShiftCandidates: [],
          recommendedCandidate: validation.isValid ? cand : null,
          canRescheduleSameSlot: validation.isValid,
          unresolvedReason: validation.isValid ? null : `Requested change blocked: ${validation.summary}`
        }
      ],
      overallStatus: validation.isValid ? "resolvable" : "unresolvable",
      summaryMessage: validation.isValid ? `Requested change for ${targetEntry.className} ${targetEntry.subjectName} passed all conflict checks.` : `Cannot apply requested change: ${validation.summary}`,
      totalAffected: 1,
      totalResolvableSameSlot: validation.isValid ? 1 : 0,
      totalUnresolvableSameSlot: validation.isValid ? 0 : 1,
      timetableHealthBefore
    };
  }
  const resolvedResource = resolveResourceFromParsed(parsed, faculty, rooms);
  if (!resolvedResource) {
    return {
      parsed,
      resolvedResource: null,
      affectedPlans: [],
      overallStatus: "needs_clarification",
      summaryMessage: `Could not match "${parsed.resource}" to any faculty member, classroom, or laboratory in today's directory. Available faculty: ${faculty.map((f) => f.name).join(", ")}. Rooms & labs: ${rooms.map((r) => r.name).join(", ")}.`,
      totalAffected: 0,
      totalResolvableSameSlot: 0,
      totalUnresolvableSameSlot: 0,
      timetableHealthBefore
    };
  }
  const normalizedParsed = {
    ...parsed,
    resource: resolvedResource.name,
    resourceType: resolvedResource.type,
    unavailableFrom: fromStr,
    unavailableUntil: untilStr
  };
  if (parsed.intent === "availability") {
    const activeConstraintsToClear = unavailableConstraints.filter(
      (c) => c.resourceId === resolvedResource.id && rangesOverlap(c.unavailableFrom, c.unavailableUntil, fromStr, untilStr)
    );
    const scheduledClassesForResource = timetable.filter((entry) => {
      if (!rangesOverlap(entry.startTime, entry.endTime, fromStr, untilStr)) return false;
      return resolvedResource.type === "faculty" ? entry.facultyId === resolvedResource.id : entry.roomId === resolvedResource.id;
    });
    const availResourceType = resolvedResource.type === "faculty" ? "faculty" : "room";
    const unbookedSlotsToMarkFree = STANDARD_SLOTS.filter((slot) => {
      if (!rangesOverlap(slot.startTime, slot.endTime, fromStr, untilStr)) return false;
      const isBooked = scheduledClassesForResource.some(
        (e) => rangesOverlap(e.startTime, e.endTime, slot.startTime, slot.endTime)
      );
      if (isBooked) return false;
      const alreadyRecorded = availability.some(
        (a) => a.resourceType === availResourceType && a.resourceId === resolvedResource.id && a.isFree && coversInterval(a.startTime, a.endTime, slot.startTime, slot.endTime)
      );
      return !alreadyRecorded;
    }).map((s) => ({ startTime: s.startTime, endTime: s.endTime }));
    const alreadyAvailable = activeConstraintsToClear.length === 0 && unbookedSlotsToMarkFree.length === 0;
    let summaryMessage2;
    if (activeConstraintsToClear.length > 0) {
      summaryMessage2 = `${resolvedResource.name} is currently marked unavailable. You can restore availability and clear the active leave/outage restriction below.`;
    } else if (unbookedSlotsToMarkFree.length > 0) {
      summaryMessage2 = `${resolvedResource.name} has no active leave/outage. You can also record ${unbookedSlotsToMarkFree.map((s) => formatRangeShort(s.startTime, s.endTime)).join(", ")} as verified free time for substitution use.`;
    } else {
      summaryMessage2 = `${resolvedResource.name} is already available as scheduled during ${formatRange12h(
        fromStr,
        untilStr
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
        alreadyAvailable
      },
      overallStatus: "availability_update",
      summaryMessage: summaryMessage2,
      totalAffected: 0,
      totalResolvableSameSlot: 0,
      totalUnresolvableSameSlot: 0,
      timetableHealthBefore
    };
  }
  const tempConstraint = {
    id: "preview-constraint",
    disruptionId: "preview",
    resourceId: resolvedResource.id,
    resourceName: resolvedResource.name,
    resourceType: resolvedResource.type,
    unavailableFrom: fromStr,
    unavailableUntil: untilStr,
    reason: parsed.reason || "Unavailable"
  };
  const combinedConstraints = [...unavailableConstraints, tempConstraint];
  const affectedEntries = timetable.filter((entry) => {
    if (!rangesOverlap(entry.startTime, entry.endTime, fromStr, untilStr)) return false;
    if (resolvedResource.type === "faculty") {
      return entry.facultyId === resolvedResource.id;
    }
    return entry.roomId === resolvedResource.id;
  });
  normalizedParsed.affectedClasses = affectedEntries.map(
    (e) => `${e.className} ${e.subjectName} (${formatRangeShort(e.startTime, e.endTime)})`
  );
  if (affectedEntries.length === 0) {
    return {
      parsed: normalizedParsed,
      resolvedResource,
      affectedPlans: [],
      overallStatus: "no_impact",
      summaryMessage: `${resolvedResource.name} has no scheduled classes during ${formatRange12h(
        fromStr,
        untilStr
      )}. No timetable updates are required.`,
      totalAffected: 0,
      totalResolvableSameSlot: 0,
      totalUnresolvableSameSlot: 0,
      timetableHealthBefore
    };
  }
  const workingTimetable = timetable.map((e) => ({ ...e }));
  const affectedPlans = [];
  for (const entry of affectedEntries) {
    if (resolvedResource.type === "faculty") {
      const sameSlotCandidates = findAvailableFaculty({
        entry,
        faculty,
        rooms,
        timetable: workingTimetable,
        availability,
        unavailableConstraints: combinedConstraints
      });
      const recommended = sameSlotCandidates.find((c) => c.isRecommended) ?? null;
      if (recommended) {
        const idx = workingTimetable.findIndex((e) => e.id === entry.id);
        if (idx >= 0) {
          workingTimetable[idx] = {
            ...workingTimetable[idx],
            facultyId: recommended.proposedFacultyId,
            facultyName: recommended.proposedFacultyName
          };
        }
      }
      affectedPlans.push({
        entry,
        issueSummary: `${resolvedResource.name} is unavailable (${parsed.reason}) during ${formatRange12h(
          entry.startTime,
          entry.endTime
        )}.`,
        sameSlotCandidates,
        timeShiftCandidates: [],
        recommendedCandidate: recommended,
        canRescheduleSameSlot: Boolean(recommended),
        unresolvedReason: recommended ? null : `No available faculty member is free during ${formatRange12h(
          entry.startTime,
          entry.endTime
        )} without causing a conflict.`
      });
    } else {
      const { sameSlotCandidates, timeShiftCandidates } = findAvailableRoom({
        entry,
        rooms,
        timetable: workingTimetable,
        availability,
        unavailableConstraints: combinedConstraints
      });
      const recommended = sameSlotCandidates.find((c) => c.isRecommended) ?? null;
      if (recommended) {
        const idx = workingTimetable.findIndex((e) => e.id === entry.id);
        if (idx >= 0) {
          workingTimetable[idx] = {
            ...workingTimetable[idx],
            roomId: recommended.proposedRoomId,
            roomName: recommended.proposedRoomName
          };
        }
      }
      const requiredKind = entry.subjectType === "lab" ? "laboratory" : "classroom";
      const availDetails = sameSlotCandidates.map((c) => `${c.resourceName} (${c.availabilityLabel.toLowerCase()})`).join(", ");
      affectedPlans.push({
        entry,
        issueSummary: `${resolvedResource.name} is unavailable (${parsed.reason}) during ${formatRange12h(
          entry.startTime,
          entry.endTime
        )}.`,
        sameSlotCandidates,
        timeShiftCandidates,
        recommendedCandidate: recommended,
        canRescheduleSameSlot: Boolean(recommended),
        unresolvedReason: recommended ? null : `Cannot reschedule ${entry.className} ${entry.subjectName} in the ${formatRange12h(
          entry.startTime,
          entry.endTime
        )} slot: no alternative ${requiredKind} is available during that period.${availDetails ? ` Checked: ${availDetails}.` : ""}`
      });
    }
  }
  const totalAffected = affectedPlans.length;
  const totalResolvableSameSlot = affectedPlans.filter((p) => p.canRescheduleSameSlot).length;
  const totalUnresolvableSameSlot = totalAffected - totalResolvableSameSlot;
  let overallStatus;
  let summaryMessage;
  if (totalResolvableSameSlot === totalAffected) {
    overallStatus = "resolvable";
    summaryMessage = `Identified ${totalAffected} affected class${totalAffected > 1 ? "es" : ""} and found conflict-free replacement${totalAffected > 1 ? "s" : ""} within the original time slot.`;
  } else if (totalResolvableSameSlot > 0) {
    overallStatus = "partial";
    summaryMessage = `${totalResolvableSameSlot} of ${totalAffected} affected classes have valid same-slot replacements; ${totalUnresolvableSameSlot} require manual review or a time shift.`;
  } else {
    overallStatus = "unresolvable";
    summaryMessage = affectedPlans[0]?.unresolvedReason || "No valid same-slot replacement found.";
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
    timetableHealthBefore
  };
}
function buildNotificationMessage(params) {
  const origRange = formatRange12h(params.originalStartTime, params.originalEndTime);
  const newRange = formatRange12h(params.newStartTime, params.newEndTime);
  if (params.isUnresolved) {
    return `NOTICE: ${params.className} students are informed that today's ${params.subjectName} scheduled from ${origRange} in ${params.originalRoom} is currently affected due to ${params.reason || "a resource outage"} and no replacement ${params.subjectName.toLowerCase().includes("lab") ? "laboratory" : "room"} is available in the same slot. Further updates will be shared by the coordinator.`;
  }
  const timeChanged = params.originalStartTime !== params.newStartTime || params.originalEndTime !== params.newEndTime;
  const facultyChanged = params.originalFaculty !== params.newFaculty;
  const roomChanged = params.originalRoom !== params.newRoom;
  const updates = [];
  if (timeChanged) updates.push(`rescheduled to ${newRange}`);
  if (roomChanged) updates.push(`shifted to ${params.newRoom}`);
  if (facultyChanged) updates.push(`reassigned to ${params.newFaculty}`);
  const detail = updates.length > 0 ? updates.join(" and ") : "confirmed as scheduled";
  return `NOTICE: ${params.className} students are informed that today's ${params.subjectName} scheduled from ${origRange} has been ${detail}. Please follow the updated timetable.`;
}
function fallbackParseDisruption(rawInput, faculty, rooms, _timetable) {
  const text = rawInput.trim();
  const lower = text.toLowerCase();
  if (/^no disruption( needed)?\.?$|all good|never ?mind|nothing to change/i.test(text)) {
    return {
      intent: "no_disruption",
      resource: "",
      resourceType: "faculty",
      unavailableFrom: "10:00",
      unavailableUntil: "13:00",
      reason: "No disruption needed",
      affectedClasses: [],
      needsClarification: false,
      confidenceNote: "Parsed by deterministic fallback parser."
    };
  }
  if (text.length < 4) {
    return {
      intent: "unavailability",
      resource: "",
      resourceType: "faculty",
      unavailableFrom: "10:00",
      unavailableUntil: "13:00",
      reason: "Unspecified",
      affectedClasses: [],
      needsClarification: true,
      clarificationQuestion: "Please describe which faculty member, classroom, or laboratory is affected and during which time.",
      clarificationOptions: [
        "Patil sir is on leave after 11.",
        "Lab 2 computers are down today.",
        "Kulkarni sir is unavailable today."
      ]
    };
  }
  const isRescheduleCommand = /\b(move|shift|swap|reassign|change|reschedule|assign)\b/.test(lower);
  if (isRescheduleCommand) {
    const classMatch = text.match(/\b(SY-A|SY-B)\b/i);
    const subjMatch = lower.includes("dbms") ? "DBMS Lab" : lower.includes("maths") || lower.includes("math") ? "Maths" : lower.includes("dsa") ? "DSA" : void 0;
    if (classMatch || subjMatch) {
      let targetRoom;
      for (const room of rooms) {
        const rn = room.name.toLowerCase();
        const num = rn.match(/\d+/)?.[0];
        if (lower.includes(rn) || lower.replace(/\s+/g, "").includes(rn.replace(/\s+/g, "")) || room.type === "classroom" && num && new RegExp(`\\b(?:room\\s*)?${num}\\b`).test(lower)) {
          targetRoom = room.name;
        }
      }
      let targetFaculty;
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
        /(?:from|between|at)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)(?:\s*(?:to|and|-|–)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?))?/
      );
      let targetStartTime;
      let targetEndTime;
      if (rangeM) {
        const s = parseTimeToMinutes(rangeM[1]);
        if (s >= 0) {
          targetStartTime = formatMinutesTo24h(s);
          const e = rangeM[2] ? parseTimeToMinutes(rangeM[2]) : s + 60;
          if (e > s) targetEndTime = formatMinutesTo24h(e);
        }
      }
      return {
        intent: "reschedule",
        resource: targetRoom || targetFaculty || `${classMatch?.[1] ?? ""} ${subjMatch ?? ""}`.trim(),
        resourceType: targetRoom ? rooms.find((r) => r.name === targetRoom)?.type === "lab" ? "lab" : "room" : "faculty",
        unavailableFrom: targetStartTime || "10:00",
        unavailableUntil: targetEndTime || "13:00",
        reason: "Manual reschedule request",
        affectedClasses: [],
        targetClass: classMatch ? classMatch[1].toUpperCase() : void 0,
        targetSubject: subjMatch,
        targetFaculty,
        targetRoom,
        targetStartTime,
        targetEndTime,
        needsClarification: false,
        confidenceNote: "Parsed by deterministic fallback parser."
      };
    }
  }
  let matchedResource = null;
  for (const room of rooms) {
    const rn = room.name.toLowerCase();
    const compact = rn.replace(/\s+/g, "");
    const roomNumMatch = rn.match(/\d+/);
    if (lower.includes(rn) || lower.replace(/\s+/g, "").includes(compact) || room.type === "classroom" && roomNumMatch && new RegExp(`\\b${roomNumMatch[0]}\\b`).test(lower)) {
      matchedResource = { name: room.name, type: room.type === "lab" ? "lab" : "room" };
      break;
    }
  }
  if (!matchedResource) {
    for (const fac of faculty) {
      if (lower.includes(fac.name.toLowerCase())) {
        matchedResource = { name: fac.name, type: "faculty" };
        break;
      }
    }
  }
  if (!matchedResource) {
    if (/\b(lab|laboratory)\b/.test(lower)) {
      return {
        resource: "",
        resourceType: "lab",
        unavailableFrom: "10:00",
        unavailableUntil: "13:00",
        reason: "Equipment issue",
        affectedClasses: [],
        needsClarification: true,
        clarificationQuestion: "Which laboratory is affected, and for which time period?",
        clarificationOptions: [
          "Lab 2 computers are down today.",
          "Lab 1 is unavailable from 12 to 1."
        ]
      };
    }
    if (/\b(room|classroom|class)\b/.test(lower)) {
      return {
        resource: "",
        resourceType: "room",
        unavailableFrom: "10:00",
        unavailableUntil: "13:00",
        reason: "Unavailable",
        affectedClasses: [],
        needsClarification: true,
        clarificationQuestion: "Which classroom number is unavailable, and between what hours?",
        clarificationOptions: [
          "Room 301 is unavailable from 10 to 11.",
          "Room 302 is unavailable from 11 to 12.",
          "Room 303 is unavailable today."
        ]
      };
    }
    if (/\b(sir|madam|mam|prof|professor|faculty|teacher|leave|absent|unavailable)\b/.test(lower)) {
      return {
        resource: "",
        resourceType: "faculty",
        unavailableFrom: "10:00",
        unavailableUntil: "13:00",
        reason: "Leave",
        affectedClasses: [],
        needsClarification: true,
        clarificationQuestion: "Which faculty member is unavailable, and from what time? (e.g., Patil, Kulkarni, Joshi, or Deshmukh)",
        clarificationOptions: [
          "Patil sir is on leave after 11.",
          "Kulkarni sir is unavailable today.",
          "Joshi sir is on leave after 12."
        ]
      };
    }
    return {
      resource: "",
      resourceType: "faculty",
      unavailableFrom: "10:00",
      unavailableUntil: "13:00",
      reason: "Unspecified",
      affectedClasses: [],
      needsClarification: true,
      clarificationQuestion: "I could not identify the affected faculty member, classroom, or laboratory. Please specify who or which room is unavailable and the time window.",
      clarificationOptions: [
        "Patil sir is on leave after 11.",
        "Lab 2 computers are down today.",
        "Deshmukh sir cannot take lectures after 12 PM."
      ]
    };
  }
  let unavailableFrom = "10:00";
  let unavailableUntil = "13:00";
  const rangeMatch = lower.match(
    /(?:from|between)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:to|and|-|–)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/
  );
  const afterMatch = lower.match(
    /(?:after|from|post|starting|onwards(?:\s+from)?)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/
  );
  const beforeMatch = lower.match(
    /(?:before|until|till)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/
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
      unavailableUntil = "13:00";
    }
  } else if (beforeMatch) {
    const endM = parseTimeToMinutes(beforeMatch[1]);
    if (endM >= 0) {
      unavailableFrom = "10:00";
      unavailableUntil = formatMinutesTo24h(endM);
    }
  }
  const isPositiveAvailability = /\b(is available|are available|available today|back from leave|is free|are free|free from|free after|working again|is fixed|are fixed|repaired|reopened|operational|restored)\b/.test(
    lower
  ) && !/\b(not available|unavailable|not free|not working|cannot|can't|won't)\b/.test(lower);
  if (isPositiveAvailability) {
    return {
      intent: "availability",
      resource: matchedResource.name,
      resourceType: matchedResource.type,
      unavailableFrom,
      unavailableUntil,
      reason: matchedResource.type === "faculty" ? "Available" : "Restored / Operational",
      affectedClasses: [],
      needsClarification: false,
      confidenceNote: "Parsed by deterministic fallback parser."
    };
  }
  let reason = "Unavailable";
  if (/computer|pc|system|hardware|projector|power|network|wifi|not working|down|broken|fault|maintenance/.test(lower)) {
    reason = matchedResource.type === "lab" ? "Lab equipment outage" : "Room maintenance / outage";
  } else if (/leave|absent|sick|emergency|personal|medical/.test(lower)) {
    reason = "Leave";
  } else if (/meeting|seminar|workshop|exam|duty|conference/.test(lower)) {
    reason = "Official duty";
  }
  return {
    intent: "unavailability",
    resource: matchedResource.name,
    resourceType: matchedResource.type,
    unavailableFrom,
    unavailableUntil,
    reason,
    affectedClasses: [],
    needsClarification: false,
    confidenceNote: "Parsed by deterministic fallback parser."
  };
}

// server/db.ts
var DATA_DIR = path.resolve(process.cwd(), "data");
var DB_PATH = path.join(DATA_DIR, "classrescue.sqlite");
var ACADEMIC_DATE = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
var dbInstance = null;
function getDb() {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  dbInstance = new DatabaseSync(DB_PATH);
  dbInstance.exec("PRAGMA foreign_keys = ON;");
  dbInstance.exec("PRAGMA journal_mode = WAL;");
  initSchema(dbInstance);
  ensureSeeded(dbInstance);
  return dbInstance;
}
function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS faculty (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      display_name TEXT NOT NULL,
      department TEXT NOT NULL,
      email TEXT NOT NULL,
      specialization TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS classes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      semester TEXT NOT NULL,
      division TEXT NOT NULL,
      student_count INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('lecture', 'lab')),
      department TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('classroom', 'lab')),
      building TEXT NOT NULL,
      capacity INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS availability_slots (
      id TEXT PRIMARY KEY,
      resource_id TEXT NOT NULL,
      resource_type TEXT NOT NULL CHECK (resource_type IN ('faculty', 'room')),
      day_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      is_free INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS timetable (
      id TEXT PRIMARY KEY,
      class_id TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      faculty_id TEXT NOT NULL,
      room_id TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('Scheduled', 'Confirmed', 'Modified', 'Conflict')),
      original_faculty_id TEXT,
      original_room_id TEXT,
      original_start_time TEXT,
      original_end_time TEXT,
      disruption_id TEXT,
      change_note TEXT,
      FOREIGN KEY (class_id) REFERENCES classes(id),
      FOREIGN KEY (subject_id) REFERENCES subjects(id),
      FOREIGN KEY (faculty_id) REFERENCES faculty(id),
      FOREIGN KEY (room_id) REFERENCES rooms(id)
    );

    CREATE TABLE IF NOT EXISTS disruptions (
      id TEXT PRIMARY KEY,
      raw_input TEXT NOT NULL,
      resource_id TEXT,
      resource_name TEXT NOT NULL,
      resource_type TEXT NOT NULL CHECK (resource_type IN ('faculty', 'room', 'lab')),
      unavailable_from TEXT NOT NULL,
      unavailable_until TEXT NOT NULL,
      reason TEXT NOT NULL,
      parser_source TEXT NOT NULL CHECK (parser_source IN ('gemini', 'fallback')),
      status TEXT NOT NULL CHECK (status IN ('Resolved', 'Unresolved', 'No Impact')),
      affected_count INTEGER NOT NULL DEFAULT 0,
      resolved_count INTEGER NOT NULL DEFAULT 0,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS unavailable_constraints (
      id TEXT PRIMARY KEY,
      disruption_id TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      resource_name TEXT NOT NULL,
      resource_type TEXT NOT NULL CHECK (resource_type IN ('faculty', 'room', 'lab')),
      unavailable_from TEXT NOT NULL,
      unavailable_until TEXT NOT NULL,
      reason TEXT NOT NULL,
      FOREIGN KEY (disruption_id) REFERENCES disruptions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS rescheduling_history (
      id TEXT PRIMARY KEY,
      disruption_id TEXT NOT NULL,
      timetable_id TEXT NOT NULL,
      class_name TEXT NOT NULL,
      subject_name TEXT NOT NULL,
      original_faculty TEXT NOT NULL,
      new_faculty TEXT NOT NULL,
      original_room TEXT NOT NULL,
      new_room TEXT NOT NULL,
      original_time TEXT NOT NULL,
      new_time TEXT NOT NULL,
      reason TEXT NOT NULL,
      change_type TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      disruption_id TEXT NOT NULL,
      class_name TEXT NOT NULL,
      subject_name TEXT NOT NULL,
      original_time TEXT NOT NULL,
      new_time TEXT NOT NULL,
      new_faculty TEXT NOT NULL,
      new_room TEXT NOT NULL,
      severity TEXT NOT NULL CHECK (severity IN ('update', 'alert')),
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}
function ensureSeeded(db) {
  const row = db.prepare("SELECT COUNT(*) AS count FROM faculty").get();
  if (!row || row.count === 0) {
    seedDatabase(db);
  }
}
function resetDemoData() {
  const db = getDb();
  db.exec("BEGIN TRANSACTION;");
  try {
    db.exec(`
      DELETE FROM notifications;
      DELETE FROM rescheduling_history;
      DELETE FROM unavailable_constraints;
      DELETE FROM disruptions;
      DELETE FROM timetable;
      DELETE FROM availability_slots;
      DELETE FROM subjects;
      DELETE FROM rooms;
      DELETE FROM classes;
      DELETE FROM faculty;
    `);
    seedDatabase(db);
    db.exec("COMMIT;");
  } catch (err) {
    db.exec("ROLLBACK;");
    throw err;
  }
}
function seedDatabase(db) {
  const insertFaculty = db.prepare(`
    INSERT INTO faculty (id, name, display_name, department, email, specialization)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const facultyRows = [
    ["fac-patil", "Patil", "Prof. Patil", "Computer Engineering", "patil@college.edu", "Data Structures & Algorithms"],
    ["fac-kulkarni", "Kulkarni", "Prof. Kulkarni", "Computer Engineering", "kulkarni@college.edu", "Database Management Systems"],
    ["fac-joshi", "Joshi", "Prof. Joshi", "Applied Sciences", "joshi@college.edu", "Engineering Mathematics"],
    ["fac-deshmukh", "Deshmukh", "Prof. Deshmukh", "Computer Engineering", "deshmukh@college.edu", "Algorithms & Operating Systems"]
  ];
  for (const f of facultyRows) insertFaculty.run(...f);
  const insertClass = db.prepare(`
    INSERT INTO classes (id, name, semester, division, student_count)
    VALUES (?, ?, ?, ?, ?)
  `);
  insertClass.run("cls-sya", "SY-A", "Semester IV", "A", 64);
  insertClass.run("cls-syb", "SY-B", "Semester IV", "B", 62);
  const insertSubject = db.prepare(`
    INSERT INTO subjects (id, code, name, type, department)
    VALUES (?, ?, ?, ?, ?)
  `);
  insertSubject.run("sub-dsa", "CS201", "DSA", "lecture", "Computer Engineering");
  insertSubject.run("sub-dbms-lab", "CS204L", "DBMS Lab", "lab", "Computer Engineering");
  insertSubject.run("sub-maths", "MA202", "Maths", "lecture", "Applied Sciences");
  const insertRoom = db.prepare(`
    INSERT INTO rooms (id, name, type, building, capacity)
    VALUES (?, ?, ?, ?, ?)
  `);
  insertRoom.run("room-301", "Room 301", "classroom", "Academic Block A", 70);
  insertRoom.run("room-302", "Room 302", "classroom", "Academic Block A", 70);
  insertRoom.run("room-303", "Room 303", "classroom", "Academic Block A", 70);
  insertRoom.run("room-lab1", "Lab 1", "lab", "Computing Wing", 36);
  insertRoom.run("room-lab2", "Lab 2", "lab", "Computing Wing", 36);
  const insertAvail = db.prepare(`
    INSERT INTO availability_slots (id, resource_id, resource_type, day_date, start_time, end_time, is_free)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `);
  insertAvail.run("av-joshi-1", "fac-joshi", "faculty", ACADEMIC_DATE, "10:00", "12:00");
  insertAvail.run("av-deshmukh-1", "fac-deshmukh", "faculty", ACADEMIC_DATE, "11:00", "13:00");
  insertAvail.run("av-kulkarni-1", "fac-kulkarni", "faculty", ACADEMIC_DATE, "12:00", "13:00");
  insertAvail.run("av-room303-1", "room-303", "room", ACADEMIC_DATE, "10:00", "13:00");
  insertAvail.run("av-lab1-1", "room-lab1", "room", ACADEMIC_DATE, "12:00", "13:00");
  const insertTimetable = db.prepare(`
    INSERT INTO timetable (
      id, class_id, subject_id, faculty_id, room_id, start_time, end_time, date, status,
      original_faculty_id, original_room_id, original_start_time, original_end_time, disruption_id, change_note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL)
  `);
  insertTimetable.run("tt-1", "cls-sya", "sub-dsa", "fac-patil", "room-301", "10:00", "11:00", ACADEMIC_DATE, "Scheduled");
  insertTimetable.run("tt-2", "cls-sya", "sub-dbms-lab", "fac-kulkarni", "room-lab2", "11:00", "12:00", ACADEMIC_DATE, "Scheduled");
  insertTimetable.run("tt-3", "cls-syb", "sub-dsa", "fac-patil", "room-302", "11:00", "12:00", ACADEMIC_DATE, "Scheduled");
  insertTimetable.run("tt-4", "cls-syb", "sub-maths", "fac-joshi", "room-302", "12:00", "13:00", ACADEMIC_DATE, "Scheduled");
}
function getFaculty() {
  const rows = getDb().prepare("SELECT id, name, display_name, department, email, specialization FROM faculty ORDER BY name ASC").all();
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    displayName: r.display_name,
    department: r.department,
    email: r.email,
    specialization: r.specialization
  }));
}
function getClasses() {
  const rows = getDb().prepare("SELECT id, name, semester, division, student_count FROM classes ORDER BY name ASC").all();
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    semester: String(r.semester),
    division: String(r.division),
    studentCount: Number(r.student_count)
  }));
}
function getSubjects() {
  const rows = getDb().prepare("SELECT id, code, name, type, department FROM subjects ORDER BY code ASC").all();
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    type: r.type,
    department: r.department
  }));
}
function getRooms() {
  const rows = getDb().prepare("SELECT id, name, type, building, capacity FROM rooms ORDER BY type ASC, name ASC").all();
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    type: String(r.type),
    building: String(r.building),
    capacity: Number(r.capacity)
  }));
}
function getAvailability() {
  const rows = getDb().prepare(
    "SELECT id, resource_id, resource_type, day_date, start_time, end_time, is_free FROM availability_slots ORDER BY resource_type ASC, start_time ASC"
  ).all();
  return rows.map((r) => ({
    id: String(r.id),
    resourceId: String(r.resource_id),
    resourceType: String(r.resource_type),
    dayDate: String(r.day_date),
    startTime: String(r.start_time),
    endTime: String(r.end_time),
    isFree: Boolean(r.is_free)
  }));
}
function getUnavailableConstraints() {
  const rows = getDb().prepare(
    "SELECT id, disruption_id, resource_id, resource_name, resource_type, unavailable_from, unavailable_until, reason FROM unavailable_constraints ORDER BY rowid ASC"
  ).all();
  return rows.map((r) => ({
    id: r.id,
    disruptionId: r.disruption_id,
    resourceId: r.resource_id,
    resourceName: r.resource_name,
    resourceType: r.resource_type,
    unavailableFrom: r.unavailable_from,
    unavailableUntil: r.unavailable_until,
    reason: r.reason
  }));
}
function getTimetable() {
  const rows = getDb().prepare(`
      SELECT
        t.id,
        t.class_id,
        c.name AS class_name,
        t.subject_id,
        s.name AS subject_name,
        s.type AS subject_type,
        t.faculty_id,
        f.name AS faculty_name,
        t.room_id,
        r.name AS room_name,
        r.type AS room_type,
        t.start_time,
        t.end_time,
        t.date,
        t.status,
        t.original_faculty_id,
        ofac.name AS original_faculty_name,
        t.original_room_id,
        oroom.name AS original_room_name,
        t.original_start_time,
        t.original_end_time,
        t.disruption_id,
        t.change_note
      FROM timetable t
      JOIN classes c ON c.id = t.class_id
      JOIN subjects s ON s.id = t.subject_id
      JOIN faculty f ON f.id = t.faculty_id
      JOIN rooms r ON r.id = t.room_id
      LEFT JOIN faculty ofac ON ofac.id = t.original_faculty_id
      LEFT JOIN rooms oroom ON oroom.id = t.original_room_id
      ORDER BY t.start_time ASC, c.name ASC
    `).all();
  return rows.map((r) => ({
    id: String(r.id),
    classId: String(r.class_id),
    className: String(r.class_name),
    subjectId: String(r.subject_id),
    subjectName: String(r.subject_name),
    subjectType: String(r.subject_type),
    facultyId: String(r.faculty_id),
    facultyName: String(r.faculty_name),
    roomId: String(r.room_id),
    roomName: String(r.room_name),
    roomType: String(r.room_type),
    startTime: String(r.start_time),
    endTime: String(r.end_time),
    date: String(r.date),
    status: String(r.status),
    originalFacultyId: r.original_faculty_id,
    originalFacultyName: r.original_faculty_name,
    originalRoomId: r.original_room_id,
    originalRoomName: r.original_room_name,
    originalStartTime: r.original_start_time,
    originalEndTime: r.original_end_time,
    disruptionId: r.disruption_id,
    changeNote: r.change_note
  }));
}
function getDisruptions() {
  const rows = getDb().prepare(`
      SELECT id, raw_input, resource_id, resource_name, resource_type, unavailable_from,
             unavailable_until, reason, parser_source, status, affected_count, resolved_count,
             summary, created_at
      FROM disruptions
      ORDER BY rowid DESC
    `).all();
  return rows.map((r) => ({
    id: String(r.id),
    rawInput: String(r.raw_input),
    resourceId: r.resource_id ? String(r.resource_id) : null,
    resourceName: String(r.resource_name),
    resourceType: String(r.resource_type),
    unavailableFrom: String(r.unavailable_from),
    unavailableUntil: String(r.unavailable_until),
    reason: String(r.reason),
    parserSource: String(r.parser_source),
    status: String(r.status),
    affectedCount: Number(r.affected_count),
    resolvedCount: Number(r.resolved_count),
    summary: String(r.summary),
    createdAt: String(r.created_at)
  }));
}
function getHistory() {
  const rows = getDb().prepare(`
      SELECT id, disruption_id, timetable_id, class_name, subject_name, original_faculty,
             new_faculty, original_room, new_room, original_time, new_time, reason,
             change_type, created_at
      FROM rescheduling_history
      ORDER BY rowid DESC
    `).all();
  return rows.map((r) => ({
    id: r.id,
    disruptionId: r.disruption_id,
    timetableId: r.timetable_id,
    className: r.class_name,
    subjectName: r.subject_name,
    originalFaculty: r.original_faculty,
    newFaculty: r.new_faculty,
    originalRoom: r.original_room,
    newRoom: r.new_room,
    originalTime: r.original_time,
    newTime: r.new_time,
    reason: r.reason,
    changeType: r.change_type,
    createdAt: r.created_at
  }));
}
function getNotifications() {
  const rows = getDb().prepare(`
      SELECT id, disruption_id, class_name, subject_name, original_time, new_time,
             new_faculty, new_room, severity, message, created_at
      FROM notifications
      ORDER BY rowid DESC
    `).all();
  return rows.map((r) => ({
    id: r.id,
    disruptionId: r.disruption_id,
    className: r.class_name,
    subjectName: r.subject_name,
    originalTime: r.original_time,
    newTime: r.new_time,
    newFaculty: r.new_faculty,
    newRoom: r.new_room,
    severity: r.severity,
    message: r.message,
    createdAt: r.created_at
  }));
}
function getDashboardStats(timetable, faculty, rooms, availability, constraints, disruptions) {
  const availableFacultyIds = /* @__PURE__ */ new Set();
  for (const slot of availability) {
    if (slot.resourceType !== "faculty" || !slot.isFree) continue;
    const isBlocked = constraints.some(
      (c) => c.resourceType === "faculty" && c.resourceId === slot.resourceId && rangesOverlap(c.unavailableFrom, c.unavailableUntil, slot.startTime, slot.endTime)
    );
    if (!isBlocked) availableFacultyIds.add(slot.resourceId);
  }
  const modifiedClassesCount = timetable.filter((t) => t.status === "Modified").length;
  const conflictClassesCount = timetable.filter((t) => t.status === "Conflict").length;
  return {
    totalClassesToday: timetable.length,
    totalFaculty: faculty.length,
    availableFacultyCount: availableFacultyIds.size,
    totalRooms: rooms.filter((r) => r.type === "classroom").length,
    totalLabs: rooms.filter((r) => r.type === "lab").length,
    affectedClassesCount: modifiedClassesCount + conflictClassesCount,
    modifiedClassesCount,
    conflictClassesCount,
    resolvedDisruptionsCount: disruptions.filter((d) => d.status === "Resolved").length,
    unresolvedDisruptionsCount: disruptions.filter((d) => d.status === "Unresolved").length
  };
}
function getFullState() {
  const timetable = getTimetable();
  const faculty = getFaculty();
  const classes = getClasses();
  const subjects = getSubjects();
  const rooms = getRooms();
  const availability = getAvailability();
  const unavailableConstraints = getUnavailableConstraints();
  const disruptions = getDisruptions();
  const history = getHistory();
  const notifications = getNotifications();
  const stats = getDashboardStats(
    timetable,
    faculty,
    rooms,
    availability,
    unavailableConstraints,
    disruptions
  );
  return {
    date: ACADEMIC_DATE,
    stats,
    timetable,
    faculty,
    classes,
    subjects,
    rooms,
    availability,
    unavailableConstraints,
    disruptions,
    history,
    notifications,
    aiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0)
  };
}

// server/aiParser.ts
import { GoogleGenAI } from "@google/genai";
var MODEL_NAME = "gemini-helium";
var cachedAiClient = null;
function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
  }
  return cachedAiClient;
}
var DISRUPTION_SCHEMA = {
  type: "object",
  properties: {
    intent: {
      type: "string",
      enum: ["unavailability", "availability", "reschedule", "no_disruption"],
      description: 'Use "unavailability" for leaves/absences/outages/broken equipment/late/meetings. Use "availability" when a resource is reported AVAILABLE, back from leave, free, fixed, or working again. Use "reschedule" when the coordinator directly asks to move, shift, swap, or reassign a specific class/subject. Use "no_disruption" for greetings or confirmations that nothing needs changing.'
    },
    resource: {
      type: "string",
      description: "Exact faculty surname (e.g. Patil, Kulkarni, Joshi, Deshmukh) or room/lab name (e.g. Room 301, Room 302, Room 303, Lab 1, Lab 2). Empty string if not applicable or ambiguous."
    },
    resourceType: {
      type: "string",
      enum: ["faculty", "room", "lab"],
      description: "Type of affected resource."
    },
    unavailableFrom: {
      type: "string",
      description: 'Start time in 24-hour HH:MM format (e.g. 10:00, 11:00, 12:00) or "start_of_day". Note college hours are 10:00 to 13:00 so "1" means "13:00".'
    },
    unavailableUntil: {
      type: "string",
      description: 'End time in 24-hour HH:MM format (e.g. 11:00, 12:00, 13:00) or "end_of_day".'
    },
    reason: {
      type: "string",
      description: "Short reason such as Leave, Unavailable, Lab equipment outage, Room maintenance, Official duty, Available / Restored, Manual reschedule request."
    },
    affectedClasses: {
      type: "array",
      items: { type: "string" },
      description: "Leave empty unless user explicitly named specific classes."
    },
    targetClass: {
      type: "string",
      description: 'For intent="reschedule": class name such as SY-A or SY-B if mentioned.'
    },
    targetSubject: {
      type: "string",
      description: 'For intent="reschedule": subject name such as DSA, DBMS Lab, or Maths if mentioned.'
    },
    targetFaculty: {
      type: "string",
      description: 'For intent="reschedule": requested replacement faculty surname if mentioned.'
    },
    targetRoom: {
      type: "string",
      description: 'For intent="reschedule": requested target room/lab name if mentioned (e.g. Room 303, Lab 1).'
    },
    targetStartTime: {
      type: "string",
      description: 'For intent="reschedule": requested new start time in HH:MM (e.g. 12:00).'
    },
    targetEndTime: {
      type: "string",
      description: 'For intent="reschedule": requested new end time in HH:MM (e.g. 13:00).'
    },
    needsClarification: {
      type: "boolean",
      description: 'True ONLY when the message genuinely cannot be interpreted (missing faculty/room/class name). Do NOT set true for positive availability messages like "Patil sir is available today" or "Lab 2 is fixed" or direct reschedule requests.'
    },
    clarificationQuestion: {
      type: "string",
      description: "A concise question asking the coordinator to clarify missing/ambiguous info when needsClarification is true."
    },
    clarificationOptions: {
      type: "array",
      items: { type: "string" },
      description: "Up to 3 helpful clickable example clarifications when needsClarification is true."
    }
  },
  required: [
    "intent",
    "resource",
    "resourceType",
    "unavailableFrom",
    "unavailableUntil",
    "reason",
    "affectedClasses",
    "needsClarification"
  ]
};
async function parseDisruptionMessage(params) {
  const { message, faculty, rooms, timetable } = params;
  const trimmed = message.trim();
  if (/^no disruption( needed)?\.?$/i.test(trimmed)) {
    return {
      parsed: {
        intent: "no_disruption",
        resource: "",
        resourceType: "faculty",
        unavailableFrom: "10:00",
        unavailableUntil: "13:00",
        reason: "No disruption needed",
        affectedClasses: [],
        needsClarification: false
      },
      parserSource: "fallback",
      parserModel: "Direct confirmation",
      fallbackNotice: null
    };
  }
  const ai = getAiClient();
  if (!ai) {
    return {
      parsed: fallbackParseDisruption(trimmed, faculty, rooms, timetable),
      parserSource: "fallback",
      parserModel: "Deterministic fallback parser",
      fallbackNotice: "Gemini API key is not configured on the server. Using the built-in fallback parser instead of an AI model call."
    };
  }
  const facultyList = faculty.map((f) => `${f.name} (${f.displayName})`).join(", ");
  const roomList = rooms.map((r) => `${r.name} [${r.type}]`).join(", ");
  const scheduleSummary = timetable.map(
    (t) => `${formatRangeShort(t.startTime, t.endTime)}: ${t.className} ${t.subjectName} \u2014 ${t.facultyName} in ${t.roomName}`
  ).join("\n");
  const systemInstruction = `You are a college timetable understanding engine for ClassRescue.
Your job is to understand natural-language messages from a timetable coordinator and convert them into structured JSON.
Do NOT invent resources not in the Directory. Do NOT fabricate availability.

Directory:
- Faculty: ${facultyList}
- Rooms & Labs: ${roomList}
- Operating hours: 10:00 to 13:00 (10 AM to 1 PM). In this context, "1" means "13:00"; "after 11" / "post 11" / "from 11 AM" means unavailableFrom="11:00", unavailableUntil="end_of_day"; "today" / "all day" means unavailableFrom="start_of_day", unavailableUntil="end_of_day".

Current Timetable:
${scheduleSummary}

Intent Classification Rules:
1. intent="unavailability": Any report that a faculty, room, or lab CANNOT be used (on leave, absent, sick, late, busy, meeting, emergency, not working, down, crashed, broken, power cut, projector issue, maintenance, unavailable).
   - "Patil sir is on leave after 11" -> intent="unavailability", resource="Patil", resourceType="faculty", unavailableFrom="11:00", unavailableUntil="end_of_day", reason="Leave", needsClarification=false.
   - "Lab 2 computers are down today" -> intent="unavailability", resource="Lab 2", resourceType="lab", unavailableFrom="start_of_day", unavailableUntil="end_of_day", reason="Lab equipment outage", needsClarification=false.
2. intent="availability": Any report that a faculty, room, or lab IS available, free, back from leave, working again, repaired, reopened, or fixed!
   - "patil sir is available today" -> intent="availability", resource="Patil", resourceType="faculty", unavailableFrom="start_of_day", unavailableUntil="end_of_day", reason="Available", needsClarification=false.
   - "Lab 2 is working again" -> intent="availability", resource="Lab 2", resourceType="lab", unavailableFrom="start_of_day", unavailableUntil="end_of_day", reason="Restored / Operational", needsClarification=false.
   - "Deshmukh sir is free from 10 to 11" -> intent="availability", resource="Deshmukh", resourceType="faculty", unavailableFrom="10:00", unavailableUntil="11:00", reason="Free window", needsClarification=false.
3. intent="reschedule": Direct request to move, shift, swap, or reassign a class/subject.
   - "Move SY-B DSA to Room 303" -> intent="reschedule", resource="Room 303", resourceType="room", targetClass="SY-B", targetSubject="DSA", targetRoom="Room 303", needsClarification=false.
   - "Shift DBMS Lab to Lab 1 from 12 to 1" -> intent="reschedule", resource="Lab 1", resourceType="lab", targetClass="SY-A", targetSubject="DBMS Lab", targetRoom="Lab 1", targetStartTime="12:00", targetEndTime="13:00", needsClarification=false.
   - "Assign Joshi sir to SY-B DSA" -> intent="reschedule", resource="Joshi", resourceType="faculty", targetClass="SY-B", targetSubject="DSA", targetFaculty="Joshi", needsClarification=false.
   - "Swap Patil with Deshmukh for SY-B DSA" -> intent="reschedule", resource="Deshmukh", resourceType="faculty", targetClass="SY-B", targetSubject="DSA", targetFaculty="Deshmukh", needsClarification=false.
4. intent="no_disruption": Coordinator says nothing needs changing ("all good", "never mind", "no disruption needed").
5. Only set needsClarification=true if the specific faculty member, classroom, lab, or class/subject is genuinely missing or unknown (e.g., "Sir is absent", "Lab problem", "Move a class"). Always match exact names from the Directory.`;
  try {
    const interactionPromise = ai.interactions.create({
      model: MODEL_NAME,
      input: `Extract structured timetable intent from this coordinator message:
"${trimmed}"`,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: "minimal" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: DISRUPTION_SCHEMA
      },
      store: false
    });
    const timeoutPromise = new Promise((_resolve, reject) => {
      setTimeout(() => reject(new Error("Gemini request timed out after 12s")), 12e3);
    });
    const interaction = await Promise.race([interactionPromise, timeoutPromise]);
    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      throw new Error("Gemini returned an empty response.");
    }
    const parsedJson = JSON.parse(rawText);
    const validIntents = [
      "unavailability",
      "availability",
      "reschedule",
      "no_disruption"
    ];
    const intent = validIntents.includes(parsedJson.intent) ? parsedJson.intent : "unavailability";
    const normalized = {
      intent,
      resource: String(parsedJson.resource ?? ""),
      resourceType: parsedJson.resourceType === "lab" || parsedJson.resourceType === "room" ? parsedJson.resourceType : "faculty",
      unavailableFrom: String(parsedJson.unavailableFrom ?? "10:00"),
      unavailableUntil: String(parsedJson.unavailableUntil ?? "13:00"),
      reason: String(parsedJson.reason ?? "Unavailable"),
      affectedClasses: Array.isArray(parsedJson.affectedClasses) ? parsedJson.affectedClasses.map(String) : [],
      targetClass: parsedJson.targetClass ? String(parsedJson.targetClass) : void 0,
      targetSubject: parsedJson.targetSubject ? String(parsedJson.targetSubject) : void 0,
      targetFaculty: parsedJson.targetFaculty ? String(parsedJson.targetFaculty) : void 0,
      targetRoom: parsedJson.targetRoom ? String(parsedJson.targetRoom) : void 0,
      targetStartTime: parsedJson.targetStartTime ? String(parsedJson.targetStartTime) : void 0,
      targetEndTime: parsedJson.targetEndTime ? String(parsedJson.targetEndTime) : void 0,
      needsClarification: Boolean(parsedJson.needsClarification),
      clarificationQuestion: parsedJson.clarificationQuestion ? String(parsedJson.clarificationQuestion) : void 0,
      clarificationOptions: Array.isArray(parsedJson.clarificationOptions) ? parsedJson.clarificationOptions.map(String).slice(0, 3) : void 0,
      confidenceNote: `Extracted by ${MODEL_NAME} and verified against the deterministic timetable engine.`
    };
    return {
      parsed: normalized,
      parserSource: "gemini",
      parserModel: MODEL_NAME,
      fallbackNotice: null
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Unknown upstream error";
    console.warn("[ClassRescue] Gemini parser unavailable, using fallback parser:", detail);
    return {
      parsed: fallbackParseDisruption(trimmed, faculty, rooms, timetable),
      parserSource: "fallback",
      parserModel: "Deterministic fallback parser",
      fallbackNotice: `Gemini API was unavailable (${detail.slice(0, 120)}). Switched transparently to the built-in fallback parser.`
    };
  }
}

// server.ts
var app = express();
var PORT = Number(process.env.PORT ?? 3e3);
app.use(express.json({ limit: "1mb" }));
getDb();
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "ClassRescue" });
});
app.get("/api/state", (_req, res) => {
  try {
    res.json(getFullState());
  } catch (err) {
    console.error("[GET /api/state]", err);
    res.status(500).json({ error: "Failed to load timetable state." });
  }
});
app.get("/api/timetable", (req, res) => {
  try {
    let entries = getTimetable();
    const classFilter = String(req.query.class ?? "").trim().toLowerCase();
    const facultyFilter = String(req.query.faculty ?? "").trim().toLowerCase();
    const roomFilter = String(req.query.room ?? "").trim().toLowerCase();
    const statusFilter = String(req.query.status ?? "").trim().toLowerCase();
    const q = String(req.query.q ?? "").trim().toLowerCase();
    if (classFilter && classFilter !== "all") {
      entries = entries.filter((e) => e.className.toLowerCase() === classFilter);
    }
    if (facultyFilter && facultyFilter !== "all") {
      entries = entries.filter((e) => e.facultyName.toLowerCase() === facultyFilter);
    }
    if (roomFilter && roomFilter !== "all") {
      entries = entries.filter((e) => e.roomName.toLowerCase() === roomFilter);
    }
    if (statusFilter && statusFilter !== "all") {
      entries = entries.filter((e) => e.status.toLowerCase() === statusFilter);
    }
    if (q) {
      entries = entries.filter(
        (e) => e.className.toLowerCase().includes(q) || e.subjectName.toLowerCase().includes(q) || e.facultyName.toLowerCase().includes(q) || e.roomName.toLowerCase().includes(q) || e.status.toLowerCase().includes(q)
      );
    }
    res.json({ timetable: entries });
  } catch (err) {
    console.error("[GET /api/timetable]", err);
    res.status(500).json({ error: "Failed to fetch timetable." });
  }
});
app.post("/api/disruptions/analyze", async (req, res) => {
  try {
    const rawMessage = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    if (!rawMessage) {
      res.status(400).json({ error: "Please enter a disruption description before analyzing." });
      return;
    }
    if (rawMessage.length > 500) {
      res.status(400).json({ error: "Disruption description must be 500 characters or fewer." });
      return;
    }
    const faculty = getFaculty();
    const rooms = getRooms();
    const timetable = getTimetable();
    const availability = getAvailability();
    const unavailableConstraints = getUnavailableConstraints();
    const parseResult = await parseDisruptionMessage({
      message: rawMessage,
      faculty,
      rooms,
      timetable
    });
    const plan = generateReschedulingPlan({
      parsed: parseResult.parsed,
      faculty,
      rooms,
      timetable,
      availability,
      unavailableConstraints
    });
    const payload = {
      analysisId: crypto.randomUUID(),
      rawInput: rawMessage,
      parserSource: parseResult.parserSource,
      parserModel: parseResult.parserModel,
      fallbackNotice: parseResult.fallbackNotice,
      plan
    };
    res.json(payload);
  } catch (err) {
    console.error("[POST /api/disruptions/analyze]", err);
    res.status(500).json({ error: "Unable to analyze disruption right now." });
  }
});
app.post("/api/disruptions/apply", (req, res) => {
  try {
    const rawInput = typeof req.body?.rawInput === "string" ? req.body.rawInput.trim() : "";
    const intent = req.body?.intent === "reschedule" ? "reschedule" : "unavailability";
    const parserSource = req.body?.parserSource === "gemini" ? "gemini" : "fallback";
    const resourceId = typeof req.body?.resourceId === "string" ? req.body.resourceId : null;
    const resourceName = typeof req.body?.resourceName === "string" ? req.body.resourceName.trim() : "";
    const resourceTypeRaw = String(req.body?.resourceType ?? "faculty");
    const resourceType = resourceTypeRaw === "lab" || resourceTypeRaw === "room" ? resourceTypeRaw : "faculty";
    const unavailableFrom = typeof req.body?.unavailableFrom === "string" ? req.body.unavailableFrom : "10:00";
    const unavailableUntil = typeof req.body?.unavailableUntil === "string" ? req.body.unavailableUntil : "13:00";
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "Unavailable";
    const actions = Array.isArray(req.body?.actions) ? req.body.actions : [];
    if (!rawInput || !resourceName) {
      res.status(400).json({ error: "Missing disruption details." });
      return;
    }
    if (actions.length === 0) {
      res.status(400).json({ error: "No rescheduling actions were provided." });
      return;
    }
    const db = getDb();
    const faculty = getFaculty();
    const rooms = getRooms();
    const currentTimetable = getTimetable();
    const availability = getAvailability();
    const existingConstraints = getUnavailableConstraints();
    const facultyMap = new Map(faculty.map((f) => [f.id, f]));
    const roomMap = new Map(rooms.map((r) => [r.id, r]));
    const timetableMap = new Map(currentTimetable.map((t) => [t.id, t]));
    const disruptionId = `dis-${crypto.randomUUID().slice(0, 8)}`;
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const newConstraint = intent === "unavailability" && resourceId ? {
      id: `uc-${crypto.randomUUID().slice(0, 8)}`,
      disruptionId,
      resourceId,
      resourceName,
      resourceType,
      unavailableFrom,
      unavailableUntil,
      reason
    } : null;
    const allConstraints = newConstraint ? [...existingConstraints, newConstraint] : existingConstraints;
    const workingTimetable = currentTimetable.map((t) => ({ ...t }));
    const validationErrors = [];
    for (const action of actions) {
      const orig = timetableMap.get(action.timetableId);
      const nextFac = facultyMap.get(action.proposedFacultyId);
      const nextRoom = roomMap.get(action.proposedRoomId);
      if (!orig) {
        validationErrors.push(`Timetable entry ${action.timetableId} does not exist.`);
        continue;
      }
      if (!nextFac) {
        validationErrors.push(`Selected faculty ${action.proposedFacultyId} does not exist.`);
        continue;
      }
      if (!nextRoom) {
        validationErrors.push(`Selected room ${action.proposedRoomId} does not exist.`);
        continue;
      }
      const facultyChanged = nextFac.id !== orig.facultyId;
      const roomChanged = nextRoom.id !== orig.roomId;
      const timeChanged = action.proposedStartTime !== orig.startTime || action.proposedEndTime !== orig.endTime;
      const check = validateSingleChange({
        entry: orig,
        proposedFacultyId: nextFac.id,
        proposedFacultyName: nextFac.name,
        proposedRoom: nextRoom,
        proposedStartTime: action.proposedStartTime,
        proposedEndTime: action.proposedEndTime,
        timetable: workingTimetable,
        availability,
        unavailableConstraints: allConstraints,
        checkExplicitFacultyFree: facultyChanged || timeChanged,
        checkExplicitRoomFree: roomChanged || timeChanged
      });
      if (!check.isValid) {
        validationErrors.push(
          `Validation rejected for ${orig.className} ${orig.subjectName}: ${check.summary}`
        );
        continue;
      }
      const idx = workingTimetable.findIndex((t) => t.id === orig.id);
      if (idx >= 0) {
        workingTimetable[idx] = {
          ...workingTimetable[idx],
          facultyId: nextFac.id,
          facultyName: nextFac.name,
          roomId: nextRoom.id,
          roomName: nextRoom.name,
          roomType: nextRoom.type,
          startTime: action.proposedStartTime,
          endTime: action.proposedEndTime,
          status: "Modified"
        };
      }
    }
    if (validationErrors.length > 0) {
      res.status(409).json({
        error: "Proposed timetable update failed independent conflict validation.",
        details: validationErrors
      });
      return;
    }
    const fullCheck = validateTimetable(workingTimetable, rooms, allConstraints);
    if (!fullCheck.valid) {
      res.status(409).json({
        error: "Resulting timetable would contain unresolved conflicts.",
        details: fullCheck.conflicts
      });
      return;
    }
    const generatedMessages = [];
    db.exec("BEGIN TRANSACTION;");
    try {
      const insertDisruption = db.prepare(`
        INSERT INTO disruptions (
          id, raw_input, resource_id, resource_name, resource_type, unavailable_from,
          unavailable_until, reason, parser_source, status, affected_count, resolved_count,
          summary, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Resolved', ?, ?, ?, ?)
      `);
      insertDisruption.run(
        disruptionId,
        rawInput,
        resourceId,
        resourceName,
        resourceType,
        unavailableFrom,
        unavailableUntil,
        reason,
        parserSource,
        actions.length,
        actions.length,
        `Resolved ${actions.length} affected lecture${actions.length > 1 ? "s" : ""} after ${resourceName} became unavailable (${reason}).`,
        nowIso
      );
      if (newConstraint) {
        db.prepare(`
          INSERT INTO unavailable_constraints (
            id, disruption_id, resource_id, resource_name, resource_type,
            unavailable_from, unavailable_until, reason
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          newConstraint.id,
          newConstraint.disruptionId,
          newConstraint.resourceId,
          newConstraint.resourceName,
          newConstraint.resourceType,
          newConstraint.unavailableFrom,
          newConstraint.unavailableUntil,
          newConstraint.reason
        );
      }
      const updateTimetable = db.prepare(`
        UPDATE timetable
        SET faculty_id = ?,
            room_id = ?,
            start_time = ?,
            end_time = ?,
            status = 'Modified',
            original_faculty_id = COALESCE(original_faculty_id, ?),
            original_room_id = COALESCE(original_room_id, ?),
            original_start_time = COALESCE(original_start_time, ?),
            original_end_time = COALESCE(original_end_time, ?),
            disruption_id = ?,
            change_note = ?
        WHERE id = ?
      `);
      const insertHistory = db.prepare(`
        INSERT INTO rescheduling_history (
          id, disruption_id, timetable_id, class_name, subject_name, original_faculty,
          new_faculty, original_room, new_room, original_time, new_time, reason,
          change_type, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertNotification = db.prepare(`
        INSERT INTO notifications (
          id, disruption_id, class_name, subject_name, original_time, new_time,
          new_faculty, new_room, severity, message, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'update', ?, ?)
      `);
      for (const action of actions) {
        const orig = timetableMap.get(action.timetableId);
        const nextFac = facultyMap.get(action.proposedFacultyId);
        const nextRoom = roomMap.get(action.proposedRoomId);
        const timeChanged = action.proposedStartTime !== orig.startTime || action.proposedEndTime !== orig.endTime;
        const changeType = timeChanged ? "time_shift" : nextRoom.id !== orig.roomId ? "room_swap" : "faculty_swap";
        const note = timeChanged ? `Shifted from ${formatRange12h(orig.startTime, orig.endTime)} (${orig.roomName}) to ${formatRange12h(action.proposedStartTime, action.proposedEndTime)} (${nextRoom.name}) due to ${reason}` : nextRoom.id !== orig.roomId ? `Moved from ${orig.roomName} to ${nextRoom.name} due to ${reason}` : `Faculty changed from ${orig.facultyName} to ${nextFac.name} due to ${reason}`;
        updateTimetable.run(
          nextFac.id,
          nextRoom.id,
          action.proposedStartTime,
          action.proposedEndTime,
          orig.facultyId,
          orig.roomId,
          orig.startTime,
          orig.endTime,
          disruptionId,
          note,
          orig.id
        );
        insertHistory.run(
          `hist-${crypto.randomUUID().slice(0, 8)}`,
          disruptionId,
          orig.id,
          orig.className,
          orig.subjectName,
          orig.facultyName,
          nextFac.name,
          orig.roomName,
          nextRoom.name,
          formatRange12h(orig.startTime, orig.endTime),
          formatRange12h(action.proposedStartTime, action.proposedEndTime),
          `${resourceName}: ${reason}`,
          changeType,
          nowIso
        );
        const message = buildNotificationMessage({
          className: orig.className,
          subjectName: orig.subjectName,
          originalStartTime: orig.startTime,
          originalEndTime: orig.endTime,
          newStartTime: action.proposedStartTime,
          newEndTime: action.proposedEndTime,
          originalFaculty: orig.facultyName,
          newFaculty: nextFac.name,
          originalRoom: orig.roomName,
          newRoom: nextRoom.name
        });
        generatedMessages.push(message);
        insertNotification.run(
          `noti-${crypto.randomUUID().slice(0, 8)}`,
          disruptionId,
          orig.className,
          orig.subjectName,
          formatRange12h(orig.startTime, orig.endTime),
          formatRange12h(action.proposedStartTime, action.proposedEndTime),
          nextFac.name,
          nextRoom.name,
          message,
          nowIso
        );
      }
      db.exec("COMMIT;");
    } catch (err) {
      db.exec("ROLLBACK;");
      throw err;
    }
    res.json({
      success: true,
      disruptionId,
      notifications: generatedMessages,
      state: getFullState()
    });
  } catch (err) {
    console.error("[POST /api/disruptions/apply]", err);
    res.status(500).json({ error: "Failed to apply timetable changes." });
  }
});
app.post("/api/disruptions/restore-availability", (req, res) => {
  try {
    const resourceId = typeof req.body?.resourceId === "string" ? req.body.resourceId.trim() : "";
    const resourceName = typeof req.body?.resourceName === "string" ? req.body.resourceName.trim() : "";
    const resourceTypeRaw = String(req.body?.resourceType ?? "faculty");
    const resourceType = resourceTypeRaw === "lab" || resourceTypeRaw === "room" ? resourceTypeRaw : "faculty";
    const constraintIds = Array.isArray(req.body?.constraintIds) ? req.body.constraintIds.map(String) : [];
    const addSlots = Array.isArray(req.body?.addSlots) ? req.body.addSlots.filter(
      (s) => Boolean(s) && typeof s.startTime === "string" && typeof s.endTime === "string"
    ) : [];
    if (!resourceId || !resourceName) {
      res.status(400).json({ error: "Missing resource details." });
      return;
    }
    const db = getDb();
    const availResourceType = resourceType === "faculty" ? "faculty" : "room";
    const currentTimetable = getTimetable();
    db.exec("BEGIN TRANSACTION;");
    try {
      for (const cid of constraintIds) {
        db.prepare("DELETE FROM unavailable_constraints WHERE id = ? AND resource_id = ?").run(
          cid,
          resourceId
        );
      }
      if (constraintIds.length > 0) {
        if (resourceType === "faculty") {
          db.prepare(
            "UPDATE timetable SET status = 'Scheduled', change_note = NULL WHERE status = 'Conflict' AND faculty_id = ?"
          ).run(resourceId);
        } else {
          db.prepare(
            "UPDATE timetable SET status = 'Scheduled', change_note = NULL WHERE status = 'Conflict' AND room_id = ?"
          ).run(resourceId);
        }
      }
      const insertSlot = db.prepare(`
        INSERT INTO availability_slots (id, resource_id, resource_type, day_date, start_time, end_time, is_free)
        VALUES (?, ?, ?, ?, ?, ?, 1)
      `);
      for (const slot of addSlots) {
        const booked = currentTimetable.some(
          (t) => (resourceType === "faculty" ? t.facultyId === resourceId : t.roomId === resourceId) && t.startTime < slot.endTime && slot.startTime < t.endTime
        );
        if (booked) continue;
        const exists = db.prepare(
          "SELECT id FROM availability_slots WHERE resource_id = ? AND resource_type = ? AND start_time = ? AND end_time = ?"
        ).get(resourceId, availResourceType, slot.startTime, slot.endTime);
        if (!exists) {
          insertSlot.run(
            `av-${crypto.randomUUID().slice(0, 8)}`,
            resourceId,
            availResourceType,
            ACADEMIC_DATE,
            slot.startTime,
            slot.endTime
          );
        }
      }
      db.exec("COMMIT;");
    } catch (err) {
      db.exec("ROLLBACK;");
      throw err;
    }
    res.json({ success: true, state: getFullState() });
  } catch (err) {
    console.error("[POST /api/disruptions/restore-availability]", err);
    res.status(500).json({ error: "Failed to update resource availability." });
  }
});
app.post("/api/disruptions/acknowledge-unresolved", (req, res) => {
  try {
    const rawInput = typeof req.body?.rawInput === "string" ? req.body.rawInput.trim() : "";
    const parserSource = req.body?.parserSource === "gemini" ? "gemini" : "fallback";
    const resourceId = typeof req.body?.resourceId === "string" ? req.body.resourceId : null;
    const resourceName = typeof req.body?.resourceName === "string" ? req.body.resourceName.trim() : "";
    const resourceTypeRaw = String(req.body?.resourceType ?? "lab");
    const resourceType = resourceTypeRaw === "faculty" || resourceTypeRaw === "room" ? resourceTypeRaw : "lab";
    const unavailableFrom = typeof req.body?.unavailableFrom === "string" ? req.body.unavailableFrom : "10:00";
    const unavailableUntil = typeof req.body?.unavailableUntil === "string" ? req.body.unavailableUntil : "13:00";
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "Outage";
    const summary = typeof req.body?.summary === "string" ? req.body.summary.trim() : "No valid replacement found.";
    const timetableIds = Array.isArray(req.body?.timetableIds) ? req.body.timetableIds : [];
    if (!rawInput || !resourceName || timetableIds.length === 0) {
      res.status(400).json({ error: "Missing unresolved disruption details." });
      return;
    }
    const db = getDb();
    const timetableMap = new Map(getTimetable().map((t) => [t.id, t]));
    const disruptionId = `dis-${crypto.randomUUID().slice(0, 8)}`;
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    db.exec("BEGIN TRANSACTION;");
    try {
      db.prepare(`
        INSERT INTO disruptions (
          id, raw_input, resource_id, resource_name, resource_type, unavailable_from,
          unavailable_until, reason, parser_source, status, affected_count, resolved_count,
          summary, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Unresolved', ?, 0, ?, ?)
      `).run(
        disruptionId,
        rawInput,
        resourceId,
        resourceName,
        resourceType,
        unavailableFrom,
        unavailableUntil,
        reason,
        parserSource,
        timetableIds.length,
        summary,
        nowIso
      );
      if (resourceId) {
        db.prepare(`
          INSERT INTO unavailable_constraints (
            id, disruption_id, resource_id, resource_name, resource_type,
            unavailable_from, unavailable_until, reason
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          `uc-${crypto.randomUUID().slice(0, 8)}`,
          disruptionId,
          resourceId,
          resourceName,
          resourceType,
          unavailableFrom,
          unavailableUntil,
          reason
        );
      }
      for (const ttId of timetableIds) {
        const entry = timetableMap.get(ttId);
        if (!entry) continue;
        db.prepare(`
          UPDATE timetable
          SET status = 'Conflict',
              disruption_id = ?,
              change_note = ?
          WHERE id = ?
        `).run(disruptionId, summary, ttId);
        db.prepare(`
          INSERT INTO rescheduling_history (
            id, disruption_id, timetable_id, class_name, subject_name, original_faculty,
            new_faculty, original_room, new_room, original_time, new_time, reason,
            change_type, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'flagged_unresolved', ?)
        `).run(
          `hist-${crypto.randomUUID().slice(0, 8)}`,
          disruptionId,
          ttId,
          entry.className,
          entry.subjectName,
          entry.facultyName,
          entry.facultyName,
          entry.roomName,
          "Unassigned (No valid replacement)",
          formatRange12h(entry.startTime, entry.endTime),
          formatRange12h(entry.startTime, entry.endTime),
          `${resourceName}: ${reason}`,
          nowIso
        );
        const message = buildNotificationMessage({
          className: entry.className,
          subjectName: entry.subjectName,
          originalStartTime: entry.startTime,
          originalEndTime: entry.endTime,
          newStartTime: entry.startTime,
          newEndTime: entry.endTime,
          originalFaculty: entry.facultyName,
          newFaculty: entry.facultyName,
          originalRoom: entry.roomName,
          newRoom: entry.roomName,
          isUnresolved: true,
          reason
        });
        db.prepare(`
          INSERT INTO notifications (
            id, disruption_id, class_name, subject_name, original_time, new_time,
            new_faculty, new_room, severity, message, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'alert', ?, ?)
        `).run(
          `noti-${crypto.randomUUID().slice(0, 8)}`,
          disruptionId,
          entry.className,
          entry.subjectName,
          formatRange12h(entry.startTime, entry.endTime),
          "Pending Coordinator Action",
          entry.facultyName,
          entry.roomName,
          message,
          nowIso
        );
      }
      db.exec("COMMIT;");
    } catch (err) {
      db.exec("ROLLBACK;");
      throw err;
    }
    res.json({ success: true, disruptionId, state: getFullState() });
  } catch (err) {
    console.error("[POST /api/disruptions/acknowledge-unresolved]", err);
    res.status(500).json({ error: "Failed to record unresolved disruption." });
  }
});
app.post("/api/timetable/validate-edit", (req, res) => {
  try {
    const { timetableId, facultyId, roomId, startTime, endTime } = req.body ?? {};
    const entry = getTimetable().find((t) => t.id === timetableId);
    const fac = getFaculty().find((f) => f.id === facultyId);
    const room = getRooms().find((r) => r.id === roomId);
    if (!entry || !fac || !room) {
      res.status(400).json({ error: "Invalid timetable entry, faculty, or room." });
      return;
    }
    const validation = validateSingleChange({
      entry,
      proposedFacultyId: fac.id,
      proposedFacultyName: fac.name,
      proposedRoom: room,
      proposedStartTime: String(startTime ?? entry.startTime),
      proposedEndTime: String(endTime ?? entry.endTime),
      timetable: getTimetable(),
      availability: getAvailability(),
      unavailableConstraints: getUnavailableConstraints(),
      checkExplicitFacultyFree: fac.id !== entry.facultyId || startTime !== entry.startTime,
      checkExplicitRoomFree: room.id !== entry.roomId || startTime !== entry.startTime
    });
    res.json({ validation });
  } catch (err) {
    console.error("[POST /api/timetable/validate-edit]", err);
    res.status(500).json({ error: "Validation check failed." });
  }
});
app.post("/api/reset", (_req, res) => {
  try {
    resetDemoData();
    res.json({ success: true, state: getFullState() });
  } catch (err) {
    console.error("[POST /api/reset]", err);
    res.status(500).json({ error: "Failed to reset demo data." });
  }
});
async function startServer() {
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path2.resolve(process.cwd(), "dist");
    if (fs2.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path2.join(distDir, "index.html"));
      });
    }
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`ClassRescue server listening on http://localhost:${PORT}`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start ClassRescue server:", err);
  process.exit(1);
});
