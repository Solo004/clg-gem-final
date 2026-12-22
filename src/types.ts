export type ResourceType = 'faculty' | 'room' | 'lab';
export type RoomType = 'classroom' | 'lab';
export type SubjectType = 'lecture' | 'lab';
export type TimetableStatus = 'Scheduled' | 'Confirmed' | 'Modified' | 'Conflict';

export interface Faculty {
  id: string;
  name: string;
  displayName: string;
  department: string;
  email: string;
  specialization: string;
}

export interface StudentClass {
  id: string;
  name: string;
  semester: string;
  division: string;
  studentCount: number;
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  type: SubjectType;
  department: string;
}

export interface Room {
  id: string;
  name: string;
  type: RoomType;
  building: string;
  capacity: number;
}

export interface AvailabilitySlot {
  id: string;
  resourceId: string;
  resourceType: 'faculty' | 'room';
  dayDate: string;
  startTime: string; // HH:MM (24h)
  endTime: string;   // HH:MM (24h)
  isFree: boolean;
}

export interface TimetableEntry {
  id: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  subjectType: SubjectType;
  facultyId: string;
  facultyName: string;
  roomId: string;
  roomName: string;
  roomType: RoomType;
  startTime: string;
  endTime: string;
  date: string;
  status: TimetableStatus;
  originalFacultyId?: string | null;
  originalFacultyName?: string | null;
  originalRoomId?: string | null;
  originalRoomName?: string | null;
  originalStartTime?: string | null;
  originalEndTime?: string | null;
  disruptionId?: string | null;
  changeNote?: string | null;
}

export interface UnavailableConstraint {
  id: string;
  disruptionId: string;
  resourceId: string;
  resourceName: string;
  resourceType: ResourceType;
  unavailableFrom: string; // HH:MM
  unavailableUntil: string; // HH:MM
  reason: string;
}

export type DisruptionIntent = 'unavailability' | 'availability' | 'reschedule' | 'no_disruption';

export interface ParsedDisruption {
  intent?: DisruptionIntent;
  resource: string;
  resourceType: ResourceType;
  unavailableFrom: string; // HH:MM or "start_of_day"
  unavailableUntil: string; // HH:MM or "end_of_day"
  reason: string;
  affectedClasses: string[];
  // Direct reschedule request fields (optional)
  targetClass?: string;
  targetSubject?: string;
  targetFaculty?: string;
  targetRoom?: string;
  targetStartTime?: string;
  targetEndTime?: string;
  needsClarification?: boolean;
  clarificationQuestion?: string;
  clarificationOptions?: string[];
  confidenceNote?: string;
}

export interface ConflictCheckResult {
  facultyConflict: boolean;
  facultyConflictDetail: string | null;
  classConflict: boolean;
  classConflictDetail: string | null;
  roomConflict: boolean;
  roomConflictDetail: string | null;
  roomTypeMismatch: boolean;
  roomTypeMismatchDetail: string | null;
  availabilityIssue: boolean;
  availabilityIssueDetail: string | null;
  isValid: boolean;
  summary: string;
}

export interface ReplacementCandidate {
  id: string;
  kind: 'faculty' | 'room' | 'time-shift';
  resourceId: string;
  resourceName: string;
  proposedFacultyId: string;
  proposedFacultyName: string;
  proposedRoomId: string;
  proposedRoomName: string;
  proposedStartTime: string;
  proposedEndTime: string;
  availabilityLabel: string;
  available: boolean;
  isRecommended: boolean;
  isTimeShift: boolean;
  score: number;
  reason: string;
  validation: ConflictCheckResult;
}

export interface AffectedClassPlan {
  entry: TimetableEntry;
  issueSummary: string;
  sameSlotCandidates: ReplacementCandidate[];
  timeShiftCandidates: ReplacementCandidate[];
  recommendedCandidate: ReplacementCandidate | null;
  canRescheduleSameSlot: boolean;
  unresolvedReason: string | null;
}

export interface AvailabilityUpdatePlan {
  resourceId: string;
  resourceName: string;
  resourceType: ResourceType;
  fromTime: string;
  untilTime: string;
  activeConstraintsToClear: UnavailableConstraint[];
  scheduledClassesForResource: TimetableEntry[];
  unbookedSlotsToMarkFree: Array<{ startTime: string; endTime: string }>;
  alreadyAvailable: boolean;
}

export interface ReschedulingPlan {
  parsed: ParsedDisruption;
  resolvedResource: {
    id: string;
    name: string;
    type: ResourceType;
  } | null;
  affectedPlans: AffectedClassPlan[];
  availabilityUpdate?: AvailabilityUpdatePlan | null;
  overallStatus:
    | 'resolvable'
    | 'partial'
    | 'unresolvable'
    | 'no_impact'
    | 'needs_clarification'
    | 'availability_update'
    | 'no_disruption';
  summaryMessage: string;
  totalAffected: number;
  totalResolvableSameSlot: number;
  totalUnresolvableSameSlot: number;
  timetableHealthBefore: { valid: boolean; conflicts: string[] };
}

export interface AnalyzeResponse {
  analysisId: string;
  rawInput: string;
  parserSource: 'gemini' | 'fallback';
  parserModel: string;
  fallbackNotice: string | null;
  plan: ReschedulingPlan;
}

export interface DisruptionRecord {
  id: string;
  rawInput: string;
  resourceId: string | null;
  resourceName: string;
  resourceType: ResourceType;
  unavailableFrom: string;
  unavailableUntil: string;
  reason: string;
  parserSource: 'gemini' | 'fallback';
  status: 'Resolved' | 'Unresolved' | 'No Impact';
  affectedCount: number;
  resolvedCount: number;
  summary: string;
  createdAt: string;
}

export interface ReschedulingHistoryRecord {
  id: string;
  disruptionId: string;
  timetableId: string;
  className: string;
  subjectName: string;
  originalFaculty: string;
  newFaculty: string;
  originalRoom: string;
  newRoom: string;
  originalTime: string;
  newTime: string;
  reason: string;
  changeType: 'faculty_swap' | 'room_swap' | 'time_shift' | 'flagged_unresolved';
  createdAt: string;
}

export interface StudentNotification {
  id: string;
  disruptionId: string;
  className: string;
  subjectName: string;
  originalTime: string;
  newTime: string;
  newFaculty: string;
  newRoom: string;
  severity: 'update' | 'alert';
  message: string;
  createdAt: string;
}

export interface DashboardStats {
  totalClassesToday: number;
  totalFaculty: number;
  availableFacultyCount: number;
  totalRooms: number;
  totalLabs: number;
  affectedClassesCount: number;
  modifiedClassesCount: number;
  conflictClassesCount: number;
  resolvedDisruptionsCount: number;
  unresolvedDisruptionsCount: number;
}

export interface AppStatePayload {
  date: string;
  stats: DashboardStats;
  timetable: TimetableEntry[];
  faculty: Faculty[];
  classes: StudentClass[];
  subjects: Subject[];
  rooms: Room[];
  availability: AvailabilitySlot[];
  unavailableConstraints: UnavailableConstraint[];
  disruptions: DisruptionRecord[];
  history: ReschedulingHistoryRecord[];
  notifications: StudentNotification[];
  aiConfigured: boolean;
}
