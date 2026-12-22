import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import {
  ACADEMIC_DATE,
  getAvailability,
  getDb,
  getFaculty,
  getFullState,
  getRooms,
  getTimetable,
  getUnavailableConstraints,
  resetDemoData,
} from './server/db';
import { parseDisruptionMessage } from './server/aiParser';
import {
  buildNotificationMessage,
  formatRange12h,
  generateReschedulingPlan,
  validateSingleChange,
  validateTimetable,
} from './server/schedulingEngine';
import type { AnalyzeResponse, ResourceType, TimetableEntry, UnavailableConstraint } from './src/types';

const app = express();
const PORT = Number(process.env.PORT ?? 3000);

app.use(express.json({ limit: '1mb' }));

// Initialize DB once on startup
getDb();

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'ClassRescue' });
});

app.get('/api/state', (_req: Request, res: Response) => {
  try {
    res.json(getFullState());
  } catch (err) {
    console.error('[GET /api/state]', err);
    res.status(500).json({ error: 'Failed to load timetable state.' });
  }
});

app.get('/api/timetable', (req: Request, res: Response) => {
  try {
    let entries = getTimetable();
    const classFilter = String(req.query.class ?? '').trim().toLowerCase();
    const facultyFilter = String(req.query.faculty ?? '').trim().toLowerCase();
    const roomFilter = String(req.query.room ?? '').trim().toLowerCase();
    const statusFilter = String(req.query.status ?? '').trim().toLowerCase();
    const q = String(req.query.q ?? '').trim().toLowerCase();

    if (classFilter && classFilter !== 'all') {
      entries = entries.filter((e) => e.className.toLowerCase() === classFilter);
    }
    if (facultyFilter && facultyFilter !== 'all') {
      entries = entries.filter((e) => e.facultyName.toLowerCase() === facultyFilter);
    }
    if (roomFilter && roomFilter !== 'all') {
      entries = entries.filter((e) => e.roomName.toLowerCase() === roomFilter);
    }
    if (statusFilter && statusFilter !== 'all') {
      entries = entries.filter((e) => e.status.toLowerCase() === statusFilter);
    }
    if (q) {
      entries = entries.filter(
        (e) =>
          e.className.toLowerCase().includes(q) ||
          e.subjectName.toLowerCase().includes(q) ||
          e.facultyName.toLowerCase().includes(q) ||
          e.roomName.toLowerCase().includes(q) ||
          e.status.toLowerCase().includes(q),
      );
    }

    res.json({ timetable: entries });
  } catch (err) {
    console.error('[GET /api/timetable]', err);
    res.status(500).json({ error: 'Failed to fetch timetable.' });
  }
});

app.post('/api/disruptions/analyze', async (req: Request, res: Response) => {
  try {
    const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!rawMessage) {
      res.status(400).json({ error: 'Please enter a disruption description before analyzing.' });
      return;
    }
    if (rawMessage.length > 500) {
      res.status(400).json({ error: 'Disruption description must be 500 characters or fewer.' });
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
      timetable,
    });

    const plan = generateReschedulingPlan({
      parsed: parseResult.parsed,
      faculty,
      rooms,
      timetable,
      availability,
      unavailableConstraints,
    });

    const payload: AnalyzeResponse = {
      analysisId: crypto.randomUUID(),
      rawInput: rawMessage,
      parserSource: parseResult.parserSource,
      parserModel: parseResult.parserModel,
      fallbackNotice: parseResult.fallbackNotice,
      plan,
    };

    res.json(payload);
  } catch (err) {
    console.error('[POST /api/disruptions/analyze]', err);
    res.status(500).json({ error: 'Unable to analyze disruption right now.' });
  }
});

interface ApplyActionInput {
  timetableId: string;
  proposedFacultyId: string;
  proposedRoomId: string;
  proposedStartTime: string;
  proposedEndTime: string;
  isTimeShift?: boolean;
}

app.post('/api/disruptions/apply', (req: Request, res: Response) => {
  try {
    const rawInput = typeof req.body?.rawInput === 'string' ? req.body.rawInput.trim() : '';
    const intent = req.body?.intent === 'reschedule' ? 'reschedule' : 'unavailability';
    const parserSource: 'gemini' | 'fallback' =
      req.body?.parserSource === 'gemini' ? 'gemini' : 'fallback';
    const resourceId = typeof req.body?.resourceId === 'string' ? req.body.resourceId : null;
    const resourceName = typeof req.body?.resourceName === 'string' ? req.body.resourceName.trim() : '';
    const resourceTypeRaw = String(req.body?.resourceType ?? 'faculty');
    const resourceType: ResourceType =
      resourceTypeRaw === 'lab' || resourceTypeRaw === 'room' ? resourceTypeRaw : 'faculty';
    const unavailableFrom =
      typeof req.body?.unavailableFrom === 'string' ? req.body.unavailableFrom : '10:00';
    const unavailableUntil =
      typeof req.body?.unavailableUntil === 'string' ? req.body.unavailableUntil : '13:00';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : 'Unavailable';
    const actions: ApplyActionInput[] = Array.isArray(req.body?.actions) ? req.body.actions : [];

    if (!rawInput || !resourceName) {
      res.status(400).json({ error: 'Missing disruption details.' });
      return;
    }
    if (actions.length === 0) {
      res.status(400).json({ error: 'No rescheduling actions were provided.' });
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
    const nowIso = new Date().toISOString();

    const newConstraint: UnavailableConstraint | null =
      intent === 'unavailability' && resourceId
        ? {
            id: `uc-${crypto.randomUUID().slice(0, 8)}`,
            disruptionId,
            resourceId,
            resourceName,
            resourceType,
            unavailableFrom,
            unavailableUntil,
            reason,
          }
        : null;

    const allConstraints = newConstraint
      ? [...existingConstraints, newConstraint]
      : existingConstraints;

    // Independently revalidate every proposed change against the live DB state
    const workingTimetable: TimetableEntry[] = currentTimetable.map((t) => ({ ...t }));
    const validationErrors: string[] = [];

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
      const timeChanged =
        action.proposedStartTime !== orig.startTime || action.proposedEndTime !== orig.endTime;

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
        checkExplicitRoomFree: roomChanged || timeChanged,
      });

      if (!check.isValid) {
        validationErrors.push(
          `Validation rejected for ${orig.className} ${orig.subjectName}: ${check.summary}`,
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
          status: 'Modified',
        };
      }
    }

    if (validationErrors.length > 0) {
      res.status(409).json({
        error: 'Proposed timetable update failed independent conflict validation.',
        details: validationErrors,
      });
      return;
    }

    // Final whole-timetable invariant check before persisting
    const fullCheck = validateTimetable(workingTimetable, rooms, allConstraints);
    if (!fullCheck.valid) {
      res.status(409).json({
        error: 'Resulting timetable would contain unresolved conflicts.',
        details: fullCheck.conflicts,
      });
      return;
    }

    // Persist atomically inside a SQLite transaction
    const generatedMessages: string[] = [];

    db.exec('BEGIN TRANSACTION;');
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
        `Resolved ${actions.length} affected lecture${actions.length > 1 ? 's' : ''} after ${resourceName} became unavailable (${reason}).`,
        nowIso,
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
          newConstraint.reason,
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
        const orig = timetableMap.get(action.timetableId)!;
        const nextFac = facultyMap.get(action.proposedFacultyId)!;
        const nextRoom = roomMap.get(action.proposedRoomId)!;

        const timeChanged =
          action.proposedStartTime !== orig.startTime || action.proposedEndTime !== orig.endTime;
        const changeType = timeChanged
          ? 'time_shift'
          : nextRoom.id !== orig.roomId
            ? 'room_swap'
            : 'faculty_swap';

        const note = timeChanged
          ? `Shifted from ${formatRange12h(orig.startTime, orig.endTime)} (${orig.roomName}) to ${formatRange12h(action.proposedStartTime, action.proposedEndTime)} (${nextRoom.name}) due to ${reason}`
          : nextRoom.id !== orig.roomId
            ? `Moved from ${orig.roomName} to ${nextRoom.name} due to ${reason}`
            : `Faculty changed from ${orig.facultyName} to ${nextFac.name} due to ${reason}`;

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
          orig.id,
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
          nowIso,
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
          newRoom: nextRoom.name,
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
          nowIso,
        );
      }

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    res.json({
      success: true,
      disruptionId,
      notifications: generatedMessages,
      state: getFullState(),
    });
  } catch (err) {
    console.error('[POST /api/disruptions/apply]', err);
    res.status(500).json({ error: 'Failed to apply timetable changes.' });
  }
});

app.post('/api/disruptions/restore-availability', (req: Request, res: Response) => {
  try {
    const resourceId = typeof req.body?.resourceId === 'string' ? req.body.resourceId.trim() : '';
    const resourceName = typeof req.body?.resourceName === 'string' ? req.body.resourceName.trim() : '';
    const resourceTypeRaw = String(req.body?.resourceType ?? 'faculty');
    const resourceType: ResourceType =
      resourceTypeRaw === 'lab' || resourceTypeRaw === 'room' ? resourceTypeRaw : 'faculty';
    const constraintIds: string[] = Array.isArray(req.body?.constraintIds)
      ? req.body.constraintIds.map(String)
      : [];
    const addSlots: Array<{ startTime: string; endTime: string }> = Array.isArray(req.body?.addSlots)
      ? req.body.addSlots
          .filter(
            (s: unknown): s is { startTime: string; endTime: string } =>
              Boolean(s) &&
              typeof (s as { startTime?: unknown }).startTime === 'string' &&
              typeof (s as { endTime?: unknown }).endTime === 'string',
          )
      : [];

    if (!resourceId || !resourceName) {
      res.status(400).json({ error: 'Missing resource details.' });
      return;
    }

    const db = getDb();
    const availResourceType = resourceType === 'faculty' ? 'faculty' : 'room';
    const currentTimetable = getTimetable();

    db.exec('BEGIN TRANSACTION;');
    try {
      for (const cid of constraintIds) {
        db.prepare('DELETE FROM unavailable_constraints WHERE id = ? AND resource_id = ?').run(
          cid,
          resourceId,
        );
      }

      // If any Conflict timetable entry depended on this restored resource, return it to Scheduled
      if (constraintIds.length > 0) {
        if (resourceType === 'faculty') {
          db.prepare(
            "UPDATE timetable SET status = 'Scheduled', change_note = NULL WHERE status = 'Conflict' AND faculty_id = ?",
          ).run(resourceId);
        } else {
          db.prepare(
            "UPDATE timetable SET status = 'Scheduled', change_note = NULL WHERE status = 'Conflict' AND room_id = ?",
          ).run(resourceId);
        }
      }

      // Record any verified unbooked free slots (never override an assigned lecture)
      const insertSlot = db.prepare(`
        INSERT INTO availability_slots (id, resource_id, resource_type, day_date, start_time, end_time, is_free)
        VALUES (?, ?, ?, ?, ?, ?, 1)
      `);
      for (const slot of addSlots) {
        const booked = currentTimetable.some(
          (t) =>
            (resourceType === 'faculty' ? t.facultyId === resourceId : t.roomId === resourceId) &&
            t.startTime < slot.endTime &&
            slot.startTime < t.endTime,
        );
        if (booked) continue;

        const exists = db
          .prepare(
            'SELECT id FROM availability_slots WHERE resource_id = ? AND resource_type = ? AND start_time = ? AND end_time = ?',
          )
          .get(resourceId, availResourceType, slot.startTime, slot.endTime);
        if (!exists) {
          insertSlot.run(
            `av-${crypto.randomUUID().slice(0, 8)}`,
            resourceId,
            availResourceType,
            ACADEMIC_DATE,
            slot.startTime,
            slot.endTime,
          );
        }
      }

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    res.json({ success: true, state: getFullState() });
  } catch (err) {
    console.error('[POST /api/disruptions/restore-availability]', err);
    res.status(500).json({ error: 'Failed to update resource availability.' });
  }
});

app.post('/api/disruptions/acknowledge-unresolved', (req: Request, res: Response) => {
  try {
    const rawInput = typeof req.body?.rawInput === 'string' ? req.body.rawInput.trim() : '';
    const parserSource: 'gemini' | 'fallback' =
      req.body?.parserSource === 'gemini' ? 'gemini' : 'fallback';
    const resourceId = typeof req.body?.resourceId === 'string' ? req.body.resourceId : null;
    const resourceName = typeof req.body?.resourceName === 'string' ? req.body.resourceName.trim() : '';
    const resourceTypeRaw = String(req.body?.resourceType ?? 'lab');
    const resourceType: ResourceType =
      resourceTypeRaw === 'faculty' || resourceTypeRaw === 'room' ? resourceTypeRaw : 'lab';
    const unavailableFrom =
      typeof req.body?.unavailableFrom === 'string' ? req.body.unavailableFrom : '10:00';
    const unavailableUntil =
      typeof req.body?.unavailableUntil === 'string' ? req.body.unavailableUntil : '13:00';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : 'Outage';
    const summary = typeof req.body?.summary === 'string' ? req.body.summary.trim() : 'No valid replacement found.';
    const timetableIds: string[] = Array.isArray(req.body?.timetableIds) ? req.body.timetableIds : [];

    if (!rawInput || !resourceName || timetableIds.length === 0) {
      res.status(400).json({ error: 'Missing unresolved disruption details.' });
      return;
    }

    const db = getDb();
    const timetableMap = new Map(getTimetable().map((t) => [t.id, t]));
    const disruptionId = `dis-${crypto.randomUUID().slice(0, 8)}`;
    const nowIso = new Date().toISOString();

    db.exec('BEGIN TRANSACTION;');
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
        nowIso,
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
          reason,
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
          'Unassigned (No valid replacement)',
          formatRange12h(entry.startTime, entry.endTime),
          formatRange12h(entry.startTime, entry.endTime),
          `${resourceName}: ${reason}`,
          nowIso,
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
          reason,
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
          'Pending Coordinator Action',
          entry.facultyName,
          entry.roomName,
          message,
          nowIso,
        );
      }

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    res.json({ success: true, disruptionId, state: getFullState() });
  } catch (err) {
    console.error('[POST /api/disruptions/acknowledge-unresolved]', err);
    res.status(500).json({ error: 'Failed to record unresolved disruption.' });
  }
});

app.post('/api/timetable/validate-edit', (req: Request, res: Response) => {
  try {
    const { timetableId, facultyId, roomId, startTime, endTime } = req.body ?? {};
    const entry = getTimetable().find((t) => t.id === timetableId);
    const fac = getFaculty().find((f) => f.id === facultyId);
    const room = getRooms().find((r) => r.id === roomId);

    if (!entry || !fac || !room) {
      res.status(400).json({ error: 'Invalid timetable entry, faculty, or room.' });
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
      checkExplicitRoomFree: room.id !== entry.roomId || startTime !== entry.startTime,
    });

    res.json({ validation });
  } catch (err) {
    console.error('[POST /api/timetable/validate-edit]', err);
    res.status(500).json({ error: 'Validation check failed.' });
  }
});

app.post('/api/reset', (_req: Request, res: Response) => {
  try {
    resetDemoData();
    res.json({ success: true, state: getFullState() });
  } catch (err) {
    console.error('[POST /api/reset]', err);
    res.status(500).json({ error: 'Failed to reset demo data.' });
  }
});

async function startServer(): Promise<void> {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ClassRescue server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ClassRescue server:', err);
  process.exit(1);
});
