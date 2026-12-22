import test from 'node:test';
import assert from 'node:assert/strict';
import type { AvailabilitySlot, Faculty, Room, TimetableEntry, UnavailableConstraint } from '../src/types';
import {
  buildNotificationMessage,
  checkClassConflict,
  checkFacultyAvailability,
  checkRoomAvailability,
  fallbackParseDisruption,
  generateReschedulingPlan,
  validateTimetable,
} from './schedulingEngine';

const FACULTY: Faculty[] = [
  { id: 'fac-patil', name: 'Patil', displayName: 'Prof. Patil', department: 'CS', email: 'patil@college.edu', specialization: 'DSA' },
  { id: 'fac-kulkarni', name: 'Kulkarni', displayName: 'Prof. Kulkarni', department: 'CS', email: 'kulkarni@college.edu', specialization: 'DBMS' },
  { id: 'fac-joshi', name: 'Joshi', displayName: 'Prof. Joshi', department: 'Math', email: 'joshi@college.edu', specialization: 'Maths' },
  { id: 'fac-deshmukh', name: 'Deshmukh', displayName: 'Prof. Deshmukh', department: 'CS', email: 'deshmukh@college.edu', specialization: 'Algorithms' },
];

const ROOMS: Room[] = [
  { id: 'room-301', name: 'Room 301', type: 'classroom', building: 'A', capacity: 70 },
  { id: 'room-302', name: 'Room 302', type: 'classroom', building: 'A', capacity: 70 },
  { id: 'room-303', name: 'Room 303', type: 'classroom', building: 'A', capacity: 70 },
  { id: 'room-lab1', name: 'Lab 1', type: 'lab', building: 'Computing', capacity: 36 },
  { id: 'room-lab2', name: 'Lab 2', type: 'lab', building: 'Computing', capacity: 36 },
];

const AVAILABILITY: AvailabilitySlot[] = [
  { id: 'av1', resourceId: 'fac-joshi', resourceType: 'faculty', dayDate: '2026-12-22', startTime: '10:00', endTime: '12:00', isFree: true },
  { id: 'av2', resourceId: 'fac-deshmukh', resourceType: 'faculty', dayDate: '2026-12-22', startTime: '11:00', endTime: '13:00', isFree: true },
  { id: 'av3', resourceId: 'fac-kulkarni', resourceType: 'faculty', dayDate: '2026-12-22', startTime: '12:00', endTime: '13:00', isFree: true },
  { id: 'av4', resourceId: 'room-303', resourceType: 'room', dayDate: '2026-12-22', startTime: '10:00', endTime: '13:00', isFree: true },
  { id: 'av5', resourceId: 'room-lab1', resourceType: 'room', dayDate: '2026-12-22', startTime: '12:00', endTime: '13:00', isFree: true },
];

function baseTimetable(): TimetableEntry[] {
  return [
    {
      id: 'tt-1', classId: 'cls-sya', className: 'SY-A', subjectId: 'sub-dsa', subjectName: 'DSA', subjectType: 'lecture',
      facultyId: 'fac-patil', facultyName: 'Patil', roomId: 'room-301', roomName: 'Room 301', roomType: 'classroom',
      startTime: '10:00', endTime: '11:00', date: '2026-12-22', status: 'Scheduled',
    },
    {
      id: 'tt-2', classId: 'cls-sya', className: 'SY-A', subjectId: 'sub-dbms-lab', subjectName: 'DBMS Lab', subjectType: 'lab',
      facultyId: 'fac-kulkarni', facultyName: 'Kulkarni', roomId: 'room-lab2', roomName: 'Lab 2', roomType: 'lab',
      startTime: '11:00', endTime: '12:00', date: '2026-12-22', status: 'Scheduled',
    },
    {
      id: 'tt-3', classId: 'cls-syb', className: 'SY-B', subjectId: 'sub-dsa', subjectName: 'DSA', subjectType: 'lecture',
      facultyId: 'fac-patil', facultyName: 'Patil', roomId: 'room-302', roomName: 'Room 302', roomType: 'classroom',
      startTime: '11:00', endTime: '12:00', date: '2026-12-22', status: 'Scheduled',
    },
    {
      id: 'tt-4', classId: 'cls-syb', className: 'SY-B', subjectId: 'sub-maths', subjectName: 'Maths', subjectType: 'lecture',
      facultyId: 'fac-joshi', facultyName: 'Joshi', roomId: 'room-302', roomName: 'Room 302', roomType: 'classroom',
      startTime: '12:00', endTime: '13:00', date: '2026-12-22', status: 'Scheduled',
    },
  ];
}

test('Scenario 1: Patil leave after 11 affects only SY-B DSA (11-12) and recommends Deshmukh', () => {
  const parsed = fallbackParseDisruption('Patil sir is on leave after 11.', FACULTY, ROOMS);
  assert.equal(parsed.resource, 'Patil');
  assert.equal(parsed.resourceType, 'faculty');
  assert.equal(parsed.unavailableFrom, '11:00');
  assert.equal(parsed.unavailableUntil, '13:00');

  const plan = generateReschedulingPlan({
    parsed,
    faculty: FACULTY,
    rooms: ROOMS,
    timetable: baseTimetable(),
    availability: AVAILABILITY,
    unavailableConstraints: [],
  });

  assert.equal(plan.overallStatus, 'resolvable');
  assert.equal(plan.totalAffected, 1);
  assert.equal(plan.affectedPlans[0].entry.className, 'SY-B');
  assert.equal(plan.affectedPlans[0].entry.subjectName, 'DSA');
  assert.equal(plan.affectedPlans[0].recommendedCandidate?.proposedFacultyName, 'Deshmukh');
  assert.equal(plan.affectedPlans[0].recommendedCandidate?.validation.isValid, true);
});

test('Scenario 2: Lab 2 outage after Scenario 1 does NOT assign Lab 1 at 11-12 and preserves Patil->Deshmukh', () => {
  const updatedTimetable = baseTimetable().map((e) =>
    e.id === 'tt-3'
      ? { ...e, facultyId: 'fac-deshmukh', facultyName: 'Deshmukh', status: 'Modified' as const }
      : e,
  );
  const existingConstraints: UnavailableConstraint[] = [
    {
      id: 'uc-1',
      disruptionId: 'dis-1',
      resourceId: 'fac-patil',
      resourceName: 'Patil',
      resourceType: 'faculty',
      unavailableFrom: '11:00',
      unavailableUntil: '13:00',
      reason: 'Leave',
    },
  ];

  const parsed = fallbackParseDisruption('Lab 2 computers are down today.', FACULTY, ROOMS);
  assert.equal(parsed.resource, 'Lab 2');
  assert.equal(parsed.resourceType, 'lab');

  const plan = generateReschedulingPlan({
    parsed,
    faculty: FACULTY,
    rooms: ROOMS,
    timetable: updatedTimetable,
    availability: AVAILABILITY,
    unavailableConstraints: existingConstraints,
  });

  assert.equal(plan.overallStatus, 'unresolvable');
  assert.equal(plan.totalAffected, 1);
  assert.equal(plan.affectedPlans[0].entry.subjectName, 'DBMS Lab');
  assert.equal(plan.affectedPlans[0].canRescheduleSameSlot, false);
  assert.equal(plan.affectedPlans[0].recommendedCandidate, null);

  // Lab 1 must be marked NOT available at 11-12
  const lab1SameSlot = plan.affectedPlans[0].sameSlotCandidates.find((c) => c.proposedRoomName === 'Lab 1');
  assert.ok(lab1SameSlot);
  assert.equal(lab1SameSlot.available, false);

  // Optional time shift to 12-1 in Lab 1 IS valid and offered strictly as a time shift
  assert.equal(plan.affectedPlans[0].timeShiftCandidates.length, 1);
  assert.equal(plan.affectedPlans[0].timeShiftCandidates[0].isTimeShift, true);
  assert.equal(plan.affectedPlans[0].timeShiftCandidates[0].proposedStartTime, '12:00');
  assert.equal(plan.affectedPlans[0].timeShiftCandidates[0].proposedRoomName, 'Lab 1');

  // Verify prior change stays valid
  assert.equal(validateTimetable(updatedTimetable, ROOMS, existingConstraints).valid, true);
});

test('Conflict engine rejects faculty, class, room conflicts and lab-in-classroom violations', () => {
  const tt = baseTimetable();

  // Faculty conflict: Kulkarni already teaching at 11-12
  const facCheck = checkFacultyAvailability({
    facultyId: 'fac-kulkarni',
    startTime: '11:00',
    endTime: '12:00',
    timetable: tt,
    availability: AVAILABILITY,
    unavailableConstraints: [],
    excludeEntryId: 'tt-3',
  });
  assert.equal(facCheck.available, false);
  assert.equal(facCheck.hasConflict, true);

  // Class conflict: SY-A has DBMS Lab at 11-12
  const clsCheck = checkClassConflict({
    classId: 'cls-sya',
    startTime: '11:00',
    endTime: '12:00',
    timetable: tt,
  });
  assert.equal(clsCheck.hasConflict, true);

  // Lab cannot be assigned to classroom Room 303
  const room303 = ROOMS.find((r) => r.id === 'room-303')!;
  const labInClassRoom = checkRoomAvailability({
    room: room303,
    requiredType: 'lab',
    startTime: '11:00',
    endTime: '12:00',
    timetable: tt,
    availability: AVAILABILITY,
    unavailableConstraints: [],
    excludeEntryId: 'tt-2',
  });
  assert.equal(labInClassRoom.available, false);
  assert.equal(labInClassRoom.roomTypeMismatch, true);

  // Room conflict: Room 302 occupied by SY-B at 11-12
  const room302 = ROOMS.find((r) => r.id === 'room-302')!;
  const roomClash = checkRoomAvailability({
    room: room302,
    requiredType: 'classroom',
    startTime: '11:00',
    endTime: '12:00',
    timetable: tt,
    availability: AVAILABILITY,
    unavailableConstraints: [],
  });
  assert.equal(roomClash.available, false);
  assert.equal(roomClash.hasConflict, true);
});

test('Ambiguous disruption prompts for clarification instead of guessing', () => {
  const ambiguous1 = fallbackParseDisruption('Sir is absent today.', FACULTY, ROOMS);
  assert.equal(ambiguous1.needsClarification, true);
  assert.ok(ambiguous1.clarificationQuestion);

  const ambiguous2 = fallbackParseDisruption('Lab computers are broken', FACULTY, ROOMS);
  assert.equal(ambiguous2.needsClarification, true);
  assert.ok(ambiguous2.clarificationQuestion);
});

test('Notification builder produces clear coordinator-ready notice', () => {
  const msg = buildNotificationMessage({
    className: 'SY-A',
    subjectName: 'DBMS Lab',
    originalStartTime: '11:00',
    originalEndTime: '12:00',
    newStartTime: '12:00',
    newEndTime: '13:00',
    originalFaculty: 'Kulkarni',
    newFaculty: 'Kulkarni',
    originalRoom: 'Lab 2',
    newRoom: 'Lab 1',
  });
  assert.match(msg, /SY-A/);
  assert.match(msg, /DBMS Lab/);
  assert.match(msg, /Lab 1/);
  assert.match(msg, /12 PM to 1 PM/);
});

test('Availability intent handles "patil sir is available today" cleanly and detects active leave to restore', () => {
  const parsed = fallbackParseDisruption('patil sir is available today', FACULTY, ROOMS);
  assert.equal(parsed.intent, 'availability');
  assert.equal(parsed.resource, 'Patil');
  assert.equal(parsed.needsClarification, false);

  const plan = generateReschedulingPlan({
    parsed,
    faculty: FACULTY,
    rooms: ROOMS,
    timetable: baseTimetable(),
    availability: AVAILABILITY,
    unavailableConstraints: [
      {
        id: 'uc-patil',
        disruptionId: 'dis-1',
        resourceId: 'fac-patil',
        resourceName: 'Patil',
        resourceType: 'faculty',
        unavailableFrom: '11:00',
        unavailableUntil: '13:00',
        reason: 'Leave',
      },
    ],
  });

  assert.equal(plan.overallStatus, 'availability_update');
  assert.equal(plan.availabilityUpdate?.activeConstraintsToClear.length, 1);
  assert.equal(plan.availabilityUpdate?.unbookedSlotsToMarkFree.length, 1);
  assert.equal(plan.availabilityUpdate?.unbookedSlotsToMarkFree[0].startTime, '12:00');
});

test('Direct reschedule request validates Room 303 move and rejects lab-in-classroom', () => {
  const validPlan = generateReschedulingPlan({
    parsed: {
      intent: 'reschedule',
      resource: 'Room 303',
      resourceType: 'room',
      unavailableFrom: '11:00',
      unavailableUntil: '12:00',
      reason: 'Manual reschedule request',
      affectedClasses: [],
      targetClass: 'SY-B',
      targetSubject: 'DSA',
      targetRoom: 'Room 303',
      needsClarification: false,
    },
    faculty: FACULTY,
    rooms: ROOMS,
    timetable: baseTimetable(),
    availability: AVAILABILITY,
    unavailableConstraints: [],
  });
  assert.equal(validPlan.overallStatus, 'resolvable');
  assert.equal(validPlan.affectedPlans[0].recommendedCandidate?.proposedRoomName, 'Room 303');

  const blockedLabMove = generateReschedulingPlan({
    parsed: {
      intent: 'reschedule',
      resource: 'Room 303',
      resourceType: 'room',
      unavailableFrom: '11:00',
      unavailableUntil: '12:00',
      reason: 'Manual reschedule request',
      affectedClasses: [],
      targetClass: 'SY-A',
      targetSubject: 'DBMS Lab',
      targetRoom: 'Room 303',
      needsClarification: false,
    },
    faculty: FACULTY,
    rooms: ROOMS,
    timetable: baseTimetable(),
    availability: AVAILABILITY,
    unavailableConstraints: [],
  });
  assert.equal(blockedLabMove.overallStatus, 'unresolvable');
  assert.equal(blockedLabMove.affectedPlans[0].canRescheduleSameSlot, false);
});

test('No disruption phrase resolves without looping into clarification', () => {
  const parsed = fallbackParseDisruption('No disruption needed', FACULTY, ROOMS);
  assert.equal(parsed.intent, 'no_disruption');
  const plan = generateReschedulingPlan({
    parsed,
    faculty: FACULTY,
    rooms: ROOMS,
    timetable: baseTimetable(),
    availability: AVAILABILITY,
    unavailableConstraints: [],
  });
  assert.equal(plan.overallStatus, 'no_disruption');
});
