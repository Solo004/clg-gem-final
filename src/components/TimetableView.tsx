import { useMemo, useState } from 'react';
import { Eye, RotateCcw, Search, X } from 'lucide-react';
import type { AppStatePayload, TimetableEntry } from '../types';
import { StatusBadge } from './StatusBadge';
import { formatSlot12h, formatSlotShort } from '../utils/formatters';

interface TimetableViewProps {
  state: AppStatePayload;
  onReportForResource: (prompt: string) => void;
}

export function TimetableView({ state, onReportForResource }: TimetableViewProps) {
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [facultyFilter, setFacultyFilter] = useState('all');
  const [roomFilter, setRoomFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedEntry, setSelectedEntry] = useState<TimetableEntry | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.timetable.filter((entry) => {
      if (classFilter !== 'all' && entry.className !== classFilter) return false;
      if (facultyFilter !== 'all' && entry.facultyName !== facultyFilter) return false;
      if (roomFilter !== 'all' && entry.roomName !== roomFilter) return false;
      if (statusFilter !== 'all' && entry.status !== statusFilter) return false;
      if (q) {
        const hay = `${entry.className} ${entry.subjectName} ${entry.facultyName} ${entry.roomName} ${entry.status} ${entry.changeNote ?? ''}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [state.timetable, search, classFilter, facultyFilter, roomFilter, statusFilter]);

  const hasActiveFilters =
    search.trim() !== '' ||
    classFilter !== 'all' ||
    facultyFilter !== 'all' ||
    roomFilter !== 'all' ||
    statusFilter !== 'all';

  const resetFilters = () => {
    setSearch('');
    setClassFilter('all');
    setFacultyFilter('all');
    setRoomFilter('all');
    setStatusFilter('all');
  };

  return (
    <div className="space-y-5">
      {/* Filter Toolbar */}
      <section className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
        <div className="bg-[#8A3A3A] px-5 py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-2">
          <div>
            <h2 className="font-display font-semibold text-white text-[15px]">
              Daily Lecture &amp; Laboratory Schedule
            </h2>
            <p className="text-[11px] text-white/80 mt-0.5">
              Showing <span className="font-mono font-medium tabular-nums text-white">{filtered.length}</span> of{' '}
              <span className="font-mono font-medium tabular-nums text-white">{state.timetable.length}</span> scheduled sessions
            </p>
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-white border border-white/40 hover:bg-white/15 rounded-md transition-colors whitespace-nowrap shrink-0 self-start md:self-auto cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear filters</span>
            </button>
          )}
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="relative lg:col-span-2">
              <label htmlFor="timetable-search" className="sr-only">
                Search timetable
              </label>
              <Search
                className="w-4 h-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="timetable-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search subject, faculty, class, or room…"
                className="w-full pl-9 pr-3 py-2 text-sm bg-[#F9FAFB] border border-[#D1D5DB] rounded-md text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:bg-white focus:border-[#8A3A3A] focus:ring-2 focus:ring-[#8A3A3A]/15"
              />
            </div>

            <label className="sr-only" htmlFor="filter-class">
              Filter by class
            </label>
            <select
              id="filter-class"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-[#F9FAFB] border border-[#D1D5DB] rounded-md text-[#1F2937] focus:outline-none focus:border-[#8A3A3A]"
            >
              <option value="all">All Classes</option>
              {state.classes.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>

            <label className="sr-only" htmlFor="filter-faculty">
              Filter by faculty
            </label>
            <select
              id="filter-faculty"
              value={facultyFilter}
              onChange={(e) => setFacultyFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-[#F9FAFB] border border-[#D1D5DB] rounded-md text-[#1F2937] focus:outline-none focus:border-[#8A3A3A]"
            >
              <option value="all">All Faculty</option>
              {state.faculty.map((f) => (
                <option key={f.id} value={f.name}>
                  {f.displayName}
                </option>
              ))}
            </select>

            <label className="sr-only" htmlFor="filter-room">
              Filter by room
            </label>
            <select
              id="filter-room"
              value={roomFilter}
              onChange={(e) => setRoomFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-[#F9FAFB] border border-[#D1D5DB] rounded-md text-[#1F2937] focus:outline-none focus:border-[#8A3A3A]"
            >
              <option value="all">All Rooms &amp; Labs</option>
              {state.rooms.map((r) => (
                <option key={r.id} value={r.name}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          {/* Status Segmented Tabs */}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by status">
            {(['all', 'Scheduled', 'Modified', 'Conflict'] as const).map((status) => {
              const active = statusFilter === status;
              return (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#8A3A3A] text-white border-[#8A3A3A]'
                      : 'bg-white text-[#4B5563] border-[#D1D5DB] hover:bg-[#FBF6F6] hover:text-[#8A3A3A] hover:border-[#8A3A3A]/50'
                  }`}
                >
                  {status === 'all' ? 'All Statuses' : status}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Main Timetable Table */}
      <section className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-[#374151]">No matching timetable entries found.</p>
            <p className="text-xs text-[#6B7280] mt-1">
              Adjust your search term or reset the active filters to view all scheduled sessions.
            </p>
            <button
              type="button"
              onClick={resetFilters}
              className="mt-4 px-4 py-2 text-xs font-medium text-white bg-[#8A3A3A] rounded-md hover:bg-[#722F2F] transition-colors cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F9FAFB] text-xs font-semibold text-[#4B5563]">
                  <th className="py-3 px-4">Time</th>
                  <th className="py-3 px-4">Class</th>
                  <th className="py-3 px-4">Subject</th>
                  <th className="py-3 px-4">Faculty</th>
                  <th className="py-3 px-4">Room</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F6]">
                {filtered.map((entry) => {
                  const rowBg =
                    entry.status === 'Conflict'
                      ? 'bg-[#FEF2F2]/70'
                      : entry.status === 'Modified'
                        ? 'bg-[#FFFBEB]/70'
                        : 'hover:bg-[#F8FAFC]';

                  const timeChanged =
                    Boolean(entry.originalStartTime) &&
                    (entry.originalStartTime !== entry.startTime ||
                      entry.originalEndTime !== entry.endTime);

                  return (
                    <tr key={entry.id} className={`${rowBg} transition-colors`}>
                      <td className="py-3.5 px-4 font-mono text-xs font-medium text-[#111827] tabular-nums whitespace-nowrap">
                        <div>{formatSlot12h(entry.startTime, entry.endTime)}</div>
                        {timeChanged && entry.originalStartTime && entry.originalEndTime && (
                          <div className="text-[11px] text-[#92400E] line-through mt-0.5">
                            Was {formatSlotShort(entry.originalStartTime, entry.originalEndTime)}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-[#8A3A3A] whitespace-nowrap">
                        {entry.className}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-medium text-[#1F2937]">{entry.subjectName}</div>
                        <div className="text-[11px] text-[#6B7280] capitalize">{entry.subjectType}</div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="text-[#111827] font-medium">{entry.facultyName}</div>
                        {entry.originalFacultyName && entry.originalFacultyName !== entry.facultyName && (
                          <div className="text-[11px] text-[#92400E] line-through">
                            Was {entry.originalFacultyName}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="text-[#111827] font-medium">{entry.roomName}</div>
                        {entry.originalRoomName && entry.originalRoomName !== entry.roomName && (
                          <div className="text-[11px] text-[#92400E] line-through">
                            Was {entry.originalRoomName}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <StatusBadge status={entry.status} />
                        {entry.changeNote && (
                          <p className="text-[11px] text-[#6B7280] mt-1 max-w-[240px] truncate" title={entry.changeNote}>
                            {entry.changeNote}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedEntry(entry)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#8A3A3A] border border-[#8A3A3A]/50 bg-white hover:bg-[#FBF6F6] rounded-md transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Details</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Active Unavailability Banner */}
      {state.unavailableConstraints.length > 0 && (
        <section className="bg-white border border-[#FECACA] rounded-lg p-4 sm:p-5">
          <h3 className="font-display font-semibold text-[#991B1B] text-sm">
            Active Unavailable Resources Today
          </h3>
          <div className="mt-2.5 divide-y divide-[#FEE2E2]">
            {state.unavailableConstraints.map((c) => (
              <div key={c.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-semibold text-[#7F1D1D]">{c.resourceName}</span>
                  <span className="text-[#B91C1C]"> ({c.resourceType}) · {c.reason}</span>
                </div>
                <span className="font-mono tabular-nums text-[#991B1B]">
                  {formatSlot12h(c.unavailableFrom, c.unavailableUntil)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Detail Modal */}
      {selectedEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#111827]/50">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="detail-modal-title"
            className="w-full max-w-lg bg-white border border-[#E5E7EB] rounded-lg shadow-xl overflow-hidden"
          >
            <div className="bg-[#8A3A3A] px-5 py-3.5 flex items-center justify-between gap-3">
              <div>
                <h3 id="detail-modal-title" className="font-display font-semibold text-white text-base">
                  {selectedEntry.className} — {selectedEntry.subjectName}
                </h3>
                <p className="text-xs text-white/80 font-mono tabular-nums mt-0.5">
                  {formatSlot12h(selectedEntry.startTime, selectedEntry.endTime)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEntry(null)}
                aria-label="Close session details"
                className="p-1.5 rounded text-white/85 hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-[#6B7280]">Current Status</span>
                <StatusBadge status={selectedEntry.status} />
              </div>

              <div className="grid grid-cols-2 gap-4 pt-2 border-t border-[#F3F4F6]">
                <div>
                  <span className="text-xs text-[#6B7280]">Assigned Faculty</span>
                  <div className="font-medium text-[#111827] mt-0.5">{selectedEntry.facultyName}</div>
                  {selectedEntry.originalFacultyName &&
                    selectedEntry.originalFacultyName !== selectedEntry.facultyName && (
                      <div className="text-xs text-[#B45309] mt-0.5">
                        Original: {selectedEntry.originalFacultyName}
                      </div>
                    )}
                </div>
                <div>
                  <span className="text-xs text-[#6B7280]">Assigned Room</span>
                  <div className="font-medium text-[#111827] mt-0.5">
                    {selectedEntry.roomName} ({selectedEntry.roomType})
                  </div>
                  {selectedEntry.originalRoomName &&
                    selectedEntry.originalRoomName !== selectedEntry.roomName && (
                      <div className="text-xs text-[#B45309] mt-0.5">
                        Original: {selectedEntry.originalRoomName}
                      </div>
                    )}
                </div>
              </div>

              {selectedEntry.changeNote && (
                <div className="p-3 rounded-md bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] leading-relaxed">
                  {selectedEntry.changeNote}
                </div>
              )}

              <div className="pt-3 border-t border-[#F3F4F6] flex flex-wrap gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => {
                    const msg = `${selectedEntry.facultyName} sir is unavailable after ${formatSlotShort(
                      selectedEntry.startTime,
                      selectedEntry.endTime,
                    ).split('–')[0]}.`;
                    setSelectedEntry(null);
                    onReportForResource(msg);
                  }}
                  className="px-3 py-2 text-xs font-medium text-[#8A3A3A] border border-[#8A3A3A] bg-white rounded-md hover:bg-[#FBF6F6] transition-colors cursor-pointer"
                >
                  Report Faculty Leave
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const msg = `${selectedEntry.roomName} is unavailable today.`;
                    setSelectedEntry(null);
                    onReportForResource(msg);
                  }}
                  className="px-3 py-2 text-xs font-medium text-white bg-[#8A3A3A] rounded-md hover:bg-[#722F2F] transition-colors cursor-pointer"
                >
                  Report Room Outage
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
