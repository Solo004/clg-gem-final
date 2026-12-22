import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, X } from 'lucide-react';
import type { AppStatePayload } from './types';
import { fetchAppState, resetDemo } from './services/api';
import { Sidebar, type NavPage } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DashboardView } from './components/DashboardView';
import { TimetableView } from './components/TimetableView';
import { DisruptionView } from './components/DisruptionView';
import { HistoryNotificationsView } from './components/HistoryNotificationsView';
import { ResourcesView } from './components/ResourcesView';

export default function App() {
  const [state, setState] = useState<AppStatePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activePage, setActivePage] = useState<NavPage>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [prefillDisruption, setPrefillDisruption] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const showToast = useCallback((kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const loadState = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchAppState();
      setState(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to connect to ClassRescue backend.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const handleResetDemo = async () => {
    setIsResetting(true);
    try {
      const resp = await resetDemo();
      setState(resp.state);
      showToast('success', 'Demo timetable restored to the initial AIgnite 2026 schedule.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setIsResetting(false);
    }
  };

  const handleQuickAnalyze = (message: string) => {
    setPrefillDisruption(message);
    setActivePage('disruptions');
  };

  const handleStateUpdated = (nextState: AppStatePayload, toastMsg: string) => {
    setState(nextState);
    showToast('success', toastMsg);
  };

  if (loading && !state) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F9FAFB] p-6">
        <div className="flex flex-col items-center gap-3 text-[#8A3A3A]">
          <Loader2 className="w-7 h-7 animate-spin" aria-hidden="true" />
          <p className="text-sm font-medium">Loading ClassRescue timetable…</p>
        </div>
      </div>
    );
  }

  if (loadError || !state) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F9FAFB] p-6">
        <div className="max-w-md w-full bg-white border border-[#FECACA] rounded-lg p-6 text-center space-y-3">
          <AlertTriangle className="w-8 h-8 text-[#B91C1C] mx-auto" aria-hidden="true" />
          <h1 className="font-display font-semibold text-[#8A3A3A] text-lg">
            Could not load timetable data
          </h1>
          <p className="text-sm text-[#4B5563]">{loadError || 'Unexpected server response.'}</p>
          <button
            type="button"
            onClick={() => void loadState()}
            className="px-4 py-2 text-sm font-medium text-white bg-[#8A3A3A] rounded-md hover:bg-[#722F2F] transition-colors"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F9FAFB] text-[#111827]">
      <TopBar
        activePage={activePage}
        date={state.date}
        onNavigate={setActivePage}
        onOpenMobileMenu={() => setMobileMenuOpen(true)}
        onQuickReport={() => setActivePage('disruptions')}
        onResetDemo={() => void handleResetDemo()}
        isResetting={isResetting}
        conflictCount={state.stats.conflictClassesCount}
        notificationCount={state.notifications.length}
      />

      <Sidebar
        activePage={activePage}
        onNavigate={setActivePage}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onResetDemo={() => void handleResetDemo()}
        isResetting={isResetting}
        conflictCount={state.stats.conflictClassesCount}
        notificationCount={state.notifications.length}
      />

      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 sm:py-8 max-w-[1320px] w-full mx-auto">
        {activePage === 'dashboard' && (
          <DashboardView
            state={state}
            onNavigateTimetable={() => setActivePage('timetable')}
            onNavigateHistory={() => setActivePage('notifications')}
            onNavigateResources={() => setActivePage('resources')}
            onQuickAnalyze={handleQuickAnalyze}
          />
        )}

        {activePage === 'timetable' && (
          <TimetableView
            state={state}
            onReportForResource={handleQuickAnalyze}
          />
        )}

        {activePage === 'disruptions' && (
          <DisruptionView
            state={state}
            prefillMessage={prefillDisruption}
            onClearPrefill={() => setPrefillDisruption(null)}
            onStateUpdated={handleStateUpdated}
            onOpenNotifications={() => setActivePage('notifications')}
          />
        )}

        {activePage === 'notifications' && (
          <HistoryNotificationsView
            state={state}
            onGoToDisruptions={() => setActivePage('disruptions')}
          />
        )}

        {activePage === 'resources' && <ResourcesView state={state} />}
      </main>

      <footer className="border-t border-[#E5E7EB] bg-white px-4 py-4 text-center text-xs text-[#4B5563]">
        © 2026–2027 ClassRescue · JSPM&apos;s Rajarshi Shahu College of Engineering, Pune
      </footer>

      {/* Transient Feedback Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-lg border px-4 py-3 shadow-lg flex items-start gap-2.5 text-xs font-medium ${
            toast.kind === 'success'
              ? 'bg-white border-[#BBF7D0] text-[#14532D]'
              : 'bg-white border-[#FECACA] text-[#991B1B]'
          }`}
        >
          {toast.kind === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <span className="leading-snug flex-1">{toast.text}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
            className="text-[#6B7280] hover:text-[#111827] shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
