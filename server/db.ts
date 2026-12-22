import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AppStatePayload,
  AvailabilitySlot,
  DashboardStats,
  DisruptionRecord,
  Faculty,
  ReschedulingHistoryRecord,
  Room,
  StudentClass,
  StudentNotification,
  Subject,
  TimetableEntry,
  UnavailableConstraint,
} from '../src/types';
import { rangesOverlap } from './schedulingEngine';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'classrescue.sqlite');
export const ACADEMIC_DATE = new Date().toISOString().slice(0, 10);

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  dbInstance = new DatabaseSync(DB_PATH);
  dbInstance.exec('PRAGMA foreign_keys = ON;');
  dbInstance.exec('PRAGMA journal_mode = WAL;');
  initSchema(dbInstance);
  ensureSeeded(dbInstance);
  return dbInstance;
}

function initSchema(db: DatabaseSync): void {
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

function ensureSeeded(db: DatabaseSync): void {
  const row = db.prepare('SELECT COUNT(*) AS count FROM faculty').get() as { count: number } | undefined;
  if (!row || row.count === 0) {
    seedDatabase(db);
  }
}

export function resetDemoData(): void {
  const db = getDb();
  db.exec('BEGIN TRANSACTION;');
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
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

function seedDatabase(db: DatabaseSync): void {
  const insertFaculty = db.prepare(`
    INSERT INTO faculty (id, name, display_name, department, email, specialization)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const facultyRows = [
    ['fac-patil', 'Patil', 'Prof. Patil', 'Computer Engineering', 'patil@college.edu', 'Data Structures & Algorithms'],
    ['fac-kulkarni', 'Kulkarni', 'Prof. Kulkarni', 'Computer Engineering', 'kulkarni@college.edu', 'Database Management Systems'],
    ['fac-joshi', 'Joshi', 'Prof. Joshi', 'Applied Sciences', 'joshi@college.edu', 'Engineering Mathematics'],
    ['fac-deshmukh', 'Deshmukh', 'Prof. Deshmukh', 'Computer Engineering', 'deshmukh@college.edu', 'Algorithms & Operating Systems'],
  ];
  for (const f of facultyRows) insertFaculty.run(...f);

  const insertClass = db.prepare(`
    INSERT INTO classes (id, name, semester, division, student_count)
    VALUES (?, ?, ?, ?, ?)
  `);
  insertClass.run('cls-sya', 'SY-A', 'Semester IV', 'A', 64);
  insertClass.run('cls-syb', 'SY-B', 'Semester IV', 'B', 62);

  const insertSubject = db.prepare(`
    INSERT INTO subjects (id, code, name, type, department)
    VALUES (?, ?, ?, ?, ?)
  `);
  insertSubject.run('sub-dsa', 'CS201', 'DSA', 'lecture', 'Computer Engineering');
  insertSubject.run('sub-dbms-lab', 'CS204L', 'DBMS Lab', 'lab', 'Computer Engineering');
  insertSubject.run('sub-maths', 'MA202', 'Maths', 'lecture', 'Applied Sciences');

  const insertRoom = db.prepare(`
    INSERT INTO rooms (id, name, type, building, capacity)
    VALUES (?, ?, ?, ?, ?)
  `);
  insertRoom.run('room-301', 'Room 301', 'classroom', 'Academic Block A', 70);
  insertRoom.run('room-302', 'Room 302', 'classroom', 'Academic Block A', 70);
  insertRoom.run('room-303', 'Room 303', 'classroom', 'Academic Block A', 70);
  insertRoom.run('room-lab1', 'Lab 1', 'lab', 'Computing Wing', 36);
  insertRoom.run('room-lab2', 'Lab 2', 'lab', 'Computing Wing', 36);

  // Exact free periods specified by the AIgnite 2026 problem statement
  const insertAvail = db.prepare(`
    INSERT INTO availability_slots (id, resource_id, resource_type, day_date, start_time, end_time, is_free)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `);
  insertAvail.run('av-joshi-1', 'fac-joshi', 'faculty', ACADEMIC_DATE, '10:00', '12:00');
  insertAvail.run('av-deshmukh-1', 'fac-deshmukh', 'faculty', ACADEMIC_DATE, '11:00', '13:00');
  insertAvail.run('av-kulkarni-1', 'fac-kulkarni', 'faculty', ACADEMIC_DATE, '12:00', '13:00');
  insertAvail.run('av-room303-1', 'room-303', 'room', ACADEMIC_DATE, '10:00', '13:00');
  insertAvail.run('av-lab1-1', 'room-lab1', 'room', ACADEMIC_DATE, '12:00', '13:00');

  // Exact initial timetable from AIgnite 2026 problem statement
  const insertTimetable = db.prepare(`
    INSERT INTO timetable (
      id, class_id, subject_id, faculty_id, room_id, start_time, end_time, date, status,
      original_faculty_id, original_room_id, original_start_time, original_end_time, disruption_id, change_note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL)
  `);
  insertTimetable.run('tt-1', 'cls-sya', 'sub-dsa', 'fac-patil', 'room-301', '10:00', '11:00', ACADEMIC_DATE, 'Scheduled');
  insertTimetable.run('tt-2', 'cls-sya', 'sub-dbms-lab', 'fac-kulkarni', 'room-lab2', '11:00', '12:00', ACADEMIC_DATE, 'Scheduled');
  insertTimetable.run('tt-3', 'cls-syb', 'sub-dsa', 'fac-patil', 'room-302', '11:00', '12:00', ACADEMIC_DATE, 'Scheduled');
  insertTimetable.run('tt-4', 'cls-syb', 'sub-maths', 'fac-joshi', 'room-302', '12:00', '13:00', ACADEMIC_DATE, 'Scheduled');
}

export function getFaculty(): Faculty[] {
  const rows = getDb()
    .prepare('SELECT id, name, display_name, department, email, specialization FROM faculty ORDER BY name ASC')
    .all() as Array<Record<string, string>>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    displayName: r.display_name,
    department: r.department,
    email: r.email,
    specialization: r.specialization,
  }));
}

export function getClasses(): StudentClass[] {
  const rows = getDb()
    .prepare('SELECT id, name, semester, division, student_count FROM classes ORDER BY name ASC')
    .all() as Array<Record<string, string | number>>;
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    semester: String(r.semester),
    division: String(r.division),
    studentCount: Number(r.student_count),
  }));
}

export function getSubjects(): Subject[] {
  const rows = getDb()
    .prepare('SELECT id, code, name, type, department FROM subjects ORDER BY code ASC')
    .all() as Array<Record<string, string>>;
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    type: r.type as Subject['type'],
    department: r.department,
  }));
}

export function getRooms(): Room[] {
  const rows = getDb()
    .prepare('SELECT id, name, type, building, capacity FROM rooms ORDER BY type ASC, name ASC')
    .all() as Array<Record<string, string | number>>;
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    type: String(r.type) as Room['type'],
    building: String(r.building),
    capacity: Number(r.capacity),
  }));
}

export function getAvailability(): AvailabilitySlot[] {
  const rows = getDb()
    .prepare(
      'SELECT id, resource_id, resource_type, day_date, start_time, end_time, is_free FROM availability_slots ORDER BY resource_type ASC, start_time ASC',
    )
    .all() as Array<Record<string, string | number>>;
  return rows.map((r) => ({
    id: String(r.id),
    resourceId: String(r.resource_id),
    resourceType: String(r.resource_type) as AvailabilitySlot['resourceType'],
    dayDate: String(r.day_date),
    startTime: String(r.start_time),
    endTime: String(r.end_time),
    isFree: Boolean(r.is_free),
  }));
}

export function getUnavailableConstraints(): UnavailableConstraint[] {
  const rows = getDb()
    .prepare(
      'SELECT id, disruption_id, resource_id, resource_name, resource_type, unavailable_from, unavailable_until, reason FROM unavailable_constraints ORDER BY rowid ASC',
    )
    .all() as Array<Record<string, string>>;
  return rows.map((r) => ({
    id: r.id,
    disruptionId: r.disruption_id,
    resourceId: r.resource_id,
    resourceName: r.resource_name,
    resourceType: r.resource_type as UnavailableConstraint['resourceType'],
    unavailableFrom: r.unavailable_from,
    unavailableUntil: r.unavailable_until,
    reason: r.reason,
  }));
}

export function getTimetable(): TimetableEntry[] {
  const rows = getDb()
    .prepare(`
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
    `)
    .all() as Array<Record<string, string | null>>;

  return rows.map((r) => ({
    id: String(r.id),
    classId: String(r.class_id),
    className: String(r.class_name),
    subjectId: String(r.subject_id),
    subjectName: String(r.subject_name),
    subjectType: String(r.subject_type) as TimetableEntry['subjectType'],
    facultyId: String(r.faculty_id),
    facultyName: String(r.faculty_name),
    roomId: String(r.room_id),
    roomName: String(r.room_name),
    roomType: String(r.room_type) as TimetableEntry['roomType'],
    startTime: String(r.start_time),
    endTime: String(r.end_time),
    date: String(r.date),
    status: String(r.status) as TimetableEntry['status'],
    originalFacultyId: r.original_faculty_id,
    originalFacultyName: r.original_faculty_name,
    originalRoomId: r.original_room_id,
    originalRoomName: r.original_room_name,
    originalStartTime: r.original_start_time,
    originalEndTime: r.original_end_time,
    disruptionId: r.disruption_id,
    changeNote: r.change_note,
  }));
}

export function getDisruptions(): DisruptionRecord[] {
  const rows = getDb()
    .prepare(`
      SELECT id, raw_input, resource_id, resource_name, resource_type, unavailable_from,
             unavailable_until, reason, parser_source, status, affected_count, resolved_count,
             summary, created_at
      FROM disruptions
      ORDER BY rowid DESC
    `)
    .all() as Array<Record<string, string | number | null>>;

  return rows.map((r) => ({
    id: String(r.id),
    rawInput: String(r.raw_input),
    resourceId: r.resource_id ? String(r.resource_id) : null,
    resourceName: String(r.resource_name),
    resourceType: String(r.resource_type) as DisruptionRecord['resourceType'],
    unavailableFrom: String(r.unavailable_from),
    unavailableUntil: String(r.unavailable_until),
    reason: String(r.reason),
    parserSource: String(r.parser_source) as DisruptionRecord['parserSource'],
    status: String(r.status) as DisruptionRecord['status'],
    affectedCount: Number(r.affected_count),
    resolvedCount: Number(r.resolved_count),
    summary: String(r.summary),
    createdAt: String(r.created_at),
  }));
}

export function getHistory(): ReschedulingHistoryRecord[] {
  const rows = getDb()
    .prepare(`
      SELECT id, disruption_id, timetable_id, class_name, subject_name, original_faculty,
             new_faculty, original_room, new_room, original_time, new_time, reason,
             change_type, created_at
      FROM rescheduling_history
      ORDER BY rowid DESC
    `)
    .all() as Array<Record<string, string>>;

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
    changeType: r.change_type as ReschedulingHistoryRecord['changeType'],
    createdAt: r.created_at,
  }));
}

export function getNotifications(): StudentNotification[] {
  const rows = getDb()
    .prepare(`
      SELECT id, disruption_id, class_name, subject_name, original_time, new_time,
             new_faculty, new_room, severity, message, created_at
      FROM notifications
      ORDER BY rowid DESC
    `)
    .all() as Array<Record<string, string>>;

  return rows.map((r) => ({
    id: r.id,
    disruptionId: r.disruption_id,
    className: r.class_name,
    subjectName: r.subject_name,
    originalTime: r.original_time,
    newTime: r.new_time,
    newFaculty: r.new_faculty,
    newRoom: r.new_room,
    severity: r.severity as StudentNotification['severity'],
    message: r.message,
    createdAt: r.created_at,
  }));
}

export function getDashboardStats(
  timetable: TimetableEntry[],
  faculty: Faculty[],
  rooms: Room[],
  availability: AvailabilitySlot[],
  constraints: UnavailableConstraint[],
  disruptions: DisruptionRecord[],
): DashboardStats {
  const availableFacultyIds = new Set<string>();
  for (const slot of availability) {
    if (slot.resourceType !== 'faculty' || !slot.isFree) continue;
    const isBlocked = constraints.some(
      (c) =>
        c.resourceType === 'faculty' &&
        c.resourceId === slot.resourceId &&
        rangesOverlap(c.unavailableFrom, c.unavailableUntil, slot.startTime, slot.endTime),
    );
    if (!isBlocked) availableFacultyIds.add(slot.resourceId);
  }

  const modifiedClassesCount = timetable.filter((t) => t.status === 'Modified').length;
  const conflictClassesCount = timetable.filter((t) => t.status === 'Conflict').length;

  return {
    totalClassesToday: timetable.length,
    totalFaculty: faculty.length,
    availableFacultyCount: availableFacultyIds.size,
    totalRooms: rooms.filter((r) => r.type === 'classroom').length,
    totalLabs: rooms.filter((r) => r.type === 'lab').length,
    affectedClassesCount: modifiedClassesCount + conflictClassesCount,
    modifiedClassesCount,
    conflictClassesCount,
    resolvedDisruptionsCount: disruptions.filter((d) => d.status === 'Resolved').length,
    unresolvedDisruptionsCount: disruptions.filter((d) => d.status === 'Unresolved').length,
  };
}

export function getFullState(): AppStatePayload {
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
    disruptions,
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
    aiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0),
  };
}
