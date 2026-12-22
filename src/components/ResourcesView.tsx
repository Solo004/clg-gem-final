import type { AppStatePayload } from '../types';
import { StatusBadge } from './StatusBadge';
import { formatSlotShort } from '../utils/formatters';

interface ResourcesViewProps {
  state: AppStatePayload;
}

const SLOTS = [
  { start: '10:00', end: '11:00', label: '10–11 AM' },
  { start: '11:00', end: '12:00', label: '11–12 PM' },
  { start: '12:00', end: '13:00', label: '12–1 PM' },
];

export function ResourcesView({ state }: ResourcesViewProps) {
  const { faculty, rooms, timetable, availability, unavailableConstraints } = state;

  const getFacultyCell = (facultyId: string, start: string, end: string) => {
    const blocked = unavailableConstraints.find(
      (c) =>
        c.resourceType === 'faculty' &&
        c.resourceId === facultyId &&
        c.unavailableFrom < end &&
        start < c.unavailableUntil,
    );
    const assigned = timetable.find(
      (t) => t.facultyId === facultyId && t.startTime < end && start < t.endTime,
    );
    const isFree = availability.some(
      (a) =>
        a.resourceType === 'faculty' &&
        a.resourceId === facultyId &&
        a.isFree &&
        a.startTime <= start &&
        a.endTime >= end,
    );

    if (blocked && !assigned) {
      return {
        label: `Unavailable (${blocked.reason})`,
        cls: 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]',
      };
    }
    if (assigned) {
      return {
        label: `${assigned.className} ${assigned.subjectName} (${assigned.roomName})`,
        cls:
          assigned.status === 'Modified'
            ? 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]'
            : assigned.status === 'Conflict'
              ? 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]'
              : 'bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE]',
      };
    }
    if (isFree) {
      return {
        label: 'Free (Available)',
        cls: 'bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]',
      };
    }
    return {
      label: 'Not listed free',
      cls: 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0]',
    };
  };

  const getRoomCell = (roomId: string, start: string, end: string) => {
    const blocked = unavailableConstraints.find(
      (c) =>
        (c.resourceType === 'room' || c.resourceType === 'lab') &&
        c.resourceId === roomId &&
        c.unavailableFrom < end &&
        start < c.unavailableUntil,
    );
    const assigned = timetable.find(
      (t) => t.roomId === roomId && t.startTime < end && start < t.endTime,
    );
    const isFree = availability.some(
      (a) =>
        a.resourceType === 'room' &&
        a.resourceId === roomId &&
        a.isFree &&
        a.startTime <= start &&
        a.endTime >= end,
    );

    if (blocked) {
      return {
        label: assigned
          ? `Outage · ${assigned.className} ${assigned.subjectName}`
          : `Unavailable (${blocked.reason})`,
        cls: 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]',
      };
    }
    if (assigned) {
      return {
        label: `${assigned.className} ${assigned.subjectName} (${assigned.facultyName})`,
        cls:
          assigned.status === 'Modified'
            ? 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]'
            : 'bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE]',
      };
    }
    if (isFree) {
      return {
        label: 'Free (Available)',
        cls: 'bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]',
      };
    }
    return {
      label: 'Not listed free',
      cls: 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0]',
    };
  };

  return (
    <div className="space-y-6">
      {/* Faculty Matrix */}
      <section className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
        <div className="bg-[#8A3A3A] px-5 py-3">
          <h2 className="font-display font-semibold text-white text-[15px]">
            Faculty Availability Matrix
          </h2>
          <p className="text-[11px] text-white/80 mt-0.5">
            ClassRescue strictly enforces explicit free periods recorded for each faculty member.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse min-w-[700px]">
            <thead>
              <tr className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-[#4B5563] font-semibold">
                <th className="py-3 px-4 w-[220px]">Faculty Member</th>
                <th className="py-3 px-4 w-[130px]">Recorded Free</th>
                {SLOTS.map((slot) => (
                  <th key={slot.start} className="py-3 px-4 font-mono tabular-nums">
                    {slot.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F6]">
              {faculty.map((f) => {
                const freeStr = availability
                  .filter((a) => a.resourceType === 'faculty' && a.resourceId === f.id && a.isFree)
                  .map((a) => formatSlotShort(a.startTime, a.endTime))
                  .join(', ');

                return (
                  <tr key={f.id}>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#111827] text-sm">{f.displayName}</div>
                      <div className="text-[11px] text-[#64748B]">{f.specialization}</div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#334155]">
                      {freeStr || '—'}
                    </td>
                    {SLOTS.map((slot) => {
                      const cell = getFacultyCell(f.id, slot.start, slot.end);
                      return (
                        <td key={slot.start} className="py-2.5 px-3">
                          <div className={`px-2.5 py-2 rounded border font-medium leading-snug ${cell.cls}`}>
                            {cell.label}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Classrooms & Labs Matrix */}
      <section className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
        <div className="bg-[#8A3A3A] px-5 py-3">
          <h2 className="font-display font-semibold text-white text-[15px]">
            Classrooms &amp; Laboratories Matrix
          </h2>
          <p className="text-[11px] text-white/80 mt-0.5">
            Laboratory sessions can only be assigned to rooms designated as Laboratories.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse min-w-[700px]">
            <thead>
              <tr className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-[#4B5563] font-semibold">
                <th className="py-3 px-4 w-[220px]">Room / Lab</th>
                <th className="py-3 px-4 w-[130px]">Recorded Free</th>
                {SLOTS.map((slot) => (
                  <th key={slot.start} className="py-3 px-4 font-mono tabular-nums">
                    {slot.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F6]">
              {rooms.map((r) => {
                const freeStr = availability
                  .filter((a) => a.resourceType === 'room' && a.resourceId === r.id && a.isFree)
                  .map((a) => formatSlotShort(a.startTime, a.endTime))
                  .join(', ');

                const activeOutage = unavailableConstraints.some(
                  (c) => (c.resourceType === 'room' || c.resourceType === 'lab') && c.resourceId === r.id,
                );

                return (
                  <tr key={r.id}>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#111827] text-sm">{r.name}</span>
                        {activeOutage && <StatusBadge status="Unavailable" compact />}
                      </div>
                      <div className="text-[11px] text-[#64748B] capitalize">
                        {r.type} · {r.building} · Capacity {r.capacity}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#334155]">
                      {freeStr || '—'}
                    </td>
                    {SLOTS.map((slot) => {
                      const cell = getRoomCell(r.id, slot.start, slot.end);
                      return (
                        <td key={slot.start} className="py-2.5 px-3">
                          <div className={`px-2.5 py-2 rounded border font-medium leading-snug ${cell.cls}`}>
                            {cell.label}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
