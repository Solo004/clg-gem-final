import { useState } from 'react';
import { BellRing, Check, Copy, History } from 'lucide-react';
import type { AppStatePayload } from '../types';
import { StatusBadge } from './StatusBadge';
import { copyToClipboard, formatSlot12h, formatTimestamp } from '../utils/formatters';

interface HistoryNotificationsViewProps {
  state: AppStatePayload;
  onGoToDisruptions: () => void;
}

export function HistoryNotificationsView({
  state,
  onGoToDisruptions,
}: HistoryNotificationsViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (id: string, message: string) => {
    const ok = await copyToClipboard(message);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    }
  };

  return (
    <div className="space-y-6">
      {/* Student Notifications Section */}
      <section className="bg-white border border-[#DCE3EE] rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-semibold text-[#14284B] text-base flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#14284B]" aria-hidden="true" />
              <span>Generated Student Notifications</span>
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Ready-to-share official notices for WhatsApp, email, or department bulletin boards
            </p>
          </div>
          <span className="text-xs font-mono text-[#64748B] tabular-nums">
            {state.notifications.length} total
          </span>
        </div>

        {state.notifications.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-[#334155]">No student notices generated yet.</p>
            <p className="text-xs text-[#64748B] mt-1">
              Notices are created automatically when a timetable disruption is resolved or flagged.
            </p>
            <button
              type="button"
              onClick={onGoToDisruptions}
              className="mt-4 px-4 py-2 text-xs font-medium text-white bg-[#14284B] hover:bg-[#1D3766] rounded-md transition-colors"
            >
              Report a Disruption
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#EEF2F6]">
            {state.notifications.map((note) => {
              const isAlert = note.severity === 'alert';
              return (
                <article
                  key={note.id}
                  className={`p-5 ${isAlert ? 'bg-[#FEF2F2]/45' : 'bg-white'}`}
                >
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                    <div className="space-y-2 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                        <StatusBadge status={isAlert ? 'Conflict' : 'Confirmed'} compact />
                        <span className="font-semibold text-[#14284B]">
                          {note.className} · {note.subjectName}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatTimestamp(note.createdAt)}</span>
                      </div>

                      <p className="text-sm text-[#1E293B] leading-relaxed bg-[#F8FAFC] border border-[#E2E8F0] rounded-md p-3.5">
                        {note.message}
                      </p>

                      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-[#64748B]">
                        <span>
                          Original Time: <strong className="text-[#334155] font-mono tabular-nums">{note.originalTime}</strong>
                        </span>
                        <span>
                          Updated Time: <strong className="text-[#334155] font-mono tabular-nums">{note.newTime}</strong>
                        </span>
                        <span>
                          Faculty: <strong className="text-[#334155]">{note.newFaculty}</strong>
                        </span>
                        <span>
                          Room: <strong className="text-[#334155]">{note.newRoom}</strong>
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleCopy(note.id, note.message)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#14284B] hover:bg-[#1D3766] rounded-md transition-colors whitespace-nowrap shrink-0 self-start"
                    >
                      {copiedId === note.id ? (
                        <>
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copy Notification</span>
                        </>
                      )}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Persistent Rescheduling History Table */}
      <section className="bg-white border border-[#DCE3EE] rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-semibold text-[#14284B] text-base flex items-center gap-2">
              <History className="w-4 h-4 text-[#14284B]" aria-hidden="true" />
              <span>Rescheduling Change History</span>
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Complete audit log comparing original and updated timetable entries
            </p>
          </div>
          <span className="text-xs font-mono text-[#64748B] tabular-nums">
            {state.history.length} records
          </span>
        </div>

        {state.history.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#64748B]">
            No rescheduling history recorded yet. Applied changes persist across page reloads.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[760px]">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#475569] font-semibold">
                  <th className="py-2.5 px-4">Class &amp; Subject</th>
                  <th className="py-2.5 px-4">Original Assignment</th>
                  <th className="py-2.5 px-4">Updated Assignment</th>
                  <th className="py-2.5 px-4">Trigger</th>
                  <th className="py-2.5 px-4">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F6]">
                {state.history.map((h) => (
                  <tr key={h.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 px-4 font-medium text-[#14284B] whitespace-nowrap">
                      {h.className} {h.subjectName}
                    </td>
                    <td className="py-3 px-4 text-[#64748B] whitespace-nowrap font-mono tabular-nums">
                      {h.originalFaculty} · {h.originalRoom} · {h.originalTime}
                    </td>
                    <td className="py-3 px-4 font-medium text-[#111827] whitespace-nowrap font-mono tabular-nums">
                      {h.changeType === 'flagged_unresolved'
                        ? 'Pending resolution'
                        : `${h.newFaculty} · ${h.newRoom} · ${h.newTime}`}
                    </td>
                    <td className="py-3 px-4 text-[#475569]">{h.reason}</td>
                    <td className="py-3 px-4 text-[#64748B] font-mono tabular-nums whitespace-nowrap">
                      {formatTimestamp(h.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Logged Disruptions Summary */}
      {state.disruptions.length > 0 && (
        <section className="bg-white border border-[#DCE3EE] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8F0]">
            <h2 className="font-display font-semibold text-[#14284B] text-base">
              Logged Disruptions
            </h2>
          </div>
          <div className="divide-y divide-[#EEF2F6]">
            {state.disruptions.map((d) => (
              <div key={d.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="space-y-0.5 min-w-0">
                  <div className="font-medium text-[#111827]">
                    &ldquo;{d.rawInput}&rdquo;
                  </div>
                  <div className="text-[#64748B]">
                    {d.resourceName} ({d.resourceType}) ·{' '}
                    <span className="font-mono tabular-nums">
                      {formatSlot12h(d.unavailableFrom, d.unavailableUntil)}
                    </span>{' '}
                    · {d.reason} · Parsed via {d.parserSource === 'gemini' ? 'Gemini AI' : 'Fallback parser'}
                  </div>
                </div>
                <StatusBadge status={d.status} compact />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
