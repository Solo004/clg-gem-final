import type { AnalyzeResponse, AppStatePayload, ConflictCheckResult, ResourceType } from '../types';

async function readJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; details?: string[] };
  if (!res.ok) {
    const detail = Array.isArray(data.details) && data.details.length > 0 ? ` ${data.details[0]}` : '';
    throw new Error((data.error || `Request failed (${res.status})`) + detail);
  }
  return data;
}

export async function fetchAppState(): Promise<AppStatePayload> {
  const res = await fetch('/api/state');
  return readJson<AppStatePayload>(res);
}

export async function analyzeDisruption(message: string): Promise<AnalyzeResponse> {
  const res = await fetch('/api/disruptions/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
  });
  return readJson<AnalyzeResponse>(res);
}

export interface ApplyDisruptionPayload {
  rawInput: string;
  intent?: 'unavailability' | 'reschedule';
  parserSource: 'gemini' | 'fallback';
  resourceId: string | null;
  resourceName: string;
  resourceType: ResourceType;
  unavailableFrom: string;
  unavailableUntil: string;
  reason: string;
  actions: Array<{
    timetableId: string;
    proposedFacultyId: string;
    proposedRoomId: string;
    proposedStartTime: string;
    proposedEndTime: string;
    isTimeShift?: boolean;
  }>;
}

export async function restoreAvailability(payload: {
  resourceId: string;
  resourceName: string;
  resourceType: ResourceType;
  constraintIds: string[];
  addSlots: Array<{ startTime: string; endTime: string }>;
}): Promise<{ success: boolean; state: AppStatePayload }> {
  const res = await fetch('/api/disruptions/restore-availability', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return readJson(res);
}

export async function applyDisruption(
  payload: ApplyDisruptionPayload,
): Promise<{ success: boolean; disruptionId: string; notifications: string[]; state: AppStatePayload }> {
  const res = await fetch('/api/disruptions/apply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return readJson(res);
}

export async function acknowledgeUnresolved(payload: {
  rawInput: string;
  parserSource: 'gemini' | 'fallback';
  resourceId: string | null;
  resourceName: string;
  resourceType: ResourceType;
  unavailableFrom: string;
  unavailableUntil: string;
  reason: string;
  summary: string;
  timetableIds: string[];
}): Promise<{ success: boolean; disruptionId: string; state: AppStatePayload }> {
  const res = await fetch('/api/disruptions/acknowledge-unresolved', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return readJson(res);
}

export async function validateManualEdit(payload: {
  timetableId: string;
  facultyId: string;
  roomId: string;
  startTime: string;
  endTime: string;
}): Promise<{ validation: ConflictCheckResult }> {
  const res = await fetch('/api/timetable/validate-edit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return readJson(res);
}

export async function resetDemo(): Promise<{ success: boolean; state: AppStatePayload }> {
  const res = await fetch('/api/reset', { method: 'POST' });
  return readJson(res);
}
