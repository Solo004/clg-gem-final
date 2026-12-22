import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  HelpCircle,
  Loader2,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { AnalyzeResponse, AppStatePayload, ReplacementCandidate } from '../types';
import {
  acknowledgeUnresolved,
  analyzeDisruption,
  applyDisruption,
  restoreAvailability,
} from '../services/api';
import { StatusBadge } from './StatusBadge';
import { copyToClipboard, formatSlot12h, formatSlotShort } from '../utils/formatters';

interface DisruptionViewProps {
  state: AppStatePayload;
  prefillMessage: string | null;
  onClearPrefill: () => void;
  onStateUpdated: (nextState: AppStatePayload, toast: string) => void;
  onOpenNotifications: () => void;
}

const EXAMPLE_PROMPTS = [
  'Patil sir is on leave after 11.',
  'Lab 2 computers are down today.',
  'Patil sir is available today.',
  'Move SY-B DSA to Room 303.',
  'Room 301 is unavailable from 10 to 11.',
];

export function DisruptionView({
  state,
  prefillMessage,
  onClearPrefill,
  onStateUpdated,
  onOpenNotifications,
}: DisruptionViewProps) {
  const [message, setMessage] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<AnalyzeResponse | null>(null);
  const [selectedCandidateMap, setSelectedCandidateMap] = useState<Record<string, ReplacementCandidate>>({});
  const [appliedNotifications, setAppliedNotifications] = useState<string[] | null>(null);
  const [hasApplied, setHasApplied] = useState(false);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [showJson, setShowJson] = useState(false);

  const runAnalysis = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) {
      setError('Please describe the disruption before analyzing.');
      return;
    }
    setError(null);
    setAppliedNotifications(null);
    setHasApplied(false);
    setAnalysis(null);
    setSelectedCandidateMap({});
    setIsAnalyzing(true);
    try {
      const result = await analyzeDisruption(trimmed);
      setAnalysis(result);
      const initialSelections: Record<string, ReplacementCandidate> = {};
      for (const ap of result.plan.affectedPlans) {
        if (ap.recommendedCandidate) {
          initialSelections[ap.entry.id] = ap.recommendedCandidate;
        }
      }
      setSelectedCandidateMap(initialSelections);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analysis failed.');
      setAnalysis(null);
    } finally {
      setIsAnalyzing(false);
    }
  };

  useEffect(() => {
    if (prefillMessage) {
      setMessage(prefillMessage);
      onClearPrefill();
      void runAnalysis(prefillMessage);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillMessage]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runAnalysis(message);
  };

  const handleApplyChanges = async () => {
    if (!analysis || !analysis.plan.resolvedResource) return;
    const actions = Object.entries(selectedCandidateMap).map(([timetableId, cand]) => ({
      timetableId,
      proposedFacultyId: cand.proposedFacultyId,
      proposedRoomId: cand.proposedRoomId,
      proposedStartTime: cand.proposedStartTime,
      proposedEndTime: cand.proposedEndTime,
      isTimeShift: cand.isTimeShift,
    }));

    if (actions.length === 0) {
      setError('Please select a valid replacement option first.');
      return;
    }

    setError(null);
    setIsApplying(true);
    try {
      const resp = await applyDisruption({
        rawInput: analysis.rawInput,
        intent: analysis.plan.parsed.intent === 'reschedule' ? 'reschedule' : 'unavailability',
        parserSource: analysis.parserSource,
        resourceId: analysis.plan.resolvedResource.id,
        resourceName: analysis.plan.resolvedResource.name,
        resourceType: analysis.plan.resolvedResource.type,
        unavailableFrom: analysis.plan.parsed.unavailableFrom,
        unavailableUntil: analysis.plan.parsed.unavailableUntil,
        reason: analysis.plan.parsed.reason,
        actions,
      });

      setAppliedNotifications(resp.notifications);
      setHasApplied(true);
      onStateUpdated(resp.state, 'Timetable updated and student notification generated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply timetable changes.');
    } finally {
      setIsApplying(false);
    }
  };

  const handleAcknowledgeUnresolved = async () => {
    if (!analysis || !analysis.plan.resolvedResource) return;
    const timetableIds = analysis.plan.affectedPlans.map((p) => p.entry.id);
    if (timetableIds.length === 0) return;

    setError(null);
    setIsApplying(true);
    try {
      const resp = await acknowledgeUnresolved({
        rawInput: analysis.rawInput,
        parserSource: analysis.parserSource,
        resourceId: analysis.plan.resolvedResource.id,
        resourceName: analysis.plan.resolvedResource.name,
        resourceType: analysis.plan.resolvedResource.type,
        unavailableFrom: analysis.plan.parsed.unavailableFrom,
        unavailableUntil: analysis.plan.parsed.unavailableUntil,
        reason: analysis.plan.parsed.reason,
        summary: analysis.plan.summaryMessage,
        timetableIds,
      });
      setHasApplied(true);
      onStateUpdated(resp.state, 'Disruption logged as unresolved and alert notice drafted.');
      const latestAlert = resp.state.notifications[0]?.message;
      setAppliedNotifications(latestAlert ? [latestAlert] : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to log unresolved disruption.');
    } finally {
      setIsApplying(false);
    }
  };

  const handleRestoreAvailability = async (includeFreeSlots: boolean) => {
    const info = analysis?.plan.availabilityUpdate;
    if (!info) return;
    setError(null);
    setIsApplying(true);
    try {
      const resp = await restoreAvailability({
        resourceId: info.resourceId,
        resourceName: info.resourceName,
        resourceType: info.resourceType,
        constraintIds: info.activeConstraintsToClear.map((c) => c.id),
        addSlots: includeFreeSlots ? info.unbookedSlotsToMarkFree : [],
      });
      setHasApplied(true);
      onStateUpdated(
        resp.state,
        includeFreeSlots
          ? `Availability updated for ${info.resourceName}.`
          : `Active outage/leave cleared for ${info.resourceName}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update resource availability.');
    } finally {
      setIsApplying(false);
    }
  };

  const handleCopy = async (text: string, idx: number) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedIndex(idx);
      setTimeout(() => setCopiedIndex(null), 2000);
    }
  };

  const selectedCount = Object.keys(selectedCandidateMap).length;

  return (
    <div className="space-y-6">
      {/* Input Card */}
      <section className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
        <div className="bg-[#8A3A3A] px-5 py-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-semibold text-white text-[15px]">
              AI Disruption Reporting
            </h2>
            <p className="text-[11px] text-white/80 mt-0.5">
              Describe what changed in everyday language. AI extracts the disruption; the scheduling engine validates all conflicts.
            </p>
          </div>
          <span className="inline-block bg-[#E5C567] text-[#111827] text-[10px] font-bold tracking-[0.06em] uppercase px-2 py-0.5 rounded whitespace-nowrap shrink-0">
            {state.aiConfigured ? 'Gemini Enabled' : 'Fallback Parser'}
          </span>
        </div>

        <div className="p-5 sm:p-6">
          <form onSubmit={handleSubmit} className="space-y-3">
            <label htmlFor="disruption-textarea" className="block text-xs font-semibold text-[#374151]">
              Disruption Description
            </label>
            <textarea
              id="disruption-textarea"
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder='Example: "Patil sir is on leave after 11." or "Lab 2 computers are down today."'
              className="w-full px-3.5 py-3 text-sm bg-[#F9FAFB] border border-[#D1D5DB] rounded-md text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:bg-white focus:border-[#8A3A3A] focus:ring-2 focus:ring-[#8A3A3A]/15 resize-y"
            />

            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-[#6B7280] mr-1">Examples:</span>
                {EXAMPLE_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => {
                      setMessage(prompt);
                      setError(null);
                    }}
                    className="px-2.5 py-1 text-xs border border-[#8A3A3A]/30 bg-white hover:bg-[#FBF6F6] hover:border-[#8A3A3A] text-[#8A3A3A] font-medium rounded-md transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-end">
                <button
                  type="submit"
                  disabled={isAnalyzing || !message.trim()}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#8A3A3A] hover:bg-[#722F2F] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>Analyzing…</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" aria-hidden="true" />
                      <span>Analyze Problem</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>

          {error && (
            <div
              role="alert"
              className="mt-4 p-3.5 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#991B1B] flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
        </div>
      </section>

      {/* Post-Apply Confirmation & Auto-Generated Notification */}
      {appliedNotifications && appliedNotifications.length > 0 && (
        <section className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h3 className="font-display font-semibold text-[#14532D] text-[15px]">
                  Timetable Saved &amp; Student Notice Ready
                </h3>
                <p className="text-xs text-[#166534] mt-0.5">
                  All changes were persisted to the database and validated against faculty, class, and room conflicts.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenNotifications}
              className="px-3 py-1.5 text-xs font-medium text-[#14532D] bg-white border border-[#86EFAC] rounded-md hover:bg-[#DCFCE7] transition-colors whitespace-nowrap self-start"
            >
              View History &amp; All Notices
            </button>
          </div>

          <div className="space-y-2.5">
            {appliedNotifications.map((notice, idx) => (
              <div
                key={idx}
                className="bg-white border border-[#BBF7D0] rounded-md p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <p className="text-sm text-[#1E293B] leading-relaxed">{notice}</p>
                <button
                  type="button"
                  onClick={() => void handleCopy(notice, idx)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#15803D] hover:bg-[#166534] rounded-md transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{copiedIndex === idx ? 'Copied!' : 'Copy Notification'}</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Analysis Results */}
      {analysis && (
        <div className="space-y-5">
          {/* Transparent Parser Source Notice */}
          {analysis.fallbackNotice && (
            <div className="p-3.5 rounded-md bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                <strong>Fallback Parser Used:</strong> {analysis.fallbackNotice}
              </span>
            </div>
          )}

          {/* No Disruption Needed */}
          {analysis.plan.overallStatus === 'no_disruption' && (
            <section className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg p-5 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h3 className="font-display font-semibold text-[#14532D] text-base">
                  No Timetable Change Needed
                </h3>
                <p className="text-sm text-[#166534] mt-0.5">{analysis.plan.summaryMessage}</p>
              </div>
            </section>
          )}

          {/* Availability Update / Restoration */}
          {analysis.plan.overallStatus === 'availability_update' &&
            analysis.plan.availabilityUpdate && (
              <section className="bg-white border border-[#BBF7D0] rounded-lg p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <CheckCircle2
                      className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div>
                      <h3 className="font-display font-semibold text-[#8A3A3A] text-base">
                        Availability Update: {analysis.plan.availabilityUpdate.resourceName}
                      </h3>
                      <p className="text-xs text-[#6B7280] mt-0.5">
                        Parsed via{' '}
                        <span className="font-medium text-[#374151]">{analysis.parserModel}</span>
                        <span aria-hidden="true"> · </span>
                        Window:{' '}
                        <span className="font-mono tabular-nums">
                          {formatSlot12h(
                            analysis.plan.availabilityUpdate.fromTime,
                            analysis.plan.availabilityUpdate.untilTime,
                          )}
                        </span>
                      </p>
                    </div>
                  </div>
                  <StatusBadge status="Available" />
                </div>

                <p className="text-sm text-[#374151] leading-relaxed">
                  {analysis.plan.summaryMessage}
                </p>

                {analysis.plan.availabilityUpdate.scheduledClassesForResource.length > 0 && (
                  <div className="text-xs text-[#4B5563] bg-[#F9FAFB] border border-[#E5E7EB] rounded-md p-3.5 space-y-1.5">
                    <div className="font-semibold text-[#8A3A3A]">
                      Currently Assigned Sessions (Preserved)
                    </div>
                    {analysis.plan.availabilityUpdate.scheduledClassesForResource.map((cls) => (
                      <div key={cls.id} className="font-mono tabular-nums">
                        {formatSlotShort(cls.startTime, cls.endTime)} — {cls.className}{' '}
                        {cls.subjectName} ({cls.roomName})
                      </div>
                    ))}
                  </div>
                )}

                {analysis.plan.availabilityUpdate.activeConstraintsToClear.length > 0 && (
                  <div className="text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-md p-3.5 space-y-1">
                    <div className="font-semibold">Active Leave / Outage Restriction Found</div>
                    {analysis.plan.availabilityUpdate.activeConstraintsToClear.map((c) => (
                      <div key={c.id}>
                        {c.resourceName} — {c.reason} (
                        <span className="font-mono tabular-nums">
                          {formatSlot12h(c.unavailableFrom, c.unavailableUntil)}
                        </span>
                        )
                      </div>
                    ))}
                  </div>
                )}

                {!hasApplied && !analysis.plan.availabilityUpdate.alreadyAvailable && (
                  <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                    {analysis.plan.availabilityUpdate.activeConstraintsToClear.length > 0 && (
                      <button
                        type="button"
                        disabled={isApplying}
                        onClick={() => void handleRestoreAvailability(false)}
                        className="px-4 py-2 text-xs font-medium text-white bg-[#15803D] hover:bg-[#166534] rounded-md transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {isApplying ? 'Updating…' : 'Restore Availability (Clear Outage/Leave)'}
                      </button>
                    )}
                    {analysis.plan.availabilityUpdate.unbookedSlotsToMarkFree.length > 0 && (
                      <button
                        type="button"
                        disabled={isApplying}
                        onClick={() => void handleRestoreAvailability(true)}
                        className="px-4 py-2 text-xs font-medium text-white bg-[#8A3A3A] hover:bg-[#722F2F] rounded-md transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {isApplying
                          ? 'Saving…'
                          : `Mark Free Window (${analysis.plan.availabilityUpdate.unbookedSlotsToMarkFree
                              .map((s) => formatSlotShort(s.startTime, s.endTime))
                              .join(', ')})`}
                      </button>
                    )}
                  </div>
                )}
              </section>
            )}

          {/* Clarification Needed */}
          {analysis.plan.overallStatus === 'needs_clarification' && (
            <section className="bg-white border border-[#FDE68A] rounded-lg p-6 space-y-4">
              <div className="flex items-start gap-3">
                <HelpCircle className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h3 className="font-display font-semibold text-[#8A3A3A] text-base">
                    Clarification Required
                  </h3>
                  <p className="text-sm text-[#374151] mt-1">{analysis.plan.summaryMessage}</p>
                </div>
              </div>
              {analysis.plan.parsed.clarificationOptions &&
                analysis.plan.parsed.clarificationOptions.length > 0 && (
                  <div className="flex flex-wrap gap-2 pl-8">
                    {analysis.plan.parsed.clarificationOptions.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          if (/no disruption|cancel|dismiss|ignore/i.test(opt)) {
                            setAnalysis(null);
                            setMessage('');
                            setError(null);
                            return;
                          }
                          setMessage(opt);
                          void runAnalysis(opt);
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-[#8A3A3A] bg-white border border-[#8A3A3A]/40 hover:border-[#8A3A3A] hover:bg-[#FBF6F6] rounded-md transition-colors cursor-pointer"
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                )}
            </section>
          )}

          {/* Stage 1: Detected Problem */}
          {analysis.plan.overallStatus !== 'needs_clarification' &&
            analysis.plan.overallStatus !== 'no_disruption' &&
            analysis.plan.overallStatus !== 'availability_update' && (
            <section className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
              <div className="bg-[#8A3A3A] px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display font-semibold text-white text-[15px]">
                    {analysis.plan.parsed.intent === 'reschedule'
                      ? '1. Detected Reschedule Request'
                      : '1. Detected Problem'}
                  </h3>
                  <p className="text-[11px] text-white/80 mt-0.5">
                    Parsed via <span className="font-medium text-white">{analysis.parserModel}</span>
                    <span aria-hidden="true"> · </span>
                    Verified independently against live timetable constraints
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowJson((v) => !v)}
                  className="px-2.5 py-1 text-xs font-medium text-white border border-white/40 hover:bg-white/15 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  {showJson ? 'Hide structured JSON' : 'Show structured JSON'}
                </button>
              </div>

              <div className="p-5 sm:p-6 space-y-4">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <span className="text-xs text-[#6B7280]">
                      {analysis.plan.parsed.intent === 'reschedule'
                        ? 'Target Session'
                        : 'Unavailable Resource'}
                    </span>
                    <div className="text-sm font-semibold text-[#111827] mt-0.5">
                      {analysis.plan.parsed.resource}
                    </div>
                  </div>
                  <div>
                    <span className="text-xs text-[#6B7280]">Resource Type</span>
                    <div className="text-sm font-semibold text-[#111827] mt-0.5 capitalize">
                      {analysis.plan.parsed.resourceType}
                    </div>
                  </div>
                  <div>
                    <span className="text-xs text-[#6B7280]">Affected Period</span>
                    <div className="text-sm font-mono font-medium text-[#111827] tabular-nums mt-0.5">
                      {formatSlot12h(
                        analysis.plan.parsed.unavailableFrom,
                        analysis.plan.parsed.unavailableUntil,
                      )}
                    </div>
                  </div>
                  <div>
                    <span className="text-xs text-[#6B7280]">Disruption Reason</span>
                    <div className="text-sm font-semibold text-[#111827] mt-0.5">
                      {analysis.plan.parsed.reason}
                    </div>
                  </div>
                </div>

                {showJson && (
                  <pre className="p-3.5 rounded-md bg-[#111827] text-[#E5E7EB] text-xs font-mono overflow-x-auto leading-relaxed">
                    {JSON.stringify(
                      {
                        resource: analysis.plan.parsed.resource,
                        resourceType: analysis.plan.parsed.resourceType,
                        unavailableFrom: analysis.plan.parsed.unavailableFrom,
                        unavailableUntil: analysis.plan.parsed.unavailableUntil,
                        reason: analysis.plan.parsed.reason,
                        affectedClasses: analysis.plan.parsed.affectedClasses,
                      },
                      null,
                      2,
                    )}
                  </pre>
                )}

                {analysis.plan.overallStatus === 'no_impact' && (
                  <div className="p-3.5 rounded-md bg-[#F0FDF4] border border-[#BBF7D0] text-sm text-[#166534]">
                    {analysis.plan.summaryMessage}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Stage 2, 3, 4: Affected Classes & Replacement Suggestions */}
          {analysis.plan.affectedPlans.map((ap, planIdx) => {
            const selected = selectedCandidateMap[ap.entry.id];
            const isUnresolvableSameSlot = !ap.canRescheduleSameSlot;

            return (
              <section
                key={ap.entry.id}
                className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden shadow-[0_1px_2px_rgba(17,24,39,0.04)]"
              >
                <div className="px-5 py-3.5 border-b border-[#E5E7EB] bg-[#FBF6F6] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display font-semibold text-[#8A3A3A] text-[15px]">
                      {planIdx === 0 ? '2. Affected Class: ' : 'Affected Class: '}
                      {ap.entry.className} {ap.entry.subjectName}
                    </h3>
                    <p className="text-xs text-[#4B5563] mt-0.5 font-mono tabular-nums">
                      {formatSlot12h(ap.entry.startTime, ap.entry.endTime)} · Current Faculty:{' '}
                      {ap.entry.facultyName} · Current Room: {ap.entry.roomName} ({ap.entry.subjectType})
                    </p>
                  </div>
                  <StatusBadge
                    status={ap.canRescheduleSameSlot ? 'Available' : 'Unresolved'}
                  />
                </div>

                <div className="p-5 space-y-5">
                  {/* Honest unresolvable explanation for same slot */}
                  {isUnresolvableSameSlot && (
                    <div className="p-4 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#991B1B] space-y-1">
                      <div className="font-semibold flex items-center gap-2">
                        <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Cannot reschedule in the {formatSlot12h(ap.entry.startTime, ap.entry.endTime)} slot</span>
                      </div>
                      <p className="text-xs text-[#7F1D1D] leading-relaxed pl-6">
                        {ap.unresolvedReason}
                      </p>
                    </div>
                  )}

                  {/* Replacement Suggestions Table */}
                  <div>
                    <h4 className="text-xs font-semibold text-[#475569] mb-2.5">
                      3. Same-Slot Replacement Evaluation ({formatSlotShort(ap.entry.startTime, ap.entry.endTime)})
                    </h4>
                    <div className="overflow-x-auto border border-[#E2E8F0] rounded-md">
                      <table className="w-full text-left text-xs border-collapse min-w-[640px]">
                        <thead>
                          <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#475569] font-semibold">
                            <th className="py-2.5 px-3">Select</th>
                            <th className="py-2.5 px-3">Candidate</th>
                            <th className="py-2.5 px-3">Recorded Free Window</th>
                            <th className="py-2.5 px-3">Conflict Check</th>
                            <th className="py-2.5 px-3">Reason</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EEF2F6]">
                          {ap.sameSlotCandidates.map((cand) => {
                            const isSelected = selected?.id === cand.id;
                            return (
                              <tr
                                key={cand.id}
                                className={
                                  cand.isRecommended
                                    ? 'bg-[#F0FDF4]/60'
                                    : !cand.available
                                      ? 'bg-[#F8FAFC]/80 text-[#64748B]'
                                      : 'hover:bg-[#F8FAFC]'
                                }
                              >
                                <td className="py-3 px-3 whitespace-nowrap">
                                  <input
                                    type="radio"
                                    name={`cand-${ap.entry.id}`}
                                    aria-label={`Select ${cand.resourceName}`}
                                    disabled={!cand.available}
                                    checked={isSelected}
                                    onChange={() =>
                                      setSelectedCandidateMap((prev) => ({
                                        ...prev,
                                        [ap.entry.id]: cand,
                                      }))
                                    }
                                    className="accent-[#8A3A3A]"
                                  />
                                </td>
                                <td className="py-3 px-3 whitespace-nowrap font-medium text-[#111827]">
                                  <span>{cand.resourceName}</span>
                                  {cand.isRecommended && (
                                    <span className="block text-[11px] text-[#15803D] font-semibold">
                                      Recommended
                                    </span>
                                  )}
                                </td>
                                <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                                  {cand.availabilityLabel}
                                </td>
                                <td className="py-3 px-3 whitespace-nowrap">
                                  {cand.available ? (
                                    <StatusBadge status="Confirmed" compact />
                                  ) : (
                                    <StatusBadge status="Unavailable" compact />
                                  )}
                                </td>
                                <td className="py-3 px-3 leading-relaxed max-w-[300px]">
                                  {cand.reason}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Optional Time-Shift Alternative (strictly separated from same-slot!) */}
                  {ap.timeShiftCandidates.length > 0 && (
                    <div className="p-4 rounded-md bg-[#F9FAFB] border border-[#D1D5DB] space-y-3">
                      <div>
                        <h4 className="text-xs font-semibold text-[#8A3A3A]">
                          Optional Time-Shift Alternative (Different Hour)
                        </h4>
                        <p className="text-xs text-[#6B7280] mt-0.5">
                          No laboratory is free at {formatSlotShort(ap.entry.startTime, ap.entry.endTime)}, so ClassRescue will never assign Lab 1 there. If you choose to move the session to a different hour, the option below passes all conflict rules:
                        </p>
                      </div>
                      <div className="space-y-2">
                        {ap.timeShiftCandidates.map((cand) => {
                          const isSelected = selected?.id === cand.id;
                          return (
                            <label
                              key={cand.id}
                              className={`flex items-start gap-3 p-3 rounded-md border cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[#FBF6F6] border-[#8A3A3A]'
                                  : 'bg-white border-[#E5E7EB] hover:border-[#9CA3AF]'
                              }`}
                            >
                              <input
                                type="radio"
                                name={`cand-${ap.entry.id}`}
                                checked={isSelected}
                                onChange={() =>
                                  setSelectedCandidateMap((prev) => ({
                                    ...prev,
                                    [ap.entry.id]: cand,
                                  }))
                                }
                                className="mt-1 accent-[#8A3A3A]"
                              />
                              <div className="text-xs space-y-0.5">
                                <div className="font-semibold text-[#8A3A3A]">
                                  Shift to {formatSlot12h(cand.proposedStartTime, cand.proposedEndTime)} in{' '}
                                  {cand.proposedRoomName} (Faculty: {cand.proposedFacultyName})
                                </div>
                                <div className="text-[#4B5563]">{cand.reason}</div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Selected Summary */}
                  {selected && (
                    <div className="p-4 rounded-md bg-[#F0FDF4] border border-[#BBF7D0] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#14532D]">
                      <div>
                        <strong>4. Selected Solution:</strong>{' '}
                        {selected.isTimeShift
                          ? `Shift ${ap.entry.className} ${ap.entry.subjectName} to ${formatSlot12h(
                              selected.proposedStartTime,
                              selected.proposedEndTime,
                            )} in ${selected.proposedRoomName}.`
                          : `Assign ${selected.resourceName} to ${ap.entry.className} ${ap.entry.subjectName} (${formatSlot12h(
                              ap.entry.startTime,
                              ap.entry.endTime,
                            )}).`}
                      </div>
                      <span className="font-medium whitespace-nowrap">0 conflicts detected</span>
                    </div>
                  )}
                </div>
              </section>
            );
          })}

          {/* Action Footer */}
          {analysis.plan.affectedPlans.length > 0 && !hasApplied && (
            <section className="bg-white border border-[#E5E7EB] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
              <div className="text-xs text-[#4B5563]">
                Every change is re-validated independently by the backend before writing to the SQLite database.
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {analysis.plan.totalUnresolvableSameSlot > 0 &&
                  analysis.plan.parsed.intent !== 'reschedule' && (
                  <button
                    type="button"
                    disabled={isApplying}
                    onClick={() => void handleAcknowledgeUnresolved()}
                    className="px-4 py-2.5 text-xs sm:text-sm font-medium text-[#8A3A3A] bg-white border border-[#8A3A3A] hover:bg-[#FBF6F6] rounded-md transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    Flag Unresolved &amp; Draft Alert
                  </button>
                )}

                <button
                  type="button"
                  disabled={isApplying || selectedCount === 0}
                  onClick={() => void handleApplyChanges()}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-medium text-white bg-[#8A3A3A] hover:bg-[#722F2F] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  {isApplying ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>Applying…</span>
                    </>
                  ) : (
                    <span>Apply Changes to Timetable</span>
                  )}
                </button>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
