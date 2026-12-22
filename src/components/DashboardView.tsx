import { useState, type FormEvent } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Send } from 'lucide-react';
import type { AppStatePayload } from '../types';
import { StatusBadge } from './StatusBadge';
import { formatSlotShort, formatTimestamp } from '../utils/formatters';

interface DashboardViewProps {
  state: AppStatePayload;
  onNavigateTimetable: () => void;
  onNavigateHistory: () => void;
  onNavigateResources: () => void;
  onQuickAnalyze: (message: string) => void;
}

const SLOTS = [
  { start: '10:00', end: '11:00', label: '10–11 AM' },
  { start: '11:00', end: '12:00', label: '11–12 PM' },
  { start: '12:00', end: '13:00', label: '12–1 PM' },
];

const QUICK_EXAMPLES = [
  'Patil sir is on leave after 11.',
  'Lab 2 computers are down today.',
];

export function DashboardView({
  state,
  onNavigateTimetable,
  onNavigateHistory,
  onNavigateResources,
  onQuickAnalyze,
}: DashboardViewProps) {
  const [quickText, setQuickText] = useState('');

  const { stats, timetable, faculty, availability, unavailableConstraints, history, notifications } =
    state;

  const handleQuickSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = quickText.trim();
    if (!trimmed) return;
    onQuickAnalyze(trimmed);
  };

  // Real chart data computed from live timetable & explicit availability slots
  const hourlyChartData = SLOTS.map((slot) => {
    const activeClasses = timetable.filter(
      (t) => t.startTime < slot.end && slot.start < t.endTime,
    ).length;

    const freeFaculty = faculty.filter((f) => {
      const hasFreeSlot = availability.some(
        (a) =>
          a.resourceType === 'faculty' &&
          a.resourceId === f.id &&
          a.isFree &&
          a.startTime <= slot.start &&
          a.endTime >= slot.end,
      );
      const blocked = unavailableConstraints.some(
        (c) =>
          c.resourceType === 'faculty' &&
          c.resourceId === f.id &&
          c.unavailableFrom < slot.end &&
          slot.start < c.unavailableUntil,
      );
      return hasFreeSlot && !blocked;
    }).length;

    const modifiedInSlot = timetable.filter(
      (t) =>
        t.startTime < slot.end &&
        slot.start < t.endTime &&
        (t.status === 'Modified' || t.status === 'Conflict'),
    ).length;

    return {
      slot: slot.label,
      Scheduled: activeClasses,
      'Free Faculty': freeFaculty,
      Affected: modifiedInSlot,
    };
  });

  const kpis = [
    {
      label: 'Classes Scheduled Today',
      value: stats.totalClassesToday,
      sub: 'SY-A & SY-B sessions',
      accent: 'text-[#8A3A3A]',
    },
    {
      label: 'Total Faculty',
      value: stats.totalFaculty,
      sub: 'Active roster',
      accent: 'text-[#111827]',
    },
    {
      label: 'Available Faculty',
      value: stats.availableFacultyCount,
      sub: 'With open free periods',
      accent: 'text-[#15803D]',
    },
    {
      label: 'Rooms & Labs',
      value: stats.totalRooms + stats.totalLabs,
      sub: `${stats.totalRooms} classrooms · ${stats.totalLabs} labs`,
      accent: 'text-[#111827]',
    },
    {
      label: 'Affected Classes',
      value: stats.affectedClassesCount,
      sub:
        stats.conflictClassesCount > 0
          ? `${stats.modifiedClassesCount} modified · ${stats.conflictClassesCount} conflict`
          : `${stats.modifiedClassesCount} rescheduled`,
      accent: stats.conflictClassesCount > 0 ? 'text-[#B91C1C]' : 'text-[#B45309]',
    },
    {
      label: 'Resolved Disruptions',
      value: stats.resolvedDisruptionsCount,
      sub:
        stats.unresolvedDisruptionsCount > 0
          ? `${stats.unresolvedDisruptionsCount} pending manual review`
          : 'All resolved cleanly',
      accent: 'text-[#15803D]',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Portal Hero Title matching JSPM RSCOE Reference */}
      <section className="text-center pt-1 pb-2 space-y-1.5">
        <h1 className="font-display font-bold text-[#8A3A3A] text-2xl sm:text-[34px] tracking-[-0.02em] leading-tight">
          ClassRescue Portal
        </h1>
        <p className="text-sm sm:text-[17px] font-medium text-[#374151]">
          AI-Powered Smart College Timetable Management System
        </p>
        <p className="text-xs sm:text-sm text-[#6B7280] max-w-2xl mx-auto">
          Report unexpected faculty leave or room outages in plain English to detect affected classes, validate conflict-free replacements, and generate student notices.
        </p>
      </section>

      {/* Quick Disruption Reporting Card */}
      <section className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
        <div className="bg-[#8A3A3A] px-4 sm:px-5 py-3 flex items-center justify-between gap-2">
          <h2 className="font-display font-semibold text-white text-[13.5px] sm:text-[15px] truncate">
            Report a Scheduling Disruption
          </h2>
          <span className="inline-block bg-[#E5C567] text-[#111827] text-[10px] font-bold tracking-[0.06em] uppercase px-2 py-0.5 rounded whitespace-nowrap shrink-0">
            AI Assisted
          </span>
        </div>

        <div className="p-5 sm:p-6">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <p className="text-sm text-[#4B5563] max-w-xl">
              Describe a faculty leave, classroom outage, or laboratory fault in everyday language. ClassRescue identifies affected classes and validates conflict-free replacements.
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-[#6B7280]">Try:</span>
              {QUICK_EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => onQuickAnalyze(ex)}
                  className="px-2.5 py-1.5 rounded-md border border-[#8A3A3A]/35 bg-white hover:bg-[#FBF6F6] hover:border-[#8A3A3A] text-[#8A3A3A] font-medium transition-colors whitespace-nowrap cursor-pointer"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleQuickSubmit} className="mt-4 flex flex-col sm:flex-row gap-2.5">
            <label htmlFor="quick-disruption-input" className="sr-only">
              Describe a disruption
            </label>
            <input
              id="quick-disruption-input"
              type="text"
              value={quickText}
              onChange={(e) => setQuickText(e.target.value)}
              placeholder='Example: "Patil sir is on leave after 11." or "Lab 2 computers are down today."'
              className="flex-1 px-3.5 py-2.5 text-sm bg-[#F9FAFB] border border-[#D1D5DB] rounded-md text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:bg-white focus:border-[#8A3A3A] focus:ring-2 focus:ring-[#8A3A3A]/15"
            />
            <button
              type="submit"
              disabled={!quickText.trim()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#8A3A3A] hover:bg-[#722F2F] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Analyze Disruption</span>
            </button>
          </form>
        </div>
      </section>

      {/* KPI Statistic Grid */}
      <section aria-label="Daily timetable metrics" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
        {kpis.map((item) => (
          <div
            key={item.label}
            className="bg-white border border-[#E5E7EB] border-t-2 border-t-[#8A3A3A] rounded-lg p-4 flex flex-col justify-between shadow-[0_1px_2px_rgba(17,24,39,0.03)]"
          >
            <span className="text-xs font-medium text-[#4B5563] leading-snug">{item.label}</span>
            <div className={`font-mono text-2xl font-semibold tabular-nums mt-2 ${item.accent}`}>
              {item.value}
            </div>
            <span className="text-[11px] text-[#6B7280] mt-1 leading-tight">{item.sub}</span>
          </div>
        ))}
      </section>

      {/* Main Two-Column Grid: Timetable Overview + Hourly Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <section className="xl:col-span-7 bg-white border border-[#E5E7EB] rounded-lg flex flex-col overflow-hidden shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
          <div className="bg-[#8A3A3A] px-5 py-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-semibold text-white text-[15px]">
                Today&apos;s Timetable Overview
              </h2>
              <p className="text-[11px] text-white/80 mt-0.5">
                Live database schedule · 10:00 AM to 1:00 PM
              </p>
            </div>
            <button
              type="button"
              onClick={onNavigateTimetable}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white border border-white/40 hover:bg-white/15 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Full timetable</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left text-sm border-collapse min-w-[540px]">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F9FAFB] text-[11px] font-semibold text-[#4B5563]">
                  <th className="py-2.5 px-4">Time</th>
                  <th className="py-2.5 px-4">Class</th>
                  <th className="py-2.5 px-4">Subject</th>
                  <th className="py-2.5 px-4">Faculty</th>
                  <th className="py-2.5 px-4">Room</th>
                  <th className="py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6]">
                {timetable.map((entry) => {
                  const rowBg =
                    entry.status === 'Conflict'
                      ? 'bg-[#FEF2F2]/60'
                      : entry.status === 'Modified'
                        ? 'bg-[#FFFBEB]/65'
                        : 'hover:bg-[#F9FAFB]';
                  return (
                    <tr key={entry.id} className={`${rowBg} transition-colors`}>
                      <td className="py-3 px-4 font-mono text-xs font-medium text-[#1F2937] tabular-nums whitespace-nowrap">
                        {formatSlotShort(entry.startTime, entry.endTime)}
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#8A3A3A] whitespace-nowrap">
                        {entry.className}
                      </td>
                      <td className="py-3 px-4 text-[#374151] whitespace-nowrap">
                        {entry.subjectName}
                      </td>
                      <td className="py-3 px-4 text-[#1F2937] whitespace-nowrap">
                        <span>{entry.facultyName}</span>
                        {entry.originalFacultyName && entry.originalFacultyName !== entry.facultyName && (
                          <span className="block text-[11px] text-[#92400E] line-through">
                            {entry.originalFacultyName}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-[#1F2937] whitespace-nowrap">
                        <span>{entry.roomName}</span>
                        {entry.originalRoomName && entry.originalRoomName !== entry.roomName && (
                          <span className="block text-[11px] text-[#92400E] line-through">
                            {entry.originalRoomName}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusBadge status={entry.status} compact />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="xl:col-span-5 bg-white border border-[#E5E7EB] rounded-lg flex flex-col overflow-hidden shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
          <div className="bg-[#8A3A3A] px-5 py-3">
            <h2 className="font-display font-semibold text-white text-[15px]">
              Hourly Load &amp; Faculty Availability
            </h2>
            <p className="text-[11px] text-white/80 mt-0.5">
              Scheduled lectures vs explicitly free faculty per slot
            </p>
          </div>
          <div className="p-5 flex-1 flex flex-col">
            <div className="flex-1 min-h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={hourlyChartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                  <XAxis
                    dataKey="slot"
                    tick={{ fontSize: 12, fill: '#4B5563' }}
                    axisLine={{ stroke: '#D1D5DB' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 12, fill: '#6B7280' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '6px',
                      border: '1px solid #E5E7EB',
                      fontSize: '12px',
                      boxShadow: '0 4px 12px rgba(17, 24, 39, 0.08)',
                    }}
                  />
                  <Bar dataKey="Scheduled" fill="#8A3A3A" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="Free Faculty" fill="#15803D" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="Affected" fill="#B45309" radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap items-center gap-4 pt-3 mt-2 border-t border-[#F3F4F6] text-xs text-[#4B5563]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#8A3A3A]" aria-hidden="true" />
                Scheduled Classes
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#15803D]" aria-hidden="true" />
                Free Faculty
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#B45309]" aria-hidden="true" />
                Modified / Conflict
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Bottom Row: Faculty Availability + Recent Changes & Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
          <div className="bg-[#8A3A3A] px-5 py-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-semibold text-white text-[15px]">
                Faculty Availability Overview
              </h2>
              <p className="text-[11px] text-white/80 mt-0.5">
                Verified free periods only (no assumed availability)
              </p>
            </div>
            <button
              type="button"
              onClick={onNavigateResources}
              className="px-2.5 py-1 text-xs font-medium text-white border border-white/40 hover:bg-white/15 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              View matrix
            </button>
          </div>

          <div className="p-5 divide-y divide-[#F3F4F6]">
            {faculty.map((f) => {
              const freeWindows = availability
                .filter((a) => a.resourceType === 'faculty' && a.resourceId === f.id && a.isFree)
                .map((a) => formatSlotShort(a.startTime, a.endTime));
              const activeLeave = unavailableConstraints.find(
                (c) => c.resourceType === 'faculty' && c.resourceId === f.id,
              );
              return (
                <div key={f.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#111827] truncate">{f.displayName}</div>
                    <div className="text-xs text-[#6B7280] truncate">
                      {f.specialization}
                      {freeWindows.length > 0 && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono tabular-nums">Free {freeWindows.join(', ')}</span>
                        </>
                      )}
                      {freeWindows.length === 0 && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span>No free period logged</span>
                        </>
                      )}
                    </div>
                  </div>
                  <StatusBadge
                    status={activeLeave ? 'Unavailable' : freeWindows.length > 0 ? 'Available' : 'Scheduled'}
                    compact
                  />
                </div>
              );
            })}
          </div>
        </section>

        <section className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
          <div className="bg-[#8A3A3A] px-5 py-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-semibold text-white text-[15px]">
                Recent Changes &amp; Notices
              </h2>
              <p className="text-[11px] text-white/80 mt-0.5">
                Audit log of applied rescheduling updates
              </p>
            </div>
            <button
              type="button"
              onClick={onNavigateHistory}
              className="px-2.5 py-1 text-xs font-medium text-white border border-white/40 hover:bg-white/15 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              View all
            </button>
          </div>

          <div className="p-5">
            {history.length === 0 && notifications.length === 0 ? (
              <div className="py-8 text-center border border-dashed border-[#D1D5DB] rounded-md bg-[#F9FAFB]">
                <p className="text-sm font-medium text-[#374151]">No timetable changes recorded yet</p>
                <p className="text-xs text-[#6B7280] mt-1">
                  Submit a disruption above to test automated rescheduling and notice generation.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#F3F4F6]">
                {history.slice(0, 4).map((item) => (
                  <div key={item.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#111827]">
                        {item.className} {item.subjectName}
                        <span className="text-[#9CA3AF] font-normal"> · </span>
                        <span className="text-xs font-normal text-[#6B7280]">{item.reason}</span>
                      </div>
                      <div className="text-xs text-[#4B5563] mt-0.5 font-mono tabular-nums">
                        {item.changeType === 'faculty_swap'
                          ? `${item.originalFaculty} → ${item.newFaculty} (${item.originalTime})`
                          : item.changeType === 'room_swap'
                            ? `${item.originalRoom} → ${item.newRoom} (${item.originalTime})`
                            : item.changeType === 'time_shift'
                              ? `${item.originalTime} / ${item.originalRoom} → ${item.newTime} / ${item.newRoom}`
                              : `Unresolved outage on ${item.originalRoom}`}
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-[#6B7280] whitespace-nowrap shrink-0 tabular-nums">
                      {formatTimestamp(item.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
