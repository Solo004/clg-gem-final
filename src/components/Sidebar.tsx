import {
  BellRing,
  Building2,
  CalendarDays,
  LayoutDashboard,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';

export type NavPage =
  | 'dashboard'
  | 'timetable'
  | 'disruptions'
  | 'notifications'
  | 'resources';

export const NAV_ITEMS: Array<{
  id: NavPage;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Dashboard', icon: LayoutDashboard },
  { id: 'timetable', label: "Today's Timetable", shortLabel: 'Timetable', icon: CalendarDays },
  { id: 'disruptions', label: 'AI Disruption Desk', shortLabel: 'AI Desk', icon: Sparkles },
  { id: 'notifications', label: 'History & Notices', shortLabel: 'Notices', icon: BellRing },
  { id: 'resources', label: 'Faculty & Rooms', shortLabel: 'Resources', icon: Building2 },
];

interface SidebarProps {
  activePage: NavPage;
  onNavigate: (page: NavPage) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onResetDemo: () => void;
  isResetting: boolean;
  conflictCount: number;
  notificationCount: number;
}

export function Sidebar({
  activePage,
  onNavigate,
  mobileOpen,
  onCloseMobile,
  onResetDemo,
  isResetting,
  conflictCount,
  notificationCount,
}: SidebarProps) {
  if (!mobileOpen) return null;

  return (
    <div className="md:hidden fixed inset-0 z-50 flex">
      <button
        type="button"
        aria-label="Close menu backdrop"
        onClick={onCloseMobile}
        className="fixed inset-0 bg-[#111827]/45 backdrop-blur-[1px]"
      />
      <aside className="relative z-10 w-[280px] max-w-[85vw] h-full bg-white border-r border-[#E5E7EB] shadow-xl flex flex-col">
        <div className="bg-[#8A3A3A] text-white px-5 py-4 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="font-bold text-base tracking-tight leading-tight truncate">
              ClassRescue
            </div>
            <div className="text-[11px] text-white/80 leading-tight mt-0.5 truncate">
              JSPM&apos;s RSCOE · Computer Engg.
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="p-1.5 rounded text-white/85 hover:text-white hover:bg-white/15 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav aria-label="Mobile navigation" className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            const count =
              item.id === 'disruptions' && conflictCount > 0
                ? conflictCount
                : item.id === 'notifications' && notificationCount > 0
                  ? notificationCount
                  : null;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onNavigate(item.id);
                  onCloseMobile();
                }}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-md text-sm transition-colors text-left whitespace-nowrap ${
                  active
                    ? 'bg-[#FBF6F6] text-[#8A3A3A] font-semibold border border-[#E6D3D3]'
                    : 'text-[#374151] hover:bg-[#F9FAFB] hover:text-[#111827] font-medium border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </span>
                {count !== null && (
                  <span
                    className={`font-mono text-[11px] font-semibold tabular-nums px-1.5 py-0.5 rounded ${
                      item.id === 'disruptions'
                        ? 'bg-[#FEF2F2] text-[#B91C1C]'
                        : 'bg-[#F4E6E6] text-[#8A3A3A]'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#E5E7EB] bg-[#F9FAFB] space-y-2.5">
          <div className="text-[11px] text-[#6B7280] leading-relaxed">
            AI-Powered Timetable Coordination Portal
          </div>
          <button
            type="button"
            onClick={() => {
              onResetDemo();
              onCloseMobile();
            }}
            disabled={isResetting}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#8A3A3A] bg-white border border-[#8A3A3A] rounded-md hover:bg-[#FBF6F6] transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${isResetting ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{isResetting ? 'Resetting…' : 'Reset Demo Timetable'}</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
